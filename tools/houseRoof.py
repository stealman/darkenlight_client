"""Blender background script. Bake one reusable overlapping slate panel to indexed Babylon geometry."""
import bpy
import json
from pathlib import Path
from random import Random

rng = Random(31)
vertices, faces, texcoords = [], [], []
rows, cols = 7, 6

# A continuous seam at either end allows panels to abut. The projecting edge
# of each course has its own normals and darker ambient occlusion.
def strip(first, second):
    base = len(vertices)
    for (x, height, z, u, v, ao) in first + second:
        vertices.append((x - .5, .5 - z, height))
        texcoords.append((u, v, ao))
    n = len(first)
    for i in range(base, base + n - 1):
        faces.append((i, i+n, i+n+1, i+1))

for row in range(rows):
    a, b = [], []
    for col in range(cols + 1):
        t = col / cols
        bow = rng.uniform(-.014, .014) if 0 < col < cols else 0
        # The upper ends tuck under the preceding lip.
        a.append((t, -.22, row / rows - .015, t, row / 9, .63))
        b.append((t, .23 + bow * 8, (row+1) / rows + bow, t, (row + .98) / 9, 1.08))
    strip(a, b)
    strip(b, [(x, -.33, z, u, v + .002, .38) for x, y, z, u, v, ao in b])

mesh = bpy.data.meshes.new("Hand split slate")
mesh.from_pydata(vertices, [], faces)
mesh.update()
uvs = mesh.uv_layers.new(name="Slate")
colors = mesh.vertex_colors.new(name="Exposure")
for loop in mesh.loops:
    u, v, ao = texcoords[loop.vertex_index]
    uvs.data[loop.index].uv = (.007 + .486 * u, .493 - .486 * v)
    colors.data[loop.index].color = (ao, ao, ao, 1)
mesh.calc_loop_triangles()
positions, uv, shade = [], [], []
for vert in mesh.vertices:
    x, y, z = vert.co
    positions.extend([x, z, -y])
for loop in mesh.loops:
    while len(shade) <= loop.vertex_index:
        shade.append(0)
        uv.extend([0, 0])
    i = loop.vertex_index
    shade[i] = colors.data[loop.index].color[0]
    uv[i*2:i*2+2] = uvs.data[loop.index].uv

def pack(values):
    return [round(f, 5) for f in values]

data = dict(positions=pack(positions), uvs=pack(uv), exposure=pack(shade),
            indices=[i for tri in mesh.loop_triangles for i in reversed(tri.vertices[:])])
target = Path(__file__).resolve().parents[1] / "src/babylon/world/buildings/slatePanel.json"
target.write_text(json.dumps(data, separators=(",", ":")) + "\n")
