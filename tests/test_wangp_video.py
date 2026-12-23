import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import httpx
from fastapi.testclient import TestClient
from backend.app import voice, wangp_video, store, comfyui
from backend.app.main import app

PNG = b"\x89PNG\r\n\x1a\n" + b"test"
MP4 = b"\x00\x00\x00\x18ftypisom" + b"sample"

class WanGPVideoTest(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for obj, attr, value in [(wangp_video,"ROOT",self.home/"staged"),(store,"DB_PATH",self.home/"jobs.sqlite3"),
            (comfyui,"ARCHIVE_DIR",self.home/"archive"),(voice,"CONFIG",self.home/"local.json")]:
            self.enterContext(patch.object(obj,attr,value))
        self.submitted=[]; self.agents=[]; self.jobs={};self.uploads=0;self.unsafe=False
        orig=httpx.AsyncClient
        self.enterContext(patch.object(voice.httpx,"AsyncClient",side_effect=lambda **kw: orig(transport=httpx.MockTransport(self.mock),**kw)))
        self.client=self.enterContext(TestClient(app,base_url="http://127.0.0.1:5173",client=("127.0.0.1",12345)))

    def mock(self,r):
        assert r.url.host=="127.0.0.1" and r.url.port==8000
        if r.method=="DELETE": return httpx.Response(200)
        if r.method=="PUT":
            self.assertEqual(r.content,PNG);self.uploads+=1
            return httpx.Response(200,json={"media_id":"visual:ref"+str(self.uploads),"media_type":"image"})
        if r.method=="GET": return httpx.Response(200,content=MP4)
        body=json.loads(r.content);method=body["method"]
        if method=="initialize":val={"serverInfo":{"name":"WanGP"},"protocolVersion":"2025-03-26"}
        elif method=="notifications/initialized":return httpx.Response(202)
        elif method=="tools/list":val={"tools":[{"name":x} for x in voice.ALLOWED | {"wangp_validate"}]}
        else:
            tool=body["params"]["name"];args=body["params"]["arguments"];action=args.get("action")
            agent=r.headers["X-WanGP-Agent-Id"];self.agents.append(agent)
            if tool=="wangp_validate":
                val={"valid":True,"tasks":[{"availability":{"available":not getattr(self,"missing",False)}}]}
            elif tool=="wangp_generate":
                self.submitted.append(args);self.jobs[agent]="queued";val={"job_id":"test-"+agent}
            elif action=="create_gallery_upload":
                val={"upload_url":"https://bad.example/x" if self.unsafe else "/wangp_api/gallery/upload/token1"}
            elif action=="get_job":
                self.assertEqual(args["arguments"]["job_id"],"test-"+agent)
                val={"status":self.jobs[agent],"result":{"gallery_items":[{"media_id":"visual:out","media_type":"video","role":"final"}]}}
            elif action=="create_gallery_download": val={"download_url":"/wangp_api/files/download/a.b"}
            elif action=="cancel_job": self.jobs[agent]="interrupted";val={"status":"interrupted"}
            else:raise AssertionError(args)
            val={"structuredContent":val}
        return httpx.Response(200,json={"jsonrpc":"2.0","id":body["id"],"result":val})

    def upload(self):
        r=self.client.post("/api/wangp/images",content=PNG,headers={"Content-Type":"image/png"})
        self.assertEqual(r.status_code,201,r.text)
        return r.json()["name"]

    def submit(self,**params):
        r=self.client.post("/api/wangp/generate",json={"prompt":"Une cité future",**params})
        self.assertEqual(r.status_code,202,r.text)
        return r.json()["prompt_id"]

    def test_start_end_image_archive_and_restart(self):
        start,end=self.upload(),self.upload()
        job=self.submit(start_image=start,end_image=end,seed=5,duration_seconds=3)
        s=self.submitted[-1]["settings"]
        self.assertEqual((s["model_type"],s["image_prompt_type"],s["resolution"],s["video_length"],s["num_inference_steps"],s["seed"]),("ltx2_25_22B_distilled","SE","832x448",73,8,5))
        self.assertEqual((s["image_start"],s["image_end"]),("visual:ref1","visual:ref2"))
        self.assertEqual(self.client.get("/api/jobs/"+job).json()["status"],"queued")
        self.jobs[job]="done"
        self.assertEqual(self.client.get("/api/jobs/"+job).json()["status"],"completed")
        self.assertEqual(self.client.get("/api/jobs/"+job+"/video").content,MP4)
        self.assertEqual(self.client.get("/api/montage/clips").json()[0]["id"],job)
        self.assertEqual(self.client.get("/api/jobs").json()[0]["provider"],"wangp")
        # Existing Kandinsky archive and new WanGP archive work with both engines stopped.
        old="2bb2c954-f881-41bd-baa9-bd1f6c6d5113"
        store.record_job(old,"Ancien plan", "landscape",2,"fast",provider="kandinsky")
        comfyui.archive_path(old).write_bytes(MP4)
        with patch.object(voice,"connect",side_effect=AssertionError("WanGP must not be used")):
            self.assertEqual(self.client.get("/api/jobs/"+job+"/video").content,MP4)
            self.assertEqual(self.client.get("/api/jobs/"+old+"/video").content,MP4)
            self.assertEqual(self.client.get("/api/jobs/"+old).json()["status"],"completed")

    def test_cancel_only_chosen_job(self):
        a,b=self.submit(),self.submit()
        self.assertEqual(self.client.post("/api/jobs/"+a+"/cancel",json={}).json()["status"],"stopping")
        self.assertEqual(self.client.get("/api/jobs/"+a).json()["status"],"cancelled")
        self.assertEqual(self.client.get("/api/jobs/"+b).json()["status"],"queued")
        self.assertEqual(self.submitted[0]["settings"]["image_prompt_type"],"")

    def test_failed_job_terminal(self):
        job=self.submit();self.jobs[job]="error"
        self.assertEqual(self.client.get("/api/jobs/"+job).json()["status"],"failed")
        with patch.object(voice,"connect",side_effect=AssertionError("Terminal status must be durable")):
            self.assertEqual(self.client.get("/api/jobs/"+job).json()["status"],"failed")
    def test_missing_model_never_submits(self):
        self.missing=True
        self.assertFalse(self.client.get("/api/wangp/status").json()["ready"])
        self.assertEqual(self.client.post("/api/wangp/generate",json={"prompt":"test"}).status_code,409)
        self.assertEqual(self.submitted,[])

    def test_bad_image_or_transfer_not_sent(self):
        self.assertEqual(self.client.post("/api/wangp/generate",json={"prompt":"x","end_image":"a"*32+".png"}).status_code,422)
        name=self.upload();self.unsafe=True
        self.assertEqual(self.client.post("/api/wangp/generate",json={"prompt":"test","start_image":name}).status_code,502)
        self.assertEqual(self.submitted,[])
