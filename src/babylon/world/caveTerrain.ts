import { Color3, Mesh, ShaderMaterial, Texture, TransformNode, Vector3, Vector4, VertexData } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import type { MapBlock } from '@/data/worldDataManager'
import { configureRockDeposits } from '@/adminUtils/terrainPreviewBatch'
import { getRockDeposit } from '@/adminUtils/terrainAtlasPreview'
import { Lights } from '@/babylon/scene/lights'
import { Settings } from '@/settings/settings'
import { MyPlayer } from '@/data/myPlayer'
import { TargetingManager } from '@/gui/targettingManager'
import { projectScreenReveal } from './screenReveal'
import { terrainNoiseShader } from './terrainNoiseShader'
import { terrainTextureUrls } from './terrainTextureUrls'

const SIDES = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const
const SUBDIVISIONS = 6

function smooth(t: number) {
    t = Math.min(1, Math.max(0, t))
    return t * t * (3 - 2 * t)
}

export function caveFloorRelief(x: number, z: number) {
    return 0.087 * Math.sin(x * 2.13 + z * 0.73)
        + 0.073 * Math.sin(z * 2.67 - x * 1.17)
        + 0.045 * Math.sin(x * 5.06 + z * 3.42) - 0.027
}

const dampness = (x: number, z: number) => (Math.sin(x * 0.82 + z * 0.46 + Math.sin(z * 1.03) * 0.7)
    + Math.sin(z * 0.88 - x * 0.34)) * 0.25 + 0.5

function random(x: number, z: number, salt: number) {
    const value = Math.sin(x * 37.81 + z * 93.61 + salt * 17.97) * 43758.5453
    return value - Math.floor(value)
}

function mixHeight(a: number | undefined, b: number | undefined, t: number): number | undefined {
    if (a === undefined || b === undefined) return a ?? b
    // Keep the approach near floor level, then push the crest away from the passage.
    const gap = b - a
    const slope = smooth(t)
    const wall = gap >= 0 ? smooth((t - 0.47) / 0.53) : 1 - smooth((0.53 - t) / 0.53)
    return a + gap * (slope + (wall - slope) * smooth((Math.abs(gap) - 0.9) / 0.95))
}

function createRockMaterial(parent: TransformNode) {
    const scene = parent.getScene()
    const material = new PBRCustomMaterial('caveRock', scene)
    material.albedoColor = new Color3(0.78, 0.82, 0.85)
    material.metallic = 0
    material.roughness = 1
    material.directIntensity = 0.75
    material.usePhysicalLightFalloff = false
    material.AddUniform('caveRockColor', 'sampler2D', new Texture(terrainTextureUrls.rock, scene))
    const rockNormal = new Texture(terrainTextureUrls.rockNormal, scene)
    rockNormal.gammaSpace = false
    material.AddUniform('caveRockNormal', 'sampler2D', rockNormal)
    material.AddUniform('caveWetDetail', 'float', 0)
    const playerReveal = Vector4.Zero(), targetReveal = Vector4.Zero()
    const center = Vector3.Zero(), projected = Vector3.Zero()
    material.AddUniform('cavePlayerReveal', 'vec4', playerReveal)
    material.AddUniform('caveTargetReveal', 'vec4', targetReveal)
    scene.onBeforeCameraRenderObservable.add(camera => {
        playerReveal.z = targetReveal.z = 0
        if (!Lights.indoor) return
        const player = MyPlayer.myChar
        if (player) {
            center.copyFrom(player.pos)
            center.y += player.getModelHeight() * 0.54
            projectScreenReveal(camera, center, 1.08, playerReveal, projected)
        }
        const target = TargetingManager.selectedTarget
        if (target) {
            const height = target.getModelHeight()
            center.copyFrom(target.pos)
            center.y += height * 0.54
            projectScreenReveal(camera, center, Math.max(0.95, height * 0.64), targetReveal, projected)
        }
    })
    material.AddAttribute('caveSurface')
    material.Vertex_Definitions('attribute vec4 caveSurface; varying vec3 vCaveProfile;')
    material.Vertex_MainBegin('vCaveProfile = caveSurface.xzw;')
    material.Fragment_Definitions(`
        ${terrainNoiseShader}
        varying vec3 vCaveProfile;
        vec3 caveWeights;
        vec2 caveUVX, caveUVY, caveUVZ;
        float caveWet;
        vec2 caveRockUV(vec2 p, vec2 offset) {
            // Mirrored repeat inside a padded three-tile patch of the shared rock atlas.
            return (offset + 0.08 + 2.84 * (1.0 - abs(fract(p * 0.18) * 2.0 - 1.0))) / 16.0;
        }
        float caveWallVisibility(vec4 reveal) {
            if (reveal.z <= 0.0 || gl_FragCoord.z * sign(reveal.w) >= reveal.w) return 1.0;
            vec2 delta = gl_FragCoord.xy - reveal.xy;
            return smoothstep(0.20, 1.0, dot(delta, delta) * reveal.z);
        }
    `)
    material.Fragment_MainBegin(`
        float ceiling = max(smoothstep(2.05, 3.08, vCaveProfile.x), smoothstep(0.36, 0.53, vCaveProfile.y));
        float coverage = 1.0 - ceiling;
        if (vCaveProfile.x > 0.62) {
            float visibility = min(caveWallVisibility(cavePlayerReveal), caveWallVisibility(caveTargetReveal));
            coverage *= mix(1.0, visibility, smoothstep(0.62, 1.36, vCaveProfile.x));
        }
        if (coverage < 1.0 && terrainHash(floor(gl_FragCoord.xy)) > coverage) discard;
    `)
    material.Fragment_Before_Lights(`
        caveWeights = pow(abs(normalW), vec3(4.0));
        caveWeights /= max(dot(caveWeights, vec3(1.0)), 0.001);
        vec3 p = vPositionW;
        caveUVX = caveRockUV(p.zy, vec2(3.1875, 12.9375));
        caveUVY = caveRockUV(p.xz, vec2(6.3125, 12.9375));
        caveUVZ = caveRockUV(p.xy, vec2(9.4375, 12.9375));
        vec3 rock = texture2D(caveRockColor, caveUVX).rgb * caveWeights.x
            + texture2D(caveRockColor, caveUVY).rgb * caveWeights.y
            + texture2D(caveRockColor, caveUVZ).rgb * caveWeights.z;
        caveWet = 0.0;
        if (caveWetDetail > 0.5) {
            float trickle = terrainProceduralNoise(vec2((p.x + p.z * 1.31) * 6.3, p.y * 0.83));
            caveWet = smoothstep(0.63, 0.88, vCaveProfile.z + trickle * 0.18)
                * (1.0 - smoothstep(1.65, 2.65, vCaveProfile.x))
                * mix(0.35, 1.0, smoothstep(0.04, 0.7, vCaveProfile.x));
        }
        surfaceAlbedo *= toLinearSpace(rock) * mix(vec3(1.0), vec3(0.51, 0.64, 0.71), caveWet);
        vec2 rockX = texture2D(caveRockNormal, caveUVX).xy * 2.0 - 1.0;
        vec2 rockY = texture2D(caveRockNormal, caveUVY).xy * 2.0 - 1.0;
        vec2 rockZ = texture2D(caveRockNormal, caveUVZ).xy * 2.0 - 1.0;
        vec3 rockDetail = vec3(0.0, rockX.y, rockX.x) * caveWeights.x
            + vec3(rockY.x, 0.0, rockY.y) * caveWeights.y
            + vec3(rockZ.x, rockZ.y, 0.0) * caveWeights.z;
        normalW = normalize(normalW + rockDetail * mix(0.48, 0.22, caveWet));
    `)
    configureRockDeposits(material, 'caveSurface.y')
    material.Fragment_Custom_MetallicRoughness(`
        metallicRoughness.g = mix(metallicRoughness.g, 0.20, caveWet);
        ${material.CustomParts.Fragment_Custom_MetallicRoughness}
    `)
    material.Fragment_Before_FragColor(`
        float darkness = max(smoothstep(1.63, 2.92, vCaveProfile.x), smoothstep(0.28, 0.53, vCaveProfile.y));
        finalColor.rgb *= 1.0 - darkness;
    `)
    material.onBindObservable.add(mesh => mesh.subMeshes[0]?.effect?.setFloat('caveWetDetail', Settings.isDetalLevelLow() ? 0 : 1))
    return material
}

function createMist(parent: TransformNode) {
    const scene = parent.getScene()
    const mesh = new Mesh('caveGroundMist', scene)
    mesh.parent = parent
    mesh.isPickable = false
    const material = new ShaderMaterial(mesh.name, scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            attribute vec2 uv;
            uniform mat4 worldViewProjection;
            varying vec2 vUV, vFloor;
            void main() {
                vUV = uv;
                vFloor = position.xz;
                gl_Position = worldViewProjection * vec4(position, 1.0);
            }
        `,
        fragmentSource: `
            precision highp float;
            uniform float time;
            varying vec2 vUV, vFloor;
            ${terrainNoiseShader}
            void main() {
                float edge = 1.0 - smoothstep(0.12, 1.0, length(vUV * 2.0 - 1.0));
                vec2 drift = vFloor * vec2(1.6, 2.9) + time * vec2(0.19, -0.10);
                float wisps = terrainProceduralNoise(drift) * terrainProceduralNoise(drift * 0.57 + 17.0);
                gl_FragColor = vec4(0.29, 0.40, 0.44, edge * smoothstep(0.0, 0.68, wisps) * 0.16);
            }
        `,
    }, {attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'time'], needAlphaBlending: true})
    material.backFaceCulling = false
    material.disableDepthWrite = true
    mesh.alphaIndex = 10
    material.onBindObservable.add(() => material.getEffect()?.setFloat('time', performance.now() * 0.001))
    mesh.material = material
    mesh.setEnabled(false)
    return mesh
}

export class CaveTerrain {
    readonly rock: Mesh
    private readonly mist: Mesh

    constructor(parent: TransformNode) {
        this.rock = new Mesh('caveTerrain', parent.getScene())
        this.rock.parent = parent
        this.rock.material = createRockMaterial(parent)
        this.rock.receiveShadows = Settings.isShadowsEnabled()
        Lights.registerSharedLightMesh(this.rock)
        Lights.addShadowCaster(this.rock, true)
        this.mist = createMist(parent)
        this.hide()
    }

    hide() {
        this.rock.setEnabled(false)
        this.mist.setEnabled(false)
    }

    render(map: MapBlock[][], tiles: readonly (readonly [number, number])[]) {
        const positions: number[] = [], normals: number[] = [], indices: number[] = [], surfaces: number[] = []
        const mistPositions: number[] = [], mistUvs: number[] = [], mistIndices: number[] = []
        const stride = map[0].length
        const gridStride = stride * SUBDIVISIONS + 1
        const vertices = new Map<number, number>()
        const tilesByKey = new Map<number, {height: number, floor: number, deposit: number}>()
        const tileAt = (x: number, z: number) => {
            const block = map[x]?.[z]
            if (!block?.type) return undefined
            const key = x * stride + z
            let tile = tilesByKey.get(key)
            if (tile) return tile
            let floor = block.height
            for (let dx = -1; dx <= 1; dx++) {
                for (let dz = -1; dz <= 1; dz++) {
                    const neighbor = map[x + dx]?.[z + dz]
                    if (neighbor?.type) floor = Math.min(floor, neighbor.height)
                }
            }
            tile = {height: block.height, floor, deposit: getRockDeposit(block)}
            tilesByKey.set(key, tile)
            return tile
        }
        const vertex = (gx: number, gz: number) => {
            const key = gx * gridStride + gz
            const existing = vertices.get(key)
            if (existing !== undefined) return existing
            const x = gx / SUBDIVISIONS - 0.5, z = gz / SUBDIVISIONS - 0.5
            const ix = Math.floor(x), iz = Math.floor(z)
            const u = x - ix, v = z - iz
            const a = tileAt(ix, iz), b = tileAt(ix + 1, iz)
            const c = tileAt(ix, iz + 1), d = tileAt(ix + 1, iz + 1)
            // Average both interpolation orders to round corners consistently around the room.
            const xFirst = mixHeight(mixHeight(a?.height, b?.height, u), mixHeight(c?.height, d?.height, u), v)
            const zFirst = mixHeight(mixHeight(a?.height, c?.height, v), mixHeight(b?.height, d?.height, v), u)
            const authoredHeight = (xFirst! + zFirst!) * 0.5
            const wa = (1 - u) * (1 - v), wb = u * (1 - v), wc = (1 - u) * v, wd = u * v
            const voidWeight = (a ? 0 : wa) + (b ? 0 : wb) + (c ? 0 : wc) + (d ? 0 : wd)
            const floor = ((a?.floor ?? 0) * wa + (b?.floor ?? 0) * wb + (c?.floor ?? 0) * wc + (d?.floor ?? 0) * wd)
                / (1 - voidWeight)
            const height = authoredHeight + 2.2 * voidWeight * smooth(authoredHeight - floor - 1)
            const rise = height - floor
            const wall = smooth((rise - 0.85) / 1.1)
            const ribs = wall * (Math.sin(x * 6.2 + z * 4.9) * 0.105 + Math.sin(x * 13.5 - z * 7.1) * 0.045)
            const index = positions.length / 3
            positions.push(x, height + caveFloorRelief(x, z) + ribs, z)
            const tile = u < 0.5 ? (v < 0.5 ? a : c) : (v < 0.5 ? b : d)
            surfaces.push(rise, tile?.deposit ?? 0, voidWeight, dampness(x, z))
            vertices.set(key, index)
            return index
        }
        const addStalagmite = (x: number, y: number, z: number, radius: number, height: number) => {
            const start = positions.length / 3
            const sides = 7
            const wet = dampness(x, z)
            for (let ring = 0; ring < 4; ring++) {
                const taper = [1, 0.75, 0.39, 0.045][ring]
                for (let side = 0; side < sides; side++) {
                    const angle = side * 2 * Math.PI / sides + ring * 0.12
                    const r = radius * taper * (0.76 + random(x, z, side) * 0.46)
                    positions.push(x + Math.cos(angle) * r + ring * radius * 0.12,
                        y + height * [0, 0.28, 0.66, 1][ring], z + Math.sin(angle) * r)
                    surfaces.push(0.5, 0, 0, wet)
                    if (ring === 0) continue
                    const bottom = start + (ring - 1) * sides
                    const next = (side + 1) % sides
                    indices.push(bottom + side, bottom + next, bottom + sides + side,
                        bottom + next, bottom + sides + next, bottom + sides + side)
                }
            }
            for (let side = 1; side < sides - 1; side++) indices.push(start + 3 * sides, start + 3 * sides + side, start + 3 * sides + side + 1)
        }

        for (const [x, z] of tiles) {
            for (let dx = 0; dx < SUBDIVISIONS; dx++) {
                for (let dz = 0; dz < SUBDIVISIONS; dz++) {
                    const gx = x * SUBDIVISIONS + dx, gz = z * SUBDIVISIONS + dz
                    const a = vertex(gx, gz), b = vertex(gx + 1, gz)
                    const c = vertex(gx, gz + 1), d = vertex(gx + 1, gz + 1)
                    if ((dx + dz) % 2) indices.push(a, b, c, b, d, c)
                    else indices.push(a, b, d, a, d, c)
                }
            }
            const tile = tileAt(x, z)!
            if (tile.height !== tile.floor) continue
            const wall = SIDES.find(([dx, dz]) => (tileAt(x + dx, z + dz)?.height ?? tile.height) >= tile.height + 2)
            if (!wall) continue
            const wet = dampness(x, z)
            const chance = random(x, z, 0)
            if (chance < (wet > 0.64 ? 0.23 : 0.065)) {
                const [dx, dz] = wall
                const ox = x + dx * 0.40, oz = z + dz * 0.40
                addStalagmite(ox, tile.height + caveFloorRelief(ox, oz) - 0.05, oz, 0.11 + chance * 0.47,
                    0.27 + random(x, z, 1) * 0.60)
                if (chance < 0.08) addStalagmite(ox - dz * 0.27, tile.height - 0.1, oz + dx * 0.27, 0.11, 0.33)
            }
            if (Settings.isDetalLevelLow() || wet < 0.75 || random(x, z, 7) > 0.30) continue
            const radius = 0.8 + random(x, z, 2) * 0.7
            for (let layer = 0; layer < 3; layer++) {
                const i = mistPositions.length / 3
                const y = tile.height + 0.16 + layer * 0.095
                const cx = x - wall[0] * 0.28 + layer * 0.12
                const cz = z - wall[1] * 0.28
                mistPositions.push(cx - radius, y, cz - radius, cx + radius, y, cz - radius,
                    cx - radius, y, cz + radius, cx + radius, y, cz + radius)
                mistUvs.push(0, 0, 1, 0, 0, 1, 1, 1)
                mistIndices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2)
            }
        }

        if (indices.length) {
            const data = new VertexData()
            VertexData.ComputeNormals(positions, indices, normals)
            data.positions = positions
            data.normals = normals
            data.indices = indices
            data.applyToMesh(this.rock)
            this.rock.setVerticesData('caveSurface', surfaces, false, 4)
        }
        this.rock.setEnabled(indices.length > 0)
        if (mistIndices.length) {
            const data = new VertexData()
            data.positions = mistPositions
            data.uvs = mistUvs
            data.indices = mistIndices
            data.applyToMesh(this.mist)
        }
        this.mist.setEnabled(mistIndices.length > 0)
    }
}
