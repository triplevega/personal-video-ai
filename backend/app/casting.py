"""Local FLUX.2 Klein 4B still-image casting, separate from Wan video jobs."""
import re
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .comfyui import ConfigurationError, load_settings

router = APIRouter(prefix="/api/casting")
PREFIX = "v-studio-casting"
SAVE_NODE = "90"
CASTING_SIZES = {"preview": (512, 640), "photo": (768, 1024)}
MAX_PNG = 10_000_000
MODEL = "flux-2-klein-4b-fp8.safetensors"
ENCODER = "qwen_3_4b.safetensors"
VAE = "flux2-vae.safetensors"


class CastingRequest(BaseModel):
    prompt: str = Field(min_length=10, max_length=2800)
    seed: int = Field(ge=0, le=2**32-1)
    reference_job: UUID | None = None
    quality: Literal["preview", "photo"] = "preview"


def engine_url() -> str:
    try:
        parts = urlsplit(str(load_settings().get("comfyui_url", "http://127.0.0.1:8188")).strip().rstrip("/"))
        port = parts.port if parts.port is not None else 80
    except (ConfigurationError, ValueError) as error:
        raise HTTPException(503, detail="Vérifie l’adresse du moteur ComfyUI dans les réglages locaux.") from error
    if (parts.scheme != "http" or parts.hostname not in ("127.0.0.1", "localhost", "::1") or
            parts.username is not None or parts.password is not None or parts.path or parts.query or parts.fragment or not port):
        raise HTTPException(503, detail="Le casting utilise uniquement une instance ComfyUI sur cet ordinateur.")
    host = "[::1]" if parts.hostname == "::1" else "127.0.0.1"
    return f"http://{host}:{port}"


def build_casting_workflow(prompt: str, seed: int, reference: str | None = None, quality: str = "preview") -> dict:
    # Native node layout from ComfyUI's 4B distilled Image Edit template,
    # One optional reference. Keep 4 steps for the distilled checkpoint.
    width, height = CASTING_SIZES[quality]
    def node(kind: str, **inputs) -> dict:
        return {"class_type": kind, "inputs": inputs}

    graph = {
        "1": node("UNETLoader", unet_name=MODEL, weight_dtype="default"),
        "2": node("CLIPLoader", clip_name=ENCODER, type="flux2", device="default"),
        "3": node("VAELoader", vae_name=VAE),
        "4": node("CLIPTextEncode", clip=["2", 0], text=prompt),
        "5": node("ConditioningZeroOut", conditioning=["4", 0]),
        "6": node("EmptyFlux2LatentImage", width=width, height=height, batch_size=1),
        "7": node("RandomNoise", noise_seed=seed),
        "8": node("KSamplerSelect", sampler_name="euler"),
        "9": node("Flux2Scheduler", width=width, height=height, steps=4),
        "10": node("CFGGuider", model=["1", 0], positive=["4", 0], negative=["5", 0], cfg=1),
        "11": node("SamplerCustomAdvanced", noise=["7", 0], guider=["10", 0], sampler=["8", 0],
                   sigmas=["9", 0], latent_image=["6", 0]),
        "12": node("VAEDecode", samples=["11", 0], vae=["3", 0]),
        SAVE_NODE: node("SaveImage", filename_prefix=f"{PREFIX}/portrait", images=["12", 0]),
    }
    if reference:
        graph["13"] = node("LoadImage", image=f"{PREFIX}/{reference} [output]")
        graph["14"] = node("VAEEncode", pixels=["13", 0], vae=["3", 0])
        graph["15"] = node("ReferenceLatent", conditioning=["4", 0], latent=["14", 0])
        graph["16"] = node("ReferenceLatent", conditioning=["5", 0], latent=["14", 0])
        graph["10"]["inputs"].update(positive=["15", 0], negative=["16", 0])
    return graph


def extract_portrait(entry: dict) -> str | None:
    outputs = entry.get("outputs") or {}
    for image in ((outputs.get(SAVE_NODE) or {}).get("images") or []):
        name = image.get("filename")
        if (image.get("type") == "output" and image.get("subfolder") == PREFIX and
                isinstance(name, str) and re.fullmatch(r"portrait_[0-9]{5,12}_\.png", name)):
            return name
    return None


async def history(client: httpx.AsyncClient, base: str, job: UUID) -> dict:
    result = await client.get(f"{base}/history/{job}")
    result.raise_for_status()
    payload = result.json()
    entry = payload.get(str(job)) if isinstance(payload, dict) else None
    return entry if isinstance(entry, dict) else {}


@router.post("/generate", status_code=202)
async def generate(body: CastingRequest):
    base = engine_url()
    try:
        async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
            reference = None
            if body.reference_job:
                first = await history(client, base, body.reference_job)
                reference = extract_portrait(first)
                if (first.get("status") or {}).get("status_str") != "success" or not reference:
                    raise HTTPException(404, detail="Le portrait de référence n’est plus disponible dans ComfyUI.")
            response = await client.post(f"{base}/prompt", json={"prompt": build_casting_workflow(body.prompt, body.seed, reference, body.quality)})
            if response.status_code == 400:
                raise HTTPException(422, detail="ComfyUI refuse le workflow. Vérifie sa mise à jour et les trois fichiers FLUX.2 Klein 4B indiqués dans le panneau.")
            response.raise_for_status()
            raw = response.json()
            job_id = UUID(str(raw.get("prompt_id")))
            return {"job_id": str(job_id)}
    except (httpx.HTTPError, ValueError, AttributeError) as error:
        raise HTTPException(502, detail="ComfyUI local ne répond pas ou n’a pas accepté le portrait.") from error


@router.get("/jobs/{job}")
async def status(job: UUID):
    base = engine_url()
    try:
        async with httpx.AsyncClient(timeout=12, trust_env=False) as client:
            entry = await history(client, base, job)
        state = (entry.get("status") or {}).get("status_str")
        if state == "success":
            if extract_portrait(entry):
                return {"status": "ready", "image_url": f"/api/casting/jobs/{job}/image"}
            return {"status": "failed", "detail": "ComfyUI n’a pas sauvegardé de portrait."}
        if state == "error":
            return {"status": "failed", "detail": "Le calcul a échoué. Vérifie la fenêtre ComfyUI : modèle manquant ou mémoire GPU insuffisante."}
        return {"status": "queued"}
    except (httpx.HTTPError, ValueError) as error:
        raise HTTPException(502, detail="Impossible de suivre le portrait dans ComfyUI.") from error


@router.get("/jobs/{job}/image")
async def image(job: UUID) -> Response:
    base = engine_url()
    try:
        payload = bytearray()
        async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
            entry = await history(client, base, job)
            name = extract_portrait(entry)
            if (entry.get("status") or {}).get("status_str") != "success" or not name:
                raise HTTPException(404, detail="Portrait introuvable.")
            async with client.stream("GET", f"{base}/view", params={"filename": name, "subfolder": PREFIX, "type": "output"}) as output:
                output.raise_for_status()
                async for chunk in output.aiter_bytes(chunk_size=65536):
                    payload.extend(chunk)
                    if len(payload) > MAX_PNG:
                        raise HTTPException(413, detail="Le portrait est trop lourd pour le jeu d’images.")
        if not payload.startswith(b"\x89PNG\r\n\x1a\n"):
            raise HTTPException(502, detail="Le portrait renvoyé n’est pas un PNG.")
        return Response(bytes(payload), media_type="image/png")
    except (httpx.HTTPError, ValueError) as error:
        raise HTTPException(502, detail="Impossible de lire le portrait dans ComfyUI.") from error
