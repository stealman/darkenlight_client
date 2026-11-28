import {WATER_BLOCK_TYPE} from './terrainRoofShape'

export type TerrainSlopeTile = {type: number, height: number}
export type TerrainSlopeFoot = Pick<FoothillSection, 'uphill' | 'near' | 'tangent'>
export type TerrainSlopeProfile = {corners: readonly number[], ramps: number, grade: number, widths: readonly number[],
    feet?: readonly [TerrainSlopeFoot?, TerrainSlopeFoot?]}
export type TerrainSlopeField = (TerrainSlopeProfile | undefined)[][]
export type TerrainSlopeOptions = {wide: boolean, protect: (x: number, z: number) => boolean, occupied?: (x: number, z: number) => boolean}
export const TERRAIN_SLOPE_BORDER = 8
export const TERRAIN_SLOPE_MAX_STEP = 2
const MAX_GRADED_TERRACE = 3
const EPSILON = 1e-6
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))

export const SLOPE_DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const
const quadrants = [[-1, -1], [0, -1], [-1, 0], [0, 0]] as const
const joins = [[0, 1], [2, 3], [0, 2], [1, 3]] as const
export const SLOPE_CORNERS_BY_SIDE = [[0, 2], [1, 3], [0, 1], [2, 3]] as const
type FoothillSection = {uphill: number, near: boolean, crest: number, middle: number, tangent: number}
type SlopeMap = readonly (readonly TerrainSlopeTile[])[]

const groundAt = (map: SlopeMap, x: number, z: number) => {
    const tile = map[x]?.[z]
    return tile && tile.type > 0 && tile.type < WATER_BLOCK_TYPE ? tile : undefined
}

function terrainCornerConnections(map: SlopeMap, x: number, z: number, fixedHeight: (x: number, z: number) => number | undefined) {
    const anchors = quadrants.map(([dx, dz]) => fixedHeight(x + dx, z + dz))
    const first = anchors.find(height => height !== undefined)
    if (first === undefined || !anchors.some(height => height !== undefined && height !== first)) return {anchors, allowed: 15}
    const heights = quadrants.map(([dx, dz]) => groundAt(map, x + dx, z + dz)?.height)
    const groups = [0, 1, 2, 3]
    let allowed = 0
    // Keep level connections first and join the gentler slopes before the steeper ones.
    for (let rise = 0; rise <= TERRAIN_SLOPE_MAX_STEP; rise++) {
        for (const [side, [a, b]] of joins.entries()) {
            if (heights[a] === undefined || heights[b] === undefined || Math.abs(heights[a]! - heights[b]!) !== rise) continue
            const from = groups[b], to = groups[a]
            const left = anchors.find((anchor, index) => anchor !== undefined && groups[index] === to)
            const right = anchors.find((anchor, index) => anchor !== undefined && groups[index] === from)
            if (left !== undefined && right !== undefined && left !== right) continue
            allowed |= 1 << side
            for (let i = 0; i < groups.length; i++) if (groups[i] === from) groups[i] = to
        }
    }
    return {anchors, allowed}
}

function rampAtEdge(map: SlopeMap, allowed: (x: number, z: number) => number, x: number, z: number, dx: number, dz: number) {
    const a = groundAt(map, x, z), b = groundAt(map, x + dx, z + dz)
    if (!a || !b) return false
    const rise = Math.abs(a.height - b.height)
    if (rise === 0 || rise > TERRAIN_SLOPE_MAX_STEP) return false
    const cx = x + Number(dx > 0), cz = z + Number(dz > 0)
    return dx ? !!(allowed(cx, cz) & 2) && !!(allowed(cx, cz + 1) & 1)
        : !!(allowed(cx, cz) & 8) && !!(allowed(cx + 1, cz) & 4)
}

export function createOutdoorRampLookup(map: SlopeMap): TerrainRampLookup {
    const depth = map[0]?.length ?? 0
    const fixedHeight = (x: number, z: number) => {
        const tile = groundAt(map, x, z)
        if (tile && (x === 0 || z === 0 || x === map.length - 1 || z === depth - 1 || isTerrainSlopeBank(map, x, z))) return tile.height
    }
    // Vegetation also stamps the padded window, before its outermost tiles are drawn.
    const corners = new Map<number, number>()
    const allowed = (x: number, z: number) => {
        const key = x * (depth + 1) + z
        let sides = corners.get(key)
        if (sides === undefined) {
            sides = terrainCornerConnections(map, x, z, fixedHeight).allowed
            corners.set(key, sides)
        }
        return sides
    }
    return (x, z, dx, dz) => rampAtEdge(map, allowed, x, z, dx, dz)
}

function foothillCurve(t: number, tangent: number) {
    return t * t * (3 - tangent + (tangent - 2) * t)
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

export function prepareTerrainSlopeField(map: SlopeMap, heightAt: (x: number, z: number) => number | undefined,
    {wide, protect, occupied}: TerrainSlopeOptions, originX: number, originZ: number): TerrainSlopeField {
    const depth = map[0]?.length ?? 0
    const ground = (x: number, z: number) => groundAt(map, x, z)
    const fixed = map.map((row, x) => row.map((_, z) => !!ground(x, z)
        && (x === 0 || z === 0 || x === map.length - 1 || z === depth - 1 || protect(x, z))))
    const fixedHeight = (x: number, z: number) => fixed[x]?.[z] ? heightAt(x, z) : undefined
    const corners = Array.from({length: map.length + 1}, (_, x) =>
        Array.from({length: depth + 1}, (_, z) => {
            const {anchors, allowed} = terrainCornerConnections(map, x, z, fixedHeight)
            const wx = x + originX, wz = z + originZ
            return {anchors, allowed, elevation: slopeVariation(wx, wz, 0), acrossX: slopeVariation(wx, wz, 37), acrossZ: slopeVariation(wx, wz, 71)}
        }))
    const allowed = (x: number, z: number) => corners[x][z].allowed
    const smooths = (x: number, z: number, dx: number, dz: number) => rampAtEdge(map, allowed, x, z, dx, dz)
    const connected = (x: number, z: number, dx: number, dz: number) => !!ground(x + dx, z + dz)
        && (Math.abs(heightAt(x, z)! - heightAt(x + dx, z + dz)!) <= EPSILON || smooths(x, z, dx, dz))
    const gradeAlong = (x: number, z: number, dx: number, dz: number, base: number) => {
        const nextStep = (sign: number) => {
            const sx = dx * sign, sz = dz * sign
            for (let distance = 1; distance <= MAX_GRADED_TERRACE; distance++) {
                const tx = x + sx * distance, tz = z + sz * distance
                const tile = ground(tx, tz)
                if (!tile || fixed[tx][tz]) return undefined
                const rise = tile.height - base
                if (rise) {
                    return smooths(tx - sx, tz - sz, sx, sz) ? {rise, levelTiles: distance - 1} : undefined
                }
                if (!connected(tx - sx, tz - sz, sx, sz)) return undefined
            }
        }
        const behind = nextStep(-1), ahead = nextStep(1)
        if (!behind || !ahead || behind.rise !== -ahead.rise) return undefined
        const span = behind.levelTiles + ahead.levelTiles + 1
        if (span > MAX_GRADED_TERRACE) return undefined
        const slope = ahead.rise / span
        return {slope, offset: slope * (behind.levelTiles - ahead.levelTiles) * 0.5}
    }
    const grades = map.map((row, x) => row.map((tile, z) => {
        if (!ground(x, z) || fixed[x][z]) return undefined
        const alongX = gradeAlong(x, z, 1, 0, tile.height), alongZ = gradeAlong(x, z, 0, 1, tile.height)
        if (!alongX && !alongZ) return undefined
        const slopeX = alongX?.slope ?? 0, slopeZ = alongZ?.slope ?? 0
        const offset = ((alongX?.offset ?? 0) * Math.abs(slopeX) + (alongZ?.offset ?? 0) * Math.abs(slopeZ))
            / (Math.abs(slopeX) + Math.abs(slopeZ))
        return {slopeX, slopeZ, offset}
    }))
    const foothills: ([FoothillSection?, FoothillSection?] | undefined)[][] = map.map(row => Array(row.length))
    let blockedFoothills: Uint8Array[] | undefined
    if (wide) map.forEach((row, x) => row.forEach((tile, z) => {
        if (!ground(x, z) || fixed[x][z] || grades[x][z]) return
        const base = heightAt(x, z)!
        for (const [dx, dz] of SLOPE_DIRECTIONS) {
            const hx = x + dx, hz = z + dz
            if (ground(hx, hz)?.height !== tile.height + 1 || !smooths(x, z, dx, dz)) continue
            const lx = x - dx, lz = z - dz
            if (!ground(lx, lz) || fixed[lx][lz] || grades[lx][lz] || heightAt(lx, lz) !== base) continue
            // Leave short valleys open when the opposite hillside needs the same ground.
            const beyond = ground(x - dx * 2, z - dz * 2)
            if (beyond && (beyond.height > tile.height || (beyond.height === tile.height
                && (ground(x - dx * 3, z - dz * 3)?.height ?? tile.height) > tile.height))) continue
            const uphill = dx || dz, axis = dx ? 0 : 1
            if (occupied?.(lx, lz)) {
                blockedFoothills ??= map.map(row => new Uint8Array(row.length))
                blockedFoothills[lx][lz] |= 1 << axis
                continue
            }
            const highGrade = grades[hx][hz]
            const rise = heightAt(hx, hz)! - base
            const grade = Math.max(0, uphill * ((dx ? highGrade?.slopeX : highGrade?.slopeZ) ?? 0))
            const endOfHighTile = rise + (highGrade?.offset ?? 0) + grade * 0.5
            // Share enough of the rise with the foothill to meet the continuing grade.
            const lift = grade ? Math.min(rise, Math.max(endOfHighTile - grade, endOfHighTile / 2.25)) : rise
            const tangent = grade ? clamp(2 * (endOfHighTile - lift) / lift, 0, 2.5) : 0
            const crest = base + lift, middle = base + lift * foothillCurve(0.5, tangent)
            const near = foothills[x][z] ??= [], far = foothills[lx][lz] ??= []
            near[axis] = {uphill, near: true, crest, middle, tangent}
            far[axis] = {uphill, near: false, crest, middle, tangent}
        }
    }))
    const rampWidth = (x: number, z: number, dx: number, dz: number, end: number) => {
        if (!smooths(x, z, dx, dz)) return 0.5
        const corner = corners[x + Number(dx > 0) + end * Math.abs(dz)][z + Number(dz > 0) + end * Math.abs(dx)]
        const shift = (dx ? corner.acrossX : corner.acrossZ) * (dx + dz)
        if (fixed[x + dx][z + dz]) return 1
        // An object on the second lower tile leaves the nearest tile available for the ramp.
        const base = heightAt(x, z)!
        const rise = heightAt(x + dx, z + dz)! - base
        const gentle = wide && Math.abs(rise) === 1
        if (gentle && rise > 0 && ((blockedFoothills?.[x - dx]?.[z - dz] ?? 0) & (dx ? 1 : 2))) return 1
        const canWiden = gentle && ground(x - dx, z - dz) && ground(x + 2 * dx, z + 2 * dz)
            && heightAt(x - dx, z - dz) === base && heightAt(x + 2 * dx, z + 2 * dz) === heightAt(x + dx, z + dz)
        // Bias the two halves in opposite directions so the shoulder meanders along the contour.
        return canWiden ? clamp(0.88 + corner.elevation * 0.17 + shift * 0.25, 0.58, 1)
            : clamp(0.5 + shift * 0.52, 0.25, 0.75)
    }

    const cornerHeights = corners.map((row, x) => row.map(({anchors, elevation}, z) => {
        const heights = quadrants.map(([dx, dz]) => ground(x + dx, z + dz) && heightAt(x + dx, z + dz))
        const cornerGrades = quadrants.map(([dx, dz]) => grades[x + dx]?.[z + dz])
        const footCorners = quadrants.map(([dx, dz]) => {
            const foot = foothills[x + dx]?.[z + dz]
            if (!foot) return undefined
            const targets: {axis: number, height: number, weight: number}[] = []
            for (const axis of [0, 1] as const) {
                const section = foot[axis]
                if (!section) continue
                const towardHill = (axis === 0 ? dx : dz) === (section.uphill > 0 ? -1 : 0)
                if (!towardHill && !section.near) continue
                const neighbor = (axis === 0 ? foothills[x + dx]?.[z - 1 - dz] : foothills[x - 1 - dx]?.[z + dz])?.[axis]
                const continuous = neighbor?.uphill === section.uphill && neighbor.near === section.near
                // Fade the extra rise at the lateral end of a strip.
                targets.push({axis, height: towardHill && section.near ? section.crest : section.middle, weight: continuous ? 1 : 0.3})
            }
            return targets
        })
        // Project the continued grade through the old plateau to its shared corners.
        const projected = heights.map((height, i) => {
            const grade = cornerGrades[i]
            if (!grade || height === undefined) return height
            const [dx, dz] = quadrants[i]
            return height + grade.offset - (dx + 0.5) * grade.slopeX - (dz + 0.5) * grade.slopeZ
        })
        // Only share samples between columns joined by actual ramps or level edges.
        const groups = [0, 1, 2, 3]
        for (const [a, b] of joins) {
            const [ax, az] = quadrants[a], [bx, bz] = quadrants[b]
            if (heights[a] === undefined || heights[b] === undefined || !connected(x + ax, z + az, bx - ax, bz - az)) continue
            const from = groups[b], to = groups[a]
            for (let i = 0; i < groups.length; i++) if (groups[i] === from) groups[i] = to
        }
        // A neighboring wide strip shares border samples with the blocked second tile.
        // Exclude its extra lift there without pinning the ordinary ramp.
        const blockedAxes = blockedFoothills && quadrants.map(([dx, dz]) => blockedFoothills[x + dx]?.[z + dz] ?? 0)
        return groups.map((group, i) => {
            if (heights[i] === undefined) return undefined
            const anchor = anchors.find((height, j) => height !== undefined && groups[j] === group)
            if (anchor !== undefined) return anchor
            const members = heights.filter((_, i) => groups[i] === group) as number[]
            const samples = projected.filter((_, j) => groups[j] === group) as number[]
            const min = Math.min(...members, ...samples), max = Math.max(...members, ...samples)
            const mean = samples.reduce((sum, height) => sum + height, 0) / samples.length
            const continued = cornerGrades.some((grade, j) => grade && groups[j] === group)
            const amplitude = continued ? 0.075 : (max - min) * 0.37
            const base = clamp(mean + elevation * amplitude, min, max)
            let height = base
            let blocked = 0
            if (blockedAxes) {
                for (let j = 0; j < groups.length; j++) if (groups[j] === group) blocked |= blockedAxes[j]
            }
            for (let j = 0; j < groups.length; j++) {
                if (groups[j] !== group || !footCorners[j]) continue
                for (const foot of footCorners[j]!) {
                    if (!(blocked & (1 << foot.axis))) height = Math.max(height, mix(base, foot.height, foot.weight))
                }
            }
            return height
        })
    }))

    return map.map((row, x) => row.map((_, z) => {
        if (!ground(x, z)) return undefined
        const base = heightAt(x, z)!
        const corners = [cornerHeights[x][z][3]!, cornerHeights[x + 1][z][2]!,
            cornerHeights[x][z + 1][1]!, cornerHeights[x + 1][z + 1][0]!]
        const incline = grades[x][z], feet = foothills[x][z]
        const grade = (incline?.slopeX ? 1 : 0) | (incline?.slopeZ ? 2 : 0)
        let ramps = 0
        for (const [side, [dx, dz]] of SLOPE_DIRECTIONS.entries()) {
            if (smooths(x, z, dx, dz)) ramps |= 1 << side
        }
        if (!ramps && !grade && !feet && corners.every(height => Math.abs(height - base) <= EPSILON)) return undefined
        const widths: number[] = []
        for (const [side, [dx, dz]] of SLOPE_DIRECTIONS.entries()) {
            if (ramps & (1 << side)) {
                widths[side * 2] = rampWidth(x, z, dx, dz, 0)
                widths[side * 2 + 1] = rampWidth(x, z, dx, dz, 1)
            }
        }
        return {corners, ramps, grade, widths, feet}
    }))
}
export type TerrainRampLookup = (x: number, z: number, dx: number, dz: number) => boolean

export function terrainRampAt(field: TerrainSlopeField | undefined, x: number, z: number, dx: number, dz: number) {
    const side = dx ? Number(dx > 0) : 2 + Number(dz > 0)
    return !!((field?.[x]?.[z]?.ramps ?? 0) & (1 << side))
}

export function hasTerrainSlopeSteps(map: readonly (readonly TerrainSlopeTile[])[]) {
    const ground = (tile?: TerrainSlopeTile): tile is TerrainSlopeTile =>
        !!tile && tile.type > 0 && tile.type < WATER_BLOCK_TYPE
    const isStep = (tile: TerrainSlopeTile, neighbor?: TerrainSlopeTile) => {
        if (!ground(neighbor)) return false
        const rise = Math.abs(neighbor.height - tile.height)
        return rise > 0 && rise <= TERRAIN_SLOPE_MAX_STEP
    }
    for (let x = 0; x < map.length; x++) {
        const row = map[x]
        for (let z = 0; z < row.length; z++) {
            const tile = row[z]
            if (ground(tile) && (isStep(tile, map[x + 1]?.[z]) || isStep(tile, row[z + 1]))) return true
        }
    }
    return false
}

export function isTerrainSlopeBank(map: readonly (readonly TerrainSlopeTile[])[], x: number, z: number) {
    return SLOPE_DIRECTIONS.some(([dx, dz]) => map[x + dx]?.[z + dz]?.type === WATER_BLOCK_TYPE)
}
