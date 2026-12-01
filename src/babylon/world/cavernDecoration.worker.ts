import type {CavernChunkPosition, CavernDecorationRecipe, CavernDecorations} from './cavernChunks'
import {buildCavernDecorations} from './cavernDecoration'

const worker = self as unknown as {
    postMessage(message: CavernDecorations, transfer: ArrayBuffer[]): void
    onmessage: (event: MessageEvent<CavernChunkPosition & {recipe: CavernDecorationRecipe}>) => void
}

worker.onmessage = ({data: {recipe, x, z}}) => {
    const result = buildCavernDecorations(recipe, x, z)
    const {rocks, mist} = result
    worker.postMessage(result, [rocks.positions.buffer, rocks.indices.buffer, rocks.normals.buffer, rocks.surface.buffer, rocks.ranges.buffer, rocks.biomeWeights.buffer,
        mist.positions.buffer, mist.indices.buffer, mist.uvs.buffer, mist.ranges.buffer])
}
