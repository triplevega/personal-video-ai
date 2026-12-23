"""Non-destructive local timeline: imported MP4s, persistent sound, transitions and mixed MP4."""
import json
import shutil
import stat
import tempfile
import time
from pathlib import Path
from uuid import UUID, uuid4

import anyio
from fastapi import APIRouter, HTTPException, Request, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from . import preview_export as ff
from .store import record_job
from .video_cancel import require_local_origin

router = APIRouter(prefix="/api/montage-pro", route_class=ff._BoundedRenderRoute)
ROOT = Path(__file__).resolve().parents[2] / "data" / "montage-pro"
AUDIO = {"wav": ("wav", "audio/wav"), "mp3": ("mp3", "audio/mpeg"),
         "ogg": ("ogg", "audio/ogg"), "m4a": ("mov", "audio/mp4")}
TRANSITIONS = {"dissolve": "fade", "black": "fadeblack", "white": "fadewhite",
               "wipe": "wipeleft"}
FPS = 24


def safe_title(name: str) -> str:
    return Path(name.replace("\\", "/")).name[:160].strip() or "Média"


def regular(path: Path) -> bool:
    try:
        return stat.S_ISREG(path.lstat().st_mode) and path.resolve().parent == path.parent.resolve()
    except OSError:
        return False


async def receive_file(request: Request, path: Path, limit: int):
    size = 0
    if shutil.disk_usage(path.parent).free < limit + 512*1024*1024:
        raise HTTPException(507, "Espace disque insuffisant pour importer ce média.")
    try:
        with anyio.fail_after(180):
            async with await anyio.open_file(path, "xb") as f:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > limit:
                        raise HTTPException(413, "Fichier trop volumineux.")
                    await f.write(chunk)
        if not size:
            raise HTTPException(422, "Fichier vide.")
    except TimeoutError:
        raise HTTPException(408, "Import expiré.")


@router.post("/video", status_code=201)
async def import_video(request: Request, name: str = Query(max_length=180)):
    require_local_origin(request)
    _, probe = await anyio.to_thread.run_sync(ff._require_tools)
    new_id = uuid4()
    dest = ff.archive_path(str(new_id))
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(".part")
    try:
        await receive_file(request, part, ff.MAX_CLIP_BYTES)
        with part.open("rb") as f:
            if f.read(12)[4:8] != b"ftyp":
                raise ff.PreviewError("Importe un fichier MP4 valide.")
        meta = await anyio.to_thread.run_sync(ff._probe, probe, part, "mov", time.monotonic()+25)
        streams = ff._streams(meta, "video")
        if not streams:
            raise ff.PreviewError("Aucune vidéo détectée.")
        duration = ff._duration(streams[0].get("duration"), meta.get("format", {}).get("duration"))
        if duration > 3600 or not (1 <= streams[0].get("width",0) <= 8192 and 1 <= streams[0].get("height",0) <= 8192):
            raise ff.PreviewError("Dimensions ou durée de vidéo non prises en charge.")
        part.replace(dest)
        record_job(str(new_id), safe_title(name), None, round(duration), None, provider="montage_import")
        return {"id": str(new_id), "title": safe_title(name)}
    except ff.PreviewError as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        part.unlink(missing_ok=True)


def audio_info(id: UUID):
    folder = ROOT / "audio"
    file = folder / (str(id)+".json")
    try:
        if not regular(file): raise ValueError()
        data = json.loads(file.read_text(encoding="utf-8"))
        ext = data["ext"]
        if ext not in AUDIO: raise ValueError()
        path = folder / (str(id)+"."+ext)
        if not regular(path) or not 0 < path.stat().st_size <= 128*1024*1024: raise ValueError()
        return data, path, AUDIO[ext]
    except (OSError, ValueError, KeyError, TypeError):
        raise HTTPException(404, "Audio importé introuvable.")


@router.post("/audio", status_code=201)
async def import_audio(request: Request, name: str = Query(max_length=180)):
    require_local_origin(request)
    ext = name.rsplit(".", 1)[-1].lower()
    if ext not in AUDIO:
        raise HTTPException(415, "WAV, MP3, OGG ou M4A uniquement.")
    _, probe = await anyio.to_thread.run_sync(ff._require_tools)
    folder = ROOT / "audio"
    folder.mkdir(parents=True, exist_ok=True)
    id = uuid4()
    part, dest = folder/(str(id)+".part"), folder/(str(id)+"."+ext)
    try:
        await receive_file(request, part, 128*1024*1024)
        meta = await anyio.to_thread.run_sync(ff._probe, probe, part, AUDIO[ext][0], time.monotonic()+25)
        streams = ff._streams(meta, "audio")
        if not streams: raise ff.PreviewError("Aucune piste sonore.")
        duration = ff._duration(streams[0].get("duration"), meta.get("format", {}).get("duration"))
        if duration > 3600: raise ff.PreviewError("Audio limité à une heure.")
        data = {"id": str(id), "title": safe_title(name), "duration": duration, "ext": ext}
        part.replace(dest)
        (folder/(str(id)+".json")).write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return data
    except ff.PreviewError as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        part.unlink(missing_ok=True)


@router.get("/audio/{id}")
def play_audio(id: UUID):
    _, path, (_, mime) = audio_info(id)
    return FileResponse(path, media_type=mime)


class Cut(ff.Piece):
    transition: str = Field(default="cut", pattern="^(cut|dissolve|black|white|wipe)$")
    overlap: ff.Number = Field(default=.5, ge=0, le=3)
    level: ff.Number = Field(default=1, ge=0, le=1)


class Sound(BaseModel):
    model_config = ConfigDict(extra="forbid")
    audio_id: UUID
    start: ff.Number = Field(ge=0, le=300)
    in_point: ff.Number = Field(ge=0, le=3600)
    out_point: ff.Number = Field(gt=0, le=3600)
    level: ff.Number = Field(ge=0, le=1)
    fade_in: ff.Number = Field(default=0, ge=0, le=10)
    fade_out: ff.Number = Field(default=0, ge=0, le=10)

    @model_validator(mode="after")
    def check_range(self):
        if self.out_point <= self.in_point: raise ValueError("Extrait sonore vide.")
        return self


class Timeline(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pieces: list[Cut] = Field(min_length=1, max_length=40)
    audio: list[Sound] = Field(default_factory=list, max_length=24)
    resolution: str = Field(default="720", pattern="^(480|720|1080)$")

    @model_validator(mode="after")
    def check_duration(self):
        if sum(p.frames for p in self.pieces)>300*FPS:
            raise ValueError("Montage limité à 5 minutes avant transitions.")
        return self


def overlaps(pieces):
    """Integer-frame overlaps, reserve half of each shot for the other boundary."""
    return [0]+[min(round(p.overlap*FPS), p.frames//2, pieces[i-1].frames//2)
                if p.transition != "cut" else 0 for i,p in enumerate(pieces[1:], 1)]


def render(body: Timeline, ffmpeg: str, ffprobe: str, directory: Path) -> Path:
    deadline = time.monotonic()+900
    paths=[]
    for p in body.pieces:
        path=ff._local_clip(p.clip_id)
        meta=ff._probe(ffprobe,path,"mov",deadline)
        streams=ff._streams(meta,"video")
        if not streams: raise ff.PreviewError("Un plan ne contient pas de vidéo.")
        stream=streams[0]
        if not (1<=stream.get("width",0)<=8192 and 1<=stream.get("height",0)<=8192):
            raise ff.PreviewError("Dimensions vidéo non prises en charge.")
        length=ff._duration(stream.get("duration"),meta.get("format",{}).get("duration"))
        if p.out_point>length+.02: raise ff.PreviewError("Coupe au-delà du plan.")
        paths.append((path,stream,bool(ff._streams(meta,"audio"))))
    size=int(body.resolution)
    first=paths[0][1]
    wide=(round(size*16/9/2)*2,size)
    w,h=(wide[::-1] if first["height"]>first["width"] else (size,size) if first["height"]==first["width"] else wide)
    cmd=[ffmpeg,"-hide_banner","-v","error","-nostdin","-y","-max_alloc","268435456","-filter_threads","2","-filter_complex_threads","2"]
    for i,(piece,(path,_,has_audio)) in enumerate(zip(body.pieces,paths)):
        d=piece.frames/FPS
        args=[*cmd,"-ss",f"{piece.in_point:.9f}",*ff._input_options("mov"),"-threads","2","-i",str(path)]
        if has_audio and piece.level>0:
            args+=["-map","0:v:0","-map","0:a:0","-af",f"aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,volume={piece.level:.6f},apad"]
        else:
            args+=["-f","lavfi","-i","anullsrc=r=48000:cl=stereo","-map","0:v:0","-map","1:a:0"]
        vf=f"fps={FPS},scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,tpad=stop_mode=clone:stop_duration=0.1"
        ff._run([*args,"-vf",vf,"-t",f"{d:.9f}","-map_metadata","-1","-c:v","libx264","-threads","2","-preset","veryfast","-crf","18","-pix_fmt","yuv420p","-c:a","pcm_s16le",str(directory/f"clip{i}.mkv")],deadline)
    overlap=overlaps(body.pieces)
    elapsed=body.pieces[0].frames
    args=cmd[:]
    filters=[]
    for i in range(len(paths)):
        args+=["-threads","2","-i",str(directory/f"clip{i}.mkv")]
        filters += [f"[{i}:v]fps=24,settb=1/24[v{i}]",f"[{i}:a]asetpts=PTS-STARTPTS[a{i}]"]
    v,a="v0","a0"
    for i,p in enumerate(body.pieces[1:],1):
        nv,na=f"vo{i}",f"ao{i}"
        if overlap[i]:
            d=overlap[i]/FPS; offset=(elapsed-overlap[i])/FPS
            filters += [f"[{v}][v{i}]xfade=transition={TRANSITIONS[p.transition]}:duration={d:.9f}:offset={offset:.9f}[xf{i}];[xf{i}]fps=24,settb=1/24[{nv}]",
                        f"[{a}][a{i}]acrossfade=ns={overlap[i]*2000}[{na}]"]
        else:
            filters += [f"[{v}][{a}][v{i}][a{i}]concat=n=2:v=1:a=1[cv{i}][{na}];[cv{i}]fps=24,settb=1/24[{nv}]"]
        v,a=nv,na
        elapsed+=p.frames-overlap[i]
    duration=elapsed/FPS
    mix=[f"[{a}]"]
    for j,s in enumerate(body.audio):
        data,path,(fmt,_)=audio_info(s.audio_id)
        if s.out_point>float(data["duration"])+.02: raise ff.PreviewError("Coupe au-delà de la piste audio.")
        if s.start>=duration or s.level==0: continue
        span=min(s.out_point-s.in_point,duration-s.start)
        i=len(paths)+len(mix)-1
        args+= [*ff._input_options(fmt),"-threads","2","-i",str(path)]
        chain=f"[{i}:a]atrim=start={s.in_point:.6f}:duration={span:.6f},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume={s.level:.6f}"
        fi,fo=min(s.fade_in,span/2),min(s.fade_out,span/2)
        if fi: chain+=f",afade=t=in:st=0:d={fi:.6f}"
        if fo: chain+=f",afade=t=out:st={span-fo:.6f}:d={fo:.6f}"
        label=f"sound{j}"
        chain+=f",adelay={round(s.start*1000)}:all=1[{label}]"
        filters.append(chain);mix.append(f"[{label}]")
    filters.append("".join(mix)+f"amix=inputs={len(mix)}:duration=first:normalize=0,alimiter=limit=0.95:level=0:latency=1[mix]")
    output=directory/"montage.mp4"
    ff._run([*args,"-filter_complex",";".join(filters),"-map",f"[{v}]","-map","[mix]","-t",f"{duration:.9f}","-c:v","libx264","-threads","2","-preset","veryfast","-crf","20","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-movflags","+faststart",str(output)],deadline)
    return output


@router.post("/render")
def render_timeline(body: Timeline, request: Request):
    require_local_origin(request)
    if not ff._render_guard.acquire(blocking=False):
        raise HTTPException(409,"Un autre montage est en cours de calcul.")
    try:
        ffmpeg,probe=ff._require_tools()
        folder=ROOT/"exports";folder.mkdir(parents=True,exist_ok=True)
        id=uuid4()
        with tempfile.TemporaryDirectory(prefix="vstudio-montage-",dir=folder) as temp:
            path=render(body,ffmpeg,probe,Path(temp))
            path.replace(folder/(str(id)+".mp4"))
        return {"id":str(id),"duration":(sum(p.frames for p in body.pieces)-sum(overlaps(body.pieces)))/FPS}
    except ff.PreviewError as exc:
        raise HTTPException(422,str(exc)) from exc
    finally:
        ff._render_guard.release()


@router.get("/exports/{id}")
def export_video(id: UUID, download: bool=False):
    path=ROOT/"exports"/(str(id)+".mp4")
    if not regular(path): raise HTTPException(404,"Montage introuvable.")
    return FileResponse(path,media_type="video/mp4",filename="v-studio-montage.mp4",content_disposition_type="attachment" if download else "inline")
