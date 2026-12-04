import {prepareCavernFaces, sampleCavernGrid, type CavernDecorationRecipe, type CavernGrid} from './cavernChunks'
import {appendCavernWebCluster, type CavernWebPoint} from './cavernWebGeometry'

export const CAVERN_ROCK_RECIPE_SIZE = 7
export const CAVERN_MIST_RECIPE_SIZE = 5
// Reuse the five-float decoration record so existing v6 cavern regions remain readable.
// Mist levels are positive; values at or below this offset encode a web yaw.
export const CAVERN_WEB_RECIPE_YAW_OFFSET = 10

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

export function appendCavernMist(mistPositions: number[], mistIndices: number[], mistUvs: number[], x: number, y: number, z: number, radius: number, levels: number) {
    for (let layer = 0; layer < levels; layer++) {
        const i = mistPositions.length / 3
        const cy = y + 0.19 * layer
        const cx = x - 0.13 * layer
        const cz = z + 0.14 * layer
        mistPositions.push(cx - radius, cy, cz - radius, cx + radius, cy, cz - radius,
            cx - radius, cy, cz + radius, cx + radius, cy, cz + radius)
        mistUvs.push(0, 0, 1, 0, 0, 1, 1, 1)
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
    const mistPositions: number[] = [], mistIndices: number[] = [], mistUvs: number[] = []
    const webLines: CavernWebPoint[][] = []
    const {seed, rocks, mist} = recipe
    for (let i = 0; i < rocks.length; i += CAVERN_ROCK_RECIPE_SIZE) {
        const first = positions.length / 3
        appendLooseCavernRock(positions, indices, surface, seed, rocks[i], rocks[i + 1], rocks[i + 2], rocks[i + 3], rocks[i + 4], rocks[i + 5])
        const biome = rocks[i + 6]
        for (let vertex = first; vertex < positions.length / 3; vertex++) weights.push(biome & 255, biome >>> 8)
    }
    for (let i = 0; i < mist.length; i += CAVERN_MIST_RECIPE_SIZE) {
        if (mist[i + 4] <= -CAVERN_WEB_RECIPE_YAW_OFFSET) {
            const encoded = -mist[i + 4] - CAVERN_WEB_RECIPE_YAW_OFFSET
            const boost = Math.floor(encoded / (Math.PI * 2) + 1e-5)
            const yaw = encoded - boost * Math.PI * 2
            appendCavernWebCluster(webLines, (wx, wz) => sampleCavernGrid(grid, wx, wz), {
                x: mist[i], y: mist[i + 1], z: mist[i + 2], scale: mist[i + 3], yaw,
                density: 1.35 + boost * 0.16, seed, salt: i / CAVERN_MIST_RECIPE_SIZE, fixedScale: true,
            })
        } else appendCavernMist(mistPositions, mistIndices, mistUvs, mist[i], mist[i + 1], mist[i + 2], mist[i + 3], mist[i + 4])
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
        mist: {...prepareCavernFaces(mistPositions, mistIndices, x, z), uvs: new Float32Array(mistUvs)},
        webs: {positions: webPositions, lineLengths: webLineLengths},
    }
}
