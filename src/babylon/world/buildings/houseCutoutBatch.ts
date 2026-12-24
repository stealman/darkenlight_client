import type { Material, Mesh, Vector2 } from '@babylonjs/core'
import { Lights } from '@/babylon/scene/lights'
import { updateWorldInstanceBuffers, uploadWorldInstanceMatrixRange } from '../worldInstanceBuffers'
import type { Prefab } from '../worldRenderer'

// The source keeps its instance indices for animated doors and GM movement.
// Split out only intersecting parts, and move their opaque copies beyond the view.
export class HouseCutoutBatch {
    readonly candidates: number[] = []
    private readonly active = new Set<number>()
    private readonly matrices: Prefab['matrices'] = []
    private readonly uv: Vector2[] = []
    private readonly attributes = new Map<string, Float32Array>()
    readonly mesh: Mesh
    private material?: Material
    private dirty = false
    private waitingForShader = false

    constructor(private readonly source: Prefab, name: string,
        private readonly createMaterial: () => Material, private readonly attributeNames: readonly string[],
        private readonly maskUvOffset = 0) {
        const mesh = this.mesh = source.mesh.clone(name, source.mesh.parent, true)!
        // Babylon stores custom thin-instance attributes on the geometry.
        mesh.makeGeometryUnique()
        // Geometry.copy goes through VertexData, which drops custom vertex
        // streams such as the face coordinates used to shade stone bevels.
        for (const kind of source.mesh.getVerticesDataKinds()) {
            if (mesh.isVerticesDataPresent(kind)) continue
            const buffer = source.mesh.getVertexBuffer(kind)
            if (!buffer || buffer.getIsInstanced()) continue
            const data = source.mesh.getVerticesData(kind)
            if (data) mesh.setVerticesData(kind, data, false, buffer.getSize())
        }
        mesh.doNotSyncBoundingInfo = true
        mesh.isPickable = false
        mesh.alwaysSelectAsActiveMesh = true
        mesh.setEnabled(false)
        mesh.onDisposeObservable.addOnce(() => {
            Lights.unregisterSharedLightMesh(mesh)
            this.material?.dispose()
        })
    }

    invalidateMaterial() {
        this.reset()
        this.material?.dispose()
        this.material = undefined
    }

    reset() {
        this.candidates.length = 0
        this.active.clear()
        this.dirty = false
        this.disable()
    }

    private disable() {
        if (!this.mesh.isEnabled(false) && !this.waitingForShader) return
        this.mesh.setEnabled(false)
        this.mesh.thinInstanceCount = 0
        Lights.unregisterSharedLightMesh(this.mesh)
        this.waitingForShader = false
    }

    updateSourceTransforms(start: number, count: number) {
        const {matrices, mesh, matrixBuffer} = this.source
        if (!count || start + count > mesh.thinInstanceCount) return
        for (let i = start; i < start + count; i++) {
            matrices[i].copyToArray(matrixBuffer, i * 16)
            if (this.active.has(i)) {
                if (!this.maskUvOffset) matrixBuffer[i * 16 + 13] = 1e6
                this.dirty = true
            }
        }
        uploadWorldInstanceMatrixRange(mesh, matrixBuffer, start, start + count)
    }

    apply() {
        const {active, candidates, source, mesh} = this
        if (!this.dirty && !this.waitingForShader && active.size === candidates.length && candidates.every(index => active.has(index))) return
        this.dirty = false
        if (!candidates.length) {
            this.hideOpaqueCopies(candidates)
            this.disable()
            return
        }

        this.matrices.length = this.uv.length = 0
        for (const index of candidates) {
            this.matrices.push(source.matrices[index])
            this.uv.push(source.uvData[index])
        }
        updateWorldInstanceBuffers(mesh, this.matrices, this.uv, false)
        for (const name of this.attributeNames) {
            const buffer = source.mesh.getVertexBuffer(name)
            const from = buffer?.getData()
            if (!(from instanceof Float32Array)) continue
            const stride = buffer!.getSize()
            let data = this.attributes.get(name)
            const grow = !data || data.length < candidates.length * stride
            if (grow) {
                data = new Float32Array(Math.max(16, 2 * candidates.length) * stride)
                this.attributes.set(name, data)
            }
            for (let i = 0; i < candidates.length; i++) {
                const index = candidates[i] * stride
                for (let j = 0; j < stride; j++) data![i * stride + j] = from[index + j]
            }
            if (grow) mesh.thinInstanceSetBuffer(name, data!, stride, false)
            else mesh.thinInstanceBufferUpdated(name)
        }
        const material = this.material ??= this.createMaterial()
        if (!mesh.isEnabled(false) && !this.waitingForShader) {
            mesh.material = material
            Lights.registerSharedLightMesh(mesh)
        }
        // Asynchronous shader compilation must not leave a hole in the opaque house.
        if (material.isReady(mesh, true)) {
            this.hideOpaqueCopies(candidates)
            mesh.setEnabled(true)
            this.waitingForShader = false
        } else {
            this.hideOpaqueCopies([])
            mesh.setEnabled(false)
            this.waitingForShader = true
        }
    }

    private hideOpaqueCopies(indices: readonly number[]) {
        const {active, source} = this
        // A camera-only UV mask keeps opaque shadow casters in their original positions.
        if (this.maskUvOffset) {
            if (!active.size && !indices.length) return
            const uv = source.mesh.getVertexBuffer('uvc')!.getData() as Float32Array
            for (const i of active) uv[i * 2] = source.uvData[i].x
            active.clear()
            for (const i of indices) {
                uv[i * 2] = source.uvData[i].x + this.maskUvOffset
                active.add(i)
            }
            source.mesh.thinInstanceBufferUpdated('uvc')
            return
        }
        let first = Infinity, last = -1
        const change = (index: number, y: number) => {
            source.matrixBuffer[index * 16 + 13] = y
            first = Math.min(first, index)
            last = Math.max(last, index)
        }
        for (const index of active) change(index, source.matrices[index].m[13])
        active.clear()
        for (const index of indices) {
            change(index, 1e6)
            active.add(index)
        }
        if (last >= 0) uploadWorldInstanceMatrixRange(source.mesh, source.matrixBuffer, first, last + 1)
    }
}
