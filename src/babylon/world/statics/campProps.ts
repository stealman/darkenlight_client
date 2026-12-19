import {Color3, VertexData} from '@babylonjs/core'
import props from './campProps.json'

export type CampProp = keyof typeof props

// Blender interleaves position, UV, sRGB tint, camp surface and baked occlusion.
export function appendCampProp(name: CampProp, indices: number[], base: number,
    append: (x: number, y: number, z: number, u: number, v: number, color: Color3, surface: number) => void) {
    const {vertices, indices: triangles} = props[name]
    const color = new Color3()
    for (let i = 0; i < vertices.length; i += 8) {
        const rgb = vertices[i+5]
        color.set((rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255)
        color.toLinearSpaceToRef(color)
        color.scaleInPlace(vertices[i+7])
        append(vertices[i], vertices[i+1], vertices[i+2], vertices[i+3], vertices[i+4], color, vertices[i+6])
    }
    for (const index of triangles) indices.push(base + index)
}

// Interactive lids need their own transform. Normalize both pieces for the block
// contact shader, with UVs relative to the wood cell supplied by the instance.
export function barrelGeometry(name: 'barrel' | 'lid', ironU: number, ironV: number) {
    const positions: number[] = [], indices: number[] = [], uvs: number[] = [], colors: number[] = [], normals: number[] = []
    const lid = name === 'lid'
    appendCampProp(name, indices, 0, (x, y, z, u, v, tint, surface) => {
        positions.push(x / .70, (y - (lid ? .86 : .41)) / (lid ? .08 : .82), z / .70)
        const iron = surface === 5
        uvs.push(.04 + u * .92 + (iron ? ironU : 0), .04 + v * .92 + (iron ? ironV : 0))
        const strength = iron ? 6 : 3.3
        colors.push(Math.min(1.3, tint.r * strength), Math.min(1.2, tint.g * strength * (iron ? 1 : 1.93)),
            Math.min(1, tint.b * strength * (iron ? .87 : 3.4)), 1)
    })
    VertexData.ComputeNormals(positions, indices, normals)
    const data = new VertexData()
    Object.assign(data, {positions, indices, normals, uvs, colors})
    return data
}
