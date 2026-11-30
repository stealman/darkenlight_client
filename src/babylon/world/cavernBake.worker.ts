import {CAVERN_CHUNK_SIZE, cavernChunkOrigin, type CavernChunk, type CavernGrid, type CavernWorkerRequest, type CavernWorkerResult} from './cavernChunks'
import {CAVERN_SHELL_MARGIN, prepareRockyCavern, type CavernDetail, type CavernLayout} from './rockyCavernSurface'

type ChunkPosition = {x: number; z: number}
let pending: ChunkPosition[] = []
let build: ReturnType<typeof prepareRockyCavern>
let detail: CavernDetail

function prioritize(x: number, z: number) {
    const distance = (chunk: ChunkPosition) => (chunk.x + CAVERN_CHUNK_SIZE / 2 - x) ** 2 + (chunk.z + CAVERN_CHUNK_SIZE / 2 - z) ** 2
    pending.sort((a, b) => distance(b) - distance(a))
}

function findChunks({tiles}: CavernLayout) {
    const width = tiles.length, depth = tiles[0]?.length ?? 0
    const margin = CAVERN_SHELL_MARGIN
    const chunks: ChunkPosition[] = []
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
    const step = grid.subdivisions / 2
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
        if (a >= 0 && b >= 0 && c >= 0) indices.push(a, b, c)
        if (b >= 0 && d >= 0 && c >= 0) indices.push(b, d, c)
    }
    return {positions: new Float32Array(positions), indices: new Uint16Array(indices), y}
}

function buildNormals(positions: number[], indices: number[], edgeNormals: number[]) {
    const normals = new Float32Array(positions.length)
    for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
        const ux = positions[a] - positions[b], uy = positions[a + 1] - positions[b + 1], uz = positions[a + 2] - positions[b + 2]
        const vx = positions[c] - positions[b], vy = positions[c + 1] - positions[b + 1], vz = positions[c + 2] - positions[b + 2]
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
        const length = Math.sqrt(x * x + y * y + z * z)
        if (length === 0) continue
        const nx = x / length, ny = y / length, nz = z / length
        normals[a] += nx; normals[a + 1] += ny; normals[a + 2] += nz
        normals[b] += nx; normals[b + 1] += ny; normals[b + 2] += nz
        normals[c] += nx; normals[c + 1] += ny; normals[c + 2] += nz
    }
    for (let i = 0; i < normals.length; i += 3) {
        const x = normals[i], y = normals[i + 1], z = normals[i + 2]
        const length = Math.sqrt(x * x + y * y + z * z)
        if (length === 0) continue
        normals[i] = x / length
        normals[i + 1] = y / length
        normals[i + 2] = z / length
    }
    for (let i = 0; i < edgeNormals.length; i += 4) {
        const index = edgeNormals[i]
        normals[index] = edgeNormals[i + 1]
        normals[index + 1] = edgeNormals[i + 2]
        normals[index + 2] = edgeNormals[i + 3]
    }
    return normals
}

const worker = self as unknown as {postMessage(message: CavernWorkerResult, transfer: ArrayBuffer[]): void; onmessage: (event: MessageEvent<CavernWorkerRequest>) => void}

function bakeNext() {
    const next = pending.pop()
    if (!next) { worker.postMessage({type: 'complete'}, []); return }
    const {x, z} = next
    const {positions, indices, surface, edgeNormals, mistPositions, mistUvs, mistIndices, grid} = build(detail,
        {minX: x, minZ: z, maxX: x + CAVERN_CHUNK_SIZE, maxZ: z + CAVERN_CHUNK_SIZE}, true)
    const normals = buildNormals(positions, indices, edgeNormals)
    const rock = {positions: new Float32Array(positions), indices: new Uint16Array(indices), normals, surface: new Float32Array(surface)}
    const mist = {positions: new Float32Array(mistPositions), indices: new Uint16Array(mistIndices), uvs: new Float32Array(mistUvs)}
    const shadow = shadowGeometry(grid!, x + CAVERN_CHUNK_SIZE / 2, z + CAVERN_CHUNK_SIZE / 2)
    worker.postMessage({type: 'chunk', chunk: {x, z, grid: grid!, rock, mist, shadow}}, [
        grid!.heights.buffer, grid!.walkable.buffer, rock.positions.buffer, rock.indices.buffer, normals.buffer, rock.surface.buffer,
        mist.positions.buffer, mist.indices.buffer, mist.uvs.buffer, shadow.positions.buffer, shadow.indices.buffer,
    ])
    setTimeout(bakeNext, 0)
}

worker.onmessage = ({data}) => {
    if (data.type === 'prioritize') { prioritize(data.x, data.z); return }
    detail = data.detail
    build = prepareRockyCavern(data.layout)
    pending = findChunks(data.layout)
    prioritize(data.x, data.z)
    bakeNext()
}
