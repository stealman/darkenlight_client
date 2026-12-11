import { Mesh, MeshBuilder, VertexData } from '@babylonjs/core'
import type { Matrix, Scene, TransformNode } from '@babylonjs/core'
import { Lights } from '@/babylon/scene/lights'
import { createMergedShadowSource } from './mergedSunShadowProxies'
import { uploadWorldInstanceMatrixRange } from './worldInstanceBuffers'

type ShadowProxyRegistration = {
    registerCaster: (mesh: Mesh) => void
    trackBounds: boolean
    mergeWithWorldLights?: boolean
}

export class SunShadowProxyBatch {
    private matrices = new Float32Array(0)
    private count = 0
    private uploadedCount = 0
    private bufferChanged = false
    private readonly merged?: ReturnType<typeof createMergedShadowSource>

    constructor(private readonly mesh: Mesh, parent?: TransformNode, registration: boolean | ShadowProxyRegistration = false) {
        if (parent) mesh.parent = parent
        mesh.layerMask = 0
        mesh.isPickable = false
        mesh.doNotSyncBoundingInfo = typeof registration === 'boolean' || !registration.trackBounds
        mesh.setEnabled(false)
        const mergeAllLights = typeof registration === 'boolean' ? registration : registration.mergeWithWorldLights
        if (parent && mergeAllLights !== undefined) {
            this.merged = createMergedShadowSource(mesh, parent, mergeAllLights)
            if (this.merged) return
        }
        if (typeof registration === 'boolean') Lights.addShadowCaster(mesh, registration, registration)
        else registration.registerCaster(mesh)
    }

    get scene() { return this.mesh.getScene() }
    get length() { return this.count }

    clear() {
        this.count = 0
    }

    add(matrix: Matrix) {
        const offset = this.count * 16
        if (offset >= this.matrices.length) {
            const larger = new Float32Array(Math.max(16 * 8, this.matrices.length * 2))
            larger.set(this.matrices)
            this.matrices = larger
            this.bufferChanged = true
        }
        matrix.copyToArray(this.matrices, offset)
        this.count++
    }

    set(index: number, matrix: Matrix) {
        matrix.copyToArray(this.matrices, index * 16)
        if (!this.bufferChanged && index < this.uploadedCount) {
            if (this.merged) this.merged.updateRange(this.matrices, index, 1)
            else uploadWorldInstanceMatrixRange(this.mesh, this.matrices, index, index + 1)
        }
    }

    raise(start: number, count: number, height: number) {
        for (let i = start; i < start + count; i++) this.matrices[i * 16 + 13] += height
        if (!this.bufferChanged && start + count <= this.uploadedCount) {
            if (this.merged) this.merged.updateRange(this.matrices, start, count)
            else uploadWorldInstanceMatrixRange(this.mesh, this.matrices, start, start + count)
        }
    }

    flush() {
        const {mesh, count} = this
        if (count === 0 && this.uploadedCount === 0) return
        if (this.merged) {
            this.merged.flush(this.matrices, count)
            this.uploadedCount = count
            this.bufferChanged = false
            return
        }
        if (count > 0 && this.bufferChanged) {
            const skipBounds = mesh.doNotSyncBoundingInfo
            mesh.doNotSyncBoundingInfo = true
            mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false)
            mesh.doNotSyncBoundingInfo = skipBounds
        }
        // Babylon uses the current instance count to size an update of the existing buffer.
        mesh.thinInstanceCount = count
        if (count > 0) {
            if (!this.bufferChanged) mesh.thinInstanceBufferUpdated('matrix')
            this.bufferChanged = false
            if (!mesh.doNotSyncBoundingInfo) mesh.thinInstanceRefreshBoundingInfo()
        }
        if ((count > 0) !== (this.uploadedCount > 0)) mesh.setEnabled(count > 0)
        this.uploadedCount = count
    }
}

export const StaticSunShadowBoxes = {
    walls: [] as Matrix[],
    buildings: [] as Matrix[],
    batch: null as SunShadowProxyBatch | null,

    initialize(scene: Scene, parent: TransformNode) {
        this.walls.length = 0
        this.buildings.length = 0
        const batch = this.batch = new SunShadowProxyBatch(MeshBuilder.CreateBox('staticSunShadowBoxes', {size: 1}, scene), parent)
        scene.onDisposeObservable.addOnce(() => {
            if (this.batch !== batch) return
            this.batch = null
            this.walls.length = 0
            this.buildings.length = 0
        })
    },

    flush() {
        const batch = this.batch
        if (!batch) return
        batch.clear()
        for (const matrix of this.walls) batch.add(matrix)
        for (const matrix of this.buildings) batch.add(matrix)
        batch.flush()
    },
}

export function createSunShadowGable(scene: Scene, parent: TransformNode, allLights = false) {
    const mesh = new Mesh(allLights ? 'humanHouseShadowRoofs' : 'buildingGableSunShadows', scene)
    const positions = [-.5, 0, -.5, -.5, 0, .5, -.5, 1, 0, .5, 0, -.5, .5, 0, .5, .5, 1, 0]
    const indices = [0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 4]
    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)
    const geometry = new VertexData()
    geometry.positions = positions
    geometry.indices = indices
    geometry.normals = normals
    geometry.applyToMesh(mesh)
    return new SunShadowProxyBatch(mesh, parent, allLights)
}
