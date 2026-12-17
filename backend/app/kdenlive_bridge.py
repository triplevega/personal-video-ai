"""Portable, dependency-free OpenTimelineIO export for the 24 fps Wan montage."""
from __future__ import annotations

import csv
import io
import json
import math
import stat
import tempfile
from pathlib import Path
from typing import Annotated, BinaryIO
from uuid import UUID
from zipfile import ZIP_STORED, ZipFile

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.background import BackgroundTask

from .comfyui import archive_path

router = APIRouter()
FPS = 24  # The Studio's ComfyUI video workflow writes CFR 24 fps.
MAX_PIECES = 80
MAX_BYTES = 1024**3  # Total size of unique source media.
BLOCK = 1024**2
MAX_SECONDS = 6 * 60 * 60  # Bound arithmetic even for untrusted requests.
PROJECT_FILE = "V-Studio.otio"
GUIDE = """V STUDIO — EXPORT POUR KDENLIVE

1. Décompressez TOUT le ZIP dans un même dossier.
2. Ouvrez Kdenlive 25.04 ou plus récent. Utilisez Fichier > Importer un projet OpenTimelineIO
   (le libellé peut varier selon la version), puis sélectionnez V-Studio.otio.
3. Vérifiez le premier et le dernier plan, puis enregistrez en .kdenlive.

Gardez le dossier media à côté du fichier .otio avant l’import.
Si votre version signale un média manquant, réassociez-le au MP4
du même nom dans le dossier media extrait. Ne déplacez pas ce dossier
après l’enregistrement de votre projet Kdenlive sans réassocier ses médias.

L’export transfère l’ordre des plans et les coupes d’une piste vidéo à 24 i/s.
Il ne crée ni piste audio, ni transitions, ni rendu vidéo final.
Les positions sont arrondies à l’image la plus proche ; la sortie est exclue.

Si votre Kdenlive n’a pas d’import OpenTimelineIO ou ne lit pas cet export,
importez les MP4 depuis media et remontez les plans dans l’ordre du fichier
coupes.csv (ouvrir avec un tableur, séparateur point-virgule). Les colonnes
indiquent les images à 24 i/s. La dernière image visible est la sortie moins 1.
"""


TimeSeconds = Annotated[float, Field(strict=True, ge=0, le=MAX_SECONDS, allow_inf_nan=False)]


class Piece(BaseModel):
    model_config = ConfigDict(extra="forbid")
    clip_id: UUID
    in_point: TimeSeconds
    out_point: TimeSeconds

    @field_validator("in_point", "out_point", mode="before")
    @classmethod
    def _finite_time(cls, value):
        # FastAPI's default validation response includes the original input,
        # which JSON cannot serialize when a client sends NaN or Infinity.
        if isinstance(value, float) and not math.isfinite(value):
            raise HTTPException(422, "Les temps de coupe doivent être finis.")
        return value


class MontageExport(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pieces: Annotated[list[Piece], Field(min_length=1, max_length=MAX_PIECES)]


def _time(frame: int) -> dict:
    return {"OTIO_SCHEMA": "RationalTime.1", "rate": float(FPS), "value": float(frame)}


def _range(start: int, duration: int) -> dict:
    return {"OTIO_SCHEMA": "TimeRange.1", "start_time": _time(start), "duration": _time(duration)}


def _item(schema: str, name: str, **attrs) -> dict:
    return {
        "OTIO_SCHEMA": schema, "metadata": {}, "name": name, "source_range": None,
        "effects": [], "markers": [], **attrs,
    }


def _cut_list(pieces: list[Piece]) -> list[tuple[str, int, int]]:
    cuts = []
    for index, piece in enumerate(pieces, 1):
        # Quantize both endpoints independently; an OTIO duration is exclusive.
        start = math.floor(piece.in_point * FPS + 0.5)
        end = math.floor(piece.out_point * FPS + 0.5)
        if end <= start:
            raise HTTPException(422, f"Plan {index} : la sortie doit suivre l’entrée d’au moins une image à 24 i/s.")
        cuts.append((str(piece.clip_id), start, end))
    return cuts


def _project(cuts: list[tuple[str, int, int]]) -> dict:
    children = [
        # Clip.1 is understood by older readers and upgraded by current OTIO.
        _item(
            "Clip.1", f"Plan {index:02d}", source_range=_range(start, end - start),
            media_reference={
                "OTIO_SCHEMA": "ExternalReference.1", "name": "", "metadata": {},
                "available_range": None, "target_url": f"media/{clip_id}.mp4",
            },
        )
        for index, (clip_id, start, end) in enumerate(cuts, 1)
    ]
    track = _item("Track.1", "Vidéo", kind="Video", children=children)
    return {
        "OTIO_SCHEMA": "Timeline.1", "metadata": {}, "name": "Montage V Studio",
        "global_start_time": _time(0),
        "tracks": _item("Stack.1", "tracks", children=[track]),
    }


def _csv(cuts: list[tuple[str, int, int]]) -> str:
    output = io.StringIO(newline="")
    writer = csv.writer(output, delimiter=";")
    writer.writerow(["Plan", "Fichier", "Entrée source", "Sortie source (exclue)", "Durée", "Début montage", "Images/s"])
    offset = 0
    for index, (clip_id, start, end) in enumerate(cuts, 1):
        writer.writerow([index, f"media/{clip_id}.mp4", start, end, end - start, offset, FPS])
        offset += end - start
    return output.getvalue()


def _media(cuts: list[tuple[str, int, int]]) -> list[tuple[str, Path, int]]:
    paths = []
    total = 0
    for clip_id in dict.fromkeys(clip_id for clip_id, *_ in cuts):
        path = archive_path(clip_id)
        try:
            info = path.lstat()  # Never read symlinks or special files as media.
        except FileNotFoundError:
            raise HTTPException(404, f"Le MP4 {clip_id} est absent des archives locales.") from None
        if not stat.S_ISREG(info.st_mode) or info.st_size == 0:
            raise HTTPException(404, f"Le MP4 {clip_id} est indisponible dans les archives locales.")
        total += info.st_size
        if total > MAX_BYTES:
            raise HTTPException(413, "Cet export dépasse 1 Gio de fichiers vidéo. Réduis le nombre de clips.")
        paths.append((clip_id, path, info.st_size))
    return paths


def _copy(archive: ZipFile, path: Path, clip_id: str, size: int) -> None:
    with path.open("rb") as source, archive.open(f"media/{clip_id}.mp4", "w") as target:
        # Keep the byte cap even if an archive is replaced while copying.
        while size:
            block = source.read(min(size, BLOCK))
            if not block:
                raise HTTPException(409, "Un MP4 a changé pendant l’export. Réessaie.")
            target.write(block)
            size -= len(block)
        if source.read(1):
            raise HTTPException(409, "Un MP4 a changé pendant l’export. Réessaie.")


def _stream(file: BinaryIO):
    try:
        for block in iter(lambda: file.read(BLOCK), b""):
            yield block
    finally:
        file.close()


@router.post("/api/kdenlive/export")
def export_kdenlive(selection: MontageExport) -> StreamingResponse:
    cuts = _cut_list(selection.pieces)
    output = None
    try:
        sources = _media(cuts)
        output = tempfile.TemporaryFile(mode="w+b")
        with ZipFile(output, "w", compression=ZIP_STORED) as archive:
            archive.writestr(PROJECT_FILE, json.dumps(_project(cuts), ensure_ascii=False, indent=2))
            archive.writestr("LIRE-MOI.txt", GUIDE.encode("utf-8-sig"))
            archive.writestr("coupes.csv", _csv(cuts).encode("utf-8-sig"))
            for clip_id, path, size in sources:
                _copy(archive, path, clip_id, size)
        length = output.tell()
        output.seek(0)
    except OSError as exc:
        if output is not None:
            output.close()
        raise HTTPException(507, "Impossible de préparer le ZIP. Vérifie les archives et l’espace disque.") from exc
    except BaseException:
        if output is not None:
            output.close()
        raise
    return StreamingResponse(
        _stream(output), media_type="application/zip", background=BackgroundTask(output.close),
        headers={"Content-Disposition": 'attachment; filename="V-Studio-Kdenlive.zip"', "Content-Length": str(length)},
    )
