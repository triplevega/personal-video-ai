import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from backend.app import comfyui, store, montage_pro as mp
from backend.app.main import app

@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg needed")
class MontageProTest(unittest.TestCase):
    def setUp(self):
        self.dir=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(store,"DB_PATH",self.dir/"jobs.sqlite3"))
        self.enterContext(patch.object(comfyui,"ARCHIVE_DIR",self.dir/"clips"))
        self.enterContext(patch.object(mp,"ROOT",self.dir/"montage"))
        self.client=self.enterContext(TestClient(app,base_url="http://127.0.0.1:5173",client=("127.0.0.1",50000)))
    def generate(self,name,color,freq):
        p=self.dir/name
        subprocess.run(["ffmpeg","-v","error","-y","-f","lavfi","-i",f"color={color}:s=320x180:r=24:d=2","-f","lavfi","-i",f"sine=frequency={freq}:sample_rate=48000:duration=2","-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac","-shortest",str(p)],check=True)
        r=self.client.post("/api/montage-pro/video",params={"name":name},content=p.read_bytes())
        self.assertEqual(r.status_code,201,r.text)
        return r.json()["id"]
    def test_import_mixed_transitions_and_sound(self):
        ids=[self.generate("P01.mp4","red",220),self.generate("P02.mp4","blue",330),self.generate("P03.mp4","green",440)]
        self.assertEqual(len(self.client.get("/api/montage/clips").json()),3)
        p=self.dir/"voice.wav"
        subprocess.run(["ffmpeg","-v","error","-y","-f","lavfi","-i","sine=frequency=880:sample_rate=48000:duration=2",str(p)],check=True)
        r=self.client.post("/api/montage-pro/audio",params={"name":"voice.wav"},content=p.read_bytes())
        self.assertEqual(r.status_code,201,r.text)
        aid=r.json()["id"]
        self.assertEqual(self.client.get("/api/montage-pro/audio/"+aid).status_code,200)
        body={"pieces":[{"clip_id":id,"in_point":0,"out_point":2,"transition":t,"overlap":0.5,"level":0}
            for id,t in zip(ids,["cut","dissolve","cut"])],
            "audio":[{"audio_id":aid,"start":1,"in_point":0,"out_point":1.5,"level":0.5,"fade_in":0.2,"fade_out":0.2}],"resolution":"480"}
        r=self.client.post("/api/montage-pro/render",json=body)
        self.assertEqual(r.status_code,200,r.text)
        result=r.json()
        self.assertEqual(result["duration"],5.5)
        file=mp.ROOT/"exports"/(result["id"]+".mp4")
        import json
        meta=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration:stream=codec_type","-of","json",str(file)]))
        self.assertAlmostEqual(float(meta["format"]["duration"]),5.5,delta=.1)
        self.assertEqual({x["codec_type"] for x in meta["streams"]},{"audio","video"})
        import array
        pcm=array.array("h")
        pcm.frombytes(subprocess.check_output(["ffmpeg","-v","error","-i",str(file),"-vn","-ac","1","-ar","48000","-f","s16le","-"]))
        def rms(lo,hi):
            samples=pcm[int(lo*48000):int(hi*48000)]
            return (sum(x*x for x in samples)/len(samples))**.5
        self.assertLess(rms(.2,.8),30)
        self.assertGreater(rms(1.3,2.1),100)
        self.assertLess(rms(2.8,3.3),30)
        self.assertEqual(self.client.get("/api/montage-pro/exports/"+result["id"],headers={"Range":"bytes=0-15"}).status_code,206)
        # Original source stays intact
        self.assertEqual((self.dir/"clips"/(ids[0]+".mp4")).read_bytes(),(self.dir/"P01.mp4").read_bytes())
        body["pieces"]=[{"clip_id":ids[i%3],"in_point":0,"out_point":1,"transition":t,"overlap":0.25}
                         for i,t in enumerate(["cut","cut","black","white","wipe","dissolve"])]
        r=self.client.post("/api/montage-pro/render",json=body)
        self.assertEqual(r.status_code,200,r.text)
        self.assertEqual(r.json()["duration"],5.0)
    def test_invalid_upload_and_origin(self):
        r=self.client.post("/api/montage-pro/video",params={"name":"bad.mp4"},content=b"not a video")
        self.assertEqual(r.status_code,422)
        self.assertEqual(self.client.post("/api/montage-pro/audio",params={"name":"bad.wav"},headers={"Origin":"https://elsewhere.test"},content=b"bad").status_code,403)
