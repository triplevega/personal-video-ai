import unittest
from unittest.mock import patch
import httpx
from fastapi.testclient import TestClient
from backend.app import scenario as mod
from backend.app.main import app

class ScenarioTests(unittest.TestCase):
    def test_only_local_models(self):
        data={"models":[{"name":"qwen3:8b","size":5000000000},{"name":"qwen:cloud","size":20},
                        {"name":"alias","size":5000000000,"remote_host":"https://somewhere"},{"name":"stub","size":1}]}
        self.assertEqual(mod.local_models(data),[{"name":"qwen3:8b","size":5000000000}])
    def test_writing_requires_local_confirmation(self):
        with TestClient(app) as c:
            r=c.post("/api/scenario/write",json={"model":"qwen3:8b","mode":"synopsis","title":"Test","genre":"SF","duration":"2 min","concept":"Une visite."})
            self.assertEqual(r.status_code,400)
    def test_loopback_model_dialogue_and_unload(self):
        import json
        calls=[]
        def handler(req):
            calls.append(req.url.path)
            self.assertEqual(req.url.host,"127.0.0.1")
            if req.url.path=="/api/tags":return httpx.Response(200,json={"models":[{"name":"qwen3:8b","size":5000000000}]})
            if req.url.path=="/api/show":return httpx.Response(200,json={"details":{}})
            payload=json.loads(req.content)
            self.assertEqual(payload["keep_alive"],0);self.assertEqual(payload["model"],"qwen3:8b");self.assertFalse(payload["stream"])
            self.assertIn("Une visite.",payload["messages"][1]["content"])
            return httpx.Response(200,json={"message":{"content":"Un visiteur découvre un lieu."}})
        def mock_client(*a,**kw):
            return httpx.AsyncClient(base_url=mod.BASE,transport=httpx.MockTransport(handler))
        with patch.object(mod,"client",mock_client),TestClient(app) as c:
            r=c.post("/api/scenario/write",json={"model":"qwen3:8b","mode":"synopsis","title":"Test","genre":"SF","duration":"2 min","concept":"Une visite.","local_confirmed":True})
            self.assertEqual(r.status_code,200);self.assertEqual(r.json()["text"],"Un visiteur découvre un lieu.")
        self.assertEqual(calls,["/api/tags","/api/show","/api/chat"])
