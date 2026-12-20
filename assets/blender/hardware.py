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
# - keep each kind under about 2,000 triangles per form: hundreds of pieces can be on screen at once on a phone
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
# Modelled after a manual's drawing of a standard 35 mm hinge: a drawn cup with its flange as one pressed shell, a folded
# arm with real links and an adjusting screw, a plate with a raised slide rail and its own screws.
# Styles: flange "plate" (ears with cut corners) or "round" (ears with round ends); mount "slide-on" (open fork at the
# arm's end that slides under the plate's clamp screw) or "clip-on" (closed end with a release lever, no clamp screw).

class _Press:
    """Pressed parts built from connected sheets. Shared points are welded, so punched openings have real edges."""
    def __init__(self):
        self.verts, self.index, self.faces, self.finish, self.hard = [], {}, [], [], set()

    def vertex(self, p):
        p = tuple(round(float(v), 6) for v in p)
        if p not in self.index:
            self.index[p] = len(self.verts); self.verts.append(p)
        return self.index[p]

    def face(self, pts, material='zinc', smooth=False):
        ids = []
        for p in pts:
            i = self.vertex(p)
            if not ids or ids[-1] != i: ids.append(i)
        if len(ids) > 1 and ids[0] == ids[-1]: ids.pop()
        if len(ids) >= 3:
            self.faces.append(ids); self.finish.append((material, smooth))

    def strip(self, a, b, material='zinc', smooth=False, closed=False):
        assert len(a) == len(b)
        for i in range(len(a) if closed else len(a) - 1):
            j = (i + 1) % len(a)
            self.face([a[i], a[j], b[j], b[i]], material, smooth)

    def crease(self, pts, closed=False):
        for i in range(len(pts) if closed else len(pts) - 1):
            j = (i + 1) % len(pts)
            self.hard.add(tuple(sorted((self.vertex(pts[i]), self.vertex(pts[j])))))

    def mesh(self, name):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.verts, [], self.faces)
        slots = {}
        for material, _ in self.finish:
            if material not in slots:
                slots[material] = len(slots); me.materials.append(mat(material, COL[material]))
        for p, (material, smooth) in zip(me.polygons, self.finish):
            p.material_index = slots[material]; p.use_smooth = smooth
        bm = bmesh.new(); bm.from_mesh(me); bm.verts.index_update()
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        for e in bm.edges:
            if tuple(sorted((e.verts[0].index, e.verts[1].index))) in self.hard: e.smooth = False
        bm.to_mesh(me); bm.free(); me.update()
        return me

def turned(name, at, axis, rows, seg, material='zinc', sharp=()):
    """A profile [(h, r)] turned about 'axis' through 'at', with flat end faces."""
    p, rings = _Press(), []
    cx, cy, cz = at
    for h, r in rows:
        put = {'x': lambda a, b: (cx + h, cy + a, cz + b), 'y': lambda a, b: (cx + a, cy + h, cz + b),
               'z': lambda a, b: (cx + a, cy + b, cz + h)}[axis]
        rings.append([put(a, b) for a, b in disc_pts(r, seg)])
    for a, b in zip(rings, rings[1:]): p.strip(a, b, material, True, True)
    p.face(rings[0], material); p.face(rings[-1], material)
    for i in sharp: p.crease(rings[i], True)
    return p.mesh(name)

def mark(name, pts, material='dark'):
    """A thin one-sided marking on a surface (it faces the side its points turn anticlockwise towards)."""
    me = bpy.data.meshes.new(name)
    me.from_pydata(pts, [], [list(range(len(pts)))])
    me.materials.append(mat(material, COL[material])); me.update()
    return me

def cross_recess(name, x, y, z, radius, angle=0.0):
    """A Phillips recess drawn as one outline, on a surface facing +z."""
    w = radius * 0.235
    outline = [(radius, -w), (radius, w), (w, w), (w, radius), (-w, radius), (-w, w), (-radius, w), (-radius, -w),
               (-w, -w), (-w, -radius), (w, -radius), (w, -w)]
    c, s = math.cos(angle), math.sin(angle)
    return mark(name, [(x + c * u - s * v, y + s * u + c * v, z) for u, v in outline])

def half_circle(cx, r, n=6):
    """Upper half circle, from its right end to its left end."""
    return [(cx + r * math.cos(math.pi * i / n), r * math.sin(math.pi * i / n)) for i in range(n + 1)]

def hinge_cup(round_ears=False):
    """The cup, its rolled mouth and both fixing ears as one shell, with the two screw holes punched through the ears."""
    p = _Press()
    outer_half = lambda r: [(r * math.sin(math.pi * i / 14), -r * math.cos(math.pi * i / 14)) for i in range(15)]
    # the drawn well is a little straighter at the sides than the round outside of the 35 mm cup
    half_well = [(0.00, -14.75), (3.32, -14.36), (6.37, -13.28), (8.94, -11.57), (10.75, -9.40), (11.50, -6.40),
                 (11.50, -3.20), (11.50, 0.00)]
    half_well += [(y, -z) for y, z in half_well[-2::-1]]
    well_half = lambda k: [(y * k, z * k) for y, z in half_well]

    def ear_half(d):   # the round rim running into the ear; point 10 must lie on the screw holes' centre line (z = 6)
        r = 18.35 - d
        rim = lambda angles: [(r * math.sin(math.radians(a)), -r * math.cos(math.radians(a))) for a in angles]
        if round_ears:
            e = 8.7 - d
            ear = [(19.90, -2.70 + d)] + [(22.0 + e * math.cos(math.radians(a)), 6.0 + e * math.sin(math.radians(a)))
                                          for a in (-90, -60, -30, 0, 30, 60, 90)] + [(13.25, 14.65 - d)]
        else:
            ear = [(19.90, -2.70 + d), (28.15, -2.70 + d), (29.88 - 0.70 * d, -2.00 + 0.70 * d), (30.60 - d, -0.30),
                   (30.60 - d, 6.00), (30.60 - d, 12.25), (29.88 - 0.70 * d, 13.96 - 0.70 * d), (28.15, 14.65 - d),
                   (13.25, 14.65 - d)]
        return rim((0, 15, 30, 45, 60, 75)) + ear + rim((145, 157, 169, 180))

    side = lambda x, outline, sign: [(x, sign * y, z) for y, z in outline]
    def screw_half(x, sign, radius, upper):
        k = 1 if upper else -1
        return [(x, sign * (24.0 + radius * math.cos(math.pi * i / 6)), 6.0 + k * radius * math.sin(math.pi * i / 6))
                for i in range(7)]

    outside_bottom, inside_floor = {}, {}
    for sign in (-1, 1):
        # deep drawn outside wall and the small radius at its closed end
        od0, od1, od2 = side(-11.50, outer_half(15.85), sign), side(-10.05, outer_half(17.40), sign), side(0.00, outer_half(17.40), sign)
        p.strip(od0, od1, 'steel', True); p.strip(od1, od2, 'zinc', True); p.crease(od1)
        outside_bottom[sign] = od0
        # the flange: straight edge, then a bright coined lip
        edge0, edge1, edge2 = side(0.00, ear_half(0.00), sign), side(0.98, ear_half(0.00), sign), side(1.42, ear_half(0.43), sign)
        p.strip(edge0, edge1, 'steel', True); p.strip(edge1, edge2, 'zinc', True); p.crease(edge1)
        # the inside wall of the cup, open down to its floor
        mouth, throat = side(1.42, well_half(1.068), sign), side(0.42, well_half(1.000), sign)
        wall, floor = side(-8.80, well_half(1.000), sign), side(-10.08, well_half(0.895), sign)
        p.strip(mouth, throat, 'zinc', True); p.strip(throat, wall, 'steel', True); p.strip(wall, floor, 'steel', True)
        p.crease(throat); p.crease(wall)
        inside_floor[sign] = floor
        # each ear is split along the screw holes' centre line, so the countersunk holes go through without booleans
        for upper in (False, True):
            hole0, hole1, hole2 = screw_half(0.00, sign, 2.12, upper), screw_half(0.34, sign, 2.12, upper), screw_half(1.42, sign, 3.62, upper)
            p.strip(hole0, hole1, 'dark', True); p.strip(hole1, hole2, 'steel', True); p.crease(hole1)
            if upper:
                p.face(edge0[10:][::-1] + hole0 + od2[9:]); p.face(edge2[10:][::-1] + hole2 + mouth[9:])
            else:
                p.face(edge0[:11] + hole0 + od2[9::-1]); p.face(edge2[:11] + hole2 + mouth[9::-1])
    p.face(outside_bottom[1] + outside_bottom[-1][-2:0:-1], 'steel')
    p.face(inside_floor[1] + inside_floor[-1][-2:0:-1], 'steel')
    return p.mesh('hg.cup_round' if round_ears else 'hg.cup')

def hinge_channel(fork=True):
    """The folded U-channel of the arm with its high cranked housing, in the closed hinge's frame. Cut into its flat part:
    the open fork for the plate's clamp screw (slide-on only), a window, and the bore of the front adjusting screw."""
    p = _Press()
    # three folds along the arm: top, outside shoulder, inside roof; then the lower edge of the cheeks
    top = [(3.10, 2.50), (8.05, 2.50), (10.05, 0.78), (12.95, -15.15), (14.65, -16.55), (46.60, -16.55)]
    shoulder = [(3.10, 1.80), (7.85, 1.80), (9.44, 0.40), (12.40, -15.60), (14.45, -17.25), (46.60, -17.25)]
    inside = [(3.10, 0.95), (7.47, 0.95), (8.60, 0.02), (11.55, -16.05), (14.00, -18.15), (46.60, -18.15)]
    lower = [(3.10, 0.95), (1.30, 0.95), (-0.65, -0.96), (-0.65, -7.10), (1.40, -9.10), (5.90, -10.90), (7.85, -16.45),
             (10.30, -20.30), (13.00, -21.25), (45.70, -21.25), (46.60, -20.35)]
    # each cut is a half outline from the centre line (y = 0) out; without the fork the end is closed
    end = ([(46.60, 2.95), (45.95, 2.30)] + [(35.95 + 2.30 * math.cos(math.radians(a)), 2.30 * math.sin(math.radians(a)))
                                             for a in (90, 120, 150, 180)]) if fork else [(46.60, 0.00)]
    window = [(31.55, 0.00), (31.55, 1.38), (30.90, 2.72), (29.75, 3.15), (24.75, 3.15), (23.55, 2.72), (22.95, 1.38), (22.95, 0.00)]
    adjust = half_circle(17.95, 1.94, 6)
    along = lambda profile, y: [(x, y, z) for x, z in profile]
    cut_at = lambda path, sign, z: [(x, sign * y, z) for x, y in path]
    sides = {}
    for sign in (-1, 1):
        t, o, u = along(top, sign * 7.15), along(shoulder, sign * 7.90), along(inside, sign * 6.35)
        lo, li = along(lower, sign * 7.90), along(lower, sign * 6.35)
        sides[sign] = (t, o, u, lo, li)
        p.face(o + lo[::-1], 'zinc'); p.face(u + li[:0:-1], 'steel')   # flat cheeks of the crank and the arm
        p.strip(lo, li, 'steel'); p.strip(t, o, 'zinc')
        upper_cuts, lower_cuts = [], []
        for path in (end, window, adjust):
            a, b = cut_at(path, sign, -16.55), cut_at(path, sign, -18.15)
            upper_cuts += a; lower_cuts += b
            p.strip(a, b, 'steel')
        p.face([t[4], t[5]] + upper_cuts + [(14.65, 0, -16.55)], 'zinc')   # top and underside of the flat part
        p.face([u[4], u[5]] + lower_cuts + [(14.00, 0, -18.15)], 'steel')
        p.face([lo[-1], o[-1], t[-1], upper_cuts[0], lower_cuts[0], u[-1], li[-1]], 'steel')   # the rear end
    # roof of the housing and its slope into the channel
    for k, material in ((0, 'zinc'), (2, 'steel')):
        a, b = sides[-1][k], sides[1][k]
        for i in range(3): p.face([a[i], a[i + 1], b[i + 1], b[i]], material)
        p.face([a[3], a[4], (14.65, 0, -16.55) if k == 0 else (14.00, 0, -18.15), b[4], b[3]], material)
    # turned-in edge at the housing's mouth; below it stays open, so the links show
    tm, om, um, lom, lim = sides[-1]
    tp, op, up, lop, lip = sides[1]
    p.face([tm[0], om[0], lom[0], um[0], up[0], lop[0], op[0], tp[0]], 'steel')
    return p.mesh('hg.channel' if fork else 'hg.channel_closed')

def hinge_link(name, a, b, radius, half_width, material):
    """A flat link with round bearing ends, between pivots a and b (x, z)."""
    dx, dz = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dz); c, s = dx / length, dz / length
    profile = [(a[0] + c * u - s * v, a[1] + s * u + c * v) for u, v in stadium(-radius, length + radius, radius * 2, n=7)]
    p = _Press()
    left, right = [(x, -half_width, z) for x, z in profile], [(x, half_width, z) for x, z in profile]
    p.face(left, material); p.face(right, material); p.strip(left, right, material, True, True)
    return p.mesh(name)

def hinge():
    arm = [hinge_link('hg.link_upper', (-4.25, 7.65), (2.65, -1.52), 2.30, 5.15, 'zinc'),
           hinge_link('hg.link_lower', (-5.90, -1.85), (3.85, -6.68), 2.03, 4.55, 'steel')]
    # cross pins with their rolled knuckles inside the cup; pins run along the door edge (y)
    arm.append(turned('hg.knuckle_upper', (-4.25, 0, 7.65), 'y', [(-11.65, 1.20), (-9.35, 1.20), (-9.35, 2.12), (-8.95, 2.55),
                      (8.95, 2.55), (9.35, 2.12), (9.35, 1.20), (11.65, 1.20)], 12, 'steel', sharp=(1, 2, 3, 4, 5, 6)))
    arm.append(turned('hg.knuckle_lower', (-5.90, 0, -1.85), 'y', [(-11.65, 1.22), (-7.30, 1.22), (-7.30, 2.28), (7.30, 2.28),
                      (7.30, 1.22), (11.65, 1.22)], 10, 'steel', sharp=(1, 2, 3, 4)))
    # flush rivets across the housing's two cheeks
    for i, (x, z) in enumerate(((2.65, -1.52), (3.85, -6.68))):
        arm.append(turned(f'hg.rivet{i}', (x, 0, z), 'y', [(-8.36, 1.12), (-7.91, 1.66), (7.91, 1.66), (8.36, 1.12)], 12, 'steel', sharp=(1, 2)))
        for sign in (-1, 1):
            pts = [(x + a, sign * 8.375, z + b) for a, b in disc_pts(0.53, 8)]
            arm.append(mark(f'hg.dimple{i}{"ab"[sign > 0]}', pts[::-1] if sign > 0 else pts))
    # the front adjusting screw (moves the door left and right): its mushroom foot runs in the plate's front slot
    arm.append(turned('hg.adjust', (17.95, 0, 0), 'z', [(-22.68, 2.94), (-22.43, 3.22), (-20.08, 3.22), (-20.08, 1.84), (-16.53, 1.84),
                      (-16.53, 3.12), (-16.25, 3.36), (-15.08, 3.36), (-14.43, 2.72)], 12, 'zinc', sharp=(2, 3, 4, 5, 6, 7)))
    arm.append(cross_recess('hg.adjust_drive', 17.95, 0, -14.407, 2.13, 0.18))
    # clip-on: a release lever lying on the closed end of the arm, lifted at its end
    lever = [prism('hg.lever', [(34, -16.55), (42, -16.55), (47.2, -15.2), (47.2, -14.4), (42, -15.75), (34, -15.75)], 'y', -5.2, 5.2, 'zinc'),
             prism('hg.grip', stadium(35, 41, 2.4), 'z', -15.75, -15.7, 'dark')]
    return kind('hinge', {'body:flange=plate': [hinge_cup()], 'body:flange=round': [hinge_cup(round_ears=True)], 'arm': arm,
                          'arm:mount=slide-on': [hinge_channel()], 'arm:mount=clip-on': [hinge_channel(fork=False)] + lever})

# ---- mounting plate for the hinge, on the side panel's inner face; +x out of the panel, +z towards the front (the door).
# Built in tooling coordinates (s, y, h): s = distance behind the closed door along the arm, y = up from the hinge centre,
# h = height above the side panel; the end maps every point into the plate's frame: (x, y, z) = (h, y, 37 - s).
# Styles: plate "cross" (wings with screws up and down, 32 mm apart) or "straight" (screws in line, front and back of the
# rail); mount "slide-on" (a clamp screw on the rail that the arm's fork slides under) or "clip-on" (the arm hooks into a
# catch at the rail's back, no clamp screw).
def plate_base(name, half):
    """The stamped base, two pressed steps round its edge; half(d) = its outline (s, y) for y >= 0, d = inset."""
    p = _Press()
    outline = lambda d: half(d) + [(s, -y) for s, y in reversed(half(d))]
    rings = [[(s, y, h) for s, y in outline(d)] for h, d in ((0.00, 0.00), (0.66, 0.00), (1.20, 0.54), (1.20, 1.00), (1.72, 1.43))]
    p.face(rings[0], 'steel')
    for i in range(len(rings) - 1): p.strip(rings[i], rings[i + 1], 'steel' if i == 0 else 'zinc', False, True)
    p.face(rings[-1], 'zinc')
    return p.mesh(name)

def plate_rail():
    """The raised slide rail; its front fork takes the foot of the arm's adjusting screw, behind it a round hole."""
    p = _Press()
    def edge(sign, h, width, bore):
        outer = [(55.00, 0.00), (55.00, width - 0.72), (54.28, width), (10.27, width), (9.55, width - 0.72), (9.55, 2.90),
                 (10.20, 2.23), (19.60, 2.23), (20.715, 1.931), (21.531, 1.115), (21.83, 0.00)]
        return [(s, sign * y, h) for s, y in outer], [(s, sign * y, h) for s, y in reversed(half_circle(27.25, bore, 6))]
    for sign in (-1, 1):
        bottom, bore0 = edge(sign, 4.65, 6.04, 2.02)
        wall, bore1 = edge(sign, 5.83, 6.04, 2.02)
        top, bore2 = edge(sign, 6.25, 5.62, 2.42)
        p.face(bottom + bore0, 'steel'); p.face(top + bore2, 'zinc')
        p.strip(bottom, wall, 'steel'); p.strip(wall, top, 'zinc')
        p.strip(bore0, bore1, 'dark', True); p.strip(bore1, bore2, 'steel', True); p.crease(bore1)
    return p.mesh('hp.rail')

def screw_head(name, s, y, h, radius, angle):
    return [turned(name, (s, y, h), 'z', [(0.00, radius * 0.95), (0.33, radius), (1.35, radius * 0.94), (1.94, radius * 0.73)], 16, 'zinc', sharp=(1,)),
            cross_recess(name + '_drive', s, y, h + 1.961, radius * 0.625, angle)]

def plate_screw(tag, s, y, angle):
    """A raised oblong pad with its slot and the screw that holds the plate to the panel (thread into the panel)."""
    p = _Press()
    ring = lambda length, width, h: [(s + v, y + u, h) for u, v in stadium(-length / 2, length / 2, width, n=6)]
    lower, upper = ring(11.75, 9.30, 1.72), ring(11.25, 8.65, 2.38)
    p.face(lower, 'steel'); p.strip(lower, upper, 'zinc', True, True); p.face(upper, 'zinc')
    slot = [(s + v, y + u, 2.397) for u, v in stadium(-5.43, 5.43, 5.55, n=5)][::-1]
    shank = revolve(f'hp.thread{tag}', thread(-12.0, 0.04, 1.86, 0.79, 2.0, seg=9, tip=2.60, per=3), 9, 'steel', cap0=False, cap1=True)
    moved(shank, lambda v: (s - v[2], y + v[1], v[0]))
    return [p.mesh(f'hp.pad{tag}'), mark(f'hp.slot{tag}', slot), shank] + screw_head(f'hp.head{tag}', s, y, 2.415, 4.24, angle)

def hinge_plate():
    def cross(d):   # a narrow spine that grows into the two wings
        return [(9.10 + d, 7.45 - d), (10.15 + d, 8.50 - d), (24.70, 8.50 - d), (26.40 + 0.40 * d, 9.25 - 0.45 * d),
                (27.55 + 0.80 * d, 11.30), (28.35 + d, 20.00 - 0.25 * d), (29.55 + 0.70 * d, 22.15 - 0.70 * d), (31.70, 23.15 - d),
                (42.30, 23.15 - d), (44.45 - 0.70 * d, 22.15 - 0.70 * d), (45.65 - d, 20.00 - 0.25 * d), (46.45 - 0.80 * d, 11.30),
                (47.60 - 0.40 * d, 9.25 - 0.45 * d), (49.30, 8.50 - d), (54.40 - d, 8.50 - d), (55.45 - d, 7.45 - d)]
    straight = lambda d: [(0.50 + d, 7.45 - d), (1.55 + d, 8.50 - d), (66.45 - d, 8.50 - d), (67.50 - d, 7.45 - d)]
    body = [mark('hp.recess', [(10.65, -3.51, 1.739), (32.00, -3.51, 1.739), (32.00, 3.51, 1.739), (10.65, 3.51, 1.739)])]
    # rolled shoulders carry the rail; the arm's folded cheeks straddle them
    for sign in (-1, 1):
        section = [(sign * 3.57, 1.72), (sign * 7.04, 1.72), (sign * 7.04, 2.37), (sign * 6.46, 2.95), (sign * 5.63, 2.95),
                   (sign * 5.63, 4.12), (sign * 6.02, 4.48), (sign * 6.02, 4.65), (sign * 3.57, 4.65)]
        body.append(prism(f'hp.shoulder{"ab"[sign > 0]}', section, 'x', 10.60, 54.00, 'steel'))
    body.append(box('hp.web', (21.90, 7.14, 2.93), (43.05, 0, 3.185), 'steel'))   # solid support under the clamp screw
    body.append(plate_rail())
    crossed = [plate_base('hp.cross', cross)] + plate_screw('a', 37.0, 16.0, 0.27) + plate_screw('b', 37.0, -16.0, -0.27)
    inline = [plate_base('hp.long', straight)] + plate_screw('f', 6.6, 0.0, 0.27) + plate_screw('r', 61.4, 0.0, -0.27)
    # slide-on: the clamp screw; its neck fits the arm's fork, its head clamps the arm's top
    clamp = [turned('hp.clamp_neck', (37.0, 0, 0), 'z', [(6.24, 1.98), (7.99, 1.98)], 12, 'steel'),
             turned('hp.clamp_washer', (37.0, 0, 0), 'z', [(7.99, 4.36), (8.38, 4.36)], 12, 'steel')]
    clamp += screw_head('hp.clamp', 37.0, 0, 8.38, 4.10, -0.18)
    catch = [mark('hp.catch', [(s, y, 6.26) for s, y in stadium(33.5, 41.5, 3.0)])]   # clip-on: the catch at the rail's back
    parts = {'body': body, 'body:plate=cross': crossed, 'body:plate=straight': inline, 'body:mount=slide-on': clamp, 'body:mount=clip-on': catch}
    for meshes in parts.values():
        for me in meshes: moved(me, lambda v: (v[2], v[1], 37.0 - v[0]))
    return kind('hinge_plate', parts)

for make in (dowel, cam_screw, cam_lock, screw, allen_bolt, knob, foot, cap, hinge, hinge_plate):
    make()

# report the triangle budget per kind, for its default form (a part shows one form; styles: STYLES in web/src/guide.js)
SHOWN = {'', 'mount=slide-on', 'flange=plate', 'plate=cross'}
for root in [o for o in bpy.data.objects if o.parent is None]:
    tris = sum(sum(len(p.vertices) - 2 for p in ob.data.polygons) for ob in bpy.data.objects
               if ob.type == 'MESH' and ob.parent and ob.parent.parent == root and ob.parent.get('style', '') in SHOWN)
    print(f'{root.name:12s} {tris:6d} triangles')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'hardware.blend'))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=False, export_extras=True,
                          export_apply=True, export_normals=True, export_materials='EXPORT', export_texcoords=False)
print('wrote', os.path.abspath(OUT), os.path.getsize(OUT), 'bytes')
