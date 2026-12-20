"""Minimal ComfyUI queue adapter for API-format workflows."""

import copy
import json
from contextlib import suppress
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4
from urllib.parse import urlsplit

import httpx
from anyio import open_file


ROOT = Path(__file__).resolve().parents[2]
ARCHIVE_DIR = ROOT / "data" / "clips"
FORMAT_SIZES = {
    "fast": {"landscape": (640, 352), "square": (512, 512), "portrait": (352, 640)},
    "detailed": {"landscape": (832, 480), "square": (640, 640), "portrait": (480, 832)},
    "maximum": {"landscape": (1280, 704), "square": (928, 928), "portrait": (704, 1280)},
}
DURATION_FRAMES = {2: 49, 3: 73}
MAX_QUALITY_DEFAULT_STEPS = 50


WAN_END_FRAME_NODE = "Wan22FirstLastFrameToVideoLatent"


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


def local_engine_url() -> str:
    """Resolve the configured engine, allowing only the local machine."""
    try:
        address = str(load_settings().get("comfyui_url", "http://127.0.0.1:8188")).strip().rstrip("/")
        parts = urlsplit(address)
        port = parts.port if parts.port is not None else 80
    except ValueError as exc:
        raise ConfigurationError("L’adresse locale de ComfyUI est invalide.") from exc
    if (parts.scheme != "http" or parts.hostname not in ("127.0.0.1", "localhost", "::1")
            or parts.username is not None or parts.password is not None
            or parts.path or parts.query or parts.fragment or not port):
        raise ConfigurationError("Ce mode utilise uniquement ComfyUI sur cet ordinateur.")
    host = "[::1]" if parts.hostname == "::1" else "127.0.0.1"
    return f"http://{host}:{port}"


def build_workflow(settings: dict[str, Any], prompt: str, seed: int | None, video_format: str = "landscape", duration_seconds: int = 2, start_image: str | None = None, quality: str = "detailed", sampling_steps: int | None = None, *, end_image: str | None = None) -> dict[str, Any]:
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
        video_node = workflow[str(settings.get("video_node_id", "55"))]
        video_inputs = video_node["inputs"]
        video_inputs.update(width=width, height=height, length=DURATION_FRAMES[duration_seconds])
        if start_image:
            workflow["59"] = {"class_type": "LoadImage", "inputs": {"image": start_image}}
            video_inputs["start_image"] = ["59", 0]
        if end_image:
            if not start_image or video_node.get("class_type") != "Wan22ImageToVideoLatent":
                raise ConfigurationError("L’image de fin nécessite une image de départ et le workflow Wan 2.2 5B du studio.")
            if "60" in workflow:
                raise ConfigurationError("Ce workflow personnalisé occupe le nœud réservé à l’image de fin.")
            workflow["60"] = {"class_type": "LoadImage", "inputs": {"image": end_image}}
            video_node["class_type"] = WAN_END_FRAME_NODE
            video_node["_meta"] = {"title": "Wan 2.2 5B – images de départ et de fin"}
            video_inputs["end_image"] = ["60", 0]
        if quality == "maximum":
            sampler_id = str(settings.get("sampler_node_id") or settings.get("seed_node_id") or "3")
            sampler = workflow.get(sampler_id, {})
            if "steps" not in sampler.get("inputs", {}):
                raise ConfigurationError("Le mode Qualité maximale nécessite un nœud d’échantillonnage avec une entrée steps. Vérifiez sampler_node_id dans la configuration.")
            sampler["inputs"]["steps"] = sampling_steps if sampling_steps is not None else MAX_QUALITY_DEFAULT_STEPS
        if seed is not None and settings.get("seed_node_id"):
            seed_input = str(settings.get("seed_input", "seed"))
            workflow[str(settings["seed_node_id"])]["inputs"][seed_input] = seed
        return workflow
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise ConfigurationError(f"Workflow invalide ou nœud configuré absent : {exc}") from exc


async def queue_generation(prompt: str, seed: int | None = None, video_format: str = "landscape", duration_seconds: int = 2, start_image: str | None = None, quality: str = "detailed", sampling_steps: int | None = None, *, end_image: str | None = None, loopback_only: bool = False) -> dict[str, Any]:
    settings = load_settings()
    workflow = build_workflow(settings, prompt, seed, video_format, duration_seconds, start_image, quality, sampling_steps, end_image=end_image)
    url = local_engine_url() if end_image or loopback_only else str(settings.get("comfyui_url", "http://127.0.0.1:8188")).rstrip("/")
    async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
        if end_image:
            check = await client.get(f"{url}/object_info/{WAN_END_FRAME_NODE}")
            info = check.json() if check.is_success else None
            if not isinstance(info, dict) or WAN_END_FRAME_NODE not in info:
                raise ConfigurationError("L’image de fin nécessite l’extension ComfyUI Wan22FirstLastFrameToVideoLatent. Installe-la puis redémarre ComfyUI, ou retire l’image de fin.")
        response = await client.post(f"{url}/prompt", json={"prompt": workflow})
        response.raise_for_status()
        result = response.json()
    if not isinstance(result, dict) or not result.get("prompt_id"):
        raise ValueError("ComfyUI n'a pas renvoyé de prompt_id.")
    return {"prompt_id": result["prompt_id"], "status": "queued"}


async def upload_start_image(content: bytes, extension: str, *, loopback_only: bool = False) -> str:
    url = local_engine_url() if loopback_only else str(load_settings().get("comfyui_url", "http://127.0.0.1:8188")).rstrip("/")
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


async def _local_queue_status(client: httpx.AsyncClient, job_id: str) -> str | None:
    """Return absent only after a valid snapshot of both queues."""
    try:
        response = await client.get(f"{local_engine_url()}/queue", timeout=5)
        response.raise_for_status()
        queue = response.json()
    except (ConfigurationError, httpx.HTTPError, ValueError):
        return None
    if not isinstance(queue, dict):
        return None
    for key in ("queue_running", "queue_pending"):
        entries = queue.get(key)
        if not isinstance(entries, list) or not all(
            isinstance(row, list) and len(row) >= 2 and isinstance(row[1], str)
            for row in entries
        ):
            return None
    if any(row[1] == job_id for row in queue["queue_running"]):
        return "running"
    if any(row[1] == job_id for row in queue["queue_pending"]):
        return "queued"
    return "absent"


async def get_job(
    job_id: str, *, loopback_only: bool = False, reconcile_local: bool = False
) -> dict[str, str]:
    """Get the status and save a completed MP4 locally the first time it is opened."""
    target = archive_path(job_id)
    if target.is_file():
        return _completed(job_id)
    url = local_engine_url() if loopback_only else str(load_settings().get("comfyui_url", "http://127.0.0.1:8188")).rstrip("/")
    async with httpx.AsyncClient(timeout=60, trust_env=False) as client:
        response = await client.get(f"{url}/history/{job_id}")
        response.raise_for_status()
        history = response.json()
        entry = history.get(job_id) if isinstance(history, dict) else None
        if not isinstance(entry, dict):
            queue_status = await _local_queue_status(client, job_id) if reconcile_local and history == {} else None
            if queue_status != "absent":
                return {"status": queue_status or "queued"}
            # It may have finished between the first history read and the queue snapshot.
            response = await client.get(f"{url}/history/{job_id}")
            response.raise_for_status()
            latest = response.json()
            entry = latest.get(job_id) if isinstance(latest, dict) else None
            if target.is_file():
                return _completed(job_id)
            if latest == {}:
                return {"status": "failed", "note": "ComfyUI ne retrouve plus cette prise. Tu peux relancer le plan."}
            if not isinstance(entry, dict):
                return {"status": "queued"}
        status = entry.get("status", {})
        state = status.get("status_str")
        if state == "error":
            for message in status.get("messages", []):
                if not isinstance(message, (list, tuple)) or len(message) < 2:
                    continue
                event, details = message[:2]
                if event == "execution_interrupted":
                    return {"status": "cancelled"}
                if event == "execution_error" and isinstance(details, dict):
                    error = f'{details.get("exception_type", "")} {details.get("exception_message", "")}'.lower()
                    if "outofmemory" in error or "out of memory" in error or details.get("exception_type") == "OOM_EXCEPTION":
                        return {"status": "failed", "reason": "out_of_memory"}
            return {"status": "failed"}
        if state != "success":
            return {"status": "running"}
        params = _mp4_output(entry)
        if params is None:
            return {"status": "no_video"}
        if not target.is_file():
            await _save_mp4(client, url, params, target)
    return _completed(job_id)
