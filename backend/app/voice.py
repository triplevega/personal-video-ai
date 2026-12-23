"""Local voice workshop: a deliberately narrow WanGP MCP client.
No arbitrary tools, URLs, paths, command execution or external inference.
"""
import asyncio
import base64
import hashlib
import io
import json
import re
import time
import uuid
import wave
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit
from contextlib import asynccontextmanager

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/voice")
ROOT = Path(__file__).resolve().parents[2]
VOICE = ROOT / "data" / "voice-reference.json"  # legacy voice; kept intact
PROFILES = ROOT / "data" / "voice-profiles"
MAX_PROFILES = 20
CONFIG = ROOT / "config" / "wangp.local.json"
BASE = "http://127.0.0.1:8000"
LOCK = asyncio.Lock()
AGENT = str(uuid.uuid4())
MAX_AUDIO = 6_000_000
REF_CACHE = {}
ALLOWED = {"wangp_session", "wangp_generate", "wangp_toolbox"}

def verify_origin(request):
    origin=request.headers.get("origin")
    if origin and origin!=str(request.base_url).rstrip("/"):
        raise HTTPException(403,"Interface locale uniquement.")

def access_headers():
    if not CONFIG.exists(): return {}
    try:
        token=json.loads(CONFIG.read_text(encoding="utf-8-sig")).get("api_key","")
        if not isinstance(token,str) or len(token)>4096 or any(ord(x)<33 or ord(x)>126 for x in token):
            raise ValueError()
        return {"Authorization":f"Bearer {token}"} if token else {}
    except (ValueError,OSError,AttributeError):
        raise HTTPException(422,"Vérifie config/wangp.local.json.")

def wav_bytes(encoded, max_seconds=60):
    try:
        raw=base64.b64decode(encoded,validate=True)
        if not raw or len(raw)>MAX_AUDIO: raise ValueError()
        with wave.open(io.BytesIO(raw),"rb") as w:
            if w.getnchannels() not in (1,2) or w.getsampwidth()!=2 or not 8000<=w.getframerate()<=48000 or not 0<w.getnframes()/w.getframerate()<=max_seconds:
                raise ValueError()
            if len(w.readframes(w.getnframes()))!=w.getnchannels()*2*w.getnframes(): raise ValueError()
        return raw
    except (ValueError,TypeError,wave.Error,EOFError):
        raise HTTPException(422,"Audio WAV PCM 16 bits invalide ou trop long.")

def profile_id(value):
    return isinstance(value,str) and (value=="legacy" or bool(re.fullmatch(r"[a-f0-9]{32}", value)))

def profile_name(value):
    return isinstance(value,str) and 1<=len(value.strip())<=70 and not any(ord(c)<32 for c in value)

def profile_path(value):
    if not profile_id(value): raise HTTPException(422,"Identifiant de voix invalide.")
    return VOICE if value=="legacy" else PROFILES / (value+".json")

def atomic_json(path, data):
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_name(path.name+"."+uuid.uuid4().hex+".tmp")
    try:
        tmp.write_text(json.dumps(data,ensure_ascii=False),encoding="utf-8")
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)

def library():
    """Never overwrite the original voice; the first index exposes it as a legacy profile."""
    path=PROFILES / "index.json"
    if not path.exists():
        return {"schema":1,"selected":"legacy" if VOICE.exists() else None,
                "profiles":[{"id":"legacy","name":"Voix existante"}] if VOICE.exists() else []}
    try:
        data=json.loads(path.read_text(encoding="utf-8"))
        entries=data["profiles"]
        if data.get("schema")!=1 or not isinstance(entries,list) or len(entries)>MAX_PROFILES:
            raise ValueError()
        ids=set();names=set()
        for item in entries:
            if not isinstance(item,dict) or not profile_id(item.get("id")) or not profile_name(item.get("name")) or item["id"] in ids or item["name"].strip().casefold() in names:
                raise ValueError()
            ids.add(item["id"]);names.add(item["name"].strip().casefold())
        if data.get("selected") not in ids and (data.get("selected") is not None or ids):raise ValueError()
        return data
    except (ValueError,OSError,KeyError,TypeError,AttributeError):
        raise HTTPException(422,"Le catalogue des voix est illisible. Aucun fichier n’a été modifié.")

def find_profile(state, voice_id):
    for item in state["profiles"]:
        if item["id"]==voice_id:return item
    raise HTTPException(404,"Cette voix n’existe plus dans la bibliothèque.")

def reference(voice_id=None, state=None):
    state=state if state is not None else library()
    key=voice_id or state["selected"]
    if key is None:return None
    find_profile(state,key)
    try:
        data=json.loads(profile_path(key).read_text(encoding="utf-8"))
        wav_bytes(data["wav"])
        if not isinstance(data["transcript"],str) or not data["transcript"].strip() or len(data["transcript"])>1500:raise ValueError()
        return data
    except (ValueError,OSError,KeyError,TypeError):
        raise HTTPException(422,"La référence locale est illisible. Importe à nouveau ton échantillon.")

def summary(state=None):
    state=state if state is not None else library()
    message=None
    try:ref=reference(state=state)
    except HTTPException as e:ref=None;message=str(e.detail)
    return {"reference":bool(ref),"transcript":ref["transcript"] if ref else "",
            "profiles":state["profiles"],"selected":state["selected"],"reference_error":message}

def unique_name(state, name, except_id=None):
    name=name.strip()
    if not profile_name(name): raise HTTPException(422,"Choisis un nom de voix (70 caractères maximum).")
    if any(p["id"]!=except_id and p["name"].strip().casefold()==name.casefold() for p in state["profiles"]):
        raise HTTPException(409,"Ce nom est déjà utilisé. Choisis un autre nom.")
    return name


def path_for(url, op):
    if not isinstance(url,str): raise ValueError("invalid transfer")
    p=urlsplit(url)
    if p.scheme and (p.scheme!="http" or p.netloc!="127.0.0.1:8000"): raise ValueError("non-local transfer")
    if p.netloc and not p.scheme or p.query or p.fragment or not re.fullmatch(r"/wangp_api/(?:gallery|files)/"+op+r"/[A-Za-z0-9._~-]{1,4096}",p.path): raise ValueError("invalid transfer")
    return p.path

class MCP:
    def __init__(self,c,agent=None,extra_tools=None): self.allowed=ALLOWED | set(extra_tools or ()); self.agent=agent or AGENT; self.c=c; self.number=0; self.session=None; self.protocol="2025-03-26"
    async def rpc(self,method,params=None,notification=False):
        self.number+=1
        payload={"jsonrpc":"2.0","method":method,"params":params or {}}
        if not notification: payload["id"]=self.number
        h={"Accept":"application/json, text/event-stream","MCP-Protocol-Version":self.protocol,"X-WanGP-Agent-Id":self.agent}
        if self.session: h["Mcp-Session-Id"]=self.session
        async with self.c.stream("POST","/mcp",json=payload,headers=h,timeout=8 if method in ("initialize","tools/list","notifications/initialized") else 120) as res:
            if res.status_code in (401,403): raise HTTPException(401,"WanGP demande une autorisation MCP. Vérifie la configuration locale (guide).")
            res.raise_for_status()
            if res.headers.get("mcp-session-id"): self.session=res.headers["mcp-session-id"]
            if notification: return {}
            ct=res.headers.get("content-type","")
            if "text/event-stream" in ct:
                async for line in res.aiter_lines():
                    if not line.startswith("data:"): continue
                    data=json.loads(line[5:])
                    if data.get("id")==self.number: break
                else: raise ValueError("empty event")
            else:
                raw=await res.aread()
                if len(raw)>2_000_000: raise ValueError("response too large")
                data=json.loads(raw)
        if data.get("id")!=self.number or "error" in data: raise ValueError("MCP error")
        return data["result"]
    async def start(self):
        r=await self.rpc("initialize",{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"v-studio-voice","version":"1.0"}})
        if "wangp" not in str(r.get("serverInfo",{}).get("name","")).lower(): raise ValueError("wrong server")
        self.protocol=r.get("protocolVersion","2025-03-26")
        await self.rpc("notifications/initialized",notification=True)
        names={x.get("name") for x in (await self.rpc("tools/list")).get("tools",[])}
        if not self.allowed<=names: raise ValueError("API version unsupported")
    async def tool(self,name,arguments):
        if name not in self.allowed: raise ValueError("tool not allowed")
        r=await self.rpc("tools/call",{"name":name,"arguments":arguments})
        if r.get("isError"): raise ValueError("tool error")
        val=r.get("structuredContent")
        if not isinstance(val,dict):
            texts=[x["text"] for x in r.get("content",[]) if x.get("type")=="text"]
            val=json.loads(texts[0]) if texts else {}
        if isinstance(val.get("result"),dict) and set(val)=={"result"}: val=val["result"]
        if not isinstance(val,dict): raise ValueError("tool failure")
        if (val.get("status")=="error" or val.get("error")) and not (name=="wangp_session" and arguments.get("action")=="get_job" and val.get("status")=="error"): raise ValueError("tool failure")
        return val
    async def action(self,name,args): return await self.tool("wangp_session",{"action":name,"arguments":args})
    async def upload(self,raw):
        grant=await self.action("create_gallery_upload",{"filename":f"vstudio-{uuid.uuid4().hex}.wav"})
        res=await self.c.put(path_for(grant["upload_url"],"upload"),content=raw,headers={"Content-Type":"audio/wav"})
        res.raise_for_status()
        value=res.json()
        media=value.get("media_id")
        if not isinstance(media,str) or not re.fullmatch(r"audio:[a-zA-Z0-9_-]+",media): raise ValueError("not audio")
        return media
    async def download(self,media):
        grant=await self.action("create_gallery_download",{"media_id":media})
        max_bytes=24_000_000
        buf=bytearray()
        async with self.c.stream("GET",path_for(grant["download_url"],"download")) as r:
            r.raise_for_status()
            async for chunk in r.aiter_bytes():
                buf.extend(chunk)
                if len(buf)>max_bytes: raise ValueError("audio too large")
        b=bytes(buf)
        if b.startswith(b"RIFF") and b[8:12]==b"WAVE": mime="audio/wav"
        elif b.startswith(b"fLaC"): mime="audio/flac"
        elif b.startswith(b"ID3") or len(b)>2 and b[0]==255 and b[1]&224==224: mime="audio/mpeg"
        elif b.startswith(b"OggS"): mime="audio/ogg"
        elif b[4:8]==b"ftyp": mime="audio/mp4"
        else: raise ValueError("invalid audio output")
        return b,mime

@asynccontextmanager
async def connect(agent=None,extra_tools=None):
    async with httpx.AsyncClient(base_url=BASE,timeout=httpx.Timeout(120,connect=3),follow_redirects=False,trust_env=False,headers=access_headers()) as c:
        m=MCP(c,agent,extra_tools)
        try:
            await m.start()
            yield m
        except HTTPException: raise
        except (httpx.HTTPError,ValueError,KeyError,TypeError,AttributeError,IndexError):
            raise HTTPException(502,"WanGP n’a pas répondu correctement. Vérifie Agents → Enable MCP with Web UI (port 8000), ton modèle et le journal WanGP.")
        finally:
            if m.session:
                try: await c.delete("/mcp",headers={"Mcp-Session-Id":m.session,"MCP-Protocol-Version":m.protocol},timeout=3)
                except httpx.HTTPError: pass

class Ref(BaseModel):
    name:str=Field(default="Nouvelle voix",min_length=1,max_length=70)
    wav:str=Field(min_length=1,max_length=8_000_000)
    transcript:str=Field(min_length=1,max_length=1500)
class AudioIn(BaseModel):
    wav:str=Field(min_length=1,max_length=8_000_000)
class Speak(BaseModel):
    voice_id:str | None=Field(default=None,max_length=32)
    text:str=Field(min_length=1,max_length=1600)
    engine:Literal["omnivoice","qwen3_tts_base"]="omnivoice"
    use_reference_transcript:bool=False

@router.get("/status")
async def status():
    data=summary()
    try:
        async with connect(): pass
        ready=True; detail="WanGP MCP local détecté."
    except HTTPException as e:
        ready=False; detail=str(e.detail)
    return {"ready":ready,"detail":detail,**data}

@router.post("/reference")
async def save_ref(body:Ref,request:Request):
    verify_origin(request)
    if LOCK.locked(): raise HTTPException(409,"Attends la fin de la lecture.")
    wav_bytes(body.wav,max_seconds=30)
    if not body.transcript.strip(): raise HTTPException(422,"Transcription nécessaire.")
    state=library()
    if len(state["profiles"])>=MAX_PROFILES:raise HTTPException(409,"La bibliothèque est pleine (20 voix).")
    name=unique_name(state,body.name)
    key=uuid.uuid4().hex
    # Publish audio first, then the index. A failure cannot overwrite the previous profile.
    atomic_json(profile_path(key),{"wav":body.wav,"transcript":body.transcript})
    state["profiles"].append({"id":key,"name":name})
    state["selected"]=key
    try:atomic_json(PROFILES/"index.json",state)
    except OSError:
        profile_path(key).unlink(missing_ok=True)
        raise
    return summary(state)

class SelectVoice(BaseModel):
    id:str=Field(min_length=1,max_length=32)
class RenameVoice(SelectVoice):
    name:str=Field(min_length=1,max_length=70)

@router.post("/select")
async def select_voice(body:SelectVoice,request:Request):
    verify_origin(request)
    if LOCK.locked():raise HTTPException(409,"Attends la fin de la lecture.")
    state=library()
    reference(body.id,state)
    state["selected"]=body.id
    atomic_json(PROFILES/"index.json",state)
    return summary(state)

@router.post("/rename")
async def rename_voice(body:RenameVoice,request:Request):
    verify_origin(request)
    if LOCK.locked():raise HTTPException(409,"Attends la fin de la lecture.")
    state=library()
    item=find_profile(state,body.id)
    item["name"]=unique_name(state,body.name,body.id)
    atomic_json(PROFILES/"index.json",state)
    return summary(state)

@router.post("/remove")
async def remove_voice(body:SelectVoice,request:Request):
    verify_origin(request)
    if LOCK.locked():raise HTTPException(409,"Attends la fin de la lecture.")
    state=library()
    find_profile(state,body.id)
    state["profiles"]=[p for p in state["profiles"] if p["id"]!=body.id]
    if state["selected"]==body.id:
        state["selected"]=state["profiles"][0]["id"] if state["profiles"] else None
    # Legacy is kept untouched as a recovery backup. Other profile copies are removed
    # only after the user explicitly confirms removal in the UI.
    atomic_json(PROFILES/"index.json",state)
    if body.id!="legacy":profile_path(body.id).unlink(missing_ok=True)
    return summary(state)

@router.post("/transcribe")
async def transcribe(body:AudioIn,request:Request):
    verify_origin(request)
    raw=wav_bytes(body.wav,max_seconds=45)
    if LOCK.locked(): raise HTTPException(409,"Une opération audio est déjà en cours.")
    async with LOCK,connect() as m:
        media=await m.upload(raw)
        value=await m.tool("wangp_toolbox",{"action":"transcribe_media","arguments":{"media_id":media,"timestamp_type":"none"}})
        text=value.get("text","")
        if not isinstance(text,str) or not text.strip(): raise HTTPException(422,"Aucun texte détecté.")
        return {"text":text[:6000]}

@router.post("/speak")
async def speak(body:Speak,request:Request):
    global REF_CACHE
    verify_origin(request)
    ref=reference(body.voice_id)
    if not ref: raise HTTPException(422,"Importe ta voix de référence avant de lire.")
    if not body.text.strip(): raise HTTPException(422,"Texte vide.")
    if LOCK.locked(): raise HTTPException(409,"Une lecture ou transcription est déjà en cours.")
    # Do not interpret text as WanGP @file syntax or a file name.
    text="\u200b"+body.text.strip().replace("@file(","@file (")+"\n"
    transcript="\u200b"+ref["transcript"].strip()+"\n"
    async with LOCK,connect() as m:
        raw=wav_bytes(ref["wav"])
        fingerprint=hashlib.sha256(raw).hexdigest()
        if fingerprint not in REF_CACHE:
            if len(REF_CACHE)>=MAX_PROFILES: REF_CACHE.clear()
            REF_CACHE[fingerprint]=await m.upload(raw)
        settings={"model_type":body.engine,"prompt":text,"audio_prompt_type":"A",
                  "audio_guide":REF_CACHE[fingerprint],"model_mode":"french",
                  "multi_prompts_gen_type":"FG","prompt_enhancer":""}
        if body.engine=="omnivoice":
            settings.update(alt_prompt=transcript,duration_seconds=0,num_inference_steps=32,guidance_scale=2.0)
        else:
            # WanGP 22.02 Qwen3 Base: empty transcript enables x-vector-only conditioning.
            # Bound the generation without truncating normal-length French passages.
            settings.update(alt_prompt=transcript if body.use_reference_transcript else "",
                            duration_seconds=max(15,min(180,int(len(body.text)*0.20)+10)),
                            temperature=0.8)
        job=None
        try:
            initial=await m.tool("wangp_generate",{"settings":settings,"wait":False,"request_id":str(uuid.uuid4())})
            job=initial.get("job_id")
            if not isinstance(job,str): raise ValueError("no job")
            limit=time.monotonic()+300
            while time.monotonic()<limit:
                if await request.is_disconnected(): raise HTTPException(499,"Lecture interrompue.")
                snapshot=await m.action("get_job",{"job_id":job,"wait_s":2})
                if snapshot.get("status") in ("error","interrupted","cancelled","unknown_after_restart"): raise ValueError("generation failed")
                if snapshot.get("status")=="done":
                    items=(snapshot.get("result") or {}).get("gallery_items",[])
                    candidates=[i["media_id"] for i in items if i.get("media_type")=="audio" and i.get("media_id")]
                    if len(candidates)!=1: raise ValueError("no unique audio")
                    job=None
                    data,mime=await m.download(candidates[0])
                    return Response(data,media_type=mime,headers={"Cache-Control":"no-store"})
            raise HTTPException(504,"Lecture trop longue. Réduis le passage à lire.")
        except (ValueError,HTTPException,httpx.HTTPError,asyncio.CancelledError,KeyError,TypeError,AttributeError):
            REF_CACHE.pop(fingerprint,None)
            if job:
                try: await m.action("cancel_job",{"job_id":job})
                except Exception: pass
            raise
