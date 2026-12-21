"""Opt-in lookup of public visual references. No scraping or saved credentials."""
import asyncio
import html
import json
import re
import unicodedata
from urllib.parse import parse_qs, unquote, urljoin, urlsplit, urlunsplit

import httpx
from fastapi import APIRouter, HTTPException, Query, Request, Response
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


class PageCursor(BaseModel):
    commons: int | None = Field(default=None,ge=2,le=10)
    filmgrab: int | None = Field(default=None,ge=2,le=10)
    commons_simple: bool = False


class Lookup(BaseModel):
    query: str = Field(min_length=2, max_length=160)
    sources: list[str] = Field(default_factory=lambda: ["commons", "filmgrab"], max_length=3)
    cursor: PageCursor | None = None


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
    for p in (query.get("pages") or [])[:50]:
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
        picture = commons_thumb(p.get("url"))
        if not source or not picture or p.get("source") != "wikimedia" or p.get("mature"):
            continue
        code, version = text(p.get("license"), 16).upper(), text(p.get("license_version"), 8)
        license_name = ("CC " + code + " " + version).strip() if code in {"BY","BY-SA","BY-ND","BY-NC","BY-NC-SA","BY-NC-ND"} else (code + " " + version).strip()
        entries.append({"provider":"commons", "title":text(p.get("title")).removeprefix("File:") or "Wikimedia Commons",
                        "page":source, "preview":picture, "credit":text(p.get("creator")), "license":license_name,
                        "license_url":url(p.get("license_url"), {"creativecommons.org","www.creativecommons.org"})})
    return entries


def filmgrab_entries(payload):
    entries = []
    for raw in (as_dict(payload).get("posts") or [])[:50]:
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
    for raw in (as_dict(payload).get("results") or [])[:50]:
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


VAGUE_MODIFIERS = re.compile(
    r"\b(?:atypiques?|insolites?|originaux|originale?s?|cin[ée]matiques?|inspirations?|r[ée]f[ée]rences?)\b",re.IGNORECASE
)


def simple_subject(query):
    # Retain place, subject and concrete style words. Only broaden once, after a miss.
    cleaned=" ".join(VAGUE_MODIFIERS.sub(" ",query).split()).strip(" ,;:-")
    return cleaned if len(cleaned)>=2 else query


def commons_category(query):
    words="".join(c for c in unicodedata.normalize("NFD",query.casefold()) if unicodedata.category(c)!="Mn")
    if re.search(r"\b(?:ruelles?|alley(?:way)?s?|laneways?)\b|\brues? etroites?\b|\bnarrow streets?\b",words):
        return ("Alleys in Paris","Ruelles de Paris") if re.search(r"\bparis\b",words) else ("Alleys","Ruelles")
    return None


async def commons_search(client,query,page,next_pages,used_variants,force_simple):
    simple=simple_subject(query)
    subjects=[simple] if force_simple else [query]+([simple] if simple!=query and page==1 else [])
    deadline=asyncio.get_running_loop().time()+18
    answered=False
    limit_hit=False
    async def lookup(endpoint,params,limit=6):
        remaining=deadline-asyncio.get_running_loop().time()
        if remaining<=0:
            raise TimeoutError
        return await asyncio.wait_for(get_json(client,endpoint,params),timeout=min(limit,remaining))

    for variant in subjects:
        params={"q":variant,"source":"wikimedia","page_size":20}
        try:
            payload = await lookup(OPENVERSE,{**params,**({"page":page} if page>1 else {})})
            if not isinstance(as_dict(payload).get("results"),list):
                continue
            answered=True
            entries=openverse_entries(payload)
            if not entries:
                continue
            pages=as_dict(payload).get("page_count")
            last_page=min(pages,10) if isinstance(pages,int) else page
            last_loaded=page
            load_until=min(last_page,3 if page==1 else page+1)
            for page_no in range(page+1,load_until+1):
                try:
                    reply=await lookup(OPENVERSE,{**params,"page":page_no},5)
                    if not isinstance(as_dict(reply).get("results"),list):
                        break
                    last_loaded=page_no
                    entries.extend(openverse_entries(reply))
                except (TimeoutError,httpx.HTTPError,ValueError,TypeError):
                    break
            if next_pages is not None and last_loaded<last_page:
                next_pages["commons"]=last_loaded+1
                if variant!=query:next_pages["commons_simple"]=True
            if used_variants is not None and variant!=query:
                used_variants["commons"]=variant
            return "ok",entries
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code==429:
                limit_hit=True
                break  # Respect the rate limit; do not retry Openverse immediately.
        except (TimeoutError,httpx.HTTPError,ValueError,TypeError):
            if not answered:
                break  # A transport failure is unlikely to improve by changing the words.

    if page>1:
        return ("empty" if answered else "rate_limit" if limit_hit else "unavailable"),[]

    category=commons_category(query)
    response_params={"action":"query","prop":"imageinfo","iiprop":"url|mime|extmetadata","iiurlwidth":400,
        "iiextmetadatafilter":"Artist|LicenseShortName|LicenseUrl","format":"json","formatversion":2}
    if category:
        response_params.update(generator="categorymembers",gcmtitle="Category:"+category[0],gcmtype="file",gcmlimit=36)
    else:
        response_params.update(generator="search",gsrsearch=simple,gsrnamespace=6,gsrlimit=30)
    try:
        fallback=await lookup(COMMONS,response_params)
        if not as_dict(fallback).get("error"):
            answered=True
            entries=commons_entries(fallback)
            if entries:
                if used_variants is not None and (category or simple!=query):
                    used_variants["commons"]=category[1] if category else simple
                return "ok",entries
    except (TimeoutError,httpx.HTTPError,ValueError,TypeError):
        pass
    return ("empty" if answered else "rate_limit" if limit_hit else "unavailable"),[]


async def discover(client, provider, query, key, page=1, next_pages=None, used_variants=None, force_simple=False):
    if provider == "artstation" and not key:
        return provider, "key_required", []
    try:
        if provider == "commons":
            status,entries=await commons_search(client,query,page,next_pages,used_variants,force_simple)
            return provider,status,entries
        elif provider == "filmgrab":
            payload = await get_json(client, FILMGRAB, {
                "search": query, "number": 50, "fields": "title,URL,featured_image",
                **({"page":page} if page>1 else {}),
            })
            entries = filmgrab_entries(payload)
            found=as_dict(payload).get("found")
            if next_pages is not None and isinstance(found,int) and found>50*page and page<10:
                next_pages[provider]=page+1
        else:
            query = re.sub(r"[^\w\s'’\-]", " ", query)
            entries = artstation_entries(await get_json(client, BRAVE, {
                "q": f"{query} site:artstation.com", "count": 50, "safesearch": "strict",
                "country": "ALL", "search_lang": "en"
            }, {"X-Subscription-Token": key}))
        return provider, "ok" if entries else "empty", entries
    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code
        return provider, "rate_limit" if status == 429 else "key_rejected" if provider == "artstation" and status in (400,401,403) else "unavailable", []
    except (TimeoutError, httpx.HTTPError, ValueError, TypeError, UnicodeError):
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
    requested = data.cursor.model_dump(exclude_none=True) if data.cursor is not None else None
    sources = [name for name in SOURCES if (name in data.sources if requested is None else name in requested)]
    next_pages={}
    used_variants={}
    key = request.headers.get("x-vstudio-brave-key", "").strip() if "artstation" in sources else ""
    if key and not re.fullmatch(r"[a-zA-Z0-9._\-]{8,256}", key):
        raise HTTPException(422, "Format de clé Brave invalide.")
    response.headers["Cache-Control"] = "no-store"
    try:
        async with httpx.AsyncClient(headers=HEADERS, timeout=httpx.Timeout(8, connect=5), follow_redirects=False) as client:
            sections = await asyncio.gather(*(discover(client, provider, query, key, requested.get(provider,1) if requested else 1, next_pages, used_variants, provider=="commons" and bool(requested and requested.get("commons_simple"))) for provider in sources))
    except (ImportError, ValueError):
        sections = [(provider,"unavailable",[]) for provider in sources]
    if requested:
        for provider,status,_ in sections:
            if status in {"unavailable","rate_limit"}:
                next_pages[provider]=requested[provider]
                if provider=="commons" and requested.get("commons_simple"):next_pages["commons_simple"]=True
    return {"results":[e for _, _, entries in sections for e in entries],
            "sources":{provider:status for provider,status,_ in sections},"next":next_pages,"variants":used_variants}


MEDIA_ORIGINS = IMAGE_HOSTS["commons"] | (IMAGE_HOSTS["filmgrab"] - {"i0.wp.com","i1.wp.com","i2.wp.com"})
RASTER_TYPES = {"image/jpeg","image/png","image/webp","image/gif","image/avif"}
PREVIEW_BYTES = 5 * 1024 * 1024
preview_slots = asyncio.Semaphore(3)


def public_image(address):
    """Only public raster paths on known source servers. Never forward a user-supplied query."""
    jetpack = url(address,{"i0.wp.com","i1.wp.com","i2.wp.com"})
    if jetpack:
        # Jetpack CDN links use the origin hostname as their first path segment.
        path=urlsplit(jetpack).path
        if not path.startswith(("/film-grab.com/wp-content/uploads/","/www.film-grab.com/wp-content/uploads/","/filmgrab.files.wordpress.com/")):
            return ""
        address="https:/"+path
    value = url(address, MEDIA_ORIGINS)
    if not value:
        return ""
    parts = urlsplit(value)
    path = unquote(parts.path)
    if any(segment in {".", ".."} for segment in path.split("/")) or any(ord(c)<32 for c in path) or "\\" in path:
        return ""
    host = parts.hostname
    if host in IMAGE_HOSTS["commons"]:
        allowed = path.startswith("/wikipedia/commons/")
    elif host == "filmgrab.files.wordpress.com":
        allowed = re.match(r"^/\d{4}/\d{2}/", path) is not None
    else:
        allowed = path.startswith("/wp-content/uploads/")
    if not allowed or not re.search(r"\.(?:jpe?g|png|gif|webp|avif)$", path, re.I):
        return ""
    return urlunsplit(("https",host,parts.path,"",""))


def commons_thumb(value):
    """Build the standard 500px Commons preview, also for SVG originals."""
    value = url(value, {"upload.wikimedia.org","thumb.wikimedia.org"})
    if not value:
        return ""
    path = urlsplit(value).path
    match = re.fullmatch(r"/wikipedia/commons/([0-9a-f]/[0-9a-f]{2})/([^/]+)",path)
    if not match:
        return public_image(value)
    hashed, filename = match.groups()
    if "/" in unquote(filename) or "\\" in unquote(filename):
        return ""
    ext = filename.lower().rsplit(".",1)[-1]
    suffix = ".png" if ext == "svg" else ".jpg" if ext in {"tif","tiff"} else ""
    return public_image(f"https://upload.wikimedia.org/wikipedia/commons/thumb/{hashed}/{filename}/500px-{filename}{suffix}")


def commons_reference(address):
    value = url(address, {"commons.wikimedia.org"})
    if not value:
        return {}
    parts = urlsplit(value)
    if parts.path == "/w/index.php":
        ids = parse_qs(parts.query).get("curid", [])
        if len(ids) == 1 and re.fullmatch(r"[1-9][0-9]{0,11}",ids[0]):
            return {"pageids":ids[0]}
    if parts.path.startswith("/wiki/"):
        title = unquote(parts.path.removeprefix("/wiki/"))
        if title.startswith("File:") and 5<len(title)<500 and "|" not in title and not any(ord(c)<32 for c in title):
            return {"titles":title}
    return {}


async def commons_media(client,address):
    args=commons_reference(address)
    if not args:
        return []
    payload=await get_json(client,COMMONS,{**args,"action":"query","prop":"imageinfo",
        "iiprop":"url","iiurlwidth":500,"format":"json","formatversion":2})
    pages=as_dict(as_dict(payload).get("query")).get("pages") or []
    items=as_dict(pages[0]).get("imageinfo") if isinstance(pages,list) and pages else None
    first=as_dict(items[0]) if isinstance(items,list) and items else {}
    return [first.get("thumburl"),first.get("url")]


def raster_header(data, kind):
    if kind=="image/jpeg": return data.startswith(b"\xff\xd8\xff")
    if kind=="image/png": return data.startswith(b"\x89PNG\r\n\x1a\n")
    if kind=="image/gif": return data.startswith((b"GIF87a",b"GIF89a"))
    if kind=="image/webp": return data.startswith(b"RIFF") and data[8:12]==b"WEBP"
    if kind=="image/avif": return data[4:8]==b"ftyp" and data[8:12] in (b"avif",b"avis")
    return False


async def image_bytes(client,address):
    next_url = public_image(address)
    for _ in range(3):
        if not next_url:
            return None
        async with client.stream("GET",next_url,headers={"Accept":"image/avif,image/webp,image/png,image/jpeg,image/gif"}) as reply:
            if reply.status_code in {301,302,303,307,308}:
                next_url = public_image(urljoin(next_url,reply.headers.get("location","")))
                continue
            kind=reply.headers.get("content-type","").split(";")[0].lower()
            size=reply.headers.get("content-length","")
            if reply.status_code!=200 or kind not in RASTER_TYPES or (size.isdigit() and int(size)>PREVIEW_BYTES):
                return None
            blob=bytearray()
            async for chunk in reply.aiter_bytes():
                if len(blob)+len(chunk)>PREVIEW_BYTES:
                    return None
                blob.extend(chunk)
            return (bytes(blob),kind) if raster_header(blob,kind) else None
    return None


async def fetch_preview(client,preview,source):
    candidates = [public_image(preview)]
    try:
        # Repair old cards from their original Commons page, even when the previous Openverse thumbnail has expired.
        if not candidates[0] and commons_reference(source):
            candidates = await commons_media(client,source)
        tried = set()
        for candidate in candidates:
            vetted=public_image(candidate)
            if vetted and vetted not in tried:
                tried.add(vetted)
                result=await image_bytes(client,vetted)
                if result:
                    return result
        if candidates and candidates[0] and commons_reference(source):
            for candidate in await commons_media(client,source):
                vetted=public_image(candidate)
                if vetted and vetted not in tried:
                    tried.add(vetted)
                    result=await image_bytes(client,vetted)
                    if result:
                        return result
    except (httpx.HTTPError,ValueError,TypeError):
        return None
    return None


@router.get("/preview")
async def reference_preview(request: Request, preview: str=Query(max_length=2048), source: str=Query(default="",max_length=2048)):
    if request.headers.get("sec-fetch-site") not in {None,"same-origin","none"}:
        raise HTTPException(403,"Aperçu réservé à v studio.")
    # No generic internet proxy: fixed provider paths, no credentials and constrained redirects.
    if not (public_image(preview) or commons_reference(source)):
        raise HTTPException(404,"Aperçu non disponible.")
    try:
        async with preview_slots:
            async with httpx.AsyncClient(headers=HEADERS,timeout=httpx.Timeout(6,connect=4),follow_redirects=False) as client:
                item=await asyncio.wait_for(fetch_preview(client,preview,source),timeout=10)
    except (ImportError,TimeoutError,ValueError):
        item=None
    if not item:
        raise HTTPException(404,"Aperçu non disponible.")
    data,kind=item
    return Response(data,media_type=kind,headers={
        "Cache-Control":"private, max-age=600","X-Content-Type-Options":"nosniff",
        "Cross-Origin-Resource-Policy":"same-origin",
    })


class ExportPreviewRequest(BaseModel):
    sources: list[str] = Field(max_length=100)


async def original_commons_previews(client, sources):
    """Resolve old Commons references in batches without copying image bytes."""
    groups = {"pageids": {}, "titles": {}}
    for source in sources:
        args = commons_reference(source)
        for key, value in args.items():
            groups[key].setdefault(value, []).append(source)
    resolved = {}
    deadline=asyncio.get_running_loop().time()+10
    for key, group in groups.items():
        keys = list(group)
        for start in range(0,len(keys),50):
            remaining=deadline-asyncio.get_running_loop().time()
            if remaining<=0:
                return resolved
            try:
                payload=await asyncio.wait_for(get_json(client,COMMONS,{key:"|".join(keys[start:start+50]),
                    "action":"query","prop":"imageinfo","iiprop":"url","iiurlwidth":500,
                    "format":"json","formatversion":2}),timeout=min(6.5,remaining))
            except (TimeoutError,httpx.HTTPError,ValueError,TypeError):
                continue
            query=as_dict(as_dict(payload).get("query"))
            pages=query.get("pages")
            if not isinstance(pages,list):
                continue
            by_key={str(p.get("pageid")) if key=="pageids" else str(p.get("title")):p for p in pages if isinstance(p,dict)}
            aliases={p.get("from"):p.get("to") for p in query.get("normalized",[]) if isinstance(p,dict)
                     and isinstance(p.get("from"),str) and isinstance(p.get("to"),str)}
            for name in keys[start:start+50]:
                items=as_dict(by_key.get(aliases.get(name,name))).get("imageinfo")
                item=as_dict(items[0]) if isinstance(items,list) and items else {}
                picture=public_image(item.get("thumburl")) or public_image(item.get("url"))
                if picture:
                    for source in group[name]:
                        resolved[source]=picture
    return resolved


@router.post("/export-previews")
async def export_previews(data: ExportPreviewRequest, request: Request, response: Response):
    origin=request.headers.get("origin")
    if origin and origin!=str(request.base_url).rstrip("/"):
        raise HTTPException(403,"Export réservé à l’interface locale.")
    response.headers["Cache-Control"]="no-store"
    try:
        async with httpx.AsyncClient(headers=HEADERS,timeout=6.5,follow_redirects=False) as client:
            return {"previews":await original_commons_previews(client,data.sources)}
    except (ImportError,TimeoutError,ValueError):
        return {"previews":{}}
