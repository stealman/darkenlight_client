"""Blender 4.5: five normalized, editable shrub skeletons. Each shoot has a lateral fork."""
import json
from math import cos, sin
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

scene = bpy.data.scenes.new('Darkenlight · Forest shrubs')


def radial(a, distance, height):
    return Vector((distance * cos(a), distance * sin(a), height))


def branch(curve, points):
    spline = curve.splines.new('POLY')
    spline.points.add(len(points)-1)
    for point, (co, radius) in zip(spline.points, points):
        point.co = (*co, 1)
        point.radius = radius


def shrub(i):
    rng = Random(8614+i)
    curve = bpy.data.curves.new('Shrub %d' % (i+1), 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = 1
    curve.bevel_resolution = 0
    obj = bpy.data.objects.new(curve.name, curve)
    scene.collection.objects.link(obj)
    obj.location.x = i*3
    lean = (.18, -.12, .23, -.05, .08)[i]
    for j in range(5):
        a = j*2.4 + rng.uniform(-.38, .38)
        distance = (.31, .75, .68, .84, .57)[j] * rng.uniform(.86, 1.08)
        h = (.86, .51, .65, .42, .69)[j] * rng.uniform(.87, 1.07)
        start = radial(a, .12, -.09)
        elbow = radial(a + rng.uniform(-.48, .48), distance*.54, h*.44)
        tip = radial(a, distance, h) + Vector((lean*h, 0, 0))
        side = elbow + radial(a + (-1 if j % 2 else 1)*rng.uniform(.76, 1.39),
                              rng.uniform(.31, .58), rng.uniform(.14, .39))
        branch(curve, [(start, .042), (elbow, .024), (tip, .007)])
        branch(curve, [(elbow, .018), (side, .005)])
    return [[[round(v, 4) for v in (p.co.x, p.co.z, -p.co.y, p.radius)]
             for p in s.points] for s in curve.splines]


skeletons = [shrub(i) for i in range(5)]
out = Path(__file__).resolve().parents[1] / 'src/babylon/world/statics/objects/shrubPrefabs.json'
out.write_text(json.dumps(skeletons, separators=(',', ':')) + '\n')
