import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import start_studio as launch


class LauncherTest(unittest.TestCase):
    def setUp(self):
        temporary = self.enterContext(tempfile.TemporaryDirectory())
        self.root = Path(temporary) / "Personal Video AI"
        self.root.mkdir()
        (self.root / "config").mkdir()
        (self.root / "config" / "settings.example.json").write_text('{"comfyui_url":"http://127.0.0.1:8188","custom":true}')

    def test_settings_created_only_when_missing(self):
        source = self.root / "config" / "settings.json"
        self.assertTrue(launch.studio_settings(self.root)["custom"])
        changed = '{"comfyui_url":"http://127.0.0.1:9001","custom_value":123}'
        source.write_text(changed)
        self.assertEqual(launch.studio_settings(self.root)["custom_value"],123)
        self.assertEqual(source.read_text(),changed)

    def test_refuse_nonlocal_or_path_in_engine_settings(self):
        for url in ("https://example.com", "http://192.168.10.2:8188", "http://127.0.0.1/a", "http://x@127.0.0.1:8188", "http://127.0.0.1:0", "http://localhost:999999"):
            with self.subTest(url=url), self.assertRaises((launch.LauncherError, ValueError)):
                launch.local_engine({"comfyui_url":url})
        self.assertEqual(launch.local_engine({}),launch.DEFAULT_COMFY)

    def test_portable_folder_found_next_to_studio(self):
        portable=self.root.parent/"ComfyUI_windows_portable"
        portable.mkdir()
        (portable/"run_nvidia_gpu.bat").touch()
        with patch.dict(launch.os.environ,{"PVA_COMFYUI_PORTABLE":""}):
            self.assertEqual(launch.portable_dir(self.root),portable)

    def test_bundled_python_preferred(self):
        (self.root / "runtime").mkdir()
        bundled = self.root / "runtime" / "python.exe"
        bundled.touch()
        self.assertEqual(launch.python_path(self.root),bundled)

    def test_live_engine_not_restarted(self):
        with patch.object(launch,"comfy_ready",return_value=True), patch.object(launch.subprocess,"Popen") as start:
            launch.ensure_engine(self.root,launch.DEFAULT_COMFY)
            start.assert_not_called()

    def test_port_collision_is_reported_without_starting_process(self):
        with patch.object(launch,"studio_ready",return_value=False), patch.object(launch,"port_busy",return_value=True), patch.object(launch.subprocess,"Popen") as start:
            with self.assertRaisesRegex(launch.LauncherError,"5173"):
                launch.open_studio(self.root,Path("python"),browser=False)
            start.assert_not_called()

    def test_old_kit_cannot_open_from_new_launcher(self):
        (self.root / "frontend").mkdir()
        (self.root / "frontend" / "studio-build.txt").write_text("kit-new", encoding="ascii")
        health = {"app": "personal-video-ai", "ui": "ready", "version": "0.1.0"}
        for reported in ({}, {"build": "kit-old"}):
            with patch.object(launch, "api_json", return_value={**health, **reported}), patch.object(launch, "port_busy", return_value=True), patch.object(launch.subprocess, "Popen") as start, patch.object(launch.webbrowser, "open") as browser:
                self.assertFalse(launch.studio_ready(self.root))
                with self.assertRaisesRegex(launch.LauncherError, "autre version de v studio"):
                    launch.open_studio(self.root, Path("python"))
                start.assert_not_called()
                browser.assert_not_called()
        with patch.object(launch, "api_json", return_value={**health, "build": "kit-new"}), patch.object(launch.subprocess, "Popen") as start, patch.object(launch.webbrowser, "open") as browser:
            self.assertTrue(launch.studio_ready(self.root))
            launch.open_studio(self.root, Path("python"))
            start.assert_not_called()
            browser.assert_called_once_with(launch.STUDIO)

    def test_reuses_ready_studio(self):
        with patch.object(launch,"studio_ready",return_value=True), patch.object(launch.subprocess,"Popen") as start:
            launch.open_studio(self.root,Path("python"),browser=False)
            start.assert_not_called()

    def test_native_server_health_marker(self):
        from backend.app.main import health
        with patch.dict(launch.os.environ, {"PVA_DESKTOP_INSTANCE": "native-instance-test"}):
            self.assertEqual(health()["desktop_instance"], "native-instance-test")
        with patch.dict(launch.os.environ, {"PVA_DESKTOP_INSTANCE": ""}):
            self.assertNotIn("desktop_instance", health())

    def test_app_dir_passed_explicitly_for_embedded_python(self):
        with patch.object(launch,"studio_ready",return_value=False), patch.object(launch,"port_busy",return_value=False), patch.object(launch,"wait_ready",return_value=True), patch.object(launch.subprocess,"Popen") as start:
            launch.open_studio(self.root,Path("python"),browser=False)
            self.assertIn(str(self.root/"backend"),start.call_args.args[0])
            self.assertEqual(start.call_args.kwargs["env"]["PVA_SERVE_UI"],"1")
