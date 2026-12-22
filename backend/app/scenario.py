"""A local-only writing relay. No model downloads, shell commands or external APIs."""
import asyncio
import json
import re
from typing import Literal
import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/scenario")
BASE = "http://127.0.0.1:11434"
LOCK = asyncio.Lock()
Mode = Literal["synopsis","bible","scenario","dialogues","casting","prompts","decoupage"]
INSTRUCTIONS = {
    "synopsis":"Rédige un synopsis en trois actes, avec une fin cohérente et des enjeux explicites.",
    "bible":"Propose une bible narrative: lieux, règles du monde, personnages, continuité et éléments à ne pas modifier.",
    "scenario":"Écris un scénario en français, avec INT./EXT., lieu, moment, actions visibles et dialogues concis. Pour une durée longue, traite une séquence à la fois.",
    "dialogues":"Écris des dialogues jouables, avec sous-texte, interruptions et silences, sans paraphraser les actions.",
    "casting":"Propose des fiches de personnages fictifs, apparence, rôle, attitude et intentions de jeu. Aucun nom de célébrité réel imposé.",
    "prompts":"Propose des prompts image et vidéo distincts, avec cadrage, lumière, action unique et durée. N'envoie rien aux moteurs.",
    "decoupage":"Propose un découpage d'une courte séquence en scènes et plans filmables. Limite à 18 plans au total.",
}

class ShotDraft(BaseModel):
    title: str = Field(min_length=1,max_length=100)
    action: str = Field(min_length=1,max_length=1200)
    framing: Literal["Plan d’ensemble","Plan moyen","Plan rapproché","Gros plan","Très gros plan"] = "Plan moyen"
    move: Literal["Caméra fixe","Travelling avant lent","Travelling arrière lent","Travelling latéral","Panoramique lent","Épaule légère"] = "Caméra fixe"
    seconds: Literal[2,3,5] = 3

class SceneDraft(BaseModel):
    title: str = Field(min_length=1,max_length=100)
    intent: str = Field(default="",max_length=400)
    shots: list[ShotDraft] = Field(min_length=1,max_length=18)

class Outline(BaseModel):
    scenes: list[SceneDraft] = Field(min_length=1,max_length=8)

class WriteRequest(BaseModel):
    model: str = Field(min_length=1,max_length=160)
    mode: Mode
    title: str = Field(max_length=100)
    genre: str = Field(max_length=100)
    duration: str = Field(max_length=100)
    concept: str = Field(min_length=1,max_length=6000)
    context: str = Field(default="",max_length=16000)
    instruction: str = Field(default="",max_length=1500)
    local_confirmed: bool = False

def client(timeout=8):
    return httpx.AsyncClient(base_url=BASE,timeout=httpx.Timeout(timeout,connect=3),follow_redirects=False,trust_env=False)

def local_models(data):
    result=[]
    for item in data.get("models",[]) if isinstance(data,dict) else []:
        if not isinstance(item,dict):continue
        name=item.get("name") or item.get("model")
        details=item.get("details") or {}
        size=item.get("size",0)
        if not isinstance(name,str) or not re.fullmatch(r"[a-zA-Z0-9._:/-]{1,160}",name):continue
        if not isinstance(size,(int,float)) or size<10_000_000:continue
        if "cloud" in name.lower() or item.get("remote_host") or item.get("remote_model") or (isinstance(details,dict) and (details.get("remote_host") or details.get("remote_model"))):continue
        result.append({"name":name,"size":size})
    return result

async def installed(c):
    try:
        r=await c.get("/api/tags");r.raise_for_status()
        return local_models(r.json())
    except (httpx.HTTPError,ValueError):
        raise HTTPException(503,"Ollama est inaccessible. Ouvre Ollama depuis le menu Démarrer, puis actualise.")

@router.get("/models")
async def models():
    async with client() as c:return {"models":await installed(c)}

@router.post("/write")
async def write(body:WriteRequest, request:Request):
    origin=request.headers.get("origin")
    if origin and origin!=str(request.base_url).rstrip("/"):
        raise HTTPException(403,"Interface locale uniquement.")
    if not body.local_confirmed:
        raise HTTPException(400,"Active le mode local sans cloud dans Ollama avant d’écrire.")
    if LOCK.locked():
        raise HTTPException(409,"Une rédaction est déjà en cours. Attends sa fin.")
    if not body.concept.strip():
        raise HTTPException(422,"Écris quelques lignes sur ton idée de film.")
    async with LOCK,client(280) as c:
        if body.model not in {x["name"] for x in await installed(c)}:
            raise HTTPException(422,"Modèle local non détecté. Sélectionne un modèle installé.")
        try:
            meta=await c.post("/api/show",json={"model":body.model})
            meta.raise_for_status()
            value=meta.json()
            if isinstance(value,dict) and (value.get("remote_host") or value.get("remote_model")):
                raise HTTPException(422,"Un modèle distant ne peut pas être utilisé ici.")
            prompt=("Titre : "+body.title+"\nGenre : "+body.genre+"\nDurée visée : "+body.duration+
                "\nConcept : "+body.concept+"\nÉléments validés :\n"+body.context+
                "\nDemande supplémentaire : "+body.instruction+"\nTravail demandé : "+INSTRUCTIONS[body.mode])
            payload={"model":body.model,"messages":[
                {"role":"system","content":"Tu es un assistant scénariste de fiction. Réponds en français. Préserve les faits et choix artistiques validés; distingue tes propositions. Ne prétends pas avoir réalisé un film. Reste sur l’écriture cinématographique, sans instructions réelles dangereuses ni contenu sexuel explicite."},
                {"role":"user","content":prompt}],
                "stream":False,"think":False,"keep_alive":0,"options":{"num_ctx":8192,"num_predict":2500 if body.mode=="decoupage" else 1400}}
            if body.mode=="decoupage":
                payload["format"]=Outline.model_json_schema()
            response=await c.post("/api/chat",json=payload)
            response.raise_for_status()
            content=response.json().get("message",{}).get("content","").strip()
            if not content:raise HTTPException(502,"Ollama n’a retourné aucun texte. Essaie une demande plus courte.")
            if body.mode=="decoupage":
                data=Outline.model_validate_json(content)
                if sum(len(s.shots) for s in data.scenes)>18:raise ValueError("too many shots")
                return {"text":"","outline":data.model_dump()}
            return {"text":content[:24000]}
        except httpx.TimeoutException:
            raise HTTPException(504,"Ollama n’a pas terminé à temps. Ferme les rendus lourds et essaie une demande plus courte.")
        except httpx.HTTPError:
            raise HTTPException(502,"Ollama n’a pas pu générer le texte. Vérifie le modèle et la mémoire disponible.")
        except (ValueError,TypeError,AttributeError,json.JSONDecodeError):
            raise HTTPException(502,"La réponse du modèle n’est pas exploitable. Essaie de nouveau ou change de modèle.")
