import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import comfyui
from backend.app.main import app

MP4 = bytes.fromhex("00000018667479706d703432000000006d70343269736f6d")


class InterruptedVideo(httpx.AsyncByteStream):
    async def __aiter__(self):
        yield MP4 + b"\0" * (256 * 1024)
        raise httpx.ReadError("Connexion coupée pendant la copie")


class ArchiveTest(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.clips = Path(directory) / "clips"
        self.job = str(uuid4())
        self.endpoint = f"/api/jobs/{self.job}"
        self.video_url = f"{self.endpoint}/video"
        self.target = self.clips / f"{self.job}.mp4"
        self.calls = []
        self.ready = True
        self.offline = False
        self.finish_at_queue_snapshot = False
        self.output = {"videos": [{"filename": "Scene 01.mp4", "subfolder": "plans", "type": "output"}]}
        self.content = MP4
        self.interrupt = False
        self.entry_status = "success"
        self.enterContext(patch.object(comfyui, "ARCHIVE_DIR", self.clips))
        self.settings = self.enterContext(patch.object(comfyui, "load_settings", return_value={"comfyui_url": "http://127.0.0.1:8188"}))
        original_client = httpx.AsyncClient
        self.enterContext(patch.object(comfyui.httpx, "AsyncClient", side_effect=lambda **kw: original_client(transport=httpx.MockTransport(self.respond), **kw)))
        self.client = self.enterContext(TestClient(app))

    def respond(self, request):
        self.calls.append(request.url)
        if self.offline:
            raise httpx.ConnectError("ComfyUI arrêté", request=request)
        if request.url.path == f"/history/{self.job}":
            return httpx.Response(200, json={self.job: {"status": {"status_str": self.entry_status}, "outputs": {"57": self.output}}} if self.ready else {})
        if request.url.path == "/queue":
            if self.finish_at_queue_snapshot:
                self.ready = True
                return httpx.Response(200, json={"queue_running": [], "queue_pending": []})
            return httpx.Response(200, json={"queue_running": [], "queue_pending": [[0, self.job]]})
        if request.url.path == "/view":
            self.assertEqual(dict(request.url.params), {"filename": "Scene 01.mp4", "subfolder": "plans", "type": "output"})
            if self.interrupt:
                return httpx.Response(200, stream=InterruptedVideo())
            return httpx.Response(200, content=self.content)
        self.fail(f"unexpected request: {request.url}")

    def test_completed_clip_remains_playable_and_seekable_after_shutdown(self):
        self.assertEqual(self.client.get(self.endpoint).json(), {"status": "completed", "video_url": self.video_url})
        self.assertEqual(self.target.read_bytes(), MP4)
        self.assertEqual(len(self.calls), 2)
        self.offline = True
        self.settings.side_effect = comfyui.ConfigurationError("Aucune configuration")
        with TestClient(app) as reopened:
            self.assertEqual(reopened.get(self.endpoint).json()["status"], "completed")
            response = reopened.get(self.video_url)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.content, MP4)
            self.assertEqual(response.headers["content-type"], "video/mp4")
            self.assertEqual(reopened.head(self.video_url).status_code, 200)
            seek = reopened.get(self.video_url, headers={"Range": "bytes=4-7"})
            self.assertEqual((seek.status_code, seek.content), (206, b"ftyp"))
        self.assertEqual(len(self.calls), 2)

    def test_legacy_direct_download_creates_copy(self):
        self.assertEqual(self.client.get(self.video_url).content, MP4)
        self.assertTrue(self.target.is_file())

    def test_waiting_job_has_no_archive(self):
        self.ready = False
        self.assertEqual(self.client.get(self.endpoint).json(), {"status": "queued"})
        self.assertEqual(self.client.get(self.video_url).status_code, 404)
        self.assertFalse(self.clips.exists())

    def test_job_that_finishes_during_queue_snapshot_is_archived(self):
        self.ready = False
        self.finish_at_queue_snapshot = True
        self.assertEqual(self.client.get(self.endpoint).json()["status"], "completed")
        self.assertEqual(self.target.read_bytes(), MP4)
        self.assertEqual([url.path for url in self.calls], [f"/history/{self.job}", "/queue", f"/history/{self.job}", "/view"])

    def test_success_without_mp4_is_reported(self):
        self.output = {"images": [{"filename": "preview.png"}]}
        self.assertEqual(self.client.get(self.endpoint).json(), {"status": "no_video"})
        self.assertEqual(len(self.calls), 1)
        self.assertFalse(self.clips.exists())

    def test_existing_render_cannot_be_fetched_when_comfyui_is_down(self):
        self.offline = True
        self.assertEqual(self.client.get(self.endpoint).status_code, 502)
        self.assertFalse(self.target.exists())

    def test_disk_failure_is_reported_without_claiming_success(self):
        with patch.object(Path, "replace", side_effect=OSError("disk full")):
            self.assertEqual(self.client.get(self.endpoint).status_code, 507)
        self.assertEqual(list(self.clips.iterdir()), [])

    def test_interrupted_transfer_leaves_no_partial_clip_and_can_retry(self):
        self.interrupt = True
        self.assertEqual(self.client.get(self.endpoint).status_code, 502)
        self.assertEqual(list(self.clips.iterdir()), [])
        self.interrupt = False
        self.assertEqual(self.client.get(self.endpoint).json()["status"], "completed")
        self.assertEqual(self.target.read_bytes(), MP4)

    def test_non_mp4_response_is_not_saved(self):
        self.content = b"<html>not a video</html>"
        self.assertEqual(self.client.get(self.endpoint).status_code, 502)
        self.assertEqual(list(self.clips.iterdir()), [])
