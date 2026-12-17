import csv
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4
from zipfile import ZipFile

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app import comfyui, kdenlive_bridge as bridge


class KdenliveExportTest(unittest.TestCase):
    def setUp(self):
        self.clips = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(comfyui, "ARCHIVE_DIR", self.clips))
        app = FastAPI()
        app.include_router(bridge.router)
        self.client = self.enterContext(TestClient(app))

    def clip(self, contents):
        identity = str(uuid4())
        (self.clips / f"{identity}.mp4").write_bytes(contents)
        return identity

    def export(self, *pieces):
        return self.client.post("/api/kdenlive/export", json={
            "pieces": [{"clip_id": identity, "in_point": start, "out_point": end}
                       for identity, start, end in pieces],
        })

    def test_archive_has_one_file_per_source_and_preserves_cut_order(self):
        a = self.clip(b"clip A")
        b = self.clip(b"clip B")
        response = self.export((a, 0.1, 1.1), (b, 0, 0.5), (a, 1.25, 2.0))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "application/zip")
        self.assertEqual(int(response.headers["content-length"]), len(response.content))
        with ZipFile(io.BytesIO(response.content)) as archive:
            self.assertCountEqual(
                archive.namelist(),
                [bridge.PROJECT_FILE, "LIRE-MOI.txt", "coupes.csv", f"media/{a}.mp4", f"media/{b}.mp4"],
            )
            self.assertEqual(archive.read(f"media/{a}.mp4"), b"clip A")
            self.assertEqual(archive.read(f"media/{b}.mp4"), b"clip B")
            self.assertIn("Décompressez", archive.read("LIRE-MOI.txt").decode("utf-8-sig"))
            timeline = json.loads(archive.read(bridge.PROJECT_FILE))
            clips = timeline["tracks"]["children"][0]["children"]
            self.assertEqual([x["media_reference"]["target_url"] for x in clips],
                             [f"media/{a}.mp4", f"media/{b}.mp4", f"media/{a}.mp4"])
            self.assertEqual([x["source_range"]["start_time"]["value"] for x in clips], [2, 0, 30])
            self.assertEqual([x["source_range"]["duration"]["value"] for x in clips], [24, 12, 18])
            rows = list(csv.DictReader(io.StringIO(archive.read("coupes.csv").decode("utf-8-sig")), delimiter=";"))
            self.assertEqual([row["Début montage"] for row in rows], ["0", "24", "36"])

    def test_refuses_missing_and_non_archive_sources(self):
        self.assertEqual(self.export((str(uuid4()), 0, 1)).status_code, 404)
        self.assertEqual(self.export(("../source.mp4", 0, 1)).status_code, 422)
        identity = str(uuid4())
        try:
            (self.clips / f"{identity}.mp4").symlink_to(__file__)
        except (NotImplementedError, OSError):
            return  # Windows may not allow developer-mode symlinks.
        self.assertEqual(self.export((identity, 0, 1)).status_code, 404)

    def test_invalid_times_and_piece_count(self):
        identity = self.clip(b"clip")
        for start, end in [(0, 0), (0, 0.001), (1, 0), (-1, 1), (0, 10**10), ("0", 1), (False, 1)]:
            with self.subTest(start=start, end=end):
                self.assertEqual(self.export((identity, start, end)).status_code, 422)
        for number in ("NaN", "1e999"):
            raw = '{"pieces":[{"clip_id":"%s","in_point":%s,"out_point":1}]}' % (identity, number)
            response = self.client.post("/api/kdenlive/export", content=raw, headers={"content-type": "application/json"})
            self.assertEqual(response.status_code, 422)
        self.assertEqual(self.export().status_code, 422)
        self.assertEqual(self.export(*([(identity, 0, 1)] * 81)).status_code, 422)

    def test_total_limit_counts_identical_media_once(self):
        a = self.clip(b"12345")
        b = self.clip(b"67890")
        with patch.object(bridge, "MAX_BYTES", 5):
            self.assertEqual(self.export((a, 0, 1), (a, 1, 2)).status_code, 200)
            self.assertEqual(self.export((a, 0, 1), (b, 0, 1)).status_code, 413)

    def test_temporary_file_is_closed_on_success_and_failure(self):
        a = self.clip(b"x")
        spool = io.BytesIO()
        with patch.object(bridge.tempfile, "TemporaryFile", return_value=spool):
            self.assertEqual(self.export((a, 0, 1)).status_code, 200)
        self.assertTrue(spool.closed)
        spool = io.BytesIO()
        with patch.object(bridge.tempfile, "TemporaryFile", return_value=spool):
            with patch.object(bridge, "_copy", side_effect=OSError("disk full")):
                self.assertEqual(self.export((a, 0, 1)).status_code, 507)
        self.assertTrue(spool.closed)

    @unittest.skipUnless(importlib.util.find_spec("opentimelineio"), "Optional OTIO test runtime")
    def test_open_with_real_opentimelineio_runtime(self):
        import opentimelineio as otio

        a = self.clip(b"clip A")
        b = self.clip(b"clip B")
        response = self.export((a, 0.25, 1.5), (b, 0.5, 1), (a, 1, 2))
        with ZipFile(io.BytesIO(response.content)) as archive:
            timeline = otio.adapters.read_from_string(archive.read(bridge.PROJECT_FILE).decode())
        track = timeline.video_tracks()[0]
        self.assertEqual(timeline.duration(), otio.opentime.RationalTime(66, 24))
        self.assertEqual([clip.trimmed_range().start_time.value for clip in track], [6, 12, 24])
        self.assertEqual([clip.range_in_parent().start_time.value for clip in track], [0, 30, 42])
        self.assertEqual([clip.media_reference.target_url for clip in track],
                         [f"media/{a}.mp4", f"media/{b}.mp4", f"media/{a}.mp4"])


if __name__ == "__main__":
    unittest.main()
