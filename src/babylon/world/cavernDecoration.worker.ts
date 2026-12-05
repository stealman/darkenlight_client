import type {CavernChunkPosition, CavernDecorationRecipe, CavernDecorations, CavernGrid} from './cavernChunks'
import {buildCavernDecorations} from './cavernDecoration'

const worker = self as unknown as {
    postMessage(message: CavernDecorations, transfer: ArrayBuffer[]): void
    onmessage: (event: MessageEvent<CavernChunkPosition & {recipe: CavernDecorationRecipe; grid: CavernGrid}>) => void
}

worker.onmessage = ({data: {recipe, x, z, grid}}) => {
    const result = buildCavernDecorations(recipe, x, z, grid)
    const {rocks, mist, webs} = result
    worker.postMessage(result, [rocks.positions.buffer, rocks.indices.buffer, rocks.normals.buffer, rocks.surface.buffer, rocks.ranges.buffer, rocks.biomeWeights.buffer,
        mist.positions.buffer, mist.indices.buffer, mist.uvs.buffer, mist.opacity.buffer, mist.ranges.buffer,
        webs.positions.buffer, webs.lineLengths.buffer, webs.groups.buffer])
}
