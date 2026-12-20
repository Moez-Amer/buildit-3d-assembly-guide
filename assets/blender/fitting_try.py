# Runs one try of a fitting model (Blender code written from a manual's drawing), checks it and renders it.
# Run by scripts/fittings.mjs inside a sandbox (no network, writes only in <out>):
#   blender -b --factory-startup --python assets/blender/fitting_try.py -- <code.py> <out> <spec.json>
# spec = {kind, size: [x, y, z] or null, along: "y"|"z"|null, screws: [[y, z], ...], forms: {choice: [values]}}
# Writes <out>/result.json ({ok, problems, notes, tris, size}), <out>/view-*.png and <out>/model.glb.
import bpy, itertools, json, math, os, sys, traceback
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
code_file, out, spec_file = (os.path.abspath(a) for a in argv[:3])
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
bpy.ops.wm.read_factory_settings(use_empty=True)
from lib import *  # noqa: E402,F403

spec = json.load(open(spec_file))
kind_name = spec['kind']
result = {'ok': False, 'problems': [], 'notes': [], 'tris': {}, 'size': None}
ROLES = {'body', 'head', 'shaft', 'arm', 'mid', 'end_a', 'end_b'}
MATERIALS = {'zinc', 'steel', 'dark', 'black', 'plastic', 'beech'}
LIMIT = 2000

def finish():
    result['ok'] = not result['problems']
    json.dump(result, open(os.path.join(out, 'result.json'), 'w'), indent=1)
    sys.exit(0)

try:
    ns = {}
    exec('from lib import *', ns)
    exec(compile(open(code_file).read(), 'model.py', 'exec'), ns)
    root = ns['build']()
except SystemExit:
    raise
except Exception:
    result['problems'].append('the code failed: ' + traceback.format_exc()[-1200:])
    finish()

if not root or getattr(root, 'name', None) != kind_name or root.parent is not None:
    result['problems'].append(f'build() must return kind({kind_name!r}, ...), the model\'s top object')
    finish()

holders = list(root.children)
def style_of(h):
    s = h.get('style', '')
    return [tuple(p.split('=', 1)) for p in s.split('&')] if s else []
for h in holders:
    if h.get('role') not in ROLES: result['problems'].append(f'piece "{h.name}" has the role {h.get("role")!r}; allowed: {", ".join(sorted(ROLES))}')
    if any(len(p) != 2 for p in style_of(h)): result['problems'].append(f'piece "{h.name}" has a form that is not "choice=value": {h.get("style")!r}')

forms = spec.get('forms') or {}
used = {}
for h in holders:
    for p in style_of(h):
        if len(p) == 2: used.setdefault(p[0], set()).add(p[1])
for c, vals in forms.items():
    for v in vals:
        if v not in used.get(c, set()): result['problems'].append(f'no piece for the form {c}={v}')
for c, vals in used.items():
    extra = vals - set(forms.get(c, []))
    if extra: result['problems'].append(f'pieces for forms nobody asked for: {", ".join(f"{c}={v}" for v in sorted(extra))}')

meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes:
    if o.parent not in holders: result['problems'].append(f'mesh "{o.name}" is not inside a piece of kind(): pass it in the parts dict'); continue
    for m in o.data.materials:
        if m is None or m.name.split('.')[0] not in MATERIALS: result['problems'].append(f'mesh "{o.name}" uses the material {getattr(m, "name", None)!r}; allowed: {", ".join(sorted(MATERIALS))}')
    if any(abs(v) > 1e-6 for v in (*o.location, *o.rotation_euler)) or any(abs(v - 1) > 1e-6 for v in o.scale):
        result['problems'].append(f'mesh "{o.name}" is moved, turned or scaled as an object: put its points where they belong instead')

def shown(h, combo):
    return all(combo.get(k) == v for k, v in style_of(h))

def tris(objs):
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)

combos = [dict(zip(forms, vals)) for vals in itertools.product(*forms.values())] if forms else [{}]
default = {c: vals[0] for c, vals in forms.items()}
for combo in combos:
    objs = [o for o in meshes if o.parent in holders and shown(o.parent, combo)]
    n = tris(objs)
    label = '&'.join(f'{k}={v}' for k, v in combo.items()) or 'model'
    result['tris'][label] = n
    if n > LIMIT: result['problems'].append(f'{label} has {n} triangles (at most {LIMIT})')

objs = [o for o in meshes if o.parent in holders and shown(o.parent, default)]
pts = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
if not pts:
    result['problems'].append('the model has no geometry')
    finish()
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
ext = [round(hi[i] - lo[i], 1) for i in range(3)]
result['size'] = ext
if spec.get('size'):
    want = sorted(spec['size']); got = sorted(ext)
    off = [(g, w) for g, w in zip(got, want) if abs(g - w) > max(6, 0.35 * w)]
    msg = f'its size is {ext[0]} x {ext[1]} x {ext[2]} mm (x, y, z); the guide\'s traced shape is {spec["size"][0]} x {spec["size"][1]} x {spec["size"][2]} mm'
    (result['problems'] if off else result['notes']).append(msg + (': too far apart' if off else ''))
if hi.x < 0.5: result['problems'].append('nothing stands out of the board (all of it is at x < 0.5): +x points out of the board')
if lo.x < -40: result['notes'].append(f'it reaches {round(-lo.x)} mm into the board')
if spec.get('along'):
    a = spec['along']
    if root.get('along') != a or not root.get('l0'): result['problems'].append(f"it is long: pass l0=<drawn length> and along='{a}' to kind()")
    if not any(h.get('role') == 'mid' for h in holders): result['problems'].append("it is long: its middle needs the role 'mid' so it can stretch")
    if root.get('l0') and abs(root['l0'] - ext['xyz'.index(a)]) > max(10, 0.15 * root['l0']): result['notes'].append(f"l0 = {root['l0']} but it is drawn {ext['xyz'.index(a)]} mm long along {a}")

# the holes for the guide's screws: some dark mark or opening near each spot (a note only: the drawing wins)
dark = [o.matrix_world @ v.co for o in objs for v in o.data.vertices if any(m and m.name.split('.')[0] == 'dark' for m in o.data.materials)]
for y, z in spec.get('screws') or []:
    near = min((math.hypot(p.y - y, p.z - z) for p in dark), default=None)
    if near is None or near > 4.5: result['notes'].append(f'no hole drawn near the guide\'s screw at y={y}, z={z}')

# ---- pictures: on a board (x < 0), in the app's axes turned to Blender's (y up → z up)
COL['wood'] = (0.93, 0.85, 0.72)
W = bpy.data.objects.new('W', None); bpy.context.scene.collection.objects.link(W)
W.rotation_euler = (math.pi / 2, 0, 0)
root.parent = W
c = (lo + hi) / 2; R = max(max(ext), 20) / 2
board = bpy.data.objects.new('board', box('board', (12, ext[1] + 50, ext[2] + 50), (-6, c.y, c.z), 'wood'))
bpy.context.scene.collection.objects.link(board); board.parent = W

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
sh = scene.display.shading
sh.light = 'STUDIO'; sh.color_type = 'MATERIAL'; sh.show_cavity = True; sh.cavity_type = 'BOTH'
sh.show_object_outline = True; sh.show_specular_highlight = True
scene.world = bpy.data.worlds.new('w'); scene.world.color = (1, 1, 1)
scene.view_settings.view_transform = 'Standard'
scene.render.resolution_x, scene.render.resolution_y = 640, 480
scene.render.image_settings.file_format = 'PNG'
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
cam.data.lens = 50; cam.data.clip_start = 1; cam.data.clip_end = 20000
tgt = bpy.data.objects.new('tgt', None); scene.collection.objects.link(tgt)
con = cam.constraints.new('TRACK_TO'); con.target = tgt; con.track_axis = 'TRACK_NEGATIVE_Z'; con.up_axis = 'UP_Y'
app = lambda p: Vector((p[0], -p[2], p[1]))

def show(combo):
    for h in holders: h.hide_render = not shown(h, combo)
    for o in meshes:
        if o.parent in holders: o.hide_render = o.parent.hide_render

def shot(name, d, at=None, r=None):
    at, r = at or c, r or R
    cam.location = app((at.x + d[0] * r, at.y + d[1] * r, at.z + d[2] * r)); tgt.location = app(tuple(at))
    scene.render.filepath = os.path.join(out, f'view-{name}.png')
    bpy.ops.render.render(write_still=True)

show(default)
shot('corner', (2.6, 1.8, 3.0))
shot('face', (4.4, 0.25, 0.35))
shot('edge', (1.2, 0.9, 4.3))
# a close look at one end of a long part (its profile and end piece), or closer in on a small one
long_axis = max(range(3), key=lambda i: ext[i])
r_end = max(sorted(ext)[1], 12)
end = c.copy(); end[long_axis] = hi[long_axis] - r_end * 0.8
shot('detail', (2.4, 1.8, 2.6), at=end, r=r_end * 1.1)
for ch, vals in forms.items():
    for v in vals[1:]:
        show({**default, ch: v}); shot(f'{ch}={v}', (2.6, 1.8, 3.0))
show(default)

# the model alone, for a look in the app
root.parent = None
for o in bpy.data.objects: o.select_set(False)
for o in [root, *root.children_recursive]: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'model.glb'), export_format='GLB', use_selection=True, export_yup=False,
                          export_extras=True, export_apply=True, export_normals=True, export_materials='EXPORT', export_texcoords=False)
finish()
