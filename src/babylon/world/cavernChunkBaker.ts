import {buildCavernNormals} from './cavernDecoration'
import {CAVERN_CHUNK_SIZE, CAVERN_ROCK_PATCH_SIZE, cavernChunkOrigin, prepareCavernFaces, type CavernChunk, type CavernChunkPosition} from './cavernChunks'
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

export function prepareCavernChunks(layout: CavernLayout) {
    const build = prepareRockyCavern(layout)
    return (detail: CavernDetail, {x, z}: CavernChunkPosition): CavernChunk => {
        const {positions, indices, surface, biomeWeights, edgeNormals, rockRecipe, mistRecipe, grid} = build(detail,
            {minX: x, minZ: z, maxX: x + CAVERN_CHUNK_SIZE, maxZ: z + CAVERN_CHUNK_SIZE}, true)
        const normals = buildCavernNormals(positions, indices, edgeNormals)
        const rock = {...prepareCavernFaces(positions, indices, x, z, CAVERN_ROCK_PATCH_SIZE), normals, surface: new Float32Array(surface), biomeWeights}
        const decorations = {seed: layout.seed, rocks: new Float32Array(rockRecipe), mist: new Float32Array(mistRecipe)}
        return {x, z, grid: grid!, rock, decorations}
    }
}
