"""Clay and wire close-ups of the shipped GLBs: blender -b -P blender/inspect_glb.py -- camel"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
w = sys.argv[sys.argv.index('--') + 1]; reset(); bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, w + '.glb'))
for o in bpy.data.objects:
    if o.type == 'MESH': print('PART', o.name, tris(o), len(o.data.vertices))
M = bpy.data.materials.new('clay'); M.use_nodes = True; t = M.node_tree; bs = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); wf = t.nodes.new('ShaderNodeWireframe'); wf.use_pixel_size = True; wf.inputs[0].default_value = .7; mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'
i = [q for q in mx.inputs if q.enabled]; t.links.new(wf.outputs[0], i[0]); i[1].default_value = (.55, .55, .55, 1); i[2].default_value = (.02, .05, .2, 1); t.links.new([q for q in mx.outputs if q.enabled][0], bs.inputs['Base Color'])
for o in bpy.data.objects:
    if o.type == 'MESH': o.data.materials.clear(); o.data.materials.append(M)
preview(w + '_wire.png', (0, .2, .2), 6.5, -42, 20)
