"""Kandinsky 6 Lite Distill INT8 through the local Kandinsky T8 nodes."""
import json
from pathlib import Path
from secrets import randbits
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

from .comfyui import ConfigurationError, local_engine_url
from .store import record_job

router = APIRouter(prefix="/api/kandinsky")
WORKFLOWS = Path(__file__).resolve().parents[2] / "workflows"
START_IMAGE = r"^personal-video-ai-[0-9a-f]{32}\.(png|jpg|webp)$"


class KandinskyRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)
    audio_prompt: str = Field(default="", max_length=500)
    start_image: str | None = Field(default=None, pattern=START_IMAGE)

    @field_validator("prompt")
    @classmethod
    def nonblank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Décris le plan avant de le lancer.")
        return value


def build_workflow(request: KandinskyRequest, seed: int | None = None) -> dict:
    name = "image" if request.start_image else "text"
    graph = json.loads((WORKFLOWS / f"kandinsky_{name}_api.json").read_text(encoding="utf-8"))
    sampler, save = ("12", "19") if request.start_image else ("8", "12")
    graph["5"]["inputs"].update(video_caption=request.prompt, audio_caption=request.audio_prompt.strip())
    graph[sampler]["inputs"]["seed"] = randbits(32) if seed is None else seed
    graph[save]["inputs"]["filename_prefix"] = "v-studio-kandinsky/plan"
    if request.start_image:
        graph["8"]["inputs"]["image"] = request.start_image
    return graph


def validation_message(data: object, graph: dict) -> str:
    if not isinstance(data, dict):
        data = {}
    errors = data.get("node_errors") or {}
    missing = []
    models = {
        "1": ("unet_name",),
        "2": ("clip_name1", "clip_name2"),
        "3": ("vae_name",),
        "4": ("tod_vae", "bigvgan_dir"),
    }
    for node_id, fields in models.items():
        bucket = errors.get(node_id, {}) if isinstance(errors, dict) else {}
        for error in bucket.get("errors", []) if isinstance(bucket, dict) else []:
            if not isinstance(error, dict):
                continue
            extra = error.get("extra_info")
            key = extra.get("input_name") if isinstance(extra, dict) else None
            if error.get("type") == "value_not_in_list" and key in fields:
                filename = graph[node_id]["inputs"][key]
                if filename not in missing:
                    missing.append(filename)
    if missing:
        return ("ComfyUI ne trouve pas : " + ", ".join(missing) +
                ". Vérifie le dossier des modèles ou le bouton « Download models » du workflow Kandinsky T8.")
    top = data.get("error")
    if isinstance(top, dict) and top.get("type") in {"invalid_prompt", "missing_node_type", "node_not_found"}:
        return "Vérifie que Kandinsky T8 0.1.4 ou plus récent est chargé et que ComfyUI est à jour."
    return "ComfyUI refuse le workflow Kandinsky. Vérifie l’extension et les modèles ; la console ComfyUI affiche le détail."


@router.post("/generate", status_code=202)
async def generate(request: KandinskyRequest) -> dict[str, str]:
    try:
        base = local_engine_url()
    except ConfigurationError as exc:
        raise HTTPException(503, detail=str(exc)) from exc
    try:
        graph = build_workflow(request)
        async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
            response = await client.post(f"{base}/prompt", json={"prompt": graph})
            if response.status_code == 400:
                try:
                    detail = response.json()
                except ValueError:
                    detail = None
                raise HTTPException(422, detail=validation_message(detail, graph))
            response.raise_for_status()
            result = response.json()
        job_id = str(UUID(result["prompt_id"]))
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as exc:
        raise HTTPException(502, detail="ComfyUI local ne répond pas ou n’a pas confirmé le plan Kandinsky.") from exc
    record_job(job_id, request.prompt, "landscape", 5, None, provider="kandinsky")
    return {"prompt_id": job_id, "status": "queued"}
