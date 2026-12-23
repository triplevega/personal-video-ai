"""Stop only the selected local ComfyUI job, never its entire worker."""
from urllib.parse import urlsplit
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Request

from .comfyui import ConfigurationError, archive_path, local_engine_url
from .store import job_cancel_state, job_provider, set_job_cancel_state

router = APIRouter()
# A provider must explicitly opt in to targeted local ComfyUI cancellation.
LOCAL_PROVIDERS = {"wan", "kandinsky", "wan_rapid"}


def require_local_origin(request: Request) -> None:
    try:
        hosts = {"localhost", "127.0.0.1", "::1"}
        if not request.client or request.client.host not in hosts or request.url.hostname not in hosts:
            raise ValueError()
        origin = request.headers.get("origin")
        if origin:
            parts = urlsplit(origin)
            expected = (request.url.scheme, request.url.hostname, request.url.port or 80)
            if ((parts.scheme, parts.hostname, parts.port or 80) != expected
                    or parts.path or parts.username or parts.password or parts.query or parts.fragment):
                raise ValueError()
        if request.headers.get("sec-fetch-site") not in (None, "same-origin", "none"):
            raise ValueError()
    except ValueError as exc:
        raise HTTPException(403, detail="Ouvre v studio à son adresse locale pour arrêter le plan.") from exc


@router.post("/api/jobs/{job_id}/cancel")
async def stop_video(request: Request, job_id: UUID) -> dict[str, str]:
    require_local_origin(request)
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
        raise HTTPException(415, detail="La demande d’arrêt doit être au format JSON.")
    job = str(job_id)
    provider = job_provider(job)
    if provider is None:
        raise HTTPException(404, detail="Ce plan n’a pas été lancé depuis v studio.")
    if provider == "wangp":
        from .wangp_video import cancel
        return await cancel(job)
    if provider not in LOCAL_PROVIDERS:
        raise HTTPException(409, detail="Ce moteur ne prend pas en charge l’arrêt depuis v studio.")
    if archive_path(job).is_file():
        raise HTTPException(409, detail="Le plan est déjà terminé ; le MP4 est conservé.")
    recorded = job_cancel_state(job)
    if recorded:
        return {"status": recorded}
    try:
        engine = local_engine_url()
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            response = await client.post(f"{engine}/api/jobs/{job}/cancel")
            if response.status_code in (404, 405, 501):
                raise HTTPException(409, detail="Cette version de ComfyUI ne permet pas l’arrêt ciblé. Aucun autre plan n’a été interrompu.")
            response.raise_for_status()
            payload = response.json()
        accepted = payload.get("cancelled") if isinstance(payload, dict) else None
        if not isinstance(accepted, bool):
            raise ValueError("Unexpected targeted cancellation response")
    except ConfigurationError as exc:
        raise HTTPException(503, detail="L’arrêt ciblé nécessite ComfyUI sur cet ordinateur.") from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, detail="ComfyUI n’a pas confirmé la demande d’arrêt.") from exc
    if not accepted:
        # A concurrent click in another tab may already have dispatched this stop.
        recorded = job_cancel_state(job)
        if recorded:
            return {"status": recorded}
        raise HTTPException(409, detail="ComfyUI n’a pas arrêté ce plan : il est peut-être déjà terminé. Vérifie le moniteur.")
    set_job_cancel_state(job, "stopping")
    return {"status": "stopping"}


async def stopped_job_absent(job: str) -> bool:
    """A successfully dequeued prompt disappears without a history entry."""
    engine = local_engine_url()
    async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
        response = await client.get(f"{engine}/api/jobs/{job}")
        if response.status_code == 404:
            return True
        response.raise_for_status()
        return False
