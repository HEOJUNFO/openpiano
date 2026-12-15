"""Extract only the hand from Blender Studio's CC0 base meshes."""
from pathlib import Path
import bpy
import numpy as np

target = Path(__file__).resolve().parents[2] / '.work/mesh'
target.mkdir(parents=True, exist_ok=True)
hand = bpy.data.objects["Hand  - Realistic"]
assert hand.asset_data.license == 'CC0'
print('Hand source', hand.asset_data.author)
hand.hide_viewport = False
hand.hide_set(False)
hand.modifiers[0].levels = 1
smooth = hand.modifiers.new('Smooth', 'SUBSURF')
for level in [2,3]:
    smooth.levels = level-1
    bpy.context.view_layer.update()
    evaluated = hand.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    mesh.calc_loop_triangles()
    pts = np.array([tuple(v.co) for v in mesh.vertices]) * 1000
    tris = np.array([tuple(t.vertices) for t in mesh.loop_triangles])
    group = np.array([mesh.attributes['.sculpt_face_set'].data[t.polygon_index].value
                      for t in mesh.loop_triangles]) if '.sculpt_face_set' in mesh.attributes else []
    np.savez(target / ('baked'+str(level)+'.npz'), v=pts, f=tris, group=group)
    print(level,pts.shape,pts.min(0),pts.max(0),np.unique(group))
    evaluated.to_mesh_clear()
