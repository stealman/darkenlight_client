import { createGreavesMaterial, greavesStyles } from './greaves'
import { PBRMaterial, Scene, Texture, TransformNode, Vector2, Vector3 } from '@babylonjs/core'
import { BabylonUtils } from '@/babylon/utils'
import { EquipItemType} from '@/babylon/item/equipManager'
import { EquipCbItem} from '@/babylon/item/codebook/equipCbItem'
import { EquipSlotModelsCb } from '@/data/items/item'
import { Materials } from '@/babylon/materials'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { LeatherArmorMaterials } from '@game/character/items/codebook/armorsCodebook'

export const BASE_EQUIP_MATERIAL_PATH = "/models/equip/"

// Armor materialId is a 1-based tile position in this atlas; EquipItem converts it to materialId - 1.
const plateArmorMaterialAtlasSize = new Vector2(4, 4)
// Server material IDs are converted to zero-based indices before rendering.
// The generated/exported atlas order is steel, agapyte, astracyte, gold,
// blood stone, dark stone, mythril. getAtlasUvcOffsets counts rows from the
// bottom, hence 12–15 for the visible top row.
// Missing materials deliberately use the top-left steel tile.
const plateArmorMaterialAtlasIndices = new Map<number, number>([
    [0, 12],
    [2, 13],
    [1, 14],
    [3, 15],
    [4, 8],
    [5, 9],
    [7, 10],
])

const TEXTURED_PLATE_ARMOR_CACHE_VERSION = '20261020-material-atlas'
const TEXTURED_PLATE_HELMET_CACHE_VERSION = '20261020-material-atlas-jpg'
const TEXTURED_PLATE_PAULDRON_CACHE_VERSION = '20261020-material-atlas-jpg'
const TEXTURED_SHIELD_CACHE_VERSION = '20261021-material-atlas-jpg'
const TEXTURED_CHAIN_MAIL_CACHE_VERSION = '20261020-material-atlas-jpg'
const TEXTURED_CHAIN_COIF_CACHE_VERSION = '20261020-material-atlas-jpg'
const TEXTURED_CHAIN_PAULDRON_CACHE_VERSION = '20261020-material-atlas-jpg'
const ARMOR_NORMAL_CACHE_VERSION = '20261021-single-tile'
const LEATHER_ARMOR_ATLAS_CACHE_VERSION = '20261121-common-leather'

export interface TexturedArmorAsset {
    leather?: boolean
    modelFile: string
    albedoFile: string
    normalFile?: string
    metallic: number
    roughness: number
    directIntensity: number
    environmentIntensity: number
}

export const leatherArmorAtlasIndices = new Map(LeatherArmorMaterials.map(({id}, index) => [
    id - 1, 12 + index % 4 - 4 * Math.floor(index / 4),
]))

function leatherAsset(modelFile: string, albedoFile: string, normalFile?: string): TexturedArmorAsset {
    return {modelFile, albedoFile, normalFile, leather: true, metallic: 0, roughness: 1, directIntensity: 1, environmentIntensity: 1}
}

export const LeatherArmorAssets = {
    male: leatherAsset('male-armor-leather.glb', 'leather_armor_male.jpg', 'leather_armor_male_normal.png'),
    female: leatherAsset('female-armor-leather.glb', 'leather_armor_female.jpg', 'leather_armor_female_normal.png'),
    head: leatherAsset('helmet-leather.glb', 'leather_helmet.jpg'),
    arms: leatherAsset('pauldron-leather.glb', 'leather_pauldron.jpg', 'leather_pauldron_normal.png'),
}

export const chainArmorModels = new Set([
    EquipSlotModelsCb.CHAIN_MAIL.modelId,
    EquipSlotModelsCb.CHAIN_COIF.modelId,
    EquipSlotModelsCb.CHAIN_PAULDRONS.modelId,
])

// Bind-space attachments. Drops and non-character wearers keep their normalized models.
export const maleArmorFiles = new Map<number, string>([
    [EquipSlotModelsCb.CHAIN_MAIL.modelId, 'mail-male-cuirass.glb'],
    [EquipSlotModelsCb.CHAIN_COIF.modelId, 'mail-male-helmet.glb'],
    [EquipSlotModelsCb.CHAIN_PAULDRONS.modelId, 'mail-male-pauldron.glb'],
    [EquipSlotModelsCb.ARMOR_PLATE.modelId, 'plate-male-cuirass.glb'],
    [EquipSlotModelsCb.HELM.modelId, 'plate-male-helmet.glb'],
    [EquipSlotModelsCb.PAULDRONS_PLATE.modelId, 'plate-male-pauldron.glb'],
])

/** Shared asset metadata for runtime armour and the GM model-render preview. */
export const TEXTURED_ARMOR_ASSETS = new Map<number, TexturedArmorAsset>([
    [EquipSlotModelsCb.ARMOR_PLATE.modelId, { modelFile: `male-armor-plate.glb?v=${TEXTURED_PLATE_ARMOR_CACHE_VERSION}`, albedoFile: `plate_armor.jpg?v=${TEXTURED_PLATE_ARMOR_CACHE_VERSION}`, normalFile: 'plate_armor_normal.png', metallic: 0.75, roughness: 0.9, directIntensity: 1.5, environmentIntensity: 1.2 }],
    [EquipSlotModelsCb.HELM.modelId, { modelFile: `helmet-plate.glb?v=${TEXTURED_PLATE_HELMET_CACHE_VERSION}`, albedoFile: `plate_helmet.jpg?v=${TEXTURED_PLATE_HELMET_CACHE_VERSION}`, normalFile: 'plate_helmet_normal.png', metallic: 0.75, roughness: 0.9, directIntensity: 1.5, environmentIntensity: 1.2 }],
    [EquipSlotModelsCb.PAULDRONS_PLATE.modelId, { modelFile: `pauldron-plate.glb?v=${TEXTURED_PLATE_PAULDRON_CACHE_VERSION}`, albedoFile: `plate_pauldron.jpg?v=${TEXTURED_PLATE_PAULDRON_CACHE_VERSION}`, normalFile: 'plate_pauldron_normal.png', metallic: 0.75, roughness: 0.9, directIntensity: 1.5, environmentIntensity: 1.2 }],
    [EquipSlotModelsCb.SHIELD.modelId, { modelFile: `shield.glb?v=${TEXTURED_SHIELD_CACHE_VERSION}`, albedoFile: `shield.jpg?v=${TEXTURED_SHIELD_CACHE_VERSION}`, normalFile: 'shield_normal.png', metallic: 0.75, roughness: 0.9, directIntensity: 1.5, environmentIntensity: 1.2 }],
    [EquipSlotModelsCb.CHAIN_MAIL.modelId, { modelFile: `male-armor-chain.glb?v=${TEXTURED_CHAIN_MAIL_CACHE_VERSION}`, albedoFile: `chain_mail.jpg?v=${TEXTURED_CHAIN_MAIL_CACHE_VERSION}`, normalFile: 'chain_mail_normal.png', metallic: 0.5, roughness: 1, directIntensity: 1.75, environmentIntensity: 1.4 }],
    [EquipSlotModelsCb.CHAIN_COIF.modelId, { modelFile: `chain-coif.glb?v=${TEXTURED_CHAIN_COIF_CACHE_VERSION}`, albedoFile: `chain_coif.jpg?v=${TEXTURED_CHAIN_COIF_CACHE_VERSION}`, normalFile: 'chain_coif_normal.png', metallic: 0.5, roughness: 1, directIntensity: 1.75, environmentIntensity: 1.4 }],
    [EquipSlotModelsCb.CHAIN_PAULDRONS.modelId, { modelFile: `pauldron-chain.glb?v=${TEXTURED_CHAIN_PAULDRON_CACHE_VERSION}`, albedoFile: `chain_pauldron.jpg?v=${TEXTURED_CHAIN_PAULDRON_CACHE_VERSION}`, normalFile: 'chain_pauldron_normal.png', metallic: 0.5, roughness: 1, directIntensity: 1.75, environmentIntensity: 1.4 }],
    [EquipSlotModelsCb.LEATHER_ARMOR.modelId, LeatherArmorAssets.male],
    [EquipSlotModelsCb.LEATHER_HELMET.modelId, LeatherArmorAssets.head],
    [EquipSlotModelsCb.LEATHER_PAULDRONS.modelId, LeatherArmorAssets.arms],
])

function createArmorNormalTexture(scene: Scene, fileName: string): Texture {
    const texture = new Texture(
        `${BASE_EQUIP_MATERIAL_PATH}armors/${fileName}?v=${ARMOR_NORMAL_CACHE_VERSION}`,
        scene,
        { invertY: false },
    )
    texture.gammaSpace = false
    texture.wrapU = Texture.WRAP_ADDRESSMODE
    texture.wrapV = Texture.WRAP_ADDRESSMODE
    return texture
}

export function createLeatherArmorMaterial(scene: Scene, name: string, asset: TexturedArmorAsset, atlas?: Texture) {
    const material = new PBRCustomMaterial(name, scene)
    const albedo = atlas ?? new Texture(
        `${BASE_EQUIP_MATERIAL_PATH}armors/${asset.albedoFile}?v=${LEATHER_ARMOR_ATLAS_CACHE_VERSION}`,
        scene, {invertY: false},
    )
    albedo.uScale = albedo.vScale = 1 / 4
    material.albedoTexture = albedo
    material.metallic = asset.metallic
    material.roughness = asset.roughness
    material.directIntensity = asset.directIntensity
    material.environmentIntensity = asset.environmentIntensity
    if (asset.normalFile) material.bumpTexture = createArmorNormalTexture(scene, asset.normalFile)
    const renderBackFaces = asset === LeatherArmorAssets.head
    material.backFaceCulling = !renderBackFaces
    material.twoSidedLighting = !renderBackFaces
    material.usePhysicalLightFalloff = false
    material.AddAttribute('uvc')
    material.Vertex_Definitions('attribute vec2 uvc;')
    // The normal texture is a single tile with its original model UVs.
    material.Vertex_MainEnd(`
        #if defined(ALBEDO) && ALBEDODIRECTUV == 0
            vAlbedoUV += vec2(albedoMatrix * vec4(uvc, 0.0, 0.0));
        #endif
    `)
    return material
}

/** Textured Tripo armour is intentionally excluded from every shadow-generator render list. */
export const TEXTURED_ARMOR_MODEL_IDS = new Set([...TEXTURED_ARMOR_ASSETS.keys(), ...greavesStyles.keys()])

/** A new material per model, shared by every colour through the uvc atlas offset. */
export function createArmorMaterial(scene: Scene, data: EquipCbItem) {
    const style = greavesStyles.get(data.id)
    if (style) return createGreavesMaterial(scene, style)
    const asset = TEXTURED_ARMOR_ASSETS.get(data.id)!
    if (asset.leather) {
        return createLeatherArmorMaterial(scene, data.model, asset)
    }
    const material = Materials.getPBRCustomMaterialFrom(
        scene, data.model, BASE_EQUIP_MATERIAL_PATH + 'armors/', asset.albedoFile,
        1 / data.matCols, 1 / data.matRows, false, asset, false,
    )
    // Some faces have inconsistent winding. Keep the authored normals on both sides.
    material.backFaceCulling = false
    material.twoSidedLighting = false
    if (asset.normalFile) material.bumpTexture = createArmorNormalTexture(scene, asset.normalFile)
    return material
}

export const ArmorsCbManager = {
    itemSourceParent: null as TransformNode | null,

    async initArmors(map: Map<number, EquipItemType>, scene: Scene) {
        this.itemSourceParent = new TransformNode("mobArmorSources", scene)

        await Promise.all(Object.values(ArmorModelsCb).map(async data => {
            const file = TEXTURED_ARMOR_ASSETS.get(data.id)?.modelFile ?? data.model + '.glb'
            map.set(data.id, await this.getTexturedArmor(data, createArmorMaterial(scene, data), file))
        }))
    },

    async getTexturedArmor(data: EquipCbItem, material: PBRMaterial, fileName: string): Promise<EquipItemType> {
        const item = new EquipItemType(data)
        await item.initializeMeshGlb(
            this.itemSourceParent!,
            this.itemSourceParent!.getScene(),
            `armors/${fileName}`,
            material,
            data.pos,
            data.rot,
            data.scale,
            data.id === ArmorModelsCb.SHIELD.id,
        )
        return item
    }
}

export const ArmorModelsCb = {
    PLATE_ARMOR_MALE: new EquipCbItem(EquipSlotModelsCb.ARMOR_PLATE.modelId, 'male-armor-plate2', new Vector3(0, 0.39, 0.01), new Vector3(0.23, 0.22, 0.24), null, plateArmorMaterialAtlasSize, plateArmorMaterialAtlasIndices, 12),

    HELM_MALE: new EquipCbItem(EquipSlotModelsCb.HELM.modelId, 'male-helmet', new Vector3(0, 0.25, 0.01), BabylonUtils.getSymVector(0.215), null, plateArmorMaterialAtlasSize, plateArmorMaterialAtlasIndices, 12),
    SHIELD: new EquipCbItem(EquipSlotModelsCb.SHIELD.modelId, 'shield', new Vector3(0.15, 0, 0.15), new Vector3(0.22, 0.22, 0.2), null, plateArmorMaterialAtlasSize, plateArmorMaterialAtlasIndices, 12),

    PAULDRON_MALE: new EquipCbItem(EquipSlotModelsCb.PAULDRONS_PLATE.modelId, 'male-pauldron-plate', new Vector3(-0.06, 0, 0), new Vector3(0.26, 0.32, 0.36), null, plateArmorMaterialAtlasSize, plateArmorMaterialAtlasIndices, 12),

    LEG_MALE: new EquipCbItem(EquipSlotModelsCb.LEGS_PLATE.modelId, 'male-leg-plate', Vector3.Zero(), Vector3.One(), null, plateArmorMaterialAtlasSize, plateArmorMaterialAtlasIndices, 12),

    CHAIN_MAIL_MALE: new EquipCbItem(EquipSlotModelsCb.CHAIN_MAIL.modelId, 'male-armor-chain', new Vector3(0, 0.39, 0.01), new Vector3(0.23, 0.22, 0.24), null, plateArmorMaterialAtlasSize, plateArmorMaterialAtlasIndices, 12),

    CHAIN_COIF_MALE: new EquipCbItem(EquipSlotModelsCb.CHAIN_COIF.modelId, 'male-coif', new Vector3(0, 0.25, -0.02), BabylonUtils.getSymVector(0.2), null, plateArmorMaterialAtlasSize, plateArmorMaterialAtlasIndices, 12),

    CHAIN_PAULDRONS_MALE: new EquipCbItem(EquipSlotModelsCb.CHAIN_PAULDRONS.modelId, 'male-pauldron-chain', new Vector3(-0.06, 0, 0), new Vector3(0.26, 0.32, 0.36), null, plateArmorMaterialAtlasSize, plateArmorMaterialAtlasIndices, 12),

    CHAIN_GREAVES_MALE: new EquipCbItem(EquipSlotModelsCb.CHAIN_GREAVES.modelId, 'male-leg-chain', Vector3.Zero(), Vector3.One(), null, plateArmorMaterialAtlasSize, plateArmorMaterialAtlasIndices, 12),

    LEATHER_ARMOR_MALE: new EquipCbItem(EquipSlotModelsCb.LEATHER_ARMOR.modelId, 'male-armor-leather', new Vector3(0, 0.39, 0.01), new Vector3(0.23, 0.22, 0.24), null, plateArmorMaterialAtlasSize, leatherArmorAtlasIndices, 12),
    LEATHER_HELMET: new EquipCbItem(EquipSlotModelsCb.LEATHER_HELMET.modelId, 'helmet-leather', new Vector3(0, 0.25, 0.01), BabylonUtils.getSymVector(0.215), null, plateArmorMaterialAtlasSize, leatherArmorAtlasIndices, 12),
    LEATHER_PAULDRONS: new EquipCbItem(EquipSlotModelsCb.LEATHER_PAULDRONS.modelId, 'pauldron-leather', new Vector3(-0.06, 0, 0), new Vector3(0.26, 0.32, 0.36), null, plateArmorMaterialAtlasSize, leatherArmorAtlasIndices, 12),
    LEATHER_GREAVES: new EquipCbItem(EquipSlotModelsCb.LEATHER_GREAVES.modelId, 'male-leg-leather', Vector3.Zero(), Vector3.One(), null, plateArmorMaterialAtlasSize, leatherArmorAtlasIndices, 12),
}
