"""Opt-in Runway Dev adapter. Never reads or bills a Runway web plan."""
import asyncio
import base64
import binascii
from contextlib import suppress
from json import loads
import os
from pathlib import Path
import re
from time import monotonic
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import httpx
from anyio import open_file
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .comfyui import archive_path
from .store import job_provider, record_job
from .video_cancel import require_local_origin

router = APIRouter(prefix="/api/runway")
API = "https://api.dev.runwayml.com/v1"
VERSION = "2024-11-06"
CONFIG = loads((Path(__file__).resolve().parents[2] / "config/runway-render.json").read_text(encoding="utf-8"))
MAX_BODY = 9_000_000
MAX_VIDEO = 256 * 1024 * 1024
MAX_DATA_URI = 4_400_050
_session_key: str | None = None
_quote_lock = asyncio.Lock()
_poll_lock = asyncio.Lock()
_next_poll: dict[str, float] = {}
_cached_status: dict[str, dict] = {}
# Single-use request identifiers prevent accidental duplicate POSTs in this process.
_submitted: dict[str, str | None] = {}


class SessionKey(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=8, max_length=512, pattern=r"^[!-~]+$")


class Render(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model: Literal["gen4.5", "seedance2_6"]
    resolution: Literal["720p", "1080p"]
    video_format: Literal["landscape", "portrait", "square"]
    duration_seconds: Literal[4, 5, 8, 10]
    prompt: str = Field(min_length=1, max_length=4000)
    first: str | None = Field(default=None, max_length=MAX_DATA_URI)
    last: str | None = Field(default=None, max_length=MAX_DATA_URI)
    audio: bool = False
    confirmed_credits: int = Field(strict=True, gt=0)
    request_id: UUID


def _key() -> str:
    return _session_key or os.getenv("RUNWAYML_API_SECRET", "").strip()


def require_key() -> str:
    key = _key()
    if not key:
        raise HTTPException(503, detail="Ajoute une clé Runway Dev dans l’onglet Rendu.")
    return key


def json_only(request: Request) -> None:
    require_local_origin(request)
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
        raise HTTPException(415, detail="La demande doit être au format JSON.")


async def json_model(request: Request, model, limit: int):
    json_only(request)
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > limit:
            raise HTTPException(413, detail="La demande Runway est trop volumineuse.")
        data.extend(chunk)
    try:
        return model.model_validate_json(data)
    except ValidationError as exc:
        # Never echo validation inputs (which can include keys or local images).
        raise HTTPException(422, detail="Vérifie les champs Runway et le format des images.") from exc


@router.get("/session")
def session(request: Request):
    require_local_origin(request)
    return {"configured": bool(_key()), "memory_only": bool(_session_key)}


@router.post("/session")
async def set_session(request: Request):
    data = await json_model(request, SessionKey, 2048)
    global _session_key
    _session_key = data.key
    return {"configured": True, "memory_only": True}


@router.delete("/session")
def unset_session(request: Request):
    json_only(request)
    global _session_key
    _session_key = None
    return {"configured": bool(_key()), "memory_only": False}


def clean_frame(value: str) -> str:
    data = re.fullmatch(r"data:image/(png|jpeg);base64,([A-Za-z0-9+/=]+)", value)
    if not data:
        raise HTTPException(422, detail="Runway reçoit uniquement des images PNG ou JPEG locales.")
    try:
        raw = base64.b64decode(data[2], validate=True)
    except (ValueError, binascii.Error) as exc:
        raise HTTPException(422, detail="Image Runway illisible.") from exc
    if len(raw) > CONFIG["maxImageBytes"]:
        raise HTTPException(413, detail="Utilise un PNG ou JPEG de 3,3 Mo maximum par image pour Runway.")
    if not raw.startswith(b"\x89PNG\r\n\x1a\n" if data[1] == "png" else b"\xff\xd8\xff"):
        raise HTTPException(422, detail="Le contenu de l’image ne correspond pas à son format.")
    return value


def prepare(data: Render) -> tuple[str, dict]:
    rate = CONFIG["rates"][data.model].get(data.resolution)
    if not rate or data.confirmed_credits != rate * data.duration_seconds:
        raise HTTPException(409, detail="L’estimation a changé. Vérifie le coût et confirme à nouveau.")
    prompt = data.prompt.strip()
    if not prompt or (data.model == "gen4.5" and len(prompt) > 1000):
        raise HTTPException(422, detail="Gen-4.5 accepte un prompt de 1 à 1 000 caractères. Raccourcis le plan ou choisis Seedance.")
    if data.last and (data.model != "seedance2_6" or not data.first):
        raise HTTPException(422, detail="Dans v studio II, la paire départ/fin nécessite Seedance 2.6 et les deux images.")
    if data.video_format == "square" and data.model == "gen4.5" and not data.first:
        raise HTTPException(422, detail="Pour Gen-4.5 sans image, choisis Paysage ou Portrait.")
    output = {"model": data.model, "promptText": prompt, "ratio": CONFIG["ratios"][data.resolution][data.video_format], "duration": data.duration_seconds}
    if data.model == "seedance2_6":
        output.update(audio=data.audio, outputFormat="mp4")
    if data.first:
        first = clean_frame(data.first)
        output["promptImage"] = first if not data.last else [{"uri": first, "position": "first"}, {"uri": clean_frame(data.last), "position": "last"}]
    return "/image_to_video" if data.first else "/text_to_video", output


def error_for(status: int, paid: bool = False) -> HTTPException:
    if status in (401, 403):
        message = "Clé Runway Dev refusée, ou projet non autorisé à utiliser ce modèle."
    elif status == 402:
        message = "Le projet Runway Dev n’a pas assez de crédits API."
    elif status == 429:
        message = "Limite Runway atteinte. Vérifie ton espace Runway Dev avant de relancer."
    elif status == 404:
        message = "Tâche introuvable avec cette clé Runway Dev."
    elif status >= 500 and paid:
        message = "L’envoi n’a pas pu être confirmé. Vérifie l’historique Runway Dev avant de relancer : des crédits ont pu être consommés."
    else:
        message = "Runway refuse ces entrées ou ce modèle pour ce projet. Vérifie les images, la durée et les paramètres."
    return HTTPException(502 if status>=500 else status, detail=message)


async def provider(method: str, path: str, key: str, payload: dict | None = None, *, paid: bool=False) -> dict:
    try:
        async with httpx.AsyncClient(timeout=45, trust_env=False, follow_redirects=False) as client:
            response = await client.request(method, API+path, headers={"Authorization": "Bearer "+key, "X-Runway-Version": VERSION}, json=payload)
    except httpx.HTTPError as exc:
        if paid:
            detail="Envoi Runway non confirmé. Vérifie l’historique Runway Dev avant de relancer : des crédits ont pu être consommés."
        else:
            detail="Suivi Runway indisponible. Le rendu peut continuer en ligne."
        raise HTTPException(502, detail=detail) from exc
    if not response.is_success:
        raise error_for(response.status_code, paid)
    try:
        result=response.json()
        if not isinstance(result,dict):
            raise ValueError("invalid")
        return result
    except ValueError as exc:
        raise HTTPException(502, detail="Réponse Runway illisible. Vérifie Runway Dev avant toute relance.") from exc


@router.post("/generate", status_code=202)
async def generate(request: Request):
    body = await json_model(request, Render, MAX_BODY)
    endpoint, payload = prepare(body)
    key = require_key()
    idempotency = str(body.request_id)
    async with _quote_lock:
        if idempotency in _submitted:
            same = _submitted[idempotency]
            if same:
                return {"prompt_id": same, "status": "queued"}
            raise HTTPException(409, detail="Cet envoi a déjà été tenté. Vérifie Runway Dev avant de relancer.")
        if len(_submitted)>=5000:
            raise HTTPException(429, detail="Limite de session. Redémarre le studio après avoir vérifié les tâches en ligne.")
        _submitted[idempotency] = None
    result = await provider("POST", endpoint, key, payload, paid=True)
    try:
        job = str(UUID(str(result.get("id"))))
    except ValueError as exc:
        raise HTTPException(502, detail="Runway n’a pas confirmé le numéro de rendu. Vérifie son historique avant de relancer.") from exc
    _submitted[idempotency] = job
    record_job(job,body.prompt,body.video_format,body.duration_seconds,None,provider="runway")
    return {"prompt_id":job,"status":"queued"}


def safe_asset(url: object) -> str:
    if not isinstance(url,str) or len(url)>12000 or re.search(r"[\s\\]",url):
        raise ValueError("invalid media link")
    p=urlsplit(url)
    host=p.hostname or ""
    if (p.scheme!="https" or p.username or p.password or p.port not in (None,443) or p.fragment
        or not any(host.endswith("."+name) for name in ("cloudfront.net","runwayml.com","runway.com"))):
        raise ValueError("unexpected media host")
    return url


async def save_video(job: str, url: str) -> None:
    target=archive_path(job)
    target.parent.mkdir(parents=True,exist_ok=True)
    part=target.with_name("."+target.stem+"."+uuid4().hex+".part")
    try:
        async with httpx.AsyncClient(timeout=60,trust_env=False,follow_redirects=False) as client:
            async with client.stream("GET",safe_asset(url)) as response:
                response.raise_for_status()
                if int(response.headers.get("content-length") or "0")>MAX_VIDEO:
                    raise ValueError("video too large")
                chunks=response.aiter_bytes(chunk_size=65_536)
                first=await anext(chunks,b"")
                if len(first)<12 or first[4:8]!=b"ftyp":
                    raise ValueError("not mp4")
                n=len(first)
                async with await open_file(part,"xb") as file:
                    await file.write(first)
                    async for chunk in chunks:
                        n+=len(chunk)
                        if n>MAX_VIDEO:
                            raise ValueError("video too large")
                        await file.write(chunk)
        part.replace(target)
    finally:
        with suppress(OSError):
            part.unlink(missing_ok=True)


async def status_for(job: str) -> dict:
    if archive_path(job).is_file():
        return {"status":"completed","video_url":f"/api/jobs/{job}/video","provider":"runway"}
    if job_provider(job)!="runway":
        raise HTTPException(404,detail="Cette prise Runway n’appartient pas à ce studio.")
    # Coalesce panel/history requests and never poll one task faster than 5 seconds.
    async with _poll_lock:
        cached=_cached_status.get(job,{"status":"queued","provider":"runway"})
        if cached["status"] in ("failed","cancelled") or monotonic()<_next_poll.get(job,0):
            return cached
        _next_poll[job]=monotonic()+5.0
    data=await provider("GET","/tasks/"+job,require_key())
    status=data.get("status")
    if status=="SUCCEEDED":
        outputs=data.get("output")
        try:
            if not isinstance(outputs,list) or not outputs:
                raise ValueError("missing output")
            await save_video(job,safe_asset(outputs[0]))
        except (ValueError,OSError,httpx.HTTPError) as exc:
            raise HTTPException(502,detail="Runway a terminé, mais le MP4 n’a pas pu être archivé. Réessaie le suivi ou récupère le fichier dans Runway Dev.") from exc
        return {"status":"completed","video_url":f"/api/jobs/{job}/video","provider":"runway"}
    if status not in ("PENDING","THROTTLED","RUNNING","FAILED","CANCELED"):
        raise HTTPException(502,detail="Runway a renvoyé un statut inconnu.")
    phase={"PENDING":"queued","THROTTLED":"queued","RUNNING":"running","FAILED":"failed","CANCELED":"cancelled"}[status]
    result={"status":phase,"provider":"runway"}
    if phase=="failed":
        result["note"]="Runway n’a pas produit de prise. Consulte Runway Dev avant de relancer."
    _cached_status[job]=result
    return result
