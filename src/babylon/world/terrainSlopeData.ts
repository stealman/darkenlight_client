import { TERRAIN_ATLAS_REGION_SIZE as SIZE } from './terrainAtlasPlacement'
import type { TerrainSlopeField, TerrainSlopeFoot, TerrainSlopeProfile } from './terrainSlopeProfiles'

type Bounds = {left: number, top: number, right: number, bottom: number}

export function setSlopeOccupied(bits: Uint8Array, index: number) {
    bits[index >> 3] |= 1 << (index & 7)
}

export function isSlopeOccupied(bits: Uint8Array, index: number) {
    return !!(bits[index >> 3] & (1 << (index & 7)))
}

export function appendTerrainSlopeRecord(bytes: number[], tile: number, base: number, profile: TerrainSlopeProfile) {
    const {corners, ramps, grade, widths, feet} = profile
    bytes.push(tile, ramps | grade << 4 | (feet?.[0] ? 64 : 0) | (feet?.[1] ? 128 : 0))
    for (const corner of corners) {
        // Ground heights are integers. Quantize shared corners to the same world grid across tile and region seams.
        const delta = Math.round((corner - base) * 256)
        bytes.push(delta & 255, (delta >> 8) & 255)
    }
    for (let side = 0; side < 4; side++) {
        if (ramps & (1 << side)) bytes.push(Math.round(widths[side * 2] * 128), Math.round(widths[side * 2 + 1] * 128))
    }
    for (const foot of feet ?? []) {
        if (foot) bytes.push((foot.uphill > 0 ? 128 : 0) | (foot.near ? 64 : 0) | Math.round(foot.tangent * 63 / 2.5))
    }
}

export function packTerrainSlopeWindow(field: TerrainSlopeField, occupied: Uint8Array,
    heightAt: (x: number, z: number) => number | undefined) {
    const width = field.length, depth = field[0]?.length ?? 0
    const columns = Math.ceil(depth / SIZE)
    const regions = Array.from({length: Math.ceil(width / SIZE) * columns}, () => [] as number[])
    field.forEach((row, x) => row.forEach((profile, z) => {
        if (!profile) return
        const key = Math.floor(x / SIZE) * columns + Math.floor(z / SIZE)
        appendTerrainSlopeRecord(regions[key], x % SIZE * SIZE + z % SIZE, heightAt(x, z)!, profile)
    }))
    const source = packTerrainSlopes(occupied, regions)
    return decodeTerrainSlopes(source, width, depth)
}

export function packTerrainSlopes(occupied: Uint8Array, regions: readonly number[][]) {
    const directoryBytes = (regions.length + 1) * 4
    const recordsStart = directoryBytes + occupied.length
    const buffer = new Uint8Array(recordsStart + regions.reduce((length, records) => length + records.length, 0))
    const offsets = new DataView(buffer.buffer, 0, directoryBytes)
    buffer.set(occupied, directoryBytes)
    let offset = recordsStart
    regions.forEach((records, index) => {
        offsets.setUint32(index * 4, offset, true)
        buffer.set(records, offset)
        offset += records.length
    })
    offsets.setUint32(regions.length * 4, offset, true)
    return buffer
}

export function decodeTerrainSlopes(bytes: Uint8Array, width: number, depth: number) {
    const columns = Math.ceil(depth / SIZE)
    const regions = Math.ceil(width / SIZE) * columns
    const directoryBytes = (regions + 1) * 4
    const recordsStart = directoryBytes + Math.ceil(width * depth / 8)
    if (bytes.length < recordsStart) throw new Error('Truncated terrain slope data')
    const offsets = new DataView(bytes.buffer, bytes.byteOffset, directoryBytes)
    if (offsets.getUint32(0, true) !== recordsStart || offsets.getUint32(regions * 4, true) !== bytes.length) {
        throw new Error('Invalid terrain slope offsets')
    }
    let previousOffset = recordsStart
    for (let index = 1; index <= regions; index++) {
        const offset = offsets.getUint32(index * 4, true)
        if (offset < previousOffset || offset > bytes.length) throw new Error('Invalid terrain slope region')
        previousOffset = offset
    }
    return {
        occupied: bytes.subarray(directoryBytes, recordsStart),
        readField({left, top, right, bottom}: Bounds, heightAt: (x: number, z: number) => number | undefined): TerrainSlopeField | undefined {
            let field: TerrainSlopeField | undefined
            for (let rx = Math.floor(left / SIZE); rx * SIZE < right; rx++) {
                for (let rz = Math.floor(top / SIZE); rz * SIZE < bottom; rz++) {
                    const key = rx * columns + rz
                    let offset = offsets.getUint32(key * 4, true)
                    const end = offsets.getUint32((key + 1) * 4, true)
                    while (offset < end) {
                        const tile = bytes[offset++], flags = bytes[offset++], ramps = flags & 15
                        const x = rx * SIZE + Math.floor(tile / SIZE), z = rz * SIZE + tile % SIZE
                        const trailing = Number(!!(ramps & 1)) + Number(!!(ramps & 2)) + Number(!!(ramps & 4)) + Number(!!(ramps & 8))
                        if (x < left || x >= right || z < top || z >= bottom) {
                            offset += 8 + trailing * 2 + Number(!!(flags & 64)) + Number(!!(flags & 128))
                            continue
                        }
                        const base = heightAt(x - left, z - top)!
                        const corners = Array.from({length: 4}, () => {
                            const delta = bytes[offset++] | bytes[offset++] << 8
                            return base + (delta << 16 >> 16) / 256
                        })
                        const widths: number[] = []
                        for (let side = 0; side < 4; side++) {
                            if (ramps & (1 << side)) {
                                widths[side * 2] = bytes[offset++] / 128
                                widths[side * 2 + 1] = bytes[offset++] / 128
                            }
                        }
                        const readFoot = (): TerrainSlopeFoot => {
                            const packed = bytes[offset++]
                            return {uphill: packed & 128 ? 1 : -1, near: !!(packed & 64), tangent: (packed & 63) * 2.5 / 63}
                        }
                        const feet = flags & 192 ? [flags & 64 ? readFoot() : undefined, flags & 128 ? readFoot() : undefined] as const : undefined
                        field ??= Array.from({length: right - left}, () => Array(bottom - top))
                        field[x - left][z - top] = {corners, ramps, grade: flags >> 4 & 3, widths, feet}
                    }
                }
            }
            return field
        },
    }
}

export type BakedTerrainSlopes = ReturnType<typeof decodeTerrainSlopes>
