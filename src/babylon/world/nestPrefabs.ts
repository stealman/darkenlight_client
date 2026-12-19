import { Color3, type Mesh, VertexData } from '@babylonjs/core'
import type { CavernDetail } from './rockyCavernSurface'
import prefabs from './nestPrefabs.json'

export type BeddingPart = 'burrow' | 'straw' | 'bones'

export const eggParts = ['cocoon', 'closed', 'broken'] as const
export type EggPart = typeof eggParts[number]

export function applyNestPrefab(mesh: Mesh, name: BeddingPart | EggPart, detail: CavernDetail = 'HIGH') {
    const egg = name === 'cocoon' || name === 'closed' || name === 'broken'
    const {positions, indices, shade, finish} = egg ? prefabs[name] : prefabs[detail][name]
    const data = new VertexData()
    data.positions = positions
    data.indices = indices
    data.normals = []
    VertexData.ComputeNormals(positions, indices, data.normals)
    if (egg) {
        data.applyToMesh(mesh)
        const surface = new Float32Array(finish.length * 2)
        for (let i = 0; i < finish.length; i++) {
            surface[i * 2] = finish[i]
            surface[i * 2 + 1] = shade[i] / 255
        }
        mesh.setVerticesData('eggSurface', surface, false, 2)
    } else {
        const colors = new Float32Array(finish.length * 4)
        const color = new Color3()
        for (let i = 0; i < finish.length; i++) {
            const rgb = finish[i]
            color.set((rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255)
            color.toLinearSpaceToRef(color)
            color.scaleInPlace(shade[i] / 255).toArray(colors, i * 4)
            colors[i * 4 + 3] = 1
        }
        data.colors = colors
        data.applyToMesh(mesh)
    }
}
