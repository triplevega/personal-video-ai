import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import casting
from backend.app.main import app


class CastingTest(unittest.TestCase):
    def setUp(self):
        self.master = uuid4()
        self.variant = uuid4()
        self.last = None
        self.path_calls = []
        self.master_output = {"filename":"portrait_00001_.png", "subfolder":"v-studio-casting", "type":"output"}
        self.enterContext(patch.object(casting, "load_settings", return_value={"comfyui_url":"http://localhost:8188"}))
        original = httpx.AsyncClient
        self.enterContext(patch.object(casting.httpx,"AsyncClient",side_effect=lambda **kw: original(transport=httpx.MockTransport(self.mock),**kw)))
        self.client = self.enterContext(TestClient(app))

    def mock(self, request):
        self.path_calls.append(str(request.url))
        if request.url.path == f"/history/{self.master}":
            return httpx.Response(200,json={str(self.master):{"status":{"status_str":"success"},"outputs":{"90":{"images":[self.master_output]}}}})
        if request.url.path == "/prompt":
            import json
            self.last=json.loads(request.content)["prompt"]
            return httpx.Response(200,json={"prompt_id":str(self.variant)})
        if request.url.path=="/view":
            return httpx.Response(200,content=b"\x89PNG\r\n\x1a\nexample")
        return httpx.Response(200,json={})

    def test_portrait_graph_and_output(self):
        response=self.client.post('/api/casting/generate',json={"prompt":"Portrait réaliste d’un personnage fictif","seed":44})
        self.assertEqual(response.json(),{"job_id":str(self.variant)})
        self.assertEqual(self.last["9"]["inputs"],{"width":512,"height":640,"steps":4})
        self.assertNotIn("13",self.last)
        self.assertEqual(self.last["1"]["inputs"]["unet_name"],casting.MODEL)
        self.assertIn("v-studio-casting",self.last["90"]["inputs"]["filename_prefix"])
        assert all(url.startswith('http://127.0.0.1:8188') for url in self.path_calls)

    def test_variation_reuses_valid_master_as_reference_latent(self):
        response=self.client.post('/api/casting/generate',json={"prompt":"Tourne le visage de trois-quarts","seed":15,"reference_job":str(self.master)})
        self.assertEqual(response.status_code,202)
        self.assertEqual(self.last["13"]["inputs"]["image"],"v-studio-casting/portrait_00001_.png [output]")
        self.assertEqual(self.last["10"]["inputs"]["positive"],["15",0])
        self.assertEqual(self.last["10"]["inputs"]["negative"],["16",0])

    def test_photo_quality_keeps_distilled_sampler_and_reference(self):
        response = self.client.post('/api/casting/generate', json={
            "prompt": "Photo en pied, avec le même visage", "seed": 15,
            "reference_job": str(self.master), "quality": "photo",
        })
        self.assertEqual(response.status_code, 202)
        self.assertEqual(self.last["9"]["inputs"], {"width": 768, "height": 1024, "steps": 4})
        self.assertEqual(self.last["6"]["inputs"], {"width": 768, "height": 1024, "batch_size": 1})
        self.assertEqual(self.last["13"]["inputs"]["image"], "v-studio-casting/portrait_00001_.png [output]")
        self.assertEqual(self.last["10"]["inputs"]["cfg"], 1)

    def test_unknown_quality_cannot_submit_a_graph(self):
        invalid = self.client.post('/api/casting/generate', json={
            "prompt": "Portrait réaliste", "seed": 1, "quality": "8k",
        })
        self.assertEqual(invalid.status_code, 422)
        self.assertIsNone(self.last)

    def test_not_a_casting_png_is_never_used_as_reference(self):
        self.master_output["filename"]="portrait_00001_/png"
        self.assertEqual(self.client.post('/api/casting/generate',json={"prompt":"Tourne le visage de trois-quarts","seed":15,"reference_job":str(self.master)}).status_code,404)
        self.assertIsNone(self.last)
        self.assertEqual(self.client.get(f'/api/casting/jobs/{self.master}/image').status_code,404)

    def test_ready_image_result_and_no_remote_engine(self):
        state=self.client.get(f'/api/casting/jobs/{self.master}')
        self.assertEqual(state.json()["status"],"ready")
        image=self.client.get(state.json()["image_url"])
        self.assertEqual(image.status_code,200)
        self.assertEqual(image.headers["content-type"],"image/png")
        with patch.object(casting,"load_settings",return_value={"comfyui_url":"https://example.com"}):
            self.assertEqual(self.client.post('/api/casting/generate',json={"prompt":"Portrait photoréaliste","seed":1}).status_code,503)
