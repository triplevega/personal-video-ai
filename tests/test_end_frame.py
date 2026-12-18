import base64
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import comfyui, minimax, store
from backend.app.main import app


START = f"personal-video-ai-{'a' * 32}.png"
END = f"personal-video-ai-{'b' * 32}.png"


def jpeg(label):
    return "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff"+label+b"\xff\xd9").decode()


class EndFrameTest(unittest.TestCase):
    def setUp(self):
        temporary = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(store, "DB_PATH", temporary / "jobs.sqlite3"))
        self.settings = json.loads((comfyui.ROOT / "config/settings.example.json").read_text())
        self.enterContext(patch.object(comfyui, "load_settings", return_value=self.settings))
        self.client = self.enterContext(TestClient(app,base_url="http://127.0.0.1:5173",client=("127.0.0.1",50000)))
        self.upstream = httpx.AsyncClient
        self.calls = []
        self.node_available = True
        self.workflow = None
        self.enterContext(patch.object(comfyui.httpx, "AsyncClient", side_effect=lambda **kw: self.upstream(transport=httpx.MockTransport(self.local), **kw)))

    def local(self, request):
        self.calls.append((request.method, request.url.path))
        self.assertEqual(request.url.host, "127.0.0.1")
        if request.url.path.startswith("/object_info/"):
            return httpx.Response(200, json={comfyui.WAN_END_FRAME_NODE: {}} if self.node_available else {})
        if request.url.path == "/prompt":
            self.workflow = json.loads(request.content)["prompt"]
            return httpx.Response(200, json={"prompt_id":str(uuid4())})
        self.fail(f"unexpected ComfyUI request {request.url}")

    def wan(self, **kw):
        return self.client.post("/api/generate", json={"prompt":"La caméra s’avance", **kw})

    def cloud(self, **kw):
        return self.client.post("/api/minimax/tasks",headers={"X-VStudio-MiniMax-Key":"mock-key-not-real-01"},json={
            "job_id":str(uuid4()),"model":"MiniMax-H3-Lite","prompt":"Slow push in",
            "resolution":"480P","duration":4,"ratio":"16:9","confirmed":True, **kw
        })

    def test_wan_both_images_connect_to_compatible_sampler_latent(self):
        result = self.wan(start_image=START,end_image=END)
        self.assertEqual(result.status_code, 202, result.text)
        self.assertEqual(self.calls,[("GET",f"/object_info/{comfyui.WAN_END_FRAME_NODE}"),("POST","/prompt")])
        self.assertEqual(self.workflow["55"]["class_type"], comfyui.WAN_END_FRAME_NODE)
        self.assertEqual(self.workflow["55"]["inputs"]["start_image"], ["59",0])
        self.assertEqual(self.workflow["55"]["inputs"]["end_image"], ["60",0])
        self.assertEqual(self.workflow["59"]["inputs"]["image"], START)
        self.assertEqual(self.workflow["60"]["inputs"]["image"], END)
        self.assertEqual(self.workflow["3"]["inputs"]["latent_image"], ["55",0])
        self.assertEqual(self.workflow["39"]["inputs"]["vae_name"], "wan2.2_vae.safetensors")

    def test_wan_without_end_keeps_native_route_even_without_extension(self):
        self.node_available=False
        result=self.wan(start_image=START)
        self.assertEqual(result.status_code, 202, result.text)
        self.assertEqual(self.calls,[("POST","/prompt")])
        self.assertEqual(self.workflow["55"]["class_type"], "Wan22ImageToVideoLatent")

    def test_wan_fails_before_queue_if_extension_or_start_missing(self):
        self.node_available=False
        result=self.wan(start_image=START,end_image=END)
        self.assertEqual(result.status_code,503)
        self.assertIn(comfyui.WAN_END_FRAME_NODE,result.json()["detail"])
        self.assertEqual(self.calls,[("GET",f"/object_info/{comfyui.WAN_END_FRAME_NODE}")])
        self.assertEqual(self.wan(end_image=END).status_code,422)
        self.assertEqual(self.wan(start_image=START,end_image="../secret.png").status_code,422)
        self.assertIsNone(self.workflow)

    def test_last_frame_cannot_be_submitted_or_uploaded_to_nonlocal_wan(self):
        self.settings["comfyui_url"]="https://example.com:8188"
        self.assertEqual(self.wan(start_image=START,end_image=END).status_code,503)
        r=self.client.post("/api/images?provider=wan_end",content=b"\x89PNG\r\n\x1a\n",headers={"Content-Type":"image/png"})
        self.assertEqual(r.status_code,503)
        self.assertEqual(self.calls,[])

    def test_minimax_posts_both_roles_only_for_valid_confirmed_pair(self):
        first,last=jpeg(b"first"),jpeg(b"last")
        with patch.object(minimax,"provider_request",new_callable=AsyncMock) as provider:
            self.assertEqual(self.cloud(last_frame=last).status_code,422)
            self.assertEqual(self.cloud(first_frame=first,last_frame=last,confirmed=False).status_code,422)
            self.assertEqual(self.cloud(first_frame=first,last_frame="https://invalid.test/image.jpg").status_code,422)
            provider.assert_not_awaited()
            provider.return_value=httpx.Response(200,json={"task_id":"123456"},request=httpx.Request("POST",minimax.API))
            queued=self.cloud(first_frame=first,last_frame=last)
            self.assertEqual(queued.status_code,202,queued.text)
            payload=provider.await_args.kwargs["payload"]
            self.assertEqual(payload["content"],[
                {"type":"text","text":"Slow push in"},
                {"type":"image_url","image_url":{"url":first},"role":"first_frame"},
                {"type":"image_url","image_url":{"url":last},"role":"last_frame"},
            ])
            self.assertEqual(payload["ratio"],"adaptive")
            disk=store.DB_PATH.with_name("minimax.sqlite3").read_bytes()
            self.assertNotIn(first.encode(),disk)
            self.assertNotIn(last.encode(),disk)
