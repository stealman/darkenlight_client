import {CAVERN_CHUNK_SIZE, type CavernChunkPosition, type CavernWorkerRequest, type CavernWorkerResult} from './cavernChunks'
import {findCavernChunks, prepareCavernChunks} from './cavernChunkBaker'
import type {CavernDetail} from './rockyCavernSurface'

let pending: CavernChunkPosition[] = []
let build: ReturnType<typeof prepareCavernChunks>
let detail: CavernDetail

function prioritize(x: number, z: number) {
    const distance = (chunk: CavernChunkPosition) => (chunk.x + CAVERN_CHUNK_SIZE / 2 - x) ** 2 + (chunk.z + CAVERN_CHUNK_SIZE / 2 - z) ** 2
    pending.sort((a, b) => distance(b) - distance(a))
}

const worker = self as unknown as {postMessage(message: CavernWorkerResult, transfer: ArrayBuffer[]): void; onmessage: (event: MessageEvent<CavernWorkerRequest>) => void}

function bakeNext() {
    const next = pending.pop()
    if (!next) { worker.postMessage({type: 'complete'}, []); return }
    const chunk = build(detail, next)
    const {grid, rock, decorations, shadow} = chunk
    worker.postMessage({type: 'chunk', chunk}, [
        grid.heights.buffer, grid.walkable.buffer, rock.positions.buffer, rock.indices.buffer, rock.normals.buffer,
        rock.surface.buffer, rock.ranges.buffer, rock.biomeWeights.buffer,
        decorations.rocks.buffer, decorations.mist.buffer, shadow.positions.buffer, shadow.indices.buffer,
    ])
    setTimeout(bakeNext, 0)
}

worker.onmessage = ({data}) => {
    if (data.type === 'prioritize') { prioritize(data.x, data.z); return }
    detail = data.detail
    pending = findCavernChunks(data.layout)
    worker.postMessage({type: 'index', chunks: pending}, [])
    build = prepareCavernChunks(data.layout)
    prioritize(data.x, data.z)
    bakeNext()
}
