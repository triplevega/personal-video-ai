import base64
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import comfyui, minimax, store
from backend.app.main import app

ORIGIN = "http://127.0.0.1:5173"
KEY = "test-key-not-real-000"
HEADERS = {"Origin":ORIGIN,"X-VStudio-MiniMax-Key":KEY}
CDN = "https://video-product.cdn.minimax.io/inference_output/test.mp4?signature=test"
MP4 = bytes.fromhex("00000018667479706d703432000000006d70343269736f6d")


class MiniMaxTest(unittest.TestCase):
    def setUp(self):
        directory = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(store,"DB_PATH",directory/"jobs.sqlite3"))
        self.enterContext(patch.object(comfyui,"ARCHIVE_DIR",directory/"clips"))
        self.provider=self.enterContext(patch.object(minimax,"provider_request",new_callable=AsyncMock))
        self.client=self.enterContext(TestClient(app,base_url=ORIGIN,client=("127.0.0.1",50000)))
        self.options={"job_id":str(uuid4()),"model":"MiniMax-H3-Lite","prompt":"A flashlight flickers.",
                      "resolution":"480P","duration":4,"ratio":"16:9","audio":False,"confirmed":True}

    def queue(self):
        self.provider.return_value=httpx.Response(200,json={"task_id":"424010985738629"},request=httpx.Request("POST",minimax.API))
        return self.client.post("/api/minimax/tasks",headers=HEADERS,json=self.options)

    def test_no_external_action_from_operations_without_consent(self):
        for changes in ({"confirmed":False},{"confirmed":1},{"model":"MiniMax-H3","resolution":"480P"},
                        {"duration":2},{"first_frame":"https://unrelated.test/file.jpg"},{"resolution":"2K"}):
            self.assertEqual(self.client.post("/api/minimax/tasks",headers=HEADERS,json={**self.options,**changes}).status_code,422)
        self.assertEqual(self.client.post("/api/minimax/tasks",headers={"Origin":"http://127.0.0.1:8000","X-VStudio-MiniMax-Key":KEY},json=self.options).status_code,403)
        self.assertEqual(self.client.post("/api/minimax/tasks",headers={"Origin":"https://other.example","X-VStudio-MiniMax-Key":KEY},json=self.options).status_code,403)
        self.assertEqual(self.client.post("/api/minimax/tasks",json=self.options).status_code,401)
        self.assertEqual(self.client.get("/api/minimax/tasks").json(),[])
        self.assertEqual(self.client.get("/api/health").status_code,200)
        self.provider.assert_not_awaited()

    def test_text_to_video_persists_id_but_no_key_and_no_duplicate_post(self):
        result=self.queue()
        self.assertEqual(result.status_code,202)
        self.assertEqual(result.json()["status"],"queued")
        self.assertEqual(result.json()["remote_id"],"424010985738629")
        payload=self.provider.await_args.kwargs["payload"]
        self.assertEqual(payload,{"model":"MiniMax-H3-Lite","content":[{"type":"text","text":"A flashlight flickers."}],
                                  "duration":4,"resolution":"480P","ratio":"16:9","generate_audio":False})
        self.assertEqual(self.client.post("/api/minimax/tasks",headers=HEADERS,json=self.options).json(),result.json())
        self.provider.assert_awaited_once()
        self.assertNotIn(KEY,self.client.get("/api/minimax/tasks").text)
        self.assertNotIn(KEY.encode(),store.DB_PATH.with_name("minimax.sqlite3").read_bytes())

    def test_first_frame_is_adaptive_only_and_credential_never_reaches_cdn(self):
        fake=b"\xff\xd8\xffimage\xff\xd9"
        frame="data:image/jpeg;base64,"+base64.b64encode(fake).decode()
        self.options.update(first_frame=frame,model="MiniMax-H3",resolution="2K")
        self.assertEqual(self.queue().status_code,202)
        sent=self.provider.await_args.kwargs["payload"]
        self.assertEqual(sent["ratio"],"adaptive")
        self.assertEqual(sent["content"][1],{"type":"image_url","image_url":{"url":frame},"role":"first_frame"})
        call=httpx.Request("GET",minimax.API)
        self.provider.return_value=httpx.Response(200,json={"task":{"id":"424010985738629","status":"succeeded","ratio":"3:4",
                       "content":{"url":CDN}}},request=call)
        requests=[]
        def download(req):
            requests.append(req)
            return httpx.Response(200,headers={"content-type":"video/mp4"},content=MP4)
        real=httpx.AsyncClient
        with patch.object(minimax.httpx,"AsyncClient",side_effect=lambda **kw:real(transport=httpx.MockTransport(download),**kw)):
            saved=self.client.post(f"/api/minimax/tasks/{self.options['job_id']}/sync",headers=HEADERS)
        self.assertEqual(saved.status_code,200,saved.text)
        self.assertEqual(saved.json()["status"],"archived")
        self.assertEqual(str(requests[0].url),CDN)
        self.assertIsNone(requests[0].headers.get("authorization"))
        self.assertNotIn(CDN,saved.text)
        self.assertEqual(self.client.get(saved.json()["video_url"]).content,MP4)
        self.assertEqual(self.client.get("/api/jobs").json()[0]["provider"],"minimax")
        self.assertEqual(self.client.get("/api/jobs").json()[0]["video_format"],"portrait")
        self.assertEqual(self.client.get("/api/montage/clips").json()[0]["id"],self.options["job_id"])
        self.assertEqual(self.client.get(f"/api/montage/clips/{self.options['job_id']}/video").content,MP4)
        self.assertEqual(self.client.post(f"/api/minimax/tasks/{self.options['job_id']}/sync",headers=HEADERS).json()["status"],"archived")
        self.assertEqual(self.provider.await_count,2)

    def test_unconfirmed_network_error_is_durable_and_not_retried(self):
        self.provider.side_effect=httpx.ReadTimeout("simulated upstream uncertainty")
        path="/api/minimax/tasks"
        result=self.client.post(path,headers=HEADERS,json=self.options).json()
        self.assertEqual(result["status"],"unknown")
        self.assertIn("avant de relancer",result["note"])
        self.assertEqual(self.client.post(path,headers=HEADERS,json=self.options).json(),result)
        self.provider.assert_awaited_once()

    def test_rejects_unexpected_cdn_host_and_redirect_without_saving(self):
        self.queue()
        path=f"/api/minimax/tasks/{self.options['job_id']}/sync"
        self.provider.return_value=httpx.Response(200,json={"task":{"id":"424010985738629","status":"succeeded",
                         "content":{"url":"https://video-product.cdn.minimax.io.unrelated.test/clip.mp4"}}})
        self.assertEqual(self.client.post(path,headers=HEADERS).status_code,502)
        self.provider.return_value=httpx.Response(200,json={"task":{"id":"424010985738629","status":"succeeded","content":{"url":CDN}}})
        requests=[]
        def redirect(req):
            requests.append(str(req.url))
            return httpx.Response(302,headers={"location":"http://127.0.0.1/secret"})
        real=httpx.AsyncClient
        with patch.object(minimax.httpx,"AsyncClient",side_effect=lambda **kw:real(transport=httpx.MockTransport(redirect),**kw)):
            self.assertEqual(self.client.post(path,headers=HEADERS).status_code,502)
        self.assertEqual(requests,[CDN])
        self.assertEqual(self.client.get("/api/montage/clips").json(),[])

    def test_migrates_existing_wan_history_as_local_engine(self):
        with sqlite3.connect(store.DB_PATH) as c:
            c.execute("CREATE TABLE jobs (id TEXT PRIMARY KEY,prompt TEXT NOT NULL,created_at TEXT NOT NULL)")
            c.execute("INSERT INTO jobs VALUES (?,?,?)",("prior","Old scene","2026-01-01"))
        self.assertEqual(self.client.get("/api/jobs").json()[0]["provider"],"wan")
