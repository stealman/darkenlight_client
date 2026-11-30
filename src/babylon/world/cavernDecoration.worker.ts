import type {CavernDecorationRecipe, CavernDecorations} from './cavernChunks'
import {buildCavernDecorations} from './cavernDecoration'

const worker = self as unknown as {
    postMessage(message: CavernDecorations, transfer: ArrayBuffer[]): void
    onmessage: (event: MessageEvent<CavernDecorationRecipe>) => void
}

worker.onmessage = ({data}) => {
    const result = buildCavernDecorations(data)
    const {rocks, mist} = result
    worker.postMessage(result, [rocks.positions.buffer, rocks.indices.buffer, rocks.normals.buffer, rocks.surface.buffer,
        mist.positions.buffer, mist.indices.buffer, mist.uvs.buffer])
}
