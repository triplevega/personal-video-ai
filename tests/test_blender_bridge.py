import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from backend.app import blender_bridge as bridge


def shot():
    return {
        "name": "Le plateau", "format": "portrait", "floor": "slate",
        "objects": [
            {"name": kind, "kind": kind, "material": "concrete", "x": 1, "z": -2, "angle": 30,
             "elevation": .2, "width": 2, "height": 2, "depth": .6}
            for kind in ("actor", "door", "window", "column", "table", "box", "wall")
        ],
        "voxels": {"-7,1,6": "wood", "0,0,0": "stone"},
        "camera": {"position": {"x": 0, "y": 2, "z": 4}, "target": {"x": 0, "y": 2, "z": 0}, "fov": 40},
        "lighting": {"key": {"x": -2, "y": 3.4, "z": 3}, "color": "#fff1df",
                     "fillColor": "#96aebc", "strength": 1.2, "fill": .55, "fog": .08},
    }


class BlenderBridgeTest(unittest.TestCase):
    def test_refuses_suspicious_or_out_of_range_fields(self):
        for voxels in ({"-0,0,0": "wood"}, {"0,6,0": "wood"}, {"0,0,0": []}, {"0,0,0;pwd": "wood"}):
            with self.subTest(voxels=voxels), self.assertRaises(bridge.BlenderBridgeError) as error:
                bridge.export_blend({**shot(), "voxels": voxels})
            self.assertEqual(error.exception.status_code, 422)
        for width in (float("nan"), 9.01, True, 10**400):
            scene = shot()
            scene["objects"][0]["width"] = width
            with self.subTest(width=width), self.assertRaises(bridge.BlenderBridgeError):
                bridge.export_blend(scene)

    def test_unavailable_error(self):
        with patch.object(bridge, "discover_blender", return_value=None):
            self.assertFalse(bridge.blender_available())
            with self.assertRaises(bridge.BlenderBridgeError) as error:
                bridge.export_blend(shot())
            self.assertEqual(error.exception.status_code, 503)

    def test_passes_arguments_without_shell_and_detects_failure(self):
        with patch.object(bridge, "discover_blender", return_value="/absolute path/Blender"), patch.object(
            bridge.subprocess, "run", return_value=subprocess.CompletedProcess([], 3, b"")
        ) as run, self.assertRaises(bridge.BlenderBridgeError) as error:
            bridge.export_blend({**shot(), "name": "Plan & programme.exe", "command": "ignored"})
        self.assertEqual(error.exception.status_code, 500)
        arguments = run.call_args.args[0]
        self.assertEqual(arguments[0], "/absolute path/Blender")
        self.assertNotIn("Plan & programme.exe", arguments)
        self.assertIn("--disable-autoexec", arguments)
        self.assertFalse(run.call_args.kwargs.get("shell", False))
        self.assertFalse(Path(arguments[-2]).exists())

    def test_open_uses_a_studio_generated_file(self):
        def run(*args, **kwargs):
            Path(args[0][-1]).write_bytes(b"BLENDER fake test file")
            return subprocess.CompletedProcess(args[0], 0, b"")
        with tempfile.TemporaryDirectory() as directory, patch.object(bridge, "BLENDER_DIR", Path(directory)), patch.object(
            bridge, "discover_blender", return_value="/example/blender"
        ), patch.object(
            bridge.subprocess, "run", side_effect=run
        ), patch.object(bridge.subprocess, "Popen") as start:
            start.return_value.wait.side_effect = subprocess.TimeoutExpired([], .7)
            name = bridge.open_blend({**shot(), "name": "../../../ignorer"})
            self.assertRegex(name, r"^v-studio-plateau-[a-f0-9]{32}\.blend$")
            self.assertEqual(start.call_args.args[0],
                             ["/example/blender", "--factory-startup", "--disable-autoexec", str(Path(directory)/name)])
            self.assertTrue((Path(directory)/name).is_file())

    @unittest.skipUnless(os.environ.get("TEST_VSTUDIO_BLENDER") == "1" and bridge.blender_available(),
                         "Set TEST_VSTUDIO_BLENDER=1 to test with a local Blender")
    def test_real_file_has_editable_geometry_and_matching_camera(self):
        stage = shot()
        stage["camera"]["roll"] = 13
        data = bridge.export_blend(stage)
        self.assertEqual(data[:7], b"BLENDER")
        source = """
import bpy, math
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
scene = bpy.context.scene
assert (scene.render.resolution_x, scene.render.resolution_y) == (720, 1280)
assert len(bpy.data.collections['03 · Construction par blocs'].objects) == 2
voxel = bpy.data.objects['Bois [-7,1,6]']
assert tuple(voxel.location) == (-7,-6,1.5)
assert tuple(voxel.dimensions) == (1,1,1)
assert voxel.data.polygons[3].material_index == 1
box = bpy.data.objects['box']
assert abs(box.rotation_euler.z-math.radians(30)) < 1e-6
assert (box.location.x, box.location.y) == (1,2)
assert abs(box.location.z-.2) < 1e-6
assert max(abs(a-b) for a,b in zip(box.children[0].dimensions,(2,.6,2))) < 1e-6
assert len(bpy.data.objects['door'].children) == 6
assert len(bpy.data.objects['window'].children) == 10
assert scene.camera.data.clip_start > .15
assert abs(world_to_camera_view(scene, scene.camera, Vector((0,0,2))).y-.5) < 1e-6
up = world_to_camera_view(scene, scene.camera, Vector((0,0,2+4*math.tan(math.radians(20)))))
roll = math.radians(13)
assert abs(up.y-(.5+.5*math.cos(roll))) < 1e-6
assert abs(up.x-(.5+.5*math.sin(roll)*1280/720)) < 1e-6
assert len(bpy.data.lights) == 2
"""
        with tempfile.TemporaryDirectory() as directory:
            result = Path(directory) / "plateau.blend"
            script = Path(directory) / "inspect.py"
            result.write_bytes(data)
            script.write_text(source, encoding="utf-8")
            check = subprocess.run(
                [bridge.discover_blender(), "-b", "--disable-autoexec", str(result),
                 "--python-exit-code", "1", "--python", str(script)],
                text=True, capture_output=True, timeout=30,
            )
            self.assertEqual(check.returncode, 0, check.stdout+check.stderr)


if __name__ == "__main__":
    unittest.main()
