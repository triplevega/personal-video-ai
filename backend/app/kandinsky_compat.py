"""Translate Kandinsky 6 Lite tensor names only; leave their values untouched.

T8 publishes native ComfyUI names, while Musubi uses the original Lite names.
The conversion rules are the inverse of T8 v0.1.4 checkpoint.py where needed.
This module can also be run in the separate Musubi Python environment.
"""
from functools import wraps
import json
from pathlib import Path
import runpy
import shutil


def musubi_name(name: str) -> str:
    # Pad the key so these rules also handle a bare Linear module path.
    key=name+"."
    if key.startswith("visual_blocks."):
        key="visual_transformer_blocks."+key.removeprefix("visual_blocks.")
    if key.startswith("audio_outLayer."):
        key="audio_out_layer."+key.removeprefix("audio_outLayer.")
    if key.startswith(("video_time_embeddings.","audio_time_embeddings.")):
        key=key.replace(".in_layer.",".timestep_embedder.linear_1.").replace(".out_layer.",".timestep_embedder.linear_2.")
    if key.startswith(("video_text_transformer_blocks.","audio_text_transformer_blocks.")):
        key=key.replace(".self_attention.",".attn.")
    key=(key.replace(".videoT.",".video_dec_block.").replace(".audioT.",".audio_dec_block.")
        .replace(".feed_forward.in_layer.",".feed_forward.net.0.proj.")
        .replace(".feed_forward.out_layer.",".feed_forward.net.2."))
    return key[:-1]


def renamed_dict(items, mapping):
    result={}
    for key,value in items.items():
        dest=mapping(key)
        if dest in result:
            raise ValueError(f"Noms de tenseurs Kandinsky ambigus : {dest}")
        result[dest]=value
    return result


def translate_quantized_state(state, quantizer):
    if quantizer is None or not any(k.startswith("visual_blocks.") for k in state):
        return state
    renamed=renamed_dict(state,musubi_name)
    groups=renamed_dict(quantizer.module_groupsizes,musubi_name)
    quantizer.module_groupsizes.clear()
    quantizer.module_groupsizes.update(groups)
    print(f"v studio : noms T8 adaptés à Musubi ({len(groups)} couches INT8).",flush=True)
    return renamed


def patch_musubi(loader):
    @wraps(loader)
    def compatible(*args,**kwargs):
        state=loader(*args,**kwargs)
        return translate_quantized_state(state,kwargs.get("quantizer"))
    return compatible


def lora_header_for_comfy(header,target):
    """Match exported modules to the *loaded* ComfyUI checkpoint by name."""
    aliases={}
    for key,entry in target.items():
        if not key.endswith(".weight") or not isinstance(entry,dict) or len(entry.get("shape",[]))!=2:
            continue
        native=key.removesuffix(".weight").removeprefix("diffusion_model.")
        musubi=musubi_name(native)
        name="lora_unet_"
        old=name+musubi.replace(".","_")
        dest=name+native.replace(".","_")
        if old in aliases and aliases[old]!=dest:
            raise ValueError(f"Noms de couches LoRA Kandinsky ambigus : {old}")
        aliases[old]=dest
    def rename(key):
        if key=="__metadata__":
            return key
        for suffix in (".lora_down.weight",".lora_up.weight",".lora_A.weight",".lora_B.weight",".alpha"):
            if key.endswith(suffix):
                stem=key.removesuffix(suffix)
                return aliases.get(stem,stem)+suffix
        return key
    return renamed_dict(header,rename)


def stage_comfy_adapter(source, output, target, read_header):
    """Copy the small adapter with only its Safetensors JSON header changed."""
    header,_=read_header(source)
    renamed=lora_header_for_comfy(header,target)
    if renamed==header:
        return source
    encoded=json.dumps(renamed,separators=(",",":"),ensure_ascii=False).encode("utf-8")
    encoded+=b" "*((-len(encoded))%8)
    with source.open("rb") as old, output.open("xb") as new:
        old.seek(8+int.from_bytes(old.read(8),"little"))
        new.write(len(encoded).to_bytes(8,"little"))
        new.write(encoded)
        shutil.copyfileobj(old,new,1024*1024)
    return output


if __name__=="__main__":
    # This process is already running under Musubi's venv, not v studio's.
    # No installed files or checkpoints are modified.
    from musubi_tuner.utils import lora_utils
    lora_utils.load_safetensors_with_lora_and_fp8=patch_musubi(lora_utils.load_safetensors_with_lora_and_fp8)
    runpy.run_path(str(Path.cwd()/"kandinsky6_train_network.py"),run_name="__main__")
