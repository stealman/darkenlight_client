import { Vector3 } from '@babylonjs/core'
import type { MapBlock } from '@/data/worldDataManager'
import { WATER_BLOCK_TYPE } from '@/babylon/world/terrainRoofShape'
import type { TerrainPreviewTriangle } from './terrainPreviewBatch'

export type TerrainSlopeDetail = 2 | 3 | 4
export type TerrainSlopeOptions = {detail: TerrainSlopeDetail, wide: boolean, protect: (x: number, z: number) => boolean}
export type TerrainPreviewSlopes = ReturnType<typeof createTerrainPreviewSlopes>

const directions = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const
const quadrants = [[-1, -1], [0, -1], [-1, 0], [0, 0]] as const
const joins = [[0, 1], [2, 3], [0, 2], [1, 3]] as const
const cornersBySide = [[0, 2], [1, 3], [0, 1], [2, 3]] as const
const flatStations = [0, 1]
const lowStations = [0, 0.5, 1]
const mediumStations = [[0, 0.25, 0.5, 1], [0, 0.5, 0.75, 1]]
const highStations = [0, 0.25, 0.5, 0.75, 1]
const EPSILON = 1e-6
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const falloff = (distance: number, width: number) => {
    const t = Math.min(1, distance / width)
    return 1 - t * (1.5 - 0.5 * t * t)
}

function slopeVariation(x: number, z: number, salt: number) {
    const fade = (t: number) => t * t * (3 - 2 * t)
    const hash = (x: number, z: number) => {
        const seed = Math.imul(x + 113 + salt, 374761393) ^ Math.imul(z - 71, 668265263)
        return (Math.imul(seed ^ (seed >>> 13), 1274126177) >>> 0) / 2147483648 - 1
    }
    const noise = (px: number, pz: number) => {
        const ix = Math.floor(px), iz = Math.floor(pz)
        const u = fade(px - ix), v = fade(pz - iz)
        return mix(mix(hash(ix, iz), hash(ix + 1, iz), u), mix(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v)
    }
    return 0.64 * noise(x * 0.31, z * 0.31) + 0.36 * noise(x * 0.74 + 9.2, z * 0.74 - 4.6)
}

export function createTerrainPreviewSlopes(map: MapBlock[][], heightAt: (x: number, z: number) => number | undefined,
    {detail, wide, protect}: TerrainSlopeOptions, originX: number, originZ: number) {
    // Keep a sample at the narrow ramp's shoulder even with three segments.
    const stations = (coordinate: number) => detail === 2 ? lowStations
        : detail === 3 ? mediumStations[coordinate & 1] : highStations
    const depth = map[0]?.length ?? 0
    const ground = (x: number, z: number) => {
        const tile = map[x]?.[z]
        return tile && tile.type > 0 && tile.type < WATER_BLOCK_TYPE ? tile : undefined
    }
    const fixed = map.map((row, x) => row.map((_, z) => !!ground(x, z)
        && (x === 0 || z === 0 || x === map.length - 1 || z === depth - 1 || protect(x, z))))
    const corners = Array.from({length: map.length + 1}, (_, x) =>
        Array.from({length: depth + 1}, (_, z) => {
            const anchors = quadrants.map(([dx, dz]) => fixed[x + dx]?.[z + dz] ? heightAt(x + dx, z + dz) : undefined)
            const first = anchors.find(height => height !== undefined)
            const wx = x + originX, wz = z + originZ
            return {anchors, conflict: first !== undefined && anchors.some(height => height !== undefined && Math.abs(height - first) > EPSILON),
                elevation: slopeVariation(wx, wz, 0), acrossX: slopeVariation(wx, wz, 37), acrossZ: slopeVariation(wx, wz, 71)}
        }))
    const smooths = (x: number, z: number, dx: number, dz: number) => {
        const a = ground(x, z), b = ground(x + dx, z + dz)
        if (!a || !b || Math.abs(a.height - b.height) !== 1) return false
        const cx = x + Number(dx > 0), cz = z + Number(dz > 0)
        return !corners[cx][cz].conflict && !corners[cx + Math.abs(dz)][cz + Math.abs(dx)].conflict
    }
    const connected = (x: number, z: number, dx: number, dz: number) => !!ground(x + dx, z + dz)
        && (Math.abs(heightAt(x, z)! - heightAt(x + dx, z + dz)!) <= EPSILON || smooths(x, z, dx, dz))
    const rampWidth = (x: number, z: number, dx: number, dz: number, end: number) => {
        if (!smooths(x, z, dx, dz)) return 0.5
        const corner = corners[x + Number(dx > 0) + end * Math.abs(dz)][z + Number(dz > 0) + end * Math.abs(dx)]
        const shift = (dx ? corner.acrossX : corner.acrossZ) * (dx + dz)
        if (fixed[x + dx][z + dz]) return 1
        const canWiden = wide && ground(x - dx, z - dz) && ground(x + 2 * dx, z + 2 * dz)
            && heightAt(x - dx, z - dz) === heightAt(x, z) && heightAt(x + 2 * dx, z + 2 * dz) === heightAt(x + dx, z + dz)
        // Bias the two halves in opposite directions so the shoulder meanders along the contour.
        return canWiden ? clamp(0.88 + corner.elevation * 0.17 + shift * 0.25, 0.58, 1)
            : clamp(0.5 + shift * 0.52, 0.25, 0.75)
    }

    const cornerHeights = corners.map((row, x) => row.map(({anchors, conflict, elevation}, z) => {
        const heights = quadrants.map(([dx, dz]) => ground(x + dx, z + dz) && heightAt(x + dx, z + dz))
        if (conflict) return heights
        // Only share samples between columns joined by actual ramps or level edges.
        const groups = [0, 1, 2, 3]
        for (const [a, b] of joins) {
            const [ax, az] = quadrants[a], [bx, bz] = quadrants[b]
            if (heights[a] === undefined || heights[b] === undefined || !connected(x + ax, z + az, bx - ax, bz - az)) continue
            const from = groups[b], to = groups[a]
            for (let i = 0; i < groups.length; i++) if (groups[i] === from) groups[i] = to
        }
        return groups.map((group, i) => {
            if (heights[i] === undefined) return undefined
            const anchor = anchors.find((height, j) => height !== undefined && groups[j] === group)
            if (anchor !== undefined) return anchor
            const members = heights.filter((_, i) => groups[i] === group) as number[]
            const min = Math.min(...members), max = Math.max(...members)
            const mean = members.reduce((sum, height) => sum + height, 0) / members.length
            return clamp(mean + (max - min) * elevation * 0.37, min, max)
        })
    }))

    const tiles = map.map((row, x) => row.map((_, z) => {
        if (!ground(x, z)) return undefined
        const base = heightAt(x, z)!
        const corners = [cornerHeights[x][z][3]!, cornerHeights[x + 1][z][2]!,
            cornerHeights[x][z + 1][1]!, cornerHeights[x + 1][z + 1][0]!]
        const edges = directions.map(([dx, dz], side) => {
            const [a, b] = cornersBySide[side]
            const start = corners[a], end = corners[b]
            const ramp = smooths(x, z, dx, dz)
            const sharedEnd = Number(dx + dz > 0)
            const along = (sign: number) => {
                const sx = Math.abs(dz) * sign, sz = Math.abs(dx) * sign
                return Math.max(rampWidth(x, z, sx, sz, sharedEnd), rampWidth(x + dx, z + dz, sx, sz, 1 - sharedEnd))
            }
            const endsChange = Math.max(Math.abs(start - base), Math.abs(end - base)) > EPSILON
            return {start, end, base, ramp, width0: rampWidth(x, z, dx, dz, 0), width1: rampWidth(x, z, dx, dz, 1),
                startWidth: along(-1), endWidth: along(1), curved: !ramp && endsChange, changed: endsChange}
        })
        const changed = edges.some(edge => edge.changed)
        // A straight ramp can use one strip across the slope.
        const samplesX = edges[2].curved || edges[3].curved || edges[0].ramp || edges[1].ramp ? stations(x + originX) : flatStations
        const samplesZ = edges[0].curved || edges[1].curved || edges[2].ramp || edges[3].ramp ? stations(z + originZ) : flatStations
        return {base, corners, edges, changed, samplesX, samplesZ,
            min: Math.min(base, ...corners), max: Math.max(base, ...corners)}
    }))
    type Tile = NonNullable<typeof tiles[number][number]>
    const edgeHeight = ({start, end, base, startWidth, endWidth, ramp}: Tile['edges'][number], t: number) => ramp ? mix(start, end, t)
        : base + (start - base) * falloff(t, startWidth) + (end - base) * falloff(1 - t, endWidth)
    const height = (tile: Tile, u: number, v: number) => {
        const {base, corners: [nw, ne, sw, se], edges} = tile
        const widthAt = (edge: Tile['edges'][number], t: number) => mix(edge.width0, edge.width1, t)
        const left = falloff(u, widthAt(edges[0], v)), right = falloff(1 - u, widthAt(edges[1], v))
        const near = falloff(v, widthAt(edges[2], u)), far = falloff(1 - v, widthAt(edges[3], u))
        // Remove the corner weights counted by both incident edges.
        return clamp(base + left * (edgeHeight(edges[0], v) - base) + right * (edgeHeight(edges[1], v) - base)
            + near * (edgeHeight(edges[2], u) - base) + far * (edgeHeight(edges[3], u) - base)
            - near * (left * (nw - base) + right * (ne - base)) - far * (left * (sw - base) + right * (se - base)),
        tile.min, tile.max)
    }
    const normal = (x: number, z: number, u: number, v: number) => {
        const h = (pu: number, pv: number) => {
            const dx = pu < 0 ? -1 : Number(pu > 1), dz = pv < 0 ? -1 : Number(pv > 1)
            const tx = dx && connected(x, z, dx, 0) ? dx : 0
            const tz = dz && connected(x, z, 0, dz) ? dz : 0
            return height(tiles[x + tx][z + tz]!, clamp(pu - tx, 0, 1), clamp(pv - tz, 0, 1))
        }
        const epsilon = 1 / 64
        return new Vector3(h(u - epsilon, v) - h(u + epsilon, v), 2 * epsilon,
            h(u, v - epsilon) - h(u, v + epsilon)).normalize()
    }
    const meshNormal = (tile: Tile, x: number, z: number, u: number, v: number) => {
        // A neighboring straight strip may only have the endpoints of this shared edge.
        if ((u === 0 || u === 1) && v > 0 && v < 1 && tile.edges[u].ramp) {
            return Vector3.Lerp(normal(x, z, u, 0), normal(x, z, u, 1), v).normalize()
        }
        if ((v === 0 || v === 1) && u > 0 && u < 1 && tile.edges[2 + v].ramp) {
            return Vector3.Lerp(normal(x, z, 0, v), normal(x, z, 1, v), u).normalize()
        }
        return normal(x, z, u, v)
    }
    const roof = (x: number, z: number) => {
        const tile = tiles[x]?.[z]
        if (!tile?.changed) return undefined
        const {samplesX, samplesZ} = tile
        const grid = samplesX.map(u => samplesZ.map(v => ({
            point: new Vector3(x + u - 0.5, height(tile, u, v), z + v - 0.5), normal: meshNormal(tile, x, z, u, v),
        })))
        const triangles: TerrainPreviewTriangle[] = []
        const add = (a: typeof grid[number][number], b: typeof a, c: typeof a) => {
            triangles.push({points: [a.point, b.point, c.point], normal: a.normal, vertexNormals: [a.normal, b.normal, c.normal]})
        }
        for (let i = 0; i < samplesX.length - 1; i++) for (let j = 0; j < samplesZ.length - 1; j++) {
            const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1]
            add(a, b, c)
            add(c, d, a)
        }
        return triangles
    }
    const sample = (x: number, z: number) => {
        const tx = Math.round(x), tz = Math.round(z)
        const tile = tiles[tx]?.[tz]
        if (!tile?.changed) return undefined
        const u = x - tx + 0.5, v = z - tz + 0.5
        const i = tile.samplesX.findIndex(point => point > u), j = tile.samplesZ.findIndex(point => point > v)
        const left = tile.samplesX[i - 1], right = tile.samplesX[i]
        const near = tile.samplesZ[j - 1], far = tile.samplesZ[j]
        const s = (u - left) / (right - left), t = (v - near) / (far - near)
        const a = height(tile, left, near), c = height(tile, right, far)
        return s >= t ? a * (1 - s) + height(tile, right, near) * (s - t) + c * t
            : a * (1 - t) + height(tile, left, far) * (t - s) + c * s
    }
    const wall = (x: number, z: number, dx: number, dz: number) => {
        const side = directions.findIndex(([sx, sz]) => sx === dx && sz === dz)
        const upper = tiles[x]?.[z], lower = tiles[x + dx]?.[z + dz]
        if (!upper || !lower) return undefined
        const top = upper.edges[side], bottom = lower.edges[side ^ 1]
        if (smooths(x, z, dx, dz)) return []
        if (!top.curved && !bottom.curved) return undefined
        if (connected(x, z, dx, dz)) return []

        // Keep the unsmoothed wall closed where either end meets a neighboring ramp.
        const triangles: TerrainPreviewTriangle[] = []
        const n = new Vector3(dx, 0, dz)
        const point = (t: number, y: number) => new Vector3(x + dx * 0.5 + Math.abs(dz) * (t - 0.5),
            y, z + dz * 0.5 + Math.abs(dx) * (t - 0.5))
        const add = (a: Vector3, b: Vector3, c: Vector3) => {
            const forward = dx > 0 || dz < 0
            triangles.push({points: forward ? [a, b, c] : [a, c, b], normal: n})
        }
        const samples = stations(dx ? z + originZ : x + originX)
        for (let i = 0; i < samples.length - 1; i++) {
            let s = samples[i], t = samples[i + 1]
            let y0 = edgeHeight(top, s), f0 = edgeHeight(bottom, s), y1 = edgeHeight(top, t), f1 = edgeHeight(bottom, t)
            const start = y0 - f0, end = y1 - f1
            if (Math.max(start, end) <= EPSILON) continue
            if (start < 0) {
                const cross = start / (start - end)
                s = mix(s, t, cross)
                y0 = f0 = mix(y0, y1, cross)
            } else if (end < 0) {
                const cross = start / (start - end)
                t = mix(s, t, cross)
                y1 = f1 = mix(y0, y1, cross)
            }
            const a = point(s, f0), b = point(t, f1), c = point(t, y1), d = point(s, y0)
            if (y1 - f1 > EPSILON) add(a, b, c)
            if (y0 - f0 > EPSILON) add(a, c, d)
        }
        return triangles
    }
    return {roof, sample, wall, smooths}
}
