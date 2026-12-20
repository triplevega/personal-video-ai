import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest

from backend.app import kandinsky_compat as compat, kandinsky_lora as klora

COMFY="visual_blocks.0.videoT.feed_forward.in_layer"
MUSUBI="visual_transformer_blocks.0.video_dec_block.feed_forward.net.0.proj"
TEXT_C="audio_text_transformer_blocks.0.self_attention.to_query"
TEXT_M="audio_text_transformer_blocks.0.attn.to_query"


def safe_file(path, weights):
    import json
    cursor=0
    header={"__metadata__":{"unit":"test"}}
    payload=b""
    for key,shape in weights.items():
        size=1
        for n in shape:
            size*=n
        size*=2
        header[key]={"dtype":"F16","shape":shape,"data_offsets":[cursor,cursor+size]}
        payload+=bytes([cursor%67])*size
        cursor+=size
    encoded=json.dumps(header).encode()
    path.write_bytes(len(encoded).to_bytes(8,"little")+encoded+payload)
    return payload


class K6Compat(unittest.TestCase):
    def test_remaps_quantized_weight_scale_and_group_without_changing_tensor_objects(self):
        weight=object()
        scale=object()
        quantizer=SimpleNamespace(module_groupsizes={COMFY:64,TEXT_C:256})
        state={COMFY+".weight":weight,TEXT_C+".scale_weight":scale,
               "audio_time_embeddings.in_layer.bias":1,"visual_embeddings.in_layer.bias":2,
               "audio_outLayer.modulation.out_layer.weight":3}
        converted=compat.translate_quantized_state(state,quantizer)
        self.assertIs(converted[MUSUBI+".weight"],weight)
        self.assertIs(converted[TEXT_M+".scale_weight"],scale)
        self.assertEqual(converted["audio_time_embeddings.timestep_embedder.linear_1.bias"],1)
        self.assertEqual(converted["visual_embeddings.in_layer.bias"],2)
        self.assertEqual(converted["audio_out_layer.modulation.out_layer.weight"],3)
        self.assertEqual(quantizer.module_groupsizes,{MUSUBI:64,TEXT_M:256})
        self.assertIn(COMFY+".weight",state)
        self.assertIs(compat.translate_quantized_state(converted,quantizer),converted)

    def test_wrapper_runs_original_entrypoint_in_separate_python(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            baked=root/"musubi_tuner/utils"
            baked.mkdir(parents=True)
            (baked/"lora_utils.py").write_text(
                f"def load_safetensors_with_lora_and_fp8(**kw):\n return {{{COMFY+'.weight'!r}: 'weights'}}\n")
            (root/"kandinsky6_train_network.py").write_text(
                "from types import SimpleNamespace\n"
                "from musubi_tuner.utils.lora_utils import load_safetensors_with_lora_and_fp8\n"
                f"q=SimpleNamespace(module_groupsizes={{{COMFY!r}:64}})\n"
                "s=load_safetensors_with_lora_and_fp8(quantizer=q)\n"
                f"assert s=={{{MUSUBI+'.weight'!r}:'weights'}}\n"
                f"assert q.module_groupsizes=={{{MUSUBI!r}:64}}\n"
                "import sys; assert sys.argv[1:]==['--dummy','value with spaces']\n")
            result=subprocess.run([sys.executable,str(Path(compat.__file__).resolve()),"--dummy","value with spaces"],
                cwd=root,env={**os.environ,"PYTHONPATH":str(root)},capture_output=True,timeout=10)
        self.assertEqual(result.returncode,0,result.stderr.decode())
        self.assertIn("1 couches INT8",result.stdout.decode())

    def test_musubi_adapter_is_rewritten_and_then_validated_by_comfy_importer(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            old=root/"musubi.safetensors"
            new=root/"comfy.safetensors"
            before="lora_unet_"+MUSUBI.replace(".","_")
            after="lora_unet_"+COMFY.replace(".","_")
            payload=safe_file(old,{before+".lora_down.weight":[2,8],before+".lora_up.weight":[4,2],before+".alpha":[]})
            target={COMFY+".weight":{"shape":[4,8]}}
            self.assertEqual(compat.stage_comfy_adapter(old,new,target,klora.read_header),new)
            header,num_bytes=klora.read_header(new)
            self.assertEqual(set(header),{after+".lora_down.weight",after+".lora_up.weight",after+".alpha","__metadata__"})
            self.assertEqual(header["__metadata__"],{"unit":"test"})
            self.assertEqual(new.read_bytes()[-num_bytes:],payload)
            self.assertEqual(klora.check_adapter(new,target),1)
            unchanged=root/"untouched"
            self.assertEqual(compat.stage_comfy_adapter(new,unchanged,target,klora.read_header),new)
            self.assertFalse(unchanged.exists())
