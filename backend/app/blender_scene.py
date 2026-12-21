"""Blender background entry point. Input: validated stage JSON, output: .blend."""
import json
from math import cos, pi, radians, sin, tan
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

FORMATS = {"landscape": (1280, 720), "square": (768, 768), "portrait": (720, 1280)}
MATERIALS = {
    "concrete": ("Béton", "#717981", .92),
    "plaster": ("Plâtre peint", "#b9b8ad", .83),
    "oak": ("Bois", "#947451", .78),
    "steel": ("Acier", "#728894", .26),
    "tile": ("Carrelage", "#789192", .39),
    "slate": ("Ardoise", "#3f535a", .88),
}
BLOCKS = {
    "stone": ("Pierre", "#838d8f", "#99a39e", .88),
    "concrete": ("Béton", "#a7aaa4", "#c0bdb0", .86),
    "brick": ("Brique", "#a9624f", "#b87960", .88),
    "wood": ("Bois", "#916c44", "#b19467", .76),
    "slate": ("Métal", "#526d7d", "#79919a", .35),
    "ground": ("Terre", "#705b45", "#9b8364", .95),
    "grass": ("Herbe", "#625744", "#718c59", .94),
}
CORNERS = [(-.5, -.5, -.5), (.5, -.5, -.5), (.5, .5, -.5), (-.5, .5, -.5),
           (-.5, -.5, .5), (.5, -.5, .5), (.5, .5, .5), (-.5, .5, .5)]
FACES = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (7, 6, 2, 3), (1, 2, 6, 5), (4, 7, 3, 0)]


def coords(point):
    return point["x"], -point["z"], point["y"]


def linear(hexcolor):
    rgb = [int(hexcolor[i:i+2], 16)/255 for i in (1, 3, 5)]
    return tuple(c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4 for c in rgb)


def material(name, color, roughness, metallic=0, glow=0):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name)
    rgba = (*linear(color), 1.0)
    mat.diffuse_color, mat.roughness, mat.metallic = rgba, roughness, metallic
    mat.use_nodes = True
    shader = next(node for node in mat.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = rgba
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    if glow:
        shader.inputs["Emission Color"].default_value = rgba
        shader.inputs["Emission Strength"].default_value = glow
    return mat


def collection(name):
    target = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(target)
    return target


def item(name, data, target, point=(0, 0, 0)):
    obj = bpy.data.objects.new(name, data)
    target.objects.link(obj)
    obj.location = point
    return obj


def cuboid(name, mat, top=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x, -z, y) for x, y, z in CORNERS], [], FACES)
    mesh.materials.append(mat)
    if top:
        mesh.materials.append(top)
        mesh.polygons[3].material_index = 1
    mesh.update()
    return mesh


def add_specimen(group, props, width, height, depth):
    # The Canvas and Blender views use the same normalized faceted asset.
    definitions = json.loads(Path(__file__).with_name("stage_specimen.json").read_text(encoding="utf-8"))
    n = 8
    for label, x, y, z, w, h, d, color in definitions:
        points = [(0, 0, -.5)]
        for phi in (-pi/4, 0, pi/4):
            for i in range(n):
                theta = 2*pi*i/n
                points.append((cos(theta)*cos(phi)/2, -sin(theta)*cos(phi)/2, sin(phi)/2))
        points.append((0, 0, .5))
        faces = []
        for i in range(n):
            j = (i+1)%n
            faces.append((0,1+i,1+j))
            for k in range(2):
                start = 1+n*k
                faces.append((start+i,start+n+i,start+n+j,start+j))
            faces.append((1+2*n+i,1+3*n,1+2*n+j))
        shape = bpy.data.meshes.new("Facettes · "+label)
        shape.from_pydata(points,[],faces)
        shape.materials.append(material("Silhouette · "+color,color,.88))
        shape.update()
        child = item(label,shape,props)
        child.parent = group
        child.location = (x*width,-z*depth,y*height)
        child.scale = (w*width,d*depth,h*height)


def primitive_parts(kind, w, h, d, mat, index):
    m = lambda n, c, glow=0: material(n, c, mat.roughness, glow=glow)
    def part(name, x, y, z, width, height, depth, finish=mat):
        return name, (x, y, z), (width, height, depth), finish
    if kind == "box":
        return [part("Volume", 0, h/2, 0, w, h, d)]
    if kind == "wall":
        parts = [part("Mur", 0, h/2, 0, w, h, d)]
        if w > 1 and h > .8:
            trim = m("Plinthe", "#384b54")
            parts.extend(part("Plinthe", 0, .085, s*(d/2+.011), w, .17, .025, trim) for s in (-1, 1))
        return parts
    if kind == "column":
        foot = min(h*.14, .16)
        return [part("Fût", 0, h/2, 0, w, h, d), part("Socle", 0, foot/2, 0, w*1.12, foot, d*1.12),
                part("Chapiteau", 0, h-foot/2, 0, w*1.08, foot, d*1.08)]
    if kind == "table":
        top = max(.035, h*.13)
        leg, foot = h-top, min(w,d)*.11
        return [part("Plateau", 0, h-top/2, 0, w, top, d)] + [
            part("Pied", a*w*.41, leg/2, b*d*.39, foot, leg, foot, m("Pied de table", "#475660"))
            for a in (-1, 1) for b in (-1, 1)]
    if kind in {"door", "window"}:
        window = kind == "window"
        opening = w*(.69 if window else .64)
        bottom, top = (h*.30 if window else 0), h*(.83 if window else .79)
        side, trim, frame_d = (w-opening)/2, min(w*.035,h*.06,.095), d+.035
        frame = m("Encadrement", "#485a63")
        parts = [part("Montant", s*(w-side)/2, h/2, 0, side, h, d) for s in (-1, 1)]
        parts.append(part("Linteau", 0, (h+top)/2, 0, opening, h-top, d))
        parts.extend(part("Dormant", s*(opening-trim)/2, (bottom+top)/2, 0, trim, top-bottom, frame_d, frame)
                     for s in (-1, 1))
        parts.append(part("Traverse haute", 0, top-trim/2, 0, opening, trim, frame_d, frame))
        if window:
            parts.extend([part("Allège", 0, bottom/2, 0, opening, bottom, d),
                          part("Appui", 0, bottom+trim/2, 0, opening, trim, frame_d, frame),
                          part("Vitrage stylisé", 0, (bottom+top)/2, -d*.05, opening-trim, top-bottom-trim, .016,
                               m("Vitrage stylisé", "#81abb3", .28)),
                          part("Croisillon", 0, (top+bottom)/2, 0, trim, top-bottom, frame_d, frame)])
        return parts

    cloth = ("#65b9a2", "#bd925b", "#799ac8", "#aa88af")[index % 4]
    outfit, shoes, trousers = m("Veste " + cloth, cloth), m("Chaussures", "#273946"), m("Pantalon", "#425463")
    skin, hair = m("Visage", "#c79b78"), m("Cheveux", "#41352f")
    parts = [part("Torse", 0, 1.02, 0, .42, .67, .26, outfit),
             part("Cou", 0, 1.39, 0, .13, .14, .13, skin),
             part("Tête", 0, 1.59, 0, .255, .32, .231, skin),
             part("Cheveux", 0, 1.73, -.012, .27, .11, .235, hair),
             part("Nez", 0, 1.58, .116, .044, .055, .05, m("Nez", "#b58663"))]
    for s in (-1, 1):
        parts.extend([part("Jambe", s*.12, .36, 0, .19, .68, .22, trousers),
                      part("Chaussure", s*.12, .07, .07, .21, .14, .34, shoes),
                      part("Bras", s*.285, .98, 0, .125, .54, .16, outfit),
                      part("Main", s*.285, .68, 0, .12, .13, .14, skin),
                      part("Œil", s*.055, 1.62, .12, .036, .023, .016, hair)])
    # Unlike the browser placeholder, size the assembled figure to its actual Prop dimensions.
    low = [min(center[i]-size[i]/2 for _, center, size, _ in parts) for i in range(3)]
    high = [max(center[i]+size[i]/2 for _, center, size, _ in parts) for i in range(3)]
    scale = [wanted/(high[i]-low[i]) for i, wanted in enumerate((w, h, d))]
    return [part(label, x*scale[0], y*scale[1], z*scale[2],
                 bw*scale[0], bh*scale[1], bd*scale[2], finish)
            for label, (x, y, z), (bw, bh, bd), finish in parts]


def add_camera(scene, stage, target):
    settings = stage["camera"]
    data = bpy.data.cameras.new("Caméra du plan")
    camera = item("Caméra du plan", data, target, coords(settings["position"]))
    focus = Vector(coords(settings["target"]))
    forward = focus-camera.location
    if forward.length <= .02:
        forward = Vector((0, 1, 0))
    forward.normalize()
    # Match the browser's vertical-camera fallback reference as well.
    reference = Vector((0, -1, 0)) if abs(forward.z) > .999 else Vector((0, 0, 1))
    right = forward.cross(reference).normalized()
    up = right.cross(forward)
    roll = radians(settings.get("roll", 0))
    camera.rotation_euler = Matrix((right*cos(roll)+up*sin(roll), up*cos(roll)-right*sin(roll), -forward)).transposed().to_euler()
    data.sensor_fit = "VERTICAL"
    data.lens = data.sensor_height / (2*tan(radians(settings["fov"])/2))
    data.clip_start, data.clip_end = .16, 150
    data.display_size = .8
    data.dof.focus_distance = max(.02, (focus-camera.location).length)
    camera["Cible v studio XYZ"] = tuple(settings["target"][axis] for axis in "xyz")
    scene.camera = camera


def add_lights(scene, settings, target):
    key_data = bpy.data.lights.new("Principale", "POINT")
    key_data.energy = settings["strength"]*240
    key_data.shadow_soft_size = .38
    key_data.color = linear(settings["color"])
    item("Lumière principale", key_data, target, coords(settings["key"]))
    fill_data = bpy.data.lights.new("Remplissage", "AREA")
    fill_data.energy = settings["fill"]*230
    fill_data.size = 7
    fill_data.color = linear(settings["fillColor"])
    fill = item("Lumière de remplissage", fill_data, target, (3, 1, 5))
    fill.rotation_euler = (-fill.location).to_track_quat("-Z", "Y").to_euler()
    scene.world = bpy.data.worlds.new("Ambiance du plateau")
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = (*linear(settings["fillColor"]), 1.0)
    background.inputs["Strength"].default_value = .10 + settings["fill"]*.15
    # Keep fog as metadata; the browser haze is not a physical volume.
    scene["Brume v studio (référence)"] = settings["fog"]


def make_scene(stage, output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = stage["name"] or "Plateau v studio"
    scene.unit_settings.system = "METRIC"
    scene.render.resolution_x, scene.render.resolution_y = FORMATS[stage["format"]]
    scene.render.resolution_percentage = 100
    env = collection("01 · Sol")
    props = collection("02 · Décor et personnages")
    blocks = collection("03 · Construction par blocs")
    cam = collection("04 · Caméra")
    lights = collection("05 · Éclairage")
    mats = {kind: material(*style, metallic=.45 if kind == "steel" else 0) for kind, style in MATERIALS.items()}

    floor = bpy.data.meshes.new("Sol de 46 m")
    floor.from_pydata([(-23,-23,0),(23,-23,0),(23,23,0),(-23,23,0)], [], [(0,1,2,3)])
    floor.materials.append(mats[stage["floor"]])
    floor.update()
    item("Sol", floor, env)

    for i, prop in enumerate(stage["objects"]):
        group = item(prop["name"] or prop["kind"], None, props, (prop["x"], -prop["z"], prop["elevation"]))
        group.empty_display_size = .30
        group.rotation_euler.z = radians(prop["angle"])
        group["Type v studio"] = prop["kind"]
        group["Largeur, hauteur, profondeur (m)"] = [prop["width"], prop["height"], prop["depth"]]
        if prop["kind"] == "specimen":
            add_specimen(group,props,prop["width"],prop["height"],prop["depth"])
            continue
        for label, (x,y,z), (w,h,d), mat in primitive_parts(
                prop["kind"], prop["width"], prop["height"], prop["depth"], mats[prop["material"]], i):
            child = item(label, cuboid(label, mat), props)
            child.parent = group
            child.location = (x, -z, y)
            child.scale = (w, d, h)

    meshes = {}
    for key, kind in stage["voxels"].items():
        x, y, z = (int(value) for value in key.split(","))
        label, side, top, rough = BLOCKS[kind]
        if kind not in meshes:
            prefix = "Bloc · " + label
            metal = .35 if kind == "slate" else 0
            meshes[kind] = cuboid(prefix, material(prefix, side, rough, metallic=metal),
                                  material(prefix+" · Dessus", top, rough, metallic=metal))
        item(f"{label} [{key}]", meshes[kind], blocks, (x, -z, y + .5))

    add_camera(scene, stage, cam)
    add_lights(scene, stage["lighting"], lights)
    # Start easy to navigate while keeping the camera framing a click away.
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                area.spaces.active.region_3d.view_perspective = "CAMERA"
                area.spaces.active.shading.color_type = "MATERIAL"
    bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=False)


if __name__ == "__main__":
    source, output = (Path(arg) for arg in sys.argv[sys.argv.index("--")+1:])
    make_scene(json.loads(source.read_text(encoding="utf-8")), output)
