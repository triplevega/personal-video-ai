import json
import math
import shutil
import tempfile
import unittest
import wave
from array import array
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
from backend.app.main import app
from backend.app import montage_pro as mp, sound_studio as ss, preview_export as ff

@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg needed")
class SoundStudioTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        p=patch.object(mp,"ROOT",self.root)
        p.start(); self.addCleanup(p.stop)
        self.audio=self.root/"audio";self.audio.mkdir()
        self.id=uuid4()
        path=self.audio/(str(self.id)+".wav")
        with wave.open(str(path),"wb") as w:
            w.setparams((1,2,48000,0,"NONE","not compressed"))
            w.writeframes(array("h",(int(6000*math.sin(2*math.pi*220*i/48000)) for i in range(24000))).tobytes())
        (self.audio/(str(self.id)+".json")).write_text(json.dumps({"id":str(self.id),"title":"test.wav","duration":.5,"ext":"wav"}))
        self.client=TestClient(app,base_url="http://127.0.0.1:5173",client=("127.0.0.1",50000))
    def track(self,**changes):
        return {"audio_id":str(self.id),"start":.15,"in_point":0,"out_point":.5,"level":.6,**changes}
    def read(self,path):
        with wave.open(str(path),"rb") as w:
            self.assertEqual((w.getframerate(),w.getnchannels(),w.getsampwidth()),(48000,2,2))
            return array("h",w.readframes(w.getnframes()))
    def rms(self,samples,start,end,channel=0):
        xs=samples[round(start*48000)*2+channel:round(end*48000)*2:2]
        return math.sqrt(sum(x*x for x in xs)/len(xs))
    def test_mix_pitch_pan_tail_and_local_archive(self):
        with tempfile.TemporaryDirectory(dir=self.root) as d:
            base=ss.render_mix(ss.Mix(title="Essai",duration=1.6,tracks=[ss.Track(**self.track(pan=-1,pitch=2))]),shutil.which("ffmpeg"),Path(d))
            dry=self.read(base);self.assertEqual(len(dry),round(1.6*48000)*2)
            self.assertLess(self.rms(dry,0,.12),2)
            self.assertGreater(self.rms(dry,.22,.40,0),100)
            self.assertLess(self.rms(dry,.22,.40,1),2)
            self.assertLess(self.rms(dry,.8,1.2),2)
            xs=dry[round(.22*48000)*2:round(.40*48000)*2:2]
            hz=sum(x<=0<y for x,y in zip(xs,xs[1:]))/.18
            self.assertTrue(235<hz<260,hz)
        r=self.client.post("/api/sound-studio/render",json={"title":"Test cathédrale","duration":1.6,"master":.8,"tracks":[self.track(room="cathedral",wet=.9,pitch=-.5)]})
        self.assertEqual(r.status_code,200,r.text)
        data=r.json();wet=self.read(self.audio/(data["id"]+".wav"))
        self.assertGreater(self.rms(wet,.72,1.0),2)
        self.assertTrue(self.client.get("/api/montage-pro/audio/"+data["id"]).status_code==200)
        self.assertTrue((self.audio/(str(self.id)+".wav")).is_file())
    def test_loop_selected_interval_repeats_sample_exactly_until_project_end(self):
        path=self.audio/(str(self.id)+".wav")
        # Selected source .1-.3 seconds contains a tone followed by silence.
        with wave.open(str(path),"wb") as w:
            w.setparams((1,2,48000,0,"NONE","not compressed"))
            w.writeframes(array("h",(int(6000*math.sin(2*math.pi*220*i/48000)) if 4800<=i<9600 else 0 for i in range(24000))).tobytes())
        before=path.read_bytes()
        config={"title":"Boucle","duration":1.15,"master":.8,
                "tracks":[self.track(start=.1,in_point=.1,out_point=.3,loop=True,fade_out=.04)]}
        r=self.client.post("/api/sound-studio/render",json=config)
        self.assertEqual(r.status_code,200,r.text)
        pcm=self.read(self.audio/(r.json()["id"]+".wav"))
        self.assertEqual(len(pcm),round(1.15*48000)*2)
        self.assertLess(self.rms(pcm,0,.08),2)
        for t in [.1,.3,.5,.7,.9,1.1]:
            end=min(t+.035,1.145)
            self.assertGreater(self.rms(pcm,t+.01,end),30,t)
        for t in [.2,.4,.6,.8,1.0]:
            self.assertLess(self.rms(pcm,t+.02,t+.07),2,t)
        self.assertEqual(path.read_bytes(),before)
        config["tracks"][0]["loop"]=False
        r=self.client.post("/api/sound-studio/render",json=config)
        self.assertEqual(r.status_code,200,r.text)
        pcm=self.read(self.audio/(r.json()["id"]+".wav"))
        self.assertLess(self.rms(pcm,.32,.38),2)
    def test_new_rooms_and_all_effects_render(self):
        import hashlib
        seen=set()
        for room in ["studio","plate","tunnel","warehouse","darkhall","cavern"]:
            path=self.root/(room+".wav")
            ss.impulse(path,room)
            seen.add(hashlib.sha256(path.read_bytes()).hexdigest())
            with wave.open(str(path)) as w:
                self.assertAlmostEqual(w.getnframes()/w.getframerate(),ss.ROOMS[room][0])
        self.assertEqual(len(seen),6)
        dry=self.client.post("/api/sound-studio/render",json={"title":"sec","duration":2,"tracks":[self.track()]})
        self.assertEqual(dry.status_code,200,dry.text)
        original=self.read(self.audio/(dry.json()["id"]+".wav"))
        for mod in ["chorus","flanger","phaser"]:
            fx={"modulation":mod,"mod_amount":.6,"mod_rate":.8,"low_db":2,"mid_db":-3,"high_db":3,
                "drive":.4,"compress":.65,"crush":.3,"bits":8,"downsample":3,
                "delay_mix":.6,"delay_ms":180,"feedback":.5}
            r=self.client.post("/api/sound-studio/render",json={"title":mod,"duration":2,"tracks":[self.track(fx=fx,room="plate",wet=.4)]})
            self.assertEqual(r.status_code,200,mod+":"+r.text)
            pcm=self.read(self.audio/(r.json()["id"]+".wav"))
            self.assertEqual(len(pcm),2*48000*2)
            self.assertGreater(self.rms(pcm,.85,1.05),10)
            self.assertNotEqual(pcm,original)
        # Delay only: first delayed copy must be audible after the dry note stops.
        r=self.client.post("/api/sound-studio/render",json={"title":"delay","duration":2,"tracks":[self.track(fx={"delay_mix":.9,"delay_ms":700,"feedback":0})]})
        self.assertEqual(r.status_code,200,r.text)
        pcm=self.read(self.audio/(r.json()["id"]+".wav"))
        self.assertLess(self.rms(pcm,.66,.8),2)
        self.assertGreater(self.rms(pcm,.9,1.1),100)
        # Bypass preserves old audio exactly.
        r=self.client.post("/api/sound-studio/render",json={"title":"bypass","duration":2,"tracks":[self.track(fx={"enabled":False,"drive":1,"delay_mix":.9})]})
        self.assertEqual(r.status_code,200,r.text)
        self.assertEqual(self.read(self.audio/(r.json()["id"]+".wav")),original)
    def test_validation(self):
        r=self.client.post("/api/sound-studio/render",json={"title":"test","duration":301,"tracks":[self.track()]})
        self.assertEqual(r.status_code,422)
        r=self.client.post("/api/sound-studio/render",json={"title":"test","duration":1.6,"tracks":[self.track(out_point=8)]})
        self.assertEqual(r.status_code,422)
        r=self.client.post("/api/sound-studio/render",json={"title":"test","duration":1.6,"tracks":[self.track()]},headers={"Origin":"http://example.org"})
        self.assertEqual(r.status_code,403)
