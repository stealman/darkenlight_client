// Author in the human GLB bind space (+X forward, +Y up, -Z left).
// Preserve the original joint order. Only geometry is swapped at runtime.
import { NodeIO } from '@gltf-transform/core'
import { prune, simplify } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import { makeAtlas, mailUV } from './outfitAtlas.mjs'

const io = new NodeIO()
const dir = 'public/models/human/'
const tiles = { mail: [1024, 0], plate: [0, 1024], leather: [1024, 1024], watch: [0, 512], robe: [256, 512], tunic: [512, 512] }
const watchSteel = [768, 512]
const clamp = (v) => Math.min(1, Math.max(0, v))
const weights = (bone, secondary = 0, amount = 0) => [
    [bone, secondary, 0, 0],
    [1 - amount, amount, 0, 0],
]
const tau = Math.PI * 2
const { cos, sin, abs } = Math
const single = weights(0)

// Follow the two connected trouser UV islands down to the boot cuffs.
// The cuffs and belt overlap their height range but have separate UV seams.
function mailPanels(primitive) {
    const positions = primitive.getAttribute('POSITION')
    const panel = new Map()
    const indices = primitive.getIndices().getArray()
    for (let i = 0; i < positions.getCount(); i++) {
        const [x, y] = positions.getElement(i, [])
        if (y > 0.43 && y < 0.75) panel.set(i, Math.sign(x))
    }
    let size
    do {
        size = panel.size
        for (let i = 0; i < indices.length; i += 3) {
            const a = indices[i], b = indices[i + 1], c = indices[i + 2]
            const side = panel.get(a) || panel.get(b) || panel.get(c)
            if (side) panel.set(a, side).set(b, side).set(c, side)
        }
    } while (panel.size !== size)
    return panel
}

class Tailor {
    constructor(doc, female, style) {
        this.doc = doc
        this.female = female
        this.style = style
        this.cx = female ? 0.115 : -0.046
        this.data = { POSITION: [], NORMAL: [], TEXCOORD_0: [], JOINTS_0: [], WEIGHTS_0: [] }
        this.indices = []
    }

    point(p, n, uv, [j, w]) {
        const d = this.data
        d.POSITION.push(...p)
        d.NORMAL.push(...n)
        d.TEXCOORD_0.push(...uv)
        d.JOINTS_0.push(...j)
        d.WEIGHTS_0.push(...w)
        return d.POSITION.length / 3 - 1
    }

    upper(primitive) {
        const get = (kind, i) => primitive.getAttribute(kind).getElement(i, [])
        const ids = new Map()
        const full = ['watch', 'tunic', 'robe'].includes(this.style)
        const index = primitive.getIndices()
        for (let i = 0; i < index.getCount(); i += 3) {
            const tri = [0, 1, 2].map((k) => index.getScalar(i + k))
            // Retain hands and sleeves across the waist cut.
            if (
                tri.every((j) => {
                    const [, y] = get('POSITION', j)
                    const arm = get('JOINTS_0', j).some((b, k) => b >= 2 && b < 8 && get('WEIGHTS_0', j)[k] > 0.1)
                    if (full) return !(arm && y < 4.08) && (this.style === 'watch' || y < 5.12)
                    return y < 3.33 && !arm
                })
            )
                continue
            for (const j of tri) {
                if (!ids.has(j)) {
                    const pos = get('POSITION', j),
                        joints = get('JOINTS_0', j),
                        w = get('WEIGHTS_0', j)
                    const arm = joints.some((b, k) => b >= 2 && b < 8 && w[k] > 0.1)
                    if (!arm && this.style === 'leather' && pos[1] < 4) {
                        // Sit the female shirt's buckle over the higher waistband.
                        // Leave the overlap inside the trousers below it.
                        if (this.female && pos[1] > 3.32) {
                            const belt = clamp((4 - pos[1]) / 0.52)
                            pos[1] += 0.21 * belt * clamp((pos[0] + 0.16) / 0.56)
                            pos[2] *= 1 - 0.09 * belt
                        }
                        const tuck = 0.6 * clamp((3.64 - pos[1]) / 0.26)
                        pos[0] += (this.cx - pos[0]) * tuck
                        pos[2] *= 1 - tuck
                    }
                    if (!arm && pos[1] < 3.52) {
                        const t = Math.max(0, Math.min(1, (3.52 - pos[1]) * 4))
                        pos[0] += (this.cx - pos[0]) * 0.4 * t
                        pos[2] *= 1 - 0.4 * t
                        // Close only the overlap under the waistband. Never drag
                        // a remnant of the original thigh out of the trousers.
                        if (pos[1] < 3.32) {
                            pos[1] = 3.26
                            joints.fill(0)
                            w.fill(0)
                            w[0] = 1
                        }
                    }
                    if (full && arm && pos[1] > 3.92) {
                        pos[0] = this.cx + (pos[0] - this.cx) * 0.64
                        const axis = (this.female ? 0.745 : 1.04) * Math.sign(pos[2])
                        pos[2] = axis + (pos[2] - axis) * 0.61
                    }
                    const [u, v] = get('TEXCOORD_0', j)
                    ids.set(j, this.point(pos, get('NORMAL', j), [(u + Number(this.female)) * 0.25, v * 0.25], [joints, w]))
                }
                this.indices.push(ids.get(j))
            }
        }
    }

    // Profiles proceed bottom to top: height, depth, width, texture row,
    // horizontal centre, lateral distance from centre, bone weights.
    surface(rows, sides = 12, sign = 1, shape = null, style = this.style, inseam = -1) {
        const [tx, ty] = style === 'watchSteel' ? watchSteel : tiles[style]
        let prev
        rows.forEach(([y, rx, rz, v, x = this.cx, z = 0, binding = single], row) => {
            const ring = []
            const low = rows[Math.max(0, row - 1)],
                high = rows[Math.min(rows.length - 1, row + 1)]
            for (let k = 0; k <= sides; k++) {
                const a = (k / sides - 0.25) * tau
                let p = [x + rx * cos(a), y, sign * (z + rz * sin(a))]
                let n = [cos(a), (low[1] - high[1]) / Math.max(0.055, high[0] - low[0]), sign * sin(a)]
                let b = binding
                if (shape) [p, n, b] = shape(p, n, b, row, a)
                const length = Math.hypot(...n)
                const uv = [(tx + 3 + (250 * k) / sides) / 2048, (ty + v) / 2048]
                const id = this.point(
                    p,
                    n.map((t) => t / length),
                    uv,
                    b,
                )
                ring.push(id)
                const inside = inseam >= 0 && row > inseam && (k <= sides / 4 || k > (sides * 3) / 4)
                if (prev && k && !inside) {
                    const four = [prev[k - 1], ring[k - 1], id, prev[k]]
                    if (sign < 0) four.reverse()
                    this.indices.push(four[0], four[1], four[2], four[0], four[2], four[3])
                }
            }
            prev = ring
        })
    }

    // Tripo bind pose (+Z forward) to the human rig. Keep boots, greaves
    // and thighs rigid except for short blends across the three flex points.
    armoredLegs(primitive) {
        const first = this.data.POSITION.length / 3
        const [tx, ty] = tiles[this.style]
        const mail = this.style === 'mail'
        const panels = mail && mailPanels(primitive)
        const f = this.female
        const knee = f ? 1.91 : 1.715
        const belt = this.style === 'leather' ? 3.58 : 3.49
        // The extra UV set addresses the single-tile PBR maps. Reserve a
        // neutral strip at the top for the original shirt and hands.
        const uv2 = this.data.TEXCOORD_1 = this.data.TEXCOORD_0.map((v, i) => i % 2 ? 0.008 + v * 0.045 : v)
        const get = (kind, i) => primitive.getAttribute(kind).getElement(i, [])
        for (let i = 0; i < primitive.getAttribute('POSITION').getCount(); i++) {
            const [x, y, z] = get('POSITION', i)
            const [nx, ny, nz] = get('NORMAL', i)
            const thigh = x > 0 ? 8 : 11
            const height = y < 0.54
                ? 0.025 + y * (knee - 0.025) / 0.54
                : knee + (y - 0.54) * (belt - knee) / 0.46
            const hip = clamp((y - 0.57) / 0.24)
            const waist = clamp((y - 0.8) / 0.2)
            const width = (f ? 3.5 : 3.92) - 0.42 * hip + 0.32 * waist
            const depth = (f ? 3.05 : 3.25) + 0.18 * hip
            const center = this.cx - (f ? 0.16 : 0) * clamp((0.8 - y) / 0.64)
            // The shorter mail boots place the ankle closer to the model origin.
            const p = [center + (z + (mail ? 0.049 : 0.068)) * depth, height, -x * width]
            const n = [nz / depth, ny / 3.45, -nx / width]
            const length = Math.hypot(...n)
            const sourceUV = get('TEXCOORD_0', i)
            const [u, v] = panels ? mailUV(...sourceUV, panels.get(i), y, height, f) : sourceUV
            const uv = [(tx + 3 + u * 250) / 2048, (ty + 3 + v * 250) / 2048]
            // Both sides of the shared crotch must receive identical weights.
            const body = clamp((height - 2.64) / 0.54)
            const side = clamp(0.5 + x * 7)
            const binding = height < 0.55
                ? weights(thigh + 2, thigh + 1, clamp((height - 0.22) / 0.25))
                : height < 2.64
                  ? weights(thigh + 1, thigh, clamp(0.5 + (height - knee) / 0.48))
                  : [[0, 8, 11, 0], [body, (1 - body) * side, (1 - body) * (1 - side), 0]]
            this.point(p, n.map((v) => v / length), uv, binding)
            uv2.push(u, (16 + 496 * v) / 512)
        }
        for (const index of primitive.getIndices().getArray()) this.indices.push(first + index)
    }

    legs(short = false) {
        const f = this.female,
            x = this.cx,
            plate = this.style === 'watch'
        for (const sign of [-1, 1]) {
            const thigh = sign < 0 ? 8 : 11
            const leg = weights(thigh + 1),
                foot = weights(thigh + 2)
            const knee = f ? 1.9 : 1.71,
                z = f ? 0.42 : 0.49,
                width = f ? 0.278 : 0.32
            const ankle = f ? 0.02 : -0.04,
                boot = f ? 0.51 : 0.54
            const rows = [
                [0.025, 0.01, 0.01, 251, 0.135, boot, foot],
                [0.03, 0.52, width * 0.91, 251, 0.148, boot, foot],
                [0.115, 0.535, width * 0.94, 242, 0.148, boot, foot],
                [0.155, 0.53, width * 0.96, 236, 0.148, boot, foot],
                [0.246, 0.496, width * 0.92, 219, 0.138, boot, foot],
                [0.32, 0.335, width * 0.82, 207, 0.031, boot, weights(thigh + 2, thigh + 1, 0.32)],
                [0.49, 0.266, width * 0.83, 192, ankle, boot, leg],
                [0.57, 0.3, width * 0.9, plate ? 170 : 202, ankle, boot, leg],
                [1.13, plate ? 0.352 : 0.324, width * 1.03, plate ? 114 : 214, ankle, boot - 0.026, leg],
                [1.29, 0.36, width * 1.08, plate ? 84 : 201, ankle, boot - 0.035, leg],
                [1.365, 0.355, width * 1.08, plate ? 68 : 193, ankle, boot - 0.035, leg],
                [knee - 0.13, 0.297, width * 0.91, 162, x, z, leg],
                [knee, 0.355, width * 1.01, 141, x + 0.026, z, weights(thigh, thigh + 1, 0.5)],
                [knee + 0.17, 0.336, width, 118, x, z, weights(thigh)],
                [2.4, 0.422, width * 1.14, 88, x, z - 0.05, weights(thigh)],
                [2.69, 0.45, width * 1.21, 70, x, z - 0.086, weights(thigh, 0, 0.12)],
                [3, f ? 0.447 : 0.486, f ? 0.635 : 0.741, 49, x, 0, weights(thigh, 0, 0.61)],
                [3.27, f ? 0.423 : 0.438, f ? 0.587 : 0.664, 35, x, 0, single],
                [3.42, f ? 0.407 : 0.415, f ? 0.56 : 0.61, 31, x, 0, single],
                [3.49, 0.395, f ? 0.5 : 0.566, 6, x, 0, single],
                [3.47, 0.252, 0.35, 5, x, 0, single],
            ]
            if (short) {
                rows.length = 9
                rows[8] = [1.05, 0.212, width * 0.64, 209, ankle, boot - 0.026, leg]
            }
            if (this.style === 'tunic') rows.length = 16
            // The outer semicircles meet at the front and back centre.
            // Their inner halves meet along the inseam, with identical weights
            // on both sides, even at full extension of opposite thighs.
            this.surface(
                rows,
                12,
                sign,
                (p, n, b, i, a) => {
                    if (i >= 16) {
                        const curve = Math.min(0, sin(a))
                        p[2] = sign * Math.max(0, sign * p[2])
                        if (i === 16) {
                            p[1] += 0.41 * curve
                            const t = Math.max(0, sin(a))
                            b = [
                                [0, 8, 11, 0],
                                [0.62, 0.19 - 0.19 * t * sign, 0.19 + 0.19 * t * sign, 0],
                            ]
                        }
                        if (curve < 0) n[2] = 0
                    }
                    if (plate && (i === 12 || i === 8)) p[0] += 0.09 * Math.max(0, cos(a)) ** 4
                    return [p, n, b]
                },
                plate ? 'watchSteel' : this.style,
                16,
            )
            if (plate) {
                // Raised poleyn with a brass lip, weighted to follow the knee.
                this.surface(
                    [
                        [knee - 0.165, 0.321, width * 0.998, 68, x, z, leg],
                        [knee - 0.11, 0.357, width * 1.045, 63, x, z, weights(thigh + 1, thigh, 0.13)],
                        [knee, 0.407, width * 1.092, 52, x + 0.035, z, weights(thigh, thigh + 1, 0.5)],
                        [knee + 0.135, 0.381, width * 1.06, 15, x, z, weights(thigh)],
                        [knee + 0.173, 0.355, width * 1.04, 7, x, z, weights(thigh)],
                    ],
                    12,
                    sign,
                    null,
                    'watchSteel',
                )
            }
        }
    }

    coat() {
        const f = this.female,
            w = f ? 0.88 : 1
        const gown = this.style === 'robe'
        const rows = gown
            ? [
                  [0.785, 0.745, 1.13, 150],
                  [0.84, 0.75, 1.12, 146],
                  [1.08, 0.72, 1.08, 121],
                  [1.85, 0.637, 0.96, 100],
                  [2.65, 0.58, 0.848, 75],
              ]
            : [
                  [2.34, 0.66, 0.98, 150],
                  [2.43, 0.647, 0.966, 146],
                  [2.69, 0.61, 0.898, 121],
              ]
        const count = rows.length
        rows.push(
            [3.06, 0.573, 0.835, 95],
            [3.28, 0.552, 0.79, 73],
            [3.4, 0.531, 0.755, 68],
            [3.43, 0.512, 0.724, 29],
            [3.56, 0.5, 0.715, 17],
            [3.6, 0.473, 0.695, 16],
            [4, 0.502, 0.698, 106],
            [4.54, 0.609, 0.77, 62],
            [4.8, 0.538, 0.83, 41],
            [4.97, 0.41, 0.764, 18],
            [5.06, 0.345, 0.441, 14],
            [5.16, 0.33, 0.352, 8],
            [5.17, 0.18, 0.17, 5],
        )
        this.surface(rows, 24, 1, (p, n, b, i, a) => {
            p[2] *= w
            if (i < count) {
                const fold = (0.045 * cos(10 * a) * (count - i)) / count
                p[0] += fold * cos(a)
                p[2] += fold * sin(a)
                n[2] += 0.3 * sin(10 * a) * cos(a)
                const side = Math.max(0, Math.min(1, 0.5 - 0.99 * sin(a)))
                const pull = gown ? 0.89 : 0.5
                const t = pull * Math.min(1, (3.1 - p[1]) * 1.15)
                // Let the hem follow the shins, including knee flexion in a stride.
                b =
                    gown && i < 3
                        ? [
                              [0, 9, 12, 0],
                              [1 - t, t * side, t * (1 - side), 0],
                          ]
                        : [
                              [0, 8, 11, 0],
                              [1 - t, t * side, t * (1 - side), 0],
                          ]
            }
            return [p, n, b]
        })
        this.sleeves()
    }

    sleeves() {
        const f = this.female
        for (const sign of [-1, 1]) {
            const arm = sign < 0 ? 2 : 5,
                x = f ? 0.142 : -0.06
            this.surface(
                [
                    [3.86, 0.284, 0.287, 14, x, f ? 0.795 : 1.057, weights(arm, arm + 1, 0.26)],
                    [3.95, 0.297, 0.309, 7, x, f ? 0.773 : 1.038, weights(arm)],
                    [4.35, 0.352, 0.338, 63, x, f ? 0.661 : 0.943, weights(arm)],
                    [4.74, 0.384, 0.375, 42, x, f ? 0.543 : 0.81, weights(arm)],
                    [4.89, 0.31, 0.303, 29, x, f ? 0.482 : 0.731, weights(arm, 0, 0.4)],
                    [5.005, 0.148, 0.156, 18, x, f ? 0.445 : 0.675, weights(arm, 0, 0.72)],
                    [5.012, 0.01, 0.01, 16, x, f ? 0.44 : 0.651, single],
                ],
                12,
                sign,
            )
            if (this.style === 'watch') {
                this.surface(
                    [
                        [4.43, 0.418, 0.407, 14, x, f ? 0.69 : 0.918, weights(arm)],
                        [4.5, 0.445, 0.439, 8, x, f ? 0.687 : 0.914, weights(arm)],
                        [4.52, 0.42, 0.421, 60, x, f ? 0.68 : 0.907, weights(arm)],
                        [4.75, 0.459, 0.465, 32, x, f ? 0.618 : 0.856, weights(arm)],
                        [4.84, 0.424, 0.435, 13, x, f ? 0.59 : 0.84, weights(arm)],
                        [4.91, 0.384, 0.395, 7, x, f ? 0.57 : 0.83, weights(arm, 0, 0.2)],
                        [5.065, 0.228, 0.259, 60, x, f ? 0.53 : 0.79, weights(arm, 0, 0.42)],
                        [5.112, 0.01, 0.01, 33, x, f ? 0.51 : 0.77, weights(arm, 0, 0.55)],
                    ],
                    12,
                    sign,
                    null,
                    'watchSteel',
                )
            }
        }
    }

    watch() {
        const f = this.female
        this.surface(
            [
                [3.15, 0.571, 0.84, 71],
                [3.29, 0.558, 0.812, 62],
                [3.34, 0.543, 0.803, 30],
                [3.53, 0.535, 0.76, 17],
                [3.63, 0.536, 0.733, 157],
                [4.66, 0.657, 0.827, 84],
                [4.74, 0.628, 0.82, 80],
                [4.95, 0.49, 0.808, 63],
                [5.07, 0.38, 0.53, 52],
                [5.18, 0.39, 0.42, 14],
                [5.19, 0.25, 0.25, 8],
            ],
            20,
            1,
            (p, n, b) => {
                if (f) p[2] *= 0.89
                return [p, n, b]
            },
        )
        this.sleeves()
        const head = weights(1),
            x = f ? 0.114 : -0.045
        // Closed sallet with a recessed black eye slit and a rolled brass rim.
        const profile = [
            [5.05, 0.38, 0.385, 70],
            [5.16, 0.46, 0.452, 64],
            [5.45, 0.49, 0.48, 40],
            [5.57, 0.514, 0.473, 29],
            [5.58, 0.477, 0.46, 248],
            [5.703, 0.493, 0.478, 249],
            [5.712, 0.557, 0.516, 14],
            [5.787, 0.554, 0.508, 7],
            [5.81, 0.511, 0.49, 62],
            [6.015, 0.423, 0.416, 45],
            [6.152, 0.24, 0.247, 30],
            [6.203, 0.082, 0.084, 13],
            [6.216, 0, 0, 10],
        ]
        this.surface(
            profile.map((r) => [...r, x, 0, head]),
            20,
            1,
            (p, n, b, i, a) => {
                if (i >= 2 && i <= 3) p[0] += 0.11 * Math.max(0, cos(a)) ** 5
                return [p, n, b]
            },
        )
        this.surface(
            [
                [6.115, 0.153, 0.144, 13, x, 0, head],
                [6.26, 0.131, 0.126, 8, x, 0, head],
                [6.268, 0.091, 0.088, 7, x, 0, head],
            ],
            12,
        )
        this.surface(
            [
                [6.22, 0.082, 0.08, 186, x, 0, head],
                [6.4, 0.151, 0.117, 181, x - 0.058, 0, head],
                [6.52, 0.343, 0.193, 175, x - 0.237, 0, head],
                [6.616, 0.26, 0.162, 173, x - 0.266, 0, head],
                [6.65, 0.004, 0.003, 172, x - 0.321, 0, head],
            ],
            10,
        )
    }

    finish(skin) {
        const doc = this.doc
        const attr = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(doc.getRoot().listBuffers()[0])
        const prim = doc.createPrimitive().setIndices(attr('SCALAR', new Uint16Array(this.indices)))
        for (const [name, data] of Object.entries(this.data)) {
            const count = (data.length * 3) / this.data.POSITION.length
            prim.setAttribute(name, attr('VEC' + count, name === 'JOINTS_0' ? new Uint8Array(data) : new Float32Array(data)))
        }
        const node = doc.createNode(this.style).setMesh(doc.createMesh(this.style).addPrimitive(prim)).setSkin(skin)
        doc.getRoot().listScenes()[0].addChild(node)
    }
}

const legSource = async (name) => (await io.read('tools/' + name + '-legs.glb')).getRoot().listMeshes()[0].listPrimitives()[0]
const armor = { plate: await legSource('plate'), mail: await legSource('chain'), leather: await legSource('leather') }
await makeAtlas(armor, tiles)
await MeshoptSimplifier.ready
for (const sex of ['male', 'female']) {
    const doc = await io.read(dir + 'human_' + sex + '.glb')
    const root = doc.getRoot()
    const base = root.listNodes().find((n) => n.getMesh())
    const src = base.getMesh().listPrimitives()[0]
    for (const style of Object.keys(tiles)) {
        const t = new Tailor(doc, sex === 'female', style)
        t.upper(src)
        if (armor[style]) t.armoredLegs(armor[style])
        else t.legs(style === 'robe')
        if (style === 'watch') t.watch()
        else if (style === 'robe' || style === 'tunic') t.coat()
        t.finish(base.getSkin())
    }
    base.dispose()
    for (const animation of root.listAnimations()) {
        for (const channel of animation.listChannels()) channel.dispose()
        for (const sampler of animation.listSamplers()) sampler.dispose()
        animation.dispose()
    }
    await doc.transform(prune({ keepAttributes: true }))
    const name = dir + 'wardrobe_' + sex
    await io.write(name + '.glb', doc)
    for (const [level, ratio] of [
        [2, 0.67],
        [3, 0.38],
    ]) {
        const variant = await io.read(name + '.glb')
        await variant.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.03 }))
        await io.write(name + '_lod' + level + '.glb', variant)
    }
}
