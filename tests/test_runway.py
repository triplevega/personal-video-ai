import base64
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import comfyui, runway, store
from backend.app.main import app


class RunwayTest(unittest.TestCase):
    def setUp(self):
        path = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(store, "DB_PATH", path / "jobs.sqlite3"))
        self.enterContext(patch.object(comfyui, "ARCHIVE_DIR", path / "clips"))
        self.enterContext(patch.object(runway, "_session_key", None))
        for name in ("_next_poll", "_cached_status", "_submitted"):
            self.enterContext(patch.object(runway, name, {}))
        self.enterContext(patch.dict(os.environ, {"RUNWAYML_API_SECRET": ""}))
        self.calls = []
        self.task = str(uuid4())
        self.mp4 = b"\x00\x00\x00\x18ftypisomfake-clip"
        original = httpx.AsyncClient
        self.enterContext(patch.object(runway.httpx, "AsyncClient", side_effect=lambda **kw: original(transport=httpx.MockTransport(self.vendor), **kw)))
        self.client = TestClient(app, base_url="http://127.0.0.1:5174", client=("127.0.0.1", 5123))
        self.image = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\nexample").decode()
        self.body = {"model":"seedance2_6", "resolution":"1080p", "video_format":"landscape", "duration_seconds":4,
                     "prompt":"Un travelling lent dans le couloir", "confirmed_credits":288, "request_id":str(uuid4())}

    def vendor(self, request):
        self.calls.append(request)
        if request.url.host == "dnznrvs05pmza.cloudfront.net":
            self.assertNotIn("authorization", request.headers)
            return httpx.Response(200, content=self.mp4)
        self.assertEqual(request.url.host, "api.dev.runwayml.com")
        self.assertEqual(request.headers["x-runway-version"], "2024-11-06")
        self.assertEqual(request.headers["authorization"], "Bearer rw_test_local_value")
        if request.method == 'POST':
            return httpx.Response(202,json={"id":self.task})
        return httpx.Response(200,json={"status":"SUCCEEDED","output":["https://dnznrvs05pmza.cloudfront.net/clip.mp4?signed=1"]})

    def key(self):
        res=self.client.post('/api/runway/session',json={"key":"rw_test_local_value"})
        self.assertEqual(res.json(),{"configured":True,"memory_only":True})
        self.assertNotIn("rw_test_local_value",res.text)
        self.assertEqual(self.calls,[])

    def test_explicit_cost_and_local_credential(self):
        self.assertEqual(self.client.post('/api/runway/generate',json=self.body).status_code,503)
        self.key()
        wrong={**self.body,"confirmed_credits":1}
        self.assertEqual(self.client.post('/api/runway/generate',json=wrong).status_code,409)
        self.assertEqual(self.client.post('/api/runway/generate',json=self.body,headers={"origin":"https://outside.example"}).status_code,403)
        self.assertEqual(self.calls,[])

    def test_seedance_two_frames_one_submission_and_offline_archive(self):
        import json
        self.key()
        body={**self.body,"first":self.image,"last":self.image}
        response=self.client.post('/api/runway/generate',json=body)
        self.assertEqual(response.status_code,202)
        self.assertEqual(response.json()["prompt_id"],self.task)
        self.assertEqual(self.client.post('/api/runway/generate',json=body).status_code,202)
        self.assertEqual(len(self.calls),1)
        self.assertEqual(self.calls[0].url.path,"/v1/image_to_video")
        payload=json.loads(self.calls[0].content)
        self.assertEqual(payload["ratio"],"1920:1080")
        self.assertEqual([x["position"] for x in payload["promptImage"]],["first","last"])
        self.assertEqual(payload["audio"],False)
        self.assertEqual(self.client.get('/api/jobs/'+self.task).json()["status"],"completed")
        self.assertEqual(self.client.delete('/api/runway/session',headers={"content-type":"application/json"}).status_code,200)
        result=self.client.get(f'/api/montage/clips/{self.task}/video')
        self.assertEqual(result.content,self.mp4)
        self.assertEqual(len(self.calls),3)

    def test_gen45_text_constraints(self):
        self.key()
        body={**self.body,"model":"gen4.5","resolution":"720p","confirmed_credits":48}
        self.assertEqual(self.client.post('/api/runway/generate',json={**body,"video_format":"square"}).status_code,422)
        self.assertEqual(self.client.post('/api/runway/generate',json={**body,"first":self.image,"last":self.image}).status_code,422)
        self.assertEqual(self.calls,[])
        self.assertEqual(self.client.post('/api/runway/generate',json=body).status_code,202)
        self.assertEqual(self.calls[0].url.path,"/v1/text_to_video")

    def test_arbitrary_task_ids_and_download_destinations_are_rejected(self):
        self.key()
        self.assertEqual(self.client.get('/api/jobs/'+str(uuid4())).status_code,503)
        self.assertEqual(self.calls,[])
        for url in ('http://127.0.0.1/out','https://relay.example/out','https://dnznrvs05pmza.cloudfront.net:444/out','https://x@fake.runway.com/out'):
            with self.assertRaises(ValueError):
                runway.safe_asset(url)
