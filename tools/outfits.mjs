// Author in the human GLB bind space (+X forward, +Y up, -Z left).
// Preserve the original joint order. Only geometry is swapped at runtime.
import { Document, NodeIO } from '@gltf-transform/core'
import { prune, simplify, simplifyPrimitive } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import { makeAtlas, mailUV, maleRobeAtlas } from './outfitAtlas.mjs'

const io = new NodeIO()
const dir = 'public/models/human/'
const tiles = {
    mail: [1024, 0], plate: [0, 1024], leather: [1024, 1024],
    boots: [256, 512], tunic: [512, 512], 'sun-robe': [0, 768],
}
const clamp = (v) => Math.min(1, Math.max(0, v))
const weights = (bone, secondary = 0, amount = 0) => [
    [bone, secondary, 0, 0],
    [1 - amount, amount, 0, 0],
]
const tau = Math.PI * 2
const { cos, sin } = Math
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

// Start at the cuffs and walk the two sleeve UV islands. Give coincident
// vertices on the shoulder seams the same deformation on either island.
function maleRobeSleeves(primitive) {
    const positions = primitive.getAttribute('POSITION')
    const indices = primitive.getIndices().getArray()
    const sleeves = new Set()
    const keys = []
    for (let i = 0; i < positions.getCount(); i++) {
        const [x, y, z] = positions.getElement(i, [])
        if (Math.abs(x) > 0.23 && y < 0.60) sleeves.add(i)
        keys.push([x, y, z].map(value => Math.round(value * 1e6)).join(','))
    }
    let size
    do {
        size = sleeves.size
        for (let i = 0; i < indices.length; i += 3) {
            const a = indices[i], b = indices[i + 1], c = indices[i + 2]
            if (sleeves.has(a) || sleeves.has(b) || sleeves.has(c)) sleeves.add(a).add(b).add(c)
        }
    } while (sleeves.size !== size)
    const sleevePositions = new Set(Array.from(sleeves, index => keys[index]))
    return keys.map(key => sleevePositions.has(key))
}

class Tailor {
    constructor(doc, female, style) {
        this.doc = doc
        this.female = female
        this.style = style
        this.maleRobe = style === 'sun-robe' && !female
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
        const sun = this.style === 'sun-robe'
        const tunic = this.style === 'tunic'
        const index = primitive.getIndices()
        for (let i = 0; i < index.getCount(); i += 3) {
            const tri = [0, 1, 2].map((k) => index.getScalar(i + k))
            // Retain hands and sleeves across the waist cut.
            if (
                tri.every((j) => {
                    const [, y] = get('POSITION', j)
                    const arm = get('JOINTS_0', j).some((b, k) => b >= 2 && b < 8 && get('WEIGHTS_0', j)[k] > 0.1)
                    if (sun) return !arm || y >= 3.31
                    if (tunic) return !(arm && y < 4.08) && y < 5.12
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
                    if (tunic && arm && pos[1] > 3.92) {
                        // Tuck the retained forearm into the cuff in the same joint space.
                        const axis = (this.female ? 0.745 : 1.04) * Math.sign(pos[2])
                        pos[0] = this.cx + (pos[0] - this.cx) * 0.64
                        pos[2] = axis + (pos[2] - axis) * 0.61
                    }
                    if (sun && arm && pos[1] > 3.12) {
                        // Keep the hidden end of the forearm inside the cuff.
                        const tuck = clamp((pos[1] - 3.12) / 0.25)
                        const axis = (this.female ? 0.9 : 1.14) * Math.sign(pos[2])
                        pos[0] += (this.cx - pos[0]) * tuck * 0.64
                        pos[2] += (axis - pos[2]) * tuck * 0.64
                        pos[1] = Math.min(pos[1], 3.36)
                    }
                    const [u, v] = get('TEXCOORD_0', j)
                    const uv = this.maleRobe ? [u * 0.5, v * 0.5] : [(u + Number(this.female)) * 0.25, v * 0.25]
                    ids.set(j, this.point(pos, get('NORMAL', j), uv, [joints, w]))
                }
                this.indices.push(ids.get(j))
            }
        }
    }

    // Profiles proceed bottom to top: height, depth, width, texture row,
    // horizontal centre, lateral distance from centre, bone weights.
    surface(rows, sides = 12, sign = 1, shape = null) {
        const [tx, ty] = this.maleRobe ? maleRobeAtlas.boots : tiles[this.style === 'sun-robe' ? 'boots' : this.style]
        const atlasWidth = this.maleRobe ? maleRobeAtlas.width : 2048
        const atlasHeight = this.maleRobe ? maleRobeAtlas.height : 2048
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
                const uv = [(tx + 3 + (250 * k) / sides) / atlasWidth, (ty + v) / atlasHeight]
                const id = this.point(
                    p,
                    n.map((t) => t / length),
                    uv,
                    b,
                )
                ring.push(id)
                if (prev && k) {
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
    armoredLegs(primitive, fitted = false) {
        const first = this.data.POSITION.length / 3
        const tileSize = fitted ? 512 : 256
        const [tx, ty] = fitted ? [0, 1024] : tiles[this.style]
        const legacyMail = this.style === 'mail' && !fitted
        const panels = legacyMail && mailPanels(primitive)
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
            const p = [center + (z + (legacyMail ? 0.049 : 0.068)) * depth, height, -x * width]
            const n = [nz / depth, ny / 3.45, -nx / width]
            const length = Math.hypot(...n)
            const sourceUV = get('TEXCOORD_0', i)
            const [u, v] = panels ? mailUV(...sourceUV, panels.get(i), y, height, f) : sourceUV
            const uv = [(tx + 3 + u * (tileSize - 6)) / 2048, (ty + 3 + v * (tileSize - 6)) / 2048]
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

    legs() {
        const f = this.female,
            x = this.cx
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
                [0.57, 0.3, width * 0.9, 202, ankle, boot, leg],
                [1.13, 0.324, width * 1.03, 214, ankle, boot - 0.026, leg],
                [1.29, 0.36, width * 1.08, 201, ankle, boot - 0.035, leg],
                [1.365, 0.355, width * 1.08, 193, ankle, boot - 0.035, leg],
                [knee - 0.13, 0.297, width * 0.91, 162, x, z, leg],
                [knee, 0.355, width * 1.01, 141, x + 0.026, z, weights(thigh, thigh + 1, 0.5)],
                [knee + 0.17, 0.336, width, 118, x, z, weights(thigh)],
                [2.4, 0.422, width * 1.14, 88, x, z - 0.05, weights(thigh)],
                [2.69, 0.45, width * 1.21, 70, x, z - 0.086, weights(thigh, 0, 0.12)],
            ]
            if (this.style === 'sun-robe') {
                rows.length = 9
                rows[8] = [1.30, 0.212, width * 0.64, 209, ankle, boot - 0.026, leg]
            }
            this.surface(rows, 12, sign)
        }
    }

    sunRobe(primitive) {
        const first = this.data.POSITION.length / 3
        const get = (kind, i) => primitive.getAttribute(kind).getElement(i, [])
        const [tx, ty] = this.maleRobe ? maleRobeAtlas.cloth : tiles['sun-robe']
        const atlasWidth = this.maleRobe ? maleRobeAtlas.width : 2048
        const atlasHeight = this.maleRobe ? maleRobeAtlas.height : 2048
        const maleSleeves = this.maleRobe ? maleRobeSleeves(primitive) : null
        const width = this.female ? 4.65 : 5
        const depth = this.female ? 4.45 : 4.76
        const kneeBlendStart = this.female ? 2.03 : 1.86
        const waist = this.female ? 0.69 : 0.668
        const shoulder = this.female ? 0.885 : 0.89
        const sleeveLength = this.female ? 0.27 : 0.288
        for (let i = 0; i < primitive.getAttribute('POSITION').getCount(); i++) {
            const [x, y, z] = get('POSITION', i)
            const [nx, ny, nz] = get('NORMAL', i)
            const [u, v] = get('TEXCOORD_0', i)
            const lateral = Math.abs(x)
            // Separate the sleeves from the skirt and keep the shoulder cape on the torso.
            const sleeve = maleSleeves
                ? (maleSleeves[i] ? clamp((0.86 - y) / 0.105) : 0)
                : clamp((lateral - (0.082 + 0.34 * (0.79 - y))) / 0.018)
                    * clamp((y - 0.53) / 0.019) * clamp((0.875 - y) / 0.052)
            const yScale = y < waist ? 2.88 / waist : y < shoulder ? 1.44 / (shoulder - waist) : 0.34 / (1 - shoulder)
            const torsoY = y < waist ? 0.60 + y * yScale
                : y < shoulder ? 3.48 + (y - waist) * yScale : 4.92 + (y - shoulder) * yScale
            const sleeveProgress = (0.84 - y) / sleeveLength
            const cuff = clamp(sleeveProgress)
            const sleeveY = 4.69 - 1.48 * (this.maleRobe ? sleeveProgress : cuff)
            const sleeveFit = (this.female ? -0.07 : -0.13) * cuff
            const height = torsoY + (sleeveY - torsoY) * sleeve
            const cuffDepth = 0.15 * cuff
            const position = [this.cx + (z + 0.012) * depth - cuffDepth * sleeve, height, -x * width - Math.sign(x) * sleeveFit * sleeve]
            const normal = [nz / depth, ny / (yScale + ((this.female ? 5.48 : 1.48 / sleeveLength) - yScale) * sleeve), -nx / width]
            const normalLength = Math.hypot(...normal)
            let binding
            if (sleeve > 0) {
                const upper = x > 0 ? 2 : 5
                const forearm = clamp((4.12 - height) / 0.52)
                binding = [[0, upper, upper + 1, 0], [1 - sleeve, sleeve * (1 - forearm), sleeve * forearm, 0]]
            } else {
                const left = clamp(0.5 + x * 4.6)
                // Fade out the hip above the knee so both thighs and shins
                // fit in the four weights available to each hem vertex.
                if (height >= kneeBlendStart) {
                    const leg = clamp((3.3 - height) / (3.3 - kneeBlendStart))
                    binding = [[0, 8, 11, 0], [1 - leg, leg * left, leg * (1 - left), 0]]
                } else {
                    const shin = 0.94 * clamp((kneeBlendStart - height) / 0.62)
                    binding = [[8, 9, 11, 12], [(1 - shin) * left, shin * left, (1 - shin) * (1 - left), shin * (1 - left)]]
                }
            }
            const uv = [(tx + 0.5 + u * 255) / atlasWidth, (ty + 0.5 + v * 255) / atlasHeight]
            this.point(position, normal.map(value => value / normalLength), uv, binding)
        }
        for (const index of primitive.getIndices().getArray()) this.indices.push(first + index)
    }

    tunic() {
        const f = this.female,
            w = f ? 0.88 : 1
        const rows = [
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
                const t = 0.5 * Math.min(1, (3.1 - p[1]) * 1.15)
                b = [[0, 8, 11, 0], [1 - t, t * side, t * (1 - side), 0]]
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
        }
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

// The rig hides a triangle fan under the torso. Inset that fan to form a
// narrow waistband with a shaded interior when the item is seen from above.
function openWaist(p, n, uv, detail, indices) {
    const tint = new Array(p.length).fill(255)
    const inset = new Map()
    const faces = []
    const inner = (v, center) => {
        if (inset.has(v)) return inset.get(v)
        const k = 3 * v
        const id = p.length / 3
        const x = p[k], z = p[k + 2] - p[center * 3 + 2]
        const length = Math.hypot(x, z)
        p.push(x * 0.88, p[k + 1] - 0.004, p[k + 2] - z * 0.12)
        n.push(-0.8 * x / length, 0.6, -0.8 * z / length)
        tint.push(72, 64, 59)
        for (const map of [uv, detail]) map.push(map[2 * v], map[2 * v + 1])
        inset.set(v, id)
        return id
    }
    const centers = new Set()
    for (let i = 0; i < p.length; i += 3) {
        if (p[i + 1] > 0.36 && Math.hypot(p[i], p[i + 2] + 0.04) < 0.025) centers.add(i / 3)
    }
    for (const center of centers) {
        p[3 * center + 1] = 0.29
        tint.fill(8, 3 * center, 3 * center + 3)
    }
    for (let i = 0; i < indices.length; i += 3) {
        const tri = indices.slice(i, i + 3)
        const j = tri.findIndex(v => centers.has(v))
        if (j < 0) { faces.push(...tri); continue }
        const c = tri[j], a = tri[(j + 1) % 3], b = tri[(j + 2) % 3]
        const u = inner(a, c), v = inner(b, c)
        faces.push(a, b, v, a, v, u, u, v, c)
    }
    return { faces, tint }
}

// A loose item uses the same trouser surface, including both wardrobe UV sets,
// without the upper body, skin or animation. The drop rotation puts +Z on top.
async function writeGreaves(style, primitive) {
    const doc = new Document()
    const buffer = doc.createBuffer()
    const t = new Tailor(doc, false, style)
    t.armoredLegs(primitive)
    const { POSITION: p, NORMAL: n, TEXCOORD_0, TEXCOORD_1 } = t.data
    let back = Infinity, top = 0
    for (let i = 0; i < p.length; i += 3) {
        back = Math.min(back, p[i])
        top = Math.max(top, p[i + 1])
    }
    // Centre the pair on the pickup point. The back rests just above the floor
    // with the standard 0.15 drop lift.
    const length = 0.78
    const scale = length / (top - 0.025)
    for (let i = 0; i < p.length; i += 3) {
        const x = p[i]
        p[i] = -p[i + 2] * scale
        p[i + 1] = (p[i + 1] - 0.025) * scale - length / 2
        p[i + 2] = (x - back) * scale - 0.145
        const nx = n[i]
        n[i] = -n[i + 2]
        n[i + 2] = nx
    }
    const attr = (type, data) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(data)
    const { faces, tint } = openWaist(p, n, TEXCOORD_0, TEXCOORD_1, t.indices)
    const item = doc.createPrimitive().setIndices(attr('SCALAR', new Uint16Array(faces)))
    item.setAttribute('COLOR_0', attr('VEC3', new Uint8Array(tint)).setNormalized(true))
    for (const [name, values] of Object.entries({ POSITION: p, NORMAL: n, TEXCOORD_0, TEXCOORD_1 })) {
        item.setAttribute(name, attr(name.startsWith('TEXCOORD') ? 'VEC2' : 'VEC3', new Float32Array(values)))
    }
    doc.createScene().addChild(doc.createNode(style).setMesh(doc.createMesh(style).addPrimitive(item)))
    const file = 'public/models/equip/armors/male-leg-' + (style === 'mail' ? 'chain' : style)
    await io.write(file + '.glb', doc)
    for (const [level, ratio] of [[2, 0.52], [3, 0.30]]) {
        const variant = await io.read(file + '.glb')
        await variant.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.025 }))
        await io.write(file + '_lod' + level + '.glb', variant)
    }
}

const wardrobeSource = async (name) => (await io.read('tools/' + name + '.glb')).getRoot().listMeshes()[0].listPrimitives()[0]
const armor = { plate: await wardrobeSource('plate-legs'), mail: await wardrobeSource('chain-legs'), leather: await wardrobeSource('leather-legs') }
const fittedLegs = {
    male: { plate: await wardrobeSource('plate-legs-male'), mail: await wardrobeSource('chain-legs-male') },
    female: { plate: await wardrobeSource('plate-legs-female'), mail: await wardrobeSource('chain-legs-female') },
}
// Match the male armor budget without sacrificing the knee and ankle joints.
const armorUpper = await io.read(dir + 'human_female_lod2.glb')
const femaleArmorUpper = armorUpper.getRoot().listMeshes()[0].listPrimitives()[0]
const sunRobes = { female: await wardrobeSource('sun-robe'), male: await wardrobeSource('sun-robe-male') }
await makeAtlas(armor, tiles, sunRobes)
await MeshoptSimplifier.ready
for (const [style, primitive] of Object.entries(armor)) await writeGreaves(style, primitive)
for (const sex of ['male', 'female']) {
    const doc = await io.read(dir + 'human_' + sex + '.glb')
    const root = doc.getRoot()
    const base = root.listNodes().find((n) => n.getMesh())
    const src = base.getMesh().listPrimitives()[0]
    for (const style of [...Object.keys(armor), 'tunic', 'sun-robe']) {
        const t = new Tailor(doc, sex === 'female', style)
        t.upper(sex === 'female' && fittedLegs[sex][style] ? femaleArmorUpper : src)
        if (fittedLegs[sex][style]) {
            // The fitted set shares a larger tile with its rigid pieces.
            t.armoredLegs(fittedLegs[sex][style], true)
        } else if (armor[style]) {
            t.armoredLegs(armor[style])
        } else {
            t.legs()
            if (style === 'sun-robe') t.sunRobe(sunRobes[sex])
            else t.tunic()
        }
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
        for (const mesh of variant.getRoot().listMeshes()) {
            // Reserve enough of the low-detail budget to keep the fingers joined to the palm.
            const keep = sex === 'female' && mesh.getName() === 'mail' && level === 3 ? 0.415 : ratio
            for (const primitive of mesh.listPrimitives()) {
                simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio: keep, error: 0.03 })
            }
        }
        await io.write(name + '_lod' + level + '.glb', variant)
    }
}
