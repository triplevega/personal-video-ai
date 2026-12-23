"""WanGP LTX-2.5 video bridge. All traffic stays on the loopback MCP endpoint."""
import asyncio
import json
import re
import time
from pathlib import Path
from uuid import UUID, uuid4
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, model_validator

from . import voice
from .comfyui import archive_path
from .store import record_job
from .video_cancel import require_local_origin

router = APIRouter(prefix="/api/wangp")
ROOT = voice.ROOT / "data" / "wangp-video"
MODEL = "ltx2_25_22B_distilled"
SIZES = {
    "fast": {"landscape": "832x448", "portrait": "448x832", "square": "640x640"},
    "detailed": {"landscape": "1024x576", "portrait": "576x1024", "square": "768x768"},
    "maximum": {"landscape": "1280x704", "portrait": "704x1280", "square": "960x960"},
}
READ_LOCK = asyncio.Lock()
IMAGE_RE = r"^[a-f0-9]{32}\.(png|jpg|webp)$"


class Generate(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)
    start_image: str | None = Field(default=None, pattern=IMAGE_RE)
    end_image: str | None = Field(default=None, pattern=IMAGE_RE)
    video_format: Literal["landscape", "portrait", "square"] = "landscape"
    quality: Literal["fast", "detailed", "maximum"] = "fast"
    duration_seconds: Literal[2, 3, 5, 8, 10] = 3
    seed: int | None = Field(default=None, ge=0, le=4294967295)

    @model_validator(mode="after")
    def check(self):
        if self.end_image and not self.start_image:
            raise ValueError("Ajoute une image de départ avant l’image de fin.")
        if not self.prompt.strip():
            raise ValueError("Description vide.")
        return self


def receipt_path(job: str) -> Path:
    return ROOT / (str(UUID(job)) + ".json")


def receipt(job: str) -> dict:
    try:
        return json.loads(receipt_path(job).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise HTTPException(404, "Rendu WanGP introuvable dans v studio.")


def save(job: str, data: dict):
    ROOT.mkdir(parents=True, exist_ok=True)
    voice.atomic_json(receipt_path(job), data)


def staged(name: str) -> Path:
    if not re.fullmatch(IMAGE_RE, name):
        raise HTTPException(422, "Image invalide.")
    path = ROOT / name
    if not path.is_file():
        raise HTTPException(422, "Réimporte l’image de référence.")
    return path


@router.get("/status")
async def status():
    try:
        async with voice.connect(extra_tools={"wangp_validate"}) as m:
            await validate(m, settings(Generate(prompt="Local model availability check.")))
            return {"ready": True, "model": MODEL}
    except HTTPException as e:
        return {"ready": False, "detail": e.detail}


@router.post("/images", status_code=201)
async def upload_image(request: Request):
    require_local_origin(request)
    mime = request.headers.get("content-type", "").split(";")[0]
    ext = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}.get(mime)
    if not ext:
        raise HTTPException(415, "PNG, JPEG ou WebP uniquement.")
    raw = bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw) > 10_000_000:
            raise HTTPException(413, "Image de 10 Mo maximum.")
    valid = {"png": raw.startswith(b"\x89PNG\r\n\x1a\n"), "jpg": raw.startswith(b"\xff\xd8\xff"),
             "webp": raw.startswith(b"RIFF") and raw[8:12] == b"WEBP"}
    if not valid[ext]:
        raise HTTPException(415, "Image invalide.")
    ROOT.mkdir(parents=True, exist_ok=True)
    paths = [p for p in ROOT.iterdir() if re.fullmatch(IMAGE_RE, p.name)]
    for p in paths:
        if time.time() - p.stat().st_mtime > 3600:
            p.unlink(missing_ok=True)
    if sum(p.exists() for p in paths) >= 30:
        raise HTTPException(429, "Trop d’images en attente.")
    name = uuid4().hex + "." + ext
    (ROOT / name).write_bytes(raw)
    return {"name": name}


async def send_image(m, path: Path):
    grant = await m.action("create_gallery_upload", {"filename": path.name})
    mime = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp"}[path.suffix[1:]]
    response = await m.c.put(voice.path_for(grant["upload_url"], "upload"), content=path.read_bytes(), headers={"Content-Type": mime})
    response.raise_for_status()
    record = response.json()
    media = record.get("media_id")
    if record.get("media_type") != "image" or not isinstance(media, str) or not re.fullmatch(r"visual:[a-zA-Z0-9_-]+", media):
        raise ValueError("Invalid image media ID")
    return media


def settings(body: Generate, start=None, end=None):
    # LTX 2.5 uses the exact 8k+1 frame grid; sound is native.
    result = {"model_type": MODEL, "prompt": "\u200b" + body.prompt.strip().replace("@file(", "@file (") + "\n",
              "resolution": SIZES[body.quality][body.video_format], "video_length": 24 * body.duration_seconds + 1,
              "force_fps": 24, "num_inference_steps": 8, "image_prompt_type": "SE" if end else "S" if start else "",
              "audio_prompt_type": "", "video_prompt_type": "", "prompt_enhancer": "", "multi_prompts_gen_type": "FG", "activated_loras": [],
              "seed": body.seed if body.seed is not None else -1}
    if start: result["image_start"] = start
    if end: result["image_end"] = end
    return result


async def validate(m, configured):
    report = await m.tool("wangp_validate", {"settings": configured})
    tasks = report.get("tasks", [])
    if report.get("valid") is not True or len(tasks) != 1:
        raise HTTPException(422, "WanGP refuse ces réglages. Vérifie la durée, la résolution ou les images dans WanGP.")
    if tasks[0].get("availability", {}).get("available") is not True:
        raise HTTPException(409, "LTX-2.5 Distilled n’est pas disponible localement. Termine son installation dans WanGP avant le rendu.")


@router.post("/generate", status_code=202)
async def generate(body: Generate, request: Request):
    require_local_origin(request)
    paths = [staged(n) if n else None for n in (body.start_image, body.end_image)]
    job = str(uuid4())
    # Unique own workspace for each submitted render. The identifier is kept in the receipt.
    async with voice.connect(agent=job, extra_tools={"wangp_validate"}) as m:
        start, end = [await send_image(m, p) if p else None for p in paths]
        configured = settings(body, start, end)
        await validate(m, configured)
        submitted = await m.tool("wangp_generate", {"settings": configured, "wait": False, "request_id": job})
        upstream = submitted.get("job_id")
        if not isinstance(upstream, str) or not upstream or len(upstream) > 200:
            raise HTTPException(502, "WanGP n’a pas confirmé le numéro de rendu. Vérifie sa file avant de relancer.")
        save(job, {"upstream": upstream})
        record_job(job, body.prompt, body.video_format, body.duration_seconds, body.quality, 8, provider="wangp", seed=body.seed)
        for p in paths:
            if p: p.unlink(missing_ok=True)
    return {"prompt_id": job}


async def read_job(job: str):
    output = archive_path(job)
    async with READ_LOCK:
        if output.is_file():
            return {"status": "completed", "video_url": f"/api/jobs/{job}/video"}
        info = receipt(job)
        if info.get("terminal"):
            return {"status": info["terminal"], "provider": "wangp", "note": "Vérifie le journal WanGP." if info["terminal"]=="failed" else None}
        async with voice.connect(agent=job) as m:
            snapshot = await m.action("get_job", {"job_id": info["upstream"]})
            status = snapshot.get("status")
            if status in ("interrupted", "cancelled", "unknown_after_restart", "error"):
                info["terminal"] = "cancelled" if status in ("interrupted", "cancelled") else "failed"
                save(job, info)
                return {"status": info["terminal"], "provider": "wangp", "note": "Vérifie le journal WanGP." if info["terminal"]=="failed" else None}
            if status != "done":
                return {"status": "stopping" if info.get("stopping") else "queued" if status in ("queued", "pending") else "running"}
            items = (snapshot.get("result") or {}).get("gallery_items", [])
            videos = [i["media_id"] for i in items if i.get("media_type") == "video" and i.get("media_id") and i.get("role") != "intermediate"]
            if len(videos) != 1 or not re.fullmatch(r"visual:[a-zA-Z0-9_-]+", videos[0]):
                raise HTTPException(502, "WanGP n’a pas rendu un MP4 final unique.")
            grant = await m.action("create_gallery_download", {"media_id": videos[0]})
            output.parent.mkdir(parents=True, exist_ok=True)
            partial = output.with_suffix(".part")
            try:
                async with m.c.stream("GET", voice.path_for(grant["download_url"], "download"), timeout=120) as r:
                    r.raise_for_status()
                    size = 0
                    header = bytearray()
                    with partial.open("wb") as fd:
                        async for chunk in r.aiter_bytes():
                            size += len(chunk)
                            if size > 512 * 1024 * 1024:
                                raise ValueError("MP4 too large")
                            if len(header) < 12:
                                header.extend(chunk[:12 - len(header)])
                            fd.write(chunk)
                    if size < 12 or header[4:8] != b"ftyp":
                        raise ValueError("Invalid MP4")
                partial.replace(output)
            finally:
                partial.unlink(missing_ok=True)
        return {"status": "completed", "video_url": f"/api/jobs/{job}/video"}


async def cancel(job: str):
    if archive_path(job).is_file():
        raise HTTPException(409, "Plan déjà terminé.")
    info = receipt(job)
    if info.get("terminal"): return {"status": info["terminal"]}
    async with voice.connect(agent=job) as m:
        result = await m.action("cancel_job", {"job_id": info["upstream"]})
        if result.get("status") in ("done", "error", "unknown_after_restart"):
            raise HTTPException(409, "Plan déjà terminé, actualise le moniteur.")
        info["stopping"] = True
        save(job, info)
    return {"status": "stopping"}
