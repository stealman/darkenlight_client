"""blender -b --factory-startup --python tools/nestPrefabs.py"""
import json
from math import cos, sin, sqrt, tau, pi
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

target = Path(__file__).resolve().parents[1] / 'src/babylon/world/nestPrefabs.json'
assets = {}
points, faces, finishes = [], [], []
rng = Random()
rand = rng.uniform


def vertex(p, finish):
    points.append(Vector(p))
    finishes.append(finish)
    return len(points) - 1


def bridge(a, b):
    for i in range(len(a)):
        faces.append((a[i-1], a[i], b[i], b[i-1]))


def sweep(path, finish, sides=4, flat=1, pointed=False):
    """Transport a tapered stem, silk cord or bone along a path in Blender coordinates."""
    centers = [Vector(row[:3]) for row in path]
    u = Vector((0, 0, 1))
    for k, (p, row) in enumerate(zip(centers, path)):
        if pointed and (k == 0 or k == len(path)-1):
            tip = vertex(p, finish)
            if k:
                for i in range(sides):
                    faces.append((prev[i-1], prev[i], tip))
            continue
        axis = (centers[min(k+1, len(path)-1)] - centers[max(0, k-1)]).normalized()
        v = axis.cross(u).normalized()
        u = v.cross(axis)
        ring = [vertex(p + row[3]*(flat*cos(i*tau/sides)*u + sin(i*tau/sides)*v), finish)
                for i in range(sides)]
        if pointed and k == 1:
            for i in range(sides):
                faces.append((ring[i], ring[i-1], tip))
        elif k:
            bridge(prev, ring)
        else:
            faces.append(tuple(reversed(ring)))
        prev = ring
    if not pointed:
        faces.append(tuple(ring))


def bake(name, reach, detail=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    assert not mesh.validate(), name
    mesh.update()
    mesh.calc_loop_triangles()
    tree = BVHTree.FromPolygons(points, faces)
    # Cosine-weighted ambient occlusion where fibres overlap or disappear into the den.
    samples = []
    for i in range(32):
        h = (i+.5)/32
        a = i*2.399963
        samples.append((sqrt(1-h)*cos(a), sqrt(1-h)*sin(a), sqrt(h)))
    positions, indices, shade = [], [], []
    for vert in mesh.vertices:
        x, y, z = vert.co
        positions.extend(round(v, 4) for v in (x, z, -y))
        n = vert.normal
        assert n.length > .99
        u = n.orthogonal().normalized()
        v = n.cross(u)
        occlusion = 0
        for a, b, h in samples:
            d = tree.ray_cast(vert.co+n*.001, u*a+v*b+n*h, reach)[3]
            if d is not None:
                occlusion += 1-d/reach
        shade.append(round(255*(1-.89*occlusion/len(samples))))
    for tri in mesh.loop_triangles:
        assert tri.area > 1e-8, (name, tri.index)
        indices.extend(reversed(tri.vertices[:]))
    output = assets.setdefault(detail, {}) if detail else assets
    output[name] = dict(positions=positions, indices=indices, finish=finishes[:], shade=shade)
    print(detail or '', name, len(points), 'verts', len(indices)//3, 'tris')
    bpy.data.meshes.remove(mesh)
    points.clear()
    finishes.clear()
    faces.clear()


stems = [0x956133, 0xbc8949, 0xd4a45d, 0x784c2c, 0x976937, 0x62412a, 0xc49861]


def burrow(detail, sides, stride):
    # A leaning, hooded opening with a deep, blind throat.
    profile = [(.65, -.06, 0x302018), (.53, .125, 0x4c301f), (.41, .26, 0x67452b),
               (.305, .37, 0x906139), (.213, .35, 0x694626), (.18, .29, 0x301b13),
               (.142, .19, 0x100905), (.094, .117, 0x090605)]
    def point(a, r, h):
        r *= 1+.11*sin(3*a+.3)+.074*sin(7*a-h*9)+.041*sin(11*a+h*12)
        return (r*cos(a)*1.09, r*sin(a)-h*.29, h*(1+sin(a)*.36+.14*cos(4*a+1)+.07*sin(8*a)))
    for k, (r, h, color) in enumerate(profile):
        ring = [vertex(point(i*tau/sides, r, h), color) for i in range(sides)]
        if k:
            bridge(prev, ring)
        prev = ring
    faces.append(tuple(ring))
    # Crossed arcs at different depths keep the roof ragged in silhouette.
    for i in range(88):
        a = rand(0, tau)
        span = rand(.62, 1.91)
        layer = rand(.77, 4.12)
        thick = rand(.008, .030) * (1 if detail == 'HIGH' else 1.24)
        path = []
        for j in range(6):
            t = j/5
            f = max(0, layer-.83*(2*t-1)**2+.45*sin(t*6+i))
            k = int(f)
            r, h, _ = profile[k]
            dr, dh, _ = profile[k+1]
            p = point(a+span*t, r+(dr-r)*(f-k)+rand(.009,.042), h+(dh-h)*(f-k)+rand(.009,.042))
            path.append((*p, thick*(.19+.81*sin(pi*t)**.5)))
        color = rng.choice(stems)
        if i % stride == 0:
            # Keep an extra bend for long stems along the visible lip.
            knots = (0, 1, 2, 4, 5) if detail == 'HIGH' and span > 1.4 else (0, 2, 3, 5)
            sweep([path[k] for k in knots], color, 3, .72, pointed=True)
    bake('burrow', .16, detail)


def litter(detail, stride):
    for i in range(13):
        x, y = rand(-.22,.22), rand(-.12,.12)
        length, slope = rand(.12,.34), rand(-.65,.65)
        width = rand(.006,.019)
        path = [(x+length*t, y+length*t*slope+.032*sin(t*3+i),
                 .012+rand(.018,.093)*(1-t*t), width*(1-.84*t*t)) for t in (-1,-.38,.26,1)]
        color = rng.choice(stems)
        if i % stride == 0:
            if detail != 'HIGH' or i % 2:
                path.pop(1)
            sweep(path, color, 3, .57, pointed=True)
    bake('straw', .065, detail)
    # A cracked shank with a double knuckle, and two splintered ribs.
    sides = 4 if detail == 'HIGH' else 3
    sweep([(-.24,0,.048,.025),(-.19,0,.047,.045),(-.11,.01,.04,.031),
           (.08,.018,.036,.026),(.183,.016,.063,.056),(.228,.01,.069,.043)], 0xc8ae82, sides)
    for sign in (-1, 1):
        if detail != 'LOW':
            sweep([(.14,.016,.048,.024),(.198,.015+sign*.036,.069,.046),
                   (.236,.013+sign*.036,.069,.031)], 0xd9c298, sides)
        sweep([(-.13,sign*.08,.018,.026),(-.052,sign*.112,.058,.022),
               (.084,sign*.136,.051,.016),(.148,sign*.117,.019,.005)], 0xb9a17c, sides)
    bake('bones', .08, detail)


# The shell shader reads these per-vertex finish IDs.
SHELL, INNER, RIM, SILK, BROOD = 0, 1, 2, -1, -2


def sac_point(a, y, lift=0):
    flute = sin(9*a+2.7*y+.6*sin(3*a))*.047 + sin(5*a-3*y)*.034
    r = sqrt(1-y*y)*(1-.19*y+flute+.022*cos(4*a+8*y))+lift
    return (cos(a)*r+.085*y*y, sin(a)*r, y)


def pearl(x, y, z, radius):
    for k, t in enumerate((-.72, .12, .74)):
        r = radius*sqrt(1-t*t)
        ring = [vertex((x+r*cos(a*tau/6),y+r*sin(a*tau/6),z+t*radius*1.1), BROOD) for a in range(6)]
        if k:
            bridge(prev, ring)
        else:
            faces.append(tuple(reversed(ring)))
        prev = ring
    tip = vertex((x, y, z+radius*1.1), BROOD)
    for i in range(len(ring)):
        faces.append((ring[i-1], ring[i], tip))


def cocoon(name):
    broken = name == 'broken'
    closed = name == 'closed'
    sides = 12 if closed else 18
    angles = [i*tau/sides for i in range(sides)]
    edge = [(.095+.16*sin(a*3)+.09*sin(8*a)+rand(-.16,.19)) if broken
            else (.786+.073*sin(5*a)+.038*sin(9*a)) for a in angles]
    rows = 4 if broken else 7
    rims = []
    for inside in ([False] if closed else [False, True]):
        steps = 1 if inside and not broken else rows
        for j in range(steps+1):
            t = j/steps
            ring = []
            for a, top in zip(angles, edge):
                y = -.986+(top+.986)*t
                if closed:
                    y = -.986*cos(pi*t)
                elif inside and not broken:
                    y = .37+(top-.37)*t
                flare = max(0, top)*.34*t**8 if broken else .052*t**9
                x, yb, h = sac_point(a, y, flare-(.088 if inside else 0))
                if closed:
                    h += .17*t**9
                    x += .11*t**7
                ring.append(vertex((x, yb, h+(.082*(1-t) if inside else 0)), INNER if inside else SHELL))
            if j:
                if inside:
                    bridge(ring, prev)
                else:
                    bridge(prev, ring)
            else:
                faces.append(tuple(ring if inside else reversed(ring)))
            prev = ring
        if closed:
            faces.append(tuple(ring))
        else:
            rims.append([vertex(points[i], RIM) for i in ring])
    if not closed:
        bridge(*rims)
    if name == 'cocoon':
        pearl(.04,0,.825,.247)
        for i in range(7):
            a = i*tau/7
            pearl(.04+.329*cos(a), .329*sin(a), .772+.051*sin(a*3), rand(.155,.205))
    # Silk cords are instanced with the sac. Their contact with the floor is generated in game.
    cords = 5 if name == 'cocoon' else 2
    for i in range(cords):
        a = rand(0,tau)
        arc = rand(1.8, 2.95)
        band = -.43 + i*(.49 if closed else .19)
        path = []
        for j in range(7):
            t = j/6
            angle = a+arc*t
            y = band+.26*sin(angle+i*4)+.026*sin(5*angle+i)
            if broken:
                y = min(y, -.25-.05*sin(3*angle+i))
            p = sac_point(angle, y, .055*sin(t*pi)-.024)
            path.append((*p, (.013+.009*(i%3))*(.21+.79*sin(t*pi))))
        sweep(path, SILK, 3)
    bake(name, .33)


# Replay the same paths so lower detail keeps a subset of the original weave.
for detail, sides, stride in [('HIGH', 20, 1), ('MEDIUM', 16, 2), ('LOW', 12, 4)]:
    rng.seed(523)
    burrow(detail, sides, stride)
    litter(detail, stride)
for kind in ('cocoon', 'closed', 'broken'):
    cocoon(kind)
target.write_text(json.dumps(assets, separators=(',', ':'))+'\n')
