import io
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZIP_STORED, ZipFile

import httpx
from fastapi.testclient import TestClient

from backend.app import comfyui, kandinsky, kandinsky_lora as klora, kandinsky_training as kt
from backend.app.main import app

LAYER="visual_blocks.0.videoT.self_attention.to_query"
IMAGE=b"\x89PNG\r\n\x1a\n"+bytes(20)
HEADERS={"Content-Type":"application/zip","Origin":"http://127.0.0.1:5173"}

def small_header(tensors):
    contents=json.dumps({key:{"shape":shape} for key,shape in tensors.items()}).encode("utf-8")
    return len(contents).to_bytes(8,"little")+contents+b"one byte is enough in the synthetic base header"

def training_adapter():
    header={}
    offset=0
    for suffix,shape in ((".lora_down.weight",[2,8]),(".lora_up.weight",[4,2])):
        size=shape[0]*shape[1]*2
        header["lora_unet_"+LAYER.replace(".","_")+suffix]={"shape":shape,"dtype":"F16","data_offsets":[offset,offset+size]}
        offset+=size
    contents=json.dumps(header).encode()
    return len(contents).to_bytes(8,"little")+contents+bytes(offset)

def dataset(extra=None):
    f=io.BytesIO()
    with ZipFile(f,"w",compression=ZIP_STORED) as z:
        for i in range(1,4):
            z.writestr(f"ref-{i:03}.png",IMAGE)
            z.writestr(f"ref-{i:03}.txt","mara, portrait de profil")
        if extra:
            z.writestr(extra,b"No")
    return f.getvalue()


class Training(unittest.TestCase):
    def setUp(self):
        self.home=Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.enterContext(patch.object(kt,"TRAIN_DIR",self.home/"runs"))
        self.enterContext(patch.object(kt,"CONFIG",self.home/"config.json"))
        # Tests may run on small tmpfs volumes.
        self.enterContext(patch.object(kt.shutil,"disk_usage",return_value=type("Space",(),{"free":10**12})()))
        self.trainer=self.home/"trainer"; self.trainer.mkdir()
        self.snapshot=self.home/"snapshot"; self.snapshot.mkdir()
        self.models=self.home/"diffusion_models"; self.models.mkdir()
        self.loras=self.home/"loras"; self.loras.mkdir()
        self.dit=self.models/klora.TRAIN_BASE
        self.dit.write_bytes(small_header({LAYER+".weight":[4,8],"visual_embeddings.in_layer.weight":[1792,132],"out_layer.out_layer.weight":[64,1792],LAYER+".comfy_quant":[15]}))
        for filename in kt.SCRIPTS:
            (self.trainer/filename).touch()
        bin_path=self.trainer/(".venv/Scripts" if os.name=="nt" else ".venv/bin")
        bin_path.mkdir(parents=True)
        (bin_path/("python.exe" if os.name=="nt" else "python")).touch()
        for sub in ("vae","audio_vae","text_encoder","text_encoder_2"):
            folder=self.snapshot/sub;folder.mkdir();(folder/"model.safetensors").touch()
        self.enterContext(patch.object(comfyui,"load_settings",return_value={"comfyui_url":"http://127.0.0.1:8188"}))
        original=httpx.AsyncClient
        self.enterContext(patch.object(httpx,"AsyncClient",side_effect=lambda **kw:original(transport=httpx.MockTransport(self.respond),**kw)))
        self.client=self.enterContext(TestClient(app))
        self.base="/api/kandinsky/training"
        self.setup={"trainer":str(self.trainer),"snapshot":str(self.snapshot),"dit":str(self.dit)}

    def respond(self,r):
        self.assertEqual(r.url.host,"127.0.0.1")
        if r.url.path=="/internal/folder_paths":
            return httpx.Response(200,json={"loras":[str(self.loras)],"diffusion_models":[str(self.models)]})
        if r.url.path=="/models/loras":
            return httpx.Response(200,json=[p.relative_to(self.loras).as_posix() for p in self.loras.rglob("*.safetensors")])
        self.fail(r.url)

    def start(self,data=None):
        return self.client.post(self.base+"/jobs?name=Mara&token=mara",headers=HEADERS,content=dataset() if data is None else data)

    def fake_commands(self,paths,directory,profile):
        self.assertEqual(profile,"smoke")
        self.assertIn('batch_size = 1', (directory/"dataset.toml").read_text())
        self.assertEqual((directory/"images/ref-001.txt").read_text(),"mara, portrait de profil\n")
        yield "preflight",[sys.executable,"-c","import os; assert os.environ['HF_HUB_OFFLINE']=='1'; print('Simulated CUDA')"]
        yield "latents",[sys.executable,"-c","print('cache images')"]
        yield "captions",[sys.executable,"-c","print('cache légendes')"]
        command=f"from pathlib import Path; Path({str(directory/'output/kandinsky-lite.safetensors')!r}).write_bytes({training_adapter()!r}); print('steps: 3/3')"
        yield "training",[sys.executable,"-c",command]

    def wait(self,identifier,final=("completed","failed","cancelled")):
        for _ in range(100):
            row=self.client.get(self.base+"/jobs/"+identifier).json()
            if row["status"] in final:return row
            time.sleep(.04)
        self.fail(f"training did not stop: {row}")

    def test_from_draft_to_ready_and_registered_base_lora(self):
        s=self.client.post(self.base+"/setup",json={**self.setup,"dit":""})
        self.assertEqual(s.status_code,200,s.text)
        self.assertEqual(s.json()["dit"],str(self.dit))
        with patch.object(kt,"plan_commands",side_effect=self.fake_commands):
            response=self.start()
            self.assertEqual(response.status_code,202,response.text)
            identifier=response.json()["id"]
            self.assertEqual(self.wait(identifier)["status"],"completed")
        end=self.client.get(f"{self.base}/jobs/{identifier}").json()
        self.assertIn("steps: 3/3",end["log"])
        result=self.client.get(f"{self.base}/jobs/{identifier}/weights")
        self.assertEqual(result.content,training_adapter())
        sent=self.client.post(f"{self.base}/jobs/{identifier}/publish")
        self.assertEqual(sent.status_code,200,sent.text)
        item=sent.json()
        self.assertEqual(item["token"],"mara")
        self.assertTrue((self.loras/"v-studio-kandinsky-base"/item["id"]).is_file())
        self.assertEqual(self.client.get("/api/kandinsky/loras").json()["items"],[])
        self.assertEqual(self.client.get("/api/kandinsky/loras?variant=base").json()["items"][0]["id"],item["id"])
        self.assertEqual(self.client.post(f"{self.base}/jobs/{identifier}/publish").json(),item)

    def test_reject_distill_and_unsafe_input_lot(self):
        wrong=self.dit.with_name(klora.BASE_FILE)
        wrong.write_bytes(self.dit.read_bytes())
        response=self.client.post(self.base+"/setup",json={**self.setup,"dit":str(wrong)})
        self.assertEqual(response.status_code,422,response.text)
        self.assertEqual(self.start().status_code,409)
        self.assertEqual(self.client.post(self.base+"/setup",json=self.setup).status_code,200)
        self.assertEqual(self.start(dataset("../bad.png")).status_code,422)
        self.assertEqual(list(kt.TRAIN_DIR.iterdir()),[])

    def test_stop_active_job_and_refuse_second_one(self):
        self.client.post(self.base+"/setup",json=self.setup)
        commands=[("training",[sys.executable,"-c","import time; time.sleep(20)"])]
        with patch.object(kt,"plan_commands",return_value=commands):
            identifier=self.start().json()["id"]
            self.wait(identifier,final=("running",))
            self.assertEqual(self.start().status_code,409)
            self.assertEqual(self.client.post(self.base+"/jobs/"+identifier+"/stop").status_code,200)
            result=self.wait(identifier)
        self.assertEqual(result["status"],"cancelled")
        self.assertEqual(self.client.get(self.base+"/jobs/"+identifier+"/weights").status_code,409)

    def test_configs_and_commands_are_fixed_to_lite_base(self):
        configured=self.client.post(self.base+"/setup",json=self.setup)
        self.assertEqual(configured.status_code,200)
        commands=kt.plan_commands(kt.validate_setup(kt.setup_from_disk()),self.home,"smoke")
        self.assertIn(str(self.dit),commands[-1][1])
        self.assertIn(str(kt.TRAIN_BRIDGE),commands[-1][1])
        self.assertIn("--convrot_int8",commands[-1][1])
        self.assertIn("--video_only",commands[-1][1])
        self.assertIn("--quantized_qwen",commands[-2][1])
        self.assertEqual(kt.PROFILES["smoke"],(256,3,4))
        for start_image in (None, "personal-video-ai-a3e923b5a7784204bbcb48ddc391273f.png"):
            graph=kandinsky.build_workflow(kandinsky.KandinskyRequest(prompt="Mara",variant="base",start_image=start_image,lora_strength=.8),10,"v-studio-kandinsky-base/a")
            sample=graph["12" if start_image else "8"]
            self.assertEqual(sample["class_type"],"KSampler")
            self.assertEqual(sample["inputs"]["model"],["60",0])
            self.assertEqual(sample["inputs"]["cfg"],5.0)
            self.assertTrue(graph["1"]["inputs"]["unet_name"].endswith("k6_lite_int8_convrot.safetensors"))
            self.assertEqual(graph["4"]["inputs"]["scaling_factor"],0.5302)
