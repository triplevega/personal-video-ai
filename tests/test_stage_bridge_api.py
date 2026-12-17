"""HTTP boundary for the local-only Blender operations."""
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from backend.app import stage_bridge_api
from backend.app.main import app


class StageBridgeApiTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app, client=("127.0.0.1", 1337))

    def test_requires_local_client_and_json(self):
        remote = TestClient(app, client=("192.0.2.1", 1337))
        self.assertEqual(remote.get("/api/blender/check").status_code, 403)
        self.assertEqual(self.client.post("/api/blender/open", content="{}").status_code, 415)
        self.assertEqual(self.client.post("/api/blender/open", json={}, headers={"Origin": "https://example.test"}).status_code, 403)
        self.assertEqual(self.client.post("/api/blender/open", json=[]).status_code, 422)
        self.assertEqual(self.client.post("/api/blender/open", json={"body":"a"*1_000_001}).status_code, 413)

    def test_open_reports_name_and_export_downloads(self):
        with patch.object(stage_bridge_api, "open_blend", return_value="v-studio-plateau.blend") as start:
            answer=self.client.post("/api/blender/open", json={"name":"Test"}, headers={"Origin": "http://127.0.0.1:5173"})
            self.assertEqual(answer.status_code, 200)
            self.assertEqual(answer.json(), {"file": "v-studio-plateau.blend"})
            start.assert_called_once_with({"name":"Test"})
        with patch.object(stage_bridge_api, "export_blend", return_value=b"BLENDER"):
            answer=self.client.post("/api/blender/export", json={})
            self.assertEqual(answer.content,b"BLENDER")
            self.assertIn(".blend", answer.headers["Content-Disposition"])

    def test_non_success_status_preserved(self):
        unavailable = stage_bridge_api.BlenderBridgeError(503, "Installe Blender.")
        with patch.object(stage_bridge_api, "export_blend", side_effect=unavailable):
            answer=self.client.post("/api/blender/export", json={})
            self.assertEqual(answer.status_code, 503)
            self.assertEqual(answer.json()["detail"], "Installe Blender.")
