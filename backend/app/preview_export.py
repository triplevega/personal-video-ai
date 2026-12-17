"""FFmpeg preview renders entirely from local, archived studio content."""
import json
import math
import os
import shutil
import stat
import subprocess
import tempfile
import time
from pathlib import Path
from threading import Lock
from typing import Annotated
from uuid import UUID, uuid4

import anyio
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .comfyui import ROOT, archive_path

FPS = 24
MAX_SECONDS = 300
MAX_AUDIO_BYTES = 32 * 1024 * 1024
MAX_CLIP_BYTES = 512 * 1024 * 1024
AUDIO_TTL = 2 * 60 * 60
MAX_AUDIO_UPLOADS = 8
MAX_RENDER_REQUEST_BYTES = 16 * 1024
AUDIO_FORMATS = {
    "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav",
    "audio/mpeg": "mp3", "audio/mp3": "mp3",
    "audio/ogg": "ogg", "application/ogg": "ogg",
    "audio/mp4": "mov", "audio/x-m4a": "mov", "audio/m4a": "mov",
}
_public_check = "Installez FFmpeg (ffmpeg et ffprobe), puis relancez le Studio."
_render_guard = Lock()
_audio_guard = Lock()
_audio_store: tempfile.TemporaryDirectory | None = None
# The directory is private and uploads are accessible only by their random IDs.
_audio_files: dict[UUID, tuple[Path, str, float]] = {}

class _BoundedRenderRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()
        if not self.path.endswith("/render"):
            return handler

        async def bounded(request: Request):
            size = 0

            async def receive():
                nonlocal size
                try:
                    with anyio.fail_after(10):
                        message = await request.receive()
                except TimeoutError as exc:
                    raise HTTPException(408, "La demande de montage a expiré.") from exc
                size += len(message.get("body", b""))
                if size > MAX_RENDER_REQUEST_BYTES:
                    raise HTTPException(413, "La demande de montage est trop volumineuse.")
                return message

            return await handler(Request(request.scope, receive=receive))

        return bounded


class _TemporaryFileResponse(FileResponse):
    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            # Starlette's background tasks do not run if sending raises.
            with anyio.CancelScope(shield=True):
                await anyio.to_thread.run_sync(shutil.rmtree, Path(self.path).parent, True)


router = APIRouter(prefix="/api/preview-export", route_class=_BoundedRenderRoute)
Number = Annotated[float, Field(strict=True, allow_inf_nan=False)]


class Piece(BaseModel):
    model_config = ConfigDict(extra="forbid")
    clip_id: UUID
    in_point: Number = Field(ge=0, le=3600)
    out_point: Number = Field(gt=0, le=3600)

    @property
    def frames(self) -> int:
        return round((self.out_point - self.in_point) * FPS)

    @model_validator(mode="after")
    def check_range(self):
        if self.out_point - self.in_point + 1e-8 < 1 / FPS:
            raise ValueError("Un extrait doit durer au moins une image (1/24 s).")
        return self


class Render(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pieces: list[Piece] = Field(min_length=1, max_length=60)
    audio_id: UUID | None = None
    audio_level: Number = Field(default=0.25, ge=0, le=1)
    mute_clips: bool = Field(default=False, strict=True)

    @model_validator(mode="after")
    def check_duration(self):
        if (sum(p.out_point - p.in_point for p in self.pieces) > MAX_SECONDS + 1e-8
                or sum(p.frames for p in self.pieces) > MAX_SECONDS * FPS):
            raise ValueError("L’aperçu ne peut pas dépasser 5 minutes.")
        return self


class PreviewError(Exception):
    pass


def _executable(name: str) -> str | None:
    extension = ".exe" if os.name == "nt" else ""
    configured = os.environ.get(f"VSTUDIO_{name.upper()}")
    if configured:
        path = Path(configured).expanduser()
        if path.is_absolute() and path.is_file() and os.access(path, os.X_OK):
            return str(path)
        # An explicitly configured but missing path must be corrected by the operator.
        return None
    for folder in (ROOT / "tools" / "ffmpeg" / "bin", ROOT / "tools" / "ffmpeg", ROOT / "tools"):
        path = folder / (name + extension)
        if path.is_file() and os.access(path, os.X_OK):
            return str(path)
    found = shutil.which(name)
    return os.path.abspath(found) if found else None


def _run(args: list[str], deadline: float) -> str:
    try:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise subprocess.TimeoutExpired(args, 0)
        # Bound child logs/storage even if a decoder floods stderr. Commands needing
        # output request tiny, explicitly selected ffprobe JSON or encoder listings.
        out = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, encoding="utf-8", errors="replace",
                             timeout=min(remaining, 300), check=True,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return out.stdout
    except subprocess.TimeoutExpired as exc:
        raise PreviewError("Temps de génération dépassé. Raccourcissez l’aperçu.") from exc
    except (OSError, subprocess.CalledProcessError) as exc:
        raise PreviewError("FFmpeg n’a pas pu lire ou convertir ce média.") from exc


def _tools() -> tuple[str, str] | None:
    ffmpeg, ffprobe = _executable("ffmpeg"), _executable("ffprobe")
    if ffmpeg and ffprobe:
        try:
            deadline = time.monotonic() + 6
            _run([ffprobe, "-version"], deadline)
            encoders = {line.split()[1] for line in
                        _run([ffmpeg, "-hide_banner", "-encoders"], deadline).splitlines()
                        if len(line.split()) >= 2}
            if {"libx264", "aac", "pcm_s16le"} <= encoders:
                return ffmpeg, ffprobe
        except PreviewError:
            pass
    return None


@router.get("/check")
def check_export():
    available = _tools() is not None
    return {"available": available, "detail": None if available else _public_check}


def _require_tools() -> tuple[str, str]:
    tools = _tools()
    if not tools:
        raise HTTPException(503, _public_check)
    return tools


def _input_options(fmt: str) -> list[str]:
    # Pin the demuxer rather than auto-detecting playlists or concat scripts.
    flags = ["-protocol_whitelist", "file", "-f", fmt]
    if fmt == "mov":
        flags += ["-enable_drefs", "0"]
    return flags


def _probe(ffprobe: str, path: Path, fmt: str, deadline: float) -> dict:
    try:
        return json.loads(_run(
            [ffprobe, "-v", "error", "-max_alloc", "268435456", *_input_options(fmt), "-show_entries",
             "format=duration:stream=index,codec_type,width,height,duration",
             "-of", "json", str(path)], min(deadline, time.monotonic() + 20)))
    except (ValueError, PreviewError) as exc:
        raise PreviewError("Le fichier média est illisible ou incomplet.") from exc


def _streams(meta: dict, stream_type: str) -> list[dict]:
    return [stream for stream in meta.get("streams", []) if stream.get("codec_type") == stream_type]


def _duration(*values) -> float:
    for value in values:
        try:
            duration = float(value)
        except (ValueError, TypeError):
            continue
        if math.isfinite(duration) and duration > 0:
            return duration
    raise PreviewError("La durée du média est inconnue.")


def _audio_store_path() -> Path:
    global _audio_store
    if _audio_store is None:
        _audio_store = tempfile.TemporaryDirectory(prefix="vstudio-audio-")
    return Path(_audio_store.name)


def _cleanup_audio():
    # Caller holds the audio guard. Renders use a private copy.
    cutoff = time.time() - AUDIO_TTL
    for audio_id, (path, _, timestamp) in list(_audio_files.items()):
        if timestamp <= cutoff:
            path.unlink(missing_ok=True)
            del _audio_files[audio_id]


@router.post("/audio", status_code=201)
async def upload_audio(request: Request):
    fmt = AUDIO_FORMATS.get(request.headers.get("content-type", "").split(";", 1)[0].strip().lower())
    if not fmt:
        raise HTTPException(415, "Sélectionnez un fichier WAV, MP3, OGG ou M4A.")
    length = request.headers.get("content-length")
    if length is not None:
        try:
            if int(length) > MAX_AUDIO_BYTES:
                raise HTTPException(413, "Le fichier audio est limité à 32 Mio.")
        except ValueError as exc:
            raise HTTPException(400, "Taille de fichier invalide.") from exc
    _, ffprobe = await anyio.to_thread.run_sync(_require_tools)
    # Reserve one of the slots during streaming; no unbounded temporary uploads.
    with _audio_guard:
        _cleanup_audio()
        if len(_audio_files) >= MAX_AUDIO_UPLOADS:
            raise HTTPException(429, "Trop de pistes importées. Relancez le Studio pour vider les imports.")
        audio_id = uuid4()
        path = _audio_store_path() / str(audio_id)
        _audio_files[audio_id] = (path, fmt, float("inf"))
    published = False
    try:
        size = 0
        with anyio.fail_after(60):
            async with await anyio.open_file(path, "xb") as file:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > MAX_AUDIO_BYTES:
                        raise HTTPException(413, "Le fichier audio est limité à 32 Mio.")
                    await file.write(chunk)
        if not size:
            raise HTTPException(422, "Le fichier audio est vide.")
        meta = await anyio.to_thread.run_sync(_probe, ffprobe, path, fmt, time.monotonic() + 20)
        if not _streams(meta, "audio"):
            raise PreviewError("Aucune piste sonore détectée.")
        with _audio_guard:
            _audio_files[audio_id] = (path, fmt, time.time())
        published = True
        return {"audio_id": audio_id}
    except PreviewError as exc:
        raise HTTPException(422, str(exc)) from exc
    except TimeoutError as exc:
        raise HTTPException(408, "L’import de la piste audio a expiré.") from exc
    finally:
        if not published:
            with _audio_guard:
                path.unlink(missing_ok=True)
                _audio_files.pop(audio_id, None)


def _local_clip(clip_id: UUID) -> Path:
    clip = archive_path(str(clip_id))
    # Refuse symlinks, non-regular files (e.g. pipes), and paths escaping the archive.
    try:
        info = clip.lstat()
        if (not stat.S_ISREG(info.st_mode) or clip.resolve().parent != clip.parent.resolve()
                or info.st_size > MAX_CLIP_BYTES or info.st_size == 0):
            raise PreviewError("Archive non valide ou supérieure à 512 Mio.")
    except FileNotFoundError as exc:
        raise HTTPException(404, "Un clip du montage est absent des archives locales.") from exc
    return clip


def _render(body: Render, ffmpeg: str, ffprobe: str, directory: Path) -> Path:
    deadline = time.monotonic() + 600
    extra = None
    if body.audio_id is not None:
        with _audio_guard:
            _cleanup_audio()
            entry = _audio_files.get(body.audio_id)
            if not entry or not math.isfinite(entry[2]):
                raise HTTPException(404, "Piste audio introuvable ou expirée. Importez-la de nouveau.")
            audio_path, audio_fmt, _ = entry
            extra = directory / "music"
            shutil.copyfile(audio_path, extra)
    clips: dict[UUID, tuple[Path, dict, bool, float]] = {}
    for piece in body.pieces:
        if piece.clip_id not in clips:
            path = _local_clip(piece.clip_id)
            probe = _probe(ffprobe, path, "mov", deadline)
            video = _streams(probe, "video")
            if not video:
                raise PreviewError("Un clip ne contient aucune vidéo.")
            stream = video[0]
            if not (1 <= stream.get("width", 0) <= 8192 and 1 <= stream.get("height", 0) <= 8192):
                raise PreviewError("Dimensions de clip non prises en charge (maximum 8192 pixels par côté).")
            clips[piece.clip_id] = (path, stream, bool(_streams(probe, "audio")),
                                    _duration(stream.get("duration"), probe.get("format", {}).get("duration")))
        if piece.out_point > clips[piece.clip_id][3] + 0.02:
            raise PreviewError("Le point de sortie d’un extrait dépasse la durée de son clip.")

    first = clips[body.pieces[0].clip_id][1]
    w, h = ((720, 1280) if first["height"] > first["width"] else
            (720, 720) if first["height"] == first["width"] else (1280, 720))
    ff = [ffmpeg, "-hide_banner", "-v", "error", "-nostdin", "-y",
          "-max_alloc", "268435456", "-filter_threads", "2", "-filter_complex_threads", "2"]
    concat = directory / "segments.ffconcat"
    rows = ["ffconcat version 1.0"]
    for index, piece in enumerate(body.pieces):
        clip, _, has_audio, _ = clips[piece.clip_id]
        name = f"clip{index:03d}.mkv"
        duration = piece.frames / FPS
        # PCM intermediates avoid adding AAC encoder delay at every cut.
        video_filter = (f"fps={FPS},scale={w}:{h}:force_original_aspect_ratio=decrease:"
                        f"force_divisible_by=2,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,"
                        f"tpad=stop_mode=clone:stop_duration=0.1")
        args = [*ff, "-ss", f"{piece.in_point:.9f}", *_input_options("mov"), "-threads", "2", "-i", str(clip)]
        if has_audio and not body.mute_clips:
            args += ["-map", "0:v:0", "-map", "0:a:0", "-af",
                     "aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad"]
        else:
            args += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
                     "-map", "0:v:0", "-map", "1:a:0"]
        _run([*args, "-vf", video_filter, "-t", f"{duration:.9f}", "-map_metadata", "-1",
              "-map_chapters", "-1", "-c:v", "libx264", "-threads", "2", "-preset", "veryfast",
              "-crf", "22", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", str(directory / name)], deadline)
        rows.extend([f"file {name}", f"duration {duration:.9f}"])
    concat.write_text("\n".join(rows) + "\n", encoding="ascii")

    output = directory / "apercu-v-studio.mp4"
    total = sum(piece.frames for piece in body.pieces) / FPS
    args = [*ff, "-protocol_whitelist", "file", "-f", "concat", "-safe", "1", "-i", str(concat)]
    if extra is not None and body.audio_level > 0:
        args += [*_input_options(audio_fmt), "-threads", "2", "-i", str(extra), "-filter_complex",
                 f"[1:a:0]aresample=48000,aformat=channel_layouts=stereo,volume={body.audio_level:.6f}[bg];"
                 "[0:a:0][bg]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=0:latency=1[a]",
                 "-map", "0:v:0", "-map", "[a]"]
    else:
        args += ["-map", "0:v:0", "-map", "0:a:0"]
    _run([*args, "-t", f"{total:.9f}", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
          "-movflags", "+faststart", str(output)], deadline)
    return output


@router.post("/render", response_class=FileResponse)
def render_preview(body: Render):
    if not _render_guard.acquire(blocking=False):
        raise HTTPException(409, "Un export est déjà en cours. Réessayez après sa fin.")
    directory = None
    handoff = False
    try:
        ffmpeg, ffprobe = _require_tools()
        directory = Path(tempfile.mkdtemp(prefix="vstudio-preview-"))
        file = _render(body, ffmpeg, ffprobe, directory)
        response = _TemporaryFileResponse(file, filename=file.name, media_type="video/mp4")
        handoff = True
        return response
    except PreviewError as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        _render_guard.release()
        if directory is not None and not handoff:
            shutil.rmtree(directory, ignore_errors=True)
