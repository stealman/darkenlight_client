import { Vector3 } from '@babylonjs/core'
import { WATER_BLOCK_TYPE } from '@/babylon/world/terrainRoofShape'
import { createBedrockWall, createTerrainCliffPanel } from '@/babylon/world/terrainCliffPanel'
import type { TerrainPreviewTriangle } from './terrainPreviewBatch'

import {prepareTerrainSlopeField, SLOPE_DIRECTIONS as directions, SLOPE_CORNERS_BY_SIDE as cornersBySide, terrainRampAt} from '@/babylon/world/terrainSlopeProfiles'
import type {TerrainSlopeField, TerrainSlopeFoot, TerrainSlopeOptions, TerrainSlopeTile} from '@/babylon/world/terrainSlopeProfiles'

export type TerrainSlopeDetail = 2 | 3 | 4
export type TerrainPreviewSlopes = ReturnType<typeof createTerrainPreviewSlopes>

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

function foothillCurve(t: number, tangent: number) {
    return t * t * (3 - tangent + (tangent - 2) * t)
}

// Two oblique sets of joints. The asymmetric profile gives each shelf a worn back
// and a short broken lip. Use map coordinates so neighboring regions agree.
function rockRelief(x: number, z: number) {
    const across = z - .48 * x + .19 * Math.sin(x * 1.31 + z * .68)
    const layer = across * 1.07 + .24 * Math.sin(across * 2.71)
    const t = layer - Math.floor(layer)
    const lip = Math.min(t * 1.27, (1 - t) * 4.7) - .45
    return lip * .115 + .021 * Math.sin(4.2 * x + 2.5 * z) + .012 * Math.sin(9.2 * z - 7.8 * x)
}

function foothillBlend({uphill, near, tangent}: TerrainSlopeFoot, t: number) {
    const forward = uphill > 0 ? t : 1 - t
    const middle = foothillCurve(0.5, tangent)
    const progress = near ? (foothillCurve(0.5 + forward * 0.5, tangent) - middle) / (1 - middle)
        : foothillCurve(forward * 0.5, tangent) / middle
    return uphill > 0 ? progress : 1 - progress
}

export function createTerrainPreviewSlopes(map: readonly (readonly TerrainSlopeTile[])[], heightAt: (x: number, z: number) => number | undefined,
    {detail, ...options}: TerrainSlopeOptions & {detail: TerrainSlopeDetail}, originX: number, originZ: number,
    profiles: TerrainSlopeField = prepareTerrainSlopeField(map, heightAt, options, originX, originZ),
    rockAt?: (x: number, z: number) => boolean) {
    // Keep a sample at the narrow ramp's shoulder even with three segments.
    const stations = (coordinate: number) => detail === 2 ? lowStations
        : detail === 3 ? mediumStations[coordinate & 1] : highStations
    const sideOf = (dx: number, dz: number) => dx ? Number(dx > 0) : 2 + Number(dz > 0)
    const smooths = (x: number, z: number, dx: number, dz: number) =>
        terrainRampAt(profiles, x, z, dx, dz)
    const connected = (x: number, z: number, dx: number, dz: number) =>
        !!ground(x + dx, z + dz) && (Math.abs(heightAt(x, z)! - heightAt(x + dx, z + dz)!) <= EPSILON || smooths(x, z, dx, dz))
    const rampWidth = (x: number, z: number, dx: number, dz: number, end: number) =>
        profiles[x]?.[z]?.widths[sideOf(dx, dz) * 2 + end] ?? 0.5
    const ground = (x: number, z: number) => {
        const tile = map[x]?.[z]
        return tile && tile.type > 0 && tile.type < WATER_BLOCK_TYPE
    }
    const tiles = map.map((row, x) => row.map((column, z) => {
        const rock = rockAt?.(x, z)
        if ((!profiles[x][z] && !rock) || !ground(x, z)) return undefined
        const base = heightAt(x, z)!
        const {grade = 0, feet, corners = [base, base, base, base]} = profiles[x][z] ?? {}
        const edges = directions.map(([dx, dz], side) => {
            const [a, b] = cornersBySide[side]
            const start = corners[a], end = corners[b]
            const ramp = smooths(x, z, dx, dz)
            const neighborGrade = profiles[x + dx]?.[z + dz]?.grade
            const sharedEnd = Number(dx + dz > 0)
            const neighborFeet = profiles[x + dx]?.[z + dz]?.feet
            const normalAxis = dx ? 0 : 1, alongAxis = dx ? 1 : 0
            const localSection = feet?.[alongAxis], neighborSection = neighborFeet?.[alongAxis]
            const profile = ramp ? undefined : sharedEnd ? localSection ?? neighborSection : neighborSection ?? localSection
            const linear = !profile && (ramp || !!grade || !!neighborGrade || !!feet?.[normalAxis] || !!neighborFeet?.[normalAxis])
            const along = (sign: number) => {
                const sx = Math.abs(dz) * sign, sz = Math.abs(dx) * sign
                return Math.max(rampWidth(x, z, sx, sz, sharedEnd), rampWidth(x + dx, z + dz, sx, sz, 1 - sharedEnd))
            }
            const endsChange = Math.max(Math.abs(start - base), Math.abs(end - base)) > EPSILON
            return {start, end, base, ramp, linear, profile,
                width0: rampWidth(x, z, dx, dz, 0), width1: rampWidth(x, z, dx, dz, 1),
                startWidth: along(-1), endWidth: along(1), curved: !linear && endsChange, changed: endsChange}
        })
        const changed = !!rock || edges.some(edge => edge.changed)
        const doubleStep = changed && directions.some(([dx, dz], side) => edges[side].ramp
            && Math.abs(column.height - (map[x + dx]?.[z + dz]?.height ?? column.height)) === 2)
        // A straight ramp can use one strip across the slope.
        const samplesX = rock || edges[2].curved || edges[3].curved || edges[0].ramp || edges[1].ramp ? stations(x + originX) : flatStations
        const samplesZ = rock || edges[0].curved || edges[1].curved || edges[2].ramp || edges[3].ramp ? stations(z + originZ) : flatStations
        return {base, corners, edges, changed, doubleStep, samplesX, samplesZ, grade, feet, rock,
            min: Math.min(base, ...corners), max: Math.max(base, ...corners)}
    }))
    const touchesDoubleStep = (x: number, z: number) => {
        if (tiles[x]?.[z]?.doubleStep) return true
        // Carry the snow mask across the same edges that share the ramp normals.
        return directions.some(([dx, dz]) => tiles[x + dx]?.[z + dz]?.doubleStep && connected(x, z, dx, dz))
    }
    type Tile = NonNullable<typeof tiles[number][number]>
    const edgeHeight = ({start, end, base, startWidth, endWidth, linear, profile}: Tile['edges'][number], t: number) => {
        if (profile) return mix(start, end, foothillBlend(profile, t))
        if (linear) return mix(start, end, t)
        return base + (start - base) * falloff(t, startWidth) + (end - base) * falloff(1 - t, endWidth)
    }
    const height = (tile: Tile, u: number, v: number) => {
        const {base, corners: [nw, ne, sw, se], edges, grade, feet} = tile
        const widthAt = (edge: Tile['edges'][number], t: number) => mix(edge.width0, edge.width1, t)
        const alongX = feet?.[0] ? foothillBlend(feet[0], u) : (grade & 1) ? u : undefined
        const alongZ = feet?.[1] ? foothillBlend(feet[1], v) : (grade & 2) ? v : undefined
        const left = alongX === undefined ? falloff(u, widthAt(edges[0], v)) : 1 - alongX
        const right = alongX ?? falloff(1 - u, widthAt(edges[1], v))
        const near = alongZ === undefined ? falloff(v, widthAt(edges[2], u)) : 1 - alongZ
        const far = alongZ ?? falloff(1 - v, widthAt(edges[3], u))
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
            const tile = tiles[x + tx]?.[z + tz]
            return tile ? height(tile, clamp(pu - tx, 0, 1), clamp(pv - tz, 0, 1)) : heightAt(x + tx, z + tz)!
        }
        const epsilon = 1 / 64
        return new Vector3(h(u - epsilon, v) - h(u + epsilon, v), 2 * epsilon,
            h(u, v - epsilon) - h(u, v + epsilon)).normalize()
    }
    const meshNormal = (tile: Tile, x: number, z: number, u: number, v: number) => {
        // A neighboring straight strip may only have the endpoints of this shared edge.
        if ((u === 0 || u === 1) && v > 0 && v < 1 && tile.edges[u].linear) {
            return Vector3.Lerp(normal(x, z, u, 0), normal(x, z, u, 1), v).normalize()
        }
        if ((v === 0 || v === 1) && u > 0 && u < 1 && tile.edges[2 + v].linear) {
            return Vector3.Lerp(normal(x, z, 0, v), normal(x, z, 1, v), u).normalize()
        }
        return normal(x, z, u, v)
    }
    const grids: (number[][] | undefined)[][] = map.map(row => Array(row.length))
    const relief = (x: number, z: number, u: number, v: number) => {
        // Keep the original edge at a cliff, on paving or against another material.
        const dx = u === 0 ? -1 : Number(u === 1), dz = v === 0 ? -1 : Number(v === 1)
        if ((dx && dz) || ((dx || dz) && (!tiles[x + dx]?.[z + dz]?.rock || !connected(x, z, dx, dz)))) return 0
        const steep = tiles[x][z]!.doubleStep && tiles[x + dx][z + dz]!.doubleStep
        return rockRelief(originX + x + u - .5, originZ + z + v - .5) * (steep ? 2 : 1)
    }
    const gridAt = (tile: Tile, x: number, z: number) =>
        grids[x][z] ??= tile.samplesX.map(u => tile.samplesZ.map(v =>
            height(tile, u, v) + (tile.rock ? relief(x, z, u, v) : 0)))
    const roofs: (TerrainPreviewTriangle[] | undefined)[][] = map.map(row => Array(row.length))
    const roof = (x: number, z: number) => {
        const tile = tiles[x]?.[z]
        if (!tile?.changed) return undefined
        const cached = roofs[x][z]
        if (cached) return cached
        const {samplesX, samplesZ} = tile
        const heights = gridAt(tile, x, z)
        const grid = samplesX.map((u, i) => samplesZ.map((v, j) => ({
            point: new Vector3(x + u - 0.5, heights[i][j], z + v - 0.5), normal: meshNormal(tile, x, z, u, v),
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
        return roofs[x][z] = triangles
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
        const grid = gridAt(tile, tx, tz)
        const a = grid[i - 1][j - 1], c = grid[i][j]
        return s >= t ? a * (1 - s) + grid[i][j - 1] * (s - t) + c * t
            : a * (1 - t) + grid[i - 1][j] * (t - s) + c * s
    }
    const levelWall = (x: number, z: number, dx: number, dz: number) => {
        const side = sideOf(dx, dz)
        return !smooths(x, z, dx, dz) && !tiles[x]?.[z]?.edges[side].changed
            && !tiles[x + dx]?.[z + dz]?.edges[side ^ 1].changed
    }
    const wall = (x: number, z: number, dx: number, dz: number, cliff = false, bedrock = false) => {
        const side = sideOf(dx, dz)
        const upper = tiles[x]?.[z], lower = tiles[x + dx]?.[z + dz]
        if ((!upper && !lower) || !ground(x, z) || !ground(x + dx, z + dz)) return undefined
        if (smooths(x, z, dx, dz)) return []
        const flatEdge = (base: number): Tile['edges'][number] =>
            ({base, start: base, end: base, changed: false, curved: false, ramp: false, linear: true,
                width0: 0.5, width1: 0.5, startWidth: 0.5, endWidth: 0.5, profile: undefined})
        const top = upper?.edges[side] ?? flatEdge(heightAt(x, z)!)
        const bottom = lower?.edges[side ^ 1] ?? flatEdge(heightAt(x + dx, z + dz)!)
        if (!top.changed && !bottom.changed) return undefined
        if (connected(x, z, dx, dz)) return []

        // Keep the unsmoothed wall closed where either end meets a neighboring ramp.
        const triangles: TerrainPreviewTriangle[] = []
        const n = new Vector3(dx, 0, dz)
        const point = (t: number, y: number) => new Vector3(x + dx * 0.5 + Math.abs(dz) * (t - 0.5),
            y, z + dz * 0.5 + Math.abs(dx) * (t - 0.5))
        const forward = dx > 0 || dz < 0
        const add = (a: Vector3, b: Vector3, c: Vector3) => {
            triangles.push({points: forward ? [a, b, c] : [a, c, b], normal: n})
        }
        const samples = top.curved || bottom.curved ? stations(dx ? z + originZ : x + originX) : flatStations
        if (bedrock) {
            const profile = samples.map(t => ({u: forward ? t : 1 - t, top: edgeHeight(top, t), foot: edgeHeight(bottom, t)}))
            if (profile.every(p => p.top - p.foot > .3)) {
                return createBedrockWall(x, z, dx, dz, x + originX, z + originZ, detail, forward ? profile : profile.reverse())
            }
        }
        const cliffRows = cliff ? Math.min(3, Math.max(1, Math.round(top.base - bottom.base))) : 0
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
            if (cliffRows && y1 - f1 > EPSILON && y0 - f0 > EPSILON) {
                let left = a, right = b
                for (let row = 1; row <= cliffRows; row++) {
                    const last = row === cliffRows
                    const nextLeft = last ? d : Vector3.Lerp(a, d, row / cliffRows)
                    const nextRight = last ? c : Vector3.Lerp(b, c, row / cliffRows)
                    const corners = forward
                        ? [left, right, nextRight, nextLeft] as const
                        : [right, left, nextLeft, nextRight] as const
                    triangles.push(...createTerrainCliffPanel(corners, dx, dz,
                        x + originX, z + originZ, (top.base * 4 + i) * 4 + row))
                    left = nextLeft
                    right = nextRight
                }
            } else {
                if (y1 - f1 > EPSILON) add(a, b, c)
                if (y0 - f0 > EPSILON) add(a, c, d)
            }
        }
        return triangles
    }
    const surfaceGrid = (x: number, z: number) => {
        const tile = tiles[x]?.[z]
        if (tile?.changed) return {xs: tile.samplesX, zs: tile.samplesZ, heights: gridAt(tile, x, z)}
    }
    return {roof, sample, wall, levelWall, smooths, touchesDoubleStep, surfaceGrid}
}
