"""Build small parts in millimeters. Blender receives meters."""
from functools import lru_cache
from math import cos, sin, pi, radians

import bpy
import bmesh
from mathutils import Matrix, Vector

XYZ = Matrix.Identity(3)
X = Vector((1, 0, 0))
Y = Vector((0, 1, 0))
Z = Vector((0, 0, 1))
O = Vector((0, 0, 0))


def rx(degrees):
    return Matrix.Rotation(radians(degrees), 3, "X")


def ry(degrees):
    return Matrix.Rotation(radians(degrees), 3, "Y")


def rz(degrees):
    return Matrix.Rotation(radians(degrees), 3, "Z")


def basis(direction):
    z = Vector(direction).normalized()
    x = (Y if abs(z.y) < 0.95 else -Z).cross(z).normalized()
    return Matrix((x, z.cross(x), z)).transposed()


@lru_cache(maxsize=700)
def bevel(points, faces, radius, segments):
    mesh = bmesh.new()
    vs = [mesh.verts.new(p) for p in points]
    for indices in faces:
        mesh.faces.new([vs[i] for i in indices])
    bmesh.ops.recalc_face_normals(mesh, faces=list(mesh.faces))
    if radius > 0:
        bmesh.ops.bevel(mesh, geom=list(mesh.verts) + list(mesh.edges),
                        offset=radius, segments=segments, affect='EDGES', profile=0.5,
                        clamp_overlap=True)
    mesh.normal_update()
    mesh.verts.index_update()
    coords = [v.co.copy() for v in mesh.verts]
    normals = []
    for v in mesh.verts:
        # Weight by area so that the large faces stay flat.
        total = Vector()
        for f in v.link_faces:
            area = f.calc_area()
            total += f.normal * min(area, 100.0) ** 0.7
        normals.append(total.normalized())
    indices = [tuple(v.index for v in f.verts) for f in mesh.faces]
    mesh.free()
    return coords, normals, indices


@lru_cache(maxsize=600)
def boxform(size, radius, seg):
    x, y, z = [v / 2 for v in size]
    pts = tuple((a, b, c) for c in (-z, z) for b in (-y, y) for a in (-x, x))
    faces = ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4),
             (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5))
    coords, norms, indices = bevel(pts, faces, radius, seg)
    if radius:
        # The nearest point of the inset box gives the normal of the fillet.
        edge = [x - radius, y - radius, z - radius]
        norms = [Vector(tuple(u - max(-s, min(u, s)) for u, s in zip(v, edge))).normalized()
                 for v in coords]
    return coords, norms, indices


@lru_cache(maxsize=250)
def latheform(profile, sides):
    coords, normals, polys = [], [], []
    for j, (z, radius) in enumerate(profile):
        prev = profile[max(0, j - 1)]
        nxt = profile[min(j + 1, len(profile) - 1)]
        dh, dr = nxt[0] - prev[0], nxt[1] - prev[1]
        for i in range(sides):
            a = 2 * pi * i / sides
            coords.append(Vector((radius * cos(a), radius * sin(a), z)))
            normals.append(Vector((dh * cos(a), dh * sin(a), -dr)).normalized())
            if j:
                k = (j - 1) * sides + i
                h = (j - 1) * sides + (i + 1) % sides
                polys.append((k, h, h + sides, k + sides))
    for idx, step in ((0, -1), (len(profile) - 1, 1)):
        if profile[idx][1] <= .001:
            continue
        start = len(coords)
        coords.extend(coords[idx * sides:(idx + 1) * sides])
        normals.extend([Z * step] * sides)
        polys.append(tuple(range(start, start + sides))[::step])
    return coords, normals, polys


class Parts:
    def __init__(self, name):
        self.name = name
        self.points, self.normals, self.polys, self.materials = [], [], [], []
        self.parts = []
        self.tag = 0
        self.index = 0
        self.origin = O
        self.frame = XYZ

    def place(self, origin=O, rotation=XYZ):
        self.origin = Vector(origin)
        self.frame = rotation

    def append(self, mat, pivot, geom, rot=XYZ):
        v, n, p = geom
        base = len(self.points)
        center = self.origin + self.frame @ Vector(pivot)
        linear = self.frame @ rot
        self.points.extend(linear @ pt + center for pt in v)
        self.normals.extend(linear @ norm for norm in n)
        self.polys.extend(tuple(base + i for i in loop) for loop in p)
        self.materials.extend([mat] * len(p))
        self.parts.extend([(self.index, self.tag, mat)] * len(v))

    def box(self, mat, pos, size, rad=0.2, rot=XYZ, seg=2):
        rad = min(rad, min(size) * .495)
        self.append(mat, pos, boxform(tuple(size), rad, seg), rot)

    def shape(self, mat, pos, outline, depth, axis="x", rad=.2, rot=XYZ, seg=2):
        """Extrude a polygon on the YZ, XZ or XY plane."""
        pts = []
        for a in [-depth / 2, depth / 2]:
            for u, v in outline:
                pts.append(dict(x=(a, u, v), y=(u, a, v), z=(u, v, a))[axis])
        m = len(outline)
        faces = [tuple(range(m))[::-1], tuple(range(m, m * 2))]
        for i in range(m):
            j = (i + 1) % m
            faces.append((i, j, m + j, m + i))
        self.append(mat, pos, bevel(tuple(pts), tuple(faces), rad, seg), rot)

    def lathe(self, mat, pos, profile, direction=Z, sides=16):
        self.append(mat, pos, latheform(tuple(profile), sides), basis(direction))

    def rod(self, mat, start, end, radius, sides=12, bevel=0):
        a, b = Vector(start), Vector(end)
        h = (b - a).length
        if h < .0001:
            return
        if bevel:
            w = min(radius * .9, bevel, h * .45)
            profile = ((0, radius - w), (.3*w, radius - .3*w), (w, radius),
                       (h - w, radius), (h - .3*w, radius - .3*w), (h, radius - w))
        else:
            profile = ((0, radius), (h, radius))
        self.lathe(mat, a, profile, b - a, sides)

    def wire(self, mat, points, radius, sides=6):
        pts = [Vector(p) for p in points]
        coords, norms, polys = [], [], []
        t = None
        for j, p in enumerate(pts):
            z = (pts[min(len(pts)-1, j+1)] - pts[max(0, j-1)]).normalized()
            if t is None:
                t = basis(z) @ X
            t = (t - t.dot(z) * z).normalized()
            b = z.cross(t)
            for i in range(sides):
                angle = 2 * pi * i / sides
                v = cos(angle)*t + sin(angle)*b
                coords.append(p + v * radius)
                norms.append(v)
                if j:
                    k = (j - 1) * sides + i
                    l = (j - 1) * sides + (i + 1) % sides
                    polys.append((k, l, l+sides, k+sides))
        self.append(mat, O, (coords, norms, polys))

    def build(self, library):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata([p * .001 for p in self.points], [], self.polys)
        used = sorted(set(self.materials))
        ref = {mat: idx for idx, mat in enumerate(used)}
        for mat in used:
            mesh.materials.append(library[mat])
        mesh.polygons.foreach_set("material_index", [ref[m] for m in self.materials])
        mesh.shade_smooth()
        mesh.normals_split_custom_set_from_vertices(self.normals)
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj
