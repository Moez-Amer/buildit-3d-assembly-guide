# Builds the hardware models for the 3D viewer and exports them as one glTF file.
# Run:  blender -b --factory-startup --python assets/blender/hardware.py
# Writes web/public/models/hardware.glb (what the app loads) and assets/blender/hardware.blend (to open and edit by hand).
#
# Conventions (the viewer relies on them, see web/src/viewer/parts3d.js):
# - axes are the viewer's (y up), not Blender's: the export does not convert them, so in Blender the models lie on their side
# - units are millimetres, one object per hardware kind, named like the kind ("cam_lock", "screw", ...)
# - built along +x: x > 0 is outside the board (the head), x < 0 goes into the hole; origin = the board surface
# - children named "head" scale evenly with the diameter; children named "shaft" stretch along x with the length
#   and across with the diameter; "body" keeps its size. d0 / l0 (custom properties) = the size it is drawn at
# - "arm" keeps its size too; the viewer slides it sideways to meet the mounting plate (a hinge's arm and housing)
# - a child with a "style" ("mount=clip-on") is one form of the fitting: the viewer keeps it only when the part's
#   style says so (styles and their defaults: STYLES in web/src/guide.js)
# - materials are only names (zinc, steel, beech, black, dark, plastic): the viewer swaps in its own materials
# - keep each kind under about 2,000 triangles: hundreds of pieces can be on screen at once on a phone
import bpy, bmesh, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'web', 'public', 'models', 'hardware.glb')
TAU = math.pi * 2

bpy.ops.wm.read_factory_settings(use_empty=True)
MATS = {}
def mat(name, rgb):
    if name not in MATS:
        m = bpy.data.materials.new(name)
        m.diffuse_color = (*rgb, 1)
        MATS[name] = m
    return MATS[name]
COL = {'zinc': (0.85, 0.86, 0.88), 'steel': (0.66, 0.69, 0.71), 'beech': (0.91, 0.8, 0.57), 'black': (0.16, 0.17, 0.18),
       'dark': (0.18, 0.2, 0.22), 'plastic': (0.9, 0.89, 0.87)}

def revolve(name, rows, seg, material, sharp=(), cap0=True, cap1=True):
    """A turned shape around the x axis. rows = [(x, r)] or [(x, r(u))] with u = angle; sharp = row indices with a hard
    edge (the ring is doubled so its normals split); caps close the first and last row."""
    verts, faces, rings = [], [], []
    def ring(x, r):
        start = len(verts)
        for i in range(seg):
            u = TAU * i / seg
            rr = r(u) if callable(r) else r
            verts.append((x, rr * math.cos(u), rr * math.sin(u)))
        return start
    prev = None
    for j, (x, r) in enumerate(rows):
        cur = ring(x, r)
        if prev is not None:
            for i in range(seg):
                a, b = prev + i, prev + (i + 1) % seg
                c, d = cur + (i + 1) % seg, cur + i
                faces.append((a, b, c, d))
        rings.append(cur)
        prev = ring(x, r) if j in sharp else cur
    def cap(x, r, flip):
        start = ring(x, r); centre = len(verts); verts.append((x, 0, 0))
        for i in range(seg):
            a, b = start + i, start + (i + 1) % seg
            faces.append((centre, b, a) if flip else (centre, a, b))
    if cap0 and rows[0][1] != 0: cap(*rows[0], False)
    if cap1 and rows[-1][1] != 0: cap(*rows[-1], True)
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if abs(v.co.y) < 1e-6 and abs(v.co.z) < 1e-6], dist=1e-5)  # pointed tips
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    me.materials.append(mat(material, COL[material]))
    return me

def box(name, size, at, material):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = (v.co.x * size[0] + at[0], v.co.y * size[1] + at[1], v.co.z * size[2] + at[2])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(mat(material, COL[material]))
    return me

def flat(name, pts, x, material):
    """A flat decal in the y-z plane at height x, facing +x (cross recesses, arrows, hex sockets)."""
    me = bpy.data.meshes.new(name)
    n = len(pts)  # two faces back to back, so it shows from either side
    me.from_pydata([(x, y, z) for y, z in pts] * 2, [], [list(range(n)), list(range(2 * n - 1, n - 1, -1))])
    me.materials.append(mat(material, COL[material]))
    return me

def thread(x0, x1, core, depth, pitch, seg=12, tip=0.0, per=5):
    """Rows for a threaded rod from x0 (end) to x1: the radius follows a helix; tip = length of a point at x0;
    per = rows per turn (fewer = fewer triangles)."""
    rows, steps = [], max(2, int(abs(x1 - x0) / (pitch / per)))
    for k in range(steps + 1):
        x = x0 + (x1 - x0) * k / steps
        taper = 1.0 if tip <= 0 else min(1.0, (x - x0) / tip)
        rows.append((x, (lambda x, taper: lambda u: (core + depth * abs(((x / pitch + u / TAU) % 1) * 2 - 1)) * taper)(x, taper)))
    return rows

def kind(name, parts, d0=None, l0=None):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    if d0: root['d0'] = d0
    if l0: root['l0'] = l0
    for key, meshes in parts.items():  # key = "role" or "role:style", e.g. "arm:mount=clip-on"
        role, _, style = key.partition(':')
        holder = bpy.data.objects.new(f'{name}.{role}.{style}' if style else f'{name}.{role}', None); holder.parent = root
        bpy.context.scene.collection.objects.link(holder)
        holder['role'] = role
        if style: holder['style'] = style
        for me in meshes:
            ob = bpy.data.objects.new(me.name, me); ob.parent = holder
            bpy.context.scene.collection.objects.link(ob)
    return root

def disc_pts(r, n, rot=0):
    return [(r * math.cos(rot + TAU * i / n), r * math.sin(rot + TAU * i / n)) for i in range(n)]

# ---- wooden dowel: fluted, chamfered ends; 40 % goes into the first board
def dowel():
    L, R, f = 30.0, 4.0, 0.4
    flute = lambda u: R - f * max(0.0, math.cos(8 * u)) ** 8
    x0, x1 = -L * 0.4, L * 0.6
    rows = [(x0, R - 0.9), (x0 + 0.9, flute)] + [(x0 + 0.9 + (L - 1.8) * k / 6, flute) for k in range(1, 6)] + [(x1 - 0.9, flute), (x1, R - 0.9)]
    return kind('dowel', {'shaft': [revolve('dowel', rows, 40, 'beech')]}, d0=8, l0=30)

# ---- cam screw (the pin a cam lock grabs): thread into the first board, hex collar, shank, neck, ball head
def cam_screw():
    meshes = [revolve('cs.thread', thread(-11, 0, 2.2, 0.55, 1.8, seg=12, tip=1.2), 12, 'steel', cap1=False)]
    meshes.append(revolve('cs.collar', [(0, 5.2), (1.6, 5.2)], 6, 'zinc', sharp=(0, 1)))
    meshes.append(revolve('cs.shank', [(1.6, 3.3), (22.6, 3.3), (23.6, 2.4), (27.4, 2.4)], 20, 'zinc', sharp=(0,)))
    ball = [(27.4 + 8.4 * k / 10, 4.4 * math.sqrt(max(0.0, 1 - ((k / 10) * 2 - 1) ** 2))) for k in range(11)]
    meshes.append(revolve('cs.ball', ball, 20, 'zinc'))
    return kind('cam_screw', {'body': meshes})

# ---- cam lock: round housing in the broad face, slot and arrow on top, opening on the side for the screw head
def cam_lock():
    top = 0.6
    body = revolve('cl.body', [(-12, 7.1), (-11.6, 7.5), (top - 0.5, 7.5), (top, 7.0)], 32, 'zinc', sharp=(2,))
    slot = box('cl.slot', (0.2, 1.4, 10.5), (top + 0.05, 0, 0), 'dark')
    arrow = flat('cl.arrow', [(4.0, 0), (2.0, 2.0), (2.0, -2.0)], top + 0.06, 'dark')
    notch = box('cl.notch', (6.0, 3.0, 7.5), (-5.0, 6.4, 0), 'dark')
    return kind('cam_lock', {'body': [body, slot, arrow, notch]})

# ---- wood screw: pan head with a cross recess, sharp threaded shank
def screw():
    head = revolve('sc.head', [(0, 3.6), (0.7, 3.6), (1.3, 3.2), (1.6, 2.6), (1.7, 0)], 24, 'zinc', sharp=(0,), cap1=False)
    c1 = box('sc.x1', (0.2, 4.0, 0.8), (1.62, 0, 0), 'dark')
    c2 = box('sc.x2', (0.2, 0.8, 4.0), (1.62, 0, 0), 'dark')
    shaft = revolve('sc.shaft', thread(-16, 0, 1.35, 0.55, 1.5, seg=12, tip=3.2), 12, 'steel', cap1=False)
    return kind('screw', {'head': [head, c1, c2], 'shaft': [shaft]}, d0=3.8, l0=16)

# ---- Allen bolt: round black head with a hex socket, threaded shaft
def allen_bolt():
    head = revolve('ab.head', [(0, 5.1), (5.4, 5.1), (6.0, 4.5), (6.0, 0)], 28, 'black', sharp=(0,), cap1=False)
    sock = flat('ab.socket', disc_pts(1.9, 6, math.pi / 6), 6.03, 'dark')
    shaft = revolve('ab.shaft', [(-30, 2.4)] + thread(-29.6, 0, 2.55, 0.45, 1.0, seg=10, per=3)[1:], 10, 'steel', cap1=False)
    return kind('allen_bolt', {'head': [head, sock], 'shaft': [shaft]}, d0=6, l0=30)

# ---- drawer knob: mushroom head on a neck, with its screw stub
def knob():
    r = 15.0
    prof = [(0, 4.5), (3.0, 4.2), (7.0, 4.8), (11.0, 9.5), (14.5, 13.6), (17.5, r), (20.0, 14.4), (22.5, 11.5), (24.3, 6.5), (25.0, 0)]
    head = revolve('kn.head', prof, 36, 'zinc', cap1=False)
    stub = revolve('kn.stub', thread(-12, 0, 1.6, 0.4, 1.4, seg=10, tip=1.5), 10, 'steel', cap1=False)
    return kind('knob', {'head': [head, stub]}, d0=30, l0=25)

# ---- adjustable foot: threaded stud into the board, black pad with a knurled rim
def foot():
    R = 16.0
    knurl = lambda u: R - 0.9 * max(0.0, math.cos(24 * u)) ** 2
    pad = revolve('ft.pad', [(0, 9.0), (0.8, R - 1.5), (1.6, knurl), (10.0, knurl), (11.4, R - 1.2), (12.0, 10.0), (12.0, 0)], 72, 'black', cap1=False)
    stud = revolve('ft.stud', thread(-20, 0, 3.55, 0.6, 1.25, seg=10, tip=0.8, per=3), 10, 'steel', cap1=False)
    return kind('foot', {'head': [pad], 'shaft': [stud]}, d0=32, l0=20)

# ---- cover cap: low dome over a hole or bolt head, with the plug that holds it
def cap():
    R = 7.0
    dome = revolve('cp.dome', [(0, R), (0.9, R), (1.8, R * 0.86), (2.5, R * 0.55), (2.8, 0)], 28, 'plastic', sharp=(0,), cap1=False)
    plug = revolve('cp.plug', [(-6, 2.6), (-5.4, 3.2), (0, 3.2)], 16, 'plastic', cap1=False)
    return kind('cap', {'head': [dome, plug]}, d0=14)

# ---- helpers for pressed-steel fittings: flat outlines given a thickness, parts turned to another axis
def prism(name, pts, axis, a0, a1, material):
    """An outline [(u, v)] extruded from a0 to a1 along axis 'x' (outline in y-z), 'y' (outline in x-z) or 'z' (in x-y)."""
    put = {'x': lambda u, v, a: (a, u, v), 'y': lambda u, v, a: (u, a, v), 'z': lambda u, v, a: (u, v, a)}[axis]
    n = len(pts)
    verts = [put(u, v, a0) for u, v in pts] + [put(u, v, a1) for u, v in pts]
    faces = [list(range(n - 1, -1, -1)), list(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.validate()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    me.materials.append(mat(material, COL[material]))
    return me

def moved(me, fn):
    """Move every vertex of a mesh: fn((x, y, z)) -> (x, y, z). Used to stand a model built along +x on another axis."""
    for v in me.vertices: v.co = fn(tuple(v.co))
    me.update()
    return me

def rounded(cy, cz, hy, hz, r, n=4):
    """Outline of a rectangle (centre cy, cz; half sizes hy, hz) with corner radius r, in the y-z plane."""
    pts = []
    for sy, sz, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append((cy + sy * (hy - r) + r * math.cos(a), cz + sz * (hz - r) + r * math.sin(a)))
    return pts

def pan_head(name, at, axis, r=3.6):
    """A screw head with a cross recess, sitting on a surface at 'at', facing +axis ('x' or 'z')."""
    meshes = [revolve(name, [(0, r), (0.7, r), (1.3, r * 0.89), (1.6, r * 0.72), (1.7, 0)], 20, 'zinc', sharp=(0,), cap1=False),
              box(name + '.x1', (0.2, r * 1.1, 0.8), (1.62, 0, 0), 'dark'), box(name + '.x2', (0.2, 0.8, r * 1.1), (1.62, 0, 0), 'dark')]
    turn = (lambda p: (p[0] + at[0], p[1] + at[1], p[2] + at[2])) if axis == 'x' else (lambda p: (-p[2] + at[0], p[1] + at[1], p[0] + at[2]))
    return [moved(me, turn) for me in meshes]

def chamfered(cy, cz, hy, hz, c):
    """Outline of a rectangle (centre cy, cz; half sizes hy, hz) with its corners cut off by c, in the y-z plane."""
    return [(cy + hy - c, cz - hz), (cy + hy, cz - hz + c), (cy + hy, cz + hz - c), (cy + hy - c, cz + hz), (cy - hy + c, cz + hz),
            (cy - hy, cz + hz - c), (cy - hy, cz - hz + c), (cy - hy + c, cz - hz)]

def stadium(x0, x1, w, n=6):
    """Outline of a slot from x0 to x1, w wide, with round ends, in the x-y plane (for 'z' prisms)."""
    r = w / 2; pts = []
    for k in range(n + 1):
        a = -math.pi / 2 + math.pi * k / n; pts.append((x1 - r + r * math.cos(a), r * math.sin(a)))
    for k in range(n + 1):
        a = math.pi / 2 + math.pi * k / n; pts.append((x0 + r + r * math.cos(a), r * math.sin(a)))
    return pts

# ---- concealed (cup) hinge, door closed: the cup sits in a 35 mm hole in the door, the arm runs straight out of the door
# along +x and lies on the mounting plate on the side panel. The door edge is towards -z (22.5 mm from the cup centre),
# the side panel's face 24.5 mm from it (the viewer slides the arm to where the plate really is), the plate's centre 37 mm
# out from the door. The two cup screws go in at y = ±24, z = +6 (separate pieces in a guide).
# Styles: flange "plate" (flat, corners cut off) or "round" (rounded ends); mount "slide-on" (open fork at the arm's end
# that slides under the plate's fixing screw) or "clip-on" (a release lever instead, no screw).
def hinge():
    body, arm = [], []
    # cup: a round pot in the door (only its rim shows above the board, which the viewer draws solid: a steel floor inside
    # a dark ring stands for the pot)
    body.append(revolve('hg.cup', [(-11.3, 15.2), (-10.5, 16.0), (0, 16.0), (0, 19.8), (1.0, 19.8), (1.3, 19.2)], 32, 'zinc', sharp=(2, 3, 4)))
    body.append(flat('hg.wall', disc_pts(16.6, 32), 1.32, 'dark'))
    body.append(flat('hg.floor', disc_pts(14.8, 32), 1.34, 'steel'))
    holes = lambda tag: [flat(f'hg.hole{tag}{s}', [(y + 24 * s, z + 6) for y, z in disc_pts(1.7, 10)], 2.72, 'dark') for s in (1, -1)]
    plate = [prism('hg.flange', chamfered(0, 6, 32, 9, 5), 'x', 1.36, 2.7, 'zinc')] + holes('p')
    band = [prism('hg.band', rounded(0, 6, 31, 7.5, 7.4, n=6), 'x', 1.36, 2.7, 'zinc')] + holes('r')
    # housing: rises out of the cup towards the door edge, with the two pins of the linkage
    housing = [(-10, -16), (-10, -5), (-2, -2.5), (3.5, -3), (8, -5.5), (10.8, -9.5), (11, -13.5), (9, -17.5), (4.5, -19.3), (-1, -19.3)]
    arm.append(prism('hg.housing', housing, 'y', -6.6, 6.6, 'zinc'))
    for i, (x, z) in enumerate(((4.5, -15.5), (8.3, -10))):
        arm.append(moved(revolve(f'hg.pin{i}', [(-7.4, 1.5), (7.4, 1.5)], 10, 'steel'), lambda p, x=x, z=z: (p[1] + x, p[0], p[2] + z)))
    # arm: a U-shaped channel, top (web) away from the side panel, its two sides over the plate's raised middle
    web = [(7, -8.6), (12, -12.2), (17, -12.8), (60, -12.8), (61.5, -13.4), (61.5, -14), (17, -14), (12, -13.4), (7, -9.8)]
    arm.append(prism('hg.web', web, 'y', -7.2, 7.2, 'zinc'))
    side = [(10, -13), (60, -13), (60, -17.5), (57, -21.3), (22, -21.3), (15, -16)]
    arm.append(prism('hg.side1', side, 'y', 6.0, 7.2, 'zinc'))
    arm.append(prism('hg.side2', side, 'y', -7.2, -6.0, 'zinc'))
    arm += pan_head('hg.adjust', (24, 0, -12.8), 'z', r=3.2)   # side adjustment (moves the door left and right)
    arm.append(prism('hg.slot', stadium(33, 43, 4.2), 'z', -12.75, -12.7, 'dark'))  # oval slot (depth)
    # slide-on: open fork at the end; clip-on: a lever lying on the arm, lifted at its end
    tip = [(49.6 + 2.1 * math.cos(math.radians(a)), 2.1 * math.sin(math.radians(a))) for a in range(90, 271, 30)]
    fork = [prism('hg.fork', [(61.6, 2.1)] + tip + [(61.6, -2.1)], 'z', -12.75, -12.7, 'dark')]
    lever = [prism('hg.lever', [(46, -12.8), (55, -12.8), (60.5, -11.4), (60.5, -10.6), (55, -12.0), (46, -12.0)], 'y', -5.2, 5.2, 'zinc'),
             prism('hg.grip', [(x, y) for x, y in stadium(47, 53, 2.4)], 'z', -11.95, -11.9, 'dark')]
    return kind('hinge', {'body': body, 'body:flange=plate': plate, 'body:flange=round': band, 'arm': arm,
                          'arm:mount=slide-on': fork, 'arm:mount=clip-on': lever})

# ---- mounting plate for the hinge, on the side panel's inner face, with a raised middle that runs front to back (z) for
# the arm to sit on; the front (where the door is) is +z. Styles: plate "cross" (screws up and down, 32 mm apart) or
# "straight" (screws in line, front and back); mount "slide-on" (the fixing screw at the back of the raised middle, standing
# proud so the arm's fork slides under its head) or "clip-on" (a groove at the front where the arm hooks on).
def hinge_plate():
    ridge = [prism('hp.ridge', rounded(0, 0, 5.5, 18, 2.5), 'x', 1.6, 10.5, 'zinc')]
    cross = [(-6.5, -20), (6.5, -20), (6.5, -7), (18, -7), (21, -4), (21, 4), (18, 7), (6.5, 7), (6.5, 20), (-6.5, 20),
             (-6.5, 7), (-18, 7), (-21, 4), (-21, -4), (-18, -7), (-6.5, -7)]
    crossed = [prism('hp.cross', cross, 'x', 0, 1.6, 'zinc')]
    for s in (1, -1): crossed += pan_head(f'hp.screw{s}', (1.6, 16 * s, 0), 'x', r=3.8)
    straight = [prism('hp.long', rounded(0, -1, 6.5, 30, 3), 'x', 0, 1.6, 'zinc')]
    for z in (23, -24): straight += pan_head(f'hp.inline{z}', (1.6, 0, z), 'x', r=3.8)
    fix = [moved(revolve('hp.shank', [(10.5, 1.9), (11.8, 1.9)], 10, 'steel'), lambda p: (p[0], p[1], p[2] - 13))]
    fix += pan_head('hp.fix', (11.8, 0, -13), 'x', r=3.4)
    groove = [prism('hp.groove', [(-5.6, 9), (5.6, 9), (5.6, 11.5), (-5.6, 11.5)], 'x', 10.5, 10.53, 'dark')]
    return kind('hinge_plate', {'body': ridge, 'body:plate=cross': crossed, 'body:plate=straight': straight,
                                'body:mount=slide-on': fix, 'body:mount=clip-on': groove})

for make in (dowel, cam_screw, cam_lock, screw, allen_bolt, knob, foot, cap, hinge, hinge_plate):
    make()

# report the triangle budget per kind
for root in [o for o in bpy.data.objects if o.parent is None]:
    tris = sum(sum(len(p.vertices) - 2 for p in ob.data.polygons) for ob in bpy.data.objects if ob.type == 'MESH' and ob.parent and ob.parent.parent == root)
    print(f'{root.name:12s} {tris:6d} triangles')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'hardware.blend'))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=False, export_extras=True,
                          export_apply=True, export_normals=True, export_materials='EXPORT', export_texcoords=False)
print('wrote', os.path.abspath(OUT), os.path.getsize(OUT), 'bytes')
