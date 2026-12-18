"""Opt-in MiniMax cloud video. No network request is made just by opening the studio."""
from __future__ import annotations

import base64
import binascii
from contextlib import closing, suppress
from datetime import datetime, timezone
from pathlib import Path
import re
import sqlite3
from threading import Lock
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import httpx
from anyio import open_file
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from . import store
from .comfyui import archive_path

router = APIRouter(prefix="/api/minimax")
API = "https://api.minimax.io/v2"
CDN_HOSTS = frozenset({"cdn.hailuoai.com", "video-product.cdn.minimax.io"})
LOOPBACK = {"localhost", "127.0.0.1", "::1"}
MAX_JSON = 5_500_000
MAX_VIDEO = 160 * 1024 * 1024
MAX_JPEG = 2_000_000
FORMATS = {"16:9":"landscape", "21:9":"landscape", "4:3":"landscape", "1:1":"square", "9:16":"portrait", "3:4":"portrait"}
TASK_ID = re.compile(r"[0-9A-Za-z_-]{1,128}")
TERMINAL = {"archived", "failed", "cancelled", "expired"}
_download = Lock()


class Generation(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    job_id: UUID
    model: Literal["MiniMax-H3-Lite", "MiniMax-H3"]
    prompt: str = Field(min_length=1, max_length=4000)
    resolution: Literal["480P", "768P", "2K"]
    duration: int = Field(ge=4, le=15, strict=True)
    ratio: Literal["16:9", "1:1", "9:16"]
    audio: bool = Field(default=True, strict=True)
    first_frame: str | None = Field(default=None, max_length=2_667_000)
    last_frame: str | None = Field(default=None, max_length=2_667_000)
    confirmed: bool = Field(strict=True)

    @model_validator(mode="after")
    def check_model_resolution(self):
        if self.last_frame is not None and not self.first_frame:
            raise ValueError("Ajoute une image de départ avant l’image de fin.")
        if not self.confirmed:
            raise ValueError("L’envoi en ligne doit être confirmé.")
        if (self.model=="MiniMax-H3-Lite" and self.resolution=="2K"
                or self.model=="MiniMax-H3" and self.resolution=="480P"):
            raise ValueError("Format indisponible pour ce modèle.")
        return self


def local_guard(request: Request) -> None:
    try:
        if not request.client or request.client.host not in LOOPBACK or request.url.hostname not in LOOPBACK:
            raise ValueError()
        origin = request.headers.get("origin")
        if origin:
            parts = urlsplit(origin)
            expected = (request.url.scheme, request.url.hostname, request.url.port or 80)
            if (parts.scheme, parts.hostname, parts.port or 80) != expected or parts.path or parts.username or parts.password or parts.query or parts.fragment:
                raise ValueError()
        if request.headers.get("sec-fetch-site") not in (None, "same-origin", "none"):
            raise ValueError()
    except ValueError as exc:
        raise HTTPException(403, detail="Ouvre v studio à son adresse locale pour utiliser MiniMax.") from exc


def api_key(request: Request) -> str:
    key = request.headers.get("x-vstudio-minimax-key", "").strip()
    if not re.fullmatch(r"[A-Za-z0-9._~-]{12,512}", key):
        raise HTTPException(401, detail="Entre une clé API MiniMax valide directement dans v studio.")
    return key


async def parse_body(request: Request) -> Generation:
    if request.headers.get("content-type", "").split(";",1)[0].strip().lower()!="application/json":
        raise HTTPException(415, detail="La demande MiniMax doit être au format JSON.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body)+len(chunk)>MAX_JSON:
            raise HTTPException(413, detail="Les images jointes sont trop lourdes.")
        body.extend(chunk)
    try:
        return Generation.model_validate_json(body)
    except ValidationError as exc:
        # Never echo validated data, since the prompt or image may be sensitive.
        raise HTTPException(422, detail="Vérifie le prompt, les réglages et la confirmation d’envoi à MiniMax.") from exc


def provider_body(body: Generation) -> dict:
    content = [{"type":"text", "text":body.prompt}]
    for role, frame in (("first_frame", body.first_frame), ("last_frame", body.last_frame)):
        if frame is None:
            continue
        prefix, _, data = frame.partition(",")
        try:
            if prefix!="data:image/jpeg;base64":
                raise ValueError()
            photo=base64.b64decode(data,validate=True)
            if len(photo)<8 or len(photo)>MAX_JPEG or not photo.startswith(b"\xff\xd8\xff") or not photo.endswith(b"\xff\xd9"):
                raise ValueError()
        except (ValueError,binascii.Error) as exc:
            raise HTTPException(422, detail="L’image préparée n’est pas un JPEG valide de 2 Mo maximum.") from exc
        content.append({"type":"image_url", "image_url":{"url":frame}, "role":role})
    return {"model":body.model, "content":content, "duration":body.duration, "resolution":body.resolution,
            "ratio":"adaptive" if body.first_frame else body.ratio, "generate_audio":body.audio}


def _db() -> sqlite3.Connection:
    path=store.DB_PATH.with_name("minimax.sqlite3")
    path.parent.mkdir(parents=True,exist_ok=True)
    connection=sqlite3.connect(path)
    connection.row_factory=sqlite3.Row
    connection.execute("""CREATE TABLE IF NOT EXISTS cloud_video (
        id TEXT PRIMARY KEY, created_at TEXT NOT NULL, remote_id TEXT, status TEXT NOT NULL,
        prompt TEXT NOT NULL, model TEXT NOT NULL, duration INTEGER NOT NULL,
        resolution TEXT NOT NULL, ratio TEXT NOT NULL, note TEXT)""")
    return connection


def reserve(body:Generation) -> bool:
    with closing(_db()) as conn, conn:
        return conn.execute(
            "INSERT OR IGNORE INTO cloud_video (id,created_at,status,prompt,model,duration,resolution,ratio) VALUES (?,?,?,?,?,?,?,?)",
            (str(body.job_id),datetime.now(timezone.utc).isoformat(),"submitting",body.prompt,body.model,body.duration,
             body.resolution,"adaptive" if body.first_frame else body.ratio)).rowcount==1


def get(job:str) -> dict | None:
    with closing(_db()) as conn:
        row=conn.execute("SELECT * FROM cloud_video WHERE id=?",(job,)).fetchone()
        return dict(row) if row else None


def update(job:str,**changes) -> dict:
    allowed={"remote_id","status","note","ratio"}
    if not changes or changes.keys()-allowed:
        raise ValueError("Unexpected MiniMax task fields")
    with closing(_db()) as conn, conn:
        clause=",".join(f"{key}=?" for key in changes)
        # If parallel refreshes finish out of order, never roll back an archived task.
        conn.execute(f"UPDATE cloud_video SET {clause} WHERE id=? AND status <> 'archived'",(*changes.values(),job))
        row=conn.execute("SELECT * FROM cloud_video WHERE id=?",(job,)).fetchone()
        return dict(row)


def public(row:dict) -> dict:
    # No provider CDN URL, key, or input file is persisted or returned.
    result={name: row[name] for name in ("id","prompt","created_at","status","model","duration","resolution","ratio","note","remote_id")}
    if result["status"]=="archived":
        result["video_url"]=f"/api/jobs/{row['id']}/video"
    return result


async def provider_request(method:str, path:str, key:str, *, payload:dict|None=None) -> httpx.Response:
    async with httpx.AsyncClient(timeout=30, trust_env=False, follow_redirects=False) as client:
        return await client.request(method,API+path,headers={"Authorization":"Bearer "+key},json=payload)


def error_message(code:int) -> str:
    return {
        400:"MiniMax a refusé les paramètres. Vérifie le format et la photo de départ.",
        401:"MiniMax a refusé la clé API. Vérifie la clé de ton compte, dans v studio.",
        402:"MiniMax indique un solde insuffisant. Aucun paiement n’a été lancé par v studio.",
        403:"Cette clé ou ce compte ne peut pas accéder à ce service MiniMax.",
        404:"MiniMax ne retrouve plus cette tâche, ou elle n’appartient pas à cette clé.",
        422:"MiniMax a refusé le contenu ou les paramètres de la demande.",
        429:"MiniMax a atteint sa limite de requêtes. Attends avant de réessayer.",
    }.get(code,"Le service MiniMax ne répond pas normalement.")


def result_url(raw: str) -> str:
    if not isinstance(raw,str) or len(raw)>10000 or any(ord(char)<33 or ord(char)>126 for char in raw):
        raise HTTPException(502, detail="MiniMax n’a pas donné de lien MP4 exploitable.")
    try:
        url=urlsplit(raw)
        allowed=(url.scheme=="https" and url.netloc in CDN_HOSTS and url.hostname in CDN_HOSTS
                 and not url.username and not url.password and not url.fragment)
    except ValueError:
        allowed=False
    if not allowed:
        raise HTTPException(502,detail="Le domaine de téléchargement n’est pas reconnu. Récupère le résultat du même rendu dans la console MiniMax.")
    return raw


async def save_video(url:str, path:Path) -> None:
    url=result_url(url)
    part=path.with_name(f".{path.stem}.mm-{uuid4().hex}.part")
    try:
        path.parent.mkdir(parents=True,exist_ok=True)
        async with httpx.AsyncClient(timeout=45,trust_env=False,follow_redirects=False) as client:
            # No API key, cookies or referrer ever accompany the CDN download.
            async with client.stream("GET",url,headers={"Accept":"video/mp4, application/octet-stream"}) as response:
                response.raise_for_status()
                if response.headers.get("content-type","").split(";",1)[0].lower() not in ("video/mp4","application/octet-stream"):
                    raise ValueError()
                if response.headers.get("content-length") and int(response.headers["content-length"])>MAX_VIDEO:
                    raise HTTPException(413,detail="Le MP4 dépasse la limite d’archivage locale de 160 Mio.")
                chunks=response.aiter_bytes(chunk_size=256*1024)
                head=await anext(chunks,b"")
                if len(head)<12 or head[4:8]!=b"ftyp":
                    raise ValueError()
                size=len(head)
                async with await open_file(part,"xb") as output:
                    await output.write(head)
                    async for chunk in chunks:
                        size+=len(chunk)
                        if size>MAX_VIDEO:
                            raise HTTPException(413,detail="Le MP4 dépasse la limite d’archivage locale de 160 Mio.")
                        await output.write(chunk)
                if response.headers.get("content-length") and not response.headers.get("content-encoding"):
                    if size!=int(response.headers["content-length"]):
                        raise ValueError()
        part.replace(path)
    except (httpx.HTTPError,ValueError) as exc:
        raise HTTPException(502,detail="Le MP4 de MiniMax n’a pas été récupéré. Actualise la même tâche sans relancer un rendu.") from exc
    except OSError as exc:
        raise HTTPException(507,detail="Impossible d’enregistrer le MP4 sur le disque du studio.") from exc
    finally:
        with suppress(OSError):
            part.unlink(missing_ok=True)


@router.get("/tasks")
def list_tasks(request:Request):
    local_guard(request)
    with closing(_db()) as conn:
        return [public(dict(row)) for row in conn.execute("SELECT * FROM cloud_video ORDER BY created_at DESC LIMIT 50")]


@router.post("/tasks",status_code=202)
async def create_task(request:Request):
    local_guard(request)
    key=api_key(request)
    body=await parse_body(request)
    payload=provider_body(body)
    job=str(body.job_id)
    if not reserve(body):
        return public(get(job))
    unknown="L’envoi n’a pas été confirmé. Vérifie ta console MiniMax avant de relancer : un rendu peut déjà être facturé."
    try:
        result=await provider_request("POST","/video_generation",key,payload=payload)
        if result.status_code in {400,401,402,403,422,429}:
            return public(update(job,status="failed",note=error_message(result.status_code)))
        result.raise_for_status()
        data=result.json()
        remote=data.get("task_id") if isinstance(data,dict) else None
        if not isinstance(remote,str) or not TASK_ID.fullmatch(remote):
            raise ValueError()
        return public(update(job,status="queued",remote_id=remote,note=None))
    except (httpx.HTTPError,ValueError):
        return public(update(job,status="unknown",note=unknown))


@router.post("/tasks/{job_id}/sync")
async def sync_task(job_id:UUID,request:Request):
    local_guard(request)
    job=str(job_id)
    row=get(job)
    if not row:
        raise HTTPException(404,detail="Tâche MiniMax introuvable dans ce studio.")
    if row["status"] in TERMINAL:
        return public(row)
    if not row["remote_id"]:
        raise HTTPException(409,detail="Pas d’identifiant confirmé. Vérifie la console MiniMax avant de relancer.")
    key=api_key(request)
    try:
        result=await provider_request("GET","/query/video_generation/"+row["remote_id"],key)
        if not result.is_success:
            raise HTTPException(result.status_code if result.status_code in {401,402,403,404,429} else 502,detail=error_message(result.status_code))
        data=result.json()
        task=data.get("task") if isinstance(data,dict) else None
        if not isinstance(task,dict) or task.get("id")!=row["remote_id"]:
            raise ValueError()
        status=task.get("status")
        if status in {"queued","running","failed","cancelled","expired"}:
            note="MiniMax n’a pas produit de vidéo pour cette tâche." if status in TERMINAL else None
            return public(update(job,status=status,note=note))
        if status!="succeeded":
            raise ValueError()
    except (httpx.HTTPError,ValueError) as exc:
        raise HTTPException(502,detail="Impossible de suivre le rendu MiniMax. Réessaie d’actualiser la même tâche.") from exc
    raw=task.get("content")
    if not isinstance(raw,dict) or not isinstance(raw.get("url"),str):
        raise HTTPException(502,detail="MiniMax a terminé le rendu mais ne donne pas encore de fichier.")
    path=archive_path(job)
    if not _download.acquire(blocking=False):
        raise HTTPException(409,detail="Une autre vidéo MiniMax est en cours de récupération.")
    try:
        if not path.is_file():
            await save_video(raw["url"],path)
        ratio=task.get("ratio")
        if not isinstance(ratio,str) or ratio not in FORMATS:
            ratio=row["ratio"]
        store.record_job(job,row["prompt"],FORMATS.get(ratio),row["duration"],None,provider="minimax")
        return public(update(job,status="archived",ratio=ratio,note=None))
    finally:
        _download.release()
