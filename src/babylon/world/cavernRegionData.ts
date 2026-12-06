import {CAVERN_CHUNK_SIZE, CAVERN_FACE_RANGE_SIZE, CAVERN_GAME_SUBDIVISIONS, cavernChunkKey, cavernChunkOrigin, type CavernChunk} from './cavernChunks'
import {CAVERN_MIST_RECIPE_SIZE, CAVERN_ROCK_RECIPE_SIZE} from './cavernDecoration'
import type {CavernDetail} from './rockyCavernSurface'

export const CAVERN_DETAILS = ['LOW', 'MEDIUM', 'HIGH'] as const satisfies readonly CavernDetail[]
const VERSION = 7
const MAGIC = 0x37434c44 // DLC7
// Little-endian headers followed by the mesh and collision arrays on 4-byte boundaries.
const REGION_HEADER = 4
const CHUNK_HEADER = 68
const POSITION_SCALE = 100
const NORMAL_SCALE = 127
const SURFACE_SCALE = 100
const MISSING_HEIGHT = -32768
const align = (bytes: number) => Math.ceil(bytes / 4) * 4

export type CavernRegionIndex = {
    version: typeof VERSION
    x: number
    z: number
    surfaceKey?: string
    regions: Record<CavernDetail, Record<string, string>>
}

export const cavernRegionKey = (x: number, z: number) => cavernChunkKey(cavernChunkOrigin(x), cavernChunkOrigin(z))
export const cavernIndexName = (worldId: number, buildId: string, variant?: string) =>
    `caverns/${worldId}/index-${buildId.replace(/[^a-zA-Z0-9]/g, '')}${variant ? '-' + variant.replace(/[^a-zA-Z0-9-]/g, '') : ''}.json`

export function createCavernIndex(x: number, z: number): CavernRegionIndex {
    return {version: VERSION, x, z, regions: {LOW: {}, MEDIUM: {}, HIGH: {}}}
}

export function decodeCavernIndex(input: unknown, detail: CavernDetail) {
    const data = input as CavernRegionIndex | null
    if (data?.version !== VERSION || !Number.isSafeInteger(data.x) || !Number.isSafeInteger(data.z)
        || !data.regions?.[detail] || typeof data.regions[detail] !== 'object') throw new Error('Invalid cavern index')
    const regions = new Map(Object.entries(data.regions[detail]))
    for (const [key, file] of regions) {
        if (!/^-?\d+:-?\d+$/.test(key) || typeof file !== 'string' || !/^[a-f0-9]{32}\.dlc$/.test(file)) {
            throw new Error('Invalid cavern region path')
        }
    }
    return {x: data.x, z: data.z, regions, ...(typeof data.surfaceKey === 'string' ? {surfaceKey: data.surfaceKey} : {})}
}

function packPositions(positions: Float32Array, x = 0, z = 0) {
    const packed = new Int16Array(positions.length)
    // Predict each axis from its previous value. Round in the common coordinate system at chunk edges.
    const previous = [x * POSITION_SCALE, 0, z * POSITION_SCALE]
    for (let i = 0; i < positions.length; i += 3) for (let axis = 0; axis < 3; axis++) {
        const value = Math.round(positions[i + axis] * POSITION_SCALE)
        const delta = value - previous[axis]
        if (delta < -32768 || delta > 32767) throw new Error('Cavern position exceeds the packed range')
        packed[i + axis] = delta
        previous[axis] = value
    }
    return packed
}

function unpackPositions(packed: Int16Array, x = 0, z = 0) {
    const positions = new Float32Array(packed.length)
    const previous = [x * POSITION_SCALE, 0, z * POSITION_SCALE]
    for (let i = 0; i < packed.length; i += 3) for (let axis = 0; axis < 3; axis++) {
        previous[axis] += packed[i + axis]
        positions[i + axis] = previous[axis] / POSITION_SCALE
    }
    return positions
}

function packHeights(heights: Float32Array) {
    const packed = new Int16Array(heights.length)
    for (let i = 0; i < heights.length; i++) {
        if (Number.isNaN(heights[i])) {
            packed[i] = MISSING_HEIGHT
            continue
        }
        const height = Math.round(heights[i] * POSITION_SCALE)
        if (height <= MISSING_HEIGHT || height > 32767) throw new Error('Cavern height exceeds the packed range')
        packed[i] = height
    }
    return packed
}

function unpackHeights(packed: Int16Array) {
    const heights = new Float32Array(packed.length)
    for (let i = 0; i < packed.length; i++) {
        heights[i] = packed[i] === MISSING_HEIGHT ? NaN : packed[i] / POSITION_SCALE
    }
    return heights
}

function packBytes<T extends Uint8Array | Int8Array>(values: Float32Array, packed: T, scale: number): T {
    for (let i = 0; i < values.length; i++) packed[i] = Math.round(values[i] * scale)
    return packed
}

function unpackBytes(packed: Uint8Array | Int8Array, scale: number) {
    const values = new Float32Array(packed.length)
    for (let i = 0; i < packed.length; i++) values[i] = packed[i] / scale
    return values
}

function packIndices(indices: CavernChunk['rock']['indices']) {
    const packed = indices.slice()
    let previous = 0
    for (let i = 0; i < indices.length; i++) {
        packed[i] = indices[i] - previous
        previous = indices[i]
    }
    return packed
}

function unpackIndices<T extends CavernChunk['rock']['indices']>(packed: T): T {
    // Differences wrap at the width of the packed indices.
    const indices = packed.slice() as T
    let previous = 0
    for (let i = 0; i < packed.length; i++) {
        indices[i] = previous + packed[i]
        previous = indices[i]
    }
    return indices
}

export function encodeCavernRegion({x, z, grid, rock, decorations, shadow}: CavernChunk) {
    const arrays = [packHeights(grid.heights), grid.walkable,
        packPositions(rock.positions, x, z), packIndices(rock.indices),
        packBytes(rock.normals, new Int8Array(rock.normals.length), NORMAL_SCALE),
        packBytes(rock.surface, new Uint8Array(rock.surface.length), SURFACE_SCALE),
        rock.ranges, rock.biomeWeights, decorations.rocks, decorations.mist,
        packPositions(shadow.positions), packIndices(shadow.indices)]
    const size = arrays.reduce((sum, array) => sum + align(array.byteLength), REGION_HEADER + CHUNK_HEADER)
    const buffer = new ArrayBuffer(size), header = new DataView(buffer), output = new Uint8Array(buffer)
    header.setUint32(0, MAGIC, true)
    const fields = [x, z, grid.startX, grid.startZ, grid.row, grid.columns, grid.subdivisions, shadow.y,
        rock.positions.length, rock.indices.length, decorations.rocks.length, decorations.mist.length,
        shadow.positions.length, shadow.indices.length, rock.ranges.length, rock.biomeWeights.length]
    fields.forEach((value, field) => header.setFloat32(REGION_HEADER + field * 4, value, true))
    header.setUint32(REGION_HEADER + CHUNK_HEADER - 4, decorations.seed, true)
    let offset = REGION_HEADER + CHUNK_HEADER
    for (const array of arrays) {
        output.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), offset)
        offset += align(array.byteLength)
    }
    return buffer
}

export function decodeCavernRegion(buffer: ArrayBuffer, region: string) {
    const header = new DataView(buffer)
    if (header.getUint32(0, true) !== MAGIC) throw new Error('Invalid cavern region header')
    let offset = REGION_HEADER + CHUNK_HEADER
    const read = <T>(type: {new(buffer: ArrayBuffer, byteOffset: number, length: number): T; BYTES_PER_ELEMENT: number}, length: number) => {
        if (!Number.isSafeInteger(length) || length < 0) throw new Error('Invalid cavern region buffer length')
        const result = new type(buffer, offset, length)
        offset += align(length * type.BYTES_PER_ELEMENT)
        return result
    }
    const [x, z, startX, startZ, row, columns, subdivisions, shadowY, rockLength, rockIndices,
        rocksRecipeLength, mistRecipeLength, shadowLength, shadowIndices, rangesLength, biomeLength] = Array.from({length: CHUNK_HEADER / 4 - 1},
        (_, field) => header.getFloat32(REGION_HEADER + field * 4, true))
    const seed = header.getUint32(REGION_HEADER + CHUNK_HEADER - 4, true)
    const maxGrid = CAVERN_CHUNK_SIZE * subdivisions + 1
    if (x % CAVERN_CHUNK_SIZE || z % CAVERN_CHUNK_SIZE || cavernChunkKey(x, z) !== region
        || !Object.values(CAVERN_GAME_SUBDIVISIONS).some(value => value === subdivisions) || !Number.isInteger(row) || !Number.isInteger(columns)
        || row < 2 || columns < 2 || row > maxGrid || columns > maxGrid
        || !Number.isFinite(startX) || !Number.isFinite(startZ) || !Number.isFinite(shadowY)
        || rocksRecipeLength % CAVERN_ROCK_RECIPE_SIZE || mistRecipeLength % CAVERN_MIST_RECIPE_SIZE
        || rangesLength % CAVERN_FACE_RANGE_SIZE
        || (biomeLength !== 0 && biomeLength !== rockLength / 3 * 2)
        || [rockLength, shadowLength, rockIndices, shadowIndices].some(length => length % 3 !== 0)) {
        throw new Error('Invalid cavern chunk metadata')
    }
    const grid = {startX, startZ, row, columns, subdivisions,
        heights: unpackHeights(read(Int16Array, row * columns)), walkable: read(Uint8Array, row * columns).slice()}
    const rockIndexArray = rockLength / 3 <= 65536 ? Uint16Array : Uint32Array
    const rock = {positions: unpackPositions(read(Int16Array, rockLength), x, z),
        indices: unpackIndices(read<CavernChunk['rock']['indices']>(rockIndexArray, rockIndices)),
        normals: unpackBytes(read(Int8Array, rockLength), NORMAL_SCALE),
        surface: unpackBytes(read(Uint8Array, rockLength / 3 * 4), SURFACE_SCALE),
        ranges: read(Float32Array, rangesLength).slice(),
        biomeWeights: read(Uint8Array, biomeLength).slice()}
    let start = 0
    for (let i = 0; i < rock.ranges.length; i += CAVERN_FACE_RANGE_SIZE) {
        const [offset, count, minX, minY, minZ, maxX, maxY, maxZ] = rock.ranges.subarray(i, i + CAVERN_FACE_RANGE_SIZE)
        if (offset !== start || count <= 0 || count % 3
            || ![minX, minY, minZ, maxX, maxY, maxZ].every(Number.isFinite)
            || minX > maxX || minY > maxY || minZ > maxZ) throw new Error('Invalid cavern face range')
        start += count
    }
    if (start !== rockIndices) throw new Error('Invalid cavern face ranges')
    const decorations = {seed, rocks: read(Float32Array, rocksRecipeLength).slice(), mist: read(Float32Array, mistRecipeLength).slice()}
    const shadow = {positions: unpackPositions(read(Int16Array, shadowLength)), indices: unpackIndices(read(Uint16Array, shadowIndices)), y: shadowY}
    if (offset !== buffer.byteLength) throw new Error('Invalid cavern region size')
    return {x, z, grid, rock, decorations, shadow} satisfies CavernChunk
}
