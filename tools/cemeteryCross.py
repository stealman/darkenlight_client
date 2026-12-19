"""blender -b --factory-startup --python tools/cemeteryCross.py"""
import json
from math import cos, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector

target = Path(__file__).resolve().parents[1] / 'src/babylon/world/statics/wheelCross.json'
points, faces, light = [], [], []
width, height, depth = .94, 1.56, .215
hub = 1.01


def vertex(xy, z, exposure):
    points.append((xy[0], -z, xy[1]))
    light.append(exposure)
    return len(points) - 1


def join(a, b):
    for i in range(len(a)):
        faces.append((a[i-1], a[i], b[i], b[i-1]))


def carve(outline, half, bevel=0, shade=1):
    """Mitred bevels on both faces. Outlines run counterclockwise in the elevation."""
    path = list(map(Vector, outline))
    inset = []
    for i, p in enumerate(path):
        a = (p-path[i-1]).normalized()
        b = (path[(i+1) % len(path)]-p).normalized()
        shift = Vector((-a.y-b.y, a.x+b.x)) * (bevel/(1+a.dot(b)))
        inset.append(p+shift)
    profile = [(inset, -half, 1), (path, -half+bevel, .75), (path, half-bevel, .75), (inset, half, 1)]
    rings = [[vertex(p, z, tone*shade) for p in line] for line, z, tone in (profile if bevel else profile[1:3])]
    faces.append(tuple(reversed(rings[0])))
    for a, b in zip(rings, rings[1:]):
        join(a, b)
    faces.append(tuple(rings[-1]))


# Flared ends, a tapered shaft and a pointed crown, all in one solid.
right = [(.151, 0), (.151, .099), (.103, .188), (.078, .833),
         (.153, .936), (.332, .932), (.425, .881), (.47, .924),
         (.47, 1.096), (.425, 1.139), (.332, 1.088), (.15, 1.084),
         (.083, 1.158), (.09, 1.324), (.139, 1.403), (.11, 1.466)]
carve(right+[(0, height)]+[(-x, y) for x, y in reversed(right)], .087, .016)

# Open stone wheel set back behind the arms, with a bevel on the inner and outer rims.
def circle(r, sides):
    return [(cos(i*tau/sides)*r, hub+sin(i*tau/sides)*r) for i in range(sides)]


rings = [[vertex(p, z, tone) for p in circle(r, 16)] for r, z, tone in [
    (.307, 0, .56), (.264, .059, 1.08), (.215, 0, .49), (.264, -.059, 1.08)]]
for i in range(len(rings)):
    join(rings[i-1], rings[i])

# Recessed bed for a faceted compass rose, repeated on the reverse.
carve(circle(.139, 8), .102, shade=.61)
for sign in (-1, 1):
    tip = vertex((0, hub), sign*.146, 1.24)
    star = [vertex((cos(i*tau/8)*r, hub+sin(i*tau/8)*r), sign*.103, 1.12 if i % 2 == 0 else .60)
            for i, r in enumerate([.123, .046]*4)]
    if sign < 0:
        star.reverse()
    for i in range(len(star)):
        faces.append((star[i-1], star[i], tip))

# Raised, spear-shaped fillet catches grazing light on the long faces.
carve([(-.037,.31), (0,.218), (.037,.31), (.032,.729), (0,.816), (-.032,.729)], .102, shade=1.48)

mesh = bpy.data.meshes.new('WheelCross')
mesh.from_pydata(points, [], faces)
assert not mesh.validate()
mesh.update()
mesh.calc_loop_triangles()
positions, normals, uv, tones, indices = [], [], [], [], []
for face in mesh.polygons:
    n = face.normal
    assert n.length > .99
    normal = Vector((n.x*width, n.z*height, -n.y*depth)).normalized()
    for i in face.vertices:
        x, z, y = points[i]
        positions.extend((x/width, y/height-.5, -z/depth))
        normals.extend(normal)
        # Keep stone grain continuous across neighbouring bevels.
        u = x if abs(n.y) >= abs(n.x) else -z
        v = y-height/2 if abs(n.y) >= abs(n.z) else -z
        uv.extend((.5+u, .5+v/height))
        tones.append(light[i])
for tri in mesh.loop_triangles:
    assert tri.area > 1e-8
    indices.extend(reversed(tri.loops[:]))


def rounded(data):
    return [round(f, 5) for f in data]


asset = dict(positions=rounded(positions), normals=rounded(normals), uvs=rounded(uv), tones=tones, indices=indices)
target.write_text(json.dumps(asset, separators=(',', ':'))+'\n')
print(len(tones), 'vertices,', len(indices)//3, 'triangles')
bpy.data.meshes.remove(mesh)
