import { Vector3, VertexData } from '@babylonjs/core'
import { createStaticVariationSequence } from './staticVariation'

// One shared pile. Keep the UV bands separate for bark, end grain and broken coals.
export function createCampfireWood() {
    const positions: number[] = [], indices: number[] = [], uvs: number[] = []
    const random = createStaticVariationSequence(0, {x: 0, z: 0}, 241)
    const vertex = (p: Vector3, u: number, v: number) => {
        positions.push(p.x, p.y, p.z)
        uvs.push(u, v)
    }
    const join = (a: number, b: number) => indices.push(a, a + 1, b, a + 1, b + 1, b)

    // The flat split face and chipped edges run along the grain. Roll each piece
    // around its own axis so that some show the split and others show the bark.
    const log = (from: Vector3, to: Vector3, radius: number, roll: number) => {
        const axis = to.subtract(from).normalize()
        const side = Vector3.Cross(axis, Vector3.Up()).normalize()
        const up = Vector3.Cross(side, axis)
        const sides = 12
        const profile = Array.from({length: sides}, (_, i) => {
            const angle = i * 2 * Math.PI / sides
            const r = 0.90 + random() * 0.18
            const x = Math.cos(angle) * r, y = Math.min(0.52, Math.sin(angle) * r)
            const offset = side.scale(x * Math.cos(roll) - y * Math.sin(roll))
                .add(up.scale(x * Math.sin(roll) + y * Math.cos(roll)))
            return {x, y, offset, chip: random() * 0.19, split: random() * 0.32}
        })
        const rings = [0, 0.055, 0.28, 0.54, 0.77, 0.945, 1]
        const base = positions.length / 3
        for (const [row, t] of rings.entries()) {
            const center = Vector3.Lerp(from, to, t)
            const end = t === 0 || t === 1
            const width = end ? 0.86 : 1 - Math.sin(t * Math.PI) * 0.10
            for (let i = 0; i <= sides; i++) {
                const {offset, chip, split} = profile[i % sides]
                const p = center.add(offset.scale(radius * (width + 0.055 * Math.sin(i * Math.PI / 2 + t * 9))))
                if (end) p.addInPlace(axis.scale(radius * (t === 0 ? chip : -split)))
                if (row && i < sides) {
                    const b = positions.length / 3
                    join(b - sides - 1, b)
                }
                vertex(p, i / sides, t)
            }
        }
        // Duplicate the cap vertices for a sharp edge and a continuous slice of end grain.
        for (const end of [0, 1]) {
            const start = positions.length / 3
            const ring = base + end * (rings.length - 1) * (sides + 1)
            for (const [i, {x, y}] of profile.entries()) {
                vertex(Vector3.FromArray(positions, (ring + i) * 3), 2.5 + x * 0.45, 0.5 + y * 0.45)
                if (i < 2) continue
                if (end) indices.push(start, start + i - 1, start + i)
                else indices.push(start, start + i, start + i - 1)
            }
        }
    }

    // Two sleepers, a skewed second layer and a partially collapsed top log.
    log(new Vector3(-.25, .052, -.13), new Vector3(.26, .054, -.084), .069, 2.9)
    log(new Vector3(.224, .058, .155), new Vector3(-.26, .053, .092), .075, 3.6)
    log(new Vector3(-.057, .154, -.277), new Vector3(-.183, .181, .205), .068, -.65)
    log(new Vector3(.137, .158, .25), new Vector3(.097, .172, -.23), .061, 1.15)
    log(new Vector3(-.232, .28, -.145), new Vector3(.194, .209, .174), .057, 2.4)
    log(new Vector3(.253, .048, -.02), new Vector3(-.027, .218, -.19), .034, .37)
    log(new Vector3(-.056, .055, .271), new Vector3(.13, .209, -.098), .041, 4.1)

    // Irregular charcoal fragments rise out of the flat bed of ash.
    const coalCount = 48
    for (let n = 0; n < coalCount; n++) {
        const angle = n * 2.4 + random() * .32
        const r = .299 * Math.sqrt((n + .5) / coalCount)
        const center = new Vector3(Math.cos(angle) * r, .012, Math.sin(angle) * r)
        const size = .019 + random() * .036
        const base = positions.length / 3
        for (let i = 0; i < 5; i++) {
            const a = i * 2 * Math.PI / 5 + angle
            const x = Math.cos(a) * (.66 + random() * .44), z = Math.sin(a) * (.66 + random() * .44)
            vertex(center.add(new Vector3(x * size, 0, z * size * .82)), 4.5 + x * .45, .5 + z * .45)
            vertex(center.add(new Vector3(x * size * .64, size * (.37 + random() * .74), z * size * .53)),
                4.5 + x * .28, .5 + z * .28)
            const b = base + i * 2, next = base + ((i + 1) % 5) * 2
            indices.push(b, next, b + 1, next, next + 1, b + 1)
            if (i >= 2) indices.push(base + 1, b - 1, b + 1)
        }
    }
    const data = new VertexData()
    data.positions = positions
    data.uvs = uvs
    data.indices = indices
    data.normals = []
    VertexData.ComputeNormals(positions, indices, data.normals)
    return data
}
