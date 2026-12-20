"""One private, offline Kandinsky LoRA training process at a time."""
from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import signal
import subprocess
import threading
import time
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4
from zipfile import ZIP_STORED, BadZipFile, ZipFile

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from .kandinsky_compat import stage_comfy_adapter
from .kandinsky_lora import (TRAIN_BASE, MAX_FILE, check_adapter, import_stream,
                            local_base, read_header, roots, safe_entry)

ROOT=Path(__file__).resolve().parents[2]
TRAIN_DIR=ROOT/"data/kandinsky-training"
CONFIG=ROOT/"config/kandinsky-training.local.json"
router=APIRouter(prefix="/api/kandinsky/training")
MAX_ARCHIVE=97_000_000
JOBS_LIMIT=24
SCRIPTS=("kandinsky6_cache_latents.py","kandinsky6_cache_text_encoder_outputs.py","kandinsky6_train_network.py")
TRAIN_BRIDGE=Path(__file__).with_name("kandinsky_compat.py")
PROFILES={"smoke":(256,3,4),"project":(384,200,8)}
STAGES=("preflight","latents","captions","training","validation")
TOKEN=r"^[a-z][a-z0-9_]{2,23}$"
lock=threading.RLock()
current=None
worker_process=None
stop_requested=False


class Setup(BaseModel):
    model_config=ConfigDict(extra="forbid")
    trainer:str=Field(min_length=1,max_length=512)
    snapshot:str=Field(min_length=1,max_length=512)
    dit:str=Field(default="",max_length=640)


def guard(request: Request):
    hosts={"127.0.0.1","localhost","::1","testserver"}
    if (request.url.hostname not in hosts or request.headers.get("sec-fetch-site")=="cross-site"
        or request.headers.get("origin") not in (None,"http://127.0.0.1:5173","http://localhost:5173","http://127.0.0.1:8000","http://localhost:8000")):
        raise HTTPException(403, detail="Ouvre l’atelier depuis v studio sur cet ordinateur.")


def fail(message, code=422):
    raise HTTPException(code, detail=message)


def local_path(raw, label, directory=True):
    path=Path(raw.strip().strip('"'))
    if raw.startswith(("\\\\","//")) or not path.is_absolute() or ".." in path.parts or not safe_entry(path,directory):
        fail(f"{label} : indique un chemin local existant, sans raccourci ni lien symbolique.")
    return path


def validate_setup(setup):
    trainer=local_path(setup.trainer,"Dossier Musubi")
    snapshot=local_path(setup.snapshot,"Dossier des composants Kandinsky")
    if not all(safe_entry(trainer/name, False) for name in SCRIPTS):
        fail("Le dossier Musubi ne contient pas les trois outils Kandinsky attendus. Installe la version indiquée dans le guide.")
    relative=(".venv/Scripts/python.exe","venv/Scripts/python.exe") if os.name=="nt" else (".venv/bin/python","venv/bin/python")
    python=next((trainer / p for p in relative if (trainer / p).is_file()),None)
    if not python:
        fail("Environnement Python Musubi introuvable (.venv ou venv). Termine l’installation dans le dossier du moteur.")
    for sub in ("vae","audio_vae","text_encoder","text_encoder_2"):
        if not safe_entry(snapshot/sub, True) or not any(p.is_file() and p.suffix in (".safetensors",".pth",".bin",".pt") for p in (snapshot/sub).iterdir()):
            fail("Composants Kandinsky incomplets : "+sub+". Le dossier attendu est le snapshot Lite officiel.")
    dit=local_path(setup.dit,"Modèle Lite Base INT8",False)
    if dit.name!=TRAIN_BASE:
        fail("Choisis "+TRAIN_BASE+" (Lite Base). Le checkpoint Lite Distill ne peut pas être entraîné avec ce moteur.")
    try:
        tensors,_=read_header(dit)
        shape=tensors["out_layer.out_layer.weight"]["shape"]
        if shape[0]!=64 or tensors["visual_embeddings.in_layer.weight"]["shape"][0]!=1792 or not any(k.endswith(".comfy_quant") for k in tensors):
            raise ValueError("model family")
    except (ValueError, KeyError, TypeError, IndexError, OSError, RecursionError):
        fail("Ce fichier n’a pas l’en-tête du Kandinsky 6 Lite Base INT8 attendu.")
    return trainer, snapshot, dit, python


def disk_json(path,value):
    temp=path.with_name(path.name+".part-"+uuid4().hex)
    try:
        temp.write_text(json.dumps(value,ensure_ascii=False),encoding="utf-8")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def setup_from_disk():
    if not CONFIG.is_file():
        fail("Configure Musubi et les composants Kandinsky avant l’entraînement.",409)
    try:
        return Setup.model_validate_json(CONFIG.read_text(encoding="utf-8"))
    except (ValueError,OSError) as exc:
        raise HTTPException(409,detail="Configuration d’entraînement illisible. Enregistre-la de nouveau.") from exc


@router.get("/setup")
def get_setup(request:Request):
    guard(request)
    if not CONFIG.is_file():
        return {"configured":False}
    setup=setup_from_disk()
    return {"configured":True,**setup.model_dump()}


@router.post("/setup")
async def configure(request:Request, setup:Setup):
    guard(request)
    if not setup.dit.strip():
        try:
            async with httpx.AsyncClient(timeout=10,trust_env=False) as client:
                folders=await roots(client,local_base(),"diffusion_models")
            path=next((p/TRAIN_BASE for p in folders if safe_entry(p/TRAIN_BASE,False)),None)
            if path:
                setup.dit=str(path)
        except (httpx.HTTPError,ValueError):
            pass
        if not setup.dit:
            fail("Ouvre ComfyUI avec le modèle Lite Base installé pour le détecter, ou indique son chemin ici.",409)
    trainer,snapshot,dit,_=validate_setup(setup)
    CONFIG.parent.mkdir(parents=True,exist_ok=True)
    setup=Setup(trainer=str(trainer),snapshot=str(snapshot),dit=str(dit))
    disk_json(CONFIG,setup.model_dump())
    return {"configured":True,**setup.model_dump()}


def workspace_root():
    TRAIN_DIR.mkdir(parents=True,exist_ok=True)
    if not safe_entry(TRAIN_DIR,True):
        fail("Le dossier des entraînements n’est pas accessible.",409)
    return TRAIN_DIR


def job_directory(identifier: str):
    directory=TRAIN_DIR/identifier
    if not safe_entry(directory,True):
        fail("Entraînement introuvable.",404)
    return directory


def expand_dataset(source, destination, token):
    """Extract only the fixed flat image/caption contract, never zip paths."""
    images={}
    captions={}
    with ZipFile(source) as bundle:
        entries=bundle.infolist()
        if not 6<=len(entries)<=80 or any(x.compress_type!=ZIP_STORED for x in entries):
            fail("Le jeu d’images est invalide. Prépare-le depuis l’onglet LoRA.")
        for item in entries:
            match=re.fullmatch(r"ref-(\d{3})\.(png|jpg|webp|txt)",item.filename)
            if (not match or item.flag_bits&1 or item.file_size<1 or item.file_size>10_000_000):
                fail("Le jeu contient un fichier non pris en charge.")
            number, extension=match.groups()
            target=captions if extension=="txt" else images
            if number in target:
                fail("Une image ou sa légende est en double.")
            with bundle.open(item) as file:
                if extension=="txt":
                    if item.file_size>4000:
                        fail("Une légende est trop longue.")
                    caption=" ".join(file.read().decode("utf-8").split())
                    caption=re.sub("^"+token+r"[,\s]+","",caption,flags=re.I).strip()
                    if not caption:
                        fail("Chaque photo doit avoir une légende.")
                    target[number]=caption
                    continue
                with (destination/item.filename).open("xb") as out:
                    head=file.read(12)
                    signatures={"png":head.startswith(b"\x89PNG\r\n\x1a\n"),"jpg":head.startswith(b"\xff\xd8\xff"),"webp":head.startswith(b"RIFF") and head[8:]==b"WEBP"}
                    if not signatures[extension]:
                        fail("Une photo n’a pas le format annoncé.")
                    out.write(head)
                    shutil.copyfileobj(file,out,1024*1024)
                target[number]=item.filename
    if images.keys()!=captions.keys() or not 3<=len(images)<=40:
        fail("Associe une légende à chacune des 3 à 40 photos.")
    for number, caption in captions.items():
        (destination/f"ref-{number}.txt").write_text(f"{token}, {caption}\n",encoding="utf-8")
    return len(images)


def write_dataset(path, images, cache, resolution):
    value=("[general]\n"
           f"resolution = [{resolution}, {resolution}]\n"
           'caption_extension = ".txt"\n'
           "batch_size = 1\nenable_bucket = true\n\n[[datasets]]\n"
           f"image_directory = {json.dumps(images.as_posix(),ensure_ascii=False)}\n"
           f"cache_directory = {json.dumps(cache.as_posix(),ensure_ascii=False)}\n"
           "num_repeats = 1\n")
    path.write_text(value,encoding="utf-8")


def plan_commands(paths, directory, profile):
    _, snapshot, dit, python=paths
    _, steps, rank=PROFILES[profile]
    common=["--dataset_config",str(directory/"dataset.toml")]
    preflight=[str(python),"-u","-c","import torch, accelerate, triton; assert torch.cuda.is_available(), 'CUDA non disponible'; print(torch.cuda.get_device_name(0), flush=True)"]
    cache_video=[str(python),"-u",SCRIPTS[0],*common,"--vae",str(snapshot/"vae"),"--audio_vae",str(snapshot/"audio_vae"),"--audio_vae_scaling_factor","0.5302"]
    cache_text=[str(python),"-u",SCRIPTS[1],*common,"--text_encoder_qwen",str(snapshot/"text_encoder"),"--text_encoder_clip",str(snapshot/"text_encoder_2"),"--max_length","128","--quantized_qwen"]
    train=[str(python),"-u","-m","accelerate.commands.launch","--num_processes","1","--num_machines","1","--mixed_precision","bf16",str(TRAIN_BRIDGE),*common,
           "--dit",str(dit),"--model_variant","lite","--task","t2av","--video_only","--network_module","networks.lora_kandinsky6",
           "--network_dim",str(rank),"--network_alpha",str(rank),"--learning_rate","0.0001","--optimizer_type","AdamW",
           "--gradient_checkpointing","--blocks_to_swap","28","--block_swap_h2d_only","--convrot_int8","--convrot_int8_bwd","bf16",
           "--max_train_steps",str(steps),"--output_dir",str(directory/"output"),"--output_name","kandinsky-lite"]
    return list(zip(STAGES,[preflight,cache_video,cache_text,train]))


def log_tail(path):
    if not path.is_file():
        return ""
    with path.open("rb") as stream:
        stream.seek(max(0,path.stat().st_size-9000))
        data=stream.read(9000).decode("utf-8","replace")
    return re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]","",data).replace("\r","\n").strip()


def set_status(directory,state, **patch):
    state.update(patch)
    disk_json(directory/"state.json",state)


def stop_process(process):
    if process.poll() is not None:
        return
    if os.name=="nt":
        taskkill=Path(os.environ.get("SystemRoot",r"C:\Windows"))/"System32/taskkill.exe"
        subprocess.run([str(taskkill),"/PID",str(process.pid),"/T","/F"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=12,check=False)
        if process.poll() is None:
            process.kill()
    else:
        try:
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=4)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid,signal.SIGKILL)
        except ProcessLookupError:
            pass


def run_job(directory,state,paths):
    global current, stop_requested, worker_process
    env={**os.environ,"HF_HUB_OFFLINE":"1","TRANSFORMERS_OFFLINE":"1","HF_DATASETS_OFFLINE":"1",
         "PYTHONUNBUFFERED":"1","PYTHONIOENCODING":"utf-8","ACCELERATE_USE_CPU":"false"}
    for key in ("HF_TOKEN","HUGGING_FACE_HUB_TOKEN","RUNWAYML_API_SECRET","MINIMAX_API_KEY","PYTHONPATH","PYTHONHOME"):
        env.pop(key,None)
    log=directory/"training.log"
    try:
        for phase,argv in plan_commands(paths,directory,state["profile"]):
            with lock:
                if stop_requested:
                    break
                set_status(directory,state,status="running",phase=phase)
                with log.open("ab") as out:
                    out.write(f"\n=== {phase} ===\n".encode())
                    out.flush()
                    worker_process=subprocess.Popen(argv,cwd=paths[0],env=env,stdin=subprocess.DEVNULL,stdout=out,stderr=subprocess.STDOUT,
                        start_new_session=os.name!="nt",creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name=="nt" else 0)
                    process=worker_process
            code=process.wait()
            with lock:
                worker_process=None
                cancelled=stop_requested
            if cancelled:
                break
            if code:
                raise RuntimeError(f"L’étape {phase} s’est arrêtée (code {code}). Consulte le journal.")
        with lock:
            if stop_requested:
                set_status(directory,state,status="cancelled",phase=state["phase"],message="Entraînement arrêté.")
            else:
                set_status(directory,state,phase="validation")
                output=directory/"output/kandinsky-lite.safetensors"
                if not safe_entry(output,False) or output.stat().st_size>MAX_FILE:
                    raise RuntimeError("Le moteur n’a pas produit le LoRA final attendu ou il dépasse la limite.")
                target,_=read_header(paths[2])
                converted=output.with_name(".comfy.safetensors.part")
                try:
                    candidate=stage_comfy_adapter(output,converted,target,read_header)
                    layers=check_adapter(candidate,target)
                    if candidate!=output:
                        candidate.replace(output)
                finally:
                    converted.unlink(missing_ok=True)
                set_status(directory,state,status="completed",layers=layers,message="LoRA vérifié pour Kandinsky Lite Base.")
    except HTTPException as exc:
        set_status(directory,state,status="failed",message=exc.detail)
    except (OSError,ValueError,RuntimeError) as exc:
        set_status(directory,state,status="failed",message=str(exc)[:600])
    finally:
        with lock:
            worker_process=None
            current=None
            stop_requested=False


def read_state(identifier):
    directory=job_directory(identifier)
    try:
        state=json.loads((directory/"state.json").read_text(encoding="utf-8"))
    except (ValueError,OSError):
        fail("L’entraînement est introuvable ou son suivi a été interrompu.",404)
    with lock:
        if current!=identifier and state.get("status") in ("queued","running","stopping"):
            state={**state,"status":"interrupted","message":"Le suivi a été interrompu par la fermeture du serveur."}
    return directory,state


@router.get("/jobs")
def history(request:Request):
    guard(request)
    found=[]
    if TRAIN_DIR.is_dir():
        for path in TRAIN_DIR.iterdir():
            if not re.fullmatch(r"[a-f0-9]{32}",path.name):
                continue
            try:
                _, state=read_state(path.name)
                found.append(state)
            except HTTPException:
                continue
    return sorted(found,key=lambda row:row["created"],reverse=True)[:JOBS_LIMIT]


@router.post("/jobs",status_code=202)
async def create(request:Request, name: str=Query(min_length=1,max_length=70), token: str=Query(pattern=TOKEN),
                 profile: Literal["smoke","project"]="smoke"):
    global current, stop_requested
    guard(request)
    if request.headers.get("content-type")!="application/zip":
        fail("Prépare les photos et légendes depuis l’onglet LoRA.",415)
    paths=validate_setup(setup_from_disk())
    root=workspace_root()
    if shutil.disk_usage(root).free < (2 if profile=="smoke" else 5)*1024**3:
        fail("Libère de l’espace pour le cache d’entraînement (2 Gio pour le test, 5 Gio pour le profil Projet).",507)
    identifier=uuid4().hex
    with lock:
        if current:
            fail("Un entraînement utilise déjà la carte graphique.",409)
        current=identifier
        stop_requested=False
    directory=root/identifier
    source=directory/"input.zip"
    launched=False
    try:
        directory.mkdir()
        images=directory/"images"
        images.mkdir()
        (directory/"output").mkdir()
        size=0
        with source.open("xb") as file:
            async for chunk in request.stream():
                size+=len(chunk)
                if size>MAX_ARCHIVE:
                    fail("Le jeu de photos dépasse 96 Mo.",413)
                file.write(chunk)
        count=expand_dataset(source,images,token)
        source.unlink()
        resolution, steps,_=PROFILES[profile]
        write_dataset(directory/"dataset.toml",images,directory/"cache",resolution)
        state={"id":identifier,"name":name.strip() or "LoRA Kandinsky","token":token,"profile":profile,
               "steps":steps,"count":count,"status":"queued","phase":"preflight","created":time.time()}
        disk_json(directory/"state.json",state)
        if stop_requested:
            fail("Entraînement arrêté.",409)
        threading.Thread(target=run_job,args=(directory,state.copy(),paths),daemon=True).start()
        launched=True
        return state
    except (BadZipFile,UnicodeError,RuntimeError) as exc:
        raise HTTPException(422,detail="Impossible de lire ce lot d’images et de légendes.") from exc
    finally:
        if not launched:
            shutil.rmtree(directory,ignore_errors=True)
            with lock:
                if current==identifier:
                    current=None
                    stop_requested=False


@router.get("/jobs/{identifier}")
def get_status(request:Request,identifier:UUID):
    guard(request)
    directory,state=read_state(identifier.hex)
    return {**state,"log":log_tail(directory/"training.log")}


@router.post("/jobs/{identifier}/stop")
def stop(request:Request,identifier:UUID):
    global stop_requested
    guard(request)
    with lock:
        if current!=identifier.hex:
            fail("Cet entraînement n’est plus actif.",409)
        stop_requested=True
        process=worker_process
    if process:
        stop_process(process)
    return {"status":"stopping"}


def result_path(identifier):
    directory,state=read_state(identifier)
    output=directory/"output/kandinsky-lite.safetensors"
    if state["status"]!="completed" or not safe_entry(output,False) or output.stat().st_size>MAX_FILE:
        fail("Le LoRA final n’est pas encore disponible.",409)
    return directory,state,output


@router.get("/jobs/{identifier}/weights")
def download(request:Request,identifier:UUID):
    guard(request)
    _, state,output=result_path(identifier.hex)
    return FileResponse(output,filename=state["token"]+"-kandinsky-lite.safetensors",media_type="application/octet-stream")


@router.post("/jobs/{identifier}/publish")
async def publish(request:Request,identifier:UUID):
    guard(request)
    directory,state,source=result_path(identifier.hex)
    if isinstance(state.get("published"), dict):
        return state["published"]
    async def content():
        with source.open("rb") as file:
            for chunk in iter(lambda:file.read(1024*1024),b""):
                yield chunk
    item=await import_stream(request,state["token"]+"-kandinsky-lite.safetensors","base",content(),internal=True)
    answer={**item,"token":state["token"]}
    set_status(directory,state,published=answer)
    return answer
