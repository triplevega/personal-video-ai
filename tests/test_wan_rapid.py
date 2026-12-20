import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient
from backend.app import store, wan_rapid
from backend.app.main import app


class RapidTest(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(store, "DB_PATH", root / "jobs.sqlite3"))
        self.enterContext(patch.object(wan_rapid, "local_engine_url", return_value="http://127.0.0.1:8188"))
        self.writes = []
        self.pending = str(uuid4())
        self.models = [
            ("UnetLoaderGGUF", "unet_name", ["i2v\\" + wan_rapid.MODELS["q3"]]),
            ("CLIPLoader", "clip_name", [wan_rapid.TEXT_ENCODER]),
            ("VAELoader", "vae_name", [wan_rapid.VAE]),
        ]
        real = httpx.AsyncClient
        self.enterContext(patch.object(wan_rapid.httpx, "AsyncClient",
                         side_effect=lambda **kw: real(transport=httpx.MockTransport(self.handle), **kw)))
        self.client = TestClient(app, base_url="http://127.0.0.1:5173", client=("127.0.0.1", 50000))
        self.base = dict(prompt="Slow camera movement", start_image="personal-video-ai-"+"a"*32+".png", seed=3)

    def handle(self, request):
        self.assertEqual(request.url.host, "127.0.0.1")
        if request.url.path == "/prompt":
            self.writes.append(json.loads(request.content)["prompt"])
            return httpx.Response(200, json={"prompt_id": self.pending})
        for name, field, values in self.models:
            if request.url.path == "/object_info/"+name:
                return httpx.Response(200, json={name: {"input": {"required": {field: [values]}}}})
        return httpx.Response(404)

    def test_graph_uses_14b_image_conditioning_and_distilled_sampler(self):
        self.assertTrue(self.client.get("/api/wan-rapid/status").json()["ready"])
        post = self.client.post("/api/wan-rapid/generate", json={**self.base, "duration_seconds":3, "video_format":"portrait"})
        self.assertEqual(post.status_code, 202, post.text)
        self.assertEqual(store.job_provider(self.pending), "wan_rapid")
        self.assertEqual(len(self.writes), 1)
        graph, = self.writes
        self.assertTrue(graph["1"]["inputs"]["unet_name"].endswith(wan_rapid.MODELS["q3"]))
        self.assertEqual(graph["7"]["class_type"], "WanImageToVideo")
        self.assertEqual([graph["7"]["inputs"][k] for k in ("width","height","length")], [272,480,49])
        self.assertEqual(graph["8"]["inputs"]["steps"], 4)
        self.assertEqual(graph["8"]["inputs"]["seed"], 3)
        self.assertEqual(graph["11"]["inputs"]["format"], "mp4")

    def test_missing_files_or_image_has_no_side_effect(self):
        self.assertIn(wan_rapid.MODELS["q4"], self.client.get("/api/wan-rapid/status?variant=q4").json()["missing"])
        self.assertEqual(self.client.post("/api/wan-rapid/generate", json={**self.base,"variant":"q4"}).status_code,424)
        self.assertEqual(self.client.post("/api/wan-rapid/generate", json={**self.base,"start_image":"../other.jpg"}).status_code,422)
        self.assertEqual(self.client.post("/api/wan-rapid/generate", json={**self.base,"end_image":"file.png"}).status_code,422)
        self.assertEqual(self.client.post("/api/wan-rapid/generate", json=self.base, headers={"Origin":"http://example.test"}).status_code,403)
        self.assertFalse(self.writes)
