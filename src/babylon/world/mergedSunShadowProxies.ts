import { Mesh, VertexBuffer, VertexData } from '@babylonjs/core'
import type { TransformNode } from '@babylonjs/core'
import { Lights } from '@/babylon/scene/lights'
import { isShadowCasterBoundsInRange } from '@/babylon/scene/lighting/meshLighting'

const CHUNK_SIZE = 32
const MAX_PAGE_VERTICES = 65535
const MATRIX_SIZE = 16

type ProxyGeometry = {positions: ArrayLike<number>; indices: ArrayLike<number>}
type Placement = {geometry: ProxyGeometry; matrix: Float32Array; chunk: ShadowChunk}
type ShadowChunk = {key: string; placements: Set<Placement>; meshes: Mesh[]}

class MergedShadowPool {
    private readonly chunks = new Map<string, ShadowChunk>()
    private readonly dirty = new Set<ShadowChunk>()
    private queued = false

    constructor(private readonly parent: TransformNode, private readonly allLights: boolean) {}

    chunkAt(x: number, z: number) {
        const key = `${Math.floor(x / CHUNK_SIZE)}.${Math.floor(z / CHUNK_SIZE)}`
        let chunk = this.chunks.get(key)
        if (!chunk) {
            chunk = {key, placements: new Set(), meshes: []}
            this.chunks.set(key, chunk)
        }
        return chunk
    }

    markDirty(chunk: ShadowChunk) {
        const scene = this.parent.getScene()
        if (scene.isDisposed) return
        this.dirty.add(chunk)
        if (this.queued) return
        this.queued = true
        scene.onBeforeRenderObservable.addOnce(() => this.flush())
    }

    private flush() {
        this.queued = false
        for (const chunk of this.dirty) this.rebuild(chunk)
        this.dirty.clear()
        if (this.allLights) {
            Lights.updateActorStaticShadowCasters()
            Lights.invalidateStaticShadowMaps()
        }
    }

    private rebuild(chunk: ShadowChunk) {
        let page: Placement[] = []
        let vertices = 0, indexCount = 0, meshIndex = 0
        const upload = () => {
            if (!page.length) return
            const positions = new Float32Array(vertices * 3)
            const indices = new Uint16Array(indexCount)
            let vertexOffset = 0, indexOffset = 0
            for (const {geometry, matrix: m} of page) {
                for (let i = 0; i < geometry.positions.length; i += 3) {
                    const x = geometry.positions[i], y = geometry.positions[i + 1], z = geometry.positions[i + 2]
                    const dst = vertexOffset * 3 + i
                    positions[dst] = x * m[0] + y * m[4] + z * m[8] + m[12]
                    positions[dst + 1] = x * m[1] + y * m[5] + z * m[9] + m[13]
                    positions[dst + 2] = x * m[2] + y * m[6] + z * m[10] + m[14]
                }
                for (let i = 0; i < geometry.indices.length; i++) indices[indexOffset++] = geometry.indices[i] + vertexOffset
                vertexOffset += geometry.positions.length / 3
            }
            this.upload(chunk, meshIndex++, positions, indices)
            page = []
            vertices = indexCount = 0
        }
        for (const placement of chunk.placements) {
            const count = placement.geometry.positions.length / 3
            if (vertices + count > MAX_PAGE_VERTICES) upload()
            vertices += count
            indexCount += placement.geometry.indices.length
            page.push(placement)
        }
        upload()
        for (const mesh of chunk.meshes.splice(meshIndex)) {
            Lights.removeShadowCaster(mesh, this.allLights, this.allLights)
            mesh.dispose()
        }
        if (!meshIndex) this.chunks.delete(chunk.key)
    }

    private upload(chunk: ShadowChunk, index: number, positions: Float32Array, indices: Uint16Array) {
        const scene = this.parent.getScene()
        const data = new VertexData()
        data.positions = positions
        data.indices = indices
        const existing = chunk.meshes[index]
        if (existing) {
            data.applyToMesh(existing)
            existing.computeWorldMatrix(true)
            return
        }
        const mesh = new Mesh(`mergedShadowProxies.${this.allLights ? 'all' : 'sun'}.${chunk.key}.${index}`, scene)
        mesh.parent = this.parent
        mesh.layerMask = 0
        mesh.isPickable = false
        data.applyToMesh(mesh)
        mesh.computeWorldMatrix(true)
        chunk.meshes.push(mesh)
        Lights.addShadowCaster(mesh, this.allLights, this.allLights, false, true, this.allLights
            ? (position, rangeSquared) => isShadowCasterBoundsInRange(mesh, position, rangeSquared) : undefined)
    }
}

class MergedShadowSource {
    private readonly placements: Placement[] = []

    constructor(private readonly pool: MergedShadowPool, private readonly geometry: ProxyGeometry) {}

    flush(matrices: Float32Array, count: number) {
        this.updateRange(matrices, 0, count)
        while (this.placements.length > count) {
            const placement = this.placements.pop()!
            placement.chunk.placements.delete(placement)
            this.pool.markDirty(placement.chunk)
        }
    }

    updateRange(matrices: Float32Array, first: number, count: number) {
        for (let index = first; index < first + count; index++) {
            const offset = index * MATRIX_SIZE
            const old = this.placements[index]
            if (old?.matrix.every((value, i) => value === matrices[offset + i])) continue
            const matrix = matrices.subarray(offset, offset + MATRIX_SIZE)
            const chunk = this.pool.chunkAt(matrix[12], matrix[14])
            if (!old) {
                const placement = {geometry: this.geometry, matrix: new Float32Array(matrix), chunk}
                this.placements[index] = placement
                chunk.placements.add(placement)
            } else {
                if (old.chunk !== chunk) {
                    old.chunk.placements.delete(old)
                    this.pool.markDirty(old.chunk)
                    old.chunk = chunk
                    chunk.placements.add(old)
                }
                old.matrix.set(matrix)
            }
            this.pool.markDirty(chunk)
        }
    }
}

const pools = new WeakMap<TransformNode, Map<boolean, MergedShadowPool>>()

export function createMergedShadowSource(mesh: Mesh, parent: TransformNode, allLights: boolean, proxy?: ProxyGeometry) {
    const positions = proxy?.positions ?? mesh.getVerticesData(VertexBuffer.PositionKind)
    const indices = proxy?.indices ?? mesh.getIndices()
    if (!positions?.length || !indices?.length || positions.length / 3 > MAX_PAGE_VERTICES) return

    let parentPools = pools.get(parent)
    if (!parentPools) {
        parentPools = new Map()
        pools.set(parent, parentPools)
    }
    let pool = parentPools.get(allLights)
    if (!pool) {
        pool = new MergedShadowPool(parent, allLights)
        parentPools.set(allLights, pool)
    }
    const source = new MergedShadowSource(pool, {positions, indices})
    mesh.onDisposeObservable.addOnce(() => source.flush(new Float32Array(0), 0))
    return source
}
