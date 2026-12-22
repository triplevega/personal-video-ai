"""Offline local image workshop and its own per-installation PNG library."""
import asyncio
import json
import os
import re
import secrets
import sqlite3
from contextlib import contextmanager, suppress
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Literal
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator, model_validator

from .casting import MAX_PNG, SAVE_NODE, build_casting_workflow, engine_url, history
from .design import InputName, PNG, PREFIX as INPUT_FOLDER
from .still_models import DEFAULT, FLUX, discover
from . import atomic_images

router = APIRouter(prefix="/api/stills")
ROOT = Path(__file__).resolve().parents[2] / "data"
DB = ROOT / "stills.sqlite3"
ARCHIVES = ROOT / "stills"
OUTPUT_FOLDER = "v-studio-images"
ImageFormat = Literal["landscape", "portrait", "square"]
Quality = Literal["preview", "detail"]
FORMATS = {
    "preview": {"landscape": (640, 384), "portrait": (384, 640), "square": (512, 512)},
    "detail": {"landscape": (896, 512), "portrait": (512, 896), "square": (768, 768)},
}
# Shared with the bundled React UI; saved look IDs stay stable.
LOOK_CATALOG = Path(__file__).resolve().parents[2] / "config" / "image-look-presets.json"
LOOKS = {"neutral": ""}
for group in json.loads(LOOK_CATALOG.read_text(encoding="utf-8")):
    for preset in group["presets"]:
        LOOKS[preset["id"]] = preset["prefix"]
SEED_MAX = 2**32-1
ATOMIC_TASKS: dict[UUID, asyncio.Task] = {}
MAX_REFERENCES = 6
ReferenceRole = Literal["character", "decor", "lighting"]
ROLE_GUIDANCE = {
    "character": "Use the character's identity, facial features, silhouette and outfit, not the background or lighting.",
    "decor": "Use the location's architecture, objects and materials, not its people or lighting.",
    "lighting": "Use only the lighting direction, contrast, atmosphere and color palette, not its people or architecture.",
}


class StillReference(BaseModel):
    source: InputName
    role: ReferenceRole
    note: str = Field(default="", max_length=180)


class StillRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=1800)
    image_format: ImageFormat = "landscape"
    quality: Quality = "preview"
    look: str = Field(default="neutral", json_schema_extra={"enum": list(LOOKS)})
    seed: int | None = Field(default=None, ge=0, le=SEED_MAX)
    reference: InputName | None = None
    model: str = Field(default=DEFAULT, max_length=512)
    extra_references: list[StillReference] = Field(default_factory=list, max_length=MAX_REFERENCES)

    @model_validator(mode="after")
    def check_references(self):
        names = ([self.reference] if self.reference else []) + [ref.source for ref in self.extra_references]
        if len(names) > MAX_REFERENCES:
            raise ValueError("Six références maximum par rendu.")
        if len(set(names)) != len(names):
            raise ValueError("Chaque référence doit être une image distincte.")
        if self.model == atomic_images.MODEL and names:
            raise ValueError("L’API locale Atomic Chat accepte uniquement le texte ; les références restent dans ComfyUI.")
        if self.extra_references and self.model not in FLUX:
            raise ValueError("Les références par rôle nécessitent FLUX.2 Klein.")
        return self

    @field_validator("model")
    @classmethod
    def known_model(cls, value: str) -> str:
        if value not in FLUX and value not in ("z-image-turbo", atomic_images.MODEL) and not (value.startswith("sd:") and value.lower().endswith(".safetensors")):
            raise ValueError("Choisis un modèle d’image compatible.")
        return value

    @field_validator("look")
    @classmethod
    def known_look(cls, value: str) -> str:
        if value not in LOOKS:
            raise ValueError("Choisis un style dans la liste.")
        return value

    @field_validator("prompt")
    @classmethod
    def nonblank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Écris une description.")
        return value


@contextmanager
def connection():
    DB.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB, timeout=5)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS stills (
                id TEXT PRIMARY KEY, created_at TEXT NOT NULL, prompt TEXT NOT NULL,
                image_format TEXT NOT NULL, quality TEXT NOT NULL, look TEXT NOT NULL,
                seed INTEGER NOT NULL, has_reference INTEGER NOT NULL,
                state TEXT NOT NULL DEFAULT 'queued', error TEXT,
                model TEXT NOT NULL DEFAULT 'flux-klein', model_file TEXT, reference_roles TEXT
            )""")
            # Preserve existing PNGs and metadata; historical renders used Klein 4B.
            columns = {row["name"] for row in conn.execute("PRAGMA table_info(stills)")}
            if not {"model", "model_file", "reference_roles"} <= columns:
                conn.execute("BEGIN IMMEDIATE")
                columns = {row["name"] for row in conn.execute("PRAGMA table_info(stills)")}
                if "model" not in columns:
                    conn.execute("ALTER TABLE stills ADD COLUMN model TEXT NOT NULL DEFAULT 'flux-klein'")
                if "model_file" not in columns:
                    conn.execute("ALTER TABLE stills ADD COLUMN model_file TEXT")
                if "reference_roles" not in columns:
                    conn.execute("ALTER TABLE stills ADD COLUMN reference_roles TEXT")
            yield conn
    finally:
        conn.close()


def local_path(job: UUID) -> Path:
    return ARCHIVES / (str(job) + ".png")


def dto(job: dict) -> dict:
    # The file on disk is the source of truth for "ready", even after shutdown.
    out = dict(job)
    out["has_reference"] = bool(out["has_reference"])
    out["reference_roles"] = json.loads(out["reference_roles"]) if out.get("reference_roles") else (["composition"] if out["has_reference"] else [])
    out["image_url"] = None
    if local_path(UUID(out["id"])).is_file():
        out["state"] = "ready"
        out["image_url"] = f"/api/stills/jobs/{out['id']}/file"
    elif out["state"] == "ready":
        out["state"] = "failed"
        out["error"] = "Le PNG n’est plus dans la bibliothèque locale."
    return out


def set_state(job: UUID, state: str, error: str | None = None):
    with connection() as conn:
        conn.execute("UPDATE stills SET state = ?, error = ? WHERE id = ?", (state, error, str(job)))


def known(job: UUID) -> dict:
    with connection() as conn:
        found = conn.execute("SELECT * FROM stills WHERE id = ?", (str(job),)).fetchone()
    if found is None:
        raise HTTPException(404, detail="Cette image ne fait pas partie de la bibliothèque v studio.")
    return dict(found)


def graph(body: StillRequest, seed: int, selected: dict) -> dict:
    width, height = FORMATS[body.quality][body.image_format]
    style = LOOKS[body.look]
    edit = "Use the reference image as the starting composition. Follow the requested changes. " if body.reference else ""
    if body.extra_references:
        instructions = ["Create one coherent image, not a collage or a contact sheet. Use each numbered reference only for its assigned role."]
        if body.reference:
            instructions.append("Reference image 1: use the starting composition and framing.")
        for i, ref in enumerate(body.extra_references, start=2 if body.reference else 1):
            note = f" Artist's specific guidance: {ref.note.strip()}." if ref.note.strip() else ""
            instructions.append(f"Reference image {i}: {ROLE_GUIDANCE[ref.role]}{note}")
        edit = " ".join(instructions) + " Scene to create: "
    if body.model == "z-image-turbo":
        def node(kind, **inputs):
            return {"class_type": kind, "inputs": inputs}
        return {
            "1": node("UNETLoader", unet_name=selected["file"], weight_dtype="default"),
            "2": node("CLIPLoader", clip_name=selected["encoder"], type="lumina2", device="default"),
            "3": node("VAELoader", vae_name=selected["vae"]),
            "4": node("CLIPTextEncode", clip=["2", 0], text=style + body.prompt),
            "5": node("ConditioningZeroOut", conditioning=["4", 0]),
            "6": node("EmptySD3LatentImage", width=width, height=height, batch_size=1),
            "7": node("ModelSamplingAuraFlow", model=["1", 0], shift=3.0),
            "10": node("KSampler", model=["7", 0], positive=["4", 0], negative=["5", 0],
                       latent_image=["6", 0], seed=seed, steps=8, cfg=1.0,
                       sampler_name="res_multistep", scheduler="simple", denoise=1.0),
            "12": node("VAEDecode", samples=["10", 0], vae=["3", 0]),
            SAVE_NODE: node("SaveImage", filename_prefix=f"{OUTPUT_FOLDER}/image", images=["12", 0]),
        }
    if body.model.startswith("sd:"):
        # Native SD/SDXL checkpoint, not a split diffusion model or an inpaint checkpoint.
        def node(kind, **inputs):
            return {"class_type": kind, "inputs": inputs}
        g = {
            "1": node("CheckpointLoaderSimple", ckpt_name=selected["file"]),
            "4": node("CLIPTextEncode", clip=["1", 1], text=style + body.prompt),
            "5": node("CLIPTextEncode", clip=["1", 1], text=""),
            "6": node("EmptyLatentImage", width=width, height=height, batch_size=1),
            "10": node("KSampler", model=["1", 0], positive=["4", 0], negative=["5", 0],
                       latent_image=["6", 0], seed=seed, steps=20 if body.quality == "preview" else 30,
                       cfg=7.0, sampler_name="euler", scheduler="normal", denoise=1.0),
            "12": node("VAEDecode", samples=["10", 0], vae=["1", 2]),
            SAVE_NODE: node("SaveImage", filename_prefix=f"{OUTPUT_FOLDER}/image", images=["12", 0]),
        }
        if body.reference:
            g["13"] = node("LoadImage", image=f"{INPUT_FOLDER}/{body.reference}")
            g["14"] = node("ImageScale", image=["13", 0], upscale_method="lanczos", width=width, height=height, crop="center")
            g["15"] = node("VAEEncode", pixels=["14", 0], vae=["1", 2])
            g["10"]["inputs"].update(latent_image=["15", 0], denoise=0.65)
            del g["6"]
        return g
    g = build_casting_workflow(edit + style + body.prompt, seed)
    g["1"]["inputs"]["unet_name"] = selected["file"]
    g["2"]["inputs"]["clip_name"] = selected["encoder"]
    g["3"]["inputs"]["vae_name"] = selected["vae"]
    if FLUX[body.model][4]:
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": ""}}
        g["9"]["inputs"]["steps"] = 20 if body.quality == "preview" else 50
        g["10"]["inputs"]["cfg"] = 4.0
    for node in ("6", "9"):
        g[node]["inputs"].update(width=width, height=height)
    g[SAVE_NODE]["inputs"]["filename_prefix"] = f"{OUTPUT_FOLDER}/image"
    # Native ReferenceLatent appends each reference to the conditioning list.
    # The numbered prompt uses exactly this ordering; individual images are not merged.
    refs = ([body.reference] if body.reference else []) + [ref.source for ref in body.extra_references]
    positive, negative = ["4", 0], ["5", 0]
    for i, name in enumerate(refs):
        a, b, c, d = [str(13 + i * 4 + j) for j in range(4)]
        g[a] = {"class_type": "LoadImage", "inputs": {"image": f"{INPUT_FOLDER}/{name}"}}
        g[b] = {"class_type": "VAEEncode", "inputs": {"pixels": [a, 0], "vae": ["3", 0]}}
        g[c] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": positive, "latent": [b, 0]}}
        g[d] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": negative, "latent": [b, 0]}}
        positive, negative = [c, 0], [d, 0]
    if refs:
        g["10"]["inputs"].update(positive=positive, negative=negative)
    return g


def output_file(entry: dict) -> str | None:
    for descriptor in (((entry.get("outputs") or {}).get(SAVE_NODE) or {}).get("images") or []):
        name = descriptor.get("filename")
        if (descriptor.get("type") == "output" and descriptor.get("subfolder") == OUTPUT_FOLDER and
                isinstance(name, str) and re.fullmatch(r"image_[0-9]{5,12}_\.png", name)):
            return name
    return None


async def archive(client: httpx.AsyncClient, base: str, job: UUID, filename: str):
    dest = local_path(job)
    if dest.is_file():
        return
    temp = None
    try:
        ARCHIVES.mkdir(parents=True, exist_ok=True)
        async with client.stream("GET", f"{base}/view", params={"filename": filename, "subfolder": OUTPUT_FOLDER, "type": "output"}) as response:
            response.raise_for_status()
            with NamedTemporaryFile(dir=ARCHIVES, suffix=".part", delete=False) as handle:
                temp = Path(handle.name)
                size = 0
                header = b""
                async for chunk in response.aiter_bytes(chunk_size=65536):
                    size += len(chunk)
                    if size > MAX_PNG:
                        raise HTTPException(413, detail="Le PNG est trop lourd pour la bibliothèque.")
                    if len(header) < 8:
                        header = (header + chunk)[:8]
                        if len(header) == 8 and header != PNG:
                            raise ValueError("Image is not PNG")
                    handle.write(chunk)
                if header != PNG:
                    raise ValueError("Incomplete PNG")
        os.replace(temp, dest)
    except OSError as error:
        raise HTTPException(507, detail="Impossible de sauvegarder le PNG dans le dossier data du studio.") from error
    finally:
        if temp is not None:
            with suppress(OSError):
                temp.unlink(missing_ok=True)


@router.get("/models")
async def models():
    try:
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            return await discover(client, engine_url())
    except (httpx.HTTPError, ValueError, AttributeError) as error:
        raise HTTPException(502, detail="Ouvre ComfyUI puis actualise la liste des modèles.") from error


@router.get("/atomic-status")
async def atomic_status():
    return await atomic_images.probe()


async def atomic_worker(job: UUID, body: StillRequest, seed: int):
    temp = None
    try:
        w, h = FORMATS[body.quality][body.image_format]
        png = await atomic_images.render(LOOKS[body.look] + body.prompt, w, h, seed)
        ARCHIVES.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=ARCHIVES, suffix=".part", delete=False) as handle:
            temp = Path(handle.name)
            handle.write(png)
        os.replace(temp, local_path(job))
        set_state(job, "ready")
    except asyncio.CancelledError:
        set_state(job, "failed", "Le studio a été fermé pendant le calcul Atomic Chat.")
        raise
    except HTTPException as error:
        set_state(job, "failed", str(error.detail))
    except (OSError, sqlite3.Error):
        set_state(job, "failed", "Impossible d’archiver le PNG Atomic Chat sur le disque.")
    finally:
        if temp is not None:
            with suppress(OSError):
                temp.unlink(missing_ok=True)
        ATOMIC_TASKS.pop(job, None)


async def queue_atomic(body: StillRequest, seed: int):
    if ATOMIC_TASKS:
        raise HTTPException(409, "Un rendu Atomic Chat est déjà en cours dans le studio.")
    # Reserve synchronously before the task can run and another request arrives.
    job = uuid4()
    with connection() as conn:
        conn.execute("""INSERT INTO stills (id,created_at,prompt,image_format,quality,look,seed,has_reference,model,model_file,reference_roles)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
            (str(job), datetime.now(timezone.utc).isoformat(), body.prompt, body.image_format,
             body.quality, body.look, seed, 0, atomic_images.MODEL, None, "[]"))
    ATOMIC_TASKS[job] = asyncio.create_task(atomic_worker(job, body, seed))
    return dto(known(job))


@router.post("/generate", status_code=202)
async def generate(body: StillRequest):
    if body.model == "z-image-turbo" and body.reference:
        raise HTTPException(422, detail="Z-Image Turbo utilise le texte seul dans cet atelier. Choisis FLUX ou SD pour partir de la référence.")
    seed = body.seed if body.seed is not None else secrets.randbits(32)
    if body.model == atomic_images.MODEL:
        return await queue_atomic(body, seed)
    base = engine_url()
    try:
        async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
            catalog = await discover(client, base)
            selected = next((entry for entry in catalog if entry["id"] == body.model), None)
            if selected is None or not selected["ready"]:
                missing = ", ".join(selected["missing"]) if selected else body.model.removeprefix("sd:")
                raise HTTPException(424, detail="Modèle ou composants absents de ComfyUI : " + missing)
            response = await client.post(f"{base}/prompt", json={"prompt": graph(body, seed, selected)})
            if response.status_code == 400:
                raise HTTPException(422, detail="ComfyUI refuse ce workflow. Vérifie que le modèle sélectionné est compatible et que ses composants sont installés.")
            response.raise_for_status()
            payload = response.json()
            job = UUID(str(payload.get("prompt_id")))
    except (httpx.HTTPError, ValueError, AttributeError) as error:
        raise HTTPException(502, detail="ComfyUI local ne répond pas ou n’a pas accepté l’image.") from error
    try:
        with connection() as conn:
            conn.execute("""INSERT INTO stills (id,created_at,prompt,image_format,quality,look,seed,has_reference,model,model_file,reference_roles)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                (str(job), datetime.now(timezone.utc).isoformat(), body.prompt, body.image_format,
                 body.quality, body.look, seed, int(bool(body.reference or body.extra_references)), body.model, selected["file"],
                 json.dumps((["composition"] if body.reference else []) + [ref.role for ref in body.extra_references])))
    except (OSError, sqlite3.Error) as error:
        raise HTTPException(507, detail="Le rendu a été envoyé à ComfyUI mais le studio ne peut pas écrire dans data.") from error
    return dto(known(job))


@router.get("/jobs")
def library(limit: int = Query(30, ge=1, le=50), offset: int = Query(0, ge=0)) -> list[dict]:
    with connection() as conn:
        rows = conn.execute("SELECT * FROM stills ORDER BY created_at DESC LIMIT ? OFFSET ?", (limit, offset)).fetchall()
    return [dto(dict(row)) for row in rows]


@router.get("/jobs/{job}")
async def status(job: UUID):
    existing = known(job)
    if existing["state"] != "queued" or local_path(job).is_file():
        return dto(existing)
    if existing.get("model") == atomic_images.MODEL:
        if job not in ATOMIC_TASKS:
            set_state(job, "failed", "Le serveur v studio a été redémarré pendant le rendu Atomic Chat.")
            return dto(known(job))
        return dto(existing)
    base = engine_url()
    try:
        async with httpx.AsyncClient(timeout=35, trust_env=False) as client:
            entry = await history(client, base, job)
            state = (entry.get("status") or {}).get("status_str")
            if state == "success":
                name = output_file(entry)
                if name:
                    await archive(client, base, job, name)
                    set_state(job, "ready")
                else:
                    set_state(job, "failed", "ComfyUI n’a pas renvoyé le PNG attendu.")
            elif state == "error":
                set_state(job, "failed", "Le calcul a échoué. Vérifie les modèles ou essaie le profil Essai, moins gourmand en mémoire.")
    except (httpx.HTTPError, ValueError) as error:
        raise HTTPException(502, detail="Impossible de lire le rendu dans ComfyUI. Réessaie après l’avoir relancé.") from error
    return dto(known(job))


@router.get("/jobs/{job}/file")
def download(job: UUID):
    known(job)
    path = local_path(job)
    if not path.is_file():
        raise HTTPException(404, detail="Le PNG n’est pas encore sauvegardé.")
    return FileResponse(path, media_type="image/png", headers={"Cache-Control": "private, max-age=3600"})
