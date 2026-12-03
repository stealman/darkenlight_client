import {CAVERN_CHUNK_SIZE, CAVERN_FACE_RANGE_SIZE, type CavernChunk} from './cavernChunks'
import {CAVERN_ROCK_RECIPE_SIZE} from './cavernDecoration'

export type CavernArchwayBank = {x: number; z: number; floor: number; span: number; alongX: boolean}

const shoulderReach = 4.1
const depthReach = 2.65
const ridgeHeight = 3.78
const ridgeVariation = 0.19
const smooth = (n: number) => {
    const t = Math.max(0, Math.min(1, n))
    return t * t * (3 - 2 * t)
}

export function cavernArchwayBankBounds({alongX, x, z, span}: CavernArchwayBank) {
    const reach = span * 0.5 + shoulderReach
    const dx = alongX ? reach : depthReach, dz = alongX ? depthReach : reach
    return {minX: x - dx, maxX: x + dx, minZ: z - dz, maxZ: z + dz}
}

export function raiseCavernArchwayBanks(chunk: CavernChunk, originX: number, originZ: number,
    banks: readonly CavernArchwayBank[], wallAt: (x: number, z: number) => boolean): CavernChunk {
    if (!banks.length) return chunk
    const bounds = banks.map(cavernArchwayBankBounds)
    const minX = Math.min(...bounds.map(bank => bank.minX)) - originX
    const maxX = Math.max(...bounds.map(bank => bank.maxX)) - originX
    const minZ = Math.min(...bounds.map(bank => bank.minZ)) - originZ
    const maxZ = Math.max(...bounds.map(bank => bank.maxZ)) - originZ
    const liftAt = (x: number, y: number, z: number) => {
        if (x < minX || x > maxX || z < minZ || z > maxZ) return 0
        const wx = x + originX, wz = z + originZ
        const tx = Math.round(wx), tz = Math.round(wz)
        if (!wallAt(tx, tz)) return 0
        let lift = 0
        for (const bank of banks) {
            const dx = wx - bank.x, dz = wz - bank.z
            const side = Math.abs(bank.alongX ? dx : dz) - bank.span * 0.5
            const depth = Math.abs(bank.alongX ? dz : dx)
            // Wrap the crest onto the two native walls and taper along their length.
            const shoulder = smooth((side - 0.02) / 0.48) * (1 - smooth((side - 1.45) / (shoulderReach - 1.45)))
            const cross = 1 - smooth((depth - 0.46) / (depthReach - 0.46))
            const ridge = bank.floor + ridgeHeight + ridgeVariation * Math.cos(side * 2.15 + depth * 1.7)
            lift = Math.max(lift, Math.max(0, ridge - y) * shoulder * cross * 0.94)
        }
        if (!lift) return 0
        // The uplift vanishes at the edge of a WALL tile next to the playable area.
        let inset = 0.42
        if (!wallAt(tx - 1, tz)) inset = Math.min(inset, wx - tx + 0.5)
        if (!wallAt(tx + 1, tz)) inset = Math.min(inset, tx - wx + 0.5)
        if (!wallAt(tx, tz - 1)) inset = Math.min(inset, wz - tz + 0.5)
        if (!wallAt(tx, tz + 1)) inset = Math.min(inset, tz - wz + 0.5)
        const dx = wx - tx, dz = wz - tz
        if (Math.abs(dx) > 0.08 && Math.abs(dz) > 0.08 && !wallAt(tx + Math.sign(dx), tz + Math.sign(dz))) {
            inset = Math.min(inset, Math.hypot(0.5 - Math.abs(dx), 0.5 - Math.abs(dz)))
        }
        return lift * smooth(inset / 0.42)
    }

    const {grid, rock, shadow, decorations} = chunk
    const heights = grid.heights.slice()
    for (let ix = 0; ix < grid.columns; ix++) {
        const x = grid.startX + ix / grid.subdivisions
        if (x < minX || x > maxX) continue
        for (let iz = 0; iz < grid.row; iz++) {
            const i = ix * grid.row + iz
            if (Number.isFinite(heights[i])) heights[i] += liftAt(x, heights[i], grid.startZ + iz / grid.subdivisions)
        }
    }

    const positions = rock.positions.slice(), normals = rock.normals.slice(), ranges = rock.ranges.slice()
    const step = 0.06
    for (let i = 0; i < positions.length; i += 3) {
        const x = positions[i], y = positions[i + 1], z = positions[i + 2]
        const lift = liftAt(x, y, z)
        if (!lift) continue
        positions[i + 1] = y + lift
        const gradientX = (liftAt(x + step, y, z) - liftAt(x - step, y, z)) / (step * 2)
        const gradientZ = (liftAt(x, y, z + step) - liftAt(x, y, z - step)) / (step * 2)
        const vertical = Math.max(0.06, 1 + (liftAt(x, y + step, z) - liftAt(x, y - step, z)) / (step * 2))
        const nx = normals[i] * vertical - normals[i + 1] * gradientX
        const ny = normals[i + 1], nz = normals[i + 2] * vertical - ny * gradientZ
        const length = Math.hypot(nx, ny, nz)
        if (!length) continue
        normals[i] = nx / length
        normals[i + 1] = ny / length
        normals[i + 2] = nz / length
    }
    const maxHeight = Math.max(...banks.map(bank => bank.floor + ridgeHeight + ridgeVariation))
    for (let i = 0; i < ranges.length; i += CAVERN_FACE_RANGE_SIZE) {
        if (ranges[i + 2] > maxX || ranges[i + 5] < minX || ranges[i + 4] > maxZ || ranges[i + 7] < minZ) continue
        ranges[i + 6] = Math.max(ranges[i + 6], maxHeight)
    }

    const shadowPositions = shadow.positions.slice()
    const shadowX = chunk.x + CAVERN_CHUNK_SIZE / 2, shadowZ = chunk.z + CAVERN_CHUNK_SIZE / 2
    for (let i = 0; i < shadowPositions.length; i += 3) {
        shadowPositions[i + 1] += liftAt(shadowPositions[i] + shadowX, shadowPositions[i + 1] + shadow.y, shadowPositions[i + 2] + shadowZ)
    }
    const rocks = decorations.rocks.slice()
    for (let i = 0; i < rocks.length; i += CAVERN_ROCK_RECIPE_SIZE) rocks[i + 1] += liftAt(rocks[i], rocks[i + 1], rocks[i + 2])
    return {...chunk, grid: {...grid, heights}, rock: {...rock, positions, normals, ranges},
        shadow: {...shadow, positions: shadowPositions}, decorations: {...decorations, rocks}}
}
