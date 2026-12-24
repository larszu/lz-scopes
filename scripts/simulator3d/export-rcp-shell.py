"""Extract the original RCP shell only from Lars's local Bildregie.blend.
Run Blender with --disable-autoexec -b <source> --python <script> -- <output.glb>.
No Blender project is saved or modified; controls remain separate interactive meshes.
"""
import bpy
from mathutils import Matrix
import sys
names=['Cube.510','Cube.511','Cube.512','Cube.513','Cube.514','Cylinder.201','Cylinder.202','Cube.576','Cube.577','Cube.578','Cylinder.228','Cylinder.229']
# Original world-space face 10.2 x 31 cm -> current live panel 13.6 x 37.2 cm.
transform=Matrix.Diagonal((13.6/10.2,37.2/31,1,1)) @ Matrix.Translation((23.63,6.1,-2.99))
scene=bpy.context.scene
sources=[bpy.data.objects[n] for n in names]
bpy.ops.object.select_all(action='DESELECT')
for src in sources:
    ev=src.evaluated_get(bpy.context.evaluated_depsgraph_get()); mesh=bpy.data.meshes.new_from_object(ev)
    # The old guide was off-centre; align it to the four current iris tracks.
    adjust=Matrix.Translation((-0.83*13.6/10.2,0,0)) if src.name in names[7:] else Matrix.Identity(4)
    mesh.transform(adjust @ transform @ src.matrix_world)
    ob=bpy.data.objects.new('Original-'+src.name,mesh); scene.collection.objects.link(ob); ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=sys.argv[-1],export_format='GLB',use_selection=True,export_yup=True,export_materials='EXPORT',export_animations=False)
