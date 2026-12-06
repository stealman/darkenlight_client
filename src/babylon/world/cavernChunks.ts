import type {CavernDetail, CavernLayout, CavernSpiderSpawn, CavernTile} from './rockyCavernSurface'
import type {CavernBiome} from './cavernBiomes'
import type {CavernRandomizationConfig} from './cavernRandomization'

export const CAVERN_CHUNK_SIZE = 32
export const CAVERN_FACE_RANGE_SIZE = 8
export const CAVERN_GAME_SUBDIVISIONS = {LOW: 3, MEDIUM: 4, HIGH: 6} as const
export const cavernChunkOrigin = (tile: number) => Math.floor(tile / CAVERN_CHUNK_SIZE) * CAVERN_CHUNK_SIZE
export const cavernChunkKey = (x: number, z: number) => `${x}:${z}`
export type CavernChunkPosition = {x: number; z: number}

export function getCavernLayout(width: number, depth: number, worldId: number, tileAt: (x: number, z: number) => CavernTile,
    biomeAt?: (x: number, z: number) => CavernBiome, spiderSpawns?: readonly CavernSpiderSpawn[], randomization?: CavernRandomizationConfig) {
    let minX = width, maxX = -1, minZ = depth, maxZ = -1
    let mixed = false
    for (let x = 0; x < width; x++) for (let z = 0; z < depth; z++) {
        const biome = biomeAt?.(x, z) ?? 0
        if (biome) mixed = true
        if (tileAt(x, z) === 'VOID' && !biome) continue
        minX = Math.min(minX, x)
        maxX = x
        minZ = Math.min(minZ, z)
        maxZ = Math.max(maxZ, z)
    }
    if (maxX < minX || maxZ < minZ) return {x: 0, z: 0, layout: {tiles: [], seed: 0} satisfies CavernLayout}
    const alignment = 32
    const x = Math.floor(minX / alignment) * alignment, z = Math.floor(minZ / alignment) * alignment
    const tiles = Array.from({length: maxX - x + 1}, (_, tx) =>
        Array.from({length: maxZ - z + 1}, (_, tz) => tileAt(x + tx, z + tz)))
    const biomes = mixed ? tiles.map((column, tx) => column.map((_, tz) => biomeAt!(x + tx, z + tz))) : undefined
    const localSpiderSpawns = spiderSpawns?.map(spawn => ({...spawn, x: spawn.x - x, z: spawn.z - z}))
    return {x, z, layout: {tiles, biomes, spiderSpawns: localSpiderSpawns, seed: 97035 + worldId * 7919,
        ...(randomization ? {randomization: {config: randomization, originX: x, originZ: z}} : {})} satisfies CavernLayout}
}

export type CavernGrid = {
    startX: number
    startZ: number
    row: number
    columns: number
    subdivisions: number
    heights: Float32Array
    walkable: Uint8Array
}

export type CavernChunk = {
    x: number
    z: number
    grid: CavernGrid
    rock: CavernRockMesh
    decorations: CavernDecorationRecipe
    shadow: {positions: Float32Array; indices: Uint16Array; y: number}
}

export type CavernFaceMesh = {positions: Float32Array; indices: Uint16Array | Uint32Array; ranges: Float32Array}
export type CavernRockMesh = CavernFaceMesh & {normals: Float32Array; surface: Float32Array; biomeWeights: Uint8Array}
export type CavernDecorationRecipe = {seed: number; rocks: Float32Array; mist: Float32Array}
export type CavernDecorations = {
    rocks: CavernRockMesh
    mist: CavernFaceMesh & {uvs: Float32Array; opacity: Float32Array}
    webs: {positions: Float32Array; lineLengths: Uint16Array; groups: Float32Array}
}

export function prepareCavernFaces(positions: number[], indices: number[], x: number, z: number, patchSize = CAVERN_CHUNK_SIZE / 2) {
    const half = CAVERN_CHUNK_SIZE / 2
    const subdivisions = half / patchSize
    const patchesPerQuadrant = subdivisions ** 2
    const patches: {faces: number[]; bounds: number[]}[] = new Array(4 * patchesPerQuadrant)
    const cell = (value: number, origin: number) => Math.min(subdivisions * 2 - 1, Math.max(0,
        Math.floor((value - origin + 0.5) / patchSize)))
    for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
        const u = cell((positions[a] + positions[b] + positions[c]) / 3, x)
        const v = cell((positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3, z)
        const quadrant = Number(u >= subdivisions) * 2 + Number(v >= subdivisions)
        const key = quadrant * patchesPerQuadrant + u % subdivisions * subdivisions + v % subdivisions
        const {faces, bounds} = patches[key] ??= {faces: [], bounds: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]}
        faces.push(indices[i], indices[i + 1], indices[i + 2])
        for (let axis = 0; axis < 3; axis++) {
            bounds[axis] = Math.min(bounds[axis], positions[a + axis], positions[b + axis], positions[c + axis])
            bounds[axis + 3] = Math.max(bounds[axis + 3], positions[a + axis], positions[b + axis], positions[c + axis])
        }
    }
    const IndexArray = positions.length / 3 <= 65536 ? Uint16Array : Uint32Array
    const sorted = new IndexArray(indices.length)
    const ranges: number[] = []
    let start = 0
    for (const patch of patches) {
        if (!patch) continue
        sorted.set(patch.faces, start)
        ranges.push(start, patch.faces.length, ...patch.bounds)
        start += patch.faces.length
    }
    return {positions: new Float32Array(positions), indices: sorted, ranges: new Float32Array(ranges)}
}

export type CavernWorkerRequest =
    | {type: 'bake'; layout: CavernLayout; detail: CavernDetail; x: number; z: number}
    | {type: 'prioritize'; x: number; z: number}

export type CavernWorkerResult =
    | {type: 'index'; chunks: CavernChunkPosition[]}
    | {type: 'chunk'; chunk: CavernChunk}
    | {type: 'complete'}

function cavernCellHeight(a: number, b: number, c: number, d: number, u: number, v: number, odd: boolean) {
    return odd
        ? u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d)
        : u >= v ? a + u * (b - a) + v * (d - b) : a + v * (c - a) + u * (d - c)
}

export function sampleCavernGrid(grid: CavernGrid | undefined, x: number, z: number, walk = false) {
    if (!grid) return
    const gx = (x - grid.startX) * grid.subdivisions, gz = (z - grid.startZ) * grid.subdivisions
    if (gx < 0 || gz < 0 || gx > grid.columns - 1 || gz > grid.row - 1) return
    const nx = Math.round(gx), nz = Math.round(gz), nearest = nx * grid.row + nz
    if (walk && !grid.walkable[nearest]) return
    const ix = Math.min(grid.columns - 2, Math.floor(gx)), iz = Math.min(grid.row - 2, Math.floor(gz))
    if (ix < 0 || iz < 0) return
    const key = ix * grid.row + iz
    const a = grid.heights[key], b = grid.heights[key + grid.row]
    const c = grid.heights[key + 1], d = grid.heights[key + grid.row + 1]
    const u = gx - ix, v = gz - iz
    // Interpolate the same triangle that is drawn on top of the grid.
    const y = cavernCellHeight(a, b, c, d, u, v, (ix + iz) % 2 !== 0)
    if (Number.isFinite(y)) return y
    if (Number.isFinite(grid.heights[nearest])) return grid.heights[nearest]
}

export type CavernSurfaceRange = {min: number; max: number}

// The height on a triangle is linear. Check the corners of each clipped cell
// and the points where its diagonal meets the footprint for the exact range.
export function sampleCavernGridRange(grid: CavernGrid, minX: number, minZ: number, maxX: number, maxZ: number, range: CavernSurfaceRange) {
    const {startX, startZ, columns, row, subdivisions, heights} = grid
    const left = Math.max(0, (minX - startX) * subdivisions), right = Math.min(columns - 1, (maxX - startX) * subdivisions)
    const top = Math.max(0, (minZ - startZ) * subdivisions), bottom = Math.min(row - 1, (maxZ - startZ) * subdivisions)
    if (left > right || top > bottom) return
    for (let ix = Math.min(columns - 2, Math.floor(left)); ix < columns - 1 && ix <= right; ix++) {
        const u0 = Math.max(0, left - ix), u1 = Math.min(1, right - ix)
        for (let iz = Math.min(row - 2, Math.floor(top)); iz < row - 1 && iz <= bottom; iz++) {
            const v0 = Math.max(0, top - iz), v1 = Math.min(1, bottom - iz)
            const key = ix * row + iz
            const a = heights[key], b = heights[key + row], c = heights[key + 1], d = heights[key + row + 1]
            const odd = (ix + iz) % 2 !== 0
            const first = Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(odd ? c : d)
            const second = Number.isFinite(c) && Number.isFinite(d) && Number.isFinite(odd ? b : a)
            if (!first && !second) continue
            for (let corner = 0; corner < 4; corner++) {
                const u = corner & 1 ? u1 : u0, v = corner & 2 ? v1 : v0
                const y = cavernCellHeight(a, b, c, d, u, v, odd)
                if (!Number.isFinite(y)) continue
                range.min = Math.min(range.min, y)
                range.max = Math.max(range.max, y)
            }
            const start = Math.max(u0, odd ? 1 - v1 : v0), end = Math.min(u1, odd ? 1 - v0 : v1)
            if (start > end) continue
            const from = odd ? c : a, to = odd ? b : d
            const y0 = from + (to - from) * start, y1 = from + (to - from) * end
            range.min = Math.min(range.min, y0, y1)
            range.max = Math.max(range.max, y0, y1)
        }
    }
}
