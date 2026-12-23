"""Local non-destructive audio mixing and WAV export."""
import math
import json
import random
import shutil
import tempfile
import time
import wave
from array import array
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator

from . import montage_pro as mp
from . import preview_export as ff
from .video_cancel import require_local_origin
from .sound_fx import TrackFX, tonal_filters, time_filters

router = APIRouter(prefix="/api/sound-studio", route_class=ff._BoundedRenderRoute)
ROOMS = {"room": (0.9, .018), "hall": (2.8, .035), "cathedral": (6.0, .06),
         "studio": (.35,.008), "plate": (1.7,.012), "tunnel": (2.4,.045),
         "warehouse": (3.4,.028), "darkhall": (4.4,.055), "cavern": (7.2,.085)}
# Early reflections, diffusion and damping for distinct synthetic spaces.
CHARACTER = {
 "studio": (.30,.015, [(0,.38),(.013,.18),(.028,.08)]),
 "plate": (.21,.032, [(0,.12),(.01,.08),(.024,.055),(.038,.045)]),
 "tunnel": (.58,.018, [(0,.43),(.075,.28),(.15,.16),(.23,.095),(.31,.06)]),
 "warehouse": (.43,.027, [(0,.38),(.033,.23),(.082,.17),(.137,.12),(.19,.07)]),
 "darkhall": (.81,.031, [(0,.28),(.052,.15),(.10,.10),(.17,.075)]),
 "cavern": (.64,.028, [(0,.35),(.11,.25),(.23,.18),(.35,.12),(.49,.08)])
}
RATE = 48000


class Track(mp.Sound):
    pan: ff.Number = Field(default=0, ge=-1, le=1)
    pitch: ff.Number = Field(default=0, ge=-12, le=12)
    room: str = Field(default="none", pattern="^(none|room|hall|cathedral|studio|plate|tunnel|warehouse|darkhall|cavern)$")
    wet: ff.Number = Field(default=.25, ge=0, le=1)
    lowcut: ff.Number = Field(default=20, ge=20, le=1000)
    highcut: ff.Number = Field(default=20000, ge=500, le=20000)
    mute: bool = False
    loop: bool = Field(default=False, strict=True)
    fx: TrackFX | None = None


class Mix(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(default="Bande-son", min_length=1, max_length=100)
    tracks: list[Track] = Field(min_length=1, max_length=16)
    master: ff.Number = Field(default=.8, ge=0, le=1)
    duration: ff.Number = Field(gt=0, le=300)

    @model_validator(mode="after")
    def check_duration(self):
        if not any(not x.mute and x.level > 0 and x.start < self.duration for x in self.tracks):
            raise ValueError("Aucune piste audible dans la durée du mix.")
        return self


def impulse(path: Path, room: str):
    """Original synthetic stereo room impulse, early reflections and diffuse decay."""
    seconds, predelay = ROOMS[room]
    rng = random.Random(487+len(room) if room not in CHARACTER else 487+sum(ord(x) for x in room))
    frames = round(seconds*RATE)
    start = round(predelay*RATE)
    samples = array("h")
    # Approximate -60 dB decay at end; independent filtered noise for stereo.
    state = [0., 0.]
    damping,diffusion,ref = CHARACTER.get(room,(.52,.025,((0,.45),(.019,.28),(.043,.19),(.072,.12),(.119,.09))))
    reflections = {start+round(t*RATE): a for t,a in ref}
    for n in range(frames):
        for ch in range(2):
            if n < start:
                samples.append(0)
                continue
            elapsed = (n-start)/RATE
            state[ch] = damping*state[ch]+(1-damping)*rng.uniform(-1,1)
            diffuse = diffusion*state[ch]*math.exp(-6.9*elapsed/max(.1, seconds-predelay))
            early = reflections.get(n-(ch*53),0)
            samples.append(round(32767*(diffuse+early)))
    if __import__("sys").byteorder != "little":
        samples.byteswap()
    with wave.open(str(path),"wb") as w:
        w.setparams((2,2,RATE,0,"NONE","not compressed"))
        w.writeframes(samples.tobytes())


def render_mix(body: Mix, ffmpeg: str, folder: Path) -> Path:
    deadline = time.monotonic()+300
    # Fixed silent base guarantees exact requested output duration.
    args = [ffmpeg,"-hide_banner","-v","error","-nostdin","-y","-max_alloc","268435456",
            "-filter_complex_threads","2","-f","lavfi","-t",f"{body.duration:.6f}",
            "-i","anullsrc=r=48000:cl=stereo"]
    filters = ["[0:a]aformat=sample_fmts=fltp:channel_layouts=stereo[base]"]
    mix = ["[base]"]
    index = 1
    impulses: dict[str,Path] = {}
    supported = ff._run([ffmpeg,"-hide_banner","-filters"],deadline)
    rubberband = " rubberband " in supported
    for j,s in enumerate(body.tracks):
        data,path,(fmt,_) = mp.audio_info(s.audio_id)
        if s.out_point > float(data["duration"])+.02:
            raise ff.PreviewError("Une coupe dépasse la durée de son fichier audio.")
        if s.mute or s.level==0 or s.start>=body.duration:
            continue
        source_span = min(s.out_point-s.in_point,body.duration-s.start)
        span = body.duration-s.start if s.loop else source_span
        if source_span < .005:
            continue
        args += [*ff._input_options(fmt), "-threads","2","-i",str(path)]
        chain = (f"[{index}:a]atrim=start={s.in_point:.6f}:duration={source_span:.6f},"
                 "asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo")
        index += 1
        if abs(s.pitch)>.0001:
            ratio = 2**(s.pitch/12)
            if rubberband:
                chain += f",rubberband=tempo=1:pitch={ratio:.8f}"
            else:
                chain += f",asetrate={round(RATE*ratio)},aresample={RATE},atempo={1/ratio:.8f}"
        if s.loop and span > source_span + 1/RATE:
            # Buffer exactly the selected source interval, not a series of
            # copies. The WAV loop stays sample-aligned after pitch shifting.
            source_samples = max(1, round(source_span*RATE))
            output_samples = max(1, round(span*RATE))
            chain += (f",apad,atrim=end_sample={source_samples},"
                      f"aloop=loop=-1:size={source_samples}:start=0,"
                      f"atrim=end_sample={output_samples},asetpts=N/SR/TB")
        else:
            chain += f",apad,atrim=duration={span:.6f}"
        if s.lowcut>20: chain+=f",highpass=f={s.lowcut:.3f}"
        if s.highcut<20000: chain+=f",lowpass=f={s.highcut:.3f}"
        chain += tonal_filters(s.fx)
        fi,fo=min(s.fade_in, span/2),min(s.fade_out,span/2)
        if fi: chain+=f",afade=t=in:st=0:d={fi:.6f}"
        if fo: chain+=f",afade=t=out:st={span-fo:.6f}:d={fo:.6f}"
        # Balance, not forced mono: preserves stereo sources.
        chain+=f",volume={s.level:.6f},pan=stereo|c0={min(1,1-s.pan):.6f}*c0|c1={min(1,1+s.pan):.6f}*c1"
        extra, effected_span = time_filters(s.fx,span,body.duration-s.start)
        chain += extra
        label=f"trk{j}"
        if s.room!="none" and s.wet>0:
            ir=impulses.get(s.room)
            if ir is None:
                ir=folder/(s.room+".wav")
                impulse(ir,s.room)
                impulses[s.room]=ir
            args+=["-protocol_whitelist","file","-f","wav","-i",str(ir)]
            iridx=index; index+=1
            tail=min(ROOMS[s.room][0],max(0,body.duration-s.start-effected_span))
            padded=effected_span+tail
            filters.append(chain+f",apad=pad_dur={tail:.6f},atrim=duration={padded:.6f},asplit=2[d{j}][r{j}]")
            filters.append(f"[{iridx}:a]aformat=sample_fmts=fltp:channel_layouts=stereo[ir{j}]")
            # Separate dry branch for independently controlled mix.
            filters.append(f"[r{j}][ir{j}]afir=dry=1:wet=1:irfmt=input:maxir=8:irnorm=-1,volume={s.wet:.6f}[w{j}]")
            filters.append(f"[d{j}][w{j}]amix=inputs=2:duration=first:normalize=0,adelay={round(s.start*RATE)}S:all=1[{label}]")
        else:
            filters.append(chain+f",adelay={round(s.start*RATE)}S:all=1[{label}]")
        mix.append(f"[{label}]")
    filters.append("".join(mix)+f"amix=inputs={len(mix)}:duration=first:normalize=0,volume={body.master:.6f},alimiter=limit=0.85:level=0:latency=1[out]")
    dest=folder/"mix.wav"
    ff._run([*args,"-filter_complex",";".join(filters),"-map","[out]","-t",f"{body.duration:.6f}",
             "-map_metadata","-1","-c:a","pcm_s16le","-ar",str(RATE),"-ac","2",str(dest)],deadline)
    with wave.open(str(dest),"rb") as w:
        if w.getnchannels()!=2 or w.getframerate()!=RATE or abs(w.getnframes()/RATE-body.duration)>.05:
            raise ff.PreviewError("Durée ou format du mix inattendus.")
    return dest


@router.post("/render")
def render(body: Mix, request: Request):
    require_local_origin(request)
    if not ff._render_guard.acquire(blocking=False):
        raise HTTPException(409,"Un autre montage ou mixage est en cours.")
    try:
        ffmpeg,_=ff._require_tools()
        folder=mp.ROOT/"audio"
        folder.mkdir(parents=True,exist_ok=True)
        if shutil.disk_usage(folder).free < 700*1024*1024:
            raise HTTPException(507,"Espace disque insuffisant.")
        id=uuid4()
        dest=folder/(str(id)+".wav")
        meta=folder/(str(id)+".json")
        name=mp.safe_title(body.title).removesuffix(".wav")+".wav"
        with tempfile.TemporaryDirectory(prefix="vstudio-son-",dir=folder) as temp:
            path=render_mix(body,ffmpeg,Path(temp))
            path.replace(dest)
        data={"id":str(id),"title":name,"duration":body.duration,"ext":"wav"}
        try:
            meta.write_text(json.dumps(data,ensure_ascii=False),encoding="utf-8")
        except OSError:
            dest.unlink(missing_ok=True)
            raise
        return data
    except ff.PreviewError as exc:
        raise HTTPException(422,str(exc)) from exc
    finally:
        ff._render_guard.release()
