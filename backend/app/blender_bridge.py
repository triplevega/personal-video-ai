"""Offline editable stage export via a separately installed Blender."""
import json
import logging
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from threading import BoundedSemaphore
from uuid import uuid4

logger = logging.getLogger(__name__)
SCRIPT = Path(__file__).with_name("blender_scene.py").resolve()
BLENDER_DIR = Path(__file__).resolve().parents[2] / "data" / "blender"
TIMEOUT_SECONDS = 90
EXPORT_LIMIT = BoundedSemaphore(1)

FORMATS = {"landscape", "portrait", "square"}
MATERIALS = {"concrete", "plaster", "oak", "steel", "tile", "slate"}
KINDS = {"actor", "box", "wall", "door", "window", "column", "table", "specimen"}
BLOCKS = {"stone", "concrete", "brick", "wood", "slate", "ground", "grass"}
COLOR = re.compile(r"#[a-fA-F0-9]{6}")
CELL = re.compile(r"(-?[0-7]),([0-5]),(-?[0-7])")


class BlenderBridgeError(Exception):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code


def discover_blender() -> str | None:
    configured = os.environ.get("PVA_BLENDER")
    if configured:
        path = Path(configured)
        if path.is_absolute() and path.is_file() and os.access(path, os.X_OK):
            if os.name != "nt" or path.suffix.casefold() == ".exe":
                return str(path.resolve())
        return None
    if os.name == "nt":
        # Do not let shutil.which add the current directory to the search.
        path_dirs = (
            folder for folder in os.environ.get("PATH", "").split(os.pathsep)
            if folder and Path(folder).is_absolute()
        )
        for folder in path_dirs:
            candidate = Path(folder) / "blender.exe"
            if candidate.is_file():
                return str(candidate.resolve())
        for key in ("ProgramW6432", "ProgramFiles"):
            base = os.environ.get(key)
            if base and Path(base).is_absolute():
                vendor = Path(base) / "Blender Foundation"
                # Sort by numeric version so Blender 4.10 precedes 4.9.
                candidates = sorted(vendor.glob("Blender */blender.exe"),
                                    key=lambda p: tuple(int(n) for n in re.findall(r"\d+", p.parent.name)),
                                    reverse=True)
                for candidate in candidates:
                    if candidate.is_file():
                        return str(candidate.resolve())
        return None
    path_dirs = os.pathsep.join(folder for folder in os.environ.get("PATH", "").split(os.pathsep)
                                if folder and Path(folder).is_absolute())
    on_path = shutil.which("blender", path=path_dirs)
    if on_path:
        return str(Path(on_path).resolve())
    macos = Path("/Applications/Blender.app/Contents/MacOS/Blender")
    return str(macos) if macos.is_file() and os.access(macos, os.X_OK) else None


def blender_available() -> bool:
    return discover_blender() is not None


def _executable():
    exe = discover_blender()
    if not exe:
        raise BlenderBridgeError(
            503, "Blender est introuvable. Installe Blender, puis redémarre le studio. "
            "Pour une installation portable, indique le chemin complet de l’exécutable dans PVA_BLENDER.")
    return exe


def _number(value, low, high):
    if type(value) not in (int, float) or not low <= value <= high or not math.isfinite(value):
        raise ValueError()
    return value


def _selected(value, choices):
    if not isinstance(value, str) or value not in choices:
        raise ValueError()
    return value


def _name(value, limit):
    if not isinstance(value, str) or len(value) > limit * 2:
        raise ValueError()
    return "".join(c for c in value if c.isprintable())[:limit].strip()


def _point(value, ymin):
    return {"x": _number(value["x"], -7, 7), "y": _number(value["y"], ymin, 6),
            "z": _number(value["z"], -7, 7)}


def _color(value):
    if not isinstance(value, str) or not COLOR.fullmatch(value):
        raise ValueError()
    return value


def _validated(stage):
    """Emit only known stage fields with the same bounds as stage-model.ts."""
    try:
        if not isinstance(stage, dict):
            raise ValueError()
        props, voxels = stage["objects"], stage.get("voxels", {})
        if not isinstance(props, list) or len(props) > 28 or not isinstance(voxels, dict) or len(voxels) > 900:
            raise ValueError()
        props = [
            {"name": _name(prop["name"], 48), "kind": _selected(prop["kind"], KINDS),
             "material": _selected(prop["material"], MATERIALS), "x": _number(prop["x"], -7, 7),
             "z": _number(prop["z"], -7, 7), "angle": _number(prop["angle"], -180, 180),
             "elevation": _number(prop["elevation"], 0, 5), "width": _number(prop["width"], .2, 9),
             "height": _number(prop["height"], .3, 5), "depth": _number(prop["depth"], .1, 4)}
            for prop in props
        ]
        for cell, kind in voxels.items():
            if not isinstance(cell, str) or not CELL.fullmatch(cell) or "-0" in cell:
                raise ValueError()
            _selected(kind, BLOCKS)
        camera, light = stage["camera"], stage["lighting"]
        return {"name": _name(stage["name"], 72), "format": _selected(stage["format"], FORMATS),
                "objects": props, "voxels": voxels.copy(), "floor": _selected(stage["floor"], MATERIALS),
                "camera": {"position": _point(camera["position"], .15), "target": _point(camera["target"], 0),
                           "fov": _number(camera["fov"], 18, 85), "roll": _number(camera.get("roll", 0), -180, 180)},
                "lighting": {"key": _point(light["key"], .2), "color": _color(light["color"]),
                             "fillColor": _color(light["fillColor"]), "strength": _number(light["strength"], 0, 2.4),
                             "fill": _number(light["fill"], 0, 1.2), "fog": _number(light["fog"], 0, .8)}}
    except (ValueError, KeyError, TypeError):
        raise BlenderBridgeError(422, "Ce plan 3D est invalide. Vérifie le plan dans le studio avant de l’exporter.") from None


def _create(exe, stage, source, output):
    if not EXPORT_LIMIT.acquire(blocking=False):
        raise BlenderBridgeError(409, "Un autre export Blender est en cours. Réessaie dans quelques instants.")
    try:
        source.write_text(json.dumps(stage, ensure_ascii=True, allow_nan=False), encoding="utf-8")
        result = subprocess.run(
            [exe, "--background", "--factory-startup", "--disable-autoexec", "--threads", "2",
             "--python-exit-code", "1", "--python", str(SCRIPT), "--", str(source), str(output)],
            check=False, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            timeout=TIMEOUT_SECONDS, cwd=source.parent,
        )
        with output.open("rb") if output.is_file() else open(os.devnull, "rb") as file:
            valid = file.read(7) == b"BLENDER"
        if result.returncode or not valid:
            logger.warning("Blender export failed (%s): %r", result.returncode, result.stdout[-2000:])
            raise BlenderBridgeError(500, "Blender n’a pas pu générer le fichier .blend. Vérifie son installation.")
    except subprocess.TimeoutExpired:
        raise BlenderBridgeError(504, "Blender a mis trop de temps à exporter. Réessaie avec un plan plus léger.") from None
    except OSError:
        raise BlenderBridgeError(500, "Impossible de lancer Blender ou de créer le fichier .blend.") from None
    finally:
        EXPORT_LIMIT.release()


def export_blend(stage: dict) -> bytes:
    stage = _validated(stage)
    exe = _executable()
    try:
        with tempfile.TemporaryDirectory(prefix="vstudio-blender-") as directory:
            tmp = Path(directory)
            output = tmp / "v-studio-plateau.blend"
            _create(exe, stage, tmp / "scene.json", output)
            return output.read_bytes()
    except OSError:
        raise BlenderBridgeError(500, "Impossible de lire ou de préparer le fichier .blend temporaire.") from None


def open_blend(stage: dict) -> str:
    stage = _validated(stage)
    exe = _executable()
    try:
        BLENDER_DIR.mkdir(parents=True, exist_ok=True)
        name = f"v-studio-plateau-{uuid4().hex}.blend"
        with tempfile.TemporaryDirectory(prefix="export-", dir=BLENDER_DIR) as directory:
            tmp = Path(directory)
            draft = tmp / name
            _create(exe, stage, tmp / "scene.json", draft)
            output = BLENDER_DIR / name
            draft.replace(output)
    except OSError:
        raise BlenderBridgeError(500, "Impossible de sauvegarder le fichier .blend dans le dossier du studio.") from None

    try:
        process = subprocess.Popen(
            [exe, "--factory-startup", "--disable-autoexec", str(output)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            cwd=BLENDER_DIR, start_new_session=True,
        )
        # Catch immediate launch failure (e.g. unavailable graphical session).
        try:
            if process.wait(timeout=.7) != 0:
                raise OSError("Blender closed during start-up")
        except subprocess.TimeoutExpired:
            pass
    except OSError:
        raise BlenderBridgeError(500, f"Blender n’a pas pu s’ouvrir. Le fichier reste disponible dans data/blender : {name}.") from None
    return name
