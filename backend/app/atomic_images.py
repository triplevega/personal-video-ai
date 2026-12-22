"""Public Atomic Chat image API, strictly the resident LOCAL model.

Do not supply a model identifier: the upstream server routes explicit remote
model names to providers, whereas omitted model selects the loaded local image
model. No local edit route is exposed via this public API.
"""
import base64
import binascii
import json
from pathlib import Path

import httpx
from fastapi import HTTPException

from .casting import MAX_PNG
from .design import PNG

BASE = "http://127.0.0.1:1337"
MODEL = "atomic-local"
CONFIG = Path(__file__).resolve().parents[2] / "config" / "atomic-chat.local.json"
MAX_JSON = 4 * ((MAX_PNG + 2) // 3) + 64_000


def headers():
    try:
        if not CONFIG.exists():
            return {}
        key = json.loads(CONFIG.read_text(encoding="utf-8-sig")).get("api_key", "")
        if not isinstance(key, str) or len(key) > 1024 or any(ord(c) < 33 or ord(c) > 126 for c in key):
            raise ValueError("Invalid key")
        return {"Authorization": f"Bearer {key}"} if key else {}
    except (OSError, ValueError, AttributeError) as error:
        raise HTTPException(422, "Vérifie config/atomic-chat.local.json. La clé doit être une chaîne de texte.") from error


async def check(client):
    """No prompt is sent by this probe; public API does not expose loaded image models."""
    info = await client.get(BASE + "/openapi.json")
    info.raise_for_status()
    doc = info.json()
    title = doc.get("info", {}).get("title", "")
    paths = doc.get("paths", {})
    if "atomic chat" not in title.lower() or not any("post" in paths.get(route, {}) for route in ("/images/generations", "/v1/images/generations")):
        raise HTTPException(424, "Active ou mets à jour le serveur API local d’Atomic Chat (port 1337, API images).")
    # GET models verifies auth only; image models are deliberately absent.
    auth = await client.get(BASE + "/v1/models", headers=headers())
    if auth.status_code in (401, 403):
        raise HTTPException(401, "L’API Atomic Chat demande une clé. Configure-la localement dans config/atomic-chat.local.json.")
    auth.raise_for_status()


async def probe():
    item = dict(id=MODEL, label="Atomic Chat · modèle local actif", file=None, ready=False, missing=[])
    try:
        async with httpx.AsyncClient(timeout=3, trust_env=False, follow_redirects=False) as client:
            await check(client)
        item["ready"] = True
    except HTTPException as error:
        item["missing"] = [str(error.detail)]
    except (httpx.HTTPError, ValueError, AttributeError, TypeError):
        item["missing"] = ["Ouvre Atomic Chat et active son serveur API local sur le port 1337."]
    return item


async def render(prompt: str, width: int, height: int, seed: int) -> bytes:
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(1830, connect=5), trust_env=False, follow_redirects=False) as client:
            await check(client)
            # Omit model, provider, url and any references: pins the resident local model.
            payload = {"prompt": prompt, "size": f"{width}x{height}", "n": 1,
                       "response_format": "b64_json", "seed": seed}
            async with client.stream("POST", BASE + "/v1/images/generations", headers=headers(), json=payload) as res:
                raw = bytearray()
                async for chunk in res.aiter_bytes(chunk_size=65536):
                    raw.extend(chunk)
                    if len(raw) > MAX_JSON:
                        raise HTTPException(413, "Le résultat Atomic Chat est trop volumineux.")
                data = json.loads(raw)
                if res.status_code >= 400:
                    code = (data.get("error") or {}).get("code") if isinstance(data, dict) else None
                    errors = {"model_not_loaded": "Charge un modèle local dans Images → Run d’Atomic Chat.",
                              "busy": "Atomic Chat calcule déjà une image. Attends la fin du calcul.",
                              "insufficient_memory": "Mémoire insuffisante. Ferme ComfyUI/Ollama et essaie une résolution plus petite.",
                              "timeout": "Atomic Chat a atteint sa limite de temps (30 minutes)."}
                    raise HTTPException(502, errors.get(code, "Atomic Chat a refusé la génération. Vérifie son journal local."))
                res.raise_for_status()
        meta = data.get("atomic")
        if not isinstance(meta, dict) or meta.get("provider") is not None:
            raise HTTPException(502, "La réponse ne confirme pas une génération locale Atomic Chat.")
        images = data.get("data")
        if not isinstance(images, list) or len(images) != 1:
            raise ValueError("Expected one image")
        encoded = images[0].get("b64_json")
        if not isinstance(encoded, str):
            raise ValueError("Expected base64 PNG")
        png = base64.b64decode(encoded, validate=True)
        if (len(png) > MAX_PNG or len(png) < 33 or not png.startswith(PNG + b"\x00\x00\x00\x0dIHDR")
                or (int.from_bytes(png[16:20], "big"), int.from_bytes(png[20:24], "big")) != (width, height)
                or not png.endswith(b"\x00\x00\x00\x00IEND\xaeB\x60\x82")):
            raise ValueError("Invalid PNG or dimensions")
        return png
    except HTTPException:
        raise
    except httpx.TimeoutException as error:
        raise HTTPException(504, "Atomic Chat ne répond plus dans le délai prévu.") from error
    except (httpx.HTTPError, ValueError, AttributeError, TypeError, binascii.Error) as error:
        raise HTTPException(502, "Atomic Chat n’a pas renvoyé un PNG local valide. Vérifie son journal et son modèle actif.") from error
