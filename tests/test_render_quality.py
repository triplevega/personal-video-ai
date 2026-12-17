import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import comfyui, store
from backend.app.main import app


class RenderQualityTest(unittest.TestCase):
    def setUp(self):
        temporary = self.enterContext(tempfile.TemporaryDirectory())
        self.db = Path(temporary) / "jobs.sqlite3"
        self.job = str(uuid4())
        self.workflow = None
        self.settings = json.loads((comfyui.ROOT / "config/settings.example.json").read_text())
        self.history_status = {}
        self.enterContext(patch.object(store, "DB_PATH", self.db))
        self.enterContext(patch.object(comfyui, "ARCHIVE_DIR", Path(temporary) / "clips"))
        self.enterContext(patch.object(comfyui, "load_settings", return_value=self.settings))
        upstream = httpx.AsyncClient
        self.enterContext(patch.object(comfyui.httpx, "AsyncClient", side_effect=lambda **kw: upstream(transport=httpx.MockTransport(self.comfy_response), **kw)))
        self.client = self.enterContext(TestClient(app))

    def comfy_response(self, request):
        if request.url.path == "/prompt":
            self.workflow = json.loads(request.content)["prompt"]
            self.job = str(uuid4())
            return httpx.Response(200, json={"prompt_id": self.job})
        if request.url.path == f"/history/{self.job}":
            return httpx.Response(200, json={self.job: {"status": self.history_status, "outputs": {}}})
        self.fail(f"unexpected ComfyUI request: {request.url}")

    def generate(self, **options):
        return self.client.post("/api/generate", json={"prompt": "Un paysage brumeux", **options})

    def assert_shape(self, width, height, length):
        latent = self.workflow["55"]["inputs"]
        self.assertEqual((latent["width"], latent["height"], latent["length"]), (width, height, length))

    def test_quality_maximum_sends_native_dimensions_and_default_steps(self):
        for format_name, (w, h) in {"landscape": (1280, 704), "portrait": (704, 1280), "square": (928, 928)}.items():
            with self.subTest(format_name=format_name):
                result = self.generate(quality="maximum", video_format=format_name)
                self.assertEqual(result.status_code, 202, result.text)
                self.assert_shape(w, h, 49)
                self.assertEqual(self.workflow["3"]["inputs"]["steps"], 50)
                self.assertEqual(self.workflow["57"]["inputs"]["fps"], 24)
                entry = next(job for job in self.client.get("/api/jobs").json() if job["id"] == self.job)
                self.assertEqual((entry["quality"], entry["sampling_steps"]), ("maximum", 50))

    def test_maximum_accepts_start_image_and_optional_steps_without_changing_seed(self):
        name = "personal-video-ai-" + "0" * 32 + ".png"
        result = self.generate(quality="maximum", video_format="portrait", sampling_steps=30, seed=42, start_image=name)
        self.assertEqual(result.status_code, 202, result.text)
        self.assertEqual(self.workflow["3"]["inputs"]["steps"], 30)
        self.assertEqual(self.workflow["3"]["inputs"]["seed"], 42)
        self.assertEqual(self.workflow["59"]["inputs"]["image"], name)
        self.assertEqual(self.workflow["55"]["inputs"]["start_image"], ["59", 0])

    def test_existing_modes_keep_old_settings(self):
        result = self.generate(quality="fast", duration_seconds=3)
        self.assertEqual(result.status_code, 202, result.text)
        self.assert_shape(640, 352, 73)
        self.assertEqual(self.workflow["3"]["inputs"]["steps"], 20)
        result = self.generate(quality="detailed", video_format="portrait")
        self.assertEqual(result.status_code, 202, result.text)
        self.assert_shape(480, 832, 49)
        self.assertEqual(self.workflow["3"]["inputs"]["steps"], 20)

    def test_invalid_combination_rejected_before_render(self):
        for options in ({"quality": "maximum", "duration_seconds": 3},
                        {"quality": "maximum", "sampling_steps": 70},
                        {"quality": "fast", "sampling_steps": 40}):
            with self.subTest(options=options):
                self.assertEqual(self.generate(**options).status_code, 422)
        self.assertIsNone(self.workflow)

    def test_old_history_is_migrated(self):
        with sqlite3.connect(self.db) as connection:
            connection.execute("CREATE TABLE jobs (id TEXT PRIMARY KEY, prompt TEXT NOT NULL, created_at TEXT NOT NULL, video_format TEXT, duration_seconds INTEGER, quality TEXT)")
            connection.execute("INSERT INTO jobs VALUES ('old', 'Un ancien plan', '2025-01-01', 'portrait', 2, 'detailed')")
        self.assertEqual(self.generate(quality="maximum", sampling_steps=40).status_code, 202)
        history = {job["id"]: job for job in self.client.get("/api/jobs").json()}
        self.assertEqual(history["old"]["prompt"], "Un ancien plan")
        self.assertIsNone(history["old"]["sampling_steps"])
        self.assertEqual(history[self.job]["sampling_steps"], 40)

    def test_memory_failure_enables_resolution_fallback_message(self):
        self.history_status = {
            "status_str": "error",
            "messages": [["execution_error", {"exception_type": "torch.OutOfMemoryError", "exception_message": "CUDA out of memory"}]],
        }
        self.assertEqual(self.client.get(f"/api/jobs/{self.job}").json(), {"status": "failed", "reason": "out_of_memory"})

    def test_missing_custom_sampler_has_actionable_error(self):
        self.settings["sampler_node_id"] = "missing"
        response = self.generate(quality="maximum")
        self.assertEqual(response.status_code, 503)
        self.assertIn("sampler_node_id", response.json()["detail"])
        self.assertIsNone(self.workflow)
