import {CAVERN_DEFAULT_HEIGHT, cavernTerrainForType, isCavernDepths, isCavernGap, isCavernWall, isCavernWater} from '@game/world/cavernTerrain'
import type {CavernWaterLevel} from './cavernWaterLayout'
import type {MapBlock} from '@/data/worldDataManager'
import type {CavernBounds} from './rockyCavernSurface'

type EditTile = Pick<MapBlock, 'type' | 'height'>
type EditHeight = (x: number, z: number) => number | undefined

const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]]
const colorsByBiome = [
    {wall: [0.15, 0.16, 0.18], depths: [0.26, 0.15, 0.42], floor: [0.36, 0.34, 0.32]},
    {wall: [0.10, 0.11, 0.13], depths: [0.18, 0.11, 0.32], floor: [0.24, 0.22, 0.21]},
    {wall: [0.26, 0.28, 0.31], depths: [0.29, 0.23, 0.48], floor: [0.33, 0.66, 0.79]},
    {wall: [0.20, 0.22, 0.25], depths: [0.22, 0.14, 0.39], floor: [0.55, 0.49, 0.41]},
]

function isFloor(tile: EditTile) {
    return !isCavernGap(tile.type)
}

export function createCavernEditHeightField(map: EditTile[][], waterAt?: CavernWaterLevel): EditHeight {
    let minX = map.length, minZ = map[0]?.length ?? 0, maxX = -1, maxZ = -1
    for (let x = 0; x < map.length; x++) {
        for (let z = 0; z < map[x].length; z++) {
            if (!isFloor(map[x][z])) continue
            minX = Math.min(minX, x)
            minZ = Math.min(minZ, z)
            maxX = Math.max(maxX, x)
            maxZ = Math.max(maxZ, z)
        }
    }

    const sizeZ = Math.max(0, maxZ - minZ + 1)
    const size = Math.max(0, maxX - minX + 1) * sizeZ
    const distance = new Int32Array(size).fill(-1)
    const floorHeight = new Float32Array(size)
    const queue = new Int32Array(size)
    let end = 0
    for (let x = minX; x <= maxX; x++) {
        for (let z = minZ; z <= maxZ; z++) {
            const tile = map[x]?.[z]
            if (!tile || !isFloor(tile)) continue
            const index = (x - minX) * sizeZ + z - minZ
            floorHeight[index] = tile.height
            distance[index] = 0
            queue[end++] = index
        }
    }

    // Propagate the nearest floor's height, using the higher floor when distances tie.
    for (let start = 0; start < end; start++) {
        const index = queue[start], localZ = index % sizeZ
        for (const [dx, dz] of neighbors) {
            const next = index + dx * sizeZ + dz
            if (next < 0 || next >= size || localZ + dz < 0 || localZ + dz >= sizeZ) continue
            const steps = distance[index] + 1
            if (distance[next] === steps) floorHeight[next] = Math.max(floorHeight[next], floorHeight[index])
            if (distance[next] !== -1) continue
            distance[next] = steps
            floorHeight[next] = floorHeight[index]
            queue[end++] = next
        }
    }

    return (x, z) => {
        const tile = map[x]?.[z]
        if (!tile) return undefined
        if (isCavernWater(tile.type)) return waterAt?.(x, z) ?? CAVERN_DEFAULT_HEIGHT - 0.5
        const depths = isCavernDepths(tile.type)
        if (!depths && !isCavernWall(tile.type)) return tile.height
        // Clamping removes the same distance to every floor outside the floor bounds.
        const nearestX = Math.min(maxX, Math.max(minX, x)), nearestZ = Math.min(maxZ, Math.max(minZ, z))
        const index = (nearestX - minX) * sizeZ + nearestZ - minZ
        if (depths) return (size ? floorHeight[index] : CAVERN_DEFAULT_HEIGHT) - 1
        return (size ? floorHeight[index] : tile.height) + 1
    }
}

export function buildCavernEditBlockChunk(map: EditTile[][], bounds: CavernBounds, heightAt: EditHeight,
    isEntranceFloor?: (x: number, z: number) => boolean) {
    const minX = Math.max(0, bounds.minX), maxX = Math.min(map.length, bounds.maxX)
    const minZ = Math.max(0, bounds.minZ), maxZ = Math.min(map[0].length, bounds.maxZ)
    const capacity = (maxX - minX) * (maxZ - minZ) * 2
    const transforms = new Float32Array(capacity * 16), colors = new Float32Array(capacity * 4)
    let count = 0

    function addBlock(x: number, z: number, bottom: number, top: number, width: number, color: number[], shade: number) {
        const matrix = count * 16, tint = count * 4
        transforms[matrix] = transforms[matrix + 10] = width
        transforms[matrix + 5] = top - bottom
        transforms[matrix + 12] = x
        transforms[matrix + 13] = (top + bottom) / 2
        transforms[matrix + 14] = z
        transforms[matrix + 15] = 1
        colors[tint] = color[0] * shade
        colors[tint + 1] = color[1] * shade
        colors[tint + 2] = color[2] * shade
        colors[tint + 3] = 1
        count++
    }

    for (let x = minX; x < maxX; x++) {
        for (let z = minZ; z < maxZ; z++) {
            const tile = map[x][z], top = heightAt(x, z)!
            const terrain = cavernTerrainForType(tile.type)
            const kind = isEntranceFloor?.(x, z) ? 'floor' : terrain?.kind ?? 'floor'
            const color = kind === 'water' ? [0.12, 0.47, 0.68] : colorsByBiome[terrain?.biome ?? 0][kind]
            const bottom = top - (kind === 'depths' || kind === 'water' ? 0.12 : 1)
            addBlock(x, z, bottom, top, 0.96, color, 1)

            let lowest = top
            for (const [dx, dz] of neighbors) lowest = Math.min(lowest, heightAt(x + dx, z + dz) ?? top)
            if (lowest < bottom - 0.001) {
                // Close the exposed side down to the next tile and retain a fine grid line at the top.
                addBlock(x, z, lowest, top - 0.055, 1, color, 0.69)
            }
        }
    }

    return {transforms: transforms.subarray(0, count * 16), colors: colors.subarray(0, count * 4)}
}
