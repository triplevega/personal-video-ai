"""Kandinsky 6 Lite Distill INT8 through the local Kandinsky T8 nodes."""
import json
from pathlib import Path
from secrets import randbits
from uuid import UUID
from typing import Literal

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .comfyui import ConfigurationError, local_engine_url
from .store import record_job
from .kandinsky_lora import FILENAME, Variant, checked_lora, diffusion_file

router = APIRouter(prefix="/api/kandinsky")
ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / "workflows"
RENDER = json.loads((ROOT / "config/kandinsky-render.json").read_text(encoding="utf-8"))
START_IMAGE = r"^personal-video-ai-[0-9a-f]{32}\.(png|jpg|webp)$"


class KandinskyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prompt: str = Field(min_length=1, max_length=4000)
    audio_prompt: str = Field(default="", max_length=500)
    start_image: str | None = Field(default=None, pattern=START_IMAGE)
    quality: Literal["fast", "detailed", "maximum"] = "detailed"
    video_format: Literal["landscape", "portrait", "square"] = "landscape"
    duration_seconds: Literal[2, 3, 5] = 5
    with_audio: bool = True
    seed: int | None = Field(default=None, ge=0, le=2**32-1, strict=True)

    variant: Variant = "distill"
    lora_id: str | None = Field(default=None, pattern="^" + FILENAME + "$")
    lora_strength: float = Field(default=0.8, ge=0.05, le=1.5, allow_inf_nan=False)

    @field_validator("prompt")
    @classmethod
    def nonblank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Décris le plan avant de le lancer.")
        return value


def build_workflow(request: KandinskyRequest, seed: int | None = None, lora_name: str | None = None) -> dict:
    name = "image" if request.start_image else "text"
    graph = json.loads((WORKFLOWS / f"kandinsky_{name}_api.json").read_text(encoding="utf-8"))
    sampler, save = ("12", "19") if request.start_image else ("8", "12")
    width, height = RENDER["profiles"][request.quality]["sizes"][request.video_format]
    graph["7"]["inputs"].update(width=width, height=height, length=RENDER["frames_by_duration"][str(request.duration_seconds)], fps=RENDER["fps"])
    graph["5"]["inputs"].update(video_caption=request.prompt, audio_caption=request.audio_prompt.strip() if request.with_audio else "")
    graph[sampler]["inputs"]["seed"] = seed if seed is not None else (request.seed if request.seed is not None else randbits(32))
    graph[save]["inputs"]["filename_prefix"] = "v-studio-kandinsky/plan"
    if request.variant == "base":
        graph["1"]["inputs"]["unet_name"] = diffusion_file("base")
        graph[sampler]["class_type"] = "KSampler"
        graph[sampler]["inputs"].update(steps=50,cfg=5.0)
        graph["4"]["inputs"].update(scaling_factor=0.5302,model_variant="base")
    if lora_name is not None:
        graph["60"] = {"class_type":"LoraLoaderModelOnly","inputs":{
            "model":["1",0], "lora_name":lora_name, "strength_model":request.lora_strength,
        }}
        graph[sampler]["inputs"]["model"] = ["60",0]
    if request.start_image:
        graph["8"]["inputs"]["image"] = request.start_image
        graph["9"]["inputs"].update(width=width, height=height)
    if not request.with_audio:
        # Keep the joint sampler; omit the audio decode and its optional mux input.
        audio_decode, create_video = ("15", "18") if request.start_image else ("10", "11")
        del graph["4"], graph[audio_decode], graph[create_video]["inputs"]["audio"]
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
        if node_id not in graph:
            continue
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
    if "60" in graph and isinstance(errors, dict) and "60" in errors:
        return "ComfyUI refuse le LoRA sélectionné. Vérifie que le nœud Load LoRA Model Only est disponible, puis actualise les LoRA."
    top = data.get("error")
    if isinstance(top, dict) and top.get("type") in {"invalid_prompt", "missing_node_type", "node_not_found"}:
        return "Vérifie que Kandinsky T8 0.1.4 ou plus récent est chargé et que ComfyUI est à jour."
    return "ComfyUI refuse le workflow Kandinsky. Vérifie l’extension et les modèles ; la console ComfyUI affiche le détail."


@router.post("/generate", status_code=202)
async def generate(request: KandinskyRequest) -> dict[str, str | int]:
    try:
        base = local_engine_url()
    except ConfigurationError as exc:
        raise HTTPException(503, detail=str(exc)) from exc
    try:
        seed = request.seed if request.seed is not None else randbits(32)
        async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
            lora_name = await (checked_lora(client, base, request.lora_id, "base") if request.variant=="base" else checked_lora(client, base, request.lora_id)) if request.lora_id else None
            graph = build_workflow(request, seed, lora_name)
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
    except (httpx.HTTPError, OSError, ValueError, TypeError, KeyError) as exc:
        raise HTTPException(502, detail="ComfyUI local ne répond pas ou n’a pas confirmé le plan Kandinsky.") from exc
    record_job(job_id, request.prompt, request.video_format, request.duration_seconds, request.quality, provider="kandinsky", seed=seed)
    return {"prompt_id": job_id, "status": "queued", "seed": seed}
