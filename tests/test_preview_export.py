"""Contract checks and real FFmpeg integration tests for local MP4 previews."""
import io
import json
import os
import struct
import subprocess
import unittest
import wave
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app import comfyui, preview_export as export


def app_client():
    app = FastAPI()
    app.include_router(export.router)
    return TestClient(app)


class TestContract(unittest.TestCase):
    def test_checks_and_render_validation(self):
        with app_client() as client, patch.object(export, "_tools", return_value=None):
            assert client.get("/api/preview-export/check").json()["available"] is False
            assert client.post("/api/preview-export/render", json={"pieces": []}).status_code == 422
            piece = {"clip_id": str(uuid4()), "in_point": 0, "out_point": 2}
            assert client.post("/api/preview-export/render", json={"pieces": [piece]}).status_code == 503
            for data in (
                {"pieces": [dict(piece, clip_id="../../etc/passwd")]},
                {"pieces": [dict(piece, out_point=0.01)]},
                {"pieces": [dict(piece, out_point=301)]},
                {"pieces": [piece], "audio_level": 1.01},
                {"pieces": [piece], "mute_clips": "false"},
            ):
                assert client.post("/api/preview-export/render", json=data).status_code == 422
            assert client.post("/api/preview-export/render", content=b" " * (export.MAX_RENDER_REQUEST_BYTES + 1),
                               headers={"Content-Type": "application/json"}).status_code == 413
            assert client.post("/api/preview-export/audio", content=b"hi").status_code == 415
            assert client.post("/api/preview-export/audio", content=b"hi", headers={
                "Content-Type": "audio/wav", "Content-Length": str(export.MAX_AUDIO_BYTES + 1),
            }).status_code == 413


class TestRender(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not export._tools():
            raise unittest.SkipTest("local ffmpeg/ffprobe with x264 is required")
        cls.ffmpeg, cls.ffprobe = export._tools()
        cls.temp = TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root = Path(cls.temp.name)
        cls.landscape, cls.portrait = uuid4(), uuid4()
        cls._make(cls.landscape, "red", "160x96", 30, audio=True)
        cls._make(cls.portrait, "blue", "96x160", 15, audio=False)

    @classmethod
    def _make(cls, clip_id, color, size, rate, audio=False):
        args = [cls.ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i",
                f"color={color}:size={size}:rate={rate}"]
        if audio:
            args += ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-c:a", "aac"]
        subprocess.run([*args, "-t", "1.5", "-c:v", "libx264",
                        "-threads", "1", str(cls.root / f"{clip_id}.mp4")], check=True)

    def setUp(self):
        self.client = app_client()
        self.addCleanup(self.client.close)
        archive = patch.object(comfyui, "ARCHIVE_DIR", self.root)
        archive.start()
        self.addCleanup(archive.stop)

    def _output(self, payload):
        res = self.client.post("/api/preview-export/render", json=payload)
        assert res.status_code == 200, res.text
        assert res.headers["content-type"] == "video/mp4"
        assert res.headers["content-disposition"].startswith("attachment;")
        output = self.root / "output.mp4"
        output.write_bytes(res.content)
        data = json.loads(subprocess.check_output([self.ffprobe, "-v", "error", "-show_format",
                                                  "-show_streams", "-of", "json", str(output)]))
        return output, data

    def _samples(self, path, start, duration):
        raw = subprocess.check_output([self.ffmpeg, "-v", "error", "-ss", str(start),
                                       "-i", str(path), "-t", str(duration), "-f", "s16le",
                                       "-ac", "1", "-ar", "8000", "-vn", "pipe:1"])
        return [v[0] for v in struct.iter_unpack("<h", raw)]

    def test_normalizes_and_preserves_or_silences_clip_audio(self):
        pieces = [
            {"clip_id": str(self.portrait), "in_point": 0.1, "out_point": 0.6},
            {"clip_id": str(self.landscape), "in_point": 0.2, "out_point": 1},
        ]
        output, data = self._output({"pieces": pieces})
        video, sound = data["streams"]
        assert (video["width"], video["height"], video["r_frame_rate"]) == (720, 1280, "24/1")
        assert video["codec_name"] == "h264" and sound["codec_name"] == "aac"
        assert 1.26 < float(data["format"]["duration"]) < 1.34
        assert max(map(abs, self._samples(output, 0.1, 0.2))) < 80
        assert max(map(abs, self._samples(output, 0.65, 0.3))) > 500
        output, _ = self._output({"pieces": pieces, "mute_clips": True})
        assert max(map(abs, self._samples(output, 0.65, 0.3))) < 80

    def test_import_audio_and_apply_level(self):
        audio = io.BytesIO()
        with wave.open(audio, "wb") as file:
            file.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
            file.writeframes(struct.pack("<8h", 0, 3000, 4243, 3000, 0, -3000, -4243, -3000) * 800)
        response = self.client.post("/api/preview-export/audio", content=audio.getvalue(),
                                    headers={"Content-Type": "audio/wav"})
        assert response.status_code == 201, response.text
        audio_id = response.json()["audio_id"]
        with self.addCleanup_context(audio_id):
            base = {"pieces": [{"clip_id": str(self.portrait), "in_point": 0, "out_point": 1.25}],
                    "audio_id": audio_id, "mute_clips": True}
            output, _ = self._output({**base, "audio_level": 0})
            assert max(map(abs, self._samples(output, 0.1, 0.3))) < 80
            output, _ = self._output({**base, "audio_level": 1})
            assert max(map(abs, self._samples(output, 0.1, 0.3))) > 500
            assert max(map(abs, self._samples(output, 0.98, 0.15))) < 80

    def addCleanup_context(self, audio_id):
        # Keep the process-wide import limit independent of test execution order.
        from contextlib import contextmanager
        from uuid import UUID

        @contextmanager
        def cleanup():
            try:
                yield
            finally:
                with export._audio_guard:
                    path, _, _ = export._audio_files.pop(UUID(audio_id))
                    path.unlink(missing_ok=True)
        return cleanup()

    def test_missing_clip_and_out_of_bounds(self):
        def render(clip_id, end):
            return self.client.post("/api/preview-export/render", json={"pieces": [
                {"clip_id": str(clip_id), "in_point": 0, "out_point": end},
            ]})
        assert render(uuid4(), 1).status_code == 404
        assert render(self.portrait, 2).status_code == 422
        if os.name != "nt":
            alias = uuid4()
            (self.root / f"{alias}.mp4").symlink_to(self.root / f"{self.portrait}.mp4")
            assert render(alias, 1).status_code == 422
        export._render_guard.acquire()
        try:
            assert render(self.portrait, 1).status_code == 409
        finally:
            export._render_guard.release()
