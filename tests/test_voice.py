import base64, io, json, tempfile, unittest, wave
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
import httpx
from backend.app import voice
from backend.app.main import app

def sample(level=0):
    f=io.BytesIO()
    with wave.open(f,"wb") as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(24000);w.writeframes(level.to_bytes(2,"little",signed=True)*24000)
    return f.getvalue()

class VoiceTest(unittest.TestCase):
    def setUp(self):
        self.home=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(voice,"VOICE",self.home/"ref.json"))
        self.enterContext(patch.object(voice,"CONFIG",self.home/"private.json"))
        self.enterContext(patch.object(voice,"REF_CACHE",{}))
        self.enterContext(patch.object(voice,"PROFILES",self.home/"profiles"))
        self.raw=sample();self.encoded=base64.b64encode(self.raw).decode()
        self.calls=[];self.uploads=0;self.audio_refs={};self.generation_refs=[];self.generation_settings=[];self.unsafe=False;self.failed=False;self.auth=False
        original=httpx.AsyncClient
        self.enterContext(patch.object(voice.httpx,"AsyncClient",side_effect=lambda **kw: original(transport=httpx.MockTransport(self.mock),**kw)))
        self.client=self.enterContext(TestClient(app))

    def mock(self,r):
        assert r.url.host=="127.0.0.1" and r.url.port==8000
        if r.method=="DELETE": return httpx.Response(200)
        if r.method=="PUT":
            self.uploads+=1
            self.assertTrue(r.content.startswith(b"RIFF"));media_id="audio:ref"+str(self.uploads);self.audio_refs[media_id]=r.content
            return httpx.Response(200,json={"status":"done","media_id":media_id,"media_type":"audio"})
        if r.method=="GET":
            return httpx.Response(200,content=self.raw,headers={"content-type":"audio/wav"})
        body=json.loads(r.content);method=body["method"]
        self.calls.append(body)
        if self.auth:return httpx.Response(401)
        if method=="initialize":val={"serverInfo":{"name":"WanGP"},"protocolVersion":"2025-03-26"}
        elif method=="notifications/initialized":return httpx.Response(202)
        elif method=="tools/list":val={"tools":[{"name":x} for x in voice.ALLOWED]}
        else:
            tool=body["params"]["name"];args=body["params"]["arguments"];action=args.get("action")
            if tool=="wangp_generate":
                self.assertIn(args["settings"]["model_type"],("omnivoice","qwen3_tts_base"))
                self.generation_settings.append(args["settings"])
                self.assertIn(args["settings"]["audio_guide"],self.audio_refs)
                self.generation_refs.append((args["settings"]["audio_guide"],args["settings"]["alt_prompt"]))
                self.assertEqual(args["settings"]["audio_prompt_type"],"A")
                self.assertFalse(args["wait"])
                val={"job_id":"test-job"}
            elif action=="create_gallery_upload":
                val={"upload_url":"https://bad.example/x" if self.unsafe else "/wangp_api/gallery/upload/token1"}
            elif action=="get_job":val={"status":"error"} if self.failed else {"status":"done","result":{"gallery_items":[{"media_id":"audio:out123","media_type":"audio"}]}}
            elif action=="create_gallery_download":val={"download_url":"/wangp_api/files/download/a.b","media_type":"audio"}
            elif action=="cancel_job":val={"status":"interrupted"}
            elif action=="transcribe_media":val={"status":"done","text":"Bonjour"}
            else:raise AssertionError(args)
            val={"structuredContent":val}
        return httpx.Response(200,json={"jsonrpc":"2.0","id":body["id"],"result":val},headers={"mcp-session-id":"session-test"})

    def save(self):
        return self.client.post("/api/voice/reference",json={"wav":self.encoded,"transcript":"Bonjour !"})
    def test_speak_and_reference_reuse(self):
        self.assertTrue(self.client.get("/api/voice/status").json()["ready"])
        self.assertEqual(self.save().status_code,200)
        for i in range(2):
            r=self.client.post("/api/voice/speak",json={"text":"Premier essai."})
            self.assertEqual(r.status_code,200,r.text[:200]);self.assertEqual(r.content,self.raw)
        self.assertEqual(self.uploads,1)
    def test_qwen_base_optional_transcript_and_fixed_local_model(self):
        self.assertEqual(self.save().status_code,200)
        for enabled in (False,True):
            r=self.client.post("/api/voice/speak",json={"text":"Une phrase.","engine":"qwen3_tts_base","use_reference_transcript":enabled})
            self.assertEqual(r.status_code,200,r.text[:200])
        a,b=self.generation_settings
        self.assertEqual(a["model_type"],"qwen3_tts_base")
        self.assertEqual(a["model_mode"],"french")
        self.assertEqual(a["alt_prompt"],"")
        self.assertIn("Bonjour !",b["alt_prompt"])
        self.assertEqual(self.uploads,1)
        self.assertNotIn("num_inference_steps",a)
        self.assertEqual(self.client.post("/api/voice/speak",json={"text":"Test","engine":"remote"}).status_code,422)
        self.assertEqual(len(self.generation_settings),2)

    def test_transcribe(self):
        r=self.client.post("/api/voice/transcribe",json={"wav":self.encoded});self.assertEqual(r.json()["text"],"Bonjour")
    def test_guards(self):
        self.assertEqual(self.client.post("/api/voice/speak",json={"text":"T"}).status_code,422)
        self.assertEqual(self.client.post("/api/voice/reference",json={"wav":"oops","transcript":"test"}).status_code,422)
        self.assertEqual(self.client.post("/api/voice/reference",json={"wav":self.encoded,"transcript":"test"},headers={"Origin":"http://evil.example"}).status_code,403)
        self.assertEqual(self.save().status_code,200)
        self.unsafe=True
        self.assertEqual(self.client.post("/api/voice/speak",json={"text":"T"}).status_code,502)
        self.assertEqual(self.uploads,0)
    def test_auth_and_error(self):
        self.auth=True;self.assertFalse(self.client.get("/api/voice/status").json()["ready"])
        self.auth=False;self.save();self.failed=True
        self.assertEqual(self.client.post("/api/voice/speak",json={"text":"T"}).status_code,502)
        self.assertTrue(any(x.get("params",{}).get("arguments",{}).get("action")=="cancel_job" for x in self.calls))

    def test_existing_voice_and_new_profile_switch_without_overwrite(self):
        old={"wav":self.encoded,"transcript":"Ancien texte."}
        voice.VOICE.write_text(json.dumps(old))
        initial=self.client.get("/api/voice/status").json()
        self.assertEqual(initial["selected"],"legacy")
        self.assertEqual(initial["profiles"],[{"id":"legacy","name":"Voix existante"}])
        other=sample(200); encoded=base64.b64encode(other).decode()
        second=self.client.post("/api/voice/reference",json={"name":"Narratrice","wav":encoded,"transcript":"Deuxieme texte."}).json()
        new_id=second["selected"]
        self.assertEqual(len(second["profiles"]),2)
        self.assertEqual(json.loads(voice.VOICE.read_text()),old)
        self.assertEqual(self.client.post("/api/voice/reference",json={"name":"narratrice","wav":encoded,"transcript":"Duplique."}).status_code,409)
        self.assertEqual(self.client.post("/api/voice/speak",json={"text":"A","voice_id":new_id}).status_code,200)
        selected=self.client.post("/api/voice/select",json={"id":"legacy"}).json()
        self.assertEqual(selected["transcript"],old["transcript"])
        self.assertEqual(self.client.post("/api/voice/speak",json={"text":"B","voice_id":"legacy"}).status_code,200)
        self.assertEqual(self.client.post("/api/voice/speak",json={"text":"C","voice_id":new_id}).status_code,200)
        self.assertEqual(self.uploads,2)
        self.assertEqual([self.audio_refs[i] for i,t in self.generation_refs],[other,self.raw,other])
        self.assertIn("Deuxieme texte.",self.generation_refs[0][1])
        self.assertIn("Ancien texte.",self.generation_refs[1][1])
        renamed=self.client.post("/api/voice/rename",json={"id":"legacy","name":"Narrateur"}).json()
        self.assertEqual(renamed["profiles"][0]["name"],"Narrateur")
        self.assertEqual(self.client.get("/api/voice/status").json()["selected"],"legacy")
        removed=self.client.post("/api/voice/remove",json={"id":new_id}).json()
        self.assertEqual(len(removed["profiles"]),1)
        self.assertFalse(voice.profile_path(new_id).exists())
        self.assertEqual(self.client.post("/api/voice/speak",json={"text":"X","voice_id":new_id}).status_code,404)
        self.client.post("/api/voice/remove",json={"id":"legacy"})
        self.assertTrue(voice.VOICE.exists())
        self.assertEqual(self.client.get("/api/voice/status").json()["profiles"],[])
    def test_catalog_corruption_not_overwritten(self):
        voice.PROFILES.mkdir()
        (voice.PROFILES/"index.json").write_text("corrupt")
        self.assertEqual(self.save().status_code,422)
        self.assertEqual((voice.PROFILES/"index.json").read_text(),"corrupt")
