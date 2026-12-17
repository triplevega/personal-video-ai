import hashlib
import json
import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import casting, design
from backend.app.main import app

SOURCE = "ref-" + "0"*64 + ".png"
MASTER = "ref-" + "1"*64 + ".png"
GUIDE = "ref-" + "2"*64 + ".png"
DATA = design.PNG + b"\x00\x00\x00\x0dIHDR" + (128).to_bytes(4,"big") + (96).to_bytes(4,"big") + b"\x08\x02\x00\x00\x00" + b"\x00"*4


class DesignTest(unittest.TestCase):
    def setUp(self):
        self.job = str(uuid4())
        self.prefix = "v-studio-design"
        self.path_calls = []
        self.graph = None
        self.output = {"filename":"design_00001_.png", "subfolder":self.prefix, "type":"output"}
        self.enterContext(patch.object(casting,"load_settings",return_value={"comfyui_url":"http://localhost:8188"}))
        original = httpx.AsyncClient
        self.enterContext(patch.object(design.httpx,"AsyncClient",side_effect=lambda **kw: original(transport=httpx.MockTransport(self.mock),**kw)))
        self.client = self.enterContext(TestClient(app))

    def mock(self, request):
        self.path_calls.append(str(request.url))
        if request.url.path == "/upload/image":
            name = "ref-"+hashlib.sha256(DATA).hexdigest()+".png"
            self.assertIn(name.encode(), request.content)
            self.assertIn(DATA, request.content)
            self.assertIn(b"v-studio-design", request.content)
            return httpx.Response(200,json={"name":name,"subfolder":self.prefix,"type":"input"})
        if request.url.path == "/prompt":
            self.graph=json.loads(request.content)["prompt"]
            return httpx.Response(200,json={"prompt_id":self.job})
        if request.url.path == f"/history/{self.job}":
            return httpx.Response(200,json={self.job:{"status":{"status_str":"success"},"outputs":{"90":{"images":[self.output]}}}})
        if request.url.path == "/view":
            self.assertEqual(request.url.params["subfolder"],self.prefix)
            return httpx.Response(200,content=DATA)
        return httpx.Response(404)

    def test_reference_upload_is_normalized_and_rejects_bad_inputs(self):
        result=self.client.post('/api/design/references',content=DATA,headers={"content-type":"image/png"})
        self.assertEqual(result.status_code,201)
        self.assertEqual(result.json()["name"],"ref-"+hashlib.sha256(DATA).hexdigest()+".png")
        self.assertEqual(self.client.post('/api/design/references',content=DATA).status_code,415)
        self.assertEqual(self.client.post('/api/design/references',content=b'<svg/>',headers={"content-type":"image/png"}).status_code,415)
        huge=DATA[:16]+(99999).to_bytes(4,"big")+DATA[20:]
        self.assertEqual(self.client.post('/api/design/references',content=huge,headers={"content-type":"image/png"}).status_code,422)

    def test_initial_proposal_is_not_a_casting_or_wan_job(self):
        response=self.client.post('/api/design/generate',json={"source":SOURCE,"extra":GUIDE,"proposal":2,"notes":"Une épaulette gauche","seed":44})
        self.assertEqual(response.status_code,202)
        graph=self.graph
        self.assertEqual(graph["100"]["inputs"]["image"],self.prefix+"/"+SOURCE)
        self.assertEqual(graph["104"]["inputs"]["image"],self.prefix+"/"+GUIDE)
        self.assertEqual(graph["106"]["inputs"]["conditioning"],["102",0])
        self.assertEqual(graph["90"]["inputs"]["filename_prefix"],self.prefix+"/design")
        self.assertIn("Une épaulette gauche",graph["4"]["inputs"]["text"])
        self.assertIn("natural wear",graph["4"]["inputs"]["text"])

    def test_angle_anchors_original_and_master_before_pose_guide(self):
        response=self.client.post('/api/design/generate',json={"source":SOURCE,"master":MASTER,"angle_guide":GUIDE,
             "angle":"rear","mood":"window","seed":97})
        self.assertEqual(response.status_code,202)
        graph=self.graph
        self.assertEqual(graph["100"]["inputs"]["image"],self.prefix+"/"+SOURCE)
        self.assertEqual(graph["104"]["inputs"]["image"],self.prefix+"/"+MASTER)
        self.assertEqual(graph["108"]["inputs"]["image"],self.prefix+"/"+GUIDE)
        self.assertEqual(graph["110"]["inputs"]["conditioning"],["106",0])
        self.assertEqual(graph["111"]["inputs"]["conditioning"],["107",0])
        self.assertEqual(graph["10"]["inputs"]["positive"],["110",0])
        self.assertEqual(graph["10"]["inputs"]["negative"],["111",0])
        self.assertEqual(graph["6"]["inputs"]["height"],768)
        self.assertEqual(graph["9"]["inputs"]["height"],768)
        self.assertIn("Back view",graph["4"]["inputs"]["text"])

    def test_photo_view_keeps_primary_and_optional_same_identity_references(self):
        for extra in ([], [MASTER, GUIDE]):
            with self.subTest(extra=extra):
                response=self.client.post('/api/design/generate',json={
                    "mode":"photo","source":SOURCE,"identity_refs":extra,"angle":"full","seed":32,
                    "notes":"freckles and left eyebrow notch","mood":"window",
                })
                self.assertEqual(response.status_code,202)
                graph=self.graph
                self.assertEqual(graph["100"]["inputs"]["image"],self.prefix+"/"+SOURCE)
                self.assertEqual(graph["6"]["inputs"]["height"],768)
                content=graph["4"]["inputs"]["text"]
                self.assertIn("primary facial identity",content)
                self.assertIn("freckles and left eyebrow notch",content)
                self.assertIn("Full-body",content)
                self.assertNotIn("drawing",content.lower())
                if extra:
                    self.assertEqual(graph["104"]["inputs"]["image"],self.prefix+"/"+MASTER)
                    self.assertEqual(graph["108"]["inputs"]["image"],self.prefix+"/"+GUIDE)
                    self.assertEqual(graph["10"]["inputs"]["positive"],["110",0])
                    self.assertIn("Do not average faces",content)
                else:
                    self.assertNotIn("104",graph)
                    self.assertEqual(graph["10"]["inputs"]["positive"],["102",0])

    def test_photo_cannot_queue_mixed_ambiguous_or_duplicate_references(self):
        common={"mode":"photo","source":SOURCE,"seed":44,"angle":"front"}
        for changes in ({"angle":None},{"master":MASTER},{"identity_refs":[SOURCE]},
                        {"identity_refs":[MASTER,MASTER]},{"identity_refs":[MASTER,GUIDE,GUIDE]},
                        {"identity_refs":["../file.png"]},{"extra":GUIDE},{"mode":"drawing","angle":None,"identity_refs":[GUIDE]}):
            with self.subTest(changes=changes):
                self.assertEqual(self.client.post('/api/design/generate',json={**common,**changes}).status_code,422)
        self.assertIsNone(self.graph)

    def test_no_angle_without_master_or_paths_outside_design(self):
        for body in ({"source":SOURCE,"angle":"left"},{"source":"../portrait.png"},{"source":SOURCE,"master":SOURCE,"angle":"left"}):
            self.assertEqual(self.client.post('/api/design/generate',json={**body,"seed":1}).status_code,422)
        self.assertIsNone(self.graph)

    def test_results_are_limited_to_design_folder_and_local_engine(self):
        state=self.client.get(f'/api/design/jobs/{self.job}')
        self.assertEqual(state.json()["status"],"ready")
        self.assertEqual(self.client.get(state.json()["image_url"]).content,DATA)
        self.output["subfolder"]="different-job"
        self.assertEqual(self.client.get(state.json()["image_url"]).status_code,404)
        self.assertTrue(all(call.startswith("http://127.0.0.1:8188/") for call in self.path_calls))
        with patch.object(casting,"load_settings",return_value={"comfyui_url":"https://example.com"}):
            self.assertEqual(self.client.post('/api/design/generate',json={"source":SOURCE,"seed":1}).status_code,503)
