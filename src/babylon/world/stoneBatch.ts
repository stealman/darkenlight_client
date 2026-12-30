import { SharedShadowDepthWrapper } from '@/babylon/scene/lighting/sharedShadowDepthWrapper'
import { Matrix, Mesh, Scene, TransformNode, Vector2, Vector3, VertexData } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { MaterialEnum1, Materials } from '@/babylon/materials'
import { Prefab } from './worldRenderer'
import { StaticTerrainContact } from './statics/staticTerrainContact'
import { configureTerrainNoiseTexture, terrainNoiseShader, TERRAIN_SURFACE_SAMPLERS } from './terrainSurfaceShader'
import { getTreeGroundSurface, treeGroundContourShader } from './trees/treeGroundSurface'
import { Settings } from '@/settings/settings'

const STONE_SNOW_REACH_PER_HEIGHT = 3.25
export const Fieldstone = {bare: 1, moss: 2, snow: 3} as const

// Each profile uses the same triangle layout. The lopsided shoulder and
// off-center crown give the stones different silhouettes as they rotate.
const OUTLINE = [[-0.20, -0.49], [0.27, -0.44], [0.48, -0.22], [0.44, 0.23],
    [0.18, 0.48], [-0.28, 0.42], [-0.48, 0.19], [-0.43, -0.24]]
const PROFILES = [
    { rim: [0.44, 0.61, 0.50, 0.35, 0.39, 0.51, 0.57, 0.40], inset: 0.66, crown: [-0.14, 0.94, -0.05] },
    { rim: [0.27, 0.32, 0.44, 0.39, 0.34, 0.28, 0.37, 0.30], inset: 0.85, crown: [0.15, 0.66, 0.10] },
    { rim: [0.54, 0.45, 0.38, 0.58, 0.67, 0.55, 0.39, 0.44], inset: 0.52, crown: [0.20, 1.00, -0.12] },
]

const FINISH_STRIDE = 16 * PROFILES.length
const SNOW_DISTANCE_SCALE = 64
const SNOW_DISTANCE_LIMIT = 2

function createGeometry(mesh: Mesh) {
    const data = new VertexData()
    const uv: number[] = []
    for (const [variant, {rim, inset, crown}] of PROFILES.entries()) {
        const positions: number[] = []
        const normals: number[] = []
        const foot = OUTLINE.map(([x, z]) => new Vector3(x * 0.72, -0.08, z * 0.72))
        const edge = OUTLINE.map(([x, z], i) => new Vector3(x, rim[i], z))
        const shoulder = OUTLINE.map(([x, z], i) => new Vector3(
            x * inset + crown[0] * 0.35,
            rim[i] + (crown[1] - rim[i]) * (i % 2 === 0 ? 0.55 : 0.72),
            z * inset + crown[2] * 0.35,
        ))
        const top = new Vector3(crown[0], crown[1], crown[2])
        // Reverse the triangle winding for Babylon's left-handed meshes.
        const triangle = (a: Vector3, b: Vector3, c: Vector3) => {
            const normal = Vector3.Cross(b.subtract(a), c.subtract(a)).normalize()
            for (const p of [a, c, b]) {
                positions.push(p.x, p.y, p.z)
                normals.push(normal.x, normal.y, normal.z)
                if (variant !== 0) continue
                if (normal.y > 0.55) uv.push(p.x + 0.5, p.z + 0.5)
                else if (Math.abs(normal.x) > Math.abs(normal.z)) uv.push(p.z + 0.5, Math.max(0, p.y))
                else uv.push(p.x + 0.5, Math.max(0, p.y))
            }
        }
        for (let i = 0; i < OUTLINE.length; i++) {
            const next = (i + 1) % OUTLINE.length
            triangle(foot[i], edge[i], edge[next])
            triangle(foot[i], edge[next], foot[next])
            triangle(edge[i], shoulder[i], shoulder[next])
            triangle(edge[i], shoulder[next], edge[next])
            triangle(shoulder[i], top, shoulder[next])
        }
        if (variant === 0) {
            data.positions = positions
            data.normals = normals
            data.uvs = uv
            data.indices = Array.from({length: positions.length / 3}, (_, i) => i)
            data.applyToMesh(mesh)
        } else {
            mesh.setVerticesData('stonePosition' + variant, positions, false, 3)
            mesh.setVerticesData('stoneNormal' + variant, normals, false, 3)
        }
    }
}

function createMaterial(scene: Scene, useSnowContact: boolean) {
    const block = Materials.blockMat1!
    const material = new PBRCustomMaterial('stoneAtlas', scene)
    material.albedoTexture = block.albedoTexture
    material.bumpTexture = block.bumpTexture
    material.emissiveTexture = block.emissiveTexture
    material.emissiveColor = block.emissiveColor.clone()
    material.metallic = block.metallic
    material.roughness = block.roughness
    material.directIntensity = block.directIntensity
    material.environmentIntensity = block.environmentIntensity
    material.usePhysicalLightFalloff = block.usePhysicalLightFalloff
    material.maxSimultaneousLights = block.maxSimultaneousLights
    for (const attribute of ['uvc', 'stonePosition1', 'stonePosition2', 'stoneNormal1', 'stoneNormal2']) {
        material.AddAttribute(attribute)
    }
    material.Vertex_Definitions(`
        attribute vec2 uvc;
        attribute vec3 stonePosition1, stonePosition2, stoneNormal1, stoneNormal2;
        varying vec4 vStone;
    `)
    material.Vertex_Before_PositionUpdated(`
        float finish = floor(uvc.x / ${FINISH_STRIDE}.0);
        float stoneShape = floor(mod(uvc.x, ${FINISH_STRIDE}.0) / 16.0);
        positionUpdated = stoneShape < 0.5 ? position : (stoneShape < 1.5 ? stonePosition1 : stonePosition2);
        float atlasRow = abs(uvc.y);
        vec2 stoneCell = mod(vec2(uvc.x, atlasRow), 16.0);
        uvUpdated = stoneCell + mix(vec2(0.06), vec2(0.94), uv);
        vStone = vec4(positionUpdated.yz, sign(uvc.y) * floor(atlasRow / 16.0), finish);
    `)
    material.Vertex_After_WorldPosComputed(`
        // Use the stone's footprint for both contours, even on steep faces.
        if (vStone.w > 2.5) {
            vStone.w += vStone.z / ${SNOW_DISTANCE_SCALE}.0;
            vStone.yz = finalWorld[3].xz;
        }
    `)
    material.Fragment_Definitions(`
        varying vec4 vStone;
        ${useSnowContact ? '' : terrainNoiseShader}
    `)
    material.Fragment_Before_Lights(`
        float fireBounce = 0.0;
        float groundCell = abs(vStone.z);
        if (vStone.w > .5) {
            vec2 rockUV = vPositionW.xz + vPositionW.y * vec2(.12, -.16);
            float grain = terrainNoise(rockUV * 65. + vStone.x * 2.);
            float vein = terrainNoise(rockUV * vec2(9., 16.) + grain * .48);
            float relief = .57 * vein + .43 * grain;
            float up = clamp(geometricNormalW.y, 0., 1.);
            vec3 slate = mix(vec3(.026,.030,.037), vec3(.17,.17,.19), relief);
            slate *= (.61 + .71 * clamp(surfaceAlbedo.g, 0., 1.)) * (.63 + .43 * up);
            normalW = normalize(mix(geometricNormalW, normalW, .45));
            float cover = 0.;
            if (vStone.w > 2.5) {
                vec2 edge = localSnowContour(vStone.w - ${Fieldstone.snow + SNOW_DISTANCE_LIMIT}.0, vStone.yz);
                cover = smoothstep(-edge.y, edge.y, edge.x);
                vec2 pixel = treeGroundFieldPixel(vStone.yz);
                if (treeGroundTexel.x > 0. && treeGroundInField(pixel)) {
                    vec2 clearing = treeGroundSnowContour(pixel, vStone.yz);
                    cover *= smoothstep(-clearing.y, clearing.y, clearing.x);
                }
                // Keep moss visible until the ground is predominantly white.
                cover = smoothstep(.46, .88, cover);
            }
            if (vStone.w > 1.5 && cover < 1.) {
                float moss = smoothstep(.44,.74,relief + up * .08 - vStone.x * .09);
                slate = mix(slate, mix(vec3(.025,.039,.017), vec3(.10,.135,.048), grain), moss * .88 * (1. - cover));
            }
            slate *= mix(.44, 1., smoothstep(.09,.50,vStone.x));
            if (cover > 0.) {
                // Drift higher on the sheltered side, leaving a broken strip of pale stone.
                float drift = (vein - .5) * .32 + (grain - .5) * .14;
                float foot = 1. - smoothstep(.34, .55, vStone.x + drift);
                float cap = smoothstep(.60, .91, up * .54 + vStone.x * .49 + drift);
                float snow = max(foot, cap) * cover;
                slate = mix(slate, slate * 1.24 + vec3(.045,.054,.072), cover);
                float light = (.83 + .28 * relief) * mix(.76, 1., smoothstep(.25,.65,vStone.x));
                slate = mix(slate, vec3(.49,.54,.64) * light, snow);
                normalW = normalize(mix(normalW, vec3(0.,1.,0.), .78 * snow));
            }
            surfaceAlbedo = slate;
        } else if (groundCell > 0.5) {
            vec2 ground = vPositionW.xz;
            float mottling = terrainProceduralNoise(ground * 19.0 + vPositionW.y * 6.0);
            float grit = terrainProceduralNoise(ground * 63.0 + vPositionW.y * 23.0);
            // Ring stones are placed with local +Z facing away from the fire.
            float radial = vStone.y + (mottling - 0.5) * 0.15;
            float soot = 1.0 - smoothstep(-0.30, 0.09, radial);
            if (vStone.z > 0.5) {
                fireBounce = (1.0 - smoothstep(-0.49, 0.27, radial)) * (0.58 + 0.62 * grit)
                    * smoothstep(0.09, 0.56, vStone.x);
            }
            vec3 scorched = surfaceAlbedo * mix(vec3(0.085, 0.067, 0.054), vec3(0.23, 0.17, 0.13), grit);
            surfaceAlbedo = mix(surfaceAlbedo, scorched, soot);
            #ifdef ALBEDO
                float contact = (1.0 - smoothstep(0.03, 0.32 + mottling * 0.19, vStone.x))
                    * smoothstep(-0.06, 0.30, radial) * mix(0.45, 0.80, grit);
                float cellCode = groundCell - 1.0;
                vec2 cell = vec2(mod(cellCode, 16.0), floor(cellCode / 16.0)) + 0.5;
                vec2 dryUV = (cell + 0.07 + fract(ground + 0.5) * 0.86) / 16.0;
                vec3 dryGround = texture2D(albedoSampler, dryUV).rgb;
                #ifdef GAMMAALBEDO
                    dryGround = toLinearSpace(dryGround);
                #endif
                surfaceAlbedo = mix(surfaceAlbedo, dryGround, contact);
            #endif
        }
    `)
    material.Fragment_Before_FinalColorComposition(`
        finalEmissive += vec3(0.245, 0.056, 0.007) * fireBounce;
    `)
    material.Vertex_Before_NormalUpdated(`
        #ifdef NORMAL
        normalUpdated = stoneShape < 0.5 ? normal : (stoneShape < 1.5 ? stoneNormal1 : stoneNormal2);
        #endif
    `)
    material.shadowDepthWrapper = new SharedShadowDepthWrapper(material, scene, { standalone: true })
    return material
}

export const StoneBatch = {
    prefab: null as Prefab | null,
    snowContact: null as StaticTerrainContact | null,
    materials: new Map<boolean, {material: ReturnType<typeof createMaterial>, contact: StaticTerrainContact | null}>(),

    initialize(scene: Scene, parent: TransformNode, useSnowContact = false) {
        const mesh = new Mesh('stoneFragments', scene)
        createGeometry(mesh)
        mesh.parent = parent
        mesh.isPickable = false
        mesh.alwaysSelectAsActiveMesh = true
        mesh.receiveShadows = true
        mesh.setEnabled(false)
        this.prefab = new Prefab(mesh)
        this.snowContact = null
        this.materials.clear()
        this.setSnowContactEnabled(useSnowContact)
    },

    setSnowContactEnabled(enabled: boolean) {
        const mesh = this.prefab!.mesh
        let variant = this.materials.get(enabled)
        if (!variant) {
            const material = createMaterial(mesh.getScene(), enabled)
            const contact = enabled ? new StaticTerrainContact(material, true, TERRAIN_SURFACE_SAMPLERS) : null
            if (!enabled) configureTerrainNoiseTexture(material, TERRAIN_SURFACE_SAMPLERS)
            getTreeGroundSurface(mesh.getScene()).configure(material)
            const definitions = material.CustomParts.Fragment_Definitions!
            material.Fragment_Definitions(definitions + treeGroundContourShader(definitions, Settings.isDetalLevelLow()))
            variant = {material, contact}
            this.materials.set(enabled, variant)
        }
        mesh.material = variant.material
        this.snowContact = variant.contact
    },

    clear() {
        this.prefab!.clearMatrices()
        this.snowContact?.clear()
    },

    add(matrix: Matrix, shape: number, uv: Vector2, snowHeight?: number, snowCap = false) {
        const batch = this.prefab!
        const crown = PROFILES[shape].crown
        if (snowCap && this.snowContact) {
            const top = Vector3.TransformCoordinates(Vector3.FromArray(crown), matrix).y
            this.snowContact.addRoofSnow(batch.matrices.length, top - 0.13)
        } else if (snowHeight !== undefined && this.snowContact) {
            const stoneHeight = Math.hypot(matrix.m[4], matrix.m[5], matrix.m[6]) * PROFILES[shape].crown[1]
            this.snowContact.addSnow(batch.matrices.length, snowHeight, stoneHeight * STONE_SNOW_REACH_PER_HEIGHT, true)
        }
        batch.matrices.push(matrix)
        // Keep the main atlas cell in the low 16 units of each axis. The
        // remaining units carry the shape, surface finish and dry ground cell.
        batch.uvData.push(new Vector2(uv.x + 16 * shape, uv.y))
        if (snowCap && !this.snowContact) {
            const center = Vector3.TransformCoordinates(new Vector3(crown[0] * 0.78, crown[1] * 0.93, crown[2] * 0.78), matrix)
            const cap = Matrix.Scaling(0.43, 0.16, 0.43).multiply(matrix).setTranslation(center)
            this.add(cap, shape, MaterialEnum1.SNOW.uv)
        }
    },

    addFieldstone(matrix: Matrix, shape: number, finish: typeof Fieldstone[keyof typeof Fieldstone], distance: number) {
        const rock = MaterialEnum1.TERRAIN_ROCK.uv
        this.prefab!.matrices.push(matrix)
        // Bias [-2, 2] to [0, 4] in the unused fire-ring row bits. Beyond 1.75 the contour is flat.
        const limit = SNOW_DISTANCE_LIMIT
        const edge = finish === Fieldstone.snow ? Math.round((limit + Math.max(-limit, Math.min(limit, distance))) * SNOW_DISTANCE_SCALE) : 0
        this.prefab!.uvData.push(new Vector2(rock.x + 16 * shape + FINISH_STRIDE * finish, rock.y + 16 * edge))
    },

    addCampfireStone(matrix: Matrix, shape: number, groundUv: Vector2, burning: boolean) {
        const rock = MaterialEnum1.TERRAIN_ROCK.uv
        const groundCell = 1 + Math.floor(groundUv.x) + 16 * Math.floor(groundUv.y)
        // The row sign disables the warm bounce on cold stones without removing soot.
        const row = rock.y + 16 * groundCell
        this.add(matrix, shape, new Vector2(rock.x, burning ? row : -row))
    },

    flush() {
        const batch = this.prefab!
        batch.setThinInstanceBuffers()
        this.snowContact?.upload(batch.mesh, batch.matrices.length)
        batch.mesh.setEnabled(batch.matrices.length > 0)
    },
}

export const STONE_SHAPE_COUNT = PROFILES.length
