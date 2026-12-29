"""Render the original desk and an RCP detail, leaving the source scene untouched.
Usage with bpy: python hand-reference.py /path/to/Bildregie.blend /path/to/review
"""
from hashlib import sha256
from pathlib import Path
import json
import sys
import bpy
from mathutils import Vector

source, review = [Path(p).resolve(strict=True) for p in sys.argv[-2:]]
out = review / "Blender"
out.mkdir()
bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
scene = bpy.context.scene
assert scene.camera and bpy.data.objects.get("Cube.510"), "Expected the original Bildregie scene"
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.image_settings.file_format = "PNG"
scene.render.resolution_percentage = 100
scene.render.use_overwrite = False
scene.render.resolution_x = 1600
scene.render.resolution_y = 900
metadata = {"source": str(source), "sha256": sha256(source.read_bytes()).hexdigest(),
            "version": bpy.app.version_string, "originalCamera": scene.camera.name,
            "samples": scene.cycles.samples, "frames": []}


def render(name):
    target = out / (name + ".png")
    scene.render.filepath = str(target)
    bpy.ops.render.render(write_still=True)
    metadata["frames"].append({"file": target.name, "sha256": sha256(target.read_bytes()).hexdigest()})


render("Bildregie")
# Original three-strip composition, viewed from the operator. Coordinates
# follow the source geometry in export-rcp-shell.py, before scaling for play.
cam = bpy.data.objects.new("RCP detail", bpy.data.cameras.new("RCP detail"))
scene.collection.objects.link(cam)
cam.location = (-11.6, -40, 50)
cam.rotation_euler = (Vector((-11.6, -6.1, 3)) - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.type = "ORTHO"
cam.data.ortho_scale = 43
scene.camera = cam
scene.render.resolution_y = 1200
render("RCP")
with (out / "Quelle.json").open("x") as f:
    json.dump(metadata, f, ensure_ascii=False, indent=2)
