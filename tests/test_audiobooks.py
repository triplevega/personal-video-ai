import io,struct,tempfile,unittest,wave
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from backend.app import audiobooks as mod
from backend.app.main import app

def wav(samples,rate=24000):
    b=io.BytesIO()
    with wave.open(b,'wb') as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(rate)
        w.writeframes(struct.pack('<'+'h'*len(samples),*samples))
    return b.getvalue()

class AudioBookTests(unittest.TestCase):
    def setUp(self):
        self.home=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(mod,"ROOT",self.home))
        self.enterContext(patch.object(mod,"ACTIVE",{}))
        self.enterContext(patch.object(mod,"RESERVE",0))
        self.client=self.enterContext(TestClient(app))
        self.base="/api/voice/audiobooks"
    def start(self):
        return self.client.post(self.base+"/start",json={"title":"Test / livre","pages":2}).json()["id"]
    def append(self,id,index,data):
        return self.client.post(f"{self.base}/{id}/append?index={index}",content=data,headers={"Content-Type":"audio/wav"})
    def test_contiguous_pcm_and_download_range(self):
        id=self.start();a=[1000,0,0,2000];b=[-500,0,3000]
        self.assertEqual(self.append(id,0,wav(a)).status_code,200)
        self.assertEqual(self.append(id,0,wav(a)).status_code,409)
        self.assertEqual(self.append(id,2,wav(b)).status_code,409)
        self.assertEqual(self.append(id,1,wav(b)).status_code,200)
        self.assertEqual(self.client.get(self.base).json()["books"],[])
        done=self.client.post(f"{self.base}/{id}/finish");self.assertEqual(done.status_code,200,done.text)
        self.assertEqual(done.json()["bytes"],44+2*(len(a)+len(b)))
        r=self.client.get(f"{self.base}/{id}/audio")
        with wave.open(io.BytesIO(r.content),'rb') as w:
            self.assertEqual(w.getnframes(),len(a)+len(b));self.assertEqual(list(struct.unpack('<'+'h'*(len(a)+len(b)),w.readframes(w.getnframes()))),a+b)
        r=self.client.get(f"{self.base}/{id}/audio",headers={"Range":"bytes=44-47"})
        self.assertEqual(r.status_code,206);self.assertEqual(r.content,struct.pack('<hh',1000,0))
        self.assertIn("attachment",self.client.get(f"{self.base}/{id}/audio?download=true").headers["content-disposition"])
        mod.ACTIVE.clear()
        self.assertEqual(self.client.get(self.base).json()["books"][0]["id"],id)
        self.assertEqual(self.client.post(f"{self.base}/{id}/cancel").status_code,200)
        self.assertTrue(mod.wav_for(id).exists())
        self.assertEqual(self.client.post(f"{self.base}/{id}/remove").status_code,200)
        self.assertFalse(mod.wav_for(id).exists())
    def test_cancel_and_validation(self):
        id=self.start()
        self.assertEqual(self.append(id,0,b"not wave").status_code,422)
        self.assertEqual(self.append(id,0,wav([1,2],16000)).status_code,422)
        self.assertEqual(self.append(id,0,wav([1,2])).status_code,200)
        self.assertEqual(self.client.post(f"{self.base}/{id}/cancel").status_code,200)
        self.assertFalse(mod.temp_for(id).exists())
        self.assertEqual(self.client.get(self.base).json()["books"],[])
        self.assertEqual(self.client.get(f"{self.base}/invalid/audio").status_code,404)
        self.assertEqual(self.client.post(self.base+"/start",json={"title":"X","pages":1},headers={"Origin":"http://not-local.example"}).status_code,403)
