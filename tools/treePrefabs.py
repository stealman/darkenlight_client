"""Run with blender -b --factory-startup --python-exit-code 1 -P tools/treePrefabs.py.
The curves are the editable skeletons. Export radii and control points in Babylon coordinates.
"""
import json
from math import cos, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

OUT = Path(__file__).resolve().parents[1] / "src/babylon/world/trees"
# Height, trunk radius, lean, first live tier, crown radii from bottom to leader.
PROFILES = [
    (8.3, .32, .20, .13, [1.84, 1.77, 1.6, 1.36, 1.12, .95, .68, .47, .24]),
    (7.0, .39, -.13, .11, [2.26, 2.45, 2.22, 1.87, 1.65, 1.26, .86, .59, .25]),
    (7.6, .35, 1.04, .16, [1.92, 2.17, 1.69, 1.50, 1.23, .79, .61, .26]),
    (7.9, .34, -.65, .19, [2.18, 1.88, 2.05, 1.54, 1.22, 1.11, .65, .29]),
    (8.5, .43, .32, .32, [1.88, 2.15, 2.04, 1.67, 1.44, 1.16, .79, .51, .28]),
    (6.6, .36, -.44, .20, [1.73, 2.18, 1.82, 1.52, .97, .87, .60]),
]


def path(curve, points):
    spline = curve.splines.new('POLY')
    spline.points.add(len(points) - 1)
    for point, (pos, radius) in zip(spline.points, points):
        point.co = (*pos, 1)
        point.radius = radius


def export(curve):
    return [[[round(v, 4) for v in (p.co.x, p.co.z, -p.co.y, p.radius)]
             for p in spline.points] for spline in curve.splines]


def skeleton(name, index, row):
    curve = bpy.data.curves.new(name + str(index + 1), 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = 1
    curve.bevel_resolution = 0
    obj = bpy.data.objects.new(curve.name, curve)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = (index * 9, 9 * row, 0)
    return curve


def roots(curve, radius, r):
    for j in range(5):
        a = tau*j/5 + r(-.25, .25)
        d = Vector((cos(a), sin(a), 0)) * radius
        path(curve, [(d*.41 + Vector((0, 0, radius*.86)), radius*.55),
                     (d*1.48 + Vector((0, 0, .035)), radius*.32),
                     (d*r(2.4, 3.2) + Vector((0, 0, -.09)), .013)])


def tree(spruce, index):
    height, radius, lean, base, tiers = PROFILES[index]
    rng = Random(829 + index + 47 * spruce)
    r = rng.uniform
    if spruce:
        height *= .94
        radius *= .78
        base += .06
        tiers = [w * .99 for i, w in enumerate(tiers) if i != 2]
    curve = skeleton('Spruce' if spruce else 'Fir', index, int(spruce))
    trunk = []
    for i in range(10):
        t = i / 9
        point = Vector((lean*t**1.6 + t*.13*sin(t*9), .13*sin(t*6)*t + t*t*r(-.15, .15), height*t if i else -.12))
        trunk.append((point, radius * (max(.035, 1-t) if i else 1.29)))
    path(curve, trunk)
    roots(curve, radius, r)
    for i, width in enumerate(tiers):
        fraction = i/(len(tiers)-1)
        level = base + (.96-base)*(1-(1-fraction)**1.28)
        count = 3 if i == len(tiers)-1 else (4 if spruce else 5)
        phase = i*2.4 + r(-.36, .36)
        for j in range(count):
            angle = phase + tau*j/count + r(-.25, .25)
            t = (level + r(-.022, .022)) * 9
            k = int(t)
            origin = trunk[k][0].lerp(trunk[k+1][0], t-k)
            reach = width*r(.83, 1.20)
            if index == 3:
                reach *= 1 + .35*cos(angle)
            broken = (index == 5 and (j+i)%4 == 0) or (spruce and i < 3 and j == (i+index)%4)
            axis = Vector((cos(angle), sin(angle), 0)) * reach
            lateral = Vector((-axis.y, axis.x, 0))
            rise = .34*fraction**3 - (.23 if spruce else .09) + r(-.12, .11)
            elbow = origin + axis*.51 + Vector((0, 0, reach*(rise*.25+.06)))
            tip = origin + axis + lateral*r(-.16, .16) + Vector((0, 0, reach*rise))
            thick = max(.014, radius*(1-t/9)*r(.21, .39))
            if broken:
                path(curve, [(origin, thick), (elbow, thick*.32)])
            else:
                path(curve, [(origin, thick), (elbow, thick*.54), (tip, .004)])
    return export(curve)


# Height, radius, branch reach, number of primary limbs.
BRANCHING = {
    'birch': (6.6, .21, 1.65, 10),
    'evergreen': (5.3, .41, 2.08, 7),
    'twisted': (5.3, .51, 2.78, 8),
    'autumn': (5.8, .36, 2.38, 9),
}


def branching_tree(kind, index, row):
    height, radius, reach, count = BRANCHING[kind]
    birch, pine, twisted = kind == 'birch', kind == 'evergreen', kind == 'twisted'
    # Slender, spreading, leaning, wind-pruned, high crown, split leader.
    height *= [1.08, .93, 1.01, .97, 1.13, .89][index]
    reach *= [.86, 1.14, 1, 1.02, .94, 1.05][index]
    lean = [.22, -.39, 1.14, -.92, .33, .71][index]
    first = [.24, .20, .25, .26, .38, .19][index]
    curve = skeleton(kind, index, row)
    r = Random(9348 + index + 47*row).uniform
    trunk = []
    for i in range(10):
        t = i/9
        sweep = sin(t*9 + index) * t
        if pine or twisted:
            x = lean*t + [0, .23, .62, .39, -.13, .08, .67, 1.03, .76, 1.24][i]
            y = .63*sweep + .33*t
        else:
            x = lean*t**1.4 + .21*sweep
            y = .18*sin(6*t) + .13*sweep
        p = Vector((x + t*r(-.09, .09), y + t*r(-.12, .12), t*height if i else -.10))
        trunk.append((p, radius*(max(.026, (1-t)**.81) if i else 1.28)))
    path(curve, trunk)
    roots(curve, radius, r)
    phase = r(0, tau)
    for j in range(count):
        t = 9*(first + (.9-first)*(j+r(-.17, .17))/(count-1))
        k = int(t)
        origin = trunk[k][0].lerp(trunk[k+1][0], t-k)
        a = phase + 2.4*j + r(-.32, .32)
        length = reach*r(.83, 1.15)*(1-.55*j/count)
        if index == 3:
            length *= 1-.39*cos(a)
        split = index == 5 and j == 0
        if split:
            a = 3.1
        rise = (height-origin.z)*(.88 if split else r(.32, .55) if birch else r(.14, .31) if pine else r(.24, .48))
        radial = Vector((cos(a), sin(a), 0))*length
        side = Vector((-radial.y, radial.x, 0))
        thick = trunk[k][1]*(.78 if split else r(.32, .51) if birch else r(.45, .70))
        limb = [(origin, thick)]
        for u, z, width in [(.29, .41, .80), (.54, .58, .54), (.78, .94, .29), (1, 1, .06)]:
            if split:
                z = u
            elif birch:
                z = 1-(1-u)**2 - max(0, u-.78)*.86
            elif twisted:
                z += r(-.23, .23)
            p = origin + radial*u + side*r(-.11, .11) + Vector((0, 0, z*rise))
            limb.append((p, max(.005, thick*width)))
        path(curve, limb)
        # Side forks always start at a real joint. Birch tips trail below the elbow.
        for n in range(1, 4):
            base, size = limb[n]
            sign = (-1)**(n+j)
            outward = radial*r(.19, .40) + side*sign*r(.18, .42)
            lift = r(.17, .39) if pine else r(.28, .71)
            elbow = base + outward*.52 + Vector((0, 0, lift))
            end = elbow + outward*.58 + side*r(-.14, .14)
            end.z += -r(.13, .54) if birch else r(-.08, .15) if pine else r(.09, .45)
            path(curve, [(base, max(.009, size*.46)), (elbow, max(.006, size*.22)), (end, .003)])
    return export(curve)


def willow(index):
    curve = skeleton('Willow', index, 6)
    rng = Random(8391 + index)
    def r(a, b):
        return rng.uniform(a, b)

    def offset(angle, distance, rise):
        return Vector((cos(angle)*distance, sin(angle)*distance, rise))

    # A short, leaning bole and an uneven umbrella of arching scaffold limbs.
    h = (5.45, 4.86, 5.94, 5.18, 5.69, 4.64)[index]
    lean = (.54, .87, .21, -.47, -.73, .32)[index]
    radius = r(.38, .49)
    stem = [(Vector((lean*x, y, h*z)), radius*width) for x, y, z, width in (
        (0, 0, -.09, 1.12), (.04, .02, .06, .94), (.47, -.14, .22, .77),
        (.85, -.07, .36, .72), (.67, .21, .53, .52), (1.13, .32, .72, .31),
        (1.35, .19, .89, .14), (1.01, .04, 1, .035))]
    path(curve, stem)
    roots(curve, radius, r)
    for j in range(10):
        a = 2.4*j + r(-.22, .22)
        base = stem[2 + j//2][0]
        reach = r(2.35, 2.85) - .016*j*j
        top = h*(.63 + j*.039 + r(-.04, .04))
        lift = top - base.z
        bend = r(-.46, .46)
        limb = [base, base + offset(a+bend, reach*.28, lift*.56),
                base + offset(a+bend*.52, reach*.61, lift*.9),
                base + offset(a, reach*.86, lift),
                base + offset(a-.08, reach, lift-r(.18, .54))]
        thick = .2 - .014*j
        path(curve, [(p, thick*s) for p, s in zip(limb, (1, .72, .43, .2, .055))])
        for k, side in enumerate((-1, 1, -1 if j%2 else 1)):
            start = limb[1+k]
            angle = a + side*r(.62, 1.43)
            length = r(.64, 1.1)
            rise = (.75, .32, .13)[k]
            path(curve, [(start, .049), (start + offset(angle, length*.6, rise), .026),
                         (start + offset(angle+.18, length, rise-r(.15, .41)), .006)])
    return export(curve)


def atlas():
    # Orthographic bake of four sprays. Vertex colours bake shaded interiors and light new growth.
    scene = bpy.data.scenes.new('Needle bake')
    verts, faces, colors = [], [], []
    rng = Random(7321)
    r = rng.uniform

    def blade(start, end, width, color, taper):
        step = end-start
        side = Vector((-step.y, step.x, 0)).normalized()*width
        n = len(verts)
        verts.extend([start-side, start+side, end+side*taper, end-side*taper])
        faces.append((n, n+1, n+2, n+3))
        for shade in (.58, .77, 1.28, 1.03):
            colors.append(tuple((c*shade)**2.2 for c in color) + (1,))

    for tile in range(4):
        spruce = tile < 2
        green = Vector((.47, .54, .445) if spruce else (.445, .505, .345))
        origin = Vector((tile%2+.028, tile//2+.5, 0))
        bend = r(-.064, .064)

        def shoot(start, angle, length, depth):
            step = Vector((cos(angle), sin(angle), r(.01, .06)))*length
            blade(start, start+step, .006 if depth == 0 else .004, Vector((.39, .28, .17)), .32)
            for i in range(int(length*118)):
                t = i/(length*118)
                foot = start + step*t
                side = 1 if i%2 else -1
                a = angle + side*r(.38, 1.38)*(1-.46*t)
                tip = foot + Vector((cos(a), sin(a), r(-.46, .71)))*r(.037, .081)*(1-.36*t)
                blade(foot, tip, r(.0023, .0052), green*r(.67, 1.29)*(.78+.36*t), .13)
            if depth == 1:
                for j in range(int(length*22)):
                    t = .16 + .71*j/(length*22)
                    shoot(start+step*t, angle + (-1)**j*r(.38, .92), r(.074, .146)*(1-.45*t), 2)

        shoot(origin, bend, .895, 0)
        for j in range(18 if tile%2 else 23):
            t = .085 + .79*j/(18 if tile%2 else 23)
            side = (-1)**j
            length = min(.86-t, (.43-.23*t)*r(.72, 1.08))
            shoot(origin+Vector((t, t*bend, .015*t)), side*r(.68, 1.16)*(1-.41*t), length, 1)

    mesh = bpy.data.meshes.new('Sprays')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    layer = mesh.vertex_colors.new(name='Needles')
    for loop in mesh.loops:
        layer.data[loop.index].color = colors[loop.vertex_index]
    obj = bpy.data.objects.new('Sprays', mesh)
    scene.collection.objects.link(obj)
    material = bpy.data.materials.new('Needle colour')
    material.use_nodes = True
    nodes = material.node_tree.nodes
    color = nodes.new('ShaderNodeVertexColor')
    color.layer_name = layer.name
    emission = nodes.new('ShaderNodeEmission')
    output = next(n for n in nodes if n.type == 'OUTPUT_MATERIAL')
    material.node_tree.links.new(color.outputs[0], emission.inputs[0])
    material.node_tree.links.new(emission.outputs[0], output.inputs[0])
    mesh.materials.append(material)
    camera = bpy.data.cameras.new('Atlas')
    camera.type = 'ORTHO'
    camera.ortho_scale = 2
    scene.camera = bpy.data.objects.new('Atlas', camera)
    scene.collection.objects.link(scene.camera)
    scene.camera.location = (1, 1, 4)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 8
    scene.cycles.max_bounces = 0
    scene.view_settings.view_transform = 'Standard'
    scene.render.resolution_x = scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filepath = str(Path(__file__).resolve().parents[1] / 'public/textures/conifer-foliage-atlas.png')
    bpy.ops.render.render(scene=scene.name, write_still=True)


prefabs = {kind: [tree(kind == 'spruce', i) for i in range(len(PROFILES))] for kind in ('fir', 'spruce')}
(OUT / 'coniferPrefabs.json').write_text(json.dumps(prefabs, separators=(',', ':')) + '\n')
branches = {kind: [branching_tree(kind, i, row) for i in range(len(PROFILES))]
            for row, kind in enumerate(BRANCHING, 2)}
(OUT / 'branchPrefabs.json').write_text(json.dumps(branches, separators=(',', ':')) + '\n')
willows = [willow(i) for i in range(len(PROFILES))]
(OUT / 'willowPrefabs.json').write_text(json.dumps(willows, separators=(',', ':')) + '\n')
atlas()
