"""Builds the Pea (pod knight) clay figurine procedurally, renders a preview and exports a .glb.

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/blender/sculpt_pea.py -- <out.glb> [preview.png]
Blender is Z-up with -Y as the front; the glTF exporter converts to Y-up / +Z front.
"""
import math
import sys

import bmesh
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT_GLB = argv[0] if argv else '/tmp/pea.glb'
OUT_PNG = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------- helpers ----------
def hex_rgba(h):
    h = h.lstrip('#')
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, 1.0)


def material(name, color, rough=0.55, sheen=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = hex_rgba(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Sheen Weight'].default_value = sheen
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.35
    return m


_noise = bpy.data.textures.new('clay_lumps', 'CLOUDS')
_noise.noise_scale = 0.12
_noise.noise_depth = 1


def finish(obj, mat, subdiv=1, lumps=0.006, smooth=True):
    """Subdivide, push in thumb-pressed lumps, shade smooth."""
    obj.data.materials.append(mat)
    if subdiv:
        s = obj.modifiers.new('subd', 'SUBSURF')
        s.levels = s.render_levels = subdiv
    if lumps:
        d = obj.modifiers.new('lumps', 'DISPLACE')
        d.texture = _noise
        d.strength = lumps
        d.mid_level = 0.5
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj


def sphere(name, loc, r, scale=(1, 1, 1), segs=32, rings=24):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=r, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    return o


def capsule(name, a, b, r):
    """Clay sausage between a and b: an ellipsoid stretched along the axis (no cap seams)."""
    a, b = Vector(a), Vector(b)
    d = b - a
    o = sphere(name, (a + b) / 2, 1, scale=(r, r, d.length / 2 + r), segs=20, rings=14)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.to_track_quat('Z', 'Y')
    return o


def arc(name, loc, major, minor, start, end, rot):
    """Partial torus (smile, brow curve, bow limb)."""
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=48, minor_segments=10, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    bm = bmesh.new()
    bm.from_mesh(o.data)
    kill = [v for v in bm.verts if not (start <= (math.atan2(v.co.y, v.co.x) % (2 * math.pi)) <= end)]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(o.data)
    bm.free()
    return o


def cut_faces(o, keep):
    """Delete faces whose object-space centre fails keep(center)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.calc_center_median())], context='FACES')
    bm.to_mesh(o.data)
    bm.free()


# ---------- materials ----------
POD = material('pod', '#5f9440', rough=0.5, sheen=0.35)
PEA = material('pea', '#86c247', rough=0.32, sheen=0.25, coat=0.25)
DARK = material('pod_dark', '#3f6e2a', rough=0.55, sheen=0.3)
FELT = material('felt', '#24702f', rough=0.95, sheen=0.4)
TWINE = material('twine', '#b99d6b', rough=0.9, sheen=0.5)
EYE = material('eye', '#141210', rough=0.12, coat=1.0)
GLINT = material('glint', '#ffffff', rough=0.2)

# ---------- pod shell: ellipsoid, front split open, given wall thickness ----------
POD_C, POD_H, POD_W, POD_D = 0.78, 0.62, 0.34, 0.27
pod = sphere('pod', (0, 0, POD_C), 1, scale=(POD_W, POD_D, POD_H), segs=48, rings=36)
pod.modifiers.new('pre', 'SUBSURF').levels = 1
sol = pod.modifiers.new('wall', 'SOLIDIFY')
sol.thickness = 0.06
sol.offset = -1
cutter = sphere('cutter', (0, -POD_D - 0.05, POD_C + 0.02), 1, scale=(0.25, 0.25, POD_H * 0.93), segs=48, rings=36)
cutter.display_type = 'WIRE'
cutter.hide_render = True
boo = pod.modifiers.new('open', 'BOOLEAN')
boo.object = cutter
boo.operation = 'DIFFERENCE'
finish(pod, POD, subdiv=0, lumps=0)
bpy.context.view_layer.objects.active = pod
for m in list(pod.modifiers):
    bpy.ops.object.modifier_apply(modifier=m.name)
bpy.data.objects.remove(cutter)
bev = pod.modifiers.new('lip', 'BEVEL')
bev.width = 0.012
bev.segments = 3
bev.limit_method = 'ANGLE'
d = pod.modifiers.new('lumps', 'DISPLACE')
d.texture = _noise
d.strength = 0.008

# pointed pod tip + sprout
tip = sphere('tip', (0, 0.0, POD_C + POD_H - 0.02), 0.09, scale=(1, 0.8, 2.0))
finish(tip, POD)
sprout = capsule('sprout', (0, 0, POD_C + POD_H + 0.15), (0.03, 0.02, POD_C + POD_H + 0.24), 0.025)
finish(sprout, DARK, subdiv=1)

# ---------- three peas, head pea carries the face ----------
HEAD = Vector((0, -0.02, 1.06))
head = finish(sphere('pea_head', HEAD, 0.205), PEA, lumps=0.004)
finish(sphere('pea_mid', (0, -0.03, 0.70), 0.18), PEA, lumps=0.004)
finish(sphere('pea_low', (0, -0.03, 0.38), 0.17), PEA, lumps=0.004)

for s in (-1, 1):
    eye_loc = HEAD + Vector((s * 0.072, -0.185, 0.01))
    finish(sphere(f'eye{s}', eye_loc, 0.03, scale=(1, 0.6, 1.1)), EYE, subdiv=1, lumps=0)
    finish(sphere(f'glint{s}', eye_loc + Vector((0.01, -0.017, 0.012)), 0.008), GLINT, subdiv=0, lumps=0)
    # stern clay brows, slanted down toward the nose
    brow = capsule(f'brow{s}', HEAD + Vector((s * 0.035, -0.19, 0.075)), HEAD + Vector((s * 0.115, -0.175, 0.105)), 0.016)
    finish(brow, DARK, subdiv=1, lumps=0)

smirk = arc('smirk', HEAD + Vector((0.012, -0.19, -0.035)), 0.045, 0.009, math.radians(200), math.radians(330), (math.radians(90), 0, 0))
finish(smirk, EYE, subdiv=1, lumps=0)

# ---------- limbs ----------
for s in (-1, 1):
    finish(capsule(f'leg{s}', (s * 0.12, 0, 0.27), (s * 0.13, -0.01, 0.07), 0.07), POD, lumps=0.005)
    finish(sphere(f'foot{s}', (s * 0.13, -0.04, 0.05), 0.085, scale=(1, 1.25, 0.6)), POD, lumps=0.005)
    finish(capsule(f'arm{s}', (s * 0.3, 0, 0.78), (s * 0.4, -0.03, 0.56), 0.045), POD, lumps=0.004)
    finish(sphere(f'hand{s}', (s * 0.42, -0.04, 0.52), 0.07), POD, lumps=0.004)

# ---------- felt cape: back half of a flared cone ----------
bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=0.64, radius2=0.34, depth=0.62, end_fill_type='NOTHING', location=(0, 0.06, 0.6))
cape = bpy.context.object
cape.name = 'cape'
cut_faces(cape, lambda c: c.y > 0.0)
cape.scale = (1, 0.85, 1)
cs = cape.modifiers.new('felt', 'SOLIDIFY')
cs.thickness = 0.018
finish(cape, FELT, subdiv=2, lumps=0.01)

# ---------- twine tie across the chest ----------
twine = arc('twine', (0, 0.0, 0.87), 0.27, 0.012, math.radians(222), math.radians(318), (0, 0, 0))
twine.scale = (1.05, 0.95, 1)
finish(twine, TWINE, subdiv=1, lumps=0.003)

# ---------- export ----------
for o in scene.objects:
    o.select_set(o.type == 'MESH')
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)

# ---------- preview render ----------
if OUT_PNG:
    bpy.ops.mesh.primitive_plane_add(size=8, location=(0, 0, 0))
    bpy.context.object.data.materials.append(material('desk', '#d9c3a0', rough=0.8))
    bpy.ops.object.camera_add(location=(1.9, -3.2, 1.6))
    cam = bpy.context.object
    cam.data.lens = 70
    cam.rotation_euler = (Vector((0, 0, 0.72)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    bpy.ops.object.light_add(type='AREA', location=(-2, -2.5, 3.2))
    key = bpy.context.object
    key.data.energy = 650
    key.data.size = 2.5
    key.data.color = (1.0, 0.95, 0.88)
    key.rotation_euler = (Vector((0, 0, 0.7)) - key.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.ops.object.light_add(type='AREA', location=(2.5, 1.5, 2))
    rim = bpy.context.object
    rim.data.energy = 220
    rim.data.size = 2
    rim.data.color = (0.85, 0.92, 1.0)
    rim.rotation_euler = (Vector((0, 0, 0.8)) - rim.location).to_track_quat('-Z', 'Y').to_euler()
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = hex_rgba('#cfd9de')
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
    scene.world = world
    scene.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items} else 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x, scene.render.resolution_y = 900, 1100
    scene.view_settings.look = 'AgX - Punchy'
    scene.render.filepath = OUT_PNG
    bpy.ops.render.render(write_still=True)
