from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from backend.app import comfyui, serrure, store
from backend.app.main import app


class SerrureTest(unittest.TestCase):
    def test_opt_in_and_idempotent(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        private = root / 'private'
        private.mkdir()
        self.enterContext(patch.object(serrure, 'PROJECT', private))
        self.enterContext(patch.object(comfyui, 'ARCHIVE_DIR', root / 'clips'))
        self.enterContext(patch.object(store, 'DB_PATH', root / 'jobs.sqlite3'))
        client = self.enterContext(TestClient(app))
        self.assertEqual(client.post('/api/montage/la-serrure').status_code, 404)
        for i in range(1, 6):
            (private / f'plan-{i}.mp4').write_bytes(bytes([i]))
        first = client.post('/api/montage/la-serrure')
        self.assertEqual(first.status_code, 200)
        entries = first.json()
        self.assertEqual(sum(row['duration'] for row in entries), 22)
        self.assertEqual(len(client.get('/api/montage/clips').json()), 5)
        self.assertEqual(client.post('/api/montage/la-serrure').json(), entries)
        for i,row in enumerate(entries, 1):
            self.assertEqual(client.get('/api/montage/clips/'+row['id']+'/video').content, bytes([i]))
