"""Opt-in local install of the private, fixed animatic clips."""
from pathlib import Path
import shutil
import tempfile

from fastapi import APIRouter, HTTPException
from .comfyui import archive_path
from .store import record_job

router = APIRouter()
PROJECT = Path(__file__).resolve().parents[2] / "frontend" / "dist" / "projets" / "la-serrure"
ENTRIES = (
    ("72b00100-1750-4100-8600-000000000001", "Le seuil de pierre", 5),
    ("72b00100-1750-4100-8600-000000000002", "La cité sous verre", 5),
    ("72b00100-1750-4100-8600-000000000003", "Le fossile respire", 6),
    ("72b00100-1750-4100-8600-000000000004", "La serrure du colosse", 4),
    ("72b00100-1750-4100-8600-000000000005", "Coupe au noir", 2),
)


@router.post("/api/montage/la-serrure")
def prepare_serrure() -> list[dict]:
    plans = [PROJECT / f"plan-{i}.mp4" for i in range(1, 6)]
    if not all(p.is_file() for p in plans):
        raise HTTPException(404, "Les cinq plans privés de l’animatique ne sont pas présents dans ce kit.")
    result = []
    try:
        for path, (clip_id, title, duration) in zip(plans, ENTRIES):
            dest = archive_path(clip_id)
            dest.parent.mkdir(parents=True, exist_ok=True)
            if not dest.exists():
                with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
                    staged = Path(tmp.name)
                try:
                    shutil.copyfile(path, staged)
                    try:
                        if not dest.exists():
                            staged.rename(dest)
                    except FileExistsError:
                        pass
                finally:
                    staged.unlink(missing_ok=True)
            label = f"La Serrure · Maquette · {title}"
            record_job(clip_id, label, "landscape", duration, None, provider="animatic")
            result.append({"id": clip_id, "title": label, "duration": duration})
    except OSError as exc:
        raise HTTPException(507, "Impossible de copier les clips dans les archives locales.") from exc
    return result
