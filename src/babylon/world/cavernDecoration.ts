import {prepareCavernFaces, sampleCavernGrid, type CavernDecorationRecipe, type CavernGrid} from './cavernChunks'
import {appendCavernWebCluster, type CavernWebPoint} from './cavernWebGeometry'

export const CAVERN_ROCK_RECIPE_SIZE = 7
export const CAVERN_MIST_RECIPE_SIZE = 5
export const CAVERN_MIST_BROAD_PROFILE = 4 // Added to the layer count in broad mist records.
// Store webs alongside mist in the five-float decoration record.
// Mist levels are positive; values at or below this offset encode a web yaw.
export const CAVERN_WEB_RECIPE_YAW_OFFSET = 10
// Each group stores its tile position, minimum slider level and exclusive index end.
export const CAVERN_WEB_GROUP_SIZE = 4
const WEB_LEVEL_STRIDE = 20 // Three ranges of 2π for strand density, with room for float rounding.
const NEST_WEB_OFFSET = 10 * WEB_LEVEL_STRIDE
const FULL_TURN = Math.PI * 2

export function encodeCavernWeb(yaw: number, boost: number, minLevel: number, nest = false) {
    const angle = ((yaw % FULL_TURN) + FULL_TURN) % FULL_TURN
    return -CAVERN_WEB_RECIPE_YAW_OFFSET - (nest ? NEST_WEB_OFFSET : 0)
        - (minLevel - 1) * WEB_LEVEL_STRIDE - boost * FULL_TURN - angle
}

export function cavernWebMinimumLevel(recipe: number) {
    return Math.floor(((-recipe - CAVERN_WEB_RECIPE_YAW_OFFSET) % NEST_WEB_OFFSET) / WEB_LEVEL_STRIDE) + 1
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t

export function cavernRandom(x: number, z: number, seed: number) {
    let bits = Math.imul(x + 107, 0x9e3779b1) ^ Math.imul(z + 53, 0x85ebca77) ^ Math.imul(seed, 0xc2b2ae3d)
    bits = Math.imul(bits ^ (bits >>> 16), 0x27d4eb2d)
    return ((bits ^ (bits >>> 15)) >>> 0) / 0x100000000
}

export function appendLooseCavernRock(positions: number[], indices: number[], surface: number[], seed: number, x: number, y: number, z: number,
    radius: number, height: number, salt: number, profile?: {sides: number; capWidth: number; lean: number}) {
    const sides = profile?.sides ?? 4 + Math.floor(cavernRandom(salt, 174, seed) * 3)
    const angle = cavernRandom(salt, 1, seed) * Math.PI * 2
    const lean = Math.min(height, radius * 2.2) * (profile?.lean ?? 1)
    const leanX = (cavernRandom(salt, 77, seed) - 0.5) * lean
    const leanZ = (cavernRandom(salt, 78, seed) - 0.5) * lean
    const capWidth = profile?.capWidth ?? mix(0.31, 0.71, cavernRandom(salt, 177, seed))
    const rings = [0, 1, 2].map(ring => Array.from({length: sides}, (_, i) => {
        const a = angle + (i + cavernRandom(salt, i, seed + 26) * 0.27) / sides * Math.PI * 2 + ring * 0.10
        const r = radius * [0.90, 1, capWidth][ring] * mix(0.65, 1.24, cavernRandom(salt, i, seed + 25))
        const py = [-0.08, 0.36, 0.88][ring] + (cavernRandom(salt + ring, i, seed + 51) - 0.5) * 0.32
        return [x + r * Math.cos(a) + ring * leanX * 0.5, y + height * py, z + r * Math.sin(a) + ring * leanZ * 0.5]
    }))
    const add = (point: number[], contact: number) => {
        const index = positions.length / 3
        positions.push(point[0], point[1], point[2])
        surface.push(0, 0, 1, contact)
        return index
    }
    for (let ring = 0; ring < 2; ring++) {
        for (let side = 0; side < sides; side++) {
            const next = (side + 1) % sides
            const a = add(rings[ring][side], ring === 0 ? 0.56 : 0)
            const b = add(rings[ring][next], ring === 0 ? 0.56 : 0)
            const c = add(rings[ring + 1][side], 0)
            const d = add(rings[ring + 1][next], 0)
            indices.push(a, b, c, b, d, c)
        }
    }
    const top = rings[2].map(point => add(point, 0))
    for (let i = 1; i < sides - 1; i++) indices.push(top[0], top[i], top[i + 1])
}

export function appendCavernMist(mistPositions: number[], mistIndices: number[], mistUvs: number[], mistOpacity: number[],
    x: number, y: number, z: number, radius: number, profile: number, seed: number) {
    const broad = profile >= CAVERN_MIST_BROAD_PROFILE
    const levels = broad ? profile - CAVERN_MIST_BROAD_PROFILE : profile
    const angle = broad ? cavernRandom(x, z, seed + 3013) * Math.PI : 0
    const length = broad ? radius * 2.45 : radius
    const width = broad ? radius * 1.5 : radius
    const ux = Math.cos(angle) * length, uz = Math.sin(angle) * length
    const vx = -Math.sin(angle) * width, vz = Math.cos(angle) * width
    for (let layer = 0; layer < levels; layer++) {
        const i = mistPositions.length / 3
        const cy = y + (broad ? 0.13 : 0.19) * layer
        const cx = x - (broad ? 0.26 : 0.13) * layer
        const cz = z + (broad ? 0.28 : 0.14) * layer
        mistPositions.push(cx - ux - vx, cy, cz - uz - vz, cx + ux - vx, cy, cz + uz - vz,
            cx - ux + vx, cy, cz - uz + vz, cx + ux + vx, cy, cz + uz + vz)
        mistUvs.push(0, 0, 1, 0, 0, 1, 1, 1)
        const opacity = broad ? 0.45 - 0.09 * layer : 0.80
        mistOpacity.push(opacity, opacity, opacity, opacity)
        mistIndices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2)
    }
}

export function buildCavernNormals(positions: number[], indices: number[], edgeNormals: number[] = []) {
    const normals = new Float32Array(positions.length)
    for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
        const ux = positions[a] - positions[b], uy = positions[a + 1] - positions[b + 1], uz = positions[a + 2] - positions[b + 2]
        const vx = positions[c] - positions[b], vy = positions[c + 1] - positions[b + 1], vz = positions[c + 2] - positions[b + 2]
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
        const length = Math.sqrt(x * x + y * y + z * z)
        if (length === 0) continue
        const nx = x / length, ny = y / length, nz = z / length
        normals[a] += nx; normals[a + 1] += ny; normals[a + 2] += nz
        normals[b] += nx; normals[b + 1] += ny; normals[b + 2] += nz
        normals[c] += nx; normals[c + 1] += ny; normals[c + 2] += nz
    }
    for (let i = 0; i < normals.length; i += 3) {
        const x = normals[i], y = normals[i + 1], z = normals[i + 2]
        const length = Math.sqrt(x * x + y * y + z * z)
        if (length === 0) continue
        normals[i] = x / length
        normals[i + 1] = y / length
        normals[i + 2] = z / length
    }
    for (let i = 0; i < edgeNormals.length; i += 4) {
        const index = edgeNormals[i]
        normals[index] = edgeNormals[i + 1]
        normals[index + 1] = edgeNormals[i + 2]
        normals[index + 2] = edgeNormals[i + 3]
    }
    return normals
}

export function buildCavernDecorations(recipe: CavernDecorationRecipe, x: number, z: number, grid?: CavernGrid) {
    const positions: number[] = [], indices: number[] = [], surface: number[] = []
    const weights: number[] = []
    const mistPositions: number[] = [], mistIndices: number[] = [], mistUvs: number[] = [], mistOpacity: number[] = []
    const webLines: CavernWebPoint[][] = []
    const webGroups: number[] = []
    // Cover the whole footprint of each short segment, including grid corners
    // a diagonal strand can clip between two non-walkable endpoints.
    const crossesFloor = (a: CavernWebPoint, b: CavernWebPoint) => {
        if (!grid) return true
        const {startX, startZ, subdivisions, row, walkable} = grid
        const x0 = Math.round((Math.min(a.x, b.x) - startX) * subdivisions)
        const x1 = Math.round((Math.max(a.x, b.x) - startX) * subdivisions)
        const z0 = Math.round((Math.min(a.z, b.z) - startZ) * subdivisions)
        const z1 = Math.round((Math.max(a.z, b.z) - startZ) * subdivisions)
        for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
            if (walkable[ix * row + iz]) return true
        }
        return false
    }
    let webIndexEnd = 0
    const {seed, rocks, mist} = recipe
    for (let i = 0; i < rocks.length; i += CAVERN_ROCK_RECIPE_SIZE) {
        const first = positions.length / 3
        appendLooseCavernRock(positions, indices, surface, seed, rocks[i], rocks[i + 1], rocks[i + 2], rocks[i + 3], rocks[i + 4], rocks[i + 5])
        const biome = rocks[i + 6]
        for (let vertex = first; vertex < positions.length / 3; vertex++) weights.push(biome & 255, (biome >>> 8) & 255, biome >>> 16)
    }
    for (let i = 0; i < mist.length; i += CAVERN_MIST_RECIPE_SIZE) {
        if (mist[i + 4] <= -CAVERN_WEB_RECIPE_YAW_OFFSET) {
            const minLevel = cavernWebMinimumLevel(mist[i + 4])
            const packed = -mist[i + 4] - CAVERN_WEB_RECIPE_YAW_OFFSET
            const encoded = packed % WEB_LEVEL_STRIDE
            const nest = packed >= NEST_WEB_OFFSET
            const boost = Math.floor(encoded / FULL_TURN + 1e-5)
            const yaw = encoded - boost * FULL_TURN
            const x = mist[i], z = mist[i + 2]
            const salt = Math.floor(cavernRandom(Math.round(x * 100), Math.round(z * 100), seed + 1919) * 0x7fffffff)
            const firstLine = webLines.length
            appendCavernWebCluster(webLines, (wx, wz) => sampleCavernGrid(grid, wx, wz), {
                x, y: mist[i + 1], z, scale: mist[i + 3], yaw,
                density: 1.35 + boost * 0.16, seed, salt, fixedScale: true, nest, crossesFloor,
            })
            if (firstLine === webLines.length) continue
            for (let line = firstLine; line < webLines.length; line++) webIndexEnd += (webLines[line].length - 1) * 2
            webGroups.push(x, z, minLevel, webIndexEnd)
        } else appendCavernMist(mistPositions, mistIndices, mistUvs, mistOpacity,
            mist[i], mist[i + 1], mist[i + 2], mist[i + 3], mist[i + 4], seed)
    }
    const webPositions = new Float32Array(webLines.reduce((total, line) => total + line.length * 3, 0))
    const webLineLengths = new Uint16Array(webLines.length)
    let webOffset = 0
    for (let i = 0; i < webLines.length; i++) {
        const line = webLines[i]
        webLineLengths[i] = line.length
        for (const point of line) {
            webPositions[webOffset++] = point.x
            webPositions[webOffset++] = point.y
            webPositions[webOffset++] = point.z
        }
    }
    return {
        rocks: {...prepareCavernFaces(positions, indices, x, z),
            normals: buildCavernNormals(positions, indices), surface: new Float32Array(surface), biomeWeights: new Uint8Array(weights)},
        mist: {...prepareCavernFaces(mistPositions, mistIndices, x, z), uvs: new Float32Array(mistUvs), opacity: new Float32Array(mistOpacity)},
        webs: {positions: webPositions, lineLengths: webLineLengths, groups: new Float32Array(webGroups)},
    }
}
