import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import comfyui, kandinsky, store
from backend.app.main import app

MP4 = bytes.fromhex("00000018667479706d703432000000006d70343269736f6d")


class KandinskyTest(unittest.TestCase):
    def setUp(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(store, "DB_PATH", directory / "jobs.sqlite3"))
        self.enterContext(patch.object(comfyui, "ARCHIVE_DIR", directory / "clips"))
        self.settings = self.enterContext(patch.object(comfyui, "load_settings", return_value={"comfyui_url": "http://localhost:8188"}))
        self.job = str(uuid4())
        self.calls = []
        self.failure = None
        self.queue = {}
        original_client = httpx.AsyncClient
        self.enterContext(patch.object(httpx, "AsyncClient", side_effect=lambda **kw: original_client(transport=httpx.MockTransport(self.respond), **kw)))
        self.client = self.enterContext(TestClient(app))

    def respond(self, request):
        self.assertEqual(request.url.host, "127.0.0.1")
        self.calls.append(request.url.path)
        if request.url.path == "/prompt":
            self.queue = json.loads(request.read())["prompt"]
            if self.failure is not None:
                return httpx.Response(400, json=self.failure)
            return httpx.Response(200, json={"prompt_id": self.job})
        if request.url.path == f"/history/{self.job}":
            output = {"images": [{"filename": "plan_00001_.mp4", "subfolder": "v-studio-kandinsky", "type": "output"}]}
            return httpx.Response(200, json={self.job: {"status": {"status_str":"success"}, "outputs":{"19":output}}})
        if request.url.path == "/view":
            self.assertEqual(dict(request.url.params), {"filename":"plan_00001_.mp4", "subfolder":"v-studio-kandinsky", "type":"output"})
            return httpx.Response(200, content=MP4)
        self.fail(f"unexpected call {request.url}")

    def test_text_to_video_with_audio(self):
        response = self.client.post("/api/kandinsky/generate", json={"prompt":"Couloir vide","audio_prompt":"Néons"})
        self.assertEqual(response.status_code, 202)
        self.assertEqual(self.queue["1"]["inputs"]["unet_name"], "k6_lite_distill_int8_convrot.safetensors")
        self.assertEqual(self.queue["5"]["inputs"]["video_caption"], "Couloir vide")
        self.assertEqual(self.queue["5"]["inputs"]["audio_caption"], "Néons")
        self.assertEqual((self.queue["7"]["inputs"]["width"],self.queue["7"]["inputs"]["height"],self.queue["7"]["inputs"]["length"]), (864,480,121))
        self.assertNotIn("LoadImage", [x["class_type"] for x in self.queue.values()])
        self.assertEqual(self.queue["11"]["inputs"]["audio"], ["10",0])
        self.assertEqual(self.client.get("/api/jobs").json()[0]["provider"], "kandinsky")

    def test_image_to_video_archived_in_montage_and_playable_offline(self):
        image = f"personal-video-ai-{uuid4().hex}.png"
        result = self.client.post("/api/kandinsky/generate", json={"prompt":"Avance de caméra","start_image":image})
        self.assertEqual(result.status_code, 202)
        self.assertEqual(self.queue["8"]["inputs"]["image"],image)
        self.assertEqual(self.queue["12"]["inputs"]["steps"],10)
        endpoint = f"/api/jobs/{self.job}"
        self.assertEqual(self.client.get(endpoint).json()["status"],"completed")
        n = len(self.calls)
        self.settings.side_effect = comfyui.ConfigurationError("ComfyUI arrêté")
        self.assertEqual(self.client.get(endpoint+"/video").content, MP4)
        self.assertEqual(self.client.get("/api/montage/clips").json()[0]["id"], self.job)
        self.assertEqual(len(self.calls),n)

    def test_missing_model_uses_local_expected_filename(self):
        self.failure = {"node_errors":{"1":{"errors":[{"type":"value_not_in_list","extra_info":{"input_name":"unet_name"},"details":"PRIVATE PATH"}]}}}
        response = self.client.post("/api/kandinsky/generate", json={"prompt":"Couloir"})
        self.assertEqual(response.status_code, 422)
        self.assertIn("k6_lite_distill_int8_convrot.safetensors",response.json()["detail"])
        self.assertNotIn("PRIVATE PATH",response.json()["detail"])
        self.assertEqual(self.client.get("/api/jobs").json(), [])

    def test_non_loopback_engine_and_invalid_input_are_rejected(self):
        self.settings.return_value = {"comfyui_url":"https://example.com:8188"}
        self.assertEqual(self.client.post("/api/kandinsky/generate", json={"prompt":"Couloir"}).status_code,503)
        self.assertEqual(self.client.post("/api/images?provider=kandinsky", content=b"\x89PNG\r\n\x1a\n", headers={"Content-Type":"image/png"}).status_code,503)
        self.assertEqual(self.client.post("/api/kandinsky/generate", json={"prompt":"Couloir","start_image":"../../foo.png"}).status_code,422)
        self.assertEqual(self.calls,[])


if __name__ == "__main__":
    unittest.main()
