import {Matrix, Mesh, Quaternion, Vector3, VertexBuffer, VertexData, type TransformNode} from '@babylonjs/core'
import {PBRCustomMaterial} from '@babylonjs/materials'
import {Lights} from '@/babylon/scene/lights'
import {cavernLevelsAt, type CavernRandomizationConfig} from './cavernRandomization'
import type {IcePlacement, IceShape} from './cavernIceLayout'
import {terrainNoiseShader} from './terrainNoiseShader'

type Point = [number, number, number]

// Vertex-painted profiles keep the frosted edges legible without extra textures.
function iceGeometry(shape: IceShape) {
    const positions: number[] = [], colors: number[] = [], indices: number[] = []
    const vertex = (x: number, y: number, z: number, rgb: number, light = 1) => {
        positions.push(x, y, z)
        colors.push((rgb >> 16) / 255 * light, (rgb >> 8 & 255) / 255 * light, (rgb & 255) / 255 * light, 1)
        return positions.length / 3 - 1
    }
    const rings = (outline: number[][], profile: number[][]) => {
        const n = outline.length
        let last = -1
        for (const [radius, y, offset, rgb] of profile) {
            const start = positions.length / 3
            outline.forEach(([x, z, relief], i) => {
                vertex(x * radius, y + relief * radius, z * radius + offset, rgb, 0.90 + 0.1 * Math.sin(i * 7.7))
                if (last < 0) return
                const j = (i + 1) % n
                indices.push(last + i, start + i, start + j, last + i, start + j, last + j)
            })
            last = start
        }
    }
    if (shape === 'floe') {
        rings([[-1,-0.23,0.06],[-0.49,-0.94,0.04],[0.18,-1,0.1],[0.93,-0.66,0.03],
            [0.74,0.46,0.10],[0.30,1,0.05],[-0.81,0.59,0.01]], [
            [0,0.09,0,0x193e59], [0.64,0.05,0,0x295a78], [0.86,0.12,0,0x4c85a7],
            [0.94,0.17,0,0xe5faff], [1,0,0,0xbce7ff], [0.93,-1,0,0x305672],
        ])
    } else if (shape === 'icicle') {
        // The broad root extends into the bank. The tip hangs off its outer lip.
        rings([[1,0,0],[0.5,0.5,0.03],[-0.5,0.46,0],[-1,0,0.02],[-0.6,-0.6,0],[0.53,-0.58,0]], [
            [0,0.15,0.32,0x91b3c9], [1,0.03,0.37,0xc4e5ef], [0.73,-0.11,0.61,0x76a6be],
            [0.40,-0.29,0.79,0x477793], [0.17,-0.66,0.9,0x9fcee7], [0,-1,0.95,0xeafcff],
        ])
    } else if (shape === 'shelf') {
        rings([[-0.82,-0.24,0],[-0.52,-0.48,0.06],[0.61,-0.36,0],[0.95,0.14,-0.06],
            [1,0.46,0.01],[0.74,0.77,-0.09],[0.45,0.86,0.04],[0.19,1,0.01],[-0.24,0.96,-0.07],
            [-0.62,0.81,0.04],[-0.98,0.44,0],[-0.91,0.12,0.07]], [
            [0,0.48,0.07,0x3b4557], [0.36,0.38,0,0x748398], [0.52,0.29,0,0xaeb9c4],
            [0.69,0.18,0,0x818ca0], [0.84,0.15,0,0xc0cbd3], [0.92,0.11,0,0xdde8ee],
            [1,0,0,0xf0f6f7], [0.97,-0.15,0,0xa3aab1], [0.32,-0.55,0,0x525763], [0,-0.55,0,0x3e4350],
        ])
    } else {
        // A small fan of pinnate fronds. Each leaflet has a raised central vein.
        const blade = (a: Point, b: Point, angle: number, width: number, root: number) => {
            const x = a[0] * 0.58 + b[0] * 0.42, y = a[1] * 0.58 + b[1] * 0.42, z = a[2] * 0.58 + b[2] * 0.42
            const dx = Math.cos(angle) * width, dz = Math.sin(angle) * width
            const i = vertex(...a, root)
            vertex(x - dx, y, z - dz, 0x91bacb)
            vertex(x, y + width, z, 0xd7f0ff)
            vertex(x + dx, y, z + dz, 0xb9d7ea)
            vertex(...b, 0xf6ffff)
            indices.push(i,i+1,i+2, i+2,i+1,i+4, i,i+2,i+3, i+3,i+2,i+4)
        }
        for (let i = 0; i < 6; i++) {
            const angle = i * 2.4, dx = Math.cos(angle), dz = Math.sin(angle)
            const spread = [0.14,0.54,0.63,0.41,0.66,0.35][i]
            const height = [1,0.65,0.47,0.81,0.54,0.73][i]
            const point = (t: number, side = 0): Point =>
                [dx * spread * t - dz * side, height * t, dz * spread * t + dx * side]
            blade(point(-0.15), point(1), angle + Math.PI / 2, 0.061, 0x365568)
            for (let j = 0; j < 5; j++) {
                const t = 0.23 + j * 0.12, side = (j % 2 ? 1 : -1) * (0.25 - t * 0.17)
                blade(point(t), point(t + 0.23, side), angle + 0.65, 0.061 - j * 0.004, 0x61879a)
            }
        }
    }
    const data = new VertexData()
    data.positions = positions
    data.colors = colors
    data.indices = indices
    data.normals = []
    VertexData.ComputeNormals(positions, indices, data.normals)
    return data
}

export class CavernIceScenery {
    private readonly batches = new Map<IceShape, Mesh>()
    private readonly active = new Set<IcePlacement[]>()

    constructor(private readonly parent: TransformNode) {}

    setActive(sites: IcePlacement[], enabled: boolean, config?: CavernRandomizationConfig) {
        if (!sites.length) return
        if (enabled) this.active.add(sites)
        else this.active.delete(sites)
        for (const shape of new Set(sites.map(site => site.shape))) this.refresh(shape, config)
    }

    refreshPlants(config?: CavernRandomizationConfig) {
        if (this.active.size) this.refresh('fern', config)
    }

    private refresh(shape: IceShape, config?: CavernRandomizationConfig) {
        const matrices: number[] = [], shades: number[] = []
        const rotation = new Quaternion(), scale = new Vector3(), position = new Vector3(), matrix = Matrix.Identity()
        for (const sites of this.active) for (const site of sites) {
            if (site.shape !== shape) continue
            const {x, y, z, shade} = site
            if (site.threshold && cavernLevelsAt(config, Math.round(x), Math.round(z)).frostPlants < site.threshold) continue
            Quaternion.RotationYawPitchRollToRef(site.yaw, 0, 0, rotation)
            Matrix.ComposeToRef(scale.set(site.width, site.height, site.depth), rotation, position.set(x, y, z), matrix)
            matrices.push(...matrix.m)
            shades.push(shade, shade, shade, 1)
        }
        let mesh = this.batches.get(shape)
        if (!matrices.length) {
            mesh?.setEnabled(false)
            return
        }
        if (!mesh) {
            const scene = this.parent.getScene()
            mesh = new Mesh('cavernIce-' + shape, scene)
            iceGeometry(shape).applyToMesh(mesh)
            mesh.parent = this.parent
            mesh.isPickable = false
            mesh.receiveShadows = true
            mesh.hasVertexAlpha = false
            const material = new PBRCustomMaterial(mesh.name, scene)
            const ice = shape === 'icicle' || shape === 'floe'
            material.metallic = 0
            material.roughness = ice ? 0.39 : 0.79
            material.specularIntensity = ice ? 0.56 : 0.36
            material.backFaceCulling = shape !== 'fern'
            material.twoSidedLighting = shape === 'fern'
            if (shape === 'fern') material.environmentIntensity = 1.5
            material.usePhysicalLightFalloff = false
            material.maxSimultaneousLights = 6
            material.Fragment_Definitions(terrainNoiseShader)
            material.Fragment_Before_Lights(`
                vec2 grain = vPositionW.xz + vPositionW.y * vec2(.63, -.38);
                float rime = .65 * terrainProceduralNoise(grain * 12.) + .35 * terrainProceduralNoise(grain * 49.);
                surfaceAlbedo *= .63 + .69 * rime;
                ${shape === 'fern' ? 'normalW = normalize(mix(normalW, vec3(0., 1., 0.), .38));' : ''}
            `)
            mesh.material = material
            this.batches.set(shape, mesh)
            Lights.registerSharedLightMesh(mesh)
        }
        mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16)
        mesh.thinInstanceSetBuffer(VertexBuffer.ColorInstanceKind, new Float32Array(shades), 4)
        mesh.setEnabled(true)
    }
}
