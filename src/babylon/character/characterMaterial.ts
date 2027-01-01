import { Color3, PBRMaterial, Scene, Texture } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import type { CharacterGender } from './characterAppearance'
import { addCharacterEnvironment } from './characterEnvironment'

const bodyMaterials = new WeakMap<Scene, Map<CharacterGender, PBRMaterial>>()

export function getCharacterBodyMaterial(scene: Scene, gender: CharacterGender): PBRMaterial {
    let materials = bodyMaterials.get(scene)
    if (!materials) {
        materials = new Map()
        bodyMaterials.set(scene, materials)
    }
    let material = materials.get(gender)
    if (!material) {
        if (gender === 'F') {
            material = createCharacterMaterial(scene, 'human_female-body', '/models/human/human_female.png')
        } else {
            const skin = new PBRMaterial('human_male-body', scene)
            material = createCharacterMaterial(scene, skin.name, '/models/human/human_male.jpg', skin)
            const normal = new Texture('/models/human/human_male_normal.png', scene, { invertY: false })
            normal.gammaSpace = false
            material.bumpTexture = normal
        }
        addCharacterEnvironment(material)
        materials.set(gender, material)
    }
    return material
}

// Shared colour and lighting settings for bodies and detachable heads.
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

// Each fitted set shares its atlas across the body and all three attachments.
export function createWardrobeSurface(scene: Scene, style?: string) {
    const mail = style === 'mail' || style === 'mail-male'
    const fitted = style === 'plate-male' || style === 'mail-male'
    const armored = style === 'plate' || fitted || mail || style === 'leather'
    const maleRobe = style === 'sun-robe-male'
    const name = fitted ? (mail ? 'mail' : 'plate') : style
    const material = new PBRCustomMaterial(armored || maleRobe ? 'wardrobe-' + name : 'wardrobe', scene)
    const atlas = fitted ? style + '-wardrobe' : maleRobe ? 'sun-robe-male' : 'wardrobe'
    createCharacterMaterial(scene, material.name, `/models/human/${atlas}.jpg`, material)
    if (armored) {
        // UV2 stays fixed when UV1 moves between material colours. Only the
        // metal needs the cuirass lighting. Keep skin and leather unchanged.
        const detail = (path: string) => {
            const texture = new Texture(path, scene, { invertY: false })
            texture.gammaSpace = false
            texture.coordinatesIndex = 1
            texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE
            return texture
        }
        material.bumpTexture = detail(`/models/human/${style}_normal.png`)
        material.metallicTexture = detail(`/models/human/${style}_mr.png`)
        material.metallic = mail ? 0.5 : 0.75
        material.useMetallnessFromMetallicTextureBlue = true
        material.useRoughnessFromMetallicTextureAlpha = false
        material.useRoughnessFromMetallicTextureGreen = true
        const directGain = (mail ? 1.75 : 1.5) / material.directIntensity - 1
        const environmentGain = (mail ? 1.4 : 1.2) / material.environmentIntensity - 1
        material.Fragment_Before_FinalColorComposition(`
            #if defined(REFLECTIVITY) && !defined(UNLIT)
                float metal = surfaceMetallicOrReflectivityColorMap.b;
                #ifdef BOOT_FROST_COVERAGE
                    metal *= 1.0 - BOOT_FROST_COVERAGE;
                #endif
                float directScale = 1.0 + ${directGain.toFixed(6)} * metal;
                finalDiffuse *= directScale;
                finalEmissive *= 1.0 - metal;
                #ifdef SPECULARTERM
                    finalSpecularScaled *= directScale;
                #endif
                #ifdef REFLECTION
                    float environmentScale = 1.0 + ${environmentGain.toFixed(6)} * metal;
                    finalIrradiance *= environmentScale;
                    finalRadianceScaled *= environmentScale;
                #endif
            #endif
        `)
    }
    return material
}
