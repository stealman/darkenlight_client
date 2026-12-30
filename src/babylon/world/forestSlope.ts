import { Matrix, Mesh, VertexData } from '@babylonjs/core'
import type { Scene, Texture, TransformNode, Vector2 } from '@babylonjs/core'
import type { TerrainPreviewSlopes } from '@/adminUtils/terrainPreviewSlopes'
import { FoliageManager } from './foliageManager'

// Each instance follows one strip of the terrain grid. Both meshes split their
// quads on the same diagonal, so the litter stays flush even on curved ramps.
export function createForestSlopeMesh(scene: Scene, parent: TransformNode, atlas: Texture) {
    const mesh = new Mesh('forestSlopeLitter', scene, parent)
    const data = new VertexData()
    const positions: number[] = [], indices: number[] = [], normals: number[] = [], uvs: number[] = []
    for (let i = 0; i <= 4; i++) {
        positions.push(0, 0, i, 1, 0, i)
        normals.push(0, 1, 0, 0, 1, 0)
        uvs.push(0, 0, 0, 0)
        const a = i * 2
        if (i < 4) indices.push(a, a + 1, a + 3, a + 3, a + 2, a)
    }
    data.positions = positions
    data.normals = normals
    data.indices = indices
    data.uvs = uvs
    data.applyToMesh(mesh)
    const material = FoliageManager.createMaterial(scene, 'forestSlopeMaterial', atlas)
    // Transposing a strip reverses winding. Both orientations use upward normals.
    material.twoSidedLighting = false
    for (const kind of stripAttributes) material.AddAttribute(kind)
    material.Vertex_Definitions(`
        attribute vec2 uvc;
        ${stripAttributes.map(kind => 'attribute vec4 ' + kind + ';').join('\n')}
        varying vec2 vLitterUV;
    `)
    material.Vertex_Before_PositionUpdated(`
        int row = int(min(position.z, 3.0));
        vec4 heights = mix(litterLeft, litterRight, position.x);
        float h = position.z == 4.0 ? mix(litterEnds.x, litterEnds.y, position.x) : heights[row];
        float z = position.z == 4.0 ? 1.0 : litterRows[row];
        positionUpdated = vec3(mix(litterSpan.x, litterSpan.y, position.x), h, litterSpan.z + z);
        if (litterSpan.w > .5) positionUpdated.xz = positionUpdated.zx;
        vec2 axis = litterEnds.zw;
        vLitterUV = vec2(dot(positionUpdated.xz, axis), dot(positionUpdated.xz, vec2(-axis.y, axis.x))) + .5;
        uvUpdated = vLitterUV;
        ${material.CustomParts.Vertex_Before_PositionUpdated}
    `)
    material.Fragment_Definitions('varying vec2 vLitterUV;')
    material.Fragment_MainBegin('if (any(greaterThan(abs(vLitterUV - .5), vec2(.5)))) discard;')
    mesh.material = material
    mesh.isPickable = false
    mesh.setEnabled(false)
    return mesh
}

const stripAttributes = ['litterSpan', 'litterRows', 'litterLeft', 'litterRight', 'litterEnds']
const flat = [0, 1]

export function forestSlopeBatch() {
    const matrices: Matrix[] = [], uv: Vector2[] = []
    const attributes = stripAttributes.map(kind => ({kind, stride: 4, values: [] as number[]}))
    const [span, rows, left, right, ends] = attributes.map(a => a.values)
    function add(tileX: number, tileZ: number, top: number, grid: ReturnType<TerrainPreviewSlopes['surfaceGrid']>,
        x: number, z: number, cell: Vector2, axisX: number, axisZ: number, radius: number) {
        // A straight slope only needs one strip, whichever way it runs.
        const swap = !!grid && grid.xs.length > grid.zs.length
        const xs = (swap ? grid?.zs : grid?.xs) ?? flat, zs = (swap ? grid?.xs : grid?.zs) ?? flat
        const dx = (swap ? tileZ - z : tileX - x) - .5, dz = (swap ? tileX - x : tileZ - z) - .5
        const u = swap ? axisZ : axisX, v = swap ? axisX : axisZ
        const heights = grid?.heights
        for (let i = 0; i < xs.length - 1; i++) {
            const x0 = dx + xs[i], x1 = dx + xs[i + 1]
            if (x1 <= -radius || x0 >= radius) continue
            // Reject strips that only touch the empty corners of the rotated bounding box.
            const mid = (x0 + x1) * .5, half = (x1 - x0) * .5
            if (Math.abs(mid * u + (dz + .5) * v) > .5 + half * Math.abs(u) + .5 * Math.abs(v)
                || Math.abs(mid * v - (dz + .5) * u) > .5 + half * Math.abs(v) + .5 * Math.abs(u)) continue
            matrices.push(Matrix.Translation(x, top + .011, z))
            uv.push(cell)
            span.push(x0, x1, dz, Number(swap))
            // Collapse unused rows onto the last sample on straight or lower-detail tiles.
            for (let j = 0; j <= 4; j++) {
                const k = Math.min(j, zs.length - 1)
                const a = heights ? (swap ? heights[k][i] : heights[i][k]) - top : 0
                const b = heights ? (swap ? heights[k][i + 1] : heights[i + 1][k]) - top : 0
                if (j === 4) ends.push(a, b, axisX, axisZ)
                else {
                    rows.push(zs[k])
                    left.push(a)
                    right.push(b)
                }
            }
        }
    }
    return {add, matrices, uv, attributes}
}
