import { SharedShadowDepthWrapper } from '@/babylon/scene/lighting/sharedShadowDepthWrapper'
import {
    Scene,
    Color3, Constants, DynamicTexture, ShaderMaterial,
    Texture, Vector2, PBRMaterial, StandardMaterial, SpotLight, Vector3,
} from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'

// The shared block atlas has 16 columns. An extra atlas width flags an emissive top face.
export const BLOCK_TOP_GLOW_U_OFFSET = 16
export const FROSTMERE_WOOD_ALBEDO = 0.78

// Negative V requests a face-sized crop within the atlas cell on wrapped blocks.
export function fittedBlockUV(cell: Vector2) {
    return new Vector2(cell.x, -cell.y)
}

export interface PBRBasicAtts {
    metallic: number
    roughness: number
    directIntensity: number
    environmentIntensity: number
}

export const Materials = {
    BASE_PATH: './images/materials/',


    blockMat1: null as PBRCustomMaterial | null,
    blockMatTrans: null as PBRCustomMaterial | null,

    staticSurfaceMaterial: null as PBRCustomMaterial | null,
    weaponTrailMaterial: null as StandardMaterial | null,
    compactWeaponTrailMaterial: null as StandardMaterial | null,
    powerStrikeWeaponTrailMaterial: null as StandardMaterial | null,
    preciseShotArrowTrailMaterial: null as ShaderMaterial | null,

    initialize(scene: Scene) {

        this.blockMat1 = this.createBlockMat1(scene)
        this.blockMatTrans = this.createBlockMatTrans(scene)
        this.staticSurfaceMaterial = this.getPBRCustomMaterial(scene, "staticSurfaces", "/textures/statics/", "static-surfaces.svg?v=7", 1 / 16, 1 / 4, true)
        this.staticSurfaceMaterial.albedoTexture!.hasAlpha = true
        this.staticSurfaceMaterial.alphaCutOff = 0.22
        this.staticSurfaceMaterial.AddUniform('staticSurfaceTime', 'float', 0)
        this.staticSurfaceMaterial.AddUniform('staticSurfacePlayerLightPosition', 'vec3', Vector3.Zero())
        this.staticSurfaceMaterial.AddUniform('staticSurfacePlayerLightRange', 'float', 0)
        this.staticSurfaceMaterial.AddUniform('staticSurfacePlayerLightStrength', 'float', 0)
        const surfaceVaryings = `
            varying float vStaticSurfaceWeb;
            varying float vBenchFurAcross;
        `
        this.staticSurfaceMaterial.Vertex_Definitions(`${this.staticSurfaceMaterial.CustomParts.Vertex_Definitions}
            ${surfaceVaryings}`)
        this.staticSurfaceMaterial.Vertex_Before_PositionUpdated(`
            bool benchFur = abs(uvc.y - 1.0) < 0.5 && abs(uvc.x - 1.0) < 0.5;
            vBenchFurAcross = benchFur ? position.y + 0.5 : -1.0;
            if (benchFur) uvUpdated = mix(vec2(0.01), vec2(0.99), uvUpdated);
            uvUpdated += uvc;
            vStaticSurfaceWeb = 1.0 - step(0.5, uvc.y);
            float standingBanner = step(2.5, uvc.y);
            vec2 staticSurfaceUV = fract(uvUpdated + vec2(0.0001));
            float edgeFreedom = sin(staticSurfaceUV.x * 3.14159265) * sin(staticSurfaceUV.y * 3.14159265);
            float phase = staticSurfaceTime * 1.55 + positionUpdated.x * 5.2 + positionUpdated.y * 3.1;
            positionUpdated.z += edgeFreedom * (vStaticSurfaceWeb * 0.035 + standingBanner * 0.022) * sin(phase);
            // In the bench's horizontal pose, local +Z points down.
            float furFold = max(abs(position.y) - 0.30, 0.0);
            float furRidge = 8.5 * position.x + 11.0 * position.y;
            if (benchFur) positionUpdated.z += 2.8 * furFold * furFold + 0.005 * sin(furRidge);
        `)
        this.staticSurfaceMaterial.Vertex_Before_NormalUpdated(`
            #ifdef NORMAL
                if (benchFur) {
                    float ridgeSlope = 0.005 * cos(furRidge);
                    float foldSlope = 5.6 * furFold * sign(position.y);
                    normalUpdated = normal.z * normalize(vec3(-8.5 * ridgeSlope, -11.0 * ridgeSlope - foldSlope, 1.0));
                }
            #endif
        `)
        this.staticSurfaceMaterial.Fragment_Definitions(surfaceVaryings)
        this.staticSurfaceMaterial.Fragment_Before_Lights(/* glsl */ `
            if (vBenchFurAcross >= 0.0) {
                // Use the pelt's own markings to break up the darker spine and pale flanks.
                float nap = smoothstep(0.055, 0.28, surfaceAlbedo.g);
                float flank = smoothstep(0.025, 0.39, abs(vBenchFurAcross - 0.5) + (nap - 0.5) * 0.19);
                surfaceAlbedo *= mix(vec3(0.48, 0.42, 0.39), vec3(1.33, 1.36, 1.41), flank);
                surfaceAlbedo += vec3(0.10, 0.085, 0.065) * nap * nap;
            }
        `)
        this.staticSurfaceMaterial.Fragment_Before_FinalColorComposition(`
            float staticSurfaceLit = 1.0 - vStaticSurfaceWeb;
            finalDiffuse *= staticSurfaceLit;
            finalAmbient *= staticSurfaceLit;
            #ifdef REFLECTION
                finalIrradiance *= staticSurfaceLit;
                finalRadianceScaled *= staticSurfaceLit;
            #endif
            #ifdef SPECULARTERM
                finalSpecularScaled *= staticSurfaceLit;
            #endif
            float staticSurfacePlayerLightDistance = distance(vPositionW, staticSurfacePlayerLightPosition);
            float staticSurfacePlayerLightFalloff = 1.0 - smoothstep(
                staticSurfacePlayerLightRange * 0.25,
                staticSurfacePlayerLightRange,
                staticSurfacePlayerLightDistance
            );
            float staticSurfaceWebBrightness = 0.055
                + staticSurfacePlayerLightFalloff * staticSurfacePlayerLightStrength * 0.18;
            finalEmissive += surfaceAlbedo * vStaticSurfaceWeb * staticSurfaceWebBrightness;
        `)
        this.staticSurfaceMaterial.shadowDepthWrapper = new SharedShadowDepthWrapper(this.staticSurfaceMaterial, scene, {standalone: true})
        const personalLight = scene.getLightByName('personalIndoorLight') as SpotLight | null
        this.staticSurfaceMaterial.onBindObservable.add(() => {
            const effect = this.staticSurfaceMaterial?.getEffect()
            effect?.setFloat('staticSurfaceTime', performance.now() * 0.001)
            effect?.setVector3('staticSurfacePlayerLightPosition', personalLight?.getAbsolutePosition() ?? Vector3.ZeroReadOnly)
            effect?.setFloat('staticSurfacePlayerLightRange', personalLight?.range ?? 0)
            effect?.setFloat('staticSurfacePlayerLightStrength', personalLight?.isEnabled()
                ? Math.min(personalLight.intensity / 3.5, 1) : 0)
        })
        this.weaponTrailMaterial = this.createWeaponTrailMaterial(scene)
        this.compactWeaponTrailMaterial = this.createCompactWeaponTrailMaterial(scene)
        this.powerStrikeWeaponTrailMaterial = this.createPowerStrikeWeaponTrailMaterial(scene)
        this.preciseShotArrowTrailMaterial = this.createPreciseShotArrowTrailMaterial(scene)
    },

    createBlockMat1(scene: Scene, prism = false): PBRCustomMaterial {
        const material = this.getPBRCustomMaterial(scene, "sym_block_mats1", this.BASE_PATH, 'block_materials1.png', 1 / 16, 1 / 16, false)
        const varyings = 'varying float vBlockTopGlow; varying float vBlockAlbedoScale;'
        material.Vertex_Definitions(`${material.CustomParts.Vertex_Definitions}\n${varyings}`)
        material.Vertex_Before_PositionUpdated(`
            vBlockTopGlow = step(${BLOCK_TOP_GLOW_U_OFFSET}.0, uvc.x);
            vec2 blockAtlasOffset = vec2(uvc.x - vBlockTopGlow * ${BLOCK_TOP_GLOW_U_OFFSET}.0, abs(uvc.y));
            bool campWood = blockAtlasOffset.y == ${FrostmereCampWood.dark.y}
                && (blockAtlasOffset.x == ${FrostmereCampWood.pale.x} || blockAtlasOffset.x == ${FrostmereCampWood.dark.x});
            bool campCut = all(equal(blockAtlasOffset, vec2(${FrostmereCampWood.cut.x}, ${FrostmereCampWood.cut.y})));
            vBlockAlbedoScale = campWood || campCut ? ${FROSTMERE_WOOD_ALBEDO} : 1.0;
            #if defined(THIN_INSTANCES) && defined(NORMAL)
            if (uvc.y < 0.0) {
                vec3 size = vec3(length(world0.xyz), length(world1.xyz), length(world2.xyz));
                vec2 face = abs(normal.y) > 0.5 ? size.xz : (abs(normal.x) > 0.5 ? size.zy : size.xy);
                if (campWood) {
                    // The long axis is local Y. Only the two ends expose growth rings.
                    bool endGrain = abs(normal.y) > 0.5;
                    if (endGrain) blockAtlasOffset = vec2(${FrostmereCampWood.cut.x}, ${FrostmereCampWood.cut.y});
                    // Prism U runs around the whole perimeter, so every facet needs the same crop.
                    ${prism ? 'else face.x = 1.57 * (size.x + size.z);' : ''}
                    vec2 span = min(face * (endGrain ? vec2(1.6) : vec2(1.45, 0.83)), vec2(0.96));
                    vec2 seed = fract(world3.xz * vec2(7.31, 5.79) + world3.zx * vec2(3.13, 2.67));
                    uvUpdated = 0.02 + seed * (0.96 - span) + uvUpdated * span;
                } else {
                    uvUpdated *= face / max(1.0, max(size.x, size.z));
                }
            }
            #endif
            uvUpdated += blockAtlasOffset;
        `)
        material.Fragment_Definitions(varyings)
        material.Fragment_Before_Lights('surfaceAlbedo *= vBlockAlbedoScale;')
        material.Fragment_Before_FinalColorComposition(`
            float blockTopGlow = vBlockTopGlow * smoothstep(0.75, 0.95, geometricNormalW.y);
            finalEmissive += vec3(0.55, 0.18, 0.045) * (vec3(0.035) + surfaceAlbedo) * blockTopGlow;
        `)
        material.bumpTexture = new Texture(this.BASE_PATH + 'block_materials1_norm.png', scene)
        material.bumpTexture.level = 1.5
        material.bumpTexture.uScale = 1 / 16
        material.bumpTexture.vScale = 1 / 16

        material.emissiveTexture = new Texture(this.BASE_PATH + 'block_materials1_emissive.png', scene)
        material.emissiveTexture.uScale = 1 / 16
        material.emissiveTexture.vScale = 1 / 16
        material.emissiveColor = new Color3(1, 1, 1)

        return material
    },

    createWeaponTrailMaterial(scene: Scene): StandardMaterial {
        const mat = new StandardMaterial('swordTrailMat', scene)
        mat.disableLighting = true
        mat.emissiveColor = new Color3(1, 1, 1)
        mat.alpha = 0.25
        return mat
    },

    createCompactWeaponTrailMaterial(scene: Scene): StandardMaterial {
        const opacity = new DynamicTexture('compactWeaponTrailOpacity', {width: 2, height: 64}, scene, false)
        const context = opacity.getContext()
        // The newest trail segment is at v = 1, corresponding to the top of the uploaded texture.
        const fade = context.createLinearGradient(0, 0, 0, 64)
        fade.addColorStop(0, 'rgba(255,255,255,0.9)')
        fade.addColorStop(0.35, 'rgba(255,255,255,0.52)')
        fade.addColorStop(0.75, 'rgba(255,255,255,0.1)')
        fade.addColorStop(1, 'rgba(255,255,255,0)')
        context.fillStyle = fade
        context.fillRect(0, 0, 2, 64)
        opacity.wrapU = Texture.CLAMP_ADDRESSMODE
        opacity.wrapV = Texture.CLAMP_ADDRESSMODE
        opacity.update(true)

        const mat = new StandardMaterial('compactWeaponTrailMat', scene)
        mat.disableLighting = true
        mat.diffuseColor = Color3.Black()
        mat.specularColor = Color3.Black()
        mat.emissiveColor = new Color3(0.9, 0.94, 1)
        mat.alpha = 0.21
        mat.disableDepthWrite = true
        mat.opacityTexture = opacity
        return mat
    },

    createBlockMatTrans(scene: Scene): PBRCustomMaterial {
        const material = this.getPBRCustomMaterial(scene, "sym_block_mats_trans", this.BASE_PATH, 'block_materials_trans.png', 1 / 16, 1 / 16, false)
        const texture = material.albedoTexture as Texture
        texture.hasAlpha = true
        texture.getAlphaFromRGB = false
        texture.updateSamplingMode(Texture.NEAREST_NEAREST)
        material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND
        material.useAlphaFromAlbedoTexture = true
        material.alpha = 1
        material.forceAlphaTest = false
        material.backFaceCulling = false
        material.needDepthPrePass = true
        return material
    },

    createPowerStrikeWeaponTrailMaterial(scene: Scene): StandardMaterial {
        const opacity = new DynamicTexture('powerStrikeTrailOpacity', {width: 2, height: 64}, scene, false)
        const context = opacity.getContext()
        const fade = context.createLinearGradient(0, 0, 0, 64)
        fade.addColorStop(0, 'rgba(255,255,255,1)')
        fade.addColorStop(0.12, 'rgba(255,255,255,0.54)')
        fade.addColorStop(0.28, 'rgba(255,255,255,0.12)')
        fade.addColorStop(0.55, 'rgba(255,255,255,0)')
        context.fillStyle = fade
        context.fillRect(0, 0, 2, 64)
        opacity.wrapU = Texture.CLAMP_ADDRESSMODE
        opacity.wrapV = Texture.CLAMP_ADDRESSMODE
        opacity.update()

        const mat = new StandardMaterial('powerStrikeWeaponTrailMat', scene)
        mat.disableLighting = true
        mat.diffuseColor = Color3.Black()
        mat.emissiveColor = new Color3(1, 0.61, 0.25)
        mat.specularColor = Color3.Black()
        mat.alpha = 0.57
        mat.alphaMode = Constants.ALPHA_ADD
        mat.disableDepthWrite = true
        mat.opacityTexture = opacity
        return mat
    },

    createPreciseShotArrowTrailMaterial(scene: Scene): ShaderMaterial {
        const mat = new ShaderMaterial('preciseShotArrowTrailMat', scene, {
            vertexSource: `
                precision highp float;
                attribute vec3 position;
                attribute vec2 uv;
                uniform mat4 worldViewProjection;
                varying float vAlongTrail;
                void main() {
                    vAlongTrail = uv.y;
                    gl_Position = worldViewProjection * vec4(position, 1.);
                }`,
            fragmentSource: `
                precision highp float;
                varying float vAlongTrail;
                void main() {
                    vec3 amber = vec3(1., .53, .20);
                    vec3 ivory = vec3(1., .97, .80);
                    vec3 tint = mix(amber, ivory, smoothstep(.35, .98, vAlongTrail));
                    float opacity = smoothstep(.30, 1., vAlongTrail) * .88;
                    gl_FragColor = vec4(tint, opacity);
                }`,
        }, {attributes: ['position', 'uv'], uniforms: ['worldViewProjection'], needAlphaBlending: true})
        mat.alphaMode = Constants.ALPHA_ADD
        mat.disableDepthWrite = true
        return mat
    },

    getPBRMaterial(scene: Scene, name: string, pathToAlbedo: string | null, hasAlpha: boolean = false, invertY: boolean, options: PBRBasicAtts, pathToEmissive: string | null = null): PBRMaterial {
        const mat = new PBRMaterial(name, scene)
        if (pathToAlbedo) {
            const albedoTexture = new Texture(pathToAlbedo, scene, {invertY: invertY})
            albedoTexture.hasAlpha = hasAlpha
            albedoTexture.gammaSpace = true
            mat.albedoTexture = albedoTexture
        }
        if (pathToEmissive) {
            const emissiveTexture = new Texture(pathToEmissive, scene, {invertY: invertY})
            emissiveTexture.gammaSpace = true
            mat.emissiveTexture = emissiveTexture
            mat.emissiveColor = new Color3(1, 1, 1)
        }
        mat.metallic = options.metallic
        mat.roughness = options.roughness
        mat.directIntensity = options.directIntensity
        mat.environmentIntensity = options.environmentIntensity

        return mat
    },

    getPBRCustomMaterial(scene: Scene, name: string, basePath: string, texturePath: string, uScale: number, vScale: number, hasAlpha: boolean): PBRCustomMaterial {
        return this.getPBRCustomMaterialFrom(scene, name, basePath, texturePath, uScale, vScale, hasAlpha, {
            metallic: 0.0,
            roughness: 1.0,
            directIntensity: 0.75,
            environmentIntensity: 1,
            }
        )
    },

    getPBRCustomMaterialFrom(scene: Scene, name: string, basePath: string, texturePath: string, uScale: number, vScale: number, hasAlpha: boolean,
                             options: PBRBasicAtts, invertY: boolean = true): PBRCustomMaterial {
        const albedoTexture = new Texture(basePath + texturePath, scene, {invertY})
        if (uScale != 1) {
            albedoTexture.uScale = uScale
        }
        if (vScale != 1) {
            albedoTexture.vScale = vScale
        }
        albedoTexture.gammaSpace = true;

        const mat = new PBRCustomMaterial(name, scene)
        mat.albedoTexture = albedoTexture
        mat.metallic = options.metallic
        mat.roughness = options.roughness
        mat.backFaceCulling = true;
        mat.twoSidedLighting = true;
        mat.directIntensity = options.directIntensity
        mat.environmentIntensity = options.environmentIntensity
        mat.usePhysicalLightFalloff = false;
        if (hasAlpha) {
            albedoTexture.updateSamplingMode(Texture.NEAREST_NEAREST)
            mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST
            mat.useAlphaFromAlbedoTexture = true
            mat.alphaCutOff = 0.5;
            mat.forceAlphaTest = true
        }

        mat.AddAttribute("uvc");
        if (uScale != 1 || vScale != 1) {
            mat.Vertex_Definitions(`attribute vec2 uvc;`)
            mat.Vertex_Before_PositionUpdated(`uvUpdated = uvUpdated + uvc;`)
            mat.Vertex_After_WorldPosComputed(`vAlbedoUV = uvUpdated;`)
        }

        return mat
    },

}


class MaterialEnum {
    index: number
    uv: Vector2
    uvScale: Vector2

    constructor(index: number, uv: Vector2, uvScale: Vector2 = new Vector2(1, 1)) {
        this.index = index
        this.uv = uv
        this.uvScale = uvScale
    }
}

export const MaterialEnum1 = {
    BRICK_RED: new MaterialEnum(1, new Vector2(0.5, 14.5)),
    BRICK_GRAY: new MaterialEnum(2, new Vector2(2.5, 14.5)),
    BRICK_BLACK: new MaterialEnum(3, new Vector2(4.5, 14.5)),
    BRICK_DARK_GRAY: new MaterialEnum(7, new Vector2(6.5, 14.5)),
    ROCK1: new MaterialEnum(4, new Vector2(0.5, 4.5)),
    ROCK1_BEIGE: new MaterialEnum(6, new Vector2(2.5, 4.5)),
    SNOW: new MaterialEnum(8, new Vector2(4.5, 4.5)),
    SNOW_SMALL: new MaterialEnum(18, new Vector2(4.5, 4.5), new Vector2(0.5, 0.5)),
    WOOD_1: new MaterialEnum(9, new Vector2(0.5, 12.5)),
    WOOD_2: new MaterialEnum(10, new Vector2(2.5, 12.5)),
    WOOD_3: new MaterialEnum(11, new Vector2(4.5, 12.5)),
    WOOD_PLANKS: new MaterialEnum(12, new Vector2(6.5, 12.5)),
    WOOD_PLANKS_DARK: new MaterialEnum(13, new Vector2(8.5, 12.5)),
    WOOD_CUT: new MaterialEnum(14, new Vector2(10.5, 12.5)),
    EMBERS: new MaterialEnum(17, new Vector2(0.5, 10.5)),
    TERRAIN_ROCK: new MaterialEnum(19, new Vector2(6.5, 4.5)),
    TERRAIN_DIRT: new MaterialEnum(20, new Vector2(0.5, 2.5)),
    TERRAIN_MUD: new MaterialEnum(21, new Vector2(2.5, 2.5)),
    TERRAIN_GRASS: new MaterialEnum(22, new Vector2(4.5, 2.5)),
    TERRAIN_WINTER_GRASS: new MaterialEnum(23, new Vector2(6.5, 2.5)),
    STEEL_1: new MaterialEnum(25, new Vector2(0.5, 8.5)),
    HAY: new MaterialEnum(33, new Vector2(0.5, 6.5)),
    ROOF_TILE: new MaterialEnum(34, new Vector2(2.5, 6.5)),

    getMaterialByIndex(index: number): Vector2 {
        return Object.values(MaterialEnum1).find(item => item.index === index)?.uv;
    }
}

export const FrostmereCampWood = {
    pale: new Vector2(12.5, 12.5),
    dark: new Vector2(14.5, 12.5),
    cut: new Vector2(4.5, 6.5),
}

export const TerrainEnum1 = {
    TERRAIN_DIRT: {index: 1},
    TERRAIN_GRASS: {index: 2},
    TERRAIN_ROCK: {index: 3},
    TERRAIN_MUDDY_DIRT: {index: 4},
    TERRAIN_GRASS_WINTER: {index: 5},

    TERRAIN_SNOW_DIRT: {index: 101},
    TERRAIN_SNOW_GRASS: {index: 102},
    TERRAIN_SNOW_ROCK: {index: 103},
    TERRAIN_SNOW_MUDDY_DIRT: {index: 104},
    TERRAIN_SNOW_GRASS_WINTER: {index: 105},
}

export const MaterialEnumTrans = {
    GLASS: new MaterialEnum(1, new Vector2(0.5, 14.5)),
    WATER: new MaterialEnum(2, new Vector2(0.5, 12.5)),
}
