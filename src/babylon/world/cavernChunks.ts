import type {CavernDetail, CavernLayout, CavernTile} from './rockyCavernSurface'

export const CAVERN_CHUNK_SIZE = 12
export const CAVERN_GAME_SUBDIVISIONS = {LOW: 3, MEDIUM: 4, HIGH: 6} as const
export const cavernChunkOrigin = (tile: number) => Math.floor(tile / CAVERN_CHUNK_SIZE) * CAVERN_CHUNK_SIZE
export const cavernChunkKey = (x: number, z: number) => `${x}:${z}`
export type CavernChunkPosition = {x: number; z: number}

export function getCavernLayout(width: number, depth: number, worldId: number, tileAt: (x: number, z: number) => CavernTile) {
    let minX = width, maxX = -1, minZ = depth, maxZ = -1
    for (let x = 0; x < width; x++) for (let z = 0; z < depth; z++) {
        if (tileAt(x, z) === 'VOID') continue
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
    return {x, z, layout: {tiles, seed: 97035 + worldId * 7919} satisfies CavernLayout}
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

export type CavernRockMesh = {positions: Float32Array; indices: Uint16Array; normals: Float32Array; surface: Float32Array}
export type CavernDecorationRecipe = {seed: number; rocks: Float32Array; mist: Float32Array}
export type CavernDecorations = {rocks: CavernRockMesh; mist: {positions: Float32Array; indices: Uint16Array; uvs: Float32Array}}

export type CavernWorkerRequest =
    | {type: 'bake'; layout: CavernLayout; detail: CavernDetail; x: number; z: number}
    | {type: 'prioritize'; x: number; z: number}

export type CavernWorkerResult =
    | {type: 'chunk'; chunk: CavernChunk}
    | {type: 'complete'}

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
    const y = (ix + iz) % 2
        ? u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d)
        : u >= v ? a + u * (b - a) + v * (d - b) : a + v * (c - a) + u * (d - c)
    if (Number.isFinite(y)) return y
    if (Number.isFinite(grid.heights[nearest])) return grid.heights[nearest]
}
