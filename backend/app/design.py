"""Local drawing and photo reference workflows using FLUX.2 Klein."""
import hashlib
import re
from typing import Annotated, Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field, model_validator

from .casting import MAX_PNG, SAVE_NODE, build_casting_workflow, engine_url, history

router = APIRouter(prefix="/api/design")
PREFIX = "v-studio-design"
PNG = b"\x89PNG\r\n\x1a\n"
MAX_INPUT = 3_000_000
InputName = Annotated[str, Field(pattern=r"^ref-[a-f0-9]{64}\.png$", max_length=72)]
Angle = Literal["front", "three-quarter", "left", "right", "rear", "full"]
Mood = Literal["neutral", "window", "office"]

PROPOSALS = (
    "Faithful neutral photo; preserve the design and render materials literally from the drawing.",
    "Same design; explore fine grain, realistic seams and subtle fabric texture without altering the clothes.",
    "Same design; explore natural wear and plausible material response where the original drawing leaves it unspecified.",
)
ANGLES = {
    "front": "Front view, upper body, both shoulders facing the camera, with no mirrored details.",
    "three-quarter": "Three-quarter view, upper body, face and body turned together by 45 degrees.",
    "left": "Show the subject's anatomical left side in true profile, camera on the subject's left.",
    "right": "Show the subject's anatomical right side in true profile, camera on the subject's right.",
    "rear": "Back view, show rear of the outfit and head. Keep hairstyle, proportions and materials; no face turned back.",
    "full": "Full-body front three-quarter view, head through both shoes visible, standing relaxed.",
}
LIGHT = {
    "neutral": "plain neutral background, soft even photographic studio light",
    "window": "soft diffuse window light, plain pale interior background",
    "office": "cool overhead light in a quiet office, plain dark interior background",
}


class DesignRequest(BaseModel):
    source: InputName
    mode: Literal["drawing", "photo"] = "drawing"
    identity_refs: list[InputName] = Field(default_factory=list, max_length=2)
    extra: InputName | None = None
    master: InputName | None = None
    angle_guide: InputName | None = None
    angle: Angle | None = None
    proposal: int = Field(default=0, ge=0, le=2)
    mood: Mood = "neutral"
    notes: str = Field(default="", max_length=600)
    seed: int = Field(ge=0, le=2**32-1)

    @model_validator(mode="after")
    def check_references(self):
        if self.mode == "photo":
            if self.angle is None or any((self.extra, self.master, self.angle_guide, self.proposal)):
                raise ValueError("Le mode photo utilise une vue et des photos de la même personne.")
            names = [self.source, *self.identity_refs]
            if len(names) != len(set(names)):
                raise ValueError("Choisis des photos de référence distinctes.")
            return self
        if self.identity_refs:
            raise ValueError("Les photos d’identité supplémentaires sont réservées au mode photo.")
        if (self.angle is None) != (self.master is None):
            raise ValueError("Une vue exige une référence maître ; une proposition initiale n’en utilise pas.")
        if self.angle_guide and not self.angle:
            raise ValueError("Le croquis d’angle est réservé à une vue.")
        if self.source == self.master or (self.angle_guide is not None and self.angle_guide in (self.source, self.master)):
            raise ValueError("Le dessin, la référence maître et le croquis d’angle doivent être distincts.")
        return self


def design_prompt(body: DesignRequest) -> tuple[str, list[str]]:
    sources = [body.source]
    if body.mode == "photo":
        sources.extend(body.identity_refs)
        support = (
            " Any additional reference photos show the same person from another angle; use them to clarify visible details. "
            "If any conflict, the first photograph wins. Do not average faces." if body.identity_refs else ""
        )
        prompt = (
            "Create one photorealistic live-action casting photograph of the character in reference photo 1. "
            "Photo 1 is the primary facial identity, not a pose guide. Preserve the same face shape, age, features, eyebrow shape, "
            "hair, skin tone and visible distinctive marks. Keep the primary outfit where visible. Do not mirror asymmetric details. "
            f"{support} Change the camera viewpoint to match this instruction: {ANGLES[body.angle]} "
            f"Lighting and setting: {LIGHT[body.mood]}. Natural skin texture, one person, no text, no panels."
        )
        if body.notes.strip():
            prompt += f" Character details to preserve, without changing their identity: {body.notes.strip()}."
        return prompt, sources
    if body.angle and body.master:
        sources.append(body.master)
        constraint = f"{ANGLES[body.angle]} Reference 2 is the accepted photographic identity and outfit. Use it for the same person, not for camera angle."
    else:
        constraint = "Front three-quarter view, waist-up; show the face, silhouette and key costume pieces. " + PROPOSALS[body.proposal]
    third = body.angle_guide or body.extra
    if third and third not in sources:
        sources.append(third)
        purpose = ("Use the additional drawing for the requested viewing angle and costume construction."
                   if body.angle_guide else "Use the additional reference for palette, materials or costume details only.")
        constraint += f" Reference {len(sources)}: {purpose}"
    prompt = (
        "Create one photorealistic live-action casting photograph, no panels, no notes, no text. "
        "Reference 1 is the artist's original character drawing: preserve pose only when it matches the requested angle. "
        "Keep its readable silhouette, facial structure, outfit, palette and anatomical left/right details. "
        "Do not mirror, duplicate or move asymmetric details. "
        f"{constraint} Lighting and setting: {LIGHT[body.mood if body.angle else 'neutral']}. "
        "Natural skin texture, plausible materials, no illustration marks. "
    )
    if body.notes.strip():
        prompt += f"Artist's design requirements to preserve: {body.notes.strip()}."
    return prompt, sources


def design_graph(body: DesignRequest) -> dict:
    prompt, references = design_prompt(body)
    graph = build_casting_workflow(prompt, body.seed)
    graph[SAVE_NODE]["inputs"]["filename_prefix"] = f"{PREFIX}/design"
    if body.angle in ("rear", "full"):
        for n in ("6", "9"):
            graph[n]["inputs"]["height"] = 768
    positive, negative = ["4", 0], ["5", 0]
    for i, name in enumerate(references):
        a,b,c,d = [str(100 + i*4 + j) for j in range(4)]
        graph[a] = {"class_type": "LoadImage", "inputs": {"image": f"{PREFIX}/{name}"}}
        graph[b] = {"class_type": "VAEEncode", "inputs": {"pixels": [a, 0], "vae": ["3", 0]}}
        graph[c] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": positive, "latent": [b, 0]}}
        graph[d] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": negative, "latent": [b, 0]}}
        positive, negative = [c, 0], [d, 0]
    graph["10"]["inputs"].update(positive=positive, negative=negative)
    return graph


def extract_design(entry: dict) -> str | None:
    outputs = entry.get("outputs") or {}
    for image in ((outputs.get(SAVE_NODE) or {}).get("images") or []):
        name = image.get("filename")
        if (image.get("type") == "output" and image.get("subfolder") == PREFIX and
                isinstance(name, str) and re.fullmatch(r"design_[0-9]{5,12}_\.png", name)):
            return name
    return None


@router.post("/references", status_code=201)
async def upload_reference(request: Request):
    if request.headers.get("content-type", "").split(";", 1)[0].lower() != "image/png":
        raise HTTPException(415, detail="Envoie un PNG préparé depuis le panneau LoRA.")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_INPUT:
            raise HTTPException(413, detail="L’image de référence est trop lourde.")
        data.extend(chunk)
    if len(data) < 33 or not data.startswith(PNG + b"\x00\x00\x00\x0dIHDR"):
        raise HTTPException(415, detail="La référence n’est pas un PNG valide.")
    dimensions = (int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big"))
    if any(n < 32 or n > 640 or n % 16 for n in dimensions):
        raise HTTPException(422, detail="Prépare un PNG de référence depuis le panneau LoRA (640 px maximum).")
    name = f"ref-{hashlib.sha256(data).hexdigest()}.png"
    base = engine_url()
    try:
        async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
            response = await client.post(f"{base}/upload/image", files={"image": (name, bytes(data), "image/png")},
                                         data={"type": "input", "subfolder": PREFIX, "overwrite": "true"})
            response.raise_for_status()
            payload = response.json()
        if (not isinstance(payload, dict) or payload.get("name") != name or
                payload.get("type") != "input" or payload.get("subfolder") != PREFIX):
            raise ValueError("Unexpected upload path")
        return {"name": name}
    except (httpx.HTTPError, ValueError) as error:
        raise HTTPException(502, detail="ComfyUI local ne répond pas ou n’a pas confirmé l’image envoyée.") from error


@router.post("/generate", status_code=202)
async def generate(body: DesignRequest):
    base = engine_url()
    try:
        async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
            response = await client.post(f"{base}/prompt", json={"prompt": design_graph(body)})
            if response.status_code == 400:
                raise HTTPException(422, detail="ComfyUI refuse le workflow. Vérifie les fichiers FLUX.2 Klein 4B et ReferenceLatent dans ComfyUI.")
            response.raise_for_status()
            job = UUID(str(response.json().get("prompt_id")))
        return {"job_id": str(job)}
    except (httpx.HTTPError, ValueError, AttributeError) as error:
        raise HTTPException(502, detail="ComfyUI local ne répond pas ou n’a pas accepté la vue.") from error


@router.get("/jobs/{job}")
async def status(job: UUID):
    base = engine_url()
    try:
        async with httpx.AsyncClient(timeout=12, trust_env=False) as client:
            entry = await history(client, base, job)
        state = (entry.get("status") or {}).get("status_str")
        if state == "success":
            if extract_design(entry):
                return {"status": "ready", "image_url": f"/api/design/jobs/{job}/image"}
            return {"status": "failed", "detail": "ComfyUI n’a pas sauvegardé la vue."}
        if state == "error":
            return {"status": "failed", "detail": "Le calcul a échoué. Vérifie la fenêtre ComfyUI : modèle manquant ou mémoire GPU insuffisante."}
        return {"status": "queued"}
    except (httpx.HTTPError, ValueError) as error:
        raise HTTPException(502, detail="Impossible de suivre le rendu dans ComfyUI.") from error


@router.get("/jobs/{job}/image")
async def image(job: UUID) -> Response:
    base = engine_url()
    try:
        data = bytearray()
        async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
            entry = await history(client, base, job)
            name = extract_design(entry)
            if (entry.get("status") or {}).get("status_str") != "success" or not name:
                raise HTTPException(404, detail="Cette image de design n’est pas disponible.")
            async with client.stream("GET", f"{base}/view", params={"filename": name, "subfolder": PREFIX, "type": "output"}) as output:
                output.raise_for_status()
                async for chunk in output.aiter_bytes(chunk_size=65536):
                    if len(data) + len(chunk) > MAX_PNG:
                        raise HTTPException(413, detail="L’image est trop lourde pour le LoRA.")
                    data.extend(chunk)
        if not data.startswith(PNG):
            raise HTTPException(502, detail="ComfyUI n’a pas renvoyé un PNG.")
        return Response(bytes(data), media_type="image/png")
    except (httpx.HTTPError, ValueError) as error:
        raise HTTPException(502, detail="Impossible de lire la vue dans ComfyUI.") from error
