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
        if (gender === 'F') {
            material = createCharacterMaterial(scene, 'human_female-body', '/models/human/human_female.png')
        } else {
            const skin = new PBRMaterial('human_male-body', scene)
            material = createCharacterMaterial(scene, skin.name, '/models/human/human_male.jpg', skin)
            const normal = new Texture('/models/human/human_male_normal.png', scene, { invertY: false })
            normal.gammaSpace = false
            material.bumpTexture = normal
        }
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
