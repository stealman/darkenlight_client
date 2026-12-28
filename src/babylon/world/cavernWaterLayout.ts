import {CAVERN_DEFAULT_HEIGHT} from '../../../../../server/darkenlight_server/src/world/cavernTerrain'
import type {CavernTile} from './rockyCavernSurface'

export type CavernWaterRectangle = {minX: number; minZ: number; maxX: number; maxZ: number; level: number}
export type CavernWaterLevel = (x: number, z: number) => number | undefined
export const CAVERN_WATER_FRINGE = 1

const edges = [[-1, 0], [1, 0], [0, -1], [0, 1]]
const shore = [...edges, [-1, -1], [-1, 1], [1, -1], [1, 1]]

export function getCavernWaterLevels(width: number, depth: number, tileAt: (x: number, z: number) => CavernTile | undefined) {
    const levels = new Map<number, number>()
    let lowestFloor = Infinity
    for (let x = 0; x < width; x++) for (let z = 0; z < depth; z++) {
        const tile = tileAt(x, z)
        if (tile === 'WATER') levels.set(x * depth + z, NaN)
        else if (typeof tile === 'number') lowestFloor = Math.min(lowestFloor, tile)
    }

    const queue: number[] = []
    for (const [first, previous] of levels) {
        if (!Number.isNaN(previous)) continue
        queue.length = 0
        queue.push(first)
        levels.set(first, Infinity)
        let floor = Infinity
        for (let i = 0; i < queue.length; i++) {
            const x = Math.floor(queue[i] / depth), z = queue[i] % depth
            // Corners contribute to the shore height without joining two bodies diagonally.
            for (const [dx, dz] of shore) {
                const tile = tileAt(x + dx, z + dz)
                if (typeof tile === 'number') floor = Math.min(floor, tile)
            }
            for (const [dx, dz] of edges) {
                const tx = x + dx, tz = z + dz
                if (tx < 0 || tx >= width || tz < 0 || tz >= depth) continue
                const next = tx * depth + tz
                if (!Number.isNaN(levels.get(next))) continue
                levels.set(next, Infinity)
                queue.push(next)
            }
        }
        const level = (Number.isFinite(floor) ? floor : Number.isFinite(lowestFloor) ? lowestFloor : CAVERN_DEFAULT_HEIGHT) - 0.5
        for (const index of queue) levels.set(index, level)
    }

    return levels
}

export function getCavernWaterLayout(width: number, depth: number, tileAt: (x: number, z: number) => CavernTile | undefined) {
    const levels = getCavernWaterLevels(width, depth, tileAt)
    // Let the water intersect the sculpted banks past the authored edge.
    // Keep neighboring bodies and adjacent dry chasms out of this fringe.
    const rows = new Map<number, Map<number, number>>()
    for (const [index, level] of levels) {
        const x = Math.floor(index / depth), z = index % depth
        for (let tx = Math.max(0, x - CAVERN_WATER_FRINGE); tx <= Math.min(width - 1, x + CAVERN_WATER_FRINGE); tx++) {
            for (let tz = Math.max(0, z - CAVERN_WATER_FRINGE); tz <= Math.min(depth - 1, z + CAVERN_WATER_FRINGE); tz++) {
                if (tx !== x || tz !== z) {
                    const neighbor = tileAt(tx, tz)
                    if (neighbor === 'WATER' || neighbor === 'DEPTHS') continue
                }
                let row = rows.get(tx)
                if (!row) rows.set(tx, row = new Map())
                row.set(tz, Math.max(level, row.get(tz) ?? -Infinity))
            }
        }
    }
    const rectangles: CavernWaterRectangle[] = []
    let previous = new Map<string, CavernWaterRectangle>()
    for (const [x, row] of [...rows].sort(([a], [b]) => a - b)) {
        const current = new Map<string, CavernWaterRectangle>()
        const columns = [...row.keys()].sort((a, b) => a - b)
        for (let i = 0; i < columns.length; i++) {
            const start = columns[i], level = row.get(start)!
            while (columns[i + 1] === columns[i] + 1 && row.get(columns[i + 1]) === level) i++
            const end = columns[i]
            const key = `${start}:${end}:${level}`
            const minX = x - 0.5, maxX = x + 0.5
            let rectangle = previous.get(key)
            if (rectangle?.maxX === minX) rectangle.maxX = maxX
            else {
                rectangle = {minX, maxX, minZ: start - 0.5, maxZ: end + 0.5, level}
                rectangles.push(rectangle)
            }
            current.set(key, rectangle)
        }
        previous = current
    }
    const levelAt: CavernWaterLevel = (x, z) => x >= 0 && x < width && z >= 0 && z < depth
        ? levels.get(x * depth + z) : undefined
    const surfaceLevelAt: CavernWaterLevel = (x, z) => rows.get(x)?.get(z)
    return {levelAt, surfaceLevelAt, rectangles}
}

export type CavernWaterGeometry = {positions: number[]; indices: number[]; depths: number[]}
type CavernWaterGround = {positions: ArrayLike<number>; indices: ArrayLike<number>; surface: ArrayLike<number>}

export function buildCavernWaterGeometry(ground: CavernWaterGround, levelAt: CavernWaterLevel, offsetX = 0, offsetZ = 0): CavernWaterGeometry {
    const {positions, indices, surface} = ground
    const result: CavernWaterGeometry = {positions: [], indices: [], depths: []}
    const verticesByLevel = new Map<number, Map<number, number>>()
    const vertex = (index: number, level: number, cached: Map<number, number>) => {
        const existing = cached.get(index)
        if (existing !== undefined) return existing
        const next = result.depths.length, at = index * 3
        result.positions.push(positions[at] + offsetX, level, positions[at + 2] + offsetZ)
        result.depths.push(level - positions[at + 1])
        cached.set(index, next)
        return next
    }
    for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i], b = indices[i + 1], c = indices[i + 2]
        // Only the height-field triangles project onto the water, not walls or attached rocks.
        if (surface[a * 4 + 2] !== 0 || surface[b * 4 + 2] !== 0 || surface[c * 4 + 2] !== 0) continue
        const x = Math.round(offsetX + (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3)
        const z = Math.round(offsetZ + (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3)
        const level = levelAt(x, z)
        if (level === undefined || Math.min(positions[a * 3 + 1], positions[b * 3 + 1], positions[c * 3 + 1]) >= level) continue
        let cached = verticesByLevel.get(level)
        if (!cached) verticesByLevel.set(level, cached = new Map())
        result.indices.push(vertex(a, level, cached), vertex(b, level, cached), vertex(c, level, cached))
    }
    return result
}
