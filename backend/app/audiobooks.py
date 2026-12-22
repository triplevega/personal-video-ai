"""Local, incremental PCM assembly. No model calls, remote URLs, arbitrary paths."""
import asyncio
import io
import json
import re
import shutil
import struct
import time
import uuid
import wave
from pathlib import Path
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Request, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from .voice import verify_origin, atomic_json

router=APIRouter(prefix="/api/voice/audiobooks")
ROOT=Path(__file__).resolve().parents[2]/"data"/"audiobooks"
RATE=24000
MAX_CHUNK=30_000_000
MAX_DATA=3_900_000_000
RESERVE=512*1024*1024
LOCK=asyncio.Lock()
ACTIVE={}

def path_for(id,suffix):
    if not re.fullmatch(r"[a-f0-9]{32}",id):
        raise HTTPException(404,"Livre audio introuvable.")
    return ROOT/(id+suffix)

def temp_for(id):return path_for(id,".part")
def wav_for(id):return path_for(id,".wav")
def meta_for(id):return path_for(id,".json")

def header(size):
    return struct.pack("<4sI4s4sIHHIIHH4sI",b"RIFF",size+36,b"WAVE",b"fmt ",16,1,1,RATE,RATE*2,2,16,b"data",size)

def audio_frames(raw):
    try:
        with wave.open(io.BytesIO(raw),"rb") as w:
            if w.getnchannels()!=1 or w.getsampwidth()!=2 or w.getframerate()!=RATE or w.getcomptype()!="NONE" or not 0<w.getnframes()<=RATE*600:
                raise ValueError()
            data=w.readframes(w.getnframes())
            if len(data)!=w.getnframes()*2:raise ValueError()
            return data
    except (ValueError,wave.Error,EOFError):
        raise HTTPException(422,"Le passage doit être un WAV PCM mono 24 kHz, 16 bits, complet.")

def metadata(id):
    try:
        value=json.loads(meta_for(id).read_text(encoding="utf-8"))
        if value.get("id")!=id or not wav_for(id).is_file() or wav_for(id).stat().st_size!=value["bytes"]:raise ValueError()
        return value
    except (ValueError,KeyError,OSError,AttributeError):raise HTTPException(404,"Livre audio introuvable.")

class Start(BaseModel):
    title:str=Field(min_length=1,max_length=150)
    pages:int=Field(ge=1,le=300)

def title_name(s):
    title=re.sub(r'[<>:"/\\|?*\x00-\x1f]',"_",s).strip(" .")
    return (title or "Livre audio")[:120]

@router.get("")
async def list_books():
    books=[]
    if ROOT.exists():
        for p in ROOT.glob("*.json"):
            try:books.append(metadata(p.stem))
            except HTTPException:continue
    return {"books":sorted(books,key=lambda x:x["created"],reverse=True)}

@router.post("/start")
async def start(body:Start,request:Request):
    verify_origin(request)
    async with LOCK:
        ROOT.mkdir(parents=True,exist_ok=True)
        # Discard only abandoned temporary assemblies, never completed audio.
        cutoff=time.time()-86400
        for p in ROOT.glob("*.part"):
            if re.fullmatch(r"[a-f0-9]{32}",p.stem) and p.stat().st_mtime<cutoff:
                p.unlink(missing_ok=True);ACTIVE.pop(p.stem,None)
        if len(ACTIVE)>=2:raise HTTPException(409,"Un assemblage audio est déjà en cours.")
        if shutil.disk_usage(ROOT).free<RESERVE:raise HTTPException(507,"Espace disque insuffisant (réserve : 512 Mio).")
        id=uuid.uuid4().hex;temp_for(id).write_bytes(header(0))
        ACTIVE[id]={"title":title_name(body.title),"pages":body.pages,"size":0,"next":0}
        return {"id":id}

@router.post("/{id}/append")
async def append(id:str,request:Request,index:int=Query(ge=0)):
    verify_origin(request)
    temp_for(id)
    raw=bytearray()
    async for b in request.stream():
        raw.extend(b)
        if len(raw)>MAX_CHUNK:raise HTTPException(413,"Passage audio trop volumineux.")
    data=audio_frames(raw)
    async with LOCK:
        state=ACTIVE.get(id)
        if not state or not temp_for(id).is_file():raise HTTPException(404,"Assemblage introuvable.")
        if index!=state["next"]:raise HTTPException(409,"Passage en double ou désordonné.")
        if state["size"]+len(data)>MAX_DATA:raise HTTPException(413,"Ce livre dépasse la limite WAV de 3,9 Go. Prépare-le en plusieurs sections.")
        if shutil.disk_usage(ROOT).free<len(data)+RESERVE:raise HTTPException(507,"Espace disque insuffisant pour poursuivre.")
        try:
            with temp_for(id).open("ab") as f:f.write(data)
        except OSError:
            # Never finalize a partially written fragment.
            with temp_for(id).open("r+b") as f:f.truncate(44+state["size"])
            raise HTTPException(507,"Impossible d’écrire le passage sur le disque.")
        state["size"]+=len(data);state["next"]+=1
        return {"bytes":state["size"],"seconds":state["size"]/(RATE*2)}

@router.post("/{id}/finish")
async def finish(id:str,request:Request):
    verify_origin(request)
    temp_for(id)
    async with LOCK:
        state=ACTIVE.get(id)
        if not state or not state["size"]:raise HTTPException(422,"Aucun passage audio à enregistrer.")
        if temp_for(id).stat().st_size!=44+state["size"]:raise HTTPException(422,"Assemblage incomplet.")
        with temp_for(id).open("r+b") as f:f.write(header(state["size"]))
        value={"id":id,"title":state["title"],"pages":state["pages"],"bytes":44+state["size"],"seconds":state["size"]/(RATE*2),"created":datetime.now(timezone.utc).isoformat()}
        atomic_json(meta_for(id),value)
        try:temp_for(id).replace(wav_for(id))
        except OSError:
            meta_for(id).unlink(missing_ok=True)
            raise HTTPException(507,"Impossible de finaliser le livre audio.")
        ACTIVE.pop(id,None)
        return value

@router.post("/{id}/cancel")
async def cancel(id:str,request:Request):
    verify_origin(request)
    temp_for(id)
    async with LOCK:
        if id in ACTIVE:
            temp_for(id).unlink(missing_ok=True);ACTIVE.pop(id,None)
    return {"cancelled":True}

@router.get("/{id}/audio")
async def audio(id:str,download:bool=False):
    value=metadata(id)
    return FileResponse(wav_for(id),media_type="audio/wav",filename=value["title"]+".wav",content_disposition_type="attachment" if download else "inline",headers={"Cache-Control":"no-store"})

@router.post("/{id}/remove")
async def remove(id:str,request:Request):
    verify_origin(request)
    async with LOCK:
        metadata(id);wav_for(id).unlink();meta_for(id).unlink()
    return {"removed":True}
