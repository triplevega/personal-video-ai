import json
import unittest
from unittest.mock import patch
import httpx
from fastapi.testclient import TestClient
from backend.app import scenario as mod
from backend.app.main import app

class OllamaChatTests(unittest.TestCase):
    def body(self,**changes):
        return {"model":"local-heretic:8b","messages":[{"role":"user","content":"Bonjour"},{"role":"assistant","content":"Bonjour !"},{"role":"user","content":"Continue"}],"context":"Notes du scénario","local_confirmed":True,**changes}
    def test_confirmation_origin_and_roles(self):
        with TestClient(app) as c:
            self.assertEqual(c.post("/api/scenario/chat",json=self.body(local_confirmed=False)).status_code,400)
            self.assertEqual(c.post("/api/scenario/chat",json=self.body(),headers={"origin":"http://outside.test"}).status_code,403)
            self.assertEqual(c.post("/api/scenario/chat",json=self.body(messages=[{"role":"system","content":"x"}])).status_code,422)
            self.assertEqual(c.post("/api/scenario/chat",json=self.body(messages=[{"role":"assistant","content":"x"}])).status_code,422)
    def test_stays_local_streams_all_turns_and_requests_unload(self):
        calls=[]
        def handler(req):
            self.assertEqual(req.url.host,"127.0.0.1")
            calls.append(req.url.path)
            if req.url.path=="/api/tags":return httpx.Response(200,json={"models":[{"name":"local-heretic:8b","size":5000000000}]})
            if req.url.path=="/api/show":return httpx.Response(200,json={"details":{}})
            payload=json.loads(req.content)
            self.assertTrue(payload["stream"]);self.assertEqual(payload["keep_alive"],0);self.assertEqual(payload["model"],"local-heretic:8b")
            self.assertEqual(payload["messages"][1:],self.body()["messages"])
            self.assertIn("Notes du scénario",payload["messages"][0]["content"])
            self.assertNotIn("tools",payload)
            return httpx.Response(200,text='{"message":{"thinking":"hidden","content":"Première "},"done":false}\n{"message":{"content":"réponse"},"done":false}\n{"message":{"content":""},"done":true}\n')
        def mock_client(*a,**kw):return httpx.AsyncClient(base_url=mod.BASE,transport=httpx.MockTransport(handler))
        with patch.object(mod,"client",mock_client),TestClient(app) as c:
            r=c.post("/api/scenario/chat",json=self.body())
        self.assertEqual(r.status_code,200)
        events=[json.loads(line) for line in r.text.splitlines()]
        self.assertEqual(events,[{"type":"delta","text":"Première "},{"type":"delta","text":"réponse"},{"type":"done","limited":False}])
        self.assertEqual(calls,["/api/tags","/api/show","/api/chat"])
    def test_remote_alias_rejected_after_show(self):
        calls=[]
        def handler(req):
            calls.append(req.url.path)
            if req.url.path=="/api/tags":return httpx.Response(200,json={"models":[{"name":"local-heretic:8b","size":5000000000}]})
            if req.url.path=="/api/show":return httpx.Response(200,json={"details":{"remote_host":"https://example.com"}})
            raise AssertionError("Remote called")
        def mock_client(*a,**kw):return httpx.AsyncClient(base_url=mod.BASE,transport=httpx.MockTransport(handler))
        with patch.object(mod,"client",mock_client),TestClient(app) as c:
            r=c.post("/api/scenario/chat",json=self.body())
        self.assertEqual(json.loads(r.text)["type"],"error")
        self.assertEqual(calls,["/api/tags","/api/show"])
