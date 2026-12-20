# Helpers for building fitting models in Blender, shared by hardware.py, fittings/*.py and fitting_try.py.
# Conventions: see the top of hardware.py. Everything here only makes meshes and empties; nothing is exported.
import bpy, bmesh, math

TAU = math.pi * 2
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

def kind(name, parts, d0=None, l0=None, along=None):
    """One model: an empty named like the kind, holding one empty per piece (its role, and its form if it has one).
    d0 / l0 = the diameter and length it is drawn at; along = the axis its length runs along when it is not x."""
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    if d0: root['d0'] = d0
    if l0: root['l0'] = l0
    if along and along != 'x': root['along'] = along
    # m0 = the drawn length of the 'mid' pieces: the viewer grows them by the same millimetres the ends move apart
    if l0:
        i = 'xyz'.index(along or 'x')
        vs = [me.vertices[k].co[i] for key, meshes in parts.items() if key.partition(':')[0] == 'mid' for me in meshes for k in range(len(me.vertices))]
        if vs: root['m0'] = round(max(vs) - min(vs), 3)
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

class Press:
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
    p, rings = Press(), []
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
