from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend.app import comfyui, main


JOB = "69f6b591-0fc0-4b6c-9003-136b2130677e"
STATUS = "/api/jobs/" + JOB
HISTORY = "/history/" + JOB


class RecoverRenderTest(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(TemporaryDirectory())
        self.archive = Path(temp) / "clip.mp4"
        self.enterContext(patch.object(comfyui, "archive_path", return_value=self.archive))
        self.enterContext(patch.object(main, "archive_path", return_value=self.archive))
        self.enterContext(patch.object(main, "job_provider", return_value="wan_rapid"))
        self.enterContext(patch.object(main, "job_cancel_state", return_value=None))
        self.enterContext(patch.object(comfyui, "local_engine_url", return_value="http://127.0.0.1:8188"))
        self.client = TestClient(main.app)
        self.paths = []

    def check_status(self, steps, expected):
        real_client = httpx.AsyncClient

        def handle(request):
            self.assertEqual(request.method, "GET")
            self.paths.append(request.url.path)
            path, status, payload = steps.pop(0)
            self.assertEqual(request.url.path, path)
            return httpx.Response(status, json=payload)

        with patch.object(comfyui.httpx, "AsyncClient", side_effect=lambda **kw: real_client(transport=httpx.MockTransport(handle), **kw)):
            answer = self.client.get(STATUS)
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual(answer.json()["status"], expected)
        self.assertEqual(steps, [])
        return answer.json()

    def test_missing_from_queue_and_history_releases_the_next_render(self):
        result = self.check_status([(HISTORY, 200, {}), ("/queue", 200, {"queue_running": [], "queue_pending": []}), (HISTORY, 200, {})], "failed")
        self.assertIn("relancer", result["note"])

    def test_only_the_requested_job_matters_and_running_stays_active(self):
        for key, phase in [("queue_running", "running"), ("queue_pending", "queued")]:
            with self.subTest(key=key):
                queue = {"queue_running": [], "queue_pending": []}
                queue[key] = [[0, JOB]]
                self.check_status([(HISTORY, 200, {}), ("/queue", 200, queue)], phase)

    def test_unavailable_or_malformed_queue_does_not_clear_a_job(self):
        for code, queue in [(404, {}), (200, {"queue_running": []}), (200, {"queue_running": [], "queue_pending": [{}]})]:
            with self.subTest(code=code, queue=queue):
                self.check_status([(HISTORY, 200, {}), ("/queue", code, queue)], "queued")

    def test_job_finishing_during_check_keeps_result(self):
        finished = {JOB: {"status": {"status_str": "error", "messages": [["execution_error", {"exception_type": "OOM_EXCEPTION"}]]}}}
        result = self.check_status([(HISTORY, 200, {}), ("/queue", 200, {"queue_running": [], "queue_pending": []}), (HISTORY, 200, finished)], "failed")
        self.assertEqual(result["reason"], "out_of_memory")
        self.assertNotIn("note", result)

    def test_archived_file_does_not_contact_comfyui(self):
        self.archive.write_bytes(b"test clip")
        self.check_status([], "completed")
