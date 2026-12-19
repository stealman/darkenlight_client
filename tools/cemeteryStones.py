"""blender -b --factory-startup --python tools/cemeteryStones.py"""

import json
from math import cos, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector

target = Path(__file__).resolve().parents[1] / 'src/babylon/world/statics'
points, faces, light = [], [], []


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


def rounded(data):
    return [round(f, 5) for f in data]


def export(name, width, height, depth):
    mesh = bpy.data.meshes.new(name)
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
            u = x / width if abs(n.y) >= abs(n.x) else -z / depth
            v = y/height-.5 if abs(n.y) >= abs(n.z) else -z/depth
            uv.extend((.5+u, .5+v))
            tones.append(light[i])
    for tri in mesh.loop_triangles:
        assert tri.area > 1e-8
        indices.extend(reversed(tri.loops[:]))
    asset = dict(positions=rounded(positions), normals=rounded(normals), uvs=rounded(uv), tones=tones, indices=indices)
    (target / (name + '.json')).write_text(json.dumps(asset, separators=(',', ':'))+'\n')
    print(name, len(tones), 'vertices,', len(indices)//3, 'triangles')
    bpy.data.meshes.remove(mesh)
    points.clear()
    light.clear()
    faces.clear()


# A tapered wheel cross with trefoil-like terminals and a sunken compass rose.
hub = 1.01
right = [(.155, 0), (.155, .095), (.101, .18), (.073, .835), (.16, .94),
         (.329, .94), (.47, .873), (.445, hub), (.47, 1.147), (.329, 1.08),
         (.156, 1.08), (.075, 1.17), (.081, 1.32), (.149, 1.405)]
carve(right+[(0, 1.56)]+[(-x, y) for x, y in reversed(right)], .087, .016)


def disk(r, sides):
    return [(cos(i*tau/sides)*r, hub+sin(i*tau/sides)*r) for i in range(sides)]


rings = [[vertex(p, z, tone) for p in disk(r, 12)] for r, z, tone in [
    (.325, 0, .66), (.266, .061, 1.12), (.219, 0, .58), (.266, -.061, 1.12)]]
for i in range(len(rings)):
    join(rings[i-1], rings[i])

# Only the exposed facets of the two rosettes.
for sign in (-1, 1):
    tip = vertex((0, hub), sign*.143, 1.36)
    star = [vertex((cos(i*tau/8)*r, hub+sin(i*tau/8)*r), sign*.083, 1.2 if i % 2 == 0 else .52)
            for i, r in enumerate([.177, .082]*4)]
    if sign < 0:
        star.reverse()
    for i in range(len(star)):
        faces.append((star[i-1], star[i], tip))
export('wheelCross', .94, 1.56, .215)

# Stepped shoulders and a pointed arch, with room for the inscription and a finial.
right = [(.31, 0), (.31, .568), (.272, .613), (.204, .62), (.158, .732)]
carve(right+[(0, .82)]+[(-x, y) for x, y in reversed(right)], .1, .021)
export('archedHeadstone', .62, .82, .2)


def tiers(section, levels, closed=True):
    """Clockwise horizontal outlines viewed from above, from plinth to crown."""
    prev = None
    for y, w, d, z, tone in levels:
        ring = [vertex((x*w, y), z+t*d, tone) for x, t in section]
        if prev is not None:
            join(prev, ring)
        elif closed:
            faces.append(tuple(reversed(ring)))
        prev = ring
    faces.append(tuple(ring))


# A tapered chest, a dark rebate under the lid, and a double sloping cornice.
corners = [(-.82, 1), (.82, 1), (1, .88), (1, -.88), (.82, -1), (-.82, -1), (-1, -.88), (-1, .88)]
tiers(corners, [
    (0, .46, .91, 0, .65), (.108, .46, .91, 0, .9), (.164, .385, .805, 0, 1.13),
    (.203, .34, .755, 0, .62), (.508, .395, .813, 0, .92), (.536, .373, .78, 0, .42),
    (.57, .457, .892, 0, .72), (.637, .457, .892, 0, 1.14),
    (.736, .34, .765, 0, .94), (.769, .317, .739, 0, 1.17)])
export('sarcophagus', .92, .769, 1.82)


def oval(n):
    return [(sin(i*tau/n), cos(i*tau/n)) for i in range(n)]


# The mourner. Deep alternating folds flare out over the socle.
folds = [(x*(.79 if i%2 else 1), z*(.77 if i%2 else 1)) for i, (x, z) in enumerate(oval(20))]
tiers(folds, [(0, .415, .37, 0, .65), (.085, .415, .37, 0, 1.02), (.73, .275, .236, -.02, .87),
              (1.16, .361, .234, -.046, .82), (1.276, .187, .17, -.055, .65)], False)
# Hood opening, rim, recessed face and the back of the cowl.
rim = [(0, 1.83), (-.153, 1.752), (-.207, 1.599), (-.222, 1.381),
       (-.284, 1.257), (0, 1.113), (.284, 1.257), (.222, 1.381), (.207, 1.599), (.153, 1.752)]
prev = None
for scale, z, shift, tone in [(.49, -.21, -.036, .74), (1, -.052, 0, 1),
                              (.97, .224, -.062, 1.06), (.72, .221, -.053, .74),
                              (.62, .122, -.062, .20)]:
    ring = [vertex((x*scale, 1.51+(y-1.51)*scale+shift), z+(y-1.5)*.24, tone) for x, y in rim]
    if prev is None:
        faces.append(tuple(reversed(ring)))
    else:
        join(prev, ring)
    prev = ring
faces.append(tuple(ring))
# A pair of wide, folded sleeves swept inwards to the hands.
for sign in (-1, 1):
    prev = None
    for x, y, z, r, tilt, tone in [(.256, 1.174, .004, .14, -1.35, 1.01),
                                   (.315, .805, .138, .164, -.63, .76),
                                   (.169, .901, .286, .142, .12, 1.04),
                                   (.137, .915, .307, .154, .12, .68),
                                   (.113, .936, .335, .104, .12, 1.12),
                                   (.018, .958, .359, .071, .12, .94)]:
        ring = [vertex((sign*(x+r*(.64*a+.77*b*sin(tilt))), y+r*b*cos(tilt)),
                       z+r*(.77*a-.64*b*sin(tilt)), tone) for a, b in oval(8)]
        if sign > 0:
            ring.reverse()
        if prev is not None:
            join(prev, ring)
        else:
            faces.append(tuple(reversed(ring)))
        prev = ring
    faces.append(tuple(ring))
# Long sword, point down, held against the robe.
tiers([(0, 1), (1, 0), (0, -1), (-1, 0)],
      [(.046, .008, .016, .39, .87), (.19, .084, .054, .39, 1.24), (.819, .091, .059, .39, 1.42)])
tiers(oval(6), [(.822, .038, .034, .39, .58), (1.12, .036, .035, .39, .78),
                (1.17, .071, .068, .39, 1.19), (1.238, .014, .014, .39, 1.1)])
tiers([(-1, 1), (1, 1), (1, -1), (-1, -1)],
      [(.786, .257, .04, .39, .66), (.842, .225, .062, .39, 1.18)])
export('mourner', .9, 1.83, .95)
