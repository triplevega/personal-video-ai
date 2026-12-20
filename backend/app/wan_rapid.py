"""A separate loopback-only ComfyUI pipeline for Rapid All-in-One v10 I2V."""
import asyncio
from secrets import randbits
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from .comfyui import ConfigurationError, local_engine_url
from .kandinsky import START_IMAGE
from .store import record_job
from .video_cancel import require_local_origin

router = APIRouter(prefix="/api/wan-rapid")
MODELS = {
    "q3": "wan2.2-i2v-rapid-aio-v10-nsfw-Q3_K.gguf",
    "q4": "wan2.2-i2v-rapid-aio-v10-nsfw-Q4_K.gguf",
}
TEXT_ENCODER = "umt5_xxl_fp8_e4m3fn_scaled.safetensors"
VAE = "wan_2.1_vae.safetensors"
SIZES = {
    "fast": {"landscape": (480, 272), "portrait": (272, 480), "square": (384, 384)},
    "detailed": {"landscape": (832, 480), "portrait": (480, 832), "square": (576, 576)},
}


class RapidRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    prompt: str = Field(min_length=1, max_length=4000)
    start_image: str = Field(pattern=START_IMAGE)
    quality: Literal["fast", "detailed"] = "fast"
    video_format: Literal["landscape", "portrait", "square"] = "landscape"
    duration_seconds: Literal[2, 3] = 2
    variant: Literal["q3", "q4"] = "q3"
    seed: int | None = Field(default=None, ge=0, le=2**32-1, strict=True)


def graph(body: RapidRequest, seed: int, model: str, clip: str, vae: str) -> dict:
    width, height = SIZES[body.quality][body.video_format]

    def node(kind, **inputs):
        return {"class_type": kind, "inputs": inputs}

    return {
        "1": node("UnetLoaderGGUF", unet_name=model),
        "2": node("CLIPLoader", clip_name=clip, type="wan", device="default"),
        "3": node("VAELoader", vae_name=vae),
        "4": node("LoadImage", image=body.start_image),
        "5": node("CLIPTextEncode", clip=["2", 0], text=body.prompt),
        "6": node("CLIPTextEncode", clip=["2", 0], text=""),
        "7": node("WanImageToVideo", positive=["5", 0], negative=["6", 0], vae=["3", 0],
                  start_image=["4", 0], width=width, height=height, length=16*body.duration_seconds+1, batch_size=1),
        "8": node("KSampler", model=["1", 0], positive=["7", 0], negative=["7", 1], latent_image=["7", 2],
                  seed=seed, steps=4, cfg=1.0, sampler_name="euler_ancestral", scheduler="beta", denoise=1.0),
        "9": node("VAEDecode", samples=["8", 0], vae=["3", 0]),
        "10": node("CreateVideo", images=["9", 0], fps=16.0),
        "11": node("SaveVideo", video=["10", 0], filename_prefix="v-studio-wan-rapid/plan",
                   format="mp4", **{"format.codec": "h264", "format.codec.encoding": "auto"}),
    }


async def options(client, base, node_name, field):
    reply = await client.get(f"{base}/object_info/{node_name}")
    if reply.status_code == 404:
        return None
    reply.raise_for_status()
    payload = reply.json()
    req = payload.get(node_name, {}).get("input", {}).get("required", {})
    data = req.get(field)
    if not isinstance(data, (tuple, list)) or not data or not isinstance(data[0], list):
        return None
    return data[0]


def installed(names, filename):
    before = [name for name in (names or []) if isinstance(name, str)
              and name.replace("\\", "/").rsplit("/", 1)[-1] == filename]
    return min(before, key=lambda x: (len(x), x)) if before else None


async def dependencies(client, base, variant):
    unets, clips, vaes = await asyncio.gather(
        options(client, base, "UnetLoaderGGUF", "unet_name"),
        options(client, base, "CLIPLoader", "clip_name"),
        options(client, base, "VAELoader", "vae_name"),
    )
    paths = (installed(unets, MODELS[variant]), installed(clips, TEXT_ENCODER), installed(vaes, VAE))
    missing = (["ComfyUI-GGUF : nœud UnetLoaderGGUF"] if unets is None else [])
    missing.extend(label for label, path in zip((MODELS[variant], TEXT_ENCODER, VAE), paths) if not path)
    return paths, missing


def engine():
    try:
        return local_engine_url()
    except ConfigurationError as exc:
        raise HTTPException(503, detail=str(exc)) from exc


@router.get("/status")
async def status(variant: Literal["q3", "q4"] = "q3"):
    base = engine()
    try:
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            _, missing = await dependencies(client, base, variant)
    except (httpx.HTTPError, ValueError, AttributeError) as exc:
        raise HTTPException(502, detail="Ouvre ComfyUI sur ce PC puis relance la vérification.") from exc
    return {"ready": not missing, "missing": missing}


@router.post("/generate", status_code=202)
async def render(request: Request, body: RapidRequest):
    require_local_origin(request)
    base = engine()
    seed = body.seed if body.seed is not None else randbits(32)
    try:
        async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
            paths, missing = await dependencies(client, base, body.variant)
            if missing:
                raise HTTPException(424, detail="Éléments absents dans ComfyUI : " + ", ".join(missing))
            workflow = graph(body, seed, *paths)
            result = await client.post(f"{base}/prompt", json={"prompt": workflow})
            if result.status_code == 400:
                raise HTTPException(422, detail="ComfyUI refuse le workflow Wan Rapid. Vérifie que le nœud GGUF est chargé et ouvre la console ComfyUI pour le détail.")
            result.raise_for_status()
            job_id = str(UUID(result.json()["prompt_id"]))
    except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError) as exc:
        raise HTTPException(502, detail="ComfyUI local n’a pas confirmé le rendu Wan Rapid.") from exc
    record_job(job_id, body.prompt, body.video_format, body.duration_seconds, body.quality, 4, provider="wan_rapid", seed=seed)
    return {"prompt_id": job_id, "status": "queued", "seed": seed}
