"""Run in Blender 4.5. Export the editable branch curves for the Babylon tree renderer."""
import json
from math import cos, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

OUT = Path(__file__).resolve().parents[1] / 'src/babylon/world/trees/rarePrefabs.json'


def polar(angle, radius, height):
    return Vector((cos(angle) * radius, sin(angle) * radius, height))


def grow(kind, index):
    rng = Random(2471 + index)
    vary = rng.uniform
    parts = {}
    for part in ('trunk', 'root', 'limb', 'twig'):
        curve = bpy.data.curves.new(kind + '.' + part, 'CURVE')
        curve.dimensions = '3D'
        curve.bevel_depth = 1
        curve.bevel_resolution = 2
        obj = bpy.data.objects.new(curve.name, curve)
        scene.collection.objects.link(obj)
        obj.location.x = (index - 2) * 8
        parts[part] = curve

    def path(part, points, radii):
        spline = parts[part].splines.new('POLY')
        spline.points.add(len(points) - 1)
        for p, xyz, r in zip(spline.points, points, radii, strict=True):
            p.co = (*xyz, 1)
            p.radius = r

    # Forks sit at control points on the parent. Leaves grow from the terminal twigs.
    def bough(base, angle, reach, rise, thick, forks=5):
        sweep = vary(-.46, .46)
        arch = {'cherry': -.17, 'mahogany': .17, 'ebony': -.24, 'elven': .46, 'ethereal': -.42}[kind]
        limb = [base]
        for t in (.32, .63, .85, 1):
            limb.append(base + polar(angle + sweep * (1-t) + vary(-.09, .09),
                                     reach * t, rise * t + sin(t*tau/2)*arch + vary(-.1, .1)))
        path('limb', limb, [thick * s for s in (1, .78, .54, .31, .08)])
        for j in range(forks):
            origin = limb[1 + j * 3 // forks]
            a = angle + (-1 if j % 2 else 1) * vary(.53, 1.39)
            length = vary(.53, .97) * min(1, reach * .74)
            lift = vary(.23, .79)
            if kind == 'elven':
                lift = vary(-.49, .19)
            if kind == 'ethereal':
                lift *= 1.42
            bend = origin + polar(a + sweep, length * .53, lift * .39 + arch * .34)
            end = origin + polar(a, length, lift)
            path('twig', [origin, bend, end], [thick * .36, thick * .18, .008])
        path('twig', [limb[-1], limb[-1] + polar(angle, .24, .12)], [.018, .006])

    radius = [.39, .53, .48, .48, .37][index]
    for i in range(8):
        a = i*tau/8 + vary(-.21, .21)
        length = vary(1.0, 1.64) * (1.14 if kind == 'mahogany' else .87)
        h = vary(.92, 1.72) if kind == 'mahogany' else vary(.31, .64)
        path('root', [polar(a, .12, h), polar(a, radius, h*.44),
                      polar(a+.13, length*.64, .12), polar(a-.11, length, -.09),
                      polar(a, length*1.07, -.46)], [radius*s for s in (.53, .47, .28, .13, .04)])

    if kind == 'cherry':
        # Low, crooked split with one long, almost horizontal arm.
        for side in (-1, 1):
            stem = [Vector(p) for p in [(0, 0, -.49), (.04, 0, .28), (-.18, .09, 1.08),
                    (-.11, 0, 1.46), (.56*side, -.22*side, 2.05), (.82*side, -.39*side, 2.76),
                    (1.26*side, -.31*side, 3.13 + side*.33), (1.32*side, -.22*side, 3.94 + side*.52)]]
            if side == 1:
                path('trunk', stem, [.44, .37, .31, .32, .23, .17, .12, .04])
            else:
                path('trunk', stem[3:], [.26, .21, .16, .11, .047])
            for j in range(6):
                bough(stem[4 + j//2], (j*2.39 + (0 if side == 1 else 3.14)),
                      2.09 - j*.19, vary(.66, 1.22), .146 - j*.012)
    elif kind == 'elven':
        # Two living ribbons framing an open arch, weaving back together above it.
        for sign in (-1, 1):
            stem = []
            for j in range(22):
                t = j/21
                r = .19 + .51*sin(t*tau)**2
                stem.append(polar(5.2*t + sign*tau/4 - 1.16, r, -.41 + t*7.0))
            path('trunk', stem, [.29 - .225*(j/21)**.78 for j in range(22)])
            for j in range(7):
                bough(stem[11 + j + j//2], 2.4*j + sign*1.57, 2.53 - j*.265,
                      vary(.72, 1.28), .122 - j*.011)
    else:
        stem = []
        height = {'mahogany': 6.77, 'ebony': 6.16, 'ethereal': 7.24}[kind]
        for j in range(13):
            t = j/12
            r = (.43 if kind == 'ethereal' else .21 if kind == 'ebony' else .12)*t**.63
            stem.append(polar(t*9, r, -.42 + t*(height+.42)))
        path('trunk', stem, [radius*(1.09 - .99*(j/12)**.82) for j in range(13)])
        if kind == 'mahogany':
            for j in range(13):
                k = 6 + j//2
                bough(stem[k], j*2.4, vary(2.42, 2.91) - .055*(k-6)**2,
                      (height-stem[k].z)*.74 + vary(.19, .62), .19 - j*.01)
        elif kind == 'ebony':
            for j in range(6):
                a = j*tau/6
                path('trunk', [stem[k] + polar(a + .12*k, .40 - .024*k, 0) for k in range(9)],
                     [.15 - .014*k for k in range(9)])
            for j in range(15):
                tier = j//5
                bough(stem[5 + tier*3], j*2.4, vary(1.38, 1.87) - tier*.32,
                      vary(.52, .87), .14 - tier*.032, 4)
        else:
            for j in range(9):
                bough(stem[4+j], 2.4*j, 2.58 - j*.19, vary(1.15, 2.02), .145 - j*.01, 3)

    return {part: [[[round(v, 4) for v in (p.co.x, p.co.z, -p.co.y, p.radius)]
                    for p in spline.points] for spline in curve.splines]
            for part, curve in parts.items()}


scene = bpy.data.scenes.new('Darkenlight · Rare trees')
species = ('cherry', 'mahogany', 'ebony', 'elven', 'ethereal')
data = {name: grow(name, i) for i, name in enumerate(species)}
OUT.write_text(json.dumps(data, separators=(',', ':')) + '\n', encoding='utf8')
print(scene.name, [(k, len(v['twig'])) for k, v in data.items()])
