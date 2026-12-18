import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import comfyui, store
from backend.app.main import app

MP4 = bytes.fromhex("00000018667479706d703432000000006d70343269736f6d")


class VideoCancelTest(unittest.TestCase):
    def setUp(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(store, "DB_PATH", folder / "jobs.sqlite3"))
        self.enterContext(patch.object(comfyui, "ARCHIVE_DIR", folder / "clips"))
        self.settings = self.enterContext(patch.object(comfyui, "load_settings", return_value={"comfyui_url": "http://localhost:8188"}))
        self.job = str(uuid4())
        self.untouched = str(uuid4())
        store.record_job(self.job, "Door", "landscape", 5, None, provider="kandinsky")
        store.record_job(self.untouched, "Other", "landscape", 2, "fast")
        self.base = f"/api/jobs/{self.job}"
        self.cancel = self.base + "/cancel"
        self.calls = []
        self.native = 200
        self.accepted = True
        self.history = []
        self.found = False
        original_client = httpx.AsyncClient
        self.enterContext(patch.object(httpx, "AsyncClient", side_effect=lambda **kw: original_client(transport=httpx.MockTransport(self.respond), **kw)))
        self.client = self.enterContext(TestClient(app, base_url="http://127.0.0.1:5173", client=("127.0.0.1", 5000)))

    def respond(self, request):
        self.assertEqual(request.url.host, "127.0.0.1")
        self.calls.append((request.method, request.url.path))
        if request.method == "POST" and request.url.path == self.cancel:
            return httpx.Response(self.native, json={"cancelled":self.accepted})
        if request.url.path == f"/history/{self.job}":
            result = self.history.pop(0) if self.history else {}
            return httpx.Response(200, json=result)
        if request.url.path == self.base:
            return httpx.Response(200, json={"status":"in_progress"}) if self.found else httpx.Response(404)
        if request.url.path == "/view":
            return httpx.Response(200, content=MP4)
        self.fail(f"unexpected request: {request.method} {request.url}")

    def request_stop(self):
        return self.client.post(self.cancel, json={})

    def test_running_stop_is_confirmed_by_native_interrupted_event_only(self):
        self.found = True
        self.assertEqual(self.request_stop().json(), {"status":"stopping"})
        self.assertEqual(self.client.get(self.base).json()["status"],"stopping")
        self.history.append({self.job: {"status": {"status_str":"error","messages":[["execution_interrupted",{"prompt_id":self.job}]]}}})
        self.assertEqual(self.client.get(self.base).json()["status"],"cancelled")
        self.assertEqual(self.calls.count(("POST", self.cancel)),1)
        self.assertIsNone(store.job_cancel_state(self.untouched))

    def test_pending_stop_disappears_without_history_and_survives_offline(self):
        self.assertEqual(self.request_stop().status_code,200)
        self.assertEqual(self.client.get(self.base).json()["status"],"cancelled")
        self.settings.side_effect = comfyui.ConfigurationError("ComfyUI arrêté")
        self.assertEqual(self.client.get(self.base).json()["status"],"cancelled")
        self.assertEqual(self.client.get(self.base+"/video").status_code,404)

    def test_completed_during_stop_gets_archived_instead_of_marked_cancelled(self):
        self.assertEqual(self.request_stop().status_code,200)
        self.history.extend([{}, {self.job:{"status":{"status_str":"success"},"outputs":{"19":{"images":[{"filename":"plan.mp4","type":"output"}]}}}}])
        self.assertEqual(self.client.get(self.base).json()["status"],"completed")
        self.assertEqual(self.client.get(self.base+"/video").content,MP4)

    def test_older_comfy_and_noop_never_fallback_to_global_interrupt(self):
        self.native = 404
        self.assertEqual(self.request_stop().status_code,409)
        self.native = 200
        self.accepted = False
        self.assertEqual(self.request_stop().status_code,409)
        self.assertEqual(self.calls, [("POST",self.cancel),("POST", self.cancel)])
        self.assertIsNone(store.job_cancel_state(self.job))

    def test_cross_origin_unknown_cloud_and_non_loopback_are_refused(self):
        self.assertEqual(self.client.post(self.cancel, json={}, headers={"Origin":"http://example.test"}).status_code,403)
        self.assertEqual(self.client.post(self.cancel).status_code,415)
        self.assertEqual(self.client.post(f"/api/jobs/{uuid4()}/cancel",json={}).status_code,404)
        cloud = str(uuid4())
        store.record_job(cloud,"Online","landscape",5,None,provider="minimax")
        self.assertEqual(self.client.post(f"/api/jobs/{cloud}/cancel",json={}).status_code,409)
        self.settings.return_value = {"comfyui_url":"http://example.com:8188"}
        self.assertEqual(self.request_stop().status_code,503)
        self.assertEqual(self.calls,[])


if __name__ == "__main__":
    unittest.main()
