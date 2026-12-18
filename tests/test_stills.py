import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import casting, stills
from backend.app.main import app

PNG = stills.PNG + b"example"


class StillsTest(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.job = str(uuid4())
        self.enterContext(patch.object(stills, "DB", self.home / "stills.sqlite3"))
        self.enterContext(patch.object(stills, "ARCHIVES", self.home / "stills"))
        self.enterContext(patch.object(casting, "load_settings", return_value={"comfyui_url": "http://localhost:8188"}))
        original = httpx.AsyncClient
        self.enterContext(patch.object(stills.httpx, "AsyncClient", side_effect=lambda **kw: original(transport=httpx.MockTransport(self.mock), **kw)))
        self.client = self.enterContext(TestClient(app))
        self.output = {"filename": "image_00001_.png", "subfolder": stills.OUTPUT_FOLDER, "type": "output"}
        self.state = "success"
        self.last = None
        self.requests = []
        self.running = True

    def mock(self, request):
        self.requests.append(str(request.url))
        if not self.running:
            raise httpx.ConnectError("Offline test", request=request)
        if request.url.path == "/prompt":
            self.last = json.loads(request.content)["prompt"]
            return httpx.Response(200, json={"prompt_id": self.job})
        if request.url.path == f"/history/{self.job}":
            return httpx.Response(200, json={self.job: {"status": {"status_str": self.state}, "outputs": {"90": {"images": [self.output]}}}})
        if request.url.path == "/view":
            self.assertEqual(request.url.params["subfolder"], stills.OUTPUT_FOLDER)
            return httpx.Response(200, content=PNG)
        return httpx.Response(404)

    def send(self, **overrides):
        return self.client.post("/api/stills/generate", json={"prompt": "Couloir de bureaux, nuit", **overrides})

    def test_text_to_png_uses_still_dimensions_and_own_history(self):
        result = self.send(image_format="portrait",quality="detail",look="noir",seed=181)
        self.assertEqual(result.status_code, 202)
        self.assertEqual(result.json()["seed"], 181)
        self.assertEqual(result.json()["state"], "queued")
        self.assertEqual(self.last["6"]["inputs"]["width"], 512)
        self.assertEqual(self.last["9"]["inputs"], {"width": 512, "height": 896, "steps": 4})
        self.assertIn("noir", self.last["4"]["inputs"]["text"])
        self.assertNotIn("13", self.last)
        self.assertEqual(self.last["90"]["inputs"]["filename_prefix"], "v-studio-images/image")
        self.assertEqual(len(self.client.get("/api/stills/jobs").json()), 1)
        self.assertEqual(self.client.get("/api/stills/jobs?offset=1").json(), [])

    def test_twenty_distinct_looks_are_sent_to_the_engine_and_saved(self):
        looks = [preset for group in json.loads(stills.LOOK_CATALOG.read_text(encoding="utf-8")) for preset in group["presets"]]
        self.assertEqual(len(looks), 20)
        self.assertEqual(len({preset["id"] for preset in looks}), 20)
        self.assertEqual(len({preset["prefix"] for preset in looks}), 20)
        for preset in looks:
            with self.subTest(preset=preset["id"]):
                self.job = str(uuid4())
                result = self.send(look=preset["id"], seed=777)
                self.assertEqual(result.status_code, 202)
                self.assertEqual(self.last["4"]["inputs"]["text"], preset["prefix"] + "Couloir de bureaux, nuit")
                self.assertEqual(result.json()["look"], preset["id"])
                self.assertEqual(self.client.get(f"/api/stills/jobs/{self.job}").json()["look"], preset["id"])
        self.assertEqual({img["look"] for img in self.client.get("/api/stills/jobs").json()}, {preset["id"] for preset in looks})

    def test_backwards_compatible_look_ids_and_neutral_default(self):
        self.assertEqual(set(stills.LOOKS).intersection({"photo", "concept", "noir", "neutral"}), {"photo", "concept", "noir", "neutral"})
        result = self.send()
        self.assertEqual(result.status_code, 202)
        self.assertEqual(result.json()["look"], "neutral")
        self.assertEqual(self.last["4"]["inputs"]["text"], "Couloir de bureaux, nuit")
        count = len(self.requests)
        self.assertEqual(self.send(look="nonexistent_style").status_code, 422)
        self.assertEqual(len(self.requests), count)

    def test_reference_path_and_model_are_local(self):
        reference = f"ref-{'c'*64}.png"
        result = self.send(reference=reference)
        self.assertTrue(result.json()["has_reference"])
        self.assertEqual(self.last["13"]["inputs"]["image"], "v-studio-design/"+reference)
        self.assertEqual(self.last["10"]["inputs"]["positive"], ["15", 0])
        self.assertEqual(self.last["1"]["inputs"]["unet_name"], casting.MODEL)
        self.assertEqual(self.send(reference="../x.png").status_code, 422)
        self.assertTrue(all(path.startswith("http://127.0.0.1:8188/") for path in self.requests))
        with patch.object(casting, "load_settings", return_value={"comfyui_url": "https://example.com"}):
            self.assertEqual(self.send().status_code, 503)

    def test_archived_png_survives_comfyui_shutdown(self):
        self.assertEqual(self.send().status_code, 202)
        status = self.client.get(f"/api/stills/jobs/{self.job}").json()
        self.assertEqual(status["state"], "ready")
        self.assertEqual((self.home / "stills" / (self.job + ".png")).read_bytes(), PNG)
        self.assertFalse(any((self.home / "stills").glob("*.part")))
        self.running = False
        previous = len(self.requests)
        result = self.client.get(status["image_url"])
        self.assertEqual(result.content, PNG)
        self.assertEqual(self.client.get(f"/api/stills/jobs/{self.job}").json()["state"], "ready")
        self.assertEqual(len(self.requests), previous)
        self.assertEqual(self.client.get("/api/stills/jobs").json()[0]["state"], "ready")

    def test_engine_output_must_be_scoped_and_job_must_be_known(self):
        self.assertEqual(self.send().status_code, 202)
        self.assertEqual(self.client.get(f"/api/stills/jobs/{uuid4()}/file").status_code, 404)
        self.output["subfolder"] = "v-studio-casting"
        self.assertEqual(self.client.get(f"/api/stills/jobs/{self.job}").json()["state"], "failed")
        self.assertFalse(any("/view" in req for req in self.requests))
        self.assertEqual(self.send(prompt="  ").status_code, 422)
