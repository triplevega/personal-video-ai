import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import comfyui, kandinsky_lora as klora, store
from backend.app.main import app

LAYER = "visual_blocks.0.videoT.self_attention.to_query"
HEADERS = {"Content-Type": "application/octet-stream", "Origin":"http://127.0.0.1:5173"}

def safe_bytes(weights):
    offset = 0
    header = {}
    for key, shape in weights.items():
        size = 2
        for n in shape:
            size *= n
        header[key] = {"shape":shape, "dtype":"F16", "data_offsets":[offset, offset + size]}
        offset += size
    packed = json.dumps(header).encode()
    return len(packed).to_bytes(8, "little") + packed + bytes(offset)


def fixture(stem="diffusion_model." + LAYER, inputs=8):
    return safe_bytes({stem + ".lora_A.weight":[2,inputs], stem + ".lora_B.weight":[4,2]})


class KandinskyLoRA(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.loras = self.home / "loras"
        self.diffusion = self.home / "diffusion_models"
        self.loras.mkdir()
        self.diffusion.mkdir()
        (self.diffusion / klora.BASE_FILE).write_bytes(safe_bytes({LAYER + ".weight":[4,8]}))
        self.enterContext(patch.object(store, "DB_PATH", self.home / "db.sqlite"))
        self.address = self.enterContext(patch.object(comfyui, "load_settings", return_value={"comfyui_url":"http://127.0.0.1:8188"}))
        self.hide_adapter = False
        self.queue = []
        self.calls = []
        original = httpx.AsyncClient
        self.enterContext(patch.object(httpx, "AsyncClient", side_effect=lambda **kw:original(transport=httpx.MockTransport(self.respond), **kw)))
        self.client = self.enterContext(TestClient(app))

    def respond(self, request):
        self.assertEqual(request.url.host, "127.0.0.1")
        self.calls.append(request.url.path)
        if request.url.path == "/internal/folder_paths":
            return httpx.Response(200, json={"loras":[str(self.loras)],"diffusion_models":[str(self.diffusion)]})
        if request.url.path == "/models/loras":
            models = [] if self.hide_adapter else [
                str(p.relative_to(self.loras)).replace("/", "\\") for p in self.loras.rglob("*.safetensors")
            ]
            return httpx.Response(200, json=models)
        if request.url.path == "/prompt":
            self.queue.append(json.loads(request.content)["prompt"])
            return httpx.Response(200, json={"prompt_id":str(uuid4())})
        self.fail(str(request.url))

    def upload(self, data=None, name="Mara K6.safetensors", headers=HEADERS):
        return self.client.post("/api/kandinsky/loras", params={"filename":name}, content=fixture() if data is None else data, headers=headers)

    def test_import_and_attach_to_both_samplers_with_exact_comfy_filename(self):
        r=self.upload()
        self.assertEqual(r.status_code,201,r.text)
        item=r.json()
        self.assertEqual((item["label"],item["layers"]),("mara k6",1))
        self.assertEqual((self.loras/klora.SUBFOLDER/item["id"]).read_bytes(),fixture())
        self.assertEqual(self.client.get("/api/kandinsky/loras").json()["items"][0]["id"],item["id"])
        for image in (None, f"personal-video-ai-{uuid4().hex}.png"):
            r=self.client.post("/api/kandinsky/generate",json={"prompt":"Couloir","start_image":image,"lora_id":item["id"],"lora_strength":0.65,"seed":73})
            self.assertEqual(r.status_code,202,r.text)
            graph=self.queue[-1]
            self.assertEqual(graph["60"]["class_type"],"LoraLoaderModelOnly")
            inputs=graph["60"]["inputs"]
            self.assertEqual(inputs,{"model":["1",0],"lora_name":klora.SUBFOLDER+"\\"+item["id"],"strength_model":0.65})
            sampler=graph["12" if image else "8"]["inputs"]
            self.assertEqual((sampler["model"],sampler["seed"]),(["60",0],73))

    def test_reject_bad_model_and_refuse_to_queue_or_write(self):
        for data in (fixture("diffusion_model.wan.blocks.0.q"),fixture(inputs=9),fixture()[:-1],b"PK rehearsal",fixture("base_model.model."+LAYER)):
            response=self.upload(data)
            self.assertEqual(response.status_code,422,response.text)
            self.assertEqual(list(self.loras.rglob("*.safetensors")),[])
            self.assertEqual(list(self.loras.rglob("*.part")),[])
            self.assertFalse(self.queue)
        self.assertEqual(self.upload(name="Mara photos.zip").status_code,415)

    def test_comfy_does_not_index_adapter_and_copy_is_reverted(self):
        self.hide_adapter=True
        r=self.upload()
        self.assertEqual(r.status_code,409,r.text)
        self.assertFalse(list(self.loras.rglob("*.safetensors")))
        self.assertFalse(list(self.loras.rglob("*.part")))

    def test_removed_or_wrong_path_is_never_silently_rendered(self):
        good=self.upload().json()["id"]
        (self.loras/klora.SUBFOLDER/good).unlink()
        for identifier, code in ((good,409), ("../arbitrary.safetensors",422)):
            r=self.client.post("/api/kandinsky/generate",json={"prompt":"Test","lora_id":identifier})
            self.assertEqual(r.status_code,code,r.text)
        self.assertFalse(self.queue)
        plain=self.client.post("/api/kandinsky/generate",json={"prompt":"Témoin","with_audio":False})
        self.assertEqual(plain.status_code,202,plain.text)
        self.assertNotIn("60",self.queue[-1])
        self.assertEqual(self.queue[-1]["8"]["inputs"]["model"],["1",0])

    def test_cancelled_transport_rules(self):
        self.assertEqual(self.upload(headers={**HEADERS, "Origin":"https://example.org"}).status_code,403)
        self.assertEqual(self.upload(headers={**HEADERS, "Content-Length":str(klora.MAX_FILE+1)}).status_code,413)
        self.address.return_value={"comfyui_url":"http://example.org"}
        self.assertEqual(self.upload().status_code,503)
        self.assertEqual(self.calls,[])

    def test_incomplete_pairs_and_large_rank_are_invalid(self):
        base="diffusion_model."+LAYER
        for data in (
            safe_bytes({base+".lora_down.weight":[2,8]}),
            safe_bytes({base+".lora_down.weight":[6,8],base+".lora_up.weight":[4,6]}),
            safe_bytes({base+".lora_A.weight":[2,8],base+".lora_B.weight":[4,2],base+".alpha":[2]}),
        ):
            self.assertEqual(self.upload(data).status_code,422)

    def test_unrelated_existing_lora_is_not_listed_or_overwritten(self):
        other=self.loras/"keep.safetensors"
        other.write_bytes(b"keep")
        one,two=self.upload().json(),self.upload().json()
        self.assertNotEqual(one["id"],two["id"])
        self.assertEqual(other.read_bytes(),b"keep")
        self.assertEqual(len(self.client.get("/api/kandinsky/loras").json()["items"]),2)


if __name__=="__main__":
    unittest.main()
