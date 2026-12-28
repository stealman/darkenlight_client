import {cavernTerrainForType, CAVERN_WATER} from '@game/world/cavernTerrain'
import {CAVERN_CHUNK_SIZE, sampleCavernGrid, type CavernChunk} from './cavernChunks'
import {cavernRandom} from './cavernDecoration'
import type {CavernWaterLevel} from './cavernWaterLayout'

export type IceShape = 'fern' | 'shelf' | 'floe' | 'icicle'
export type IcePlacement = {
    shape: IceShape
    x: number; y: number; z: number
    yaw: number; width: number; height: number; depth: number
    shade: number; threshold: number
}

const edges = [[1, 0], [0, 1], [-1, 0], [0, -1]]
const turn = Math.PI * 2

// Work against the final triangulated grid, including edits and precomputed regions.
// World tile coordinates seed the scatter even when the cropped terrain origin moves.
export function cavernIceLayout(chunk: Pick<CavernChunk, 'grid' | 'x' | 'z'>, origin: {x: number; z: number},
    world: number, typeAt: (x: number, z: number) => number, waterAt: CavernWaterLevel) {
    const sites: IcePlacement[] = []
    const startX = chunk.x + origin.x, startZ = chunk.z + origin.z
    const sample = (x: number, z: number, walk = false) => sampleCavernGrid(chunk.grid, x - origin.x, z - origin.z, walk)
    for (let x = startX; x < startX + CAVERN_CHUNK_SIZE; x++) for (let z = startZ; z < startZ + CAVERN_CHUNK_SIZE; z++) {
        const type = typeAt(x, z)
        const tile = cavernTerrainForType(type)
        const water = type === CAVERN_WATER
        if (!water && !(tile?.biome === 2 && tile.kind === 'floor')) continue
        const base = water ? waterAt(x, z) : sample(x, z)
        if (base === undefined) continue
        for (let side = 0; side < edges.length; side++) {
            const [dx, dz] = edges[side]
            const neighbor = cavernTerrainForType(typeAt(x + dx, z + dz))
            if (!neighbor) continue
            if (water && (neighbor.biome !== 2 || neighbor.kind === 'depths')) continue
            // A step between two walkable terraces can expose just as much rock as a wall.
            const terrace = !water && neighbor.kind === 'floor'
            if (terrace && (neighbor.biome !== 2 || (sample(x + dx, z + dz) ?? base) < base + 0.62)) continue
            const roll = (salt: number) => cavernRandom(x, z, world * 7919 + 17321 + side * 512 + salt)
            const yaw = Math.atan2(-dx, -dz)
            const at = (out: number, along: number) => sample(x + dx * out - dz * along, z + dz * out + dx * along)
            // Find the elevation contour along the normal to this edge. Never borrow
            // a surface from a missing neighboring chunk or bridge an open void.
            const contour = (along: number, elevation: number, limit: number) => {
                const edge = dx ? (dx > 0 ? startX + CAVERN_CHUNK_SIZE - x : x - startX + 1)
                    : (dz > 0 ? startZ + CAVERN_CHUNK_SIZE - z : z - startZ + 1)
                let lo = -0.32, hi = Math.min(limit, edge - 0.5)
                if ((at(lo, along) ?? Infinity) >= elevation || (at(hi, along) ?? -Infinity) < elevation) return
                for (let i = 0; i < 7; i++) {
                    const mid = (lo + hi) / 2
                    if ((at(mid, along) ?? Infinity) < elevation) lo = mid
                    else hi = mid
                }
                return hi
            }
            const place = (shape: IceShape, out: number, along: number, y: number, angle: number, width: number,
                height: number, depth: number, shade: number, threshold = 0) => {
                sites.push({shape, x: x + dx * out - dz * along, z: z + dz * out + dx * along, y,
                    yaw: angle, width, height, depth, shade, threshold})
            }

            if (water) {
                if (roll(1) < 0.30) {
                    const drift = (roll(2) - 0.5) * 0.39
                    for (let i = 0; i < 3; i++) {
                        const along = drift + (i === 1 ? 0.35 : i === 2 ? -0.28 : 0)
                        const shore = contour(along, base, 1.24)
                        if (shore === undefined) continue
                        const size = (i === 0 ? 0.29 : 0.15) * (0.76 + roll(3 + i) * 0.6)
                        const out = shore - size - 0.04 - i * (0.08 + roll(18 + i) * 0.14)
                        if ((at(out, along) ?? Infinity) > base - 0.035 || out < -0.48) continue
                        place('floe', out, along, base + 0.014 + roll(6 + i) * 0.018, roll(9 + i) * turn,
                            size, 0.046, size * (0.46 + roll(12 + i) * 0.48), 0.66 + roll(15 + i) * 0.32)
                    }
                }
                if (roll(20) < 0.32) {
                    const lip = base + 0.26 + roll(21) * 0.16
                    const count = 3 + Math.floor(roll(22) * 4)
                    for (let i = 0; i < count; i++) {
                        const along = (i - (count - 1) / 2) * 0.118 + (roll(53 + i) - 0.5) * 0.05
                        const anchor = contour(along, lip, 1.28)
                        if (anchor === undefined || (at(anchor - 0.18, along) ?? Infinity) > lip - 0.15) continue
                        const radius = 0.054 + roll(25 + i) * 0.042
                        place('icicle', anchor, along, lip, yaw, radius, 0.09 + roll(32 + i) * (lip - base),
                            0.17 + roll(39 + i) * 0.06, 0.78 + roll(46 + i) * 0.22)
                    }
                }
                continue
            }

            const wall = neighbor.kind === 'wall' || terrace
            const rank = 1 + Math.floor(roll(60) * (wall ? 12 : 24))
            if (rank <= 10) {
                const drift = (roll(61) - 0.5) * 0.49
                const count = 1 + Math.floor(roll(62) * 3)
                for (let i = 0; i < count; i++) {
                    const along = drift + (i === 1 ? 0.22 : i === 2 ? -0.22 : 0)
                    const out = (terrace ? -0.21 : 0.08) + roll(64 + i) * 0.30
                    const y = sample(x + dx * out - dz * along, z + dz * out + dx * along, true)
                    if (y === undefined || Math.abs(y - base) > 0.25) continue
                    const size = (i === 0 ? 0.35 : 0.22) + roll(68 + i) * 0.2
                    place('fern', out, along, y - 0.025, roll(72 + i) * turn, size, size * (0.78 + roll(76 + i) * 0.46),
                        size, 0.68 + roll(80 + i) * 0.32, rank)
                }
            }

            if (!wall || roll(90) > (terrace ? 0.26 : 0.15)) continue
            const height = base + 0.28 + roll(91) * 0.64
            const count = 3 + Math.floor(roll(92) * 3)
            for (let i = 0; i < count; i++) {
                const along = (roll(94 + i) - 0.5) * 0.25 + (i % 2 ? 0.13 : -0.13)
                const y = height + i * 0.112
                const anchor = contour(along, y, 1.62)
                if (anchor === undefined || (at(anchor - 0.18, along) ?? Infinity) > y - 0.14) continue
                const radius = (0.19 + roll(100 + i) * 0.14) * (1 - 0.09 * i)
                place('shelf', anchor, along, y, yaw + (roll(110 + i) - 0.5) * 0.53, radius, radius * 0.39,
                    radius * 1.26, 0.70 + roll(120 + i) * 0.3)
            }
        }
    }
    return sites
}
