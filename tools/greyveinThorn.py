"""Blender background export of the old thorn at Greyvein's processional path."""
import json
from math import cos, sin, tau, pi
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

rng = Random(77803)
rand = rng.uniform
points, style, faces = [], [], []
limits = []
twigs = []
seams = []
coverage = []
TRUNK_WIDTH = .68
BRANCH_WIDTH = .77


def spread(p):
    """Extend branch axes without widening the bark, or moving the roots."""
    x,y,z = p
    if y < 1.8:
        return Vector(p)
    reach = (x*x+z*z)**.5
    scale = 1+.21*max(0, 1-.56/max(.56,reach))
    return Vector((x*scale,y,z*scale))


def point(p, u, v, tone, layer):
    points.append((p.x, -p.z, p.y))
    style.append((u, v, tone, layer))
    return len(points)-1


def curve(path, steps):
    """Cardinal spline with restrained tangents to keep the gnarled elbows."""
    result = []
    for i, (start, end) in enumerate(zip(path, path[1:])):
        p = path[max(0, i-1)]
        q = path[min(i+2, len(path)-1)]
        for j in range(steps):
            t = j/steps
            blend = t*t*(3-2*t)
            result.append(tuple(a+(b-a)*blend+.37*t*(1-t)*((b-c)*(1-t)-(d-a)*t)
                        for a,b,c,d in zip(start,end,p,q)))
    result.append(path[-1])
    return result


def stem(path, sides=5, layer=0, cap=True, steps=1, thickness=.84, sample=False):
    """Sweep a fluted, gradually twisting cross section along a crooked limb."""
    if steps > 1:
        path = curve(path, steps)
    line = [spread(q[:3]) for q in path]
    if layer == 1:
        thickness = 1
    if sample:
        # Project only the main skeleton in game. Each midpoint represents the
        # broadside area of one segment (length times average diameter).
        for i,(a,b) in enumerate(zip(line, line[1:])):
            area = (b-a).length*(path[i][3]+path[i+1][3])*thickness
            coverage.extend(round(n, 5) for n in (*a.lerp(b, .5), area))
    prev = None
    along = rand(0, 1)
    cuts = [rand(.77, .92) if i % 2 else rand(1.02, 1.15) for i in range(sides)]
    for i, p in enumerate(line):
        tangent = (line[min(i+1, len(line)-1)]-line[max(i-1, 0)]).normalized()
        if prev is None:
            right = tangent.orthogonal().normalized()
        else:
            right = (right-tangent*right.dot(tangent)).normalized()
            along += (p-line[i-1]).length*.47
        back = tangent.cross(right).normalized()
        radius = path[i][3]*thickness
        if radius == 0:
            end = point(p, .5, along, .93, layer)
            for a,b in zip(prev, prev[1:]):
                faces.append((a,b,end))
            return
        ring = []
        for j in range(sides+1):
            angle = j*tau/sides+i*.13/steps
            cut = cuts[j%sides] * (1+.055*sin(i*.81+j%sides*2.7))
            rim = p+(cos(angle)*right+sin(angle)*back)*radius*cut
            ring.append(point(rim, j/sides*(2 if sides >= 9 else 1), along, cut*.88, layer))
        seams.append((ring[0],ring[-1]))
        if prev is not None:
            for j in range(sides):
                faces.append((prev[j],prev[j+1],ring[j+1],ring[j]))
        prev = ring
    if cap:
        faces.append(tuple(prev[:-1]))


# Splayed roots and a trunk bent twice before the lightning split.
trunk = [(0,-.32,0,1.02),(.02,.19,-.02,.86),(-.12,.86,.06,.65),(-.31,1.68,.17,.53),
      (-.18,2.38,.13,.51),(.28,3.21,-.12,.49),(.41,3.84,-.23,.56),
      (.16,4.52,-.22,.375),(-.35,5.25,.04,.274),(-.4,6.12,.28,.195),
      (-.06,6.91,.37,.14),(-.26,7.77,.5,.092),(-.1,8.31,.43,.073)]
def trunk_center(y):
    for lower,upper in zip(trunk,trunk[1:]):
        if lower[1] <= y <= upper[1]:
            return Vector(lower[:3]).lerp(Vector(upper[:3]), (y-lower[1])/(upper[1]-lower[1]))
    raise ValueError(f'Trunk attachment out of range: {y}')


stem(trunk,18,steps=2,thickness=TRUNK_WIDTH,sample=True)
roots = []
for i in range(8):
    a = tau*i/8+rand(-.16,.16)
    reach = rand(1.43,2.18)
    root = [(cos(a)*r, y, sin(a)*r, w) for a,r,y,w in [
        (a,.06,rand(.82,1.68),.299),(a,.71,.36,.278),
        (a+.24,reach*.68,.099,.160),(a+.1,reach,-.159,0)]]
    # Keep the open shoulder inside the leaning trunk, even on its outer bend.
    x,y,z,w = root[0]
    pivot = trunk_center(y)
    root[0] = (pivot.x+x,y,pivot.z+z,w)
    roots.append(root)
    stem(root,6,steps=2)

# The broad silhouette is drawn by hand in elevation and in plan. Keep an arch over the road.
arms = [
    [(.16,3.39,-.07,.364),(-.87,3.96,-.3,.299),(-1.66,4.19,-.59,.23),(-2.41,4.07,-.73,.207),
     (-3.81,4.6,-.46,.155),(-4.65,5.36,-.25,.113),(-5.71,5.64,.15,.07),(-6.43,6.41,.03,0)],
    [(.34,3.63,-.17,.399),(1.2,4.13,.14,.302),(1.71,4.83,.24,.25),(2.44,5.08,.32,.201),
     (3.77,4.93,.36,.138),(4.5,5.27,-.13,.105),(4.91,6.09,-.42,.066),(5.62,6.68,-.46,0)],
    [(-.02,2.81,.06,.26),(-.47,3.33,1.06,.244),(-.33,3.98,1.86,.19),(-.75,4.56,2.5,.147),
     (-1.69,4.99,3.68,.1),(-1.78,5.74,4.46,.062),(-2.35,6.16,4.93,0)],
    [(.22,3.81,-.15,.282),(.51,4.08,-1.34,.225),(1.13,4.64,-2.16,.166),(1.12,4.82,-3.15,.127),
     (1.84,5.49,-4.18,.073),(2.01,6.45,-4.64,0)],
    [(-.28,5.13,.08,.23),(-1.01,5.79,.02,.17),(-1.61,6.16,-.58,.124),
     (-2.47,6.14,-1.24,.104),(-3.06,6.69,-1.54,.063),(-3.22,7.53,-1.65,0)],
    [(-.36,5.94,.26,.173),(.37,6.49,1.15,.135),(1.36,6.55,1.71,.112),(2.14,7.2,1.81,.074),(2.27,8.11,1.9,0)],
    [(-.76,3.91,-.26,.205),(-1.28,4.51,-1.42,.151),(-2.3,4.76,-1.95,.104),(-3.32,4.77,-2.96,.07),(-3.64,5.78,-3.43,0)],
    [(1.61,4.71,.22,.186),(2.14,5.23,1.54,.141),(2.43,5.42,2.51,.123),(3.48,5.37,3.68,.078),(3.99,6.01,4.39,0)],
    [(-.08,6.81,.36,.13),(.65,7.25,-.11,.104),(1.07,8.08,-.28,.074),(1.7,8.43,-.44,.05),(2.06,9.04,-.22,0)],
    [(-.19,7.64,.47,.074),(-1.09,8.15,.21,.057),(-1.34,8.94,.02,.042),(-1.86,9.39,.14,0)],
    [(-2.32,4.09,-.72,.158),(-3.22,4.19,.34,.127),(-4.24,4.14,1.02,.085),(-4.73,4.9,1.73,.047),(-5.52,5.34,2.08,0)],
    [(3.71,4.95,.33,.13),(4.42,4.83,1.3,.1),(5.41,5.04,1.62,.078),(6.34,5.58,1.59,0)],
]
for arm in arms:
    stem(arm,8 if arm[0][3]>.25 else 6,steps=2,thickness=BRANCH_WIDTH,sample=True)
    for i in range(1,len(arm)-1):
        p = Vector(arm[i][:3])
        direction = (Vector(arm[i+1][:3])-p).normalized()
        turn = direction.cross(Vector((0,1,0))).normalized()*(-1 if i%2 else 1)
        twist = turn*rand(.39,1.04)+direction*.52
        lift = Vector((0,rand(.2,1.15),0))
        length = rand(.76,1.38)
        q = p+length*(twist*.44+lift*.62)
        r = q+length*(twist*.55+Vector((0,rand(-.31,.4),0)))
        t = r+length*(twist*.22+Vector((0,rand(.31,.82),0)))
        twigs.append((p,q,r,t,min(.097,arm[i][3]*.73),turn))

for p,q,r,t,w,turn in twigs[::2]:
    stem([(*p,w),(*q,w*.66),(*r,w*.43),(*t,0)],4,steps=2)

# Long twisted tendrils, with occasional loops between forks.
hangs = [(-3.81,4.6,-.46,2.54),(-4.65,5.36,-.25,1.77),(-1.69,4.99,3.68,2.04),
         (3.77,4.93,.36,2.32),(4.42,4.83,1.3,1.44),(1.12,4.82,-3.15,1.78),
         (-3.32,4.77,-2.96,1.9),(3.48,5.37,3.68,2.76)]
def vine(x,y,z,length,phase,scale):
    return [(x+scale*.103*(sin(phase+k*1.41)-sin(phase)), y-k*length/6,
             z+scale*.093*(cos(phase+k*1.17)-cos(phase)), scale*.042*(1-(k/6)**2)) for k in range(7)]


vines = []


def creeper(path, group, anchor_y=None, sides=3):
    """Keep complete rings together. Side shoots use their parent's suspension point."""
    first = len(points)
    stem(path, sides, 1, cap=anchor_y is not None)
    for i,(_,y,_,radius) in enumerate(path):
        # A loop is suspended from both ends, so measure its sag below the chord.
        top = anchor_y if anchor_y is not None else path[0][1]+(path[-1][1]-path[0][1])*i/(len(path)-1)
        count = sides+1 if radius else 1
        vines.extend((first, count, group, round((top-y)*1000)))
        first += count
    assert first == len(points)


for i,(x,y,z,d) in enumerate(hangs):
    creeper(vine(x,y,z,d,rand(0,6),1),i,y)



def silk(a,b,width):
    # A two-sided filament, kept in the same draw as the wood.
    side = (b-a).cross(Vector((.41,.82,.39))).normalized()*width
    strand = [point(v,0,0,1,2) for v in (a-side,b-side,b+side,a+side)]
    faces.append(tuple(strand))



def web(anchors,center):
    poles = [spread(a) for a in anchors]
    hub = spread(center)
    for pole in poles:
        silk(hub,pole,.0075)
    for i,b in enumerate(poles):
        a = poles[i-1]
        for j in range(1,4):
            start,end = hub.lerp(a,j*.213),hub.lerp(b,j*.213)
            mid = start.lerp(end,.48).lerp(hub,.094)
            mid.y -= .032
            silk(start,mid,.005)
            silk(mid,end,.005)


web([(-.87,3.96,-.30),(-1.66,4.19,-.59),(-2.41,4.07,-.73),(-2.47,6.14,-1.24),
     (-1.61,6.16,-.58),(-1.01,5.79,.02)],(-1.63,5.01,-.54))
limits.append(len(faces))
for p,q,r,t,w,turn in twigs[1::2]:
    stem([(*p,w),(*q,w*.66),(*r,w*.43),(*t,0)],4,steps=2)
web([(1.2,4.13,.14),(1.71,4.83,.24),(2.44,5.08,.32),(1.36,6.55,1.71),
     (.37,6.49,1.15),(-.35,5.25,.04)],(1.09,5.36,.71))
web([(-.47,3.33,1.06),(-.33,3.98,1.86),(-.75,4.56,2.5),(-1.69,4.99,3.68),(-.35,5.25,.04)],(-.65,4.51,1.45))
for k,(a,b) in enumerate([(arms[0][3],arms[0][5]),(arms[1][3],arms[1][5]),(arms[7][1],arms[7][3])]):
    c,d = Vector(a[:3]),Vector(b[:3])
    creeper([(*(c.lerp(d,i/8)+Vector((0,-sin(pi*i/8)*1.13,0))),.032) for i in range(9)],len(hangs)+k)
# Broken leaders and secondary roots creeping out from the buttresses.
for i,root in enumerate(roots):
    p = Vector(root[2][:3])
    side = Vector((-p.z,0,p.x)).normalized()*(-1 if i%2 else 1)
    q = p*1.1 + side*.3
    r = p*1.38 + side*rand(.26,.64)
    stem([(*p,.118), (q.x,.067,q.z,.085), (r.x,.029,r.z,.042),
          (r.x*1.19,-.104,r.z*1.19,0)],5,steps=2)
for i,arm in enumerate(arms):
    p = Vector(arm[-2][:3])
    axis = Vector(arm[-1][:3])-p
    side = Vector((-axis.z,0,axis.x)).normalized()*(-1 if i%2 else 1)
    a = p+axis*.38+side*.24
    b = a+Vector((.12,.33,.09))+side*.11
    stem([(*p,.046),(*a,.036),(*b,.022),(*(b+axis*.34-side*.12),0)],4,steps=2)
# Torn spurs along the shoulders of the trunk.
for start, offset, width in [(3,(.35,.49,-.50),.15),(4,(-.69,.55,.09),.18),
                             (5,(.63,.32,.54),.14),(7,(-.51,.49,-.25),.11),
                             (8,(.08,.44,.60),.091),(11,(.27,.30,-.24),.060)]:
    p = Vector(trunk[start][:3])
    q = p+Vector(offset)
    r = q+Vector((offset[0]*.45,.29,offset[2]*.49))
    stem([(*p,width*1.22),(*q,width),(*r,width*.57)],7,steps=2)
    for k in range(3):
        v = Vector((sin(tau*k/3)*width*.36,0,cos(tau*k/3)*width*.36))
        stem([(*(r+v),width*.24),(*(r+v+(r-q)*rand(.13,.74)),0)],4)
limits.append(len(faces))

for p,q,r,t,w,turn in twigs:
    b = q.lerp(r,.35)+Vector((0,rand(.27,.59),0))-turn*.31
    stem([(*q,w*.48),(*b,w*.32),(*(b-turn*.34+Vector((0,rand(.05,.46),0))),0)],3)
    b = r+turn*rand(.12,.43)+Vector((0,.15,0))
    stem([(*r,w*.37),(*b,w*.22),(*(b+Vector((0,.29,0))),0)],3)
for i,(x,y,z,d) in enumerate(hangs):
    creeper(vine(x,y,z,d*.67,rand(0,6),.65),i,y)
web([(-2.30,4.76,-1.95),(-3.32,4.77,-2.96),(-2.47,6.14,-1.24),(-1.61,6.16,-.58)],(-2.48,5.31,-1.75))
# Long raised folds follow the grain from each root to the main fork.
for k in range(12):
    path = []
    end = 5+k%4
    for i,(x,y,z,w) in enumerate(trunk[:end]):
        a = tau*k/12+.125*i+.16*sin(k+i*.94)
        rad = w*TRUNK_WIDTH*(.88 if 0<i<end-1 else .66)
        path.append((x+cos(a)*rad,y,z+sin(a)*rad,
                     w*(.16+.085*sin(i+k)) if i<end-1 else 0))
    stem(path,6,steps=3,thickness=TRUNK_WIDTH)

# Ragged secondary crowns. Keep the negative space underneath the heavy limbs.
for i,(p,q,r,t,w,turn) in enumerate(twigs):
    reach = (t-r).normalized()
    side = Vector((-turn.z,0,turn.x))
    for j in range(3 if i%3 else 2):
        a = r.lerp(t,.12+.24*j)
        axis = (side*(-1 if j%2 else 1)*rand(.16,.42)
                +turn*rand(-.28,.27)+reach*rand(.15,.38))
        b = a + axis*.62
        c = b + axis*.38 + Vector((0,rand(.13,.38),0))
        d = c + Vector((0,rand(.04,.23),0)) - side*.10
        stem([(*a,w*.28),(*b,w*.19),(*c,w*.11),(*d,0)],3)
        if (j+i)%2 == 0:
            end = b + axis*.65 + turn*.14
            stem([(*b,.011),(*end,.007),(*(end+reach*.16),0)],3)
    # A bent, heavier spur turning back into the crown.
    a = p.lerp(q,.49)
    b = a - turn*.32 + Vector((0,.24,0))
    c = b - turn*.19 + side*.32
    d = c + reach*.42
    stem([(*a,w*.51),(*b,w*.36),(*c,w*.25),(*d,0)],4,steps=2)
    stem([(*c,w*.17),(*(c+side*.19+reach*.27),0)],3)

# Braided creepers and a few curled, drying tips.
for i,(x,y,z,length) in enumerate(hangs):
    line = []
    for j in range(19):
        u = j/18
        a = 2.8*tau*u+i
        rad = .071+.16*(u**4)
        line.append((x+rad*cos(a), y-u*length*.94+(.32*u**13),
                     z+rad*sin(a),.024*(1-u*u)))
    creeper(line,i,y,4)
    for j in (4,8,11,14):
        a = Vector(line[j][:3])
        b = a+Vector((sin(j)*.108,-.14,cos(j)*.102))
        creeper([(*a,.018),(*b,.012),(*(b+Vector((.04,-.26,.03))),0)],i,y)

# Callused lips and a charcoal-coloured recess on old limb scars.
def scar(center, normal, width, length, tilt):
    # Retain the inset as the trunk narrows around its bent centreline.
    center = trunk_center(center[1]).lerp(Vector(center),TRUNK_WIDTH)
    width *= TRUNK_WIDTH
    length *= .9
    axis = Vector(normal).normalized()
    across = Vector((0,1,0)).cross(axis).normalized()
    up = axis.cross(across)
    across,up = across*cos(tilt)+up*sin(tilt), up*cos(tilt)-across*sin(tilt)
    prev = None
    for radius,depth,tone in [(1.26,-.59,.48),(1.05,.05,.79),(.91,.32,1.16),
                              (.65,.42,.89),(.48,.26,.38),(.26,-.06,.16)]:
        row = []
        for j in range(17):
            a = tau*j/16
            u = cos(a)*radius*(1-.18*sin(a)+.11*sin(4*a))
            v = sin(a)*radius*(1+.09*sin(3*a))
            p = Vector(center)+across*width*u+up*length*v+axis*width*(depth+.074*sin(a*5))
            row.append(point(p,u*.29,v*.29,tone,0))
        seams.append((row[0], row[-1]))
        if prev:
            for j in range(16):
                faces.append((prev[j],prev[j+1],row[j+1],row[j]))
        prev = row
    faces.append(tuple(prev[:-1]))


scar((-.42,1.54,-.38),(-.21,.12,-1),.19,.41,-.29)
scar((.42,2.95,.32),(.64,.23,1),.25,.47,.42)
scar((-.24,3.54,.02),(-1,.11,.46),.18,.29,.26)
scar((.38,4.35,-.52),(.36,.22,-1),.16,.33,.15)
scar((-.43,5.55,.29),(-.62,.12,1),.11,.20,-.26)

# Wind-stripped splinters and irregular seams on the broad boughs.
for arm in arms:
    for side in (-1,1):
        path = []
        for i,(x,y,z,w) in enumerate(arm[:-1]):
            v = Vector(arm[i+1][:3])-Vector((x,y,z))
            across = v.cross(Vector((0,1,0))).normalized()
            up = across.cross(v).normalized()
            a = .55*i+side*1.6
            rim = Vector((x,y,z))+(cos(a)*up+sin(a)*across)*w*BRANCH_WIDTH*(.91 if i else .62)
            path.append((*rim, w*rand(.12,.23) if i<len(arm)-2 else 0))
        stem(path,5,steps=3,thickness=BRANCH_WIDTH)
limits.append(len(faces))

def triangulate(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points,[],faces)
    assert not mesh.validate()
    mesh.update()
    mesh.calc_loop_triangles()
    return mesh


mesh = triangulate('Greyvein Thorn')
verts,indices,counts = [],[],[]
normals = [v.normal.copy() for v in mesh.vertices]
for a,b in seams:
    normals[a] = normals[b] = (normals[a]+normals[b]).normalized()
for v,(u,t,tone,kind) in zip(mesh.vertices,style):
    x,z,y = v.co
    a,c,b = normals[v.index]
    if kind == 2:
        a,b,c = 0,1,0
    verts.extend([round(n*1000) for n in (x,y,-z)]+[round(n*127) for n in (a,b,-c)]
                 +[round(u*512),round(t*512),round(tone*100),kind])
for tri in mesh.loop_triangles:
    assert tri.area > 1e-10
    while len(counts)<len(limits) and tri.polygon_index >= limits[len(counts)]:
        counts.append(len(indices)//3)
    indices.extend(reversed(tri.vertices[:]))
    if style[tri.vertices[0]][3] == 2:
        indices.extend(tri.vertices[:])
counts.append(len(indices)//3)
print('Greyvein Thorn triangles',counts)
bpy.data.meshes.remove(mesh)

# Only the wood skeleton casts shadows. Keep the elbows of the heavy limbs
# and taper the smaller shoots directly to their tips.
points.clear()
style.clear()
faces.clear()
seams.clear()
stem(trunk,6,thickness=TRUNK_WIDTH)
for root in roots:
    stem(root,3)
for arm in arms:
    stem(arm,4 if arm[0][3]>.25 else 3,thickness=BRANCH_WIDTH)
for p,q,r,t,w,turn in twigs:
    path = [(*p,w),(*q,w*.66),(*t,0)] if w>.065 else [(*p,w),(*t,0)]
    stem(path,3)

mesh = triangulate('Greyvein Thorn Shadow')
# Weld the UV seams, since the shadow pass only needs positions.
positions,shadow_indices,remap = [],[],[]
welded = {}
for v in mesh.vertices:
    x,z,y = v.co
    xyz = tuple(round(n*1000) for n in (x,y,-z))
    if xyz not in welded:
        welded[xyz] = len(welded)
        positions.extend(xyz)
    remap.append(welded[xyz])
for tri in mesh.loop_triangles:
    assert tri.area > 1e-10
    shadow_indices.extend(remap[i] for i in reversed(tri.vertices[:]))
bpy.data.meshes.remove(mesh)
shadow = dict(positions=positions,indices=shadow_indices)
print('Greyvein Thorn shadow triangles',len(shadow_indices)//3)
target = Path(__file__).resolve().parents[1] / 'src/babylon/world/statics/greyveinThorn.json'
target.write_text(json.dumps(dict(vertices=verts,indices=indices,counts=counts,coverage=coverage,shadow=shadow,vines=vines),separators=(',',':'))+'\n')
