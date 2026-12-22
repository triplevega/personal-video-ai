import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from backend.app import casting, stills
from backend.app.main import app

PNG = stills.PNG + b"example"


class StillsTest(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.job = str(uuid4())
        self.enterContext(patch.object(stills, "DB", self.home / "stills.sqlite3"))
        self.enterContext(patch.object(stills, "ARCHIVES", self.home / "stills"))
        self.enterContext(patch.object(casting, "load_settings", return_value={"comfyui_url": "http://localhost:8188"}))
        original = httpx.AsyncClient
        self.enterContext(patch.object(stills.httpx, "AsyncClient", side_effect=lambda **kw: original(transport=httpx.MockTransport(self.mock), **kw)))
        self.client = self.enterContext(TestClient(app))
        self.output = {"filename": "image_00001_.png", "subfolder": stills.OUTPUT_FOLDER, "type": "output"}
        self.state = "success"
        self.last = None
        self.requests = []
        self.running = True
        self.loader_options = {
            "UNETLoader": ("unet_name", [casting.MODEL, r"external\flux-2-klein-base-4b-fp8.safetensors", "z_image_turbo_bf16.safetensors", "wan-video.safetensors"]),
            "CLIPLoader": ("clip_name", [casting.ENCODER]),
            "VAELoader": ("vae_name", [casting.VAE, "ae.safetensors"]),
            "CheckpointLoaderSimple": ("ckpt_name", ["portrait-xl.safetensors", "other.ckpt"]),
        }

    def mock(self, request):
        self.requests.append(str(request.url))
        if not self.running:
            raise httpx.ConnectError("Offline test", request=request)
        if request.url.path.startswith("/object_info/"):
            name = request.url.path.rsplit("/", 1)[-1]
            field, values = self.loader_options[name]
            return httpx.Response(200, json={name: {"input": {"required": {field: [values]}}}})
        if request.url.path == "/prompt":
            self.last = json.loads(request.content)["prompt"]
            return httpx.Response(200, json={"prompt_id": self.job})
        if request.url.path == f"/history/{self.job}":
            return httpx.Response(200, json={self.job: {"status": {"status_str": self.state}, "outputs": {"90": {"images": [self.output]}}}})
        if request.url.path == "/view":
            self.assertEqual(request.url.params["subfolder"], stills.OUTPUT_FOLDER)
            return httpx.Response(200, content=PNG)
        return httpx.Response(404)

    def send(self, **overrides):
        return self.client.post("/api/stills/generate", json={"prompt": "Couloir de bureaux, nuit", **overrides})

    def test_text_to_png_uses_still_dimensions_and_own_history(self):
        result = self.send(image_format="portrait",quality="detail",look="noir",seed=181)
        self.assertEqual(result.status_code, 202)
        self.assertEqual(result.json()["seed"], 181)
        self.assertEqual(result.json()["state"], "queued")
        self.assertEqual(self.last["6"]["inputs"]["width"], 512)
        self.assertEqual(self.last["9"]["inputs"], {"width": 512, "height": 896, "steps": 4})
        self.assertIn("noir", self.last["4"]["inputs"]["text"])
        self.assertNotIn("13", self.last)
        self.assertEqual(self.last["90"]["inputs"]["filename_prefix"], "v-studio-images/image")
        self.assertEqual(len(self.client.get("/api/stills/jobs").json()), 1)
        self.assertEqual(self.client.get("/api/stills/jobs?offset=1").json(), [])

    def test_twenty_distinct_looks_are_sent_to_the_engine_and_saved(self):
        looks = [preset for group in json.loads(stills.LOOK_CATALOG.read_text(encoding="utf-8")) for preset in group["presets"]]
        self.assertEqual(len(looks), 20)
        self.assertEqual(len({preset["id"] for preset in looks}), 20)
        self.assertEqual(len({preset["prefix"] for preset in looks}), 20)
        for preset in looks:
            with self.subTest(preset=preset["id"]):
                self.job = str(uuid4())
                result = self.send(look=preset["id"], seed=777)
                self.assertEqual(result.status_code, 202)
                self.assertEqual(self.last["4"]["inputs"]["text"], preset["prefix"] + "Couloir de bureaux, nuit")
                self.assertEqual(result.json()["look"], preset["id"])
                self.assertEqual(self.client.get(f"/api/stills/jobs/{self.job}").json()["look"], preset["id"])
        self.assertEqual({img["look"] for img in self.client.get("/api/stills/jobs").json()}, {preset["id"] for preset in looks})

    def test_backwards_compatible_look_ids_and_neutral_default(self):
        self.assertEqual(set(stills.LOOKS).intersection({"photo", "concept", "noir", "neutral"}), {"photo", "concept", "noir", "neutral"})
        result = self.send()
        self.assertEqual(result.status_code, 202)
        self.assertEqual(result.json()["look"], "neutral")
        self.assertEqual(self.last["4"]["inputs"]["text"], "Couloir de bureaux, nuit")
        count = len(self.requests)
        self.assertEqual(self.send(look="nonexistent_style").status_code, 422)
        self.assertEqual(len(self.requests), count)

    def test_reference_path_and_model_are_local(self):
        reference = f"ref-{'c'*64}.png"
        result = self.send(reference=reference)
        self.assertTrue(result.json()["has_reference"])
        self.assertEqual(self.last["13"]["inputs"]["image"], "v-studio-design/"+reference)
        self.assertEqual(self.last["10"]["inputs"]["positive"], ["15", 0])
        self.assertEqual(self.last["1"]["inputs"]["unet_name"], casting.MODEL)
        self.assertEqual(self.send(reference="../x.png").status_code, 422)
        self.assertTrue(all(path.startswith("http://127.0.0.1:8188/") for path in self.requests))
        with patch.object(casting, "load_settings", return_value={"comfyui_url": "https://example.com"}):
            self.assertEqual(self.send().status_code, 503)

    def test_distinct_multi_references_and_role_prompt(self):
        names = ["ref-"+letter*64+".png" for letter in "abcd"]
        extras = [{"source": names[1], "role": "character", "note": "La femme à gauche"},
                  {"source": names[2], "role": "decor"},
                  {"source": names[3], "role": "lighting"}]
        result = self.send(reference=names[0], extra_references=extras)
        self.assertEqual(result.status_code, 202)
        self.assertEqual(result.json()["reference_roles"], ["composition", "character", "decor", "lighting"])
        self.assertTrue(result.json()["has_reference"])
        self.assertEqual(self.client.get("/api/stills/jobs").json()[0]["reference_roles"], result.json()["reference_roles"])
        self.assertEqual([self.last[str(13+i*4)]["inputs"]["image"] for i in range(4)],
                         ["v-studio-design/"+name for name in names])
        pos, neg = ["4", 0], ["5", 0]
        for i in range(4):
            a,b,c,d = [str(13+i*4+j) for j in range(4)]
            self.assertEqual(self.last[b]["inputs"]["pixels"], [a,0])
            self.assertEqual(self.last[c]["inputs"], {"conditioning":pos,"latent":[b,0]})
            self.assertEqual(self.last[d]["inputs"], {"conditioning":neg,"latent":[b,0]})
            pos, neg = [c,0], [d,0]
        self.assertEqual(self.last["10"]["inputs"]["positive"], pos)
        self.assertEqual(self.last["10"]["inputs"]["negative"], neg)
        prompt = self.last["4"]["inputs"]["text"]
        for fragment in ("Reference image 1: use the starting composition", "Reference image 2: Use the character", "La femme à gauche",
                         "Reference image 3: Use the location", "Reference image 4: Use only the lighting", "Couloir de bureaux, nuit"):
            self.assertIn(fragment, prompt)

    def test_roles_without_composition_and_compatibility(self):
        name = "ref-"+"a"*64+".png"
        extra = {"source": name, "role":"lighting"}
        self.assertEqual(self.send(extra_references=[extra]).status_code, 202)
        self.assertIn("Reference image 1: Use only the lighting", self.last["4"]["inputs"]["text"])
        self.assertEqual(self.last["10"]["inputs"]["positive"], ["15",0])
        before=len(self.requests)
        for args in ({"reference":name,"extra_references":[extra]}, {"extra_references":[extra,extra]},
                     {"extra_references":[{"source":name,"role":"unknown"}]},
                     {"extra_references":[{"source":"../test.png","role":"decor"}]},
                     {"extra_references":[extra],"model":"z-image-turbo"},
                     {"extra_references":[extra],"model":"sd:portrait-xl.safetensors"},
                     {"reference":"ref-"+"f"*64+".png","extra_references":[{"source":"ref-"+c*64+".png","role":"decor"} for c in "abcde0"]}):
            self.assertEqual(self.send(**args).status_code, 422)
        self.assertEqual(len(self.requests),before)

    def test_model_discovery_and_base_parameters(self):
        catalog = {m["id"]: m for m in self.client.get("/api/stills/models").json()}
        self.assertTrue(catalog["flux-klein"]["ready"])
        self.assertTrue(catalog["flux-klein-base"]["ready"])
        self.assertFalse(catalog["flux-klein-9b"]["ready"])
        self.assertNotIn("wan-video.safetensors", catalog)
        self.assertIn("sd:portrait-xl.safetensors", catalog)
        self.assertNotIn("sd:other.ckpt", catalog)
        response = self.send(model="flux-klein-base", quality="detail", reference="ref-"+"d"*64+".png")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(self.last["1"]["inputs"]["unet_name"], r"external\flux-2-klein-base-4b-fp8.safetensors")
        self.assertEqual(self.last["9"]["inputs"]["steps"], 50)
        self.assertEqual(self.last["10"]["inputs"]["cfg"], 4)
        self.assertEqual(self.last["5"]["class_type"], "CLIPTextEncode")
        self.assertEqual(self.last["10"]["inputs"]["negative"], ["16", 0])
        self.assertEqual(response.json()["model"], "flux-klein-base")
        self.assertEqual(self.client.get("/api/stills/jobs").json()[0]["model_file"], r"external\flux-2-klein-base-4b-fp8.safetensors")

    def test_checkpoint_graph_and_missing_model_rejection(self):
        self.assertEqual(self.send(model="sd:portrait-xl.safetensors", reference="ref-"+"a"*64+".png").status_code, 202)
        self.assertEqual(self.last["1"]["class_type"], "CheckpointLoaderSimple")
        self.assertEqual(self.last["1"]["inputs"]["ckpt_name"], "portrait-xl.safetensors")
        self.assertEqual(self.last["10"]["inputs"]["denoise"], .65)
        self.assertEqual(self.last["14"]["inputs"]["width"], 640)
        self.assertEqual(self.last["90"]["inputs"]["images"], ["12", 0])
        before = len([req for req in self.requests if req.endswith("/prompt")])
        self.assertEqual(self.send(model="sd:not-installed.safetensors").status_code, 424)
        self.assertEqual(self.send(model="flux-klein-9b").status_code, 424)
        self.assertEqual(self.send(model="wan-video").status_code, 422)
        self.assertEqual(len([req for req in self.requests if req.endswith("/prompt")]), before)

    def test_z_image_text_only(self):
        response = self.send(model="z-image-turbo")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(self.last["2"]["inputs"]["type"], "lumina2")
        self.assertEqual(self.last["6"]["class_type"], "EmptySD3LatentImage")
        self.assertEqual(self.last["10"]["inputs"]["steps"], 8)
        self.assertEqual(self.last["7"]["inputs"]["shift"], 3.0)
        self.assertEqual(self.send(model="z-image-turbo", reference="ref-"+"a"*64+".png").status_code, 422)

    def test_migrate_existing_library(self):
        import sqlite3
        with sqlite3.connect(stills.DB) as conn:
            conn.execute("""CREATE TABLE stills(id TEXT PRIMARY KEY, created_at TEXT NOT NULL, prompt TEXT NOT NULL,
                image_format TEXT NOT NULL, quality TEXT NOT NULL, look TEXT NOT NULL,
                seed INTEGER NOT NULL, has_reference INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'queued', error TEXT)""")
            conn.execute("INSERT INTO stills VALUES (?,?,?,?,?,?,?,?,?,?)",
                         (self.job, "2026-01-01", "ancien", "landscape", "preview", "neutral", 42, 0, "queued", None))
        entry = self.client.get("/api/stills/jobs").json()[0]
        self.assertEqual(entry["model"], "flux-klein")
        self.assertEqual(entry["prompt"], "ancien")
        self.assertEqual(entry["seed"], 42)

    def test_archived_png_survives_comfyui_shutdown(self):
        self.assertEqual(self.send().status_code, 202)
        status = self.client.get(f"/api/stills/jobs/{self.job}").json()
        self.assertEqual(status["state"], "ready")
        self.assertEqual((self.home / "stills" / (self.job + ".png")).read_bytes(), PNG)
        self.assertFalse(any((self.home / "stills").glob("*.part")))
        self.running = False
        previous = len(self.requests)
        result = self.client.get(status["image_url"])
        self.assertEqual(result.content, PNG)
        self.assertEqual(self.client.get(f"/api/stills/jobs/{self.job}").json()["state"], "ready")
        self.assertEqual(len(self.requests), previous)
        self.assertEqual(self.client.get("/api/stills/jobs").json()[0]["state"], "ready")

    def test_engine_output_must_be_scoped_and_job_must_be_known(self):
        self.assertEqual(self.send().status_code, 202)
        self.assertEqual(self.client.get(f"/api/stills/jobs/{uuid4()}/file").status_code, 404)
        self.output["subfolder"] = "v-studio-casting"
        self.assertEqual(self.client.get(f"/api/stills/jobs/{self.job}").json()["state"], "failed")
        self.assertFalse(any("/view" in req for req in self.requests))
        self.assertEqual(self.send(prompt="  ").status_code, 422)
