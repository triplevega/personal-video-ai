"""Local, bounded import of native LoRA adapters for Kandinsky 6 Lite Distill."""
import json
import os
import re
import stat
import tempfile
import unicodedata
from pathlib import Path
from contextlib import suppress
from typing import Literal
from uuid import uuid4

import httpx
from fastapi import APIRouter, HTTPException, Request

from .comfyui import ConfigurationError, local_engine_url

router = APIRouter(prefix="/api/kandinsky/loras")
BASE_FILE = "k6_lite_distill_int8_convrot.safetensors"
TRAIN_BASE = "k6_lite_int8_convrot.safetensors"
Variant = Literal["distill", "base"]
SUBFOLDER = "v-studio-kandinsky"

def subfolder(variant:Variant):
    return SUBFOLDER + ("-base" if variant == "base" else "")

def diffusion_file(variant:Variant):
    return TRAIN_BASE if variant == "base" else BASE_FILE
FILENAME = r"[0-9a-f]{24}--[a-z0-9][a-z0-9-]{0,47}\.safetensors"
MAX_FILE = 384 * 1024**2
MAX_HEADER = 8 * 1024**2
DTYPE_BYTES = {"F16": 2, "BF16": 2, "F32": 4}
PAIR_SUFFIXES = ((".lora_down.weight", ".lora_up.weight"), (".lora_A.weight", ".lora_B.weight"))


def invalid(detail: str):
    return HTTPException(422, detail=detail)


def unique_pairs(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError("duplicate key")
        result[key] = value
    return result


def read_header(path: Path):
    with path.open("rb") as stream:
        size = os.fstat(stream.fileno()).st_size
        length = int.from_bytes(stream.read(8), "little")
        if not 2 <= length <= MAX_HEADER or length >= size - 8:
            raise ValueError("invalid safetensors header length")
        contents = stream.read(length)
        if not contents.startswith(b"{"):
            raise ValueError("invalid safetensors")
        parsed = json.loads(contents, object_pairs_hook=unique_pairs)
    if not isinstance(parsed, dict) or not parsed:
        raise ValueError("invalid header")
    return parsed, size - 8 - length


def safe_entry(path: Path, directory: bool):
    try:
        info = path.lstat()
        return (stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)) and not (
            getattr(info, "st_file_attributes", 0) & 0x400
        ) and path.resolve(strict=True) == path.absolute()
    except (OSError, ValueError, RuntimeError):
        return False


async def roots(client, base, category):
    response = await client.get(base + "/internal/folder_paths")
    if response.status_code == 404:
        raise HTTPException(503, detail="Cette version de ComfyUI n’indique pas ses dossiers de modèles à v studio. Mets à jour ComfyUI pour l’import intégré.")
    response.raise_for_status()
    payload = response.json()
    locations = payload.get(category) if isinstance(payload, dict) else None
    if not isinstance(locations, list):
        return []
    return [p for item in locations if isinstance(item, str) and len(item)<4096
            and not item.startswith(("//", "\\\\"))
            and (p := Path(item)).is_absolute() and ".." not in p.parts and safe_entry(p, True)]


async def context(client, base, variant:Variant="distill"):
    wanted = diffusion_file(variant)
    base_dirs = await roots(client, base, "diffusion_models")
    base_file = next((p / wanted for p in base_dirs if safe_entry(p / wanted, False)), None)
    if not base_file:
        raise HTTPException(409, detail="ComfyUI ne trouve pas cette variante de Kandinsky. Installe le modèle Lite Base ou Lite Distill correspondant, puis relance ComfyUI.")
    try:
        header, _ = read_header(base_file)
    except (ValueError, RecursionError, OSError):
        raise HTTPException(409, detail="Le fichier de base Kandinsky n’est pas lisible. Vérifie que le téléchargement est terminé.")
    return header


def tensor_shape(header, key):
    value = header.get(key)
    shape = value.get("shape") if isinstance(value, dict) else None
    return shape if isinstance(shape, list) and all(type(n) is int and n > 0 for n in shape) else None


def check_adapter(path, target):
    """Match every supported tensor pair to a concrete native Kandinsky weight."""
    try:
        adapter, data_size = read_header(path)
        metadata = adapter.pop("__metadata__", {})
        if not isinstance(metadata, dict) or not all(isinstance(v, str) for v in metadata.values()):
            raise ValueError("metadata")
        if not adapter or len(adapter) > 16000:
            raise ValueError("tensor count")
        spans = []
        for key, value in adapter.items():
            shape = tensor_shape(adapter, key)
            if shape is None and (not isinstance(value, dict) or value.get("shape") != []):
                raise ValueError("shape")
            offsets = value.get("data_offsets")
            unit = DTYPE_BYTES.get(value.get("dtype"))
            if not isinstance(offsets, list) or len(offsets) != 2 or not all(type(n) is int for n in offsets) or not unit or not 0 <= offsets[0]<offsets[1]<=data_size:
                raise ValueError("offsets")
            if shape is not None and (len(shape)>2 or any(n>10**6 for n in shape)):
                raise ValueError("dimensions")
            count = 1
            for n in shape or []:
                count *= n
            if count * unit != offsets[1] - offsets[0]:
                raise ValueError("tensor size")
            spans.append(offsets)
        cursor = 0
        for start, end in sorted(spans):
            if start != cursor:
                raise ValueError("broken or overlapping payload")
            cursor = end
        if cursor != data_size:
            raise ValueError("trailing data")
    except (ValueError, TypeError, RecursionError, UnicodeError):
        raise invalid("Fichier Safetensors invalide ou incomplet. Choisis les poids .safetensors d’un LoRA entraîné, pas le ZIP de photos.") from None
    aliases = {}
    for key in target:
        if not key.endswith(".weight"):
            continue
        name = key.removesuffix(".weight")
        for prefix in ("model.diffusion_model.", "diffusion_model."):
            if name.startswith(prefix):
                name = name.removeprefix(prefix)
                break
        shape = tensor_shape(target, key)
        if shape and len(shape) == 2:
            aliases["diffusion_model." + name] = (name, shape)
            aliases["lora_unet_" + name.replace(".", "_")] = (name, shape)
    consumed = set()
    seen_targets = set()
    for key in adapter:
        for down, up in PAIR_SUFFIXES:
            if not key.endswith(down):
                continue
            stem = key.removesuffix(down)
            match = aliases.get(stem)
            a, b = tensor_shape(adapter, key), tensor_shape(adapter, stem + up)
            if (not match or match[0] in seen_targets or not a or not b or len(a)!=2 or len(b)!=2
                or a[0]!=b[1] or a[0]>min(512,*match[1]) or [b[0], a[1]]!=match[1]):
                raise invalid("Ce LoRA ne correspond pas aux couches de la variante Kandinsky choisie. Les poids Wan, FLUX ou Pro ne sont pas interchangeables.")
            consumed.update((key, stem + up))
            seen_targets.add(match[0])
            alpha = stem + ".alpha"
            if alpha in adapter:
                if adapter[alpha].get("shape") not in ([], [1]):
                    raise invalid("Valeur alpha non prise en charge dans ce LoRA.")
                consumed.add(alpha)
            break
    if not seen_targets or set(adapter) != consumed:
        raise invalid("Format LoRA non pris en charge. Utilise un LoRA linéaire natif ComfyUI pour cette variante de Kandinsky 6 Lite, pas un modèle complet ni un export PEFT non converti.")
    return len(seen_targets)


def compliant_filename(name: str):
    return re.fullmatch(FILENAME, name) is not None


def public(name):
    label = name.split("--", 1)[1].removesuffix(".safetensors").replace("-", " ")
    return {"id":name, "label":label}


async def available(client, base):
    response = await client.get(base + "/models/loras")
    if response.status_code == 404:
        raise HTTPException(503, detail="La liste des LoRA n’est pas disponible dans ce ComfyUI.")
    response.raise_for_status()
    data = response.json()
    if not isinstance(data, list):
        raise ValueError("Invalid LoRA list")
    return {entry.replace("\\", "/"):entry for entry in data if isinstance(entry, str)}


def group(parent, variant:Variant="distill"):
    folder = parent / subfolder(variant)
    return folder if safe_entry(folder, True) else None


async def checked_lora(client, base, identifier, variant:Variant="distill"):
    namespace=subfolder(variant)
    if not compliant_filename(identifier):
        raise invalid("Sélectionne un LoRA importé depuis v studio.")
    directories = await roots(client, base, "loras")
    path = None
    for root in directories:
        directory = group(root,variant)
        if directory and safe_entry(directory / identifier, False):
            path = directory / identifier
            break
    if not path or path.stat().st_size>MAX_FILE:
        raise HTTPException(409, detail="Ce LoRA n’est plus disponible. Importe-le depuis v studio ou choisis Sans LoRA.")
    reference = (await available(client, base)).get(namespace + "/" + identifier)
    if not reference:
        raise HTTPException(409, detail="ComfyUI ne voit pas le LoRA sélectionné. Actualise la liste des LoRA puis réessaie.")
    check_adapter(path, await context(client, base, variant))
    return reference


def local_base():
    try:
        return local_engine_url()
    except ConfigurationError as exc:
        raise HTTPException(503, detail=str(exc)) from exc


@router.get("")
async def list_loras(variant:Variant="distill"):
    namespace=subfolder(variant)
    base = local_base()
    try:
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            directories = await roots(client, base, "loras")
            if not directories:
                raise HTTPException(409, detail="ComfyUI n’a pas de dossier LoRA local accessible.")
            names = await available(client, base)
            found = []
            for key in sorted(names):
                parent, sep, name = key.partition("/")
                if sep and parent == namespace and compliant_filename(name) and any(
                    group(root,variant) and safe_entry(root / namespace / name, False) for root in directories
                ):
                    found.append(public(name))
        return {"items":found}
    except (httpx.HTTPError, OSError, ValueError) as exc:
        raise HTTPException(502, detail="Ouvre ComfyUI local pour afficher ou importer tes LoRA.") from exc


@router.post("", status_code=201)
async def import_lora(request: Request, filename: str, variant:Variant="distill"):
    return await import_stream(request, filename, variant, request.stream())


async def import_stream(request: Request, filename: str, variant:Variant, chunks, internal=False):
    namespace=subfolder(variant)
    # The binary body cannot be sent by a foreign origin via a simple HTML form.
    # Refuse foreign browser origins even if they can address the loopback server.
    origin = request.headers.get("origin")
    if (origin and origin not in ("http://127.0.0.1:5173","http://localhost:5173","http://127.0.0.1:8000","http://localhost:8000")) or request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, detail="Ouvre cette fonction depuis v studio sur cet ordinateur.")
    if (not internal and request.headers.get("content-type")!="application/octet-stream") or len(filename)>200 or not filename.lower().endswith(".safetensors"):
        raise HTTPException(415, detail="Sélectionne un fichier LoRA .safetensors. Les ZIP, .pt et .ckpt ne sont pas acceptés.")
    raw_length = None if internal else request.headers.get("content-length")
    if raw_length and (not raw_length.isdecimal() or int(raw_length)>MAX_FILE):
        raise HTTPException(413, detail="Le LoRA doit faire moins de 384 Mio.")
    stem = unicodedata.normalize("NFKD", filename[:-12]).encode("ascii", "ignore").decode().lower()
    slug = re.sub(r"[^a-z0-9]+", "-", stem).strip("-")[:48].rstrip("-") or "lora"
    name = f"{uuid4().hex[:24]}--{slug}.safetensors"
    temp = None
    published = None
    success = False
    try:
        async with httpx.AsyncClient(timeout=12, trust_env=False) as client:
            base = local_base()
            directories = await roots(client, base, "loras")
            target = await context(client, base, variant)
            if not directories:
                raise HTTPException(409, detail="Le dossier LoRA de ComfyUI n’est pas accessible à v studio.")
            # Prefer the same shared models tree as the loaded model when known.
            base_dirs = await roots(client, base, "diffusion_models")
            root = next((p for p in directories if any(p.parent==b.parent and safe_entry(b / diffusion_file(variant), False) for b in base_dirs)), directories[0])
            (root / namespace).mkdir(exist_ok=True)
            folder = group(root,variant)
            if not folder:
                raise HTTPException(409, detail="Le sous-dossier d’import LoRA ne peut pas être utilisé.")
            size = 0
            with tempfile.NamedTemporaryFile(dir=folder, prefix=".import-", suffix=".part", delete=False) as stream:
                temp = Path(stream.name)
                async for chunk in chunks:
                    size += len(chunk)
                    if size > MAX_FILE:
                        raise HTTPException(413, detail="Le LoRA doit faire moins de 384 Mio.")
                    stream.write(chunk)
            layers = check_adapter(temp, target)
            destination = folder / name
            if os.name == "nt":
                temp.rename(destination)  # On Windows rename never replaces a file.
                temp = None
            else:
                os.link(temp, destination)
            published = destination
            if namespace + "/" + name not in await available(client, base):
                raise HTTPException(409, detail="ComfyUI ne voit pas la copie. Actualise ou redémarre ComfyUI ; le fichier source est intact.")
            success = True
            return {**public(name), "layers":layers}
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, detail="ComfyUI local ne répond pas ou ne confirme pas l’import.") from exc
    except OSError as exc:
        raise HTTPException(507, detail="Impossible de copier le LoRA dans le dossier local de ComfyUI (droits ou espace disque).") from exc
    finally:
        if temp:
            with suppress(OSError):
                temp.unlink(missing_ok=True)
        if published and not success:
            with suppress(OSError):
                published.unlink(missing_ok=True)
