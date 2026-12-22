"""Model discovery through ComfyUI's native loader lists; no arbitrary graph or downloads."""
import asyncio

from .casting import MODEL, ENCODER, VAE
from .wan_rapid import options, installed

DEFAULT = "flux-klein"
# The FP8 files are preferred on a laptop. Full-precision versions are valid alternatives.
FLUX = {
    DEFAULT: ("FLUX.2 Klein 4B · Rapide", (MODEL, "flux-2-klein-4b.safetensors"), (ENCODER,), (VAE, "full_encoder_small_decoder.safetensors"), False),
    "flux-klein-base": ("FLUX.2 Klein 4B · Base", ("flux-2-klein-base-4b-fp8.safetensors", "flux-2-klein-base-4b.safetensors"), (ENCODER,), (VAE, "full_encoder_small_decoder.safetensors"), True),
    "flux-klein-9b": ("FLUX.2 Klein 9B · Rapide", ("flux-2-klein-9b-fp8.safetensors", "flux-2-klein-9b.safetensors"), ("qwen_3_8b_fp8mixed.safetensors", "qwen_3_8b.safetensors"), (VAE, "full_encoder_small_decoder.safetensors"), False),
    "flux-klein-9b-base": ("FLUX.2 Klein 9B · Base", ("flux-2-klein-base-9b-fp8.safetensors", "flux-2-klein-base-9b.safetensors"), ("qwen_3_8b_fp8mixed.safetensors", "qwen_3_8b.safetensors"), (VAE, "full_encoder_small_decoder.safetensors"), True),
}


def pick(names, alternatives):
    return next((match for name in alternatives if (match := installed(names, name))), None)


async def discover(client, base):
    unets, clips, vaes, checkpoints = await asyncio.gather(
        options(client, base, "UNETLoader", "unet_name"),
        options(client, base, "CLIPLoader", "clip_name"),
        options(client, base, "VAELoader", "vae_name"),
        options(client, base, "CheckpointLoaderSimple", "ckpt_name"),
    )
    result = []
    for key, (label, models, encoders, vae_names, _) in FLUX.items():
        paths = (pick(unets, models), pick(clips, encoders), pick(vaes, vae_names))
        missing = [choices[0] for path, choices in zip(paths, (models, encoders, vae_names)) if path is None]
        result.append(dict(id=key, label=label, file=paths[0], encoder=paths[1], vae=paths[2],
                           ready=not missing, missing=missing))
    paths = (pick(unets, ("z_image_turbo_fp8_scaled.safetensors", "z_image_turbo_bf16.safetensors")),
             pick(clips, (ENCODER,)), pick(vaes, ("ae.safetensors",)))
    missing = [name for path, name in zip(paths, ("z_image_turbo_bf16.safetensors", ENCODER, "ae.safetensors")) if path is None]
    result.append(dict(id="z-image-turbo", label="Z-Image Turbo · Texte → image", file=paths[0],
                       encoder=paths[1], vae=paths[2], ready=not missing, missing=missing))
    # A checkpoint filename doesn't identify its architecture. Explicitly label the
    # supported family and require the user to select only standard SD/SDXL checkpoints.
    for name in sorted(set(x for x in (checkpoints or [])
                           if isinstance(x, str) and x.lower().endswith(".safetensors") and len(x) <= 480)):
        result.append(dict(id="sd:" + name, label=name, file=name, ready=True, missing=[]))
    return result
