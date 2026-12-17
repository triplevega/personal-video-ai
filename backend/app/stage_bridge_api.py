"""Local HTTP entry points for the optional Blender installation."""
import json
from threading import Lock
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from .blender_bridge import BlenderBridgeError, blender_available, export_blend, open_blend

router = APIRouter(prefix="/api/blender")
_render = Lock()
_MAX_JSON = 1_000_000
_LOOPBACK = {"localhost", "127.0.0.1", "::1"}


def local_only(request: Request) -> None:
    if request.client is None or request.client.host not in _LOOPBACK:
        raise HTTPException(403, detail="La passerelle Blender est réservée à cet ordinateur.")
    origin = request.headers.get("origin")
    if origin:
        try:
            parts = urlsplit(origin)
            valid = parts.scheme == "http" and parts.hostname in _LOOPBACK
        except ValueError:
            valid = False
        if not valid:
            raise HTTPException(403, detail="Ouvre v studio à son adresse locale pour utiliser Blender.")


async def stage_data(request: Request) -> dict:
    local_only(request)
    if request.headers.get("content-type", "").split(";",1)[0].strip().lower() != "application/json":
        raise HTTPException(415, detail="Un plan JSON de v studio est attendu.")
    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > _MAX_JSON:
            raise HTTPException(413, detail="Ce plan est trop lourd pour la passerelle Blender.")
        payload.extend(chunk)
    try:
        value = json.loads(payload)
    except (ValueError, RecursionError) as error:
        raise HTTPException(422, detail="Ce plan 3D n’est pas lisible.") from error
    if not isinstance(value, dict):
        raise HTTPException(422, detail="Ce plan 3D n’est pas lisible.")
    return value


async def run_bridge(function, shot: dict):
    if not _render.acquire(blocking=False):
        raise HTTPException(409, detail="Une scène Blender est déjà en cours de préparation.")
    try:
        return await run_in_threadpool(function, shot)
    except BlenderBridgeError as error:
        raise HTTPException(error.status_code, detail=str(error)) from error
    finally:
        _render.release()


@router.get("/check")
def check(request: Request):
    local_only(request)
    return {"available": blender_available()}


@router.post("/export")
async def export(request: Request):
    data = await run_bridge(export_blend, await stage_data(request))
    return Response(data, media_type="application/octet-stream", headers={
        "Content-Disposition": 'attachment; filename="v-studio-plateau.blend"',
        "Cache-Control": "no-store",
    })


@router.post("/open")
async def open_scene(request: Request):
    name = await run_bridge(open_blend, await stage_data(request))
    return {"file": name}
