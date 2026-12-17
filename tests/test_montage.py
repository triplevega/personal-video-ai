import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.app import comfyui, store
from backend.app.main import app


class MontageTest(unittest.TestCase):
    def setUp(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(store, "DB_PATH", directory / "jobs.sqlite3"))
        self.clips = directory / "clips"
        self.clips.mkdir()
        self.enterContext(patch.object(comfyui, "ARCHIVE_DIR", self.clips))
        self.get_engine = self.enterContext(patch("backend.app.main.get_job", side_effect=AssertionError("Montage must not call ComfyUI")))
        self.client = self.enterContext(TestClient(app))

    def test_only_local_archives_are_listed_and_served(self):
        archived, waiting = str(uuid4()), str(uuid4())
        store.record_job(archived, "Plan archivé", "landscape", 2, "fast")
        store.record_job(waiting, "Pas de fichier", "landscape", 2, "fast")
        store.record_job("invalid", "Ancien identifiant", "landscape", 2, "fast")
        clip = self.clips / f"{archived}.mp4"
        clip.write_bytes(b"0123456789")
        self.assertEqual(self.client.get("/api/montage/clips").json(), [{"id": archived, "title": "Plan archivé"}])
        result = self.client.get(f"/api/montage/clips/{archived}/video", headers={"Range":"bytes=2-5"})
        self.assertEqual((result.status_code,result.content),(206,b"2345"))
        self.assertEqual(self.client.get(f"/api/montage/clips/{waiting}/video").status_code,404)
        clip.unlink()
        self.assertEqual(self.client.get(f"/api/montage/clips/{archived}/video").status_code,404)
        self.assertEqual(self.client.get("/api/montage/clips").json(),[])
        self.get_engine.assert_not_called()
