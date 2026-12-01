import {Mesh, VertexBuffer, VertexData} from '@babylonjs/core'
import type {TransformNode} from '@babylonjs/core'
import {Lights} from '@/babylon/scene/lights'
import {configureTerrainWater} from './terrainWaterMaterial'
import type {CavernWaterGeometry} from './cavernWaterLayout'

export class CavernWaterSurface {
    readonly mesh
    private parts: readonly CavernWaterGeometry[] = []

    constructor(parent: TransformNode) {
        this.mesh = new Mesh('cavernWater', parent.getScene())
        this.mesh.parent = parent
        this.mesh.alphaIndex = 5
        this.mesh.isPickable = false
        this.mesh.setEnabled(false)
        configureTerrainWater(this.mesh, 'cavernWater', undefined, true)
        Lights.registerSharedLightMesh(this.mesh)
        this.mesh.onDisposeObservable.addOnce(() => Lights.unregisterSharedLightMesh(this.mesh))
    }

    render(parts: readonly CavernWaterGeometry[], shadows: boolean) {
        this.mesh.receiveShadows = shadows
        this.mesh.setEnabled(parts.length > 0)
        if (!parts.length || parts.length === this.parts.length && parts.every((part, i) => part === this.parts[i])) return
        this.parts = parts
        const vertexCount = parts.reduce((sum, part) => sum + part.depths.length, 0)
        const indexCount = parts.reduce((sum, part) => sum + part.indices.length, 0)
        const positions = new Float32Array(vertexCount * 3), normals = new Float32Array(vertexCount * 3)
        const indices = vertexCount > 65536 ? new Uint32Array(indexCount) : new Uint16Array(indexCount)
        const depths = new Float32Array(vertexCount)
        let vertex = 0, index = 0
        for (const part of parts) {
            positions.set(part.positions, vertex * 3)
            depths.set(part.depths, vertex)
            for (const source of part.indices) indices[index++] = vertex + source
            vertex += part.depths.length
        }
        for (let i = 1; i < normals.length; i += 3) normals[i] = 1
        const data = new VertexData()
        data.positions = positions
        data.normals = normals
        data.indices = indices
        data.applyToMesh(this.mesh)
        this.mesh.setVerticesData('cavernWaterDepth', depths, false, 1)
    }
}
