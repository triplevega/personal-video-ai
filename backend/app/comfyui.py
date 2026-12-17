"""Minimal ComfyUI queue adapter for API-format workflows."""

import copy
import json
from contextlib import suppress
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import httpx
from anyio import open_file


ROOT = Path(__file__).resolve().parents[2]
ARCHIVE_DIR = ROOT / "data" / "clips"
FORMAT_SIZES = {
    "fast": {"landscape": (640, 352), "square": (512, 512), "portrait": (352, 640)},
    "detailed": {"landscape": (832, 480), "square": (640, 640), "portrait": (480, 832)},
}
DURATION_FRAMES = {2: 49, 3: 73}


class ConfigurationError(Exception):
    pass


def load_settings() -> dict[str, Any]:
    path = ROOT / "config" / "settings.json"
    if not path.is_file():
        raise ConfigurationError("Copiez config/settings.example.json vers config/settings.json et configurez votre workflow ComfyUI.")
    try:
        settings = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(settings, dict):
            raise ValueError("configuration invalide")
        return settings
    except (OSError, ValueError) as exc:
        raise ConfigurationError(f"Configuration illisible : {exc}") from exc


def build_workflow(settings: dict[str, Any], prompt: str, seed: int | None, video_format: str = "landscape", duration_seconds: int = 2, start_image: str | None = None, quality: str = "detailed") -> dict[str, Any]:
    relative = Path(str(settings.get("workflow_path", "")))
    if not relative.parts or relative.is_absolute() or ".." in relative.parts:
        raise ConfigurationError("workflow_path doit désigner un fichier relatif au projet.")
    path = (ROOT / relative).resolve()
    if not path.is_relative_to(ROOT) or not path.is_file():
        raise ConfigurationError(f"Workflow introuvable : {relative}")
    try:
        workflow = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(workflow, dict):
            raise ValueError("le workflow API doit être un objet JSON")
        workflow = copy.deepcopy(workflow)
        workflow[str(settings["prompt_node_id"])]["inputs"]["text"] = prompt
        width, height = FORMAT_SIZES[quality][video_format]
        video_inputs = workflow[str(settings.get("video_node_id", "55"))]["inputs"]
        video_inputs.update(width=width, height=height, length=DURATION_FRAMES[duration_seconds])
        if start_image:
            workflow["59"] = {"class_type": "LoadImage", "inputs": {"image": start_image}}
            video_inputs["start_image"] = ["59", 0]
        if seed is not None and settings.get("seed_node_id"):
            seed_input = str(settings.get("seed_input", "seed"))
            workflow[str(settings["seed_node_id"])]["inputs"][seed_input] = seed
        return workflow
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise ConfigurationError(f"Workflow invalide ou nœud configuré absent : {exc}") from exc


async def queue_generation(prompt: str, seed: int | None = None, video_format: str = "landscape", duration_seconds: int = 2, start_image: str | None = None, quality: str = "detailed") -> dict[str, Any]:
    settings = load_settings()
    workflow = build_workflow(settings, prompt, seed, video_format, duration_seconds, start_image, quality)
    url = str(settings.get("comfyui_url", "http://127.0.0.1:8188")).rstrip("/")
    async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
        response = await client.post(f"{url}/prompt", json={"prompt": workflow})
        response.raise_for_status()
        result = response.json()
    if not isinstance(result, dict) or not result.get("prompt_id"):
        raise ValueError("ComfyUI n'a pas renvoyé de prompt_id.")
    return {"prompt_id": result["prompt_id"], "status": "queued"}


async def upload_start_image(content: bytes, extension: str) -> str:
    settings = load_settings()
    url = str(settings.get("comfyui_url", "http://127.0.0.1:8188")).rstrip("/")
    name = f"personal-video-ai-{uuid4().hex}.{extension}"
    media_type = "image/jpeg" if extension == "jpg" else f"image/{extension}"
    async with httpx.AsyncClient(timeout=60, trust_env=False) as client:
        response = await client.post(f"{url}/upload/image", files={"image": (name, content, media_type)}, data={"type": "input", "overwrite": "false"})
        response.raise_for_status()
        result = response.json()
    returned_name = result.get("name") if isinstance(result, dict) else None
    if returned_name != name:
        raise ValueError("ComfyUI n'a pas confirmé l'image envoyée.")
    return name


class ArchiveError(Exception):
    """The local render copy could not be saved."""


def archive_path(job_id: str) -> Path:
    return ARCHIVE_DIR / f"{UUID(job_id)}.mp4"


def _completed(job_id: str) -> dict[str, str]:
    return {"status": "completed", "video_url": f"/api/jobs/{job_id}/video"}


def _mp4_output(entry: dict) -> dict[str, str] | None:
    for output in entry.get("outputs", {}).values():
        for file in output.get("images", []) + output.get("videos", []):
            filename = file.get("filename")
            if (
                isinstance(filename, str)
                and filename.lower().endswith(".mp4")
                and file.get("type", "output") == "output"
            ):
                return {
                    "filename": filename,
                    "subfolder": file.get("subfolder", ""),
                    "type": "output",
                }
    return None


async def _save_mp4(client: httpx.AsyncClient, url: str, params: dict[str, str], target: Path) -> None:
    # Never expose a clip until the transfer has completed. Each request gets a
    # separate temporary file so concurrent browser requests cannot corrupt it.
    partial = target.with_name(f".{target.stem}.{uuid4().hex}.part")
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        async with client.stream("GET", f"{url}/view", params=params) as response:
            response.raise_for_status()
            chunks = response.aiter_bytes(chunk_size=256 * 1024)
            first = await anext(chunks, b"")
            if len(first) < 12 or first[4:8] != b"ftyp":
                raise ValueError("ComfyUI n’a pas renvoyé un fichier MP4 valide.")
            async with await open_file(partial, "xb") as file:
                await file.write(first)
                async for chunk in chunks:
                    await file.write(chunk)
        try:
            partial.replace(target)
        except PermissionError:
            # Windows may lock the destination while another request reads a
            # copy which was already published by a concurrent download.
            if not target.is_file():
                raise
    except OSError as exc:
        raise ArchiveError("Impossible de sauvegarder le plan dans data/clips. Vérifiez l’espace disque et les droits d’écriture.") from exc
    finally:
        with suppress(OSError):
            partial.unlink(missing_ok=True)


async def get_job(job_id: str) -> dict[str, str]:
    """Get the status and save a completed MP4 locally the first time it is opened."""
    target = archive_path(job_id)
    if target.is_file():
        return _completed(job_id)
    settings = load_settings()
    url = str(settings.get("comfyui_url", "http://127.0.0.1:8188")).rstrip("/")
    async with httpx.AsyncClient(timeout=60, trust_env=False) as client:
        response = await client.get(f"{url}/history/{job_id}")
        response.raise_for_status()
        history = response.json()
        entry = history.get(job_id) if isinstance(history, dict) else None
        if not isinstance(entry, dict):
            return {"status": "queued"}
        state = entry.get("status", {}).get("status_str")
        if state != "success":
            return {"status": "failed" if state == "error" else "running"}
        params = _mp4_output(entry)
        if params is None:
            return {"status": "no_video"}
        if not target.is_file():
            await _save_mp4(client, url, params, target)
    return _completed(job_id)
