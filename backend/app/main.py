"""Personal Video AI HTTP API."""

import os
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator
from uuid import UUID
from typing import Literal

from .comfyui import MAX_QUALITY_DEFAULT_STEPS, ArchiveError, ConfigurationError, archive_path, get_job, queue_generation, upload_start_image
from .store import job_cancel_state, job_provider, list_jobs, record_job, set_job_cancel_state
from .casting import router as casting_router
from .design import router as design_router
from .stills import router as stills_router
from .stage_bridge_api import router as blender_router
from .preview_export import router as preview_export_router
from .montage_pro import router as montage_pro_router
from .sound_studio import router as sound_studio_router
from .kdenlive_bridge import router as kdenlive_router
from .minimax import router as minimax_router
from .kandinsky import router as kandinsky_router
from .kandinsky_lora import router as kandinsky_lora_router
from .kandinsky_training import router as kandinsky_training_router
from .runway import router as runway_router, status_for as runway_status
from .video_cancel import LOCAL_PROVIDERS, router as video_cancel_router, stopped_job_absent
from .reference_discovery import router as reference_discovery_router
from .scenario import router as scenario_router
from .serrure import router as serrure_router
from .wan_rapid import router as wan_rapid_router
from .voice import router as voice_router
from .audiobooks import router as audiobook_router
from . import wangp_video

app = FastAPI(title="Personal Video AI", version="0.1.0")
UI_PATH = Path(__file__).resolve().parents[2] / "frontend" / "dist"
BUILD_ID = (UI_PATH.parent / "studio-build.txt").read_text(encoding="ascii").strip()
SERVE_UI = os.environ.get("PVA_SERVE_UI") == "1" and (UI_PATH / "index.html").is_file()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)
    seed: int | None = Field(default=None, ge=0)
    video_format: Literal["landscape", "square", "portrait"] = "landscape"
    duration_seconds: Literal[2, 3] = 2
    start_image: str | None = Field(default=None, pattern=r"^personal-video-ai-[0-9a-f]{32}\.(png|jpg|webp)$")
    end_image: str | None = Field(default=None, pattern=r"^personal-video-ai-[0-9a-f]{32}\.(png|jpg|webp)$")
    quality: Literal["fast", "detailed", "maximum"] = "detailed"
    sampling_steps: Literal[30, 40, 50] | None = None

    @model_validator(mode="after")
    def check_quality_duration(self):
        if self.end_image and not self.start_image:
            raise ValueError("Ajoute une image de départ avant l’image de fin.")
        if self.quality != "fast" and self.duration_seconds != 2:
            raise ValueError("Les modes Détaillée et Qualité maximale sont limités à environ 2 secondes. Choisissez Rapide pour 3 secondes.")
        if self.sampling_steps is not None and self.quality != "maximum":
            raise ValueError("Le réglage des étapes est réservé au mode Qualité maximale.")
        return self


@app.get("/api/health")
def health() -> dict[str, str]:
    result = {"status": "ok", "version": "0.1.0", "app": "personal-video-ai", "build": BUILD_ID, "ui": "ready" if SERVE_UI else "disabled"}
    if os.environ.get("PVA_DESKTOP_INSTANCE"):
        result["desktop_instance"] = os.environ["PVA_DESKTOP_INSTANCE"]
    return result


@app.post("/api/generate", status_code=202)
async def generate(request: GenerateRequest) -> dict[str, str]:
    return await queue_wan(request)


@app.post("/api/director/wan", status_code=202)
async def director_wan(request: GenerateRequest) -> dict[str, str]:
    return await queue_wan(request, local=True)


async def queue_wan(request: GenerateRequest, local: bool = False) -> dict[str, str]:
    try:
        steps = (request.sampling_steps or MAX_QUALITY_DEFAULT_STEPS) if request.quality == "maximum" else None
        result = await queue_generation(
            request.prompt, request.seed, request.video_format, request.duration_seconds,
            request.start_image, request.quality, sampling_steps=steps, end_image=request.end_image,
            **({"loopback_only": True} if local else {}),
        )
        record_job(result["prompt_id"], request.prompt, request.video_format, request.duration_seconds, request.quality, steps)
        return result
    except ConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502, detail=f"ComfyUI indisponible ou réponse invalide : {exc}") from exc


@app.post("/api/images", status_code=201)
async def upload_image(request: Request, provider: Literal["wan", "kandinsky", "wan_end", "director"] = "wan") -> dict[str, str]:
    media_type = request.headers.get("content-type", "").split(";", 1)[0].lower()
    extension = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}.get(media_type)
    if not extension:
        raise HTTPException(status_code=415, detail="Choisissez une image PNG, JPEG ou WebP.")
    if request.headers.get("content-length") and int(request.headers["content-length"]) > 10_000_000:
        raise HTTPException(status_code=413, detail="L’image doit faire moins de 10 Mo.")
    content = await request.body()
    if not content or len(content) > 10_000_000:
        raise HTTPException(status_code=413, detail="L’image doit faire moins de 10 Mo.")
    signatures = {"png": content.startswith(b"\x89PNG\r\n\x1a\n"), "jpg": content.startswith(b"\xff\xd8\xff"), "webp": content.startswith(b"RIFF") and content[8:12] == b"WEBP"}
    if not signatures[extension]:
        raise HTTPException(status_code=415, detail="Le fichier ne correspond pas à une image valide.")
    try:
        if provider in ("kandinsky", "wan_end", "director"):
            return {"name": await upload_start_image(content, extension, loopback_only=True)}
        return {"name": await upload_start_image(content, extension)}
    except ConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502, detail=f"Impossible d’envoyer l’image à ComfyUI : {exc}") from exc


@app.get("/api/jobs")
def history() -> list[dict]:
    return list_jobs()


async def read_job(job_id: UUID) -> dict:
    archived = archive_path(str(job_id)).is_file()
    provider = None if archived else job_provider(str(job_id))
    if provider == "wangp":
        return await wangp_video.read_job(str(job_id))
    if provider == "runway":
        return await runway_status(str(job_id))
    if provider == "minimax":
        raise HTTPException(404,detail="Le MP4 MiniMax n’est plus dans les archives locales.")
    cancellation = job_cancel_state(str(job_id)) if provider in LOCAL_PROVIDERS else None
    if cancellation == "cancelled":
        return {"status": "cancelled"}
    try:
        # Preserve normal history/readback, including an MP4 that finished before
        # cancellation could take effect. Only cancelled work uses the new API.
        if provider in {"kandinsky", "wan_rapid"} or cancellation:
            result = await get_job(str(job_id), loopback_only=True, reconcile_local=not cancellation)
        else:
            result = await get_job(str(job_id), reconcile_local=True)
        if cancellation == "stopping" and result["status"] in {"queued", "running"}:
            if await stopped_job_absent(str(job_id)):
                # Race-proof against a render finishing between history and the
                # native job lookup: check for newly recorded MP4/error again.
                result = await get_job(str(job_id), loopback_only=True)
                if result["status"] == "queued":
                    result = {"status": "cancelled"}
            else:
                result = {"status": "stopping"}
        if result["status"] == "cancelled" and provider in LOCAL_PROVIDERS:
            set_job_cancel_state(str(job_id), "cancelled")
        return {**result, "provider": "kandinsky"} if provider == "kandinsky" else result
    except ConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ArchiveError as exc:
        raise HTTPException(status_code=507, detail=str(exc)) from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502, detail=f"Impossible de lire la tâche ComfyUI : {exc}") from exc


@app.get("/api/jobs/{job_id}")
async def job_status(job_id: UUID) -> dict:
    return await read_job(job_id)


@app.get("/api/jobs/{job_id}/video")
@app.head("/api/jobs/{job_id}/video", include_in_schema=False)
async def job_video(job_id: UUID) -> FileResponse:
    path = archive_path(str(job_id))
    if not path.is_file():
        job = await read_job(job_id)
        if job["status"] != "completed":
            raise HTTPException(status_code=404, detail="Vidéo indisponible pour cette tâche.")
    return FileResponse(path, media_type="video/mp4", filename=path.name, content_disposition_type="inline")


@app.get("/api/montage/clips")
def montage_clips() -> list[dict]:
    """Only locally archived files can enter the timeline."""
    clips = []
    for job in list_jobs(limit=500):
        try:
            job_id = UUID(job["id"])
        except (ValueError, TypeError):
            continue
        if archive_path(str(job_id)).is_file():
            clips.append({"id": str(job_id), "title": job["prompt"]})
    return clips


@app.get("/api/montage/clips/{job_id}/video")
@app.head("/api/montage/clips/{job_id}/video", include_in_schema=False)
def montage_video(job_id: UUID) -> FileResponse:
    path = archive_path(str(job_id))
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Le MP4 n’est plus dans les archives locales.")
    return FileResponse(path, media_type="video/mp4")


app.include_router(reference_discovery_router)
app.include_router(scenario_router)
app.include_router(casting_router)
app.include_router(design_router)
app.include_router(stills_router)
app.include_router(blender_router)
app.include_router(preview_export_router)
app.include_router(montage_pro_router)
app.include_router(sound_studio_router)
app.include_router(kdenlive_router)
app.include_router(minimax_router)
app.include_router(kandinsky_router)
app.include_router(kandinsky_lora_router)
app.include_router(kandinsky_training_router)
app.include_router(runway_router)
app.include_router(video_cancel_router)
app.include_router(serrure_router)
app.include_router(wan_rapid_router)
app.include_router(voice_router)
app.include_router(audiobook_router)
app.include_router(wangp_video.router)


# Keep API routes ahead of the optional local static interface.
if SERVE_UI:
    app.mount("/", StaticFiles(directory=UI_PATH, html=True), name="studio")
