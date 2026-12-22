import json,unittest
from unittest.mock import patch
import httpx
from fastapi.testclient import TestClient
from backend.app import scenario as mod
from backend.app.main import app

class PunctuationTests(unittest.TestCase):
    def test_strict_words_and_technical_tokens(self):
        src="Le nombre 3,14 et l’espace-temps selon M. Dupont"
        good,ok=mod.checked_punctuation(src,"Le nombre 3,14, et L’ESPACE-TEMPS selon M. Dupont.")
        self.assertTrue(ok)
        self.assertEqual(good,"Le nombre 3,14, et l’espace-temps selon M. Dupont.")
        for bad in ["Le nombre 3.14 et l’espace-temps selon M. Dupont","Le nombre 3,14 et l’espace temps selon M. Dupont","Le nombre 3,14 et le temps selon M. Dupont","Le nombre 3,14 et l’espace-temps selon M. Dupont\nUne conclusion","Le nombre et 3,14 l’espace-temps selon M. Dupont"]:
            self.assertEqual(mod.checked_punctuation(src,bad),(src,False))
        self.assertEqual(mod.checked_punctuation("La ville dort","La ville dort."),("La ville dort.",True))
        self.assertEqual(mod.checked_punctuation("A B",""),("A B",False))

    def test_endpoint_only_local_and_fallback(self):
        calls=[];answer=["La ville, dort."];remote=[False];done_reason=["stop"]
        def handler(req):
            self.assertEqual(req.url.host,"127.0.0.1")
            if req.url.path=="/api/tags":return httpx.Response(200,json={"models":[{"name":"qwen:4b","size":3000000000}]})
            if req.url.path=="/api/show":return httpx.Response(200,json={"details":{"remote_host":"https://example.test"} if remote[0] else {}})
            body=json.loads(req.content);calls.append(body)
            return httpx.Response(200,content=json.dumps({"message":{"content":answer[0]},"done":True,"done_reason":done_reason[0]})+"\n")
        def mock_client(*a,**kw):return httpx.AsyncClient(base_url=mod.BASE,transport=httpx.MockTransport(handler))
        with patch.object(mod,"client",mock_client),TestClient(app) as c:
            payload={"model":"qwen:4b","text":"La ville dort","local_confirmed":True}
            self.assertEqual(c.post("/api/scenario/punctuate",json={**payload,"local_confirmed":False}).status_code,400)
            self.assertEqual(c.post("/api/scenario/punctuate",json=payload,headers={"Origin":"http://evil.example"}).status_code,403)
            r=c.post("/api/scenario/punctuate",json=payload);self.assertEqual(r.json(),{"text":"La ville, dort.","accepted":True})
            self.assertEqual(calls[-1]["keep_alive"],0);self.assertEqual(calls[-1]["messages"][1]["content"],payload["text"])
            answer[0]="Le village dort."
            self.assertEqual(c.post("/api/scenario/punctuate",json=payload).json(),{"text":"La ville dort","accepted":False})
            done_reason[0]="length";answer[0]="La ville dort."
            self.assertEqual(c.post("/api/scenario/punctuate",json=payload).json(),{"text":"La ville dort","accepted":False})
            remote[0]=True
            self.assertEqual(c.post("/api/scenario/punctuate",json=payload).status_code,422)
            self.assertEqual(len(calls),3)
