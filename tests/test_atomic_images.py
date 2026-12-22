import base64
import json
import struct
import tempfile
import time
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend.app import atomic_images, stills
from backend.app.main import app


def png(w, h):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag+data))
    return (atomic_images.PNG + chunk(b"IHDR", struct.pack(">IIBBBBB", w,h,8,2,0,0,0))
            + chunk(b"IDAT", zlib.compress((b"\x00"+b"\x01\x80\xff"*w)*h)) + chunk(b"IEND", b""))


class AtomicTest(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(stills, "DB", self.home / "db"))
        self.enterContext(patch.object(stills, "ARCHIVES", self.home / "images"))
        self.enterContext(patch.object(atomic_images, "CONFIG", self.home / "atomic.json"))
        self.requests = []
        self.failure = None
        self.auth = False
        original = httpx.AsyncClient
        self.enterContext(patch.object(atomic_images.httpx, "AsyncClient", side_effect=lambda **kw: original(transport=httpx.MockTransport(self.mock), **kw)))
        self.client = self.enterContext(TestClient(app))

    def mock(self, req):
        self.requests.append(req)
        assert req.url.host=="127.0.0.1" and req.url.port==1337
        if req.url.path=="/openapi.json":
            return httpx.Response(200,json={"info":{"title":"Atomic Chat API Server Endpoints"},"paths":{"/images/generations":{"post":{}}}})
        if req.url.path=="/v1/models":
            if self.auth and req.headers.get("authorization")!="Bearer secret-local":
                return httpx.Response(401)
            return httpx.Response(200,json={"data":[]})
        if req.url.path=="/v1/images/generations":
            body=json.loads(req.content)
            assert set(body)=={"prompt","size","seed","n","response_format"}
            assert body["response_format"]=="b64_json" and body["n"]==1
            if self.failure=="not_loaded":
                return httpx.Response(503,json={"error":{"code":"model_not_loaded"}})
            w,h=map(int,body["size"].split("x"))
            meta={"job_id":"test","seed":body["seed"]}
            if self.failure=="remote":meta["provider"]="cloud"
            image=png(w,h) if self.failure!="bad_png" else b"not a png"
            return httpx.Response(200,json={"data":[{"b64_json":base64.b64encode(image).decode()}],"atomic":meta})
        return httpx.Response(404)

    def send(self, **kw):
        return self.client.post("/api/stills/generate",json={"prompt":"Une gare", "model":"atomic-local","seed":123,**kw})

    def wait(self, job):
        for _ in range(50):
            res=self.client.get("/api/stills/jobs/"+job).json()
            if res["state"]!="queued":return res
            time.sleep(.02)
        self.fail("job stayed queued")

    def test_api_probe_and_generation_returns_local_archive(self):
        self.assertTrue(self.client.get("/api/stills/atomic-status").json()["ready"])
        res=self.send(image_format="portrait",quality="detail",look="noir")
        self.assertEqual(res.status_code,202)
        end=self.wait(res.json()["id"])
        self.assertEqual(end["state"],"ready")
        self.assertEqual(end["model"],"atomic-local")
        self.assertEqual(self.client.get(end["image_url"]).content,png(512,896))
        body=json.loads(next(r for r in self.requests if r.url.path=="/v1/images/generations").content)
        self.assertEqual(body["size"],"512x896")
        self.assertEqual(body["seed"],123)
        self.assertIn("Une gare",body["prompt"])
        self.assertEqual(len([r for r in self.requests if r.url.path=="/v1/images/generations"]),1)

    def test_reference_rejected_and_no_request(self):
        for refs in ({"reference":"ref-"+"a"*64+".png"},
                     {"extra_references":[{"source":"ref-"+"a"*64+".png","role":"character"}]}):
            self.assertEqual(self.send(**refs).status_code,422)
        self.assertEqual(self.requests,[])

    def test_failure_messages_and_no_remote_archive(self):
        for mode,fragment in (("not_loaded","Charge un modèle"),("remote","ne confirme pas"),("bad_png","PNG local valide")):
            self.failure=mode
            res=self.send()
            self.assertEqual(res.status_code,202)
            end=self.wait(res.json()["id"])
            self.assertEqual(end["state"],"failed")
            self.assertIn(fragment,end["error"])
            self.assertIsNone(end["image_url"])

    def test_key_is_local_only(self):
        self.auth=True
        status=self.client.get("/api/stills/atomic-status").json()
        self.assertFalse(status["ready"])
        atomic_images.CONFIG.write_text('{"api_key":"secret-local"}')
        status=self.client.get("/api/stills/atomic-status").json()
        self.assertTrue(status["ready"])
        self.assertNotIn("secret-local",json.dumps(status))
