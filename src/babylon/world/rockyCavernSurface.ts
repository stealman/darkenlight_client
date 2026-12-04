import {CAVERN_DEFAULT_HEIGHT} from '../../../../../server/darkenlight_server/src/world/cavernTerrain'
import {appendCavernMist, appendLooseCavernRock, cavernRandom, CAVERN_WEB_RECIPE_YAW_OFFSET} from './cavernDecoration'
import {CAVERN_GAME_SUBDIVISIONS, type CavernGrid} from './cavernChunks'
import {cavernBiomes, cavernBiomeVertices, prepareCavernBiomes, type CavernBiomeMap} from './cavernBiomes'
import {getCavernWaterLevels} from './cavernWaterLayout'

export type CavernTile = number | 'VOID' | 'DEPTHS' | 'WATER'
export type CavernDetail = 'LOW' | 'MEDIUM' | 'HIGH'

export interface CavernLayout {
    readonly tiles: readonly (readonly CavernTile[])[]
    readonly seed: number
    readonly biomes?: CavernBiomeMap
    readonly spiderSpawns?: readonly CavernSpiderSpawn[]
}

export interface CavernSpiderSpawn {
    readonly x: number
    readonly z: number
    readonly range: number
    readonly count: number
}

export interface CavernBounds {
    minX: number
    maxX: number
    minZ: number
    maxZ: number
}

const detailSettings = {
    LOW: {subdivisions: 3, relief: 0.65, rubble: 0.50, mistLayers: 1},
    MEDIUM: {subdivisions: 5, relief: 0.89, rubble: 0.85, mistLayers: 2},
    HIGH: {subdivisions: 10, relief: 1, rubble: 1, mistLayers: 3},
} as const
const SHELL_WIDTH = 3.15
const SHELL_BASE_DEPTH = 6
export const CAVERN_SHELL_MARGIN = Math.ceil(SHELL_WIDTH)
const SHELL_MARGIN = CAVERN_SHELL_MARGIN
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n))
const smooth = (n: number) => { const t = clamp(n); return t * t * (3 - 2 * t) }
const mix = (a: number, b: number, t: number) => a + (b - a) * t

function cavernNoise(x: number, z: number, seed: number) {
    const ix = Math.floor(x), iz = Math.floor(z)
    const u = smooth(x - ix), v = smooth(z - iz)
    return mix(mix(cavernRandom(ix, iz, seed), cavernRandom(ix + 1, iz, seed), u),
        mix(cavernRandom(ix, iz + 1, seed), cavernRandom(ix + 1, iz + 1, seed), u), v)
}

function rockPlane(u: number, v: number, seed: number) {
    const x = Math.floor(u), z = Math.floor(v)
    const a = u - x, b = v - z
    const east = cavernRandom(x + 1, z, seed), north = cavernRandom(x, z + 1, seed)
    return a + b < 1
        ? cavernRandom(x, z, seed) * (1 - a - b) + east * a + north * b
        : cavernRandom(x + 1, z + 1, seed) * (a + b - 1) + east * (1 - b) + north * (1 - a)
}

function cubic(a: number, b: number, c: number, d: number, t: number) {
    const value = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
    return clamp(value, Math.min(b, c), Math.max(b, c))
}

function createCavernContour(width: number, depth: number, inside: (x: number, z: number) => boolean) {
    const padding = SHELL_MARGIN + 3
    const stride = depth + padding * 2
    const values = new Float32Array((width + padding * 2) * stride)
    for (let x = -padding; x < width + padding; x++) {
        for (let z = -padding; z < depth + padding; z++) {
            const floor = inside(x, z)
            let nearest = padding * padding
            for (let dx = -padding; dx <= padding; dx++) {
                const x2 = Math.max(0, Math.abs(dx) - 0.5) ** 2
                for (let dz = -padding; dz <= padding; dz++) {
                    const distance = x2 + Math.max(0, Math.abs(dz) - 0.5) ** 2
                    if (distance < nearest && inside(x + dx, z + dz) !== floor) nearest = distance
                }
            }
            values[(x + padding) * stride + z + padding] = Math.sqrt(nearest) * (floor ? -1 : 1)
        }
    }
    // Interpolate the signed distance before warping it, so outside corners never trace an individual tile.
    return (x: number, z: number) => {
        const ix = Math.floor(x), iz = Math.floor(z)
        const u = x - ix, v = z - iz
        const base = (ix + padding - 1) * stride + iz + padding - 1
        const row = (offset: number) => {
            const start = base + offset * stride
            return cubic(values[start], values[start + 1], values[start + 2], values[start + 3], v)
        }
        return cubic(row(0), row(1), row(2), row(3), u)
    }
}

function findVoidRegions(tiles: CavernLayout['tiles'], width: number, depth: number) {
    const visited = new Uint8Array(width * depth)
    const visit = (x: number, z: number, region: number[]) => {
        if (x < 0 || z < 0 || x >= width || z >= depth || tiles[x][z] !== 'VOID') return
        const key = x * depth + z
        if (!visited[key]) {
            visited[key] = 1
            region.push(key)
        }
    }
    const flood = (region: number[]) => {
        for (let i = 0; i < region.length; i++) {
            const x = Math.floor(region[i] / depth), z = region[i] % depth
            visit(x - 1, z, region)
            visit(x + 1, z, region)
            visit(x, z - 1, region)
            visit(x, z + 1, region)
        }
    }
    const boundary: number[] = []
    for (let x = 0; x < width; x++) {
        visit(x, 0, boundary)
        visit(x, depth - 1, boundary)
    }
    for (let z = 0; z < depth; z++) {
        visit(0, z, boundary)
        visit(width - 1, z, boundary)
    }
    flood(boundary)
    const exterior = visited.slice()
    const continuousWalls = exterior.slice()
    const pillars: number[][] = []
    for (let x = 0; x < width; x++) {
        for (let z = 0; z < depth; z++) {
            if (visited[x * depth + z] || tiles[x][z] !== 'VOID') continue
            const pillar: number[] = []
            visit(x, z, pillar)
            flood(pillar)
            // A rock mass separating routes can form a wall even when the floor wraps all the way around it.
            if (pillar.length >= 12) for (const key of pillar) continuousWalls[key] = 1
            pillars.push(pillar)
        }
    }
    return {exterior, continuousWalls, pillars}
}

function createForegroundWallProfile(tiles: CavernLayout['tiles'], width: number, depth: number, continuousWalls: Uint8Array) {
    const radius = SHELL_MARGIN + 1
    const stride = depth + 2 * radius
    const reduction = new Float32Array((width + 2 * radius) * stride)
    const weights = new Float32Array(reduction.length)
    const directions = [[-1, 0], [0, -1], [1, 0], [0, 1]] as const
    for (let x = 0; x < width; x++) {
        for (let z = 0; z < depth; z++) {
            const level = tiles[x][z]
            if (typeof level !== 'number') continue
            for (const [dx, dz] of directions) {
                const wallX = x + dx, wallZ = z + dz
                const wall = tiles[wallX]?.[wallZ]
                if (wall !== undefined && (wall !== 'VOID' || !continuousWalls[wallX * depth + wallZ])) continue
                let amount = 0
                // Every gameplay camera looks in from negative X and Z. Follow the floor away from this edge.
                if (dx + dz < 0) {
                    let span = 1, previous = level
                    for (; span < 9; span++) {
                        const next = tiles[x - dx * span]?.[z - dz * span]
                        if (typeof next !== 'number' || Math.abs(next - previous) > 1) break
                        previous = next
                    }
                    amount = mix(0.16, 0.76, 1 - smooth((span - 3) / 6))
                }
                // Overlapping edge weights ease the height change around corners and across thin rock dividers.
                const edgeX = x + dx * 0.5, edgeZ = z + dz * 0.5
                for (let sx = x - radius; sx <= x + radius; sx++) {
                    for (let sz = z - radius; sz <= z + radius; sz++) {
                        const u = sx - edgeX, v = sz - edgeZ
                        if (u * dx + v * dz <= 0) continue
                        const weight = Math.max(0, 1 - (u * u + v * v) / (radius * radius)) ** 3
                        const index = (sx + radius) * stride + sz + radius
                        reduction[index] += amount * weight
                        weights[index] += weight
                    }
                }
            }
        }
    }
    for (let i = 0; i < reduction.length; i++) {
        if (weights[i]) reduction[i] /= weights[i]
    }
    return (x: number, z: number) => {
        const ix = Math.floor(x), iz = Math.floor(z)
        const index = (ix + radius) * stride + iz + radius
        const u = x - ix, v = z - iz
        return mix(mix(reduction[index], reduction[index + 1], v),
            mix(reduction[index + stride], reduction[index + stride + 1], v), u)
    }
}

const slabOutline = [
    [-0.91, -0.52], [-0.43, -1.04], [0.46, -0.87], [0.96, -0.31],
    [0.72, 0.66], [0.04, 0.94], [-0.72, 0.68],
] as const

function appendRockSlab(
    positions: number[], indices: number[], surface: number[],
    x: number, y: number, z: number, width: number, depth: number, height: number,
    yaw: number, seed: number, relief: number, damp: number, ice: number,
) {
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    const lean = mix(-0.71, 0.71, cavernRandom(0, 501, seed))
    const slide = mix(-0.57, 0.59, cavernRandom(0, 508, seed))
    const taper = mix(0.30, 0.54, cavernRandom(0, 511, seed))
    const highest = Math.floor(cavernRandom(0, 518, seed) * slabOutline.length)
    const rings = [0, 1, 2, 3].map(ring => slabOutline.map(([u, v], side) => {
        const face = cavernRandom(side, 527, seed)
        const foot = cavernRandom(side, 531, seed)
        const flake = cavernRandom(side, 535, seed)
        const crest = (slabOutline.length + side - highest) % slabOutline.length
        const level = mix([-0.09, mix(0.16, 0.41, face), mix(0.53, 0.70, flake),
            crest < 3 ? mix(0.94, 1.02, foot) : mix(0.78, 0.91, foot)][ring],
        [-0.09, 0.31, 0.67, 0.96 + 0.065 * Math.cos(crest / slabOutline.length * Math.PI * 2)][ring], ice)
        const breadth = mix([0.91 + foot * 0.20, 0.76 + face * 0.27,
            mix(0.55, 0.87, flake), taper * mix(0.81, 1.23, foot)][ring], [1.01, 0.98, 0.76, 0.34][ring], ice)
        const chip = ring === 2 ? (flake - 0.5) * 0.26 * (1 - 0.84 * ice) : 0
        const angle = side / slabOutline.length * Math.PI * 2 - 2.64
        const px = (mix(u, Math.cos(angle), ice * 0.78) * (breadth + chip) + lean * level) * width
        const pz = (mix(v, Math.sin(angle), ice * 0.78) * (breadth - chip) + slide * level) * depth
        return [x + cos * px - sin * pz, y + level * height, z + sin * px + cos * pz]
    }))
    const vertex = (point: readonly number[]) => {
        const index = positions.length / 3
        positions.push(point[0], point[1], point[2])
        surface.push(0, damp, 2, (1 - smooth((point[1] - y) / 0.52)) * 0.78)
        return index
    }
    // Duplicate the face boundaries to preserve the normals of the fractured planes.
    for (let side = 0; side < slabOutline.length; side++) {
        const next = (side + 1) % slabOutline.length
        for (let ring = 0; ring < rings.length - 1; ring++) {
            const points = [rings[ring][side], rings[ring][next], rings[ring + 1][next], rings[ring + 1][side]]
            const [a, b, c, d] = points.map(vertex)
            const chip = cavernRandom(side, ring + 553, seed) - 0.5
            const raised = chip * Math.min(width, depth) * relief * mix(0.21, 0.04, ice)
            const rx = (points[0][0] + points[1][0]) * 0.5 - x, rz = (points[0][2] + points[1][2]) * 0.5 - z
            const length = Math.hypot(rx, rz) || 1
            const middle = vertex([
                mix((points[0][0] + points[1][0]) * 0.5, (points[2][0] + points[3][0]) * 0.5, 0.43) + rx / length * raised,
                mix((points[0][1] + points[1][1]) * 0.5, (points[2][1] + points[3][1]) * 0.5, 0.43),
                mix((points[0][2] + points[1][2]) * 0.5, (points[2][2] + points[3][2]) * 0.5, 0.43) + rz / length * raised,
            ])
            indices.push(a, b, middle, b, c, middle, c, d, middle, d, a, middle)
        }
    }
    const top = rings[rings.length - 1].map(vertex)
    const base = rings[0].map(vertex)
    for (let i = 1; i < top.length - 1; i++) {
        indices.push(top[0], top[i], top[i + 1], base[0], base[i + 1], base[i])
    }
}

type CavernContour = ReturnType<typeof createCavernContour>
type TerraceEdge = {low: number; high: number; boundary: CavernContour; lowerSide: number}
type SpiderWebAnchor = {x: number; z: number; angle: number}
type PreparedCavern = {
    biomeAt: ReturnType<typeof prepareCavernBiomes>
    exterior: ReturnType<typeof findVoidRegions>['exterior']
    continuousWalls: Uint8Array
    pillars: ReturnType<typeof findVoidRegions>['pillars']
    isFloor: (x: number, z: number) => boolean
    contour: CavernContour
    foregroundWall: ReturnType<typeof createForegroundWallProfile>
    eastCliffs: (TerraceEdge | undefined)[]
    northCliffs: (TerraceEdge | undefined)[]
    hasCliffs: boolean
    shellBaseY: number
    waterLevels: Map<number, number>
    spiderWebAnchors: Map<string, SpiderWebAnchor>
}

function prepareSpiderWebAnchors({tiles, spiderSpawns, seed}: CavernLayout) {
    const anchors = new Map<string, SpiderWebAnchor>()
    const directions = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const
    for (const spawn of spiderSpawns ?? []) {
        const radius = Math.max(6, spawn.range + 5)
        const bySector = new Map<number, SpiderWebAnchor & {score: number}>()
        for (let x = Math.floor(spawn.x - radius); x <= Math.ceil(spawn.x + radius); x++) {
            for (let z = Math.floor(spawn.z - radius); z <= Math.ceil(spawn.z + radius); z++) {
                if (typeof tiles[x]?.[z] !== 'number') continue
                const dx = x - spawn.x, dz = z - spawn.z, distance = Math.hypot(dx, dz)
                if (distance < 2.5 || distance > radius) continue
                let wallX = 0, wallZ = 0
                for (const [ox, oz] of directions) if (typeof tiles[x + ox]?.[z + oz] !== 'number') {
                    wallX += ox
                    wallZ += oz
                }
                const wallLength = Math.hypot(wallX, wallZ)
                if (!wallLength) continue
                wallX /= wallLength
                wallZ /= wallLength
                const radialLength = Math.max(0.001, distance)
                const alignment = (wallX * dx + wallZ * dz) / radialLength
                if (alignment < 0.18) continue
                const angle = Math.atan2(dz, dx)
                const sector = (Math.floor((angle + Math.PI) / (Math.PI / 4)) + 8) % 8
                const score = alignment * 2 - Math.abs(distance - 4.5) * 0.16
                    + cavernRandom(x, z, seed + 1961) * 0.35
                if (score > (bySector.get(sector)?.score ?? -Infinity)) {
                    bySector.set(sector, {x, z, angle: Math.atan2(wallZ, wallX), score})
                }
            }
        }
        const selected = [...bySector.values()].sort((a, b) => b.score - a.score).slice(0, 6)
        for (const {x, z, angle} of selected) anchors.set(`${x}:${z}`, {x, z, angle})
    }
    return anchors
}

export function prepareRockyCavern(layout: CavernLayout) {
    const {tiles} = layout
    const width = tiles.length, depth = tiles[0]?.length ?? 0
    const {exterior, continuousWalls, pillars} = findVoidRegions(tiles, width, depth)
    const isFloor = (x: number, z: number) => typeof tiles[Math.round(x)]?.[Math.round(z)] === 'number'
    const contour = createCavernContour(width, depth, isFloor)
    const foregroundWall = createForegroundWallProfile(tiles, width, depth, continuousWalls)
    const terraceContours = new Map<number, CavernContour>()
    const terraceEdge = (a: number, b: CavernTile | undefined): TerraceEdge | undefined => {
        if (typeof b !== 'number' || Math.abs(b - a) < 2) return
        const low = Math.min(a, b), high = Math.max(a, b)
        let boundary = terraceContours.get(high)
        if (!boundary) {
            boundary = createCavernContour(width, depth, (x, z) => {
                const level = tiles[x]?.[z]
                return typeof level === 'number' && level >= high
            })
            terraceContours.set(high, boundary)
        }
        return {low, high, boundary, lowerSide: a < b ? -1 : 1}
    }
    const eastCliffs: (TerraceEdge | undefined)[] = new Array(width * depth)
    const northCliffs: (TerraceEdge | undefined)[] = new Array(width * depth)
    let minFloor = Infinity
    for (let x = 0; x < width; x++) {
        for (let z = 0; z < depth; z++) {
            const level = tiles[x][z]
            if (typeof level !== 'number') continue
            minFloor = Math.min(minFloor, level)
            eastCliffs[x * depth + z] = terraceEdge(level, tiles[x + 1]?.[z])
            northCliffs[x * depth + z] = terraceEdge(level, tiles[x][z + 1])
        }
    }
    const hasCliffs = terraceContours.size > 0
    const shellBaseY = (Number.isFinite(minFloor) ? minFloor : CAVERN_DEFAULT_HEIGHT) - SHELL_BASE_DEPTH
    const biomeAt = prepareCavernBiomes(layout.biomes, layout.seed)
    const waterLevels = getCavernWaterLevels(width, depth, (x, z) => tiles[x]?.[z])
    const spiderWebAnchors = prepareSpiderWebAnchors(layout)
    const prepared = {exterior, continuousWalls, pillars, isFloor, contour, foregroundWall, eastCliffs, northCliffs,
        hasCliffs, shellBaseY, biomeAt, waterLevels, spiderWebAnchors}
    return (detail: CavernDetail, bounds?: CavernBounds, bake = false) => buildCavernWindow(layout, prepared, detail, bounds, bake)
}

function buildCavernWindow({tiles, biomes, spiderSpawns, seed}: CavernLayout, prepared: PreparedCavern, detail: CavernDetail, bounds: CavernBounds | undefined, bake: boolean) {
    const width = tiles.length, depth = tiles[0]?.length ?? 0
    const {exterior, continuousWalls, pillars, isFloor, contour, foregroundWall, eastCliffs, northCliffs, hasCliffs,
        shellBaseY, biomeAt, waterLevels, spiderWebAnchors} = prepared
    const {subdivisions: previewSubdivisions, relief, rubble, mistLayers} = detailSettings[detail]
    const subdivisions = bake ? CAVERN_GAME_SUBDIVISIONS[detail] : previewSubdivisions
    const minX = Math.max(-SHELL_MARGIN, bounds?.minX ?? -SHELL_MARGIN)
    const minZ = Math.max(-SHELL_MARGIN, bounds?.minZ ?? -SHELL_MARGIN)
    const maxX = Math.min(width + SHELL_MARGIN, bounds?.maxX ?? width + SHELL_MARGIN)
    const maxZ = Math.min(depth + SHELL_MARGIN, bounds?.maxZ ?? depth + SHELL_MARGIN)
    const field = (x: number, z: number) => {
        if (x < -SHELL_MARGIN - 0.5 || z < -SHELL_MARGIN - 0.5
            || x > width + SHELL_MARGIN - 0.5 || z > depth + SHELL_MARGIN - 0.5) return
        const tileX = Math.round(x), tileZ = Math.round(z)
        const landform = cavernNoise(x * 0.42, z * 0.43, seed) - 0.5
        const bend = cavernNoise(x * 0.27 - z * 0.19, z * 0.29, seed + 4) - 0.5
        const fractureOffset = cavernNoise(x * 1.13 + z * 0.53, z * 0.76, seed + 30) - 0.5
        const lateral = cavernNoise(z * 1.07 - x * 0.24, x * 0.82, seed + 302) - 0.5
        const warpedX = x + landform * 1.34 + fractureOffset * 0.46
        const warpedZ = z + bend * 1.47 + lateral * 0.44
        const signedDistance = contour(warpedX, warpedZ)
        if (signedDistance > SHELL_WIDTH) return
        const distance = Math.max(0, signedDistance)
        const edge = Math.max(0, -signedDistance)
        let nearestFloor = Infinity
        let closestHeight = shellBaseY + SHELL_BASE_DEPTH, heightSum = 0, heightWeight = 0
        let cliffDistance2 = Infinity
        let cliff: TerraceEdge | undefined
        let sinkWeight = 0, wallWeight = 0, exteriorWeight = 0, continuousWallWeight = 0
        let waterWeight = 0, waterLevelSum = 0
        const reach = SHELL_MARGIN + 1
        for (let tx = tileX - reach; tx <= tileX + reach; tx++) {
            const dx = x - tx
            const column = tiles[tx]
            for (let tz = tileZ - reach; tz <= tileZ + reach; tz++) {
                const dz = z - tz
                const entry = column?.[tz]
                const centerDistance2 = dx * dx + dz * dz
                if (typeof entry === 'number') {
                    if (centerDistance2 < nearestFloor) {
                        nearestFloor = centerDistance2
                        closestHeight = entry
                    }
                    const weight = Math.max(0, 1 - centerDistance2 / 9) ** 2
                    heightSum += entry * weight
                    heightWeight += weight
                    if (hasCliffs) {
                        const key = tx * depth + tz
                        if (eastCliffs[key]) {
                            const distance2 = (dx - 0.5) ** 2 + Math.max(0, Math.abs(dz) - 0.5) ** 2
                            if (distance2 < cliffDistance2) {
                                cliffDistance2 = distance2
                                cliff = eastCliffs[key]
                            }
                        }
                        if (northCliffs[key]) {
                            const distance2 = (dz - 0.5) ** 2 + Math.max(0, Math.abs(dx) - 0.5) ** 2
                            if (distance2 < cliffDistance2) {
                                cliffDistance2 = distance2
                                cliff = northCliffs[key]
                            }
                        }
                    }
                } else {
                    const weight = Math.max(0, 1 - ((warpedX - tx) ** 2 + (warpedZ - tz) ** 2) / 4.6) ** 2
                    if (entry === 'WATER') {
                        sinkWeight += weight
                        waterWeight += weight
                        waterLevelSum += waterLevels.get(tx * depth + tz)! * weight
                    } else if (entry === 'DEPTHS') sinkWeight += weight
                    else {
                        wallWeight += weight
                        if (entry === undefined || exterior[tx * depth + tz]) exteriorWeight += weight
                        if (entry === undefined || continuousWalls[tx * depth + tz]) continuousWallWeight += weight
                    }
                }
            }
        }
        // A compact kernel blends nearby elevations while retaining the nearest lip deep in a wall or pit.
        let floor = heightWeight > 0 ? heightSum / heightWeight : closestHeight
        const pit = sinkWeight > 0 ? smooth(sinkWeight / (sinkWeight + wallWeight)) : 0
        const outerWall = wallWeight > 0 ? exteriorWeight / wallWeight : 0
        const strike = x * 0.48 + z * 0.71 + bend * 0.8
        const dip = z * 0.43 - x * 0.62 + landform * 0.54
        const bedrock = rockPlane(strike * 0.57, dip * 0.67, seed + 193)
        const fault = rockPlane(strike * 1.26 + distance * 0.31, dip * 0.39, seed + 28)
        const crossFault = rockPlane(dip * 1.37 - distance * 0.26, strike * 0.53, seed + 98)
        const biomes = biomeAt(x, z)
        const dark = (biomes & 255) / 255, ice = (biomes >>> 8) / 255
        const ruggedness = 1 + (cavernBiomes[1].wallRuggedness - 1) * dark + (cavernBiomes[2].wallRuggedness - 1) * ice
        const dropRuggedness = (cavernBiomes[0].dropRuggedness * (1 - dark - ice)
            + cavernBiomes[1].dropRuggedness * dark + cavernBiomes[2].dropRuggedness * ice) * relief
        const fracturedDrop = dropRuggedness > 0 && (cliffDistance2 < 3.24 || (pit > 0 && edge < 0.85 && distance < 2.2))
        // Piecewise planar noise gives the ridges changes of slope without steps in the surface.
        const blockSize = fracturedDrop ? rockPlane(strike * 1.53 + dip * 0.29, dip * 1.49, seed + 791) : 0.5
        const shard = fracturedDrop ? rockPlane(dip * 2.35 + strike * 0.16, strike * 1.71 - dip * 0.40, seed + 803) : 0.5
        let terraceFoot = 0
        let terraceFace = 0
        if (cliff && cliffDistance2 < 3.24) {
            // Project the risers onto a warped contour so a diagonal bank does not repeat the tile staircase.
            const u = x + landform * 1.02 + (fault - 0.5) * 0.63
            const v = z + bend * 1.12 + (crossFault - 0.5) * 0.57
            const contourRim = -cliff.boundary(u, v)
            const rim = contourRim + (1 - smooth(Math.abs(contourRim) / 1.18)) * dropRuggedness
                * ((blockSize - 0.5) * 0.91 + (shard - 0.5) * 0.46)
            const bedding = rockPlane(strike * 0.77 + dip * 0.23, dip * 0.46, seed + 701)
            const slip = rockPlane(dip * 0.84, strike * 0.57 - dip * 0.13, seed + 717)
            const block = smooth((bedding - 0.21) / 0.63)
            const toe = mix(0.09, 0.32, slip)
            const ledge = mix(0.42, 0.88, mix(block, blockSize, dropRuggedness * 0.76))
            const middleRiser = mix(-0.46, -0.06, bedrock)
            const topRiser = mix(-0.02, 0.41, slip)
            const riserWidth = 1 - dropRuggedness * 0.68
            const shelves = clamp((rim + mix(0.67, 1.12, crossFault)) / mix(0.37, 0.64, fault)) * toe
                + clamp((rim - middleRiser) / (mix(0.16, 0.31, slip) * riserWidth)) * (ledge - toe)
                + clamp((rim - topRiser) / (mix(0.16, 0.38, bedding) * riserWidth)) * (1 - ledge)
            const brokenFace = clamp((rim + mix(0.42, 0.66, crossFault)) / (mix(0.44, 0.77, bedrock) * riserWidth))
            const profile = mix(brokenFace, shelves, mix(smooth((slip - 0.19) / 0.52), 0.86, dropRuggedness))
            const influence = 1 - smooth((Math.sqrt(cliffDistance2) - 0.67) / 1.13)
            floor = mix(floor, mix(cliff.low, cliff.high, profile), influence)
            terraceFoot = influence * (1 - smooth(Math.abs(rim + 0.82) / 1.01))
            terraceFace = influence * (1 - smooth(Math.abs(rim + 0.13) / 0.72))
        }
        const seam = clamp(1 - Math.abs(fault - 0.48) * 5.4)
        const split = clamp(1 - Math.abs(crossFault - 0.46) * 4.8)
        const chips = cavernNoise(strike * 3.5 + dip * 0.43, dip * 3.25, seed + 87) - 0.5
        const bank = smooth((distance - 0.12) / 0.80)
        const face = distance / mix(0.95, 1.78, bedrock)
        const shelf = clamp(face / mix(0.27, 0.40, fault)) * 0.24
            + clamp((face - mix(0.32, 0.49, bedrock)) / 0.21) * 0.49
            + clamp((face - mix(0.67, 0.81, crossFault)) / 0.25) * 0.27
        const slope = mix(clamp(face) * smooth(face / 0.15), shelf, clamp(mix(0.63, 0.97, crossFault) * ruggedness))
        const profiledSlope = ice > 0 ? mix(slope, smooth(face * 0.84 + face * 0.22 * bedrock), ice * 0.68) : slope
        const wallReduction = distance > 0.12 && continuousWallWeight > 0
            ? foregroundWall(warpedX, warpedZ) * continuousWallWeight / wallWeight : 0
        const rise = (3.63 + 2.8 * (bedrock - 0.5) + 1.90 * landform + 1.1 * bend)
            * (profiledSlope * 0.82 + smooth(distance / 3.15) * 0.18) * (1 - wallReduction * bank)
        const slumpField = cavernNoise(strike * 0.93 - dip * 0.29, dip * 0.71, seed + 388)
        const slump = smooth((slumpField - 0.39) / 0.44)
        const shelfDepth = mix(0.16, 0.64, crossFault)
        const highBank = pit * smooth((floor - 1.02) / 0.79)
        const parting = rockPlane(strike * 0.63 - dip * 0.14, dip * 0.53, seed + 779)
        const rockStep = clamp((distance - mix(0.04, 0.39, fault)) / mix(0.18, 0.54, crossFault))
        let drop = mix(smooth((distance - shelfDepth * bedrock) / mix(1.18, 0.57, slump)),
            clamp((distance - mix(0.22, 0.76, parting)) / mix(0.42, 0.89, fault)), clamp(highBank * ruggedness))
        let ledge = mix(smooth(distance / 0.52) * mix(0.12, 0.35, bedrock),
            rockStep * mix(0.035, 0.39, parting), highBank)
        if (fracturedDrop && pit > 0) {
            // Hold the upper shelf until a narrow fracture, then break again lower on the face.
            const lip = Math.max(0.09, mix(0.13, 0.55, blockSize) + (shard - 0.5) * 0.22)
            const upperRiser = clamp((distance - lip) / mix(0.10, 0.22, shard))
            const lowerRiser = clamp((distance - lip - mix(0.32, 0.64, fault)) / mix(0.16, 0.36, blockSize))
            const fracture = dropRuggedness * pit * (1 - smooth((distance - 1.38) / 0.76))
            drop = mix(drop, mix(upperRiser, lowerRiser, mix(0.18, 0.36, blockSize)), fracture)
            ledge = mix(ledge, upperRiser * mix(0.08, 0.27, bedrock), fracture)
        }
        const fall = (4.02 + landform * 1.26 + bend * 0.82)
            * (drop * (0.80 - bedrock * 0.20) + ledge + smooth(distance / 2.78) * 0.12)
        const rim = 1 - smooth(Math.abs(signedDistance + 0.12) / mix(0.64, 1.63, slump))
        const brokenRim = pit * rim * (fractureOffset * 0.65 + lateral * 0.43
            + Math.max(0, bedrock - 0.48) * 0.91 - slump * 0.98) * (1 - dropRuggedness * 0.78)
        const chippedRim = highBank * (1 - smooth(Math.abs(signedDistance - 0.07) / 0.63))
            * ((parting - 0.55) * 0.69 + (fault - 0.5) * 0.34)
        const exposedDrop = mix(terraceFace, clamp(1 - Math.abs(signedDistance - 0.18) / 0.80), pit)
        const fracturedLip = fracturedDrop ? exposedDrop * dropRuggedness
            * ((blockSize - 0.5) * 0.84 + (shard - 0.5) * 0.60 - clamp(1 - Math.abs(shard - 0.43) * 5.2) * 0.29) : 0
        const crags = fractureOffset * 0.67 + chips * 0.35
            - seam * mix(0.20, 0.91, bedrock) - split * smooth((fault - 0.36) / 0.48) * 0.45
        const floorRelief = landform * 0.18 + bend * 0.11
        let y = floor + floorRelief + mix(rise, -fall, pit) + (brokenRim + chippedRim) * ruggedness + fracturedLip
            + relief * ruggedness * (bank * crags + terraceFace * (fractureOffset * 0.56 + chips * 0.19 - seam * 0.25 - split * 0.11))
        let shoreDamp = 0
        if (waterWeight > 0) {
            // A high bank must drop to the same basin as the lowest shore of this pool.
            const waterLevel = waterLevelSum / waterWeight
            const bed = waterLevel - 1.15
            const basin = smooth(distance / 0.64) * smooth(waterWeight / sinkWeight)
            y = mix(y, Math.min(y, bed), basin)
            const band = mix(0.61, 0.92, bedrock)
            shoreDamp = 1.70 * smooth(waterWeight / 0.48) * (1 - smooth((y - waterLevel - 0.07) / band))
        }
        const darkness = Math.max(smooth((distance - 1.13) / 1.78) * mix(outerWall, 1, pit),
            smooth((distance - 2.65) / 0.43))
        const damp = smooth((cavernNoise(x * 0.49, z * 0.46, seed + 167) - 0.49) / 0.26)
            * Math.max(1 - smooth(edge / 1.9), pit * 0.64)
        const wallFoot = (1 - smooth(edge / 1.47)) * (1 - smooth(distance / 0.55)) * (1 - pit)
        const talus = Math.max(wallFoot, terraceFoot)
        const contact = wallFoot * 0.84 + terraceFoot * 0.48 + bank * seam * relief * 0.33
        return {y, floor, darkness, damp, shoreDamp, contact, pit, distance, edge, talus, terraceFoot, wallReduction}
    }

    const positions: number[] = [], surface: number[] = [], indices: number[] = []
    const mistPositions: number[] = [], mistUvs: number[] = [], mistIndices: number[] = []
    const rockRecipe: number[] = [], mistRecipe: number[] = []
    const slabFootprints: {x: number, z: number, cos: number, sin: number, w: number, d: number}[] = []
    let ownsDecoration = true
    const slab = (x: number, y: number, z: number, w: number, d: number, height: number, yaw: number, salt: number, damp: number) => {
        if (ownsDecoration) {
            const ice = (biomeAt(x, z, y) >>> 8) / 255
            appendRockSlab(positions, indices, surface, x, y, z, w, d, height * mix(1, 0.90, ice), yaw, seed + salt, relief, damp, ice)
        }
        slabFootprints.push({x, z, cos: Math.cos(yaw), sin: Math.sin(yaw), w: w + 0.12, d: d + 0.12})
    }
    const wallNormalAngle = (x: number, z: number) => Math.atan2(
        contour(x, z + 0.34) - contour(x, z - 0.34),
        contour(x + 0.34, z) - contour(x - 0.34, z),
    )
    const addTerraceSlab = (x: number, z: number, cliff: TerraceEdge, east: boolean) => {
        const axis = east ? 0 : 1
        const patch = rockPlane(x * 0.28 + z * 0.11, z * 0.32 - x * 0.09, seed + 721)
        if (cavernRandom(x, z, seed + 734 + axis) > mix(0.03, 0.57, patch) * rubble) return
        const size = cavernRandom(x, z, seed + 739 + axis)
        const drift = (cavernRandom(x, z, seed + 751 + axis) - 0.5) * 0.81
        const offset = 0.5 + cliff.lowerSide * mix(0.27, 0.52, size)
        const tx = x + (east ? offset : drift), tz = z + (east ? drift : offset)
        if (tiles[Math.round(tx)]?.[Math.round(tz)] !== cliff.low) return
        const base = field(tx, tz)
        const rise = cliff.high - cliff.low
        if (!base || base.pit > 0.27 || base.y > cliff.low + rise * 0.48) return
        const y = base.y - mix(0.16, 0.38, size)
        const crest = cliff.low + rise * mix(0.43, 0.88, size)
        slab(tx, y, tz, mix(0.24, 0.46, size), mix(0.38, 0.72, patch),
            Math.max(0.35, crest - y), axis * Math.PI * 0.5 + (size - 0.5) * 0.65,
            (x * depth + z) * 2 + axis + 1871, base.damp * 0.65)
    }
    const row = Math.max(0, maxZ - minZ) * subdivisions + 1
    const columns = Math.max(0, maxX - minX) * subdivisions + 1
    const vertices = new Int32Array(columns * row).fill(-2)
    const heights = bake ? new Float32Array(vertices.length).fill(NaN) : undefined
    const walkable = bake ? new Uint8Array(vertices.length) : undefined
    const edgeNormals: number[] = []
    const hasFloorClearance = (x: number, z: number) => isFloor(x - 0.11, z) && isFloor(x + 0.11, z)
        && isFloor(x, z - 0.11) && isFloor(x, z + 0.11)
    const vertex = (gx: number, gz: number) => {
        const key = gx * row + gz
        if (vertices[key] !== -2) return vertices[key]
        const x = gx / subdivisions + minX - 0.5, z = gz / subdivisions + minZ - 0.5
        const sample = field(x, z)
        if (!sample) return vertices[key] = -1
        const index = positions.length / 3
        positions.push(x, sample.y, z)
        surface.push(sample.darkness, Math.max(sample.damp, sample.shoreDamp), 0, sample.contact)
        if (heights && walkable) {
            heights[key] = sample.y
            walkable[key] = Number(sample.distance <= 0.08 && hasFloorClearance(x, z))
            if (gx === 0 || gz === 0 || gx === columns - 1 || gz === row - 1) {
                // Both chunks use the same field on either side of their common edge.
                const d = 1 / subdivisions
                const nx = (field(x - d, z)?.y ?? sample.y) - (field(x + d, z)?.y ?? sample.y)
                const nz = (field(x, z - d)?.y ?? sample.y) - (field(x, z + d)?.y ?? sample.y)
                const length = Math.hypot(nx, 2 * d, nz)
                edgeNormals.push(index * 3, nx / length, 2 * d / length, nz / length)
            }
        }
        return vertices[key] = index
    }
    const cellRow = row - 1, cellColumns = columns - 1
    const faces = new Uint8Array(cellRow * cellColumns)
    const faceMask = (a: boolean, b: boolean, c: boolean, d: boolean, odd: boolean) =>
        Number(a && b && (odd ? c : d)) | (Number(c && d && (odd ? b : a)) << 1)
    const addRubble = (x: number, y: number, z: number, radius: number, height: number, salt: number) => {
        if (bake) rockRecipe.push(x, y, z, radius, height, salt, biomeAt(x, z, y))
        else appendLooseCavernRock(positions, indices, surface, seed, x, y, z, radius, height, salt)
    }
    const addMist = (x: number, y: number, z: number, radius: number, levels: number) => {
        if (bake) mistRecipe.push(x, y, z, radius, levels)
        else appendCavernMist(mistPositions, mistIndices, mistUvs, x, y, z, radius, levels)
    }
    const addWeb = (x: number, y: number, z: number, scale: number, yaw: number, spiderBoost: number) => {
        const angle = ((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
        if (bake) mistRecipe.push(x, y, z, scale,
            -CAVERN_WEB_RECIPE_YAW_OFFSET - angle - spiderBoost * Math.PI * 2)
    }
    const spiderInfluenceAt = (x: number, z: number) => {
        let influence = 0
        for (const spawn of spiderSpawns ?? []) {
            const radius = 10 + spawn.range * 3
            const proximity = Math.max(0, 1 - Math.hypot(x - spawn.x, z - spawn.z) / radius)
            influence = Math.max(influence, proximity * Math.min(2, 0.65 + spawn.count * 0.28))
        }
        return influence
    }
    const ownsTile = (x: number, z: number) => x >= minX && x < maxX && z >= minZ && z < maxZ
    const decorationMargin = bake ? 3 : 0
    for (let x = minX - decorationMargin; x < maxX + decorationMargin; x++) {
        for (let z = minZ - decorationMargin; z < maxZ + decorationMargin; z++) {
            ownsDecoration = ownsTile(x, z)
            const center = field(x, z)
            if (ownsDecoration) {
                for (let dx = 0; dx < subdivisions; dx++) {
                    for (let dz = 0; dz < subdivisions; dz++) {
                        const gx = (x - minX) * subdivisions + dx, gz = (z - minZ) * subdivisions + dz
                        const a = vertex(gx, gz), b = vertex(gx + 1, gz)
                        const c = vertex(gx, gz + 1), d = vertex(gx + 1, gz + 1)
                        const odd = (gx + gz) % 2 !== 0
                        const mask = faceMask(a >= 0, b >= 0, c >= 0, d >= 0, odd)
                        faces[gx * cellRow + gz] = mask
                        if (mask & 1) indices.push(a, b, odd ? c : d)
                        if (mask & 2) indices.push(odd ? b : a, d, c)
                    }
                }
            }
            if (!center) continue
            const chance = cavernRandom(x, z, seed + 91)
            if (isFloor(x, z)) {
                const east = eastCliffs[x * depth + z], north = northCliffs[x * depth + z]
                if (east) addTerraceSlab(x, z, east, true)
                if (north) addTerraceSlab(x, z, north, false)
            }
            const deposit = rockPlane((x + z * 0.57) * 0.34, (z - x * 0.48) * 0.39, seed + 271)
            const collection = center.talus > 0.18
            const atTerrace = center.terraceFoot > 0.24
            const scatter = 0.072 + center.talus * mix(0.31, 0.88, deposit) + center.terraceFoot * 0.57
            const spiderInfluence = spiderInfluenceAt(x, z)
            const webChance = spiderInfluence > 0
                ? Math.min(0.80, 0.38 + spiderInfluence * 0.35)
                : 0.34
            const locallySeparated = chance <= cavernRandom(x - 1, z, seed + 91)
                && chance <= cavernRandom(x + 1, z, seed + 91)
                && chance <= cavernRandom(x, z - 1, seed + 91)
                && chance <= cavernRandom(x, z + 1, seed + 91)
            const webClusterAnchor = chance < webChance && (locallySeparated
                || cavernRandom(x, z, seed + 1891) < (spiderInfluence > 0 ? 0.48 : 0.32))
            const forcedSpiderWeb = spiderWebAnchors.get(`${x}:${z}`)
            const naturalWeb = center.damp < 0.28 && center.distance < 0.10
                && center.edge > 0.06 && center.edge < 0.72 && webClusterAnchor
            if (ownsDecoration && biomes?.[x]?.[z] !== 2 && isFloor(x, z) && (forcedSpiderWeb || naturalWeb)) {
                const sizeRoll = cavernRandom(x, z, seed + 1840)
                let sizeClass = sizeRoll < 0.70 ? mix(0.36, 0.58, cavernRandom(x, z, seed + 1841))
                    : sizeRoll < 0.92 ? mix(0.62, 0.82, cavernRandom(x, z, seed + 1842))
                        : mix(0.90, 1.02, cavernRandom(x, z, seed + 1843))
                if (spiderInfluence > 0.40) sizeClass = Math.max(sizeClass,
                    mix(0.72, 0.90, cavernRandom(x, z, seed + 1844)))
                else if (spiderInfluence > 0) sizeClass = Math.max(sizeClass, 0.52)
                addWeb(x, center.y + 0.04, z, 0.7 * sizeClass, forcedSpiderWeb?.angle ?? wallNormalAngle(x, z),
                    Math.min(2, Math.floor(spiderInfluence * 2 + 0.3)))
            }
            if (ownsDecoration && isFloor(x, z) && chance < rubble * scatter) {
                const count = collection ? Math.round(1 + rubble * (2.0 + deposit * 3.5)) : 1
                const largest = atTerrace ? 0.56 : collection ? 0.47 : 0.30
                const secondary = atTerrace ? 0.32 : 0.24
                const smallest = collection ? 0.20 : 0.10
                for (let i = 0; i < count; i++) {
                    const tx = x + (cavernRandom(x, z, seed + i * 7) - 0.5) * (i === 0 ? 0.72 : 1.23)
                    const tz = z + (cavernRandom(x, z, seed + i * 7 + 1) - 0.5) * (i === 0 ? 0.72 : 1.23)
                    if (!isFloor(tx, tz)) continue
                    const sample = field(tx, tz)
                    if (!sample || sample.distance > 0.16 || sample.pit > 0.82) continue
                    const size = cavernRandom(x, z, seed + i * 7 + 2)
                    const radius = i === 0 ? mix(smallest, largest, size)
                        : mix(0.047, i === 1 ? secondary : 0.145, size)
                    const height = radius * mix(0.37, i === 0 ? 1.05 : 0.77, cavernRandom(x, z, seed + i * 7 + 3))
                    addRubble(tx, sample.y - radius * 0.13, tz, radius, height, (x * depth + z) * 13 + i)
                }
            }
            if (ownsDecoration && center.pit < 0.09 && center.distance < 0.22 && center.edge < 0.66
                && chance < rubble * 0.095 && cavernRandom(x, z, seed + 29) > 0.4) {
                const size = cavernRandom(x, z, seed + 19)
                appendLooseCavernRock(positions, indices, surface, seed, x, center.y - 0.13, z, 0.23 + size * 0.25, 0.54 + size * 1.52, x * depth + z + 287)
            }
            if (tiles[x]?.[z] === 'VOID' && exterior[x * depth + z] && center.pit < 0.2
                && center.distance > 0.21 && center.distance < 1.24 && chance < 0.29 * rubble) {
                const angle = wallNormalAngle(x, z)
                const size = cavernRandom(x, z, seed + 462)
                const heightScale = 1 - center.wallReduction
                slab(x - Math.cos(angle) * 0.24, center.floor - 0.10, z - Math.sin(angle) * 0.24,
                    0.47 + size * 0.62, 0.58 + size * 0.63,
                    Math.max(1.38 * heightScale, center.y - center.floor + (0.41 + size * 1.05) * heightScale),
                    angle + (size - 0.5) * 0.74, x * depth + z + 487, center.damp * 0.78)
            }
            if (tiles[x]?.[z] === 'DEPTHS' && center.floor > 1.29 && center.pit > 0.77
                && center.distance > 0.31 && center.distance < 1.47 && chance < 0.34 * rubble) {
                const size = cavernRandom(x, z, seed + 793)
                const y = center.y - 0.29
                const crest = center.floor - mix(0.08, 0.93, size)
                if (crest - y > 0.43) {
                    slab(x, y, z, mix(0.35, 0.62, size), mix(0.53, 0.79, cavernRandom(x, z, seed + 797)),
                        Math.min(2.1, crest - y), wallNormalAngle(x, z) + (size - 0.5) * 0.91,
                        x * depth + z + 2753, center.damp * 0.88)
                }
            }
            if (ownsDecoration && tiles[x]?.[z] !== 'WATER' && center.pit > 0.79 && center.distance >= 0.75
                && chance < (detail === 'LOW' ? 0.13 : 0.34)) {
                addMist(x, Math.min(center.floor - 0.92, center.y + 1.04), z, 1.24 + chance * 3.6, mistLayers)
            } else if (ownsDecoration && mistLayers === 3 && center.distance < 0.35 && center.edge < 0.85 && center.damp > 0.79 && chance < 0.14) {
                addMist(x, center.y + 0.14, z, 0.96 + chance * 3, 2)
            }
        }
    }
    for (const component of pillars) {
        if (bounds && !component.some(key => {
            const x = Math.floor(key / depth), z = key % depth
            return x >= minX - 3 && x < maxX + 3 && z >= minZ - 3 && z < maxZ + 3
        })) continue
        const rocks = component.flatMap(key => {
            const x = Math.floor(key / depth), z = key % depth
            const sample = field(x, z)
            if (!sample || sample.pit > 0.48) return []
            const order = sample.distance + cavernRandom(x, z, seed + 270) * 0.58
            return [{x, z, sample, key, order}]
        }).sort((a, b) => b.order - a.order)
        const center = rocks.shift()
        if (!center) continue
        const extent = Math.sqrt(component.length)
        const size = cavernRandom(center.x, center.z, seed + 551)
        const yaw = (size - 0.5) * Math.PI + 0.46
        const height = Math.min(5.4, 2.12 + extent * 0.60 + size * 0.92)
        const heightScale = continuousWalls[center.key] ? 1 - center.sample.wallReduction : 1
        ownsDecoration = ownsTile(center.x, center.z)
        slab(center.x, center.sample.floor - 0.20, center.z, Math.min(1.27, 0.48 + extent * 0.15),
            Math.min(1.58, 0.57 + extent * 0.19), height * heightScale, yaw, center.key + 995, center.sample.damp * 0.40)
        const placed = [center]
        const limit = Math.min(detail === 'LOW' ? 2 : 4, 1 + Math.floor(component.length / 3))
        for (const rock of rocks) {
            if (placed.length >= limit) break
            if (placed.some(other => Math.hypot(rock.x - other.x, rock.z - other.z) < 1.28)) continue
            const variation = cavernRandom(rock.x, rock.z, seed + 559)
            const heightScale = continuousWalls[rock.key] ? 1 - rock.sample.wallReduction : 1
            ownsDecoration = ownsTile(rock.x, rock.z)
            slab(rock.x, rock.sample.floor - 0.19, rock.z, 0.58 + variation * 0.36, 0.73 + variation * 0.32,
                Math.max(rock.sample.y - rock.sample.floor + 0.32 * heightScale, height * (0.30 + variation * 0.30) * heightScale),
                yaw + (variation - 0.5) * 0.78, rock.key + 1048, rock.sample.damp * 0.55)
            placed.push(rock)
        }
    }
    const isInsideSlab = (x: number, z: number, slab: typeof slabFootprints[number]) => {
        const dx = x - slab.x, dz = z - slab.z
        const u = (dx * slab.cos + dz * slab.sin) / slab.w
        const v = (dz * slab.cos - dx * slab.sin) / slab.d
        return u * u + v * v < 1
    }
    const startX = minX - 0.5, startZ = minZ - 0.5
    // Close only exposed triangle edges. Sample across the window border so adjacent chunks never get a wall between them.
    const outsideVertices = new Map<number, boolean>()
    const hasVertex = (gx: number, gz: number) => {
        if (gx >= 0 && gx < columns && gz >= 0 && gz < row) return vertices[gx * row + gz] >= 0
        const key = (gx + 1) * (row + 2) + gz + 1
        const cached = outsideVertices.get(key)
        if (cached !== undefined) return cached
        const exists = field(gx / subdivisions + startX, gz / subdivisions + startZ) !== undefined
        outsideVertices.set(key, exists)
        return exists
    }
    const facesAt = (gx: number, gz: number) => {
        if (gx >= 0 && gx < cellColumns && gz >= 0 && gz < cellRow) return faces[gx * cellRow + gz]
        return faceMask(hasVertex(gx, gz), hasVertex(gx + 1, gz), hasVertex(gx, gz + 1), hasVertex(gx + 1, gz + 1), (gx + gz) % 2 !== 0)
    }
    const sideVertices = new Map<number, number>()
    const wallVertex = (vertex: number) => {
        const existing = sideVertices.get(vertex)
        if (existing !== undefined) return existing
        const index = positions.length / 3, offset = vertex * 3
        const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2]
        // Separate normals keep the original rock surface and lighting intact at the rim.
        positions.push(x, y, z, x, shellBaseY, z)
        surface.push(1, 0, 2, 0, 1, 0, 2, 0)
        sideVertices.set(vertex, index)
        return index
    }
    const closeEdge = (a: number, b: number) => {
        const topA = wallVertex(a), topB = wallVertex(b)
        indices.push(topB, topA, topA + 1, topB, topA + 1, topB + 1)
    }
    for (let gx = 0; gx < cellColumns; gx++) for (let gz = 0; gz < cellRow; gz++) {
        const mask = faces[gx * cellRow + gz]
        if (!mask) continue
        const key = gx * row + gz
        const a = vertices[key], b = vertices[key + row], c = vertices[key + 1], d = vertices[key + row + 1]
        const odd = (gx + gz) % 2 !== 0
        const west = odd ? 1 : 2, east = odd ? 2 : 1
        if ((mask & 1) && !(facesAt(gx, gz - 1) & 2)) closeEdge(a, b)
        if ((mask & east) && !(facesAt(gx + 1, gz) & east)) closeEdge(b, d)
        if ((mask & 2) && !(facesAt(gx, gz + 1) & 1)) closeEdge(d, c)
        if ((mask & west) && !(facesAt(gx - 1, gz) & west)) closeEdge(c, a)
        if (mask === 1) closeEdge(odd ? b : d, odd ? c : a)
        if (mask === 2) closeEdge(odd ? c : a, odd ? b : d)
    }
    if (walkable) {
        for (const slab of slabFootprints) {
            const reach = Math.max(slab.w, slab.d)
            const x0 = Math.max(0, Math.ceil((slab.x - reach - startX) * subdivisions))
            const z0 = Math.max(0, Math.ceil((slab.z - reach - startZ) * subdivisions))
            const x1 = Math.min(columns - 1, Math.floor((slab.x + reach - startX) * subdivisions))
            const z1 = Math.min(row - 1, Math.floor((slab.z + reach - startZ) * subdivisions))
            for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
                const key = x * row + z
                if (walkable[key] && isInsideSlab(startX + x / subdivisions, startZ + z / subdivisions, slab)) walkable[key] = 0
            }
        }
    }
    const walkHeightAt = (x: number, z: number) => {
        if (!hasFloorClearance(x, z) || slabFootprints.some(slab => isInsideSlab(x, z, slab))) return
        const sample = field(x, z)
        if (sample && sample.distance <= 0.08) return sample.y
    }
    const grid: CavernGrid | undefined = heights && walkable ? {startX, startZ, row, columns, subdivisions, heights, walkable} : undefined
    const biomeWeights = biomes ? cavernBiomeVertices(positions, biomeAt) : new Uint8Array(0)
    return {positions, indices, surface, biomeWeights, mistPositions, mistUvs, mistIndices, edgeNormals, grid, rockRecipe, mistRecipe,
        heightAt: (x: number, z: number) => field(x, z)?.y, walkHeightAt}
}

export function buildRockyCavern(layout: CavernLayout, detail: CavernDetail) {
    return prepareRockyCavern(layout)(detail)
}
