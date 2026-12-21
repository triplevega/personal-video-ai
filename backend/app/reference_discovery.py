"""Opt-in lookup of public visual references. No scraping or saved credentials."""
import asyncio
import html
import json
import re
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/references")
COMMONS = "https://commons.wikimedia.org/w/api.php"
OPENVERSE = "https://api.openverse.org/v1/images/"
FILMGRAB = "https://public-api.wordpress.com/rest/v1.1/sites/film-grab.com/posts/"
BRAVE = "https://api.search.brave.com/res/v1/images/search"
HEADERS = {"User-Agent": "v-studio-references/1.0 (https://github.com/triplevega/personal-video-ai)", "Accept": "application/json"}
SOURCES = ("commons", "filmgrab", "artstation")
IMAGE_HOSTS = {
    "commons": {"upload.wikimedia.org", "thumb.wikimedia.org"},
    "filmgrab": {"film-grab.com", "www.film-grab.com", "filmgrab.files.wordpress.com",
                 "i0.wp.com", "i1.wp.com", "i2.wp.com"},
    "artstation": {"imgs.search.brave.com"},
}


class Lookup(BaseModel):
    query: str = Field(min_length=2, max_length=160)
    sources: list[str] = Field(default_factory=lambda: ["commons", "filmgrab"], max_length=3)


def as_dict(value):
    return value if isinstance(value, dict) else {}


def text(value, limit=180):
    if not isinstance(value, str):
        return ""
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", value)).split())[:limit]


def url(value, domains):
    if not isinstance(value, str) or len(value) > 2048 or any(ord(c) < 33 for c in value) or "\\" in value:
        return ""
    try:
        u = urlsplit(value)
        if u.scheme == "https" and u.hostname in domains and not u.username and not u.password and u.port in (None, 443):
            return value
    except ValueError:
        pass
    return ""


def commons_entries(payload):
    query = as_dict(as_dict(payload).get("query"))
    result = []
    for p in (query.get("pages") or [])[:32]:
        p = as_dict(p)
        items = p.get("imageinfo") or []
        item = as_dict(items[0]) if items else {}
        source = url(item.get("descriptionurl"), {"commons.wikimedia.org"})
        picture = url(item.get("thumburl") or item.get("url"), IMAGE_HOSTS["commons"])
        if not source or not picture or item.get("mime") not in {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"}:
            continue
        meta = as_dict(item.get("extmetadata"))
        value = lambda key: as_dict(meta.get(key)).get("value")
        title = text(p.get("title")).removeprefix("File:")
        raw_title = title.rsplit(".", 1)[0].replace("_", " ")
        result.append((p.get("index") if isinstance(p.get("index"), int) else 999, {
            "provider": "commons", "title": raw_title or "Wikimedia Commons", "page": source,
            "preview": picture, "credit": text(value("Artist")), "license": text(value("LicenseShortName"), 80),
            "license_url": url(value("LicenseUrl"), {"creativecommons.org", "www.creativecommons.org"}),
        }))
    return [entry for _, entry in sorted(result, key=lambda x: x[0])]


def openverse_entries(payload):
    entries = []
    for raw in (as_dict(payload).get("results") or [])[:25]:
        p = as_dict(raw)
        source = url(p.get("foreign_landing_url"), {"commons.wikimedia.org"})
        picture = url(p.get("thumbnail"), {"api.openverse.org"})
        if not source or not picture or p.get("source") != "wikimedia" or p.get("mature"):
            continue
        if not re.fullmatch(r"/v1/images/[0-9a-f-]{36}/thumb/?", urlsplit(picture).path):
            continue
        code, version = text(p.get("license"), 16).upper(), text(p.get("license_version"), 8)
        license_name = ("CC " + code + " " + version).strip() if code in {"BY","BY-SA","BY-ND","BY-NC","BY-NC-SA","BY-NC-ND"} else (code + " " + version).strip()
        entries.append({"provider":"commons", "title":text(p.get("title")).removeprefix("File:") or "Wikimedia Commons",
                        "page":source, "preview":picture, "credit":text(p.get("creator")), "license":license_name,
                        "license_url":url(p.get("license_url"), {"creativecommons.org","www.creativecommons.org"})})
    return entries


def filmgrab_entries(payload):
    entries = []
    for raw in (as_dict(payload).get("posts") or [])[:24]:
        p = as_dict(raw)
        source = url(p.get("URL"), {"film-grab.com", "www.film-grab.com"})
        picture = url(p.get("featured_image"), IMAGE_HOSTS["filmgrab"])
        title = text(p.get("title"))
        if source and picture and title:
            entries.append({"provider": "filmgrab", "title": title, "page": source, "preview": picture,
                            "credit": "FilmGrab", "license": "Référence de film · droits à vérifier", "license_url": ""})
    return entries


def artstation_entries(payload):
    entries = []
    for raw in (as_dict(payload).get("results") or [])[:32]:
        p = as_dict(raw)
        source = url(p.get("url"), {"artstation.com", "www.artstation.com"})
        picture = url(as_dict(p.get("thumbnail")).get("src"), IMAGE_HOSTS["artstation"])
        # Use project pages, not an ArtStation homepage, store page or logged-in endpoint.
        if source and picture and ("/artwork/" in urlsplit(source).path or urlsplit(source).path.startswith("/projects/")):
            entries.append({"provider": "artstation", "title": text(p.get("title")) or "Projet ArtStation",
                            "page": source, "preview": picture, "credit": "", "license": "Droits à vérifier", "license_url": ""})
    return entries


async def get_json(client, endpoint, params, headers=None):
    async with client.stream("GET", endpoint, params=params, headers=headers) as reply:
        reply.raise_for_status()
        blob = bytearray()
        async for part in reply.aiter_bytes():
            blob.extend(part)
            if len(blob) > 3 * 1024 * 1024:
                raise ValueError("provider response too large")
        return json.loads(blob)


async def discover(client, provider, query, key):
    if provider == "artstation" and not key:
        return provider, "key_required", []
    try:
        if provider == "commons":
            try:
                payload = await asyncio.wait_for(get_json(client, OPENVERSE, {
                    "q":query, "source":"wikimedia", "page_size":20,
                }), timeout=6)
                entries = openverse_entries(payload)
            except (TimeoutError, httpx.HTTPError):
                payload = await get_json(client, COMMONS, {
                    "action":"query","generator":"search","gsrsearch":query,"gsrnamespace":6,
                    "gsrlimit":24,"prop":"imageinfo","iiprop":"url|mime|extmetadata","iiurlwidth":400,
                    "iiextmetadatafilter":"Artist|LicenseShortName|LicenseUrl","format":"json","formatversion":2,
                })
                if as_dict(payload).get("error"):
                    raise ValueError("commons search")
                entries = commons_entries(payload)
        elif provider == "filmgrab":
            entries = filmgrab_entries(await get_json(client, FILMGRAB, {
                "search": query, "number": 20, "fields": "title,URL,featured_image",
            }))
        else:
            query = re.sub(r"[^\w\s'’\-]", " ", query)
            entries = artstation_entries(await get_json(client, BRAVE, {
                "q": f"{query} site:artstation.com", "count": 32, "safesearch": "strict",
                "country": "ALL", "search_lang": "en"
            }, {"X-Subscription-Token": key}))
        return provider, "ok" if entries else "empty", entries
    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code
        return provider, "rate_limit" if status == 429 else "key_rejected" if provider == "artstation" and status in (400,401,403) else "unavailable", []
    except (httpx.HTTPError, ValueError, TypeError, UnicodeError):
        return provider, "unavailable", []


@router.post("/discover")
async def discover_references(data: Lookup, request: Request, response: Response):
    # The search and optional credentials originate from this local UI only.
    origin = request.headers.get("origin")
    if origin and origin != str(request.base_url).rstrip("/"):
        raise HTTPException(403, "Recherche réservée à l’interface locale.")
    query = " ".join(data.query.split())
    if len(query) < 2:
        raise HTTPException(422, "Indique au moins deux caractères.")
    sources = [name for name in SOURCES if name in data.sources]
    key = request.headers.get("x-vstudio-brave-key", "").strip() if "artstation" in sources else ""
    if key and not re.fullmatch(r"[a-zA-Z0-9._\-]{8,256}", key):
        raise HTTPException(422, "Format de clé Brave invalide.")
    response.headers["Cache-Control"] = "no-store"
    try:
        async with httpx.AsyncClient(headers=HEADERS, timeout=httpx.Timeout(8, connect=5), follow_redirects=False) as client:
            sections = await asyncio.gather(*(discover(client, provider, query, key) for provider in sources))
    except (ImportError, ValueError):
        sections = [(provider,"unavailable",[]) for provider in sources]
    return {"results":[e for _, _, entries in sections for e in entries],
            "sources":{provider:status for provider,status,_ in sections}}
