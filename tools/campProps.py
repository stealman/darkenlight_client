"""Run with Blender -b --factory-startup --python tools/campProps.py.
Build indexed, Y-up camp prefabs. Keep material seams in one draw per prop.
"""
import bpy
import json
from math import cos, sin, tau, sqrt
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from pathlib import Path

target = Path(__file__).resolve().parents[1] / "src/babylon/world/statics/campProps.json"
assets = {}
points, faces, attributes = [], [], []
ivory, aged, teeth, horn, cavity = 0xd3c29e, 0xb69b77, 0xebddba, 0x765945, 0x372c25
clay, iron, stave, lid = 0xa2623c, 0x5a5149, 0x986237, 0xad7847


def vertex(p, color, surface, u, v, exposure):
    points.append((p[0], -p[2], p[1]))
    attributes.append((color, surface, u, v, exposure))
    return len(points) - 1


def join(a, b):
    for i in range(len(a)-1):
        faces.append((a[i], a[i+1], b[i+1], b[i]))


def sweep(path, color=ivory, sides=6, aspect=1, ref=(0, 1, 0), surface=5, caps=True, uv_range=(0, 1)):
    """Transport a cross-section along a bent bone or ceramic handle."""
    centers = [Vector(row[:3]) for row in path]
    u = Vector(ref)
    for k, row in enumerate(path):
        axis = (centers[min(k+1,len(path)-1)] - centers[max(0,k-1)]).normalized()
        v = axis.cross(u).normalized()
        u = v.cross(axis)
        ring = []
        for i in range(sides):
            a = tau*i/sides
            p = centers[k] + row[3]*(cos(a)*u*aspect + sin(a)*v)
            ring.append(vertex(p, color, surface, i/sides, uv_range[0]+uv_range[1]*k/(len(path)-1),
                               row[4] if len(row)>4 else 1))
        if k:
            join(prev+[prev[0]], ring+[ring[0]])
        elif caps:
            faces.append(tuple(reversed(ring)))
        prev = ring
    if caps:
        faces.append(tuple(ring))


def bake(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    assert not mesh.validate(), name
    mesh.update()
    mesh.calc_loop_triangles()
    tree = BVHTree.FromPolygons(points, faces)
    # Short-range ambient occlusion for sockets, seams and the underside of rims.
    samples = []
    for i in range(32):
        h = (i+.5)/32
        a = i*2.399963
        samples.append((sqrt(1-h)*cos(a), sqrt(1-h)*sin(a), sqrt(h)))
    vertices, indices = [], []
    for vert in mesh.vertices:
        x, y, z = vert.co
        color, surface, s, t, exposure = attributes[vert.index]
        n = vert.normal
        assert n.length > .99, (name, vert.index)
        u = n.orthogonal().normalized()
        v = n.cross(u)
        occlusion = 0
        for a,b,h in samples:
            dist = tree.ray_cast(vert.co+n*.001, u*a+v*b+n*h, .16)[3]
            if dist is not None:
                occlusion += 1-dist/.16
        light = exposure * (1-.81*occlusion/len(samples))
        vertices.extend((x, z, -y, s, t, color, surface, light))
    for tri in mesh.loop_triangles:
        assert tri.area > 1e-8, (name, tri.index)
        indices.extend(reversed(tri.vertices[:]))
    assets[name] = dict(vertices=[round(f,5) for f in vertices], indices=indices)
    print(name, len(points), 'verts', len(indices)//3, 'tris')
    bpy.data.meshes.remove(mesh)
    points.clear()
    attributes.clear()
    faces.clear()


def skull():
    # Flattened cranial vault tapers into the nasal bridge. Forward is +Z.
    sweep([(0,.17,-.265,.085,.62),(0,.184,-.19,.176),(0,.172,-.093,.204),
           (0,.149,.01,.163),(0,.119,.096,.092),(0,.096,.225,.07),
           (0,.087,.313,.052,.77)], sides=10, aspect=.84)
    for s in (-1,1):
        sweep([(s*.119,.225,-.16,.095,.65),(s*.232,.277,-.175,.084),
               (s*.301,.308,-.192,.076,.57),(s*.369,.323,-.196,.061,1.28),
               (s*.488,.353,-.195,.049,.79),
               (s*.572,.435,-.17,.033),(s*.611,.542,-.092,.016,.68),
               (s*.603,.603,-.016,.003,.42)], horn, 6)
        sweep([(s*.132,.232,-.168,.099,.64),(s*.193,.257,-.171,.103),
               (s*.23,.277,-.175,.091,.8)], aged, 8, caps=False)
        # Eye socket with a flared brow, a recessed inner wall and dark floor.
        eye = Vector((s*.139,.245,-.005))
        normal = Vector((s*.61,.76,.36)).normalized()
        tangent = normal.cross(Vector((0,0,1))).normalized()
        up = normal.cross(tangent)
        for k,(r,h,c,f) in enumerate([(.095,-.046,aged,.73),(.088,.012,ivory,1),
                                      (.062,.026,teeth,1),(.054,.009,cavity,.39)]):
            ring=[]
            for i in range(8):
                a=tau*i/8
                p=eye + normal*h + r*(cos(a)*tangent*.86+sin(a)*up)
                ring.append(vertex(p,c,5,0,0,f))
            if k:
                join(prev+[prev[0]],ring+[ring[0]])
            prev=ring
        faces.append(tuple(ring))
        sweep([(s*.172,.154,-.109,.037),(s*.213,.114,.005,.028),
               (s*.144,.078,.099,.034),(s*.065,.071,.241,.03)],ivory,5)
        sweep([(s*.102,.083,.061,.042),(s*.086,.062,.144,.039),
               (s*.051,.048,.29,.037)], aged,6)
        for i in range(4):
            x=s*(.11-.011*i)
            z=.079+.038*i
            sweep([(x,.061,z,.021,.64),(x,.013,z+.006,.018)],teeth,4,ref=(1,0,0))
        sweep([(s*.012,.187,.134,.008),(s*.031,.164,.215,.022),
               (s*.023,.138,.302,.015)],cavity,6,aspect=.42)
    bake('skull')


def bones():
    for i in range(5):
        z=-.265+i*.127
        h=[.173,.226,.261,.227,.162][i]
        x=-.067+i*.036
        sweep([(x-.235,.004,z,.027,.6),(x-.209,h*.54,z-.011,.034),
               (x-.126,h*.92,z-.03,.032),(x-.019,h,z-.04,.029),
               (x+.113,h*.88,z-.045,.024),(x+.196,h*.58,z-.033,.019),
               (x+.24,h*.19,z-.003,.009,.7)],ivory,5,aspect=.74)
        sweep([(x-.254,.073,z-.072,.046,.73),(x-.237,.067,z+.018,.057),
               (x-.21,.079,z+.075,.036,.71)],aged,5)
    bake('ribs')
    sweep([(-.38,.074,-.134,.064),(-.272,.071,-.116,.046),(-.12,.063,-.069,.039),
           (.129,.058,.019,.036),(.282,.073,.098,.048),(.37,.081,.137,.071)],ivory,7)
    for s in (-1,1):
        for j in (-1,1):
            sweep([(s*.278,.066,s*.102+j*.009,.046,.7),(s*.36,.074,s*.136+j*.045,.072),
                   (s*.416,.066,s*.142+j*.053,.052),(s*.434,.061,s*.149+j*.051,.021,.78)],ivory,6)
    bake('longBone')
    for s in (-1,1):
        sweep([(s*.212,.205,-.239,.024),(s*.216,.119,-.204,.05),
               (s*.193,.064,-.166,.064),(s*.156,.046,.023,.047),
               (s*.097,.041,.201,.039),(s*.042,.048,.266,.041),
               (0,.054,.271,.039)],ivory,6,aspect=1.15,caps=False)
        sweep([(s*.192,.063,-.16,.054,.74),(s*.181,.182,-.132,.034),
               (s*.173,.237,-.107,.011)],aged,5,ref=(1,0,0))
        for i in range(6):
            x=s*(.183-i*.012)
            z=-.126+i*.046
            sweep([(x,.073,z,.029,.55),(x,.12,z,.026),(x-s*.009,.142-i*.004,z+.008,.016)],
                  teeth,4,ref=(1,0,1))
        for i in range(2):
            x=s*(.019+i*.037)
            sweep([(x,.068,.266,.022,.7),(x,.117,.297,.019)],teeth,4,ref=(1,0,1))
    bake('jaw')
    for i,(x,z,a,l,r) in enumerate([(-.3,-.17,.23,.27,.04),(-.165,.192,-.52,.403,.043),
            (.123,.282,-.28,.217,.029),(.247,-.254,1.08,.165,.032),
            (-.285,.117,-1.1,.135,.021),(.02,-.26,1.24,.148,.024),
            (.069,.132,.53,.105,.018),(-.106,-.047,.25,.115,.024)]):
        # Thin splinters use triangular cross sections and a chipped point.
        large = i in (0,1)
        shape = [(0,1,1,.65),(.21,1.04,1.09,1),(.48,.97,.66,.92),(1,.72,.44,.74)] if large else [
            (0,.81,.82,.6),(.27,.96,1,1),(1,.45,.21,.76)]
        sweep([(x+t*l*cos(a),r*h,z+t*l*sin(a),r*w,f) for t,h,w,f in shape],
              aged if i in (3,5) else ivory,4 if large else 3)
    bake('fragments')

def turn(profile, sides, color, surface, close=False, center=(0,0)):
    for k,(y,r,f) in enumerate(profile):
        ring=[]
        for i in range(sides+1):
            t=i/sides
            a=tau*t
            p=(center[0]+r*cos(a), y, center[1]-r*sin(a))
            patina = 1
            if color == iron:
                patina = .95 + .26*sin(a*5+y*13) + .13*cos(a*7-y*4)
            ring.append(vertex(p,color,surface,t,y,f*patina))
        if k:
            join(prev,ring)
        prev=ring
    if close:
        faces.append(tuple(ring[:-1]))


def amphora(low):
    foot=[(-.008,.19,.53),(.046,.213,.84)]
    belly=[(.27,.341,.88),(.49,.374,1),(.62,.343,1),(.741,.211,.94)]
    neck=[(.79,.156,.73),(.884,.157,.61)]
    lip=[(.949,.21,1.31),(.966,.146,1.38),(.786,.129,.005)]
    profile=foot+belly+neck+lip
    if low:
        profile=[profile[i] for i in (0,2,3,4,6,7,8,9,10)]
    turn(profile, 8 if low else 12, clay, 5.25, True)
    for s in (-1,1):
        path=[(s*.306,.559,0,.057,.52),(s*.405,.655,0,.045),
              (s*.434,.785,0,.041),(s*.39,.853,0,.043),(s*.299,.865,0,.045),
              (s*.148,.822,0,.056,.61)]
        sweep([path[i] for i in ((0,1,3,5) if low else (0,1,2,3,5))],clay,4,
              ref=(0,0,1),surface=5.25,caps=False,uv_range=(.61,.24))
    bake('potLow' if low else 'pot')


def barrel():
    # Staves with shaded bevels. Hoops are relief geometry, not separate meshes.
    n=12
    profile=[(-.008,.278,.53),(.174,.316,.83),(.414,.338,1),(.659,.318,.88),(.838,.278,1)]
    for i in range(n):
        color=[stave,0x825632,0x97683f,0x784c2a,0x916341][i%5]
        for j,(y,r,f) in enumerate(profile):
            ring=[]
            for t,dr,l in [(0,-.008,.28),(.056,0,1.19),(.95,0,1),(1,-.008,.28)]:
                a=tau*(i+t)/n
                ring.append(vertex((r*cos(a),y,-r*sin(a)),color,0,(i%5+t)/5,y*1.14,f*l))
            if j:
                join(prev,ring)
            prev=ring
    turn([(.838,.278,.88),(.838,.256,.96),(.753,.255,.08)],n,0x6a4129,5,True)
    for y,r,taper in [(.084,.308,.006),(.268,.342,.003),(.568,.344,-.003),(.764,.309,-.005)]:
        turn([(y-.031,r-taper-.016,.34),(y-.021,r-taper,.62),
              (y+.018,r+taper,1.08),(y+.032,r+taper-.018,1.72)],n,iron,5)
        for i in range(0,n,4):
            a=tau*(i+.48)/n
            sweep([(d*cos(a),y,-d*sin(a),w) for d,w in [(r-.019,.015),(r-.001,.012)]],
                  0x928879,4,caps=True)
    bake('barrel')
    # Separate lid for the interactive container. Chord-cut planks fill the iron rim.
    turn([(.82,.252,.35),(.846,.275,.67),(.876,.276,1.15),(.883,.25,.96),(.864,.245,.47)],
         n,iron,5)
    for i in range(5):
        row=[]
        for j in range(5):
            x=-.249+.0996*(i+j/4)
            z=sqrt(max(0,.253**2-x*x))
            y=.874+(.004 if i%2 else 0)-(.008 if j in (0,4) else 0)
            nxt=[vertex((x,y,q),lid,0,x*1.88+.5,q*1.88+.5,.42 if j in (0,4) else 1.12) for q in (z,-z)]
            if j:
                join(nxt,row)
            row=nxt
    turn([(.872,.048,.3),(.89,.043,1),(.9,.035,1.22)],8,0x573720,5,True,center=(.104,-.055))
    bake('lid')


skull()
bones()
amphora(False)
amphora(True)
barrel()
target.write_text(json.dumps(assets,separators=(',',':'))+'\n')
