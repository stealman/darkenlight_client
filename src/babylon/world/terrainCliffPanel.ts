import { Vector2, Vector3 } from '@babylonjs/core'
import type { TerrainPreviewTriangle } from '@/adminUtils/terrainPreviewBatch'

// One continuous face from the foot to the lip. Matching straight neighbors share
// a broken edge. Ends at corners and ramps stay on the original boundary.
export function createBedrockWall(x: number, z: number, dx: number, dz: number,
    worldX: number, worldZ: number, detail: number,
    profile: readonly {u: number, top: number, foot: number}[], joinLeft = false, joinRight = false) {
    const rise = Math.min(...profile.map(p => p.top - p.foot))
    const seedAt = (x: number, z: number) => Math.imul(x, 374761393) ^ Math.imul(z, 668265263)
        ^ Math.imul(dx + 3 * dz, 1274126177)
    const seed = seedAt(worldX, worldZ)
    const roll = (i: number, key = seed) => {
        let n = key ^ Math.imul(i, 1597334677)
        n = Math.imul(n ^ n >>> 15, 2246822519)
        return ((n ^ n >>> 13) >>> 0) / 4294967296
    }
    const tall = rise > 1.5
    const cols = profile.length > 2 ? profile.length - 1 : detail + Number(tall)
    const reach = Math.min(.54, rise * .34) * (.68 + .32 * roll(1))
    const next = seedAt(worldX - dz, worldZ + dx)
    const split = (key: number) => .23 + .46 * roll(3, key)
    const straight = profile.length === 2 && profile[0].top === profile[1].top && profile[0].foot === profile[1].foot
    // On a level cliff the two contact heights are already constant per tile. The
    // free UV pair can follow the inner shelf across all the triangles instead.
    const shelf = straight && tall && detail > 2
    const faces: TerrainPreviewTriangle[] = []
    type Vertex = {point: Vector3, heights: Vector2}
    const add = (p: Vertex, q: Vertex, r: Vertex) => {
        const normal = Vector3.Cross(r.point.subtract(p.point), q.point.subtract(p.point)).normalize()
        faces.push({points: [p.point, q.point, r.point], normal, cliff: {heights: [p.heights, q.heights, r.heights], shelf}})
    }
    let previous: Vertex[] = []
    for (let i = 0; i <= cols; i++) {
        const edge = i === 0 || i === cols
        const t = profile.length > 2 ? profile[i].u : (i + (edge ? 0 : (roll(10 + i) - .5) * .48)) / cols
        const top = profile.length > 2 ? profile[i].top : profile[0].top * (1 - t) + profile[1].top * t
        const foot = profile.length > 2 ? profile[i].foot : profile[0].foot * (1 - t) + profile[1].foot * t
        const joint = i === 0 ? joinLeft : i === cols && joinRight
        const key = i === cols ? next : seed
        const random = (n: number) => roll(n + (edge ? 0 : i * 19), key)
        const lip = split(seed) * (1 - t) + split(next) * t + (edge ? 0 : (random(7) - .5) * .14)
        const cut = Math.min(.076, (.06 + .15 * random(2)) / Math.max(1, rise))
        const heights = shelf ? new Vector2(foot + lip * rise, foot + (lip + cut) * rise) : new Vector2(top, foot)
        const spur = joint ? Math.min(.44, rise * .28) * (.28 + .72 * random(8)) : reach * (.52 + .54 * random(8))
        const rows = tall && detail > 2
            ? [[0, 0], [.09 + .055 * random(4), .59], [lip, .54 + .46 * random(5)],
                [lip + cut, .05 + .59 * random(6)], [.86 + .1 * random(9), .35 + .53 * random(10)], [1, 0]]
            : [[0, 0], [.31, .75], [.84, .68], [1, 0]]
        const column = rows.map(([v, bulge]) => {
            const end = v === 0 || v === 1
            const depth = (edge && !joint) || end ? 0 : spur * bulge
            const drift = straight && !edge && !end ? (roll(5) - .5) * (v - .5) * .82 / cols : 0
            const point = new Vector3(x + dx * (.5 + depth) - dz * (t + drift - .5),
                foot + v * (top - foot), z + dz * (.5 + depth) + dx * (t + drift - .5))
            return {point, heights}
        })
        if (i) for (let j = 1; j < column.length; j++) {
            const p = previous[j - 1], q = column[j - 1], r = column[j], s = previous[j]
            if (roll(100 + i * 8 + j) < .5) {
                add(p, q, r)
                add(p, r, s)
            } else {
                add(p, q, s)
                add(q, r, s)
            }
        }
        previous = column
    }
    return faces
}

export function createTerrainCliffPanel(corners: readonly [Vector3, Vector3, Vector3, Vector3],
    dx: number, dz: number, worldX: number, worldZ: number, panel: number): TerrainPreviewTriangle[] {
    let hash = Math.imul(worldX + 1, 374761393) ^ Math.imul(worldZ + 1, 668265263)
        ^ Math.imul(panel * 4 + dx + dz * 2, 1274126177)
    hash = Math.imul(hash ^ (hash >>> 13), 1597334677)
    const u = 0.34 + (hash & 255) * (0.32 / 255)
    const v = 0.36 + ((hash >>> 8) & 255) * (0.28 / 255)
    const [left, right, upperRight, upperLeft] = corners
    const width = Math.abs(right.x - left.x) + Math.abs(right.z - left.z)
    const depth = (hash & (1 << 23) ? -1 : 1) * (0.065 + ((hash >>> 24) & 255) * (0.08 / 255))
        * Math.min(1, width * 2)
    // Keep the perimeter shared with neighboring wall panels and the ground above and below.
    const center = Vector3.Lerp(Vector3.Lerp(left, right, u), Vector3.Lerp(upperLeft, upperRight, u), v)
    center.x += dx * depth
    center.z += dz * depth
    return corners.map((a, i) => {
        const b = corners[(i + 1) & 3]
        const normal = Vector3.Cross(center.subtract(a), b.subtract(a)).normalize()
        return {points: [a, b, center], normal}
    })
}
