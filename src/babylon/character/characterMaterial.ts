import { Color3, PBRMaterial, Scene, Texture } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import type { CharacterGender } from './characterAppearance'

const bodyMaterials = new WeakMap<Scene, Map<CharacterGender, PBRMaterial>>()

export function getCharacterBodyMaterial(scene: Scene, gender: CharacterGender): PBRMaterial {
    let materials = bodyMaterials.get(scene)
    if (!materials) {
        materials = new Map()
        bodyMaterials.set(scene, materials)
    }
    let material = materials.get(gender)
    if (!material) {
        const body = gender === 'F' ? 'human_female' : 'human_male'
        material = createCharacterMaterial(scene, `${body}-body`, `/models/human/${body}.png`)
        addBootWeather(material as PBRCustomMaterial)
        materials.set(gender, material)
    }
    return material
}

function addBootWeather(material: PBRCustomMaterial) {
    material.AddUniform('bootCover', 'vec4', null)
    material.AddUniform('bootFrost', 'float', null)
    const attach = material.AttachAfterBind.bind(material)
    material.AttachAfterBind = (mesh, effect) => {
        attach(mesh, effect)
        const weather: Float32Array | undefined = mesh?.metadata?.bootWeather
        effect.setFloat4('bootCover', weather?.[0] ?? 0, weather?.[1] ?? 0, weather?.[2] ?? 0, weather?.[3] ?? 0)
        effect.setFloat('bootFrost', weather?.[4] ?? 0)
    }
    material.Vertex_Definitions('varying vec3 vBootRestPosition;')
    material.Vertex_MainBegin('vBootRestPosition = position;')
    material.Fragment_Definitions(`
        varying vec3 vBootRestPosition;
        float bootShine;

        float bootGrain(vec3 p) {
            vec3 cell = floor(p);
            vec3 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            vec4 row = vec4(0.0, 1.0, 57.0, 58.0) + dot(cell, vec3(1.0, 57.0, 113.0));
            vec4 a = fract(sin(row) * 43758.5453);
            vec4 b = fract(sin(row + 113.0) * 43758.5453);
            vec4 v = mix(a, b, f.z);
            return mix(mix(v.x, v.y, f.x), mix(v.z, v.w, f.x), f.y);
        }
    `)
    material.Fragment_Before_Lights(`
        ${material.CustomParts.Fragment_Before_Lights ?? ''}
        bootShine = 0.0;
        if (vBootRestPosition.y < 1.12 && dot(bootCover, vec4(1.0)) + bootFrost > 0.001) {
            float patches = bootGrain(vBootRestPosition * vec3(8.0, 11.0, 8.0));
            float speckle = bootGrain(vBootRestPosition * 43.0);
            float flakes = smoothstep(0.25, 0.78, patches * 0.62 + speckle * 0.38);
            float height = vBootRestPosition.y + (patches - 0.45) * 0.20;
            float sole = 1.0 - smoothstep(0.22, 0.88, height);
            float wet = bootCover.z * sole * mix(0.56, 1.0, patches);
            float mud = bootCover.y * (1.0 - smoothstep(0.25, 0.48 + bootCover.y * 0.38, height))
                * mix(0.38, 0.96, flakes);
            float dust = bootCover.w * sole * mix(0.35, 0.95, flakes);
            float frost = bootFrost * (1.0 - smoothstep(0.30, 0.79, height)) * mix(0.26, 1.0, flakes);
            float snowEdge = 0.22 + 0.70 * bootCover.x;
            float snow = bootCover.x * (1.0 - smoothstep(snowEdge - 0.24, snowEdge, height))
                * mix(0.67, 1.0, flakes);
            surfaceAlbedo *= 1.0 - wet * 0.31;
            surfaceAlbedo = mix(surfaceAlbedo, vec3(0.074, 0.043, 0.023) * mix(0.72, 1.28, speckle), mud);
            surfaceAlbedo = mix(surfaceAlbedo, vec3(0.27, 0.20, 0.13) * mix(0.73, 1.24, speckle), dust * 0.76);
            surfaceAlbedo = mix(surfaceAlbedo, vec3(0.29, 0.49, 0.61) * mix(0.70, 1.33, speckle), frost * 0.76);
            surfaceAlbedo = mix(surfaceAlbedo, vec3(0.70, 0.78, 0.83) * mix(0.84, 1.15, speckle), snow * 0.96);
            bootShine = max(wet * 0.69, frost * 0.21) * (1.0 - max(snow, dust * 0.55));
            normalW = normalize(mix(normalW, geometricNormalW, min(bootShine * 1.4, 0.85)));
        }
    `)
    material.Fragment_Custom_MetallicRoughness('metallicRoughness.g = mix(metallicRoughness.g, 0.30, bootShine);')
}

// Body and detachable heads use the same colour and lighting response.
export function createCharacterMaterial(scene: Scene, name: string, albedoPath?: string,
    material?: PBRMaterial): PBRMaterial {
    if (!material) {
        const skin = new PBRCustomMaterial(name, scene)
        // These atlases already contain painted form shading. Give the separate
        // body/head surfaces the same diffuse light response, while retaining
        // scene light intensity, attenuation and shadow reception.
        skin.Fragment_Before_Lights('normalW = vec3(0.0, 1.0, 0.0);')
        material = skin
    }
    if (albedoPath) {
        const texture = new Texture(albedoPath, scene, { invertY: false })
        texture.hasAlpha = false
        texture.gammaSpace = true
        material.albedoTexture = texture
    }
    material.metallic = 0
    material.roughness = 1
    material.directIntensity = 0.5
    material.environmentIntensity = 0.75
    material.emissiveTexture = material.albedoTexture
    material.emissiveColor = new Color3(0.075, 0.075, 0.075)
    material.backFaceCulling = false
    material.twoSidedLighting = true
    material.usePhysicalLightFalloff = false
    return material
}
