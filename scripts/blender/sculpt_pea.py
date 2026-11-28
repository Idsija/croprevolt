"""Builds the Pea (pod knight) clay figurine to match public/sprites/pea.png, renders a preview, exports a .glb.

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/blender/sculpt_pea.py -- <out.glb> [preview.png]
Blender is Z-up with -Y as the front; the glTF exporter converts to Y-up / +Z front.
Proportions were measured off pea.png (382x512): 1 unit = 300 px, ground at y=495 px.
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


def material(name, color, rough=0.55, sheen=0.0, coat=0.0, sheen_tint=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = hex_rgba(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Sheen Weight'].default_value = sheen
    if sheen_tint:
        b.inputs['Sheen Tint'].default_value = hex_rgba(sheen_tint)
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.3
    return m


_noise = bpy.data.textures.new('clay_lumps', 'CLOUDS')
_noise.noise_scale = 0.1
_noise.noise_depth = 2


def finish(obj, mat, subdiv=1, lumps=0.006):
    """Subdivide, push in thumb-pressed lumps, shade smooth."""
    if mat:
        obj.data.materials.append(mat)
    if subdiv:
        s = obj.modifiers.new('subd', 'SUBSURF')
        s.levels = s.render_levels = subdiv
    if lumps:
        d = obj.modifiers.new('lumps', 'DISPLACE')
        d.texture = _noise
        d.strength = lumps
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
    """Clay sausage between a and b: an ellipsoid stretched along the axis."""
    a, b = Vector(a), Vector(b)
    d = b - a
    o = sphere(name, (a + b) / 2, 1, scale=(r, r, d.length / 2 + r), segs=20, rings=14)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.to_track_quat('Z', 'Y')
    return o


def lathe(name, profile, segs=48):
    """Revolve [(radius, z), ...] (first and last radius 0) around Z into a closed mesh."""
    verts, faces = [], []
    ring = []
    for r, z in profile:
        if r < 1e-4:
            verts.append((0, 0, z))
            ring.append([len(verts) - 1] * segs)
        else:
            idx = []
            for k in range(segs):
                a = 2 * math.pi * k / segs
                verts.append((r * math.cos(a), r * math.sin(a), z))
                idx.append(len(verts) - 1)
            ring.append(idx)
    for i in range(len(ring) - 1):
        lo, hi = ring[i], ring[i + 1]
        for k in range(segs):
            q = [lo[k], lo[(k + 1) % segs], hi[(k + 1) % segs], hi[k]]
            q = list(dict.fromkeys(q))  # triangles at the poles
            if len(q) >= 3:
                faces.append(q)
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def arc(name, loc, major, minor, start, end, rot):
    """Partial torus (smile, bow limb)."""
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
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.calc_center_median())], context='FACES')
    bm.to_mesh(o.data)
    bm.free()


def on_sphere(c, r, dx, dz, lift=0.0):
    """Point on the front (-Y) surface of a sphere at centre c, offset dx/dz, pushed out by lift."""
    dy = math.sqrt(max(0.0, r * r - dx * dx - dz * dz))
    n = Vector((dx, -dy, dz)).normalized()
    return c + n * (r + lift)


def apply_all(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


# ---------- materials (base colours read off pea.png) ----------
POD = material('pod', '#7aa25f', rough=0.55, sheen=0.3)
PEA = material('pea', '#8fbd4f', rough=0.38, sheen=0.2, coat=0.15)
BROW = material('brow', '#5e8a43', rough=0.55, sheen=0.3)
FELT = material('felt', '#1d6d33', rough=1.0, sheen=0.8, sheen_tint='#7fcf8f')
TWINE = material('twine', '#9c8a5e', rough=0.95, sheen=0.6)
EYE = material('eye', '#0f0e0c', rough=0.1, coat=1.0)
MOUTH = material('mouth', '#2e3320', rough=0.6)
GLINT = material('glint', '#ffffff', rough=0.2)

# ---------- pod: pointed-top teardrop lathe, front split open with rolled lips ----------
POD_BOT, POD_TOP, POD_R = 0.14, 1.56, 0.36
prof = []
for i in range(41):
    t = i / 40
    r = POD_R * math.sin(math.pi * t ** 0.8) ** 0.6
    prof.append((0.0 if i in (0, 40) else r, POD_BOT + t * (POD_TOP - POD_BOT)))
pod = lathe('pod', prof, segs=56)
pod.data.materials.append(POD)
pod.scale = (1, 0.78, 1)
apply_all(pod)
sol = pod.modifiers.new('wall', 'SOLIDIFY')
sol.thickness = 0.075
sol.offset = -1
cutter = sphere('cutter', (0, -0.36, 0.78), 1, scale=(0.26, 0.3, 0.56), segs=64, rings=48)
boo = pod.modifiers.new('open', 'BOOLEAN')
boo.object = cutter
boo.operation = 'DIFFERENCE'
apply_all(pod)
bpy.data.objects.remove(cutter)
rem = pod.modifiers.new('clay', 'REMESH')  # voxel remesh melts the cut into a soft rolled lip
rem.mode = 'VOXEL'
rem.voxel_size = 0.011
sm = pod.modifiers.new('soften', 'SMOOTH')
sm.factor = 0.8
sm.iterations = 12
dec = pod.modifiers.new('slim', 'DECIMATE')
dec.ratio = 0.25
finish(pod, None, subdiv=0, lumps=0.01)

# twisted calyx tip above where the two valves meet
tip = capsule('tip', (0, 0, POD_TOP - 0.06), (0.02, 0.0, POD_TOP + 0.07), 0.045)
finish(tip, POD, lumps=0.004)
for s in (-1, 1):
    lobe = capsule(f'calyx{s}', (0, 0, POD_TOP - 0.04), (s * 0.09, 0.01, POD_TOP - 0.08), 0.035)
    finish(lobe, POD, lumps=0.004)

# ---------- three peas spilling out of the opening; the top one is the face ----------
HEAD_C, HEAD_R = Vector((0, -0.09, 1.1)), 0.2
finish(sphere('pea_head', HEAD_C, HEAD_R), PEA, lumps=0.003)
finish(sphere('pea_mid', (0, -0.1, 0.735), 0.18), PEA, lumps=0.003)
finish(sphere('pea_low', (0, -0.08, 0.42), 0.158), PEA, lumps=0.003)

for s in (-1, 1):
    e = on_sphere(HEAD_C, HEAD_R, s * 0.095, 0.005, lift=-0.008)
    finish(sphere(f'eye{s}', e, 0.026, scale=(1, 0.75, 1.15)), EYE, lumps=0)
    finish(sphere(f'glint{s}', on_sphere(HEAD_C, HEAD_R, s * 0.095 + 0.008, 0.016, lift=0.012), 0.006), GLINT, subdiv=0, lumps=0)
    # thick soft brows, inner ends pressed lower: determined scowl
    brow = capsule(f'brow{s}', on_sphere(HEAD_C, HEAD_R, s * 0.045, 0.075, 0.005), on_sphere(HEAD_C, HEAD_R, s * 0.135, 0.1, 0.0), 0.02)
    finish(brow, BROW, lumps=0.002)

# lopsided smirk laid on the pea surface, right corner higher
mc = bpy.data.curves.new('smirk', 'CURVE')
mc.dimensions = '3D'
mc.bevel_depth = 0.0075
mc.bevel_resolution = 3
spl = mc.splines.new('POLY')
spl.points.add(10)
for i in range(11):
    u = i / 5 - 1
    p = on_sphere(HEAD_C, HEAD_R, 0.018 + 0.045 * u, -0.078 + 0.022 * u * u + 0.012 * u, lift=0.001)
    spl.points[i].co = (p.x, p.y, p.z, 1)
smirk = bpy.data.objects.new('smirk', mc)
scene.collection.objects.link(smirk)
mc.materials.append(MOUTH)

# ---------- limbs ----------
for s in (-1, 1):
    finish(capsule(f'leg{s}', (s * 0.11, 0, 0.18), (s * 0.14, -0.02, 0.08), 0.08), POD, lumps=0.006)
    finish(sphere(f'foot{s}', (s * 0.155, -0.04, 0.05), 0.09, scale=(1, 1.2, 0.58)), POD, lumps=0.006)
    finish(capsule(f'arm{s}', (s * 0.3, 0.0, 0.72), (s * 0.4, -0.04, 0.58), 0.05), POD, lumps=0.005)
    finish(sphere(f'hand{s}', (s * 0.43, -0.05, 0.55), 0.085), POD, lumps=0.005)

# ---------- felt cape: hangs from the shoulders behind the pod and flares to the sides ----------
bpy.ops.mesh.primitive_cone_add(vertices=56, radius1=0.62, radius2=0.41, depth=0.56, end_fill_type='NOTHING', location=(0, 0.04, 0.59))
cape = bpy.context.object
cape.name = 'cape'
cut_faces(cape, lambda c: c.y > -0.08)
cape.scale = (1, 0.85, 1)
cs = cape.modifiers.new('felt', 'SOLIDIFY')
cs.thickness = 0.02
finish(cape, FELT, subdiv=2, lumps=0.012)

# ---------- twisted jute twine round the neck, crossing in front of the peas ----------
curve = bpy.data.curves.new('twine', 'CURVE')
curve.dimensions = '3D'
curve.bevel_depth = 0.0065
curve.bevel_resolution = 2
for strand in range(2):
    spl = curve.splines.new('POLY')
    n = 240
    spl.points.add(n - 1)
    for i in range(n):
        t = 2 * math.pi * i / (n - 1)
        twist = 26 * t + strand * math.pi
        rad = Vector((math.cos(t) * 0.37, math.sin(t) * 0.3, 0))
        off = rad.normalized() * math.cos(twist) * 0.007 + Vector((0, 0, math.sin(twist) * 0.007))
        p = rad + off + Vector((0, -0.03, 0.88))
        spl.points[i].co = (p.x, p.y, p.z, 1)
twine = bpy.data.objects.new('twine', curve)
scene.collection.objects.link(twine)
twine.data.materials.append(TWINE)
for o in scene.objects:
    o.select_set(o.type == 'CURVE')
bpy.context.view_layer.objects.active = twine
bpy.ops.object.convert(target='MESH')
knot = sphere('knot', (-0.36, -0.12, 0.88), 0.022, scale=(1, 1, 0.8))
finish(knot, TWINE, lumps=0.003)

# ---------- export ----------
for o in scene.objects:
    o.select_set(o.type == 'MESH')
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)

# ---------- preview render, framed like the sprite ----------
if OUT_PNG:
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = hex_rgba('#d8d4cc')
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.25
    scene.world = world
    bpy.ops.mesh.primitive_plane_add(size=10)
    bpy.context.object.data.materials.append(material('desk', '#ece6dc', rough=0.85))

    def aim(o, target):
        o.rotation_euler = (Vector(target) - o.location).to_track_quat('-Z', 'Y').to_euler()

    bpy.ops.object.camera_add(location=(-0.55, -4.2, 1.05))
    cam = bpy.context.object
    cam.data.lens = 85
    aim(cam, (0, 0, 0.82))
    scene.camera = cam
    for loc, energy, size, col in [((-2.2, -2.6, 3.0), 260, 3.0, (1, 0.96, 0.9)), ((2.6, -1.0, 1.6), 80, 2.0, (0.9, 0.95, 1)), ((0.5, 2.5, 2.5), 140, 2.0, (1, 1, 1))]:
        bpy.ops.object.light_add(type='AREA', location=loc)
        lt = bpy.context.object
        lt.data.energy, lt.data.size, lt.data.color = energy, size, col
        aim(lt, (0, 0, 0.8))
    scene.render.engine = 'BLENDER_EEVEE'
    scene.view_settings.view_transform = 'Standard'
    scene.render.resolution_x, scene.render.resolution_y = 764, 1024
    scene.render.filepath = OUT_PNG
    bpy.ops.render.render(write_still=True)
