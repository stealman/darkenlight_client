import { VertexData } from '@babylonjs/core'
import type { Texture } from '@babylonjs/core'
import type { PBRCustomMaterial } from '@babylonjs/materials'

// Each buttress is a ridge with two shoulders that merge into the trunk.
// Angles and lengths are authored in pairs, in order around the cut.
const profiles = [
    {oval: .96, lean: .04, roots: [[0, .89], [1.32, .76], [2.26, 1.02], [3.8, .83], [5.26, .9]]},
    {oval: .85, lean: -.07, roots: [[0, 1.08], [1.62, .83], [3.1, .98], [4.52, .78]]},
    {oval: .92, lean: .08, roots: [[0, .75], [.94, .94], [2.2, .79], [3.08, .96], [4.22, .77], [5.5, .82]]},
    {oval: .89, lean: -.04, roots: [[0, .98], [1.12, .74], [2.61, .81], [3.52, 1.1], [4.97, .87]]},
]
export const STUMP_COUNT = profiles.length
export const STUMP_AXE_HEIGHT = .58

export function configureStumpSurface(material: PBRCustomMaterial, bark: Texture) {
    material.AddUniform('stumpBark', 'sampler2D', bark)
    material.Vertex_Definitions(`${material.CustomParts.Vertex_Definitions}
        varying vec3 vStump;
    `)
    material.Vertex_Before_PositionUpdated(`${material.CustomParts.Vertex_Before_PositionUpdated}
        // The cut uses a negative atlas offset. Keep the unwrapped bark UV on the sides.
        vStump = uv.x < 0.0 ? vec3(position.xz, 1.0) : vec3(uv, 0.0);
    `)
    material.Fragment_Definitions(`${material.CustomParts.Fragment_Definitions}
        varying vec3 vStump;
    `)
    material.Fragment_Before_Lights(`${material.CustomParts.Fragment_Before_Lights}
        if (vStump.z < .5) {
            vec3 bark = texture2D(stumpBark, vec2(vStump.x * 2.0, .076 + .34 * vStump.y)).rgb;
            surfaceAlbedo *= vec3(.32) + bark * bark * vec3(6.0, 7.3, 8.5);
        } else {
            vec2 p = vStump.xy + vec2(.021, -.037);
            float radius = length(p) + .008 * sin(p.x * 18.0 + p.y * 8.0) + .004 * sin(p.y * 39.0);
            float rings = sin(radius * 173.0 + 1.2 * sin(radius * 26.0));
            float fade = 1.0 - smoothstep(.008, .024, fwidth(radius));
            surfaceAlbedo *= 1.15 - .39 * smoothstep(.18, .99, rings) * fade;
        }
    `)
}

export function stumpGeometry(slot: number, cutU: number, cutV: number) {
    const {roots, oval, lean} = profiles[slot]
    const positions: number[] = [], indices: number[] = [], colors: number[] = [], uvs: number[] = [], normals: number[] = []
    function vertex(x: number, y: number, z: number, u: number, v: number, light: number, warm = false) {
        positions.push(x, y, z)
        colors.push(light, light * (warm ? .78 : .95), light * (warm ? .53 : .86), 1)
        uvs.push(u, v)
        return positions.length / 3 - 1
    }
    function bridge(a: number, b: number, c: number, d: number) {
        indices.push(a, b, d, a, d, c)
    }
    const sides = roots.length * 4
    const cut = (x: number, z: number, tint: number) =>
        vertex(x, .5, z, cutU + .5 + x * .97, cutV + .5 + z / oval * .97, tint, true)
    const center = cut(0, 0, .79)
    const rows = 5, stride = rows + 4
    const bark = positions.length / 3
    const edge: number[] = []
    for (let i = 0; i <= sides; i++) {
        const k = i % sides, root = Math.floor(k / 4), phase = k % 4
        const [angle, length] = roots[root]
        const end = roots[root + 1]?.[0] ?? 2 * Math.PI
        const a = angle + (end - angle) * [0, .18, .52, .83][phase]
        const ridge = [1, .39, 0, .32][phase]
        const grain = Math.sin(k * 13.73 + 2.71 * slot)
        const radius = .445 + grain * .019 + .023 * Math.cos(3 * a + slot) + ridge * .033
        const extension = (length - .55) * ridge * .38
        const u = .035 + .93 * (i / sides)
        const shade = .82 + .26 * ridge + .14 * grain
        function layer(y: number, r: number, twist: number, v: number, light: number) {
            const x = Math.cos(a + twist) * r + lean * (.5 - y)
            const z = Math.sin(a + twist) * r * oval
            vertex(x, y, z, u, v, light)
        }
        // The skirt extends into the ground. The level inner face seats the axe.
        layer(-.61, radius + .07 + extension, .11, .04, shade * .45)
        layer(-.39 + ridge * .03, radius + .03 + extension * .78, .075, .19, shade * .73)
        layer(-.16 + ridge * .21, radius + extension * .21, .03, .43, shade)
        layer(.427 + .045 * grain, radius, 0, .87, shade * 1.09)
        layer(.49 + .019 * grain, radius * .97, 0, .96, shade * .69)
        const h = bark + i * stride
        if (i) for (let j = 0; j < rows - 1; j++) bridge(h - stride + j, h + j, h - stride + j + 1, h + j + 1)

        const x = Math.cos(a) * radius, z = Math.sin(a) * radius * oval
        const rim = vertex(.97 * x, .49 + .019 * grain, .97 * z, u, .96, .33)
        vertex(.88 * x, .5, .88 * z, u, .83, .51)
        if (i) bridge(rim - stride, rim, rim - stride + 1, rim + 1)
        const sap = cut(.88 * x, .88 * z, 1.34)
        const heart = cut(.76 * x, .76 * z, .98 + grain * .09)
        if (i) bridge(sap - stride, sap, heart - stride, heart)
        edge.push(heart)
    }
    // Split a few wedges of the heartwood to form tapered checks coplanar with the cut.
    for (let i = 0; i < sides; i++) {
        const a = edge[i], b = edge[i + 1]
        if (i !== 1 && i !== Math.floor(sides * .58) && !(slot % 2 && i === sides - 4)) {
            indices.push(center, a, b)
            continue
        }
        const x = positions[a * 3], z = positions[a * 3 + 2]
        const reach = i === 1 ? .24 : .54
        const end = cut(x * reach, z * reach, .74)
        const sx = x + (positions[b * 3] - x) * .17, sz = z + (positions[b * 3 + 2] - z) * .17
        indices.push(center, end, b, end, cut(sx, sz, .82), b,
            cut(x * reach, z * reach, .14), cut(x, z, .09), cut(sx, sz, .12))
    }
    // Arched roots sink below the terrain at both edges and at the tip.
    for (const [i, [angle, length]] of roots.entries()) {
        const start = positions.length / 3
        const turn = Math.sin(i * 3.8 + slot) * .22
        const cross = [[-1, -.16], [-.72, .67], [.04, 1], [.64, .79], [1, -.18]]
        for (const [j, [r, w, h]] of [[.33, .16, .64], [.56, .139, .34],
            [length * .87, .095, .14], [length + .05, .033, -.035]].entries()) {
            const a = angle + .09 + turn * j / 3
            for (const [side, arch] of cross) {
                const x = r * Math.cos(a) - side * w * Math.sin(a) + lean
                const z = r * Math.sin(a) * oval + side * w * Math.cos(a)
                vertex(x, -.52 + arch * h, z, .5 + i * .06 + side * .048, .86 - j * .25, .48 + .51 * arch)
            }
            if (!j) continue
            for (let k = 0; k < cross.length - 1; k++) {
                const a = start + (j - 1) * cross.length + k
                bridge(a, a + cross.length, a + 1, a + cross.length + 1)
            }
        }
    }
    VertexData.ComputeNormals(positions, indices, normals)
    const data = new VertexData()
    Object.assign(data, {positions, indices, normals, uvs, colors})
    return data
}
