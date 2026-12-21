import {CAVERN_CHUNK_SIZE, CAVERN_FACE_RANGE_SIZE, CAVERN_ROCK_PATCH_SIZE, type CavernChunk} from './cavernChunks'

// Keep the accumulated height error inside the caster offset, including on packed terrain.
const MAX_ERROR = 0.025
// Both shadow presets have a multiple of eight grid cells per patch.
const BLOCK = 8

export function cavernShadowIndices({x, z, grid, rock}: CavernChunk) {
    const {positions, indices, surface} = rock
    const n = grid.subdivisions
    const size = CAVERN_CHUNK_SIZE * n, row = size + 1
    const vertices = new Int32Array(row * row).fill(-1)
    const error = new Float32Array(row * row)
    for (let i = 0; i < positions.length / 3; i++) {
        if (surface[i * 4 + 2] !== 0) continue
        const gx = Math.round((positions[i * 3] - x + 0.5) * n)
        const gz = Math.round((positions[i * 3 + 2] - z + 0.5) * n)
        vertices[gx * row + gz] = i
    }

    // Bisect right triangles along their longest edge. Both neighbours use the
    // same midpoint decision, so a detailed cliff cannot leave cracks in the floor.
    const deviation = (m: number, offset: number) => {
        const a = vertices[m - offset], b = vertices[m + offset], mid = vertices[m]
        if (a < 0 || b < 0 || mid < 0) return Infinity
        const from = positions[3 * a + 1], to = positions[3 * b + 1]
        // Sixth-tile samples round to hundredths in the bundle. A midpoint can
        // shift by 0.005 over a span of 0.33, which matters on steep faces.
        const rounding = n === 6 ? Math.abs(to - from) * 0.016 : 0
        return Math.abs((from + to) * 0.5 - positions[3 * mid + 1]) + rounding
    }
    for (let s = 1; s < BLOCK; s *= 2) {
        const step = 2 * s
        // Keep chunk seams and edges shared with the vertical shell exact.
        for (let u = 0; u <= size; u += s) {
            for (let v = u % step ? 0 : s; v <= size; v += step) {
                const m = u * row + v
                if (!u || !v || u === size || v === size || (s === 1 &&
                    (vertices[m - 1] < 0 || vertices[m + 1] < 0 || vertices[m - row] < 0 || vertices[m + row] < 0))) {
                    error[m] = Infinity
                    continue
                }
                const p = (row + 1) * s / 2, q = (row - 1) * s / 2
                const child = s === 1 ? 0 : Math.max(error[m - p], error[m + p], error[m - q], error[m + q])
                error[m] = child + deviation(m, u % step ? row * s : s)
            }
        }
        // Diagonals alternate just like the original rock grid.
        for (let u = s; u < size; u += step) for (let v = s; v < size; v += step) {
            const m = u * row + v
            const child = Math.max(error[m - s], error[m + s], error[m - row * s], error[m + row * s])
            const odd = ((u - s + v - s) / step) % 2
            error[m] = child + deviation(m, (row + (odd ? -1 : 1)) * s)
        }
    }

    const output = indices.slice()
    const ranges = rock.ranges.slice()
    let count = 0
    const emit = (a: number, b: number, c: number, depth: number) => {
        const m = (a + b) / 2
        if (depth && error[m] > MAX_ERROR) {
            emit(c, a, m, depth - 1)
            emit(b, c, m, depth - 1)
        } else if (vertices[a] >= 0 && vertices[b] >= 0 && vertices[c] >= 0) {
            output[count++] = vertices[a]
            output[count++] = vertices[b]
            output[count++] = vertices[c]
        }
    }
    const patch = CAVERN_ROCK_PATCH_SIZE * n
    const depth = 2 * Math.log2(BLOCK)
    for (let r = 0; r < ranges.length; r += CAVERN_FACE_RANGE_SIZE) {
        const start = ranges[r], end = start + ranges[r + 1]
        ranges[r] = count
        let terrain = false
        for (let i = start; i < end; i += 3) {
            const a = indices[i], b = indices[i + 1], c = indices[i + 2]
            // Slabs, spires and the vertical shell are not part of the height field.
            if (surface[a * 4 + 2] !== 0) {
                output[count++] = a
                output[count++] = b
                output[count++] = c
            } else if (!terrain) {
                terrain = true
                const patchStart = (axis: number, origin: number) => Math.floor(((positions[a * 3 + axis]
                    + positions[b * 3 + axis] + positions[c * 3 + axis]) / 3 - origin + 0.5) / CAVERN_ROCK_PATCH_SIZE) * patch
                const left = patchStart(0, x), top = patchStart(2, z)
                for (let u = left; u < left + patch; u += BLOCK) for (let v = top; v < top + patch; v += BLOCK) {
                    const lo = u * row + v, hi = lo + BLOCK * (row + 1)
                    if (((u + v) / BLOCK) % 2) {
                        emit(lo + BLOCK * row, lo + BLOCK, lo, depth)
                        emit(lo + BLOCK, lo + BLOCK * row, hi, depth)
                    } else {
                        emit(hi, lo, lo + BLOCK * row, depth)
                        emit(lo, hi, lo + BLOCK, depth)
                    }
                }
            }
        }
        ranges[r + 1] = count - ranges[r]
    }
    return {indices: output.subarray(0, count), ranges}
}
