import {CAVERN_CHUNK_SIZE, CAVERN_GAME_SUBDIVISIONS, cavernChunkKey, type CavernChunk} from './cavernChunks'
import {CAVERN_MIST_RECIPE_SIZE, CAVERN_ROCK_RECIPE_SIZE} from './cavernDecoration'
import type {CavernDetail} from './rockyCavernSurface'

export const CAVERN_DETAILS = ['LOW', 'MEDIUM', 'HIGH'] as const satisfies readonly CavernDetail[]
export const CAVERN_REGION_SIZE = CAVERN_CHUNK_SIZE * 2
const VERSION = 3
const MAGIC = 0x33434c44 // DLC3
// Little-endian headers followed by the mesh and collision arrays on 4-byte boundaries.
const REGION_HEADER = 8
const CHUNK_HEADER = 60
const POSITION_SCALE = 100
const NORMAL_SCALE = 127
const SURFACE_SCALE = 100
const MISSING_HEIGHT = -32768
const align = (bytes: number) => Math.ceil(bytes / 4) * 4

export type CavernRegionIndex = {
    version: typeof VERSION
    x: number
    z: number
    regions: Record<CavernDetail, Record<string, string>>
}

const regionOrigin = (value: number) => Math.floor(value / CAVERN_REGION_SIZE) * CAVERN_REGION_SIZE
export const cavernRegionKey = (x: number, z: number) => cavernChunkKey(regionOrigin(x), regionOrigin(z))
export const cavernIndexName = (worldId: number, buildId: string) =>
    `caverns/${worldId}/index-${buildId.replace(/[^a-zA-Z0-9]/g, '')}.json`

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
    return {x: data.x, z: data.z, regions}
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

function packIndices(indices: Uint16Array) {
    const packed = new Uint16Array(indices.length)
    let previous = 0
    for (let i = 0; i < indices.length; i++) {
        packed[i] = indices[i] - previous
        previous = indices[i]
    }
    return packed
}

function unpackIndices(packed: Uint16Array) {
    // Differences wrap modulo 65536 so descending indices round-trip as well.
    const indices = new Uint16Array(packed.length)
    let previous = 0
    for (let i = 0; i < packed.length; i++) {
        previous = (previous + packed[i]) & 0xffff
        indices[i] = previous
    }
    return indices
}

export function encodeCavernRegion(chunks: CavernChunk[]) {
    const arrays = chunks.map(({x, z, grid, rock, decorations, shadow}) => [packHeights(grid.heights), grid.walkable,
        packPositions(rock.positions, x, z), packIndices(rock.indices),
        packBytes(rock.normals, new Int8Array(rock.normals.length), NORMAL_SCALE),
        packBytes(rock.surface, new Uint8Array(rock.surface.length), SURFACE_SCALE),
        decorations.rocks, decorations.mist,
        packPositions(shadow.positions), packIndices(shadow.indices)])
    const size = arrays.reduce((sum, data) => sum + CHUNK_HEADER + data.reduce((bytes, array) => bytes + align(array.byteLength), 0), REGION_HEADER)
    const buffer = new ArrayBuffer(size), header = new DataView(buffer), output = new Uint8Array(buffer)
    header.setUint32(0, MAGIC, true)
    header.setUint32(4, chunks.length, true)
    let offset = REGION_HEADER
    for (const [index, {x, z, grid, rock, decorations, shadow}] of chunks.entries()) {
        const fields = [x, z, grid.startX, grid.startZ, grid.row, grid.columns, grid.subdivisions, shadow.y,
            rock.positions.length, rock.indices.length, decorations.rocks.length, decorations.mist.length,
            shadow.positions.length, shadow.indices.length]
        fields.forEach((value, field) => header.setFloat32(offset + field * 4, value, true))
        header.setUint32(offset + CHUNK_HEADER - 4, decorations.seed, true)
        offset += CHUNK_HEADER
        for (const array of arrays[index]) {
            output.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), offset)
            offset += align(array.byteLength)
        }
    }
    return buffer
}

export function decodeCavernRegion(buffer: ArrayBuffer, region: string) {
    const header = new DataView(buffer)
    const count = header.getUint32(4, true)
    if (header.getUint32(0, true) !== MAGIC || count < 1 || count > 4) throw new Error('Invalid cavern region header')
    let offset = REGION_HEADER
    const read = <T>(type: {new(buffer: ArrayBuffer, byteOffset: number, length: number): T; BYTES_PER_ELEMENT: number}, length: number) => {
        if (!Number.isSafeInteger(length) || length < 0) throw new Error('Invalid cavern region buffer length')
        const result = new type(buffer, offset, length)
        offset += align(length * type.BYTES_PER_ELEMENT)
        return result
    }
    const chunks: CavernChunk[] = []
    const keys = new Set<string>()
    for (let index = 0; index < count; index++) {
        const [x, z, startX, startZ, row, columns, subdivisions, shadowY, rockLength, rockIndices,
            rocksRecipeLength, mistRecipeLength, shadowLength, shadowIndices] = Array.from({length: CHUNK_HEADER / 4 - 1},
            (_, field) => header.getFloat32(offset + field * 4, true))
        const seed = header.getUint32(offset + CHUNK_HEADER - 4, true)
        offset += CHUNK_HEADER
        const key = cavernChunkKey(x, z), maxGrid = CAVERN_CHUNK_SIZE * subdivisions + 1
        if (x % CAVERN_CHUNK_SIZE || z % CAVERN_CHUNK_SIZE || cavernRegionKey(x, z) !== region || keys.has(key)
            || !Object.values(CAVERN_GAME_SUBDIVISIONS).some(value => value === subdivisions) || !Number.isInteger(row) || !Number.isInteger(columns)
            || row < 2 || columns < 2 || row > maxGrid || columns > maxGrid
            || !Number.isFinite(startX) || !Number.isFinite(startZ) || !Number.isFinite(shadowY)
            || rocksRecipeLength % CAVERN_ROCK_RECIPE_SIZE || mistRecipeLength % CAVERN_MIST_RECIPE_SIZE
            || [rockLength, shadowLength, rockIndices, shadowIndices].some(length => length % 3 !== 0)) {
            throw new Error('Invalid cavern chunk metadata')
        }
        keys.add(key)
        const grid = {startX, startZ, row, columns, subdivisions,
            heights: unpackHeights(read(Int16Array, row * columns)), walkable: read(Uint8Array, row * columns).slice()}
        const rock = {positions: unpackPositions(read(Int16Array, rockLength), x, z), indices: unpackIndices(read(Uint16Array, rockIndices)),
            normals: unpackBytes(read(Int8Array, rockLength), NORMAL_SCALE),
            surface: unpackBytes(read(Uint8Array, rockLength / 3 * 4), SURFACE_SCALE)}
        const decorations = {seed, rocks: read(Float32Array, rocksRecipeLength).slice(), mist: read(Float32Array, mistRecipeLength).slice()}
        const shadow = {positions: unpackPositions(read(Int16Array, shadowLength)), indices: unpackIndices(read(Uint16Array, shadowIndices)), y: shadowY}
        chunks.push({x, z, grid, rock, decorations, shadow})
    }
    if (offset !== buffer.byteLength) throw new Error('Invalid cavern region size')
    return chunks
}
