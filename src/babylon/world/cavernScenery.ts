import {Matrix, Mesh, Quaternion, Vector3, VertexBuffer, VertexData, type TransformNode} from '@babylonjs/core'
import {PBRCustomMaterial} from '@babylonjs/materials'
import {Lights} from '@/babylon/scene/lights'
import {Settings} from '@/settings/settings'
import {cavernLevelsAt, type CavernRandomizationConfig} from './cavernRandomization'
import type {SceneryPlacement, SceneryShape} from './cavernSceneryLayout'
import {cavernRandom} from './cavernDecoration'
import {terrainNoiseShader} from './terrainNoiseShader'

type Point = [number, number, number]

// Instance tints keep a single mesh per shape across mixed cave boundaries.
const white: Point = [1, 1, 1]
const tints: Partial<Record<SceneryShape, readonly [Point, Point, Point, Point]>> = {
    // Rocky, dark, ice, limestone.
    shrub: [[.49, .48, .45], [.38, .34, .30], white, [.83, .84, .86]],
    shelf: [[.56, .32, .18], [.44, .21, .14], white, [1, .74, .44]],
    duckweed: [[.91, .91, .68], [.72, .82, .74], white, [1, 1, .83]],
}

function sceneryGeometry(shape: SceneryShape) {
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
    } else if (shape === 'duckweed') {
        // A broken raft of cupped leaves, with a few ochre fragments at the edges.
        // Stagger the rims slightly so overlapping leaves never share a flat plane.
        const roll = (i: number, salt: number) => cavernRandom(i, salt, 481)
        const palette = [0x758731, 0x495c22, 0x9c9b3b, 0x566927, 0x8c742e]
        for (let i = 0; i < 38; i++) {
            const angle = i * 2.4 + roll(i, 0) * 0.6
            const radius = Math.sqrt(i / 38) * (0.66 + roll(i, 1) * 0.48)
            const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius
            const y = roll(i, 2) * 0.58
            const dry = i % 9 === 5
            const length = dry ? 0.26 : (0.095 + 0.118 * roll(i, 3)) * (1 - 0.45 * radius)
            const width = length * (dry ? 0.20 : 0.78)
            const color = dry ? 0x995222 : palette[i % palette.length]
            const center = vertex(x, y, z, color, 0.52)
            const dx = Math.cos(angle), dz = Math.sin(angle)
            for (let j = 0; j < 6; j++) {
                const u = Math.cos(j * Math.PI / 3) * length, v = Math.sin(j * Math.PI / 3) * width
                vertex(x + dx * u - dz * v, y + 0.14 + 0.43 * roll(i, j + 4), z + dz * u + dx * v,
                    color, j < 3 ? 1.24 : 0.83)
                indices.push(center, center + j + 1, center + (j + 1) % 6 + 1)
            }
        }
    } else if (shape === 'icicle') {
        // The broad root extends into the bank. The tip hangs off its outer lip.
        rings([[1,0,0],[0.5,0.5,0.03],[-0.5,0.46,0],[-1,0,0.02],[-0.6,-0.6,0],[0.53,-0.58,0]], [
            [0,0.15,0.32,0x72899a], [1,0.03,0.37,0x97b6c8], [0.73,-0.11,0.61,0x7aa4be],
            [0.40,-0.29,0.79,0x6091af], [0.17,-0.66,0.9,0xa5d3eb], [0,-1,0.95,0xd8f3ff],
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
        const frozen = shape === 'fern'
        // A small fan of pinnate fronds. Each leaflet has a raised central vein.
        const blade = (a: Point, b: Point, angle: number, width: number, root: number) => {
            const x = a[0] * 0.58 + b[0] * 0.42, y = a[1] * 0.58 + b[1] * 0.42, z = a[2] * 0.58 + b[2] * 0.42
            const dx = Math.cos(angle) * width, dz = Math.sin(angle) * width
            const i = vertex(...a, root)
            vertex(x - dx, y, z - dz, frozen ? 0x91bacb : 0x51402c)
            vertex(x, y + width, z, frozen ? 0xd7f0ff : 0x917951)
            vertex(x + dx, y, z + dz, frozen ? 0xb9d7ea : 0x705a39)
            vertex(...b, frozen ? 0xf6ffff : 0xb39c71)
            indices.push(i,i+1,i+2, i+2,i+1,i+4, i,i+2,i+3, i+3,i+2,i+4)
        }
        for (let i = 0; i < 6; i++) {
            const angle = i * 2.4, dx = Math.cos(angle), dz = Math.sin(angle)
            const spread = [0.14,0.54,0.63,0.41,0.66,0.35][i]
            const height = [1,0.65,0.47,0.81,0.54,0.73][i]
            const point = (t: number, side = 0): Point => {
                const reach = spread * t * (frozen ? 1 : 1.23)
                const lift = frozen ? height * t : height * t * (1.42 - 0.39 * t)
                return [dx * reach - dz * side, lift, dz * reach + dx * side]
            }
            if (frozen) {
                blade(point(-0.15), point(1), angle + Math.PI / 2, 0.061, 0x365568)
            } else {
                blade(point(-0.15), point(0.52), angle + Math.PI / 2, 0.037, 0x322718)
                blade(point(0.52), point(1), angle + Math.PI / 2, 0.093, 0x40301d)
            }
            for (let j = 0; j < 5; j++) {
                const t = 0.23 + j * 0.12, side = (j % 2 ? 1 : -1) * (0.25 - t * 0.17)
                if (frozen) blade(point(t), point(t + 0.23, side), angle + 0.65, 0.061 - j * 0.004, 0x61879a)
                else blade(point(t), point(t + 0.17, side * 1.42), angle + Math.sign(side) * 0.51, 0.096 - j * 0.006, 0x42321e)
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

export class CavernScenery {
    private readonly batches = new Map<SceneryShape, Mesh>()
    private readonly active = new Set<SceneryPlacement[]>()

    constructor(private readonly parent: TransformNode) {}

    setActive(sites: SceneryPlacement[], enabled: boolean, config?: CavernRandomizationConfig) {
        if (!sites.length) return
        if (enabled) this.active.add(sites)
        else this.active.delete(sites)
        for (const shape of new Set(sites.map(site => site.shape))) this.refresh(shape, config)
    }

    refreshPlants(config?: CavernRandomizationConfig) {
        if (!this.active.size) return
        this.refresh('fern', config)
        this.refresh('shrub', config)
    }

    private refresh(shape: SceneryShape, config?: CavernRandomizationConfig) {
        const matrices: number[] = [], shades: number[] = [], banks: number[] = [], motions: number[] = []
        const floating = shape === 'floe' || shape === 'duckweed'
        const rotation = new Quaternion(), scale = new Vector3(), position = new Vector3(), matrix = Matrix.Identity()
        for (const sites of this.active) for (const site of sites) {
            if (site.shape !== shape) continue
            const {x, y, z, shade} = site
            if (site.threshold && cavernLevelsAt(config, Math.round(x), Math.round(z)).frostPlants < site.threshold) continue
            Quaternion.RotationYawPitchRollToRef(site.yaw, 0, 0, rotation)
            Matrix.ComposeToRef(scale.set(site.width, site.height, site.depth), rotation, position.set(x, y, z), matrix)
            matrices.push(...matrix.m)
            const [r, g, b] = tints[shape]?.[site.biome] ?? white
            shades.push(r * shade, g * shade, b * shade, 1)
            if (shape === 'icicle') banks.push(...(site.bank ?? [0, 1, 0, 0.5]))
            if (floating) motions.push(...(site.motion ?? [0, 0, 0]))
        }
        let mesh = this.batches.get(shape)
        if (!matrices.length) {
            mesh?.setEnabled(false)
            return
        }
        if (!mesh) {
            const scene = this.parent.getScene()
            mesh = new Mesh('cavernScenery-' + shape, scene)
            sceneryGeometry(shape).applyToMesh(mesh)
            mesh.parent = this.parent
            mesh.isPickable = false
            mesh.receiveShadows = true
            mesh.hasVertexAlpha = false
            const material = new PBRCustomMaterial(mesh.name, scene)
            const ice = shape === 'icicle' || shape === 'floe'
            const plant = shape === 'fern' || shape === 'shrub'
            material.metallic = 0
            material.roughness = ice ? 0.39 : shape === 'duckweed' ? 0.60 : 0.79
            material.specularIntensity = ice ? 0.56 : shape === 'shrub' ? 0.15 : 0.36
            material.backFaceCulling = !plant
            material.twoSidedLighting = plant
            if (shape === 'fern') material.environmentIntensity = 1.5
            material.usePhysicalLightFalloff = false
            material.maxSimultaneousLights = 6
            const icicle = shape === 'icicle'
            if (icicle) {
                material.AddAttribute('bankSurface')
                material.Vertex_Definitions('attribute vec4 bankSurface; varying vec4 vBank; varying float vDrop;')
                material.Vertex_MainBegin('vBank = bankSurface; vDrop = -position.y;')
            }
            if (floating) {
                material.AddAttribute('shoreMotion')
                material.AddUniform('shoreWave', 'vec2', null)
                material.onBindObservable.add(() => {
                    if (!Settings.isDetalLevelHigh()) return
                    const phase = performance.now() * 0.00108
                    material.getEffect()?.setFloat2('shoreWave', Math.sin(phase), Math.cos(phase))
                })
                material.Vertex_Definitions(`
                    attribute vec3 shoreMotion;
                    varying vec3 vRestPosition;
                    vec3 shoreTilt(vec3 p, vec3 forward, float s, float c) {
                        float z = dot(p, forward);
                        return p + forward * (z * (c - 1.) - p.y * s) + vec3(0., z * s + p.y * (c - 1.), 0.);
                    }
                `)
                // Rock about the local X axis. Random yaw offsets the two waves by the same phase.
                material.Vertex_After_WorldPosComputed(`
                    vRestPosition = worldPos.xyz;
                    if (shoreMotion.z > 0.) {
                        vec3 forward = normalize(finalWorld[2].xyz);
                        float drift = dot(forward.xz, shoreWave);
                        float s = shoreMotion.z * dot(vec2(forward.z, -forward.x), shoreWave);
                        float c = sqrt(1. - s * s);
                        vec3 pivot = finalWorld[3].xyz;
                        worldPos.xyz = pivot + shoreTilt(worldPos.xyz - pivot, forward, s, c);
                        worldPos.xz += shoreMotion.xy * drift;
                        worldPos.y += 0.002 * drift;
                        vPositionW = worldPos.xyz;
                        #ifdef NORMAL
                            vNormalW = shoreTilt(vNormalW, forward, s, c);
                        #endif
                    }
                `)
            }
            material.Fragment_Definitions(terrainNoiseShader + (icicle ? 'varying vec4 vBank; varying float vDrop;' : '')
                + (floating ? 'varying vec3 vRestPosition;' : ''))
            material.Fragment_Before_Lights(`
                vec3 grainPosition = ${floating ? 'vRestPosition' : 'vPositionW'};
                vec2 grain = grainPosition.xz + grainPosition.y * vec2(.63, -.38);
                float rime = .65 * terrainProceduralNoise(grain * 12.) + .35 * terrainProceduralNoise(grain * 49.);
                surfaceAlbedo *= .63 + .69 * rime;
                ${shape === 'fern' ? 'normalW = normalize(mix(normalW, vec3(0., 1., 0.), .38));' : ''}
                ${icicle ? `
                    float root = 1.0 - smoothstep(-.04, .36, vDrop + (rime - .5) * .14);
                    vec3 bankTint = mix(vec3(.26, .245, .23), vec3(.55, .70, .83), vBank.w);
                    surfaceAlbedo *= mix(vec3(1.), bankTint, root);
                    normalW = normalize(mix(normalW, vBank.xyz, root * .54));
                ` : ''}
            `)
            mesh.material = material
            this.batches.set(shape, mesh)
            Lights.registerSharedLightMesh(mesh)
        }
        mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16)
        mesh.thinInstanceSetBuffer(VertexBuffer.ColorInstanceKind, new Float32Array(shades), 4)
        if (banks.length) mesh.thinInstanceSetBuffer('bankSurface', new Float32Array(banks), 4)
        if (motions.length) mesh.thinInstanceSetBuffer('shoreMotion', new Float32Array(motions), 3)
        mesh.setEnabled(true)
    }
}
