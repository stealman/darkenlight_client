import type { ClothingColors } from '@game/character/characterAppearance'
import { type AbstractMesh, Color3, Matrix, type Node, PBRMaterial, Scene, Texture, Vector3 } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import type { EquipItem, EquipItemType } from '@/babylon/item/equipManager'
import type { GameShadowGenerator } from '@/babylon/scene/lighting/gameShadowGenerator'
import type { CharacterGender } from './characterAppearance'
import { addCharacterEnvironment } from './characterEnvironment'

// The cloth map stores shirt and trouser coverage in RG and fabric shading in B.
// Both halves also match the fixed body tiles at the top of the wardrobe atlas.
export const clothingPalette = ['#bfa67f', '#584c40', '#44434a', '#81827a', '#556043', '#47655f', '#465979', '#725269', '#843f39', '#a16b3f']
export const defaultClothing = {shirt: clothingPalette[0], trousers: clothingPalette[1]}
const clothMap = new WeakMap<Scene, Texture>()
const dyes = new WeakMap<AbstractMesh, {shirt: Color3, trousers: Color3}>()
const dye = (hex: string) => Color3.FromHexString(hex).toLinearSpace()
const undyed = {shirt: dye(defaultClothing.shirt), trousers: dye(defaultClothing.trousers)}

export function setClothingColors(mesh: AbstractMesh, colors?: ClothingColors) {
    if (colors) dyes.set(mesh, {shirt: dye(colors.shirt), trousers: dye(colors.trousers)})
    else dyes.delete(mesh)
}

const project = (slot: number) => `
    vPositionFromLight${slot} = lightMatrix${slot} * savedPosition;
    #ifdef USE_REVERSE_DEPTHBUFFER
        vDepthMetric${slot} = (-vPositionFromLight${slot}.z + light${slot}.depthValues.x) / light${slot}.depthValues.y;
    #else
        vDepthMetric${slot} = (vPositionFromLight${slot}.z + light${slot}.depthValues.x) / light${slot}.depthValues.y;
    #endif
`
// The personal spot is the first light indoors and follows the sun outdoors.
const personalShadowProjection = `
    #if defined(SPOTLIGHT0) && defined(SHADOW0)
        ${project(0)}
    #elif defined(DIRLIGHT0) && defined(SPOTLIGHT1) && defined(SHADOW1)
        ${project(1)}
    #endif
`

const bodyShadows = new WeakMap<AbstractMesh, GameShadowGenerator>()

// Resolve the light owner directly, without scanning every wearer on each map update.
const equipmentByRoot = new WeakMap<Node, ReadonlyMap<string, EquipItem>>()

export function registerBodyShadow(mesh: AbstractMesh, shadow: GameShadowGenerator, root: Node, equipment: ReadonlyMap<string, EquipItem>) {
    if (!shadow?.backFaceCasters) return
    shadow.backFaceCasters.add(mesh)
    bodyShadows.set(mesh, shadow)
    equipmentByRoot.set(root, equipment)
}

// The waist can shadow itself mid-stride. When the personal shadow map skips a
// frame, sample the same rigid pose that was drawn into it, including its rotation.
export function trackTorsoShadow(material: PBRCustomMaterial, shadow: GameShadowGenerator, type: EquipItemType) {
    const pose = Matrix.Identity()
    const map = shadow.getShadowMap()
    if (!map) return
    let currentPose: Matrix | undefined
    const capture = map.onBeforeRenderObservable.add(() => {
        const root = shadow.getLight().parent
        const torso = root && equipmentByRoot.get(root)?.get('BODY')
        currentPose = torso?.type === type ? torso.attachmentWorldMatrix ?? undefined : undefined
        if (currentPose) pose.copyFrom(currentPose)
    })
    material.onDisposeObservable.addOnce(() => map.onBeforeRenderObservable.remove(capture))
    material.AddUniform('torsoShadowPose', 'mat4', pose)
    material.AddUniform('torsoPivot', 'vec4', null)
    material.onBindObservable.add(() => {
        // Match the exact float32 translation of this thin instance, leaving other wearers alone.
        const m = currentPose?.m
        const effect = material.getEffect()
        if (m && shadow.getDarkness() < 1) effect.setFloat4('torsoPivot', m[12], m[13], m[14], 1)
        else effect.setFloat4('torsoPivot', 0, 0, 0, 0)
    })
    material.Vertex_MainEnd(`
        ${material.CustomParts.Vertex_MainEnd ?? ''}
        #if defined(THIN_INSTANCES) && defined(SHADOWS)
            if (all(equal(world3, torsoPivot))) {
                vec4 savedPosition = world * torsoShadowPose * vec4(position, 1.0);
                ${personalShadowProjection}
            }
        #endif
    `)
}

export function addClothingDyes(material: PBRCustomMaterial, layout: CharacterGender | 'wardrobe') {
    const scene = material.getScene()
    let map = clothMap.get(scene)
    if (!map) {
        map = new Texture('/models/human/clothing.png', scene, {invertY: false})
        map.gammaSpace = false
        map.wrapU = map.wrapV = Texture.CLAMP_ADDRESSMODE
        clothMap.set(scene, map)
    }
    material.AddUniform('clothMap', 'sampler2D', map)
    material.AddUniform('shirtDye', 'vec3', null)
    material.AddUniform('trouserDye', 'vec3', null)
    const offset = Vector3.Zero()
    material.AddUniform('bodyShadowOffset', 'vec3', null)
    material.Vertex_MainEnd(`
        ${material.CustomParts.Vertex_MainEnd ?? ''}
        #ifdef SHADOWS
            if (any(notEqual(bodyShadowOffset, vec3(0.0)))) {
                vec4 savedPosition = worldPos + vec4(bodyShadowOffset, 0.0);
                ${personalShadowProjection}
            }
        #endif
    `)
    material.onBindObservable.add(mesh => {
        const colors = dyes.get(mesh) ?? undyed
        const effect = material.getEffect()
        const shadow = bodyShadows.get(mesh)
        if (shadow) effect.setVector3('bodyShadowOffset', shadow.getBodyShadowOffset(mesh, offset))
        else effect.setFloat3('bodyShadowOffset', 0, 0, 0)
        effect.setColor3('shirtDye', colors.shirt)
        effect.setColor3('trouserDye', colors.trousers)
    })
    const uv = layout === 'wardrobe' ? 'vAlbedoUV * vec2(2.0, 4.0)'
        : `vec2(vAlbedoUV.x * 0.5 + ${layout === 'F' ? '0.5' : '0.0'}, vAlbedoUV.y)`
    material.Fragment_Before_Lights(`
        ${layout === 'F' ? 'normalW = vec3(0.0, 1.0, 0.0);' : ''}
        float coverage = 0.0;
        #ifdef ALBEDO
            vec2 clothUV = ${uv};
            vec3 cloth = texture2D(clothMap, clothUV).rgb;
            ${layout === 'wardrobe' ? 'cloth.rg *= float(max(clothUV.x, clothUV.y) < 1.0);' : ''}
            coverage = cloth.r + cloth.g;
            float shade = cloth.b * (255.0 / 158.0);
            surfaceAlbedo = surfaceAlbedo * (1.0 - coverage)
                + (shirtDye * cloth.r + trouserDye * cloth.g) * shade * shade;
        #endif
    `)
    material.Fragment_Before_FinalColorComposition(`
        finalEmissive = mix(finalEmissive, surfaceAlbedo * vEmissiveColor * vLightingIntensity.y, coverage);
        ${material.CustomParts.Fragment_Before_FinalColorComposition ?? ''}
    `)
}

const bodyMaterials = new WeakMap<Scene, Map<CharacterGender, PBRMaterial>>()

export function getCharacterBodyMaterial(scene: Scene, gender: CharacterGender): PBRMaterial {
    let materials = bodyMaterials.get(scene)
    if (!materials) {
        materials = new Map()
        bodyMaterials.set(scene, materials)
    }
    let material = materials.get(gender)
    if (!material) {
        const female = gender === 'F'
        const skin = new PBRCustomMaterial(female ? 'human_female-body' : 'human_male-body', scene)
        const texture = female ? 'human_female.png' : 'human_male.jpg'
        material = createCharacterMaterial(scene, '/models/human/' + texture, skin)
        addClothingDyes(skin, gender)
        if (!female) {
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
export function createCharacterMaterial(scene: Scene, albedoPath: string, material: PBRMaterial): PBRMaterial {
    const texture = new Texture(albedoPath, scene, { invertY: false })
    texture.hasAlpha = false
    texture.gammaSpace = true
    material.albedoTexture = texture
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

// Inventory icons and equipped pieces use the same fitted wardrobe atlases.
export function fittedArmorStyle(style: string, gender: CharacterGender) {
    if (style === 'plate') return gender === 'F' ? 'plate-female' : 'plate-male'
    if (style === 'mail') return gender === 'F' ? 'mail-female' : 'mail-male'
}

export function createFittedArmorMaterial(scene: Scene, style: string) {
    const surface = createWardrobeSurface(scene, style)
    // Mirroring the right pauldron reverses winding, not the outward normals.
    surface.twoSidedLighting = false
    surface.AddAttribute('uvc')
    surface.Vertex_Definitions('attribute vec2 uvc;')
    surface.Vertex_Before_PositionUpdated('uvUpdated += uvc * 0.25;')
    return surface
}

export function createWardrobeSurface(scene: Scene, style?: string) {
    const fittedMail = style === 'mail-male' || style === 'mail-female'
    const mail = style === 'mail' || fittedMail
    const fitted = style === 'plate-male' || style === 'plate-female' || fittedMail
    const armored = style === 'plate' || fitted || mail || style === 'leather'
    const maleRobe = style === 'sun-robe-male'
    const name = fitted ? (mail ? 'mail' : 'plate') : style
    const material = new PBRCustomMaterial(armored || maleRobe ? 'wardrobe-' + name : 'wardrobe', scene)
    const atlas = fitted ? style + '-wardrobe' : maleRobe ? 'sun-robe-male' : 'wardrobe'
    createCharacterMaterial(scene, `/models/human/${atlas}.jpg`, material)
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
