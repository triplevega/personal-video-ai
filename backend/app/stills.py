"""Offline FLUX image workshop and its own per-installation PNG library."""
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
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator

from .casting import MAX_PNG, SAVE_NODE, build_casting_workflow, engine_url, history
from .design import InputName, PNG, PREFIX as INPUT_FOLDER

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


class StillRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=1800)
    image_format: ImageFormat = "landscape"
    quality: Quality = "preview"
    look: str = Field(default="neutral", json_schema_extra={"enum": list(LOOKS)})
    seed: int | None = Field(default=None, ge=0, le=SEED_MAX)
    reference: InputName | None = None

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
                state TEXT NOT NULL DEFAULT 'queued', error TEXT
            )""")
            yield conn
    finally:
        conn.close()


def local_path(job: UUID) -> Path:
    return ARCHIVES / (str(job) + ".png")


def dto(job: dict) -> dict:
    # The file on disk is the source of truth for "ready", even after shutdown.
    out = dict(job)
    out["has_reference"] = bool(out["has_reference"])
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


def graph(body: StillRequest, seed: int) -> dict:
    width, height = FORMATS[body.quality][body.image_format]
    style = LOOKS[body.look]
    edit = "Use the reference image as the starting composition. Follow the requested changes. " if body.reference else ""
    g = build_casting_workflow(edit + style + body.prompt, seed)
    for node in ("6", "9"):
        g[node]["inputs"].update(width=width, height=height)
    g[SAVE_NODE]["inputs"]["filename_prefix"] = f"{OUTPUT_FOLDER}/image"
    if body.reference:
        g["13"] = {"class_type": "LoadImage", "inputs": {"image": f"{INPUT_FOLDER}/{body.reference}"}}
        g["14"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["13", 0], "vae": ["3", 0]}}
        g["15"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["4", 0], "latent": ["14", 0]}}
        g["16"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["5", 0], "latent": ["14", 0]}}
        g["10"]["inputs"].update(positive=["15", 0], negative=["16", 0])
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


@router.post("/generate", status_code=202)
async def generate(body: StillRequest):
    base = engine_url()
    seed = body.seed if body.seed is not None else secrets.randbits(32)
    try:
        async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
            response = await client.post(f"{base}/prompt", json={"prompt": graph(body, seed)})
            if response.status_code == 400:
                raise HTTPException(422, detail="ComfyUI refuse le workflow. Vérifie les trois fichiers FLUX.2 Klein 4B et la version de ComfyUI.")
            response.raise_for_status()
            payload = response.json()
            job = UUID(str(payload.get("prompt_id")))
    except (httpx.HTTPError, ValueError, AttributeError) as error:
        raise HTTPException(502, detail="ComfyUI local ne répond pas ou n’a pas accepté l’image.") from error
    try:
        with connection() as conn:
            conn.execute("""INSERT INTO stills (id,created_at,prompt,image_format,quality,look,seed,has_reference)
                VALUES (?,?,?,?,?,?,?,?)""",
                (str(job), datetime.now(timezone.utc).isoformat(), body.prompt, body.image_format,
                 body.quality, body.look, seed, int(body.reference is not None)))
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
