import {buildCavernNormals} from './cavernDecoration'
import {CAVERN_CHUNK_SIZE, CAVERN_GAME_SUBDIVISIONS, cavernChunkOrigin, prepareCavernFaces, type CavernChunk, type CavernChunkPosition, type CavernGrid} from './cavernChunks'
import {CAVERN_SHELL_MARGIN, prepareRockyCavern, type CavernDetail, type CavernLayout} from './rockyCavernSurface'

export function findCavernChunks({tiles}: CavernLayout) {
    const width = tiles.length, depth = tiles[0]?.length ?? 0
    const margin = CAVERN_SHELL_MARGIN
    const chunks: CavernChunkPosition[] = []
    for (let x = cavernChunkOrigin(-margin); x < width + margin; x += CAVERN_CHUNK_SIZE) {
        for (let z = cavernChunkOrigin(-margin); z < depth + margin; z += CAVERN_CHUNK_SIZE) {
            let intersects = false
            for (let tx = Math.max(0, x - margin); tx < Math.min(width, x + CAVERN_CHUNK_SIZE + margin) && !intersects; tx++) {
                for (let tz = Math.max(0, z - margin); tz < Math.min(depth, z + CAVERN_CHUNK_SIZE + margin); tz++) {
                    if (tiles[tx][tz] !== 'VOID') { intersects = true; break }
                }
            }
            if (intersects) chunks.push({x, z})
        }
    }
    return chunks
}

function shadowGeometry(grid: CavernGrid, x: number, z: number): CavernChunk['shadow'] {
    const positions: number[] = [], indices: number[] = []
    // Sample the rendered heights at LOW density where the grids align.
    // MEDIUM uses its own grid so sampling keeps its actual contours and diagonals.
    const lowSubdivisions = CAVERN_GAME_SUBDIVISIONS.LOW
    const step = grid.subdivisions % lowSubdivisions === 0 ? grid.subdivisions / lowSubdivisions : 1
    const heightAtCenter = grid.heights[(grid.columns >> 1) * grid.row + (grid.row >> 1)]
    const y = Number.isFinite(heightAtCenter) ? heightAtCenter : 0
    const row = 1 + (grid.row - 1) / step
    const vertices = new Int32Array((1 + (grid.columns - 1) / step) * row).fill(-1)
    for (let ix = 0; ix < grid.columns; ix += step) for (let iz = 0; iz < grid.row; iz += step) {
        const height = grid.heights[ix * grid.row + iz]
        if (!Number.isFinite(height)) continue
        vertices[ix / step * row + iz / step] = positions.length / 3
        positions.push(grid.startX + ix / grid.subdivisions - x, height - y, grid.startZ + iz / grid.subdivisions - z)
    }
    for (let ix = 0; ix + step < grid.columns; ix += step) for (let iz = 0; iz + step < grid.row; iz += step) {
        const key = ix / step * row + iz / step
        const a = vertices[key], b = vertices[key + row], c = vertices[key + 1], d = vertices[key + row + 1]
        const odd = (ix + iz) % 2 !== 0
        const first = odd ? c : d, second = odd ? b : a
        if (a >= 0 && b >= 0 && first >= 0) indices.push(a, b, first)
        if (second >= 0 && d >= 0 && c >= 0) indices.push(second, d, c)
    }
    return {positions: new Float32Array(positions), indices: new Uint16Array(indices), y}
}

export function prepareCavernChunks(layout: CavernLayout) {
    const build = prepareRockyCavern(layout)
    return (detail: CavernDetail, {x, z}: CavernChunkPosition): CavernChunk => {
        const {positions, indices, surface, biomeWeights, edgeNormals, rockRecipe, mistRecipe, grid} = build(detail,
            {minX: x, minZ: z, maxX: x + CAVERN_CHUNK_SIZE, maxZ: z + CAVERN_CHUNK_SIZE}, true)
        const normals = buildCavernNormals(positions, indices, edgeNormals)
        const rock = {...prepareCavernFaces(positions, indices, x, z, 4), normals, surface: new Float32Array(surface), biomeWeights}
        const decorations = {seed: layout.seed, rocks: new Float32Array(rockRecipe), mist: new Float32Array(mistRecipe)}
        const shadow = shadowGeometry(grid!, x + CAVERN_CHUNK_SIZE / 2, z + CAVERN_CHUNK_SIZE / 2)
        return {x, z, grid: grid!, rock, decorations, shadow}
    }
}
