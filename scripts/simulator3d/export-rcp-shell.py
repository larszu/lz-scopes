"""Run with Blender Python (bpy 5.2.2): python export-rcp-shell.py Bildregie.blend output.glb.
Writes the editable single-panel asset beside the GLB. Use a fresh output directory.
"""
import bpy
from mathutils import Matrix
import sys
names=['Cube.510','Cube.511','Cube.512','Cube.513','Cube.514','Cylinder.201','Cylinder.202','Cube.576','Cube.577','Cube.578','Cylinder.228','Cylinder.229']
# Original world-space face 10.2 x 31 cm -> current live panel 13.6 x 37.2 cm.
transform=Matrix.Diagonal((13.6/10.2,37.2/31,1,1)) @ Matrix.Translation((23.63,6.1,-2.99))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
with bpy.data.libraries.load(sys.argv[-2], link=False) as (_, assets):
    assets.objects = names.copy()
for obj in assets.objects:
    scene.collection.objects.link(obj)
bpy.context.view_layer.update()
sources=[bpy.data.objects[n] for n in names]
bpy.ops.object.select_all(action='DESELECT')
for src in sources:
    ev=src.evaluated_get(bpy.context.evaluated_depsgraph_get()); mesh=bpy.data.meshes.new_from_object(ev)
    # The old guide was off-centre; align it to the four current iris tracks.
    adjust=Matrix.Translation((-0.83*13.6/10.2,0,0)) if src.name in names[7:] else Matrix.Identity(4)
    mesh.transform(adjust @ transform @ src.matrix_world)
    ob=bpy.data.objects.new('Original-'+src.name,mesh); scene.collection.objects.link(ob); ob.select_set(True)
for obj in sources:
    bpy.data.objects.remove(obj, do_unlink=True)
# The original model had three fixed channel strips. Keep four animation
# anchors in the game and build only the fixed hardware around them here.
import math
from pathlib import Path

def finish(name, rgb, rough, metal):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.metallic, mat.roughness = metal, rough
    return mat

alloy = finish('Gunmetal', (.13, .155, .18), .32, .78)
recess = finish('Inset', (.008, .009, .011), .56, .12)
steel = finish('Satin', (.38, .41, .45), .27, .88)
# Build in deck coordinates. One draw group per surface finish.
def part(name, x, z, y, w, depth, h, material, angle=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -z, y))
    ob = bpy.context.object
    ob.name = name
    ob.data.transform(Matrix.Diagonal((w, depth, h, 1)))
    ob.rotation_euler.z = angle
    ob.data.materials.append(material)
    bevel = ob.modifiers.new('Machined edges', 'BEVEL')
    bevel.width = min(w, h, depth) * .28
    bevel.segments = 2
    return ob

for side in [-1, 1]:
    part('Display rail', side*6.16, -11.8, .21, .22, 4.12, .23, alloy)
    part('Display lip', 0, -11.8+side*2.08, .21, 12.52, .19, .23, alloy)
    part('Key strip', 0, -7.5+side*1.22, .08, 12.88, .11, .13, recess)
    for i in range(10):
        part('Cooling slot', side*5.73, -.7+i*.42, .057, 1.15, .16, .08, recess)
    for z in [-9.03, 5.42, 16.23]:
        x = side*6.16
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=.242, depth=.12, location=(x,-z,.075))
        bolt = bpy.context.object
        bolt.name = 'Captive screw'
        bolt.data.materials.append(steel)
        for a in [.35, .35+math.pi/2]:
            part('Phillips', x,z,.143,.32,.067,.028,recess,a)
    for i in range(2):
        part('Index', side*3.3, -.3+i*3.5-1.42, .066, .085, .27, .082, steel)
for i in range(5):
    part('Key divider', (i-2)*3.3, -7.5, .11, .125, 2.44, .17, alloy)

# Save a separate editable Blender asset. Never write to the source scene.
out = Path(sys.argv[-1]).resolve()
assert out.suffix.lower() == '.glb'
bpy.ops.object.select_all(action='SELECT')
bpy.ops.wm.save_as_mainfile(filepath=str(out.with_suffix('.blend')), compress=True, copy=True)
bpy.ops.object.convert(target='MESH')
for mat in (alloy, recess, steel):
    bpy.ops.object.select_all(action='DESELECT')
    parts = [o for o in scene.objects if o.type == 'MESH' and o.active_material == mat]
    for ob in parts:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    parts[0].name = 'RCP-' + mat.name
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', use_selection=True,
                          export_yup=True, export_materials='EXPORT', export_animations=False)
