import '@/babylon/installModelAssetUrls'
import '@babylonjs/loaders/glTF'
import {
    ArcRotateCamera,
    Color3,
    Color4,
    DirectionalLight,
    DynamicTexture,
    Engine,
    HemisphericLight,
    Matrix,
    MeshBuilder,
    PBRMaterial,
    Quaternion,
    Scene,
    SceneLoader,
    StandardMaterial,
    Texture,
    Vector3,
} from '@babylonjs/core'
import { ADMIN_UTILS_STORAGE_KEY, createPreviewCharacter } from './previewCharacter'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { HUMAN_ANIMATION_SPEED, HUMAN_MODEL_FILE } from '@/babylon/character/humanModelRig'
import type { CharacterModel } from '@/babylon/character/characterModel'
import type { EquipModelModifier } from '@/babylon/item/equipManager'
import { BOW_WEAPON_MATERIAL_NAMES, WAND_MATERIAL_ATLAS_TILES } from '@/babylon/item/codebook/vertexColorPalettes/types'
import { LeatherArmorMaterials, LeatherArmorModelIds, isLeatherArmorModelId } from '@game/character/items/codebook/armorsCodebook'
import './styles.css'
import { bindPreviewEquipment, bindPreviewWeapon, getPreviewPairedModifiers } from './equipmentModifierConfig'
import { initializePreviewArmorSources } from './previewArmorSources'
import { preparePreviewSkeleton } from './previewSkeleton'
import { ARMOR_WEATHERING_PRESETS, type ArmorWeatheringSettings } from './armorWeathering'

type PreviewSlot = 'body' | 'head' | 'pauldrons' | 'legs' | 'shield' | 'weapon'
type PreviewBodyVariant = 'male' | 'female'
let previewBodyVariant: PreviewBodyVariant = 'male'
let previewArmorSources: Awaited<ReturnType<typeof initializePreviewArmorSources>> | null = null
type PreviewAnimation = 'idle' | 'walk' | 'run' | 'combatIdle' | 'combatIdleTwoHanded' | 'slash' | 'jab' | 'leftSlash' | 'rightSlash' | 'highJab' | 'slash2' | 'bowAim' | 'greatAxeAttack' | 'oreMining' | 'twoHandedSwordAttack' | 'twoHandedSwordAttack2' | 'death'
type AdminUtilsSection = 'materialAtlas' | 'leatherMaterialAtlas' | 'weaponMaterialAtlas' | 'bowMaterialAtlas' | 'equipment'
type ArmorMaterialFamily = 'plate' | 'chain' | 'leather'
type MaterialFamily = ArmorMaterialFamily | 'weapon' | 'bow'
type ModifierComponent = 'scale' | 'position' | 'rotation'
type ModifierAxis = 'x' | 'y' | 'z'
type PauldronSide = 'left' | 'right'
type AtlasMaterialParameter = 'brightness' | 'contrast' | 'hueR' | 'hueG' | 'hueB'

interface GeneratedArmorMaterialParameters {
    brightness: number
    contrast: number
    hueR: number
    hueG: number
    hueB: number
}

interface AdminUtilsSettings {
    bodyVariant: PreviewBodyVariant
    equipment: Record<PreviewSlot, number | null>
    materials: Record<PreviewSlot, number>
    atlasMaterials: Record<string, GeneratedArmorMaterialParameters>
    chainAtlasMaterials: Record<string, GeneratedArmorMaterialParameters>
    leatherAtlasMaterials: Record<string, GeneratedArmorMaterialParameters>
    weaponAtlasMaterials: Record<string, GeneratedArmorMaterialParameters>
    bowAtlasMaterials: Record<string, GeneratedArmorMaterialParameters>
    sections: Record<AdminUtilsSection, boolean>
    animation: PreviewAnimation
}

const PREVIEW_ANIMATIONS: PreviewAnimation[] = ['idle', 'walk', 'run', 'combatIdle', 'combatIdleTwoHanded', 'slash', 'jab', 'leftSlash', 'rightSlash', 'highJab', 'slash2', 'bowAim', 'greatAxeAttack', 'oreMining', 'twoHandedSwordAttack', 'twoHandedSwordAttack2', 'death']
const MODIFIER_COMPONENTS: ModifierComponent[] = ['scale', 'position', 'rotation']
const MODIFIER_AXES: ModifierAxis[] = ['x', 'y', 'z']
const GENERATED_ARMOR_ATLAS_SIZE = 1024
const GENERATED_ARMOR_ATLAS_COLUMNS = 4
const GENERATED_ARMOR_TILE_SIZE = GENERATED_ARMOR_ATLAS_SIZE / GENERATED_ARMOR_ATLAS_COLUMNS
const PLATE_ARMOR_PRIMARY_TEXTURE = '/models/equip/armors/plate_armor_primary.png?v=20261020-generated-atlas'
const PLATE_ARMOR_SECONDARY_TEXTURE = '/models/equip/armors/plate_armor_secondary.png?v=20261020-generated-atlas'
const PLATE_HELMET_PRIMARY_TEXTURE = '/models/equip/armors/plate_helmet_primary.png?v=20261020-generated-atlas'
const PLATE_HELMET_SECONDARY_TEXTURE = '/models/equip/armors/plate_helmet_secondary.png?v=20261020-generated-atlas'
const PLATE_PAULDRON_PRIMARY_TEXTURE = '/models/equip/armors/plate_pauldron_primary.png?v=20261020-generated-atlas'
const PLATE_PAULDRON_SECONDARY_TEXTURE = '/models/equip/armors/plate_pauldron_secondary.png?v=20261020-generated-atlas'
const PLATE_LEG_PRIMARY_TEXTURE = '/models/equip/armors/plate_leg_primary.png?v=20261020-generated-atlas'
const PLATE_LEG_SECONDARY_TEXTURE = '/models/equip/armors/plate_leg_secondary.png?v=20261020-generated-atlas'
const SHIELD_PRIMARY_TEXTURE = '/models/equip/armors/shield_primary.png?v=20261021-generated-atlas'
const SHIELD_SECONDARY_TEXTURE = '/models/equip/armors/shield_secondary.png?v=20261021-generated-atlas'
const MALE_LEATHER_PRIMARY_TEXTURE = '/models/equip/armors/leather_armor_male_primary.png'
const FEMALE_LEATHER_PRIMARY_TEXTURE = '/models/equip/armors/leather_armor_female_primary.png'
const LEATHER_PAULDRON_PRIMARY_TEXTURE = '/models/equip/armors/leather_pauldron_primary.png'
const LEATHER_LEG_PRIMARY_TEXTURE = '/models/equip/armors/leather_leg_primary.png'
const LEATHER_HELMET_PRIMARY_TEXTURE = '/models/equip/armors/leather_helmet_primary.png'
const CHAIN_MAIL_PRIMARY_TEXTURE = '/models/equip/armors/chain_mail_primary.png?v=20261020-generated-atlas'
const CHAIN_MAIL_SECONDARY_TEXTURE = '/models/equip/armors/chain_mail_secondary.png?v=20261020-generated-atlas'
const CHAIN_COIF_PRIMARY_TEXTURE = '/models/equip/armors/chain_coif_primary.png?v=20261020-generated-atlas'
const CHAIN_COIF_SECONDARY_TEXTURE = '/models/equip/armors/chain_coif_secondary.png?v=20261020-generated-atlas'
const CHAIN_PAULDRON_PRIMARY_TEXTURE = '/models/equip/armors/chain_pauldron_primary.png?v=20261020-generated-atlas'
const CHAIN_PAULDRON_SECONDARY_TEXTURE = '/models/equip/armors/chain_pauldron_secondary.png?v=20261020-generated-atlas'
const CHAIN_LEG_PRIMARY_TEXTURE = '/models/equip/armors/chain_legs_primary.png?v=20261020-generated-atlas'
const CHAIN_LEG_SECONDARY_TEXTURE = '/models/equip/armors/chain_legs_secondary.png?v=20261020-generated-atlas'
const BROADSWORD_PRIMARY_TEXTURE = '/models/equip/weapons/broadsword_primary.png?v=20261021-generated-atlas'
const BROADSWORD_SECONDARY_TEXTURE = '/models/equip/weapons/broadsword_secondary.png?v=20261021-generated-atlas'
const LONGSWORD_PRIMARY_TEXTURE = '/models/equip/weapons/longsword_primary.png?v=20261021-generated-atlas'
const LONGSWORD_SECONDARY_TEXTURE = '/models/equip/weapons/longsword_secondary.png?v=20261021-generated-atlas'
const GREATAXE_PRIMARY_TEXTURE = '/models/equip/weapons/greataxe_primary.png?v=20261022-generated-atlas'
const GREATAXE_SECONDARY_TEXTURE = '/models/equip/weapons/greataxe_secondary.png?v=20261022-generated-atlas'
const HALBERD_PRIMARY_TEXTURE = '/models/equip/weapons/halberd_primary.png?v=20261022-generated-atlas'
const HALBERD_SECONDARY_TEXTURE = '/models/equip/weapons/halberd_secondary.png?v=20261022-generated-atlas'
const PICKAXE_PRIMARY_TEXTURE = '/models/equip/weapons/pickaxe_primary.png?v=20261022-generated-atlas'
const PICKAXE_SECONDARY_TEXTURE = '/models/equip/weapons/pickaxe_secondary.png?v=20261022-generated-atlas'
const HANDAXE_PRIMARY_TEXTURE = '/models/equip/weapons/handaxe_primary.png?v=20261022-generated-atlas'
const HANDAXE_SECONDARY_TEXTURE = '/models/equip/weapons/handaxe_secondary.png?v=20261022-generated-atlas'
const BATTLEAXE_PRIMARY_TEXTURE = '/models/equip/weapons/battleaxe_primary.png?v=20261022-generated-atlas'
const BATTLEAXE_SECONDARY_TEXTURE = '/models/equip/weapons/battleaxe_secondary.png?v=20261022-generated-atlas'
const HUNTINGSPEAR_PRIMARY_TEXTURE = '/models/equip/weapons/huntingspear_primary.png?v=20261022-generated-atlas'
const HUNTINGSPEAR_SECONDARY_TEXTURE = '/models/equip/weapons/huntingspear_secondary.png?v=20261022-generated-atlas'
const LIGHTMACE_PRIMARY_TEXTURE = '/models/equip/weapons/lightmace_primary.png?v=20261022-generated-atlas'
const LIGHTMACE_SECONDARY_TEXTURE = '/models/equip/weapons/lightmace_secondary.png?v=20261022-generated-atlas'
const WARMACE_PRIMARY_TEXTURE = '/models/equip/weapons/warmace_primary.png?v=20261022-generated-atlas'
const WARHAMMER_PRIMARY_TEXTURE = '/models/equip/weapons/warhammer_primary.png?v=20261118-generated-atlas'
const GREATSWORD_PRIMARY_TEXTURE = '/models/equip/weapons/greatsword_primary.png?v=20261112-generated-atlas'
const LARGE_BATTLE_AXE_PRIMARY_TEXTURE = '/models/equip/weapons/large_battleaxe_primary.png?v=20261112-generated-atlas'
const WARMACE_SECONDARY_TEXTURE = '/models/equip/weapons/warmace_secondary.png?v=20261022-generated-atlas'
const WARHAMMER_SECONDARY_TEXTURE = '/models/equip/weapons/warhammer_secondary.png?v=20261118-generated-atlas'
const GREATSWORD_SECONDARY_TEXTURE = '/models/equip/weapons/greatsword_secondary.png?v=20261112-generated-atlas'
const LARGE_BATTLE_AXE_SECONDARY_TEXTURE = '/models/equip/weapons/large_battleaxe_secondary.png?v=20261112-generated-atlas'

const MODEL_IDS = {
    longsword: 10,
    broadsword: 20,
    greataxe: 155,
    halberd: 330,
    pickaxe: 150,
    handAxe: 110,
    battleAxe: 120,
    huntingSpear: 310,
    lightMace: 210,
    warmace: 220,
    warhammer: 230,
    greatsword: 30,
    largeBattleAxe: 165,
    huntingBow: 510,
    recurveBow: 520,
    crystalWand: 540,
    battleBow: 530,
    armorPlate: 1000,
    leatherTorso: LeatherArmorModelIds.body,
    leatherPauldron: LeatherArmorModelIds.arms,
    leatherLeg: LeatherArmorModelIds.legs,
    leatherHelmet: LeatherArmorModelIds.head,
    helm: 1100,
    pauldronsPlate: 1200,
    legsPlate: 1300,
    shield: 1400,
    chainMail: 2000,
    chainCoif: 2100,
    chainPauldrons: 2200,
    chainGreaves: 2300,
} as const

const defaultSlotSelections: Record<PreviewSlot, number | null> = {
    body: MODEL_IDS.armorPlate,
    head: MODEL_IDS.helm,
    pauldrons: MODEL_IDS.pauldronsPlate,
    legs: MODEL_IDS.legsPlate,
    shield: null,
    weapon: MODEL_IDS.broadsword,
}

const slotSelections = { ...defaultSlotSelections }
const defaultMaterialSelections: Record<PreviewSlot, number> = {
    body: 1,
    head: 1,
    pauldrons: 1,
    legs: 1,
    shield: 1,
    weapon: 1,
}
const slotMaterialSelections = { ...defaultMaterialSelections }
const sectionOpenStates: Record<AdminUtilsSection, boolean> = {
    materialAtlas: true,
    leatherMaterialAtlas: true,
    weaponMaterialAtlas: true,
    bowMaterialAtlas: true,
    equipment: true,
}

const materialOptions: Array<{ label: string, value: number, atlasTile: number }> = [
    { label: 'Steel', value: 1, atlasTile: 0 },
    { label: 'Agapyte', value: 3, atlasTile: 1 },
    { label: 'Astracyte', value: 2, atlasTile: 2 },
    { label: 'Gold', value: 4, atlasTile: 3 },
    { label: 'Blood stone', value: 5, atlasTile: 4 },
    { label: 'Dark stone', value: 6, atlasTile: 5 },
    { label: 'Mythril', value: 8, atlasTile: 6 },
]

const leatherMaterialOptions = LeatherArmorMaterials
    .map((material, index) => ({
        label: material.name.split('-')
            .map(word => word[0].toUpperCase() + word.slice(1)).join(' '),
        value: material.id,
        atlasTile: index,
    }))

const weaponMaterialOptions: Array<{ label: string, value: number, atlasTile: number }> = [
    { label: 'Steel', value: 1, atlasTile: 0 },
    { label: 'Pyroxide', value: 2, atlasTile: 1 },
    { label: 'Geonite', value: 3, atlasTile: 2 },
    { label: 'Mythril', value: 4, atlasTile: 3 },
    { label: 'Chaotite', value: 5, atlasTile: 4 },
    { label: 'Silver', value: 7, atlasTile: 5 },
]

const bowMaterialOptions = BOW_WEAPON_MATERIAL_NAMES.map((label, index) => ({
    label,
    value: index + 1,
    atlasTile: index,
}))

const wandMaterialOptions = WAND_MATERIAL_ATLAS_TILES.map((tile, index) => ({
    ...bowMaterialOptions[tile],
    value: index + 1,
}))

function getMaterialOptionsForSlot(slot: PreviewSlot, modelId = slotSelections[slot]) {
    if (isLeatherArmorModelId(modelId)) return leatherMaterialOptions
    if (slot !== 'weapon') return materialOptions
    if (modelId === MODEL_IDS.crystalWand) return wandMaterialOptions
    return modelId === MODEL_IDS.huntingBow || modelId === MODEL_IDS.recurveBow || modelId === MODEL_IDS.battleBow
        ? bowMaterialOptions
        : weaponMaterialOptions
}

function populateMaterialSelect(select: HTMLSelectElement, slot: PreviewSlot) {
    select.replaceChildren(...getMaterialOptionsForSlot(slot).map((option) => {
        const element = document.createElement('option')
        element.value = String(option.value)
        element.textContent = option.label
        element.selected = option.value === slotMaterialSelections[slot]
        return element
    }))
}

const slotOptions: Record<PreviewSlot, Array<{ label: string, value: number | null }>> = {
    body: [
        { label: 'Bez zbroje', value: null },
        { label: 'Kožená zbroj', value: MODEL_IDS.leatherTorso },
        { label: 'Plátová zbroj', value: MODEL_IDS.armorPlate },
        { label: 'Kroužková zbroj', value: MODEL_IDS.chainMail },
    ],
    head: [
        { label: 'Bez helmy', value: null },
        { label: 'Plátová helma', value: MODEL_IDS.helm },
        { label: 'Kroužková kukla', value: MODEL_IDS.chainCoif },
        { label: 'Kožená helma', value: MODEL_IDS.leatherHelmet },
    ],
    pauldrons: [
        { label: 'Bez nárameníků', value: null },
        { label: 'Plátové nárameníky', value: MODEL_IDS.pauldronsPlate },
        { label: 'Kroužkové nárameníky', value: MODEL_IDS.chainPauldrons },
        { label: 'Kožené nárameníky', value: MODEL_IDS.leatherPauldron },
    ],
    legs: [
        { label: 'Bez náholenic', value: null },
        { label: 'Plátové náholenice', value: MODEL_IDS.legsPlate },
        { label: 'Kroužkové náholenice', value: MODEL_IDS.chainGreaves },
        { label: 'Kožené náholenice', value: MODEL_IDS.leatherLeg },
    ],
    shield: [
        { label: 'Bez štítu', value: null },
        { label: 'Štít', value: MODEL_IDS.shield },
    ],
    weapon: [
        { label: 'Bez zbraně', value: null },
        { label: 'Longsword', value: MODEL_IDS.longsword },
        { label: 'Broadsword', value: MODEL_IDS.broadsword },
        { label: 'Great axe', value: MODEL_IDS.greataxe },
        { label: 'Halberd', value: MODEL_IDS.halberd },
        { label: 'Pickaxe', value: MODEL_IDS.pickaxe },
        { label: 'Hand axe', value: MODEL_IDS.handAxe },
        { label: 'Battle axe', value: MODEL_IDS.battleAxe },
        { label: 'Light mace', value: MODEL_IDS.lightMace },
        { label: 'Warmace', value: MODEL_IDS.warmace },
        { label: 'Warhammer', value: MODEL_IDS.warhammer },
        { label: 'Greatsword', value: MODEL_IDS.greatsword },
        { label: 'Large battle axe', value: MODEL_IDS.largeBattleAxe },
        { label: 'Hunting spear', value: MODEL_IDS.huntingSpear },
        { label: 'Hunting bow', value: MODEL_IDS.huntingBow },
        { label: 'Recurve bow', value: MODEL_IDS.recurveBow },
        { label: 'Crystal wand', value: MODEL_IDS.crystalWand },
        { label: 'Battle bow', value: MODEL_IDS.battleBow },
    ],
}

const slotLabels: Record<PreviewSlot, string> = {
    body: 'Tělo',
    head: 'Hlava',
    pauldrons: 'Ramena',
    legs: 'Nohy',
    shield: 'Levá ruka',
    weapon: 'Pravá ruka',
}

const defaultGeneratedArmorMaterialParameters: GeneratedArmorMaterialParameters = {
    brightness: 0,
    contrast: 0,
    hueR: 0,
    hueG: 0,
    hueB: 0,
}

function createDefaultAtlasMaterialSettings(options = materialOptions): Record<string, GeneratedArmorMaterialParameters> {
    return Object.fromEntries(options.map((option) => [
        String(option.value),
        { ...defaultGeneratedArmorMaterialParameters },
    ]))
}

function createDefaultLeatherAtlasMaterialSettings() {
    const settings = createDefaultAtlasMaterialSettings(leatherMaterialOptions)
    Object.assign(settings[1], {brightness: 6, hueR: 15, hueG: 2, hueB: -10})
    Object.assign(settings[2], {brightness: -12, hueR: 5})
    Object.assign(settings[3], {brightness: 7, hueR: -6, hueB: 7})
    Object.assign(settings[4], {hueR: -10, hueG: 14})
    Object.assign(settings[5], {brightness: -14, hueR: 14, hueG: -5, hueB: 3})
    return settings
}

const plateAtlasMaterialSettings = createDefaultAtlasMaterialSettings()
const chainAtlasMaterialSettings = createDefaultAtlasMaterialSettings()
const leatherAtlasMaterialSettings = createDefaultLeatherAtlasMaterialSettings()
const weaponAtlasMaterialSettings = createDefaultAtlasMaterialSettings(weaponMaterialOptions)
function createDefaultBowAtlasMaterialSettings() {
    // RGB offsets sampled from the shipped bow atlas in tile order.
    const offsets = [[27, -13, -38], [38, -26, -38], [38, 26, -26], [-38, 0, -39], [51, 51, 51], [-39, -76, -102]]
    const settings = createDefaultAtlasMaterialSettings(bowMaterialOptions)
    bowMaterialOptions.forEach(({value, atlasTile}) => {
        const [red, green, blue] = offsets[atlasTile]
        Object.assign(settings[value], {hueR: red / 2.55, hueG: green / 2.55, hueB: blue / 2.55})
    })
    return settings
}

const bowAtlasMaterialSettings = createDefaultBowAtlasMaterialSettings()
const atlasMaterialSettingsByFamily: Record<MaterialFamily, Record<string, GeneratedArmorMaterialParameters>> = {
    plate: plateAtlasMaterialSettings,
    chain: chainAtlasMaterialSettings,
    leather: leatherAtlasMaterialSettings,
    weapon: weaponAtlasMaterialSettings,
    bow: bowAtlasMaterialSettings,
}

function loadAtlasLayer(path: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = () => reject(new Error(`Could not load generated armor atlas layer: ${path}`))
        image.src = path
    })
}

interface ArmorAtlasLayers {
    primary: HTMLImageElement
    secondary?: HTMLImageElement
    primaryOnTop: boolean
}

async function loadArmorAtlasLayers(primaryPath: string, secondaryPath: string, primaryOnTop = true): Promise<ArmorAtlasLayers> {
    const [primary, secondary] = await Promise.all([
        loadAtlasLayer(primaryPath),
        loadAtlasLayer(secondaryPath),
    ])
    return { primary, secondary, primaryOnTop }
}

function clampColorChannel(value: number): number {
    return Math.max(0, Math.min(255, Math.round(value)))
}

function createProcessedPrimaryLayer(
    primary: HTMLImageElement,
    parameters: GeneratedArmorMaterialParameters,
): HTMLCanvasElement {
    const canvas = document.createElement('canvas')
    canvas.width = GENERATED_ARMOR_TILE_SIZE
    canvas.height = GENERATED_ARMOR_TILE_SIZE
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(primary, 0, 0, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)

    const imageData = context.getImageData(0, 0, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)
    const pixels = imageData.data
    const contrast = parameters.contrast * 2.55
    const contrastFactor = (259 * (contrast + 255)) / (255 * (259 - contrast))
    const brightnessOffset = parameters.brightness * 2.55
    const redOffset = parameters.hueR * 2.55
    const greenOffset = parameters.hueG * 2.55
    const blueOffset = parameters.hueB * 2.55

    for (let index = 0; index < pixels.length; index += 4) {
        pixels[index] = clampColorChannel(contrastFactor * (pixels[index] - 128) + 128 + brightnessOffset + redOffset)
        pixels[index + 1] = clampColorChannel(contrastFactor * (pixels[index + 1] - 128) + 128 + brightnessOffset + greenOffset)
        pixels[index + 2] = clampColorChannel(contrastFactor * (pixels[index + 2] - 128) + 128 + brightnessOffset + blueOffset)
    }
    context.putImageData(imageData, 0, 0)
    return canvas
}

function renderGeneratedArmorAtlas(
    texture: DynamicTexture,
    layers: ArmorAtlasLayers,
    materialSettings: Record<string, GeneratedArmorMaterialParameters>,
    options = materialOptions,
) {
    const context = texture.getContext() as unknown as CanvasRenderingContext2D
    context.clearRect(0, 0, GENERATED_ARMOR_ATLAS_SIZE, GENERATED_ARMOR_ATLAS_SIZE)
    const processedPrimaryLayers = new Map<number, HTMLCanvasElement>()
    options.forEach((option) => {
        processedPrimaryLayers.set(
            option.value,
            createProcessedPrimaryLayer(layers.primary, materialSettings[String(option.value)]),
        )
    })
    const fallbackPrimary = processedPrimaryLayers.get(options[0].value)!

    for (let tileIndex = 0; tileIndex < GENERATED_ARMOR_ATLAS_COLUMNS * GENERATED_ARMOR_ATLAS_COLUMNS; tileIndex++) {
        const tileX = tileIndex % GENERATED_ARMOR_ATLAS_COLUMNS
        const tileY = Math.floor(tileIndex / GENERATED_ARMOR_ATLAS_COLUMNS)
        const x = tileX * GENERATED_ARMOR_TILE_SIZE
        const y = tileY * GENERATED_ARMOR_TILE_SIZE
        const material = options.find((option) => option.atlasTile === tileIndex)
        const primary = material ? processedPrimaryLayers.get(material.value)! : fallbackPrimary
        if (layers.secondary && layers.primaryOnTop) {
            context.drawImage(layers.secondary, x, y, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)
            context.drawImage(primary, x, y, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)
        } else {
            context.drawImage(primary, x, y, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)
            if (layers.secondary) context.drawImage(layers.secondary, x, y, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)
        }
    }
    texture.update(false)
}

function createGeneratedArmorAtlas(
    scene: Scene,
    name: string,
    layers: ArmorAtlasLayers,
    materialSettings: Record<string, GeneratedArmorMaterialParameters>,
    options = materialOptions,
): DynamicTexture {
    const texture = new DynamicTexture(
        name,
        { width: GENERATED_ARMOR_ATLAS_SIZE, height: GENERATED_ARMOR_ATLAS_SIZE },
        scene,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
        undefined,
        false,
    )
    texture.gammaSpace = true
    texture.uScale = 1 / GENERATED_ARMOR_ATLAS_COLUMNS
    texture.vScale = 1 / GENERATED_ARMOR_ATLAS_COLUMNS
    renderGeneratedArmorAtlas(texture, layers, materialSettings, options)
    return texture
}

function normalizeAtlasParameter(value: unknown): number {
    const number = Number(value)
    return Number.isFinite(number) ? Math.max(-100, Math.min(100, number)) : 0
}

function getEquipAtlasIndex(atlasTile: number): number {
    const tileX = atlasTile % GENERATED_ARMOR_ATLAS_COLUMNS
    const tileY = Math.floor(atlasTile / GENERATED_ARMOR_ATLAS_COLUMNS)
    return (GENERATED_ARMOR_ATLAS_COLUMNS - 1 - tileY) * GENERATED_ARMOR_ATLAS_COLUMNS + tileX
}

function loadAdminUtilsSettings(): AdminUtilsSettings {
    const settings: AdminUtilsSettings = {
        bodyVariant: 'male',
        equipment: { ...defaultSlotSelections },
        materials: { ...defaultMaterialSelections },
        atlasMaterials: createDefaultAtlasMaterialSettings(),
        chainAtlasMaterials: createDefaultAtlasMaterialSettings(),
        leatherAtlasMaterials: createDefaultLeatherAtlasMaterialSettings(),
        weaponAtlasMaterials: createDefaultAtlasMaterialSettings(weaponMaterialOptions),
        bowAtlasMaterials: createDefaultBowAtlasMaterialSettings(),
        sections: { materialAtlas: true, leatherMaterialAtlas: true, weaponMaterialAtlas: true, bowMaterialAtlas: true, equipment: true },
        animation: 'idle',
    }

    try {
        const storedValue = localStorage.getItem(ADMIN_UTILS_STORAGE_KEY)
        if (storedValue == null) return settings

        const stored = JSON.parse(storedValue) as Partial<AdminUtilsSettings> & { materialVariant?: number }
        if (stored.bodyVariant === 'female') settings.bodyVariant = 'female'
        ;(Object.keys(slotOptions) as PreviewSlot[]).forEach((slot) => {
            const storedModelId = stored.equipment?.[slot]
            if (storedModelId !== undefined && slotOptions[slot].some((option) => option.value === storedModelId)) {
                settings.equipment[slot] = storedModelId
            }
            const storedMaterial = stored.materials?.[slot] ?? stored.materialVariant
            if (getMaterialOptionsForSlot(slot, settings.equipment[slot]).some((option) => option.value === storedMaterial)) {
                settings.materials[slot] = storedMaterial!
            }
        })
        materialOptions.forEach((option) => {
            const storedParameters = stored.atlasMaterials?.[String(option.value)]
            if (storedParameters != null) {
                settings.atlasMaterials[String(option.value)] = {
                    brightness: normalizeAtlasParameter(storedParameters.brightness),
                    contrast: normalizeAtlasParameter(storedParameters.contrast),
                    hueR: normalizeAtlasParameter(storedParameters.hueR),
                    hueG: normalizeAtlasParameter(storedParameters.hueG),
                    hueB: normalizeAtlasParameter(storedParameters.hueB),
                }
            }
            const storedChainParameters = stored.chainAtlasMaterials?.[String(option.value)]
            if (storedChainParameters != null) {
                settings.chainAtlasMaterials[String(option.value)] = {
                    brightness: normalizeAtlasParameter(storedChainParameters.brightness),
                    contrast: normalizeAtlasParameter(storedChainParameters.contrast),
                    hueR: normalizeAtlasParameter(storedChainParameters.hueR),
                    hueG: normalizeAtlasParameter(storedChainParameters.hueG),
                    hueB: normalizeAtlasParameter(storedChainParameters.hueB),
                }
            }
        })
        for (const {value} of leatherMaterialOptions) {
            const parameters = stored.leatherAtlasMaterials?.[value]
            if (!parameters) continue
            const normalized = settings.leatherAtlasMaterials[value]
            for (const key of Object.keys(normalized) as AtlasMaterialParameter[]) {
                normalized[key] = normalizeAtlasParameter(parameters[key])
            }
        }
        weaponMaterialOptions.forEach((option) => {
            const storedParameters = stored.weaponAtlasMaterials?.[String(option.value)]
            if (storedParameters != null) {
                settings.weaponAtlasMaterials[String(option.value)] = {
                    brightness: normalizeAtlasParameter(storedParameters.brightness),
                    contrast: normalizeAtlasParameter(storedParameters.contrast),
                    hueR: normalizeAtlasParameter(storedParameters.hueR),
                    hueG: normalizeAtlasParameter(storedParameters.hueG),
                    hueB: normalizeAtlasParameter(storedParameters.hueB),
                }
            }
        })
        bowMaterialOptions.forEach((option) => {
            const storedParameters = stored.bowAtlasMaterials?.[String(option.value)]
            if (storedParameters != null) {
                settings.bowAtlasMaterials[String(option.value)] = {
                    brightness: normalizeAtlasParameter(storedParameters.brightness),
                    contrast: normalizeAtlasParameter(storedParameters.contrast),
                    hueR: normalizeAtlasParameter(storedParameters.hueR),
                    hueG: normalizeAtlasParameter(storedParameters.hueG),
                    hueB: normalizeAtlasParameter(storedParameters.hueB),
                }
            }
        })

        if (typeof stored.sections?.materialAtlas === 'boolean') {
            settings.sections.materialAtlas = stored.sections.materialAtlas
        }
        if (typeof stored.sections?.leatherMaterialAtlas === 'boolean') {
            settings.sections.leatherMaterialAtlas = stored.sections.leatherMaterialAtlas
        }
        if (typeof stored.sections?.weaponMaterialAtlas === 'boolean') {
            settings.sections.weaponMaterialAtlas = stored.sections.weaponMaterialAtlas
        }
        if (typeof stored.sections?.bowMaterialAtlas === 'boolean') {
            settings.sections.bowMaterialAtlas = stored.sections.bowMaterialAtlas
        }
        if (typeof stored.sections?.equipment === 'boolean') {
            settings.sections.equipment = stored.sections.equipment
        }

        if (PREVIEW_ANIMATIONS.includes(stored.animation as PreviewAnimation)) {
            settings.animation = stored.animation as PreviewAnimation
        }
    } catch (error) {
        console.warn('Stored admin utils settings could not be loaded:', error)
    }

    return settings
}

function saveAdminUtilsSettings(animation: string) {
    try {
        localStorage.setItem(ADMIN_UTILS_STORAGE_KEY, JSON.stringify({
            equipment: slotSelections,
            materials: slotMaterialSelections,
            bodyVariant: previewBodyVariant,
            atlasMaterials: plateAtlasMaterialSettings,
            chainAtlasMaterials: chainAtlasMaterialSettings,
            leatherAtlasMaterials: leatherAtlasMaterialSettings,
            weaponAtlasMaterials: weaponAtlasMaterialSettings,
            bowAtlasMaterials: bowAtlasMaterialSettings,
            sections: sectionOpenStates,
            animation,
        }))
    } catch (error) {
        console.warn('Admin utils settings could not be saved:', error)
    }
}

function createShell(root: HTMLElement) {
    root.innerHTML = `
        <main class="admin-utils">
            <section class="admin-utils__viewport">
                <canvas id="adminUtilsCanvas" aria-label="3D náhled postavy"></canvas>
                <div class="admin-utils__hint">Tažením otáčej · kolečkem přibližuj</div>
                <div id="adminUtilsStatus" class="admin-utils__status">Načítám modely…</div>
            </section>
            <aside class="admin-utils__panel">
                <div>
                    <p class="admin-utils__eyebrow">Darkenlight</p>
                    <h1>Admin Utils</h1>
                    <nav class="admin-utils__nav" aria-label="Admin Utils">
                        <a href="/adminUtils" aria-current="page">Výbava</a>
                        <a href="/adminUtils/gui">GUI</a>
                        <a href="/adminUtils/spells">Kouzla</a>
                    </nav>
                    <p class="admin-utils__intro">Offline laboratoř modelů. Nepřipojuje se k hernímu serveru.</p>
                </div>
                <label class="admin-utils__field">
                    <span>Model postavy</span>
                    <select id="adminUtilsBodyVariant" disabled>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                    </select>
                </label>
                <section aria-label="Povrch brnění">
                    <label class="admin-utils__field">
                        <span>Povrch brnění</span>
                        <select id="adminUtilsArmorWeathering" disabled>
                            ${ARMOR_WEATHERING_PRESETS.map(({ id, label }) => `<option value="${id}">${label}</option>`).join('')}
                        </select>
                    </label>
                    <label class="admin-utils__field">
                        <span>Intenzita efektu · <output id="adminUtilsArmorWeatheringValue" for="adminUtilsArmorWeatheringStrength">65 %</output></span>
                        <input id="adminUtilsArmorWeatheringStrength" type="range" min="0" max="100" step="1" value="65" disabled>
                    </label>
                </section>
                <details id="adminUtilsMaterialAtlasSection" class="admin-utils__section" open>
                    <summary><h2>Materiál Brnění</h2></summary>
                    <div id="adminUtilsMaterialAtlas" class="admin-utils__atlas-materials"></div>
                </details>
                <details id="adminUtilsLeatherMaterialAtlasSection" class="admin-utils__section" open>
                    <summary><h2>Materiály kožené zbroje</h2></summary>
                    <div id="adminUtilsLeatherMaterialAtlas" class="admin-utils__atlas-materials"></div>
                </details>
                <details id="adminUtilsWeaponMaterialAtlasSection" class="admin-utils__section" open>
                    <summary><h2>Materiál Zbraní</h2></summary>
                    <div id="adminUtilsWeaponMaterialAtlas" class="admin-utils__atlas-materials"></div>
                </details>
                <details id="adminUtilsBowMaterialAtlasSection" class="admin-utils__section" open>
                    <summary><h2>Materiály luků a hůlek</h2></summary>
                    <div id="adminUtilsBowMaterialAtlas" class="admin-utils__atlas-materials"></div>
                </details>
                <details id="adminUtilsEquipmentSection" class="admin-utils__section" open>
                    <summary><h2>Výbava postavy</h2></summary>
                    <div id="adminUtilsEquipment" class="admin-utils__controls"></div>
                </details>
                <section>
                    <h2>Animace</h2>
                    <label class="admin-utils__field">
                        <span>Přehrávaná animace</span>
                        <select id="adminUtilsAnimation" disabled>
                            <option value="idle">Idle</option>
                            <option value="walk">Chůze</option>
                            <option value="run">Běh</option>
                            <option value="combatIdle">Combat idle</option>
                            <option value="combatIdleTwoHanded">Combat idle – two handed</option>
                            <option value="slash">Útok – slash</option>
                            <option value="jab">Útok – jab</option>
                            <option value="leftSlash">Útok – left slash</option>
                            <option value="rightSlash">Útok – right slash</option>
                            <option value="highJab">Útok – high jab</option>
                            <option value="slash2">Útok – slash 2</option>
                            <option value="bowAim">Luk – bow aim</option>
                            <option value="greatAxeAttack">Útok – great axe attack</option>
                            <option value="oreMining">Těžba / kácení</option>
                            <option value="twoHandedSwordAttack">Útok – two handed sword attack</option>
                            <option value="twoHandedSwordAttack2">Útok – two handed sword attack 2</option>
                            <option value="death">Smrt</option>
                        </select>
                    </label>
                </section>
                <a class="admin-utils__back" href="/">← Zpět do hry</a>
            </aside>
        </main>
    `
}

function createMaterialAtlasControls(
    container: HTMLElement,
    options: Array<{ label: string, value: number, atlasTile: number }>,
    families: MaterialFamily[],
) {
    options.forEach((material) => {
        const materialGroup = document.createElement('div')
        materialGroup.className = 'admin-utils__atlas-material-group'

        families.forEach((family) => {
            const group = document.createElement('fieldset')
            group.className = 'admin-utils__atlas-material'
            group.dataset.atlasFamily = family

            const legend = document.createElement('legend')
            legend.textContent = family === 'plate' || family === 'chain'
                ? `${material.label} – ${family === 'plate' ? 'Plate' : 'Chain'}`
                : material.label
            group.append(legend)

            const createParameterInput = (parameter: AtlasMaterialParameter) => {
                const input = document.createElement('input')
                input.type = 'number'
                input.min = '-100'
                input.max = '100'
                input.step = '1'
                input.value = String(atlasMaterialSettingsByFamily[family][String(material.value)][parameter])
                input.dataset.atlasMaterial = String(material.value)
                input.dataset.atlasParameter = parameter
                return input
            }

            const parameters: Array<{ key: AtlasMaterialParameter, label: string }> = [
                { key: 'brightness', label: 'Brightness' },
                { key: 'contrast', label: 'Contrast' },
            ]
            parameters.forEach((parameter) => {
                const label = document.createElement('label')
                label.className = 'admin-utils__atlas-parameter'

                const title = document.createElement('span')
                title.textContent = parameter.label
                label.append(title, createParameterInput(parameter.key))
                group.append(label)
            })

            const hueGroup = document.createElement('div')
            hueGroup.className = 'admin-utils__atlas-hue'
            const hueTitle = document.createElement('span')
            hueTitle.textContent = 'Hue (RGB)'
            hueGroup.append(hueTitle)

            const hueFields = document.createElement('div')
            hueFields.className = 'admin-utils__atlas-hue-fields'
            const hueParameters: Array<{ key: AtlasMaterialParameter, label: string }> = [
                { key: 'hueR', label: 'R' },
                { key: 'hueG', label: 'G' },
                { key: 'hueB', label: 'B' },
            ]
            hueParameters.forEach((parameter) => {
                const label = document.createElement('label')
                const title = document.createElement('span')
                title.textContent = parameter.label
                label.append(title, createParameterInput(parameter.key))
                hueFields.append(label)
            })
            hueGroup.append(hueFields)
            group.append(hueGroup)

            const confirmButton = document.createElement('button')
            confirmButton.type = 'button'
            confirmButton.className = 'admin-utils__atlas-confirm'
            confirmButton.dataset.confirmAtlasMaterial = String(material.value)
            confirmButton.textContent = 'potvrdit'
            confirmButton.disabled = true
            group.append(confirmButton)
            materialGroup.append(group)
        })
        container.append(materialGroup)
    })
}

function readMaterialAtlasControls(root: HTMLElement) {
    const family = root.dataset.atlasFamily as MaterialFamily
    const materialSettings = atlasMaterialSettingsByFamily[family]
    root.querySelectorAll<HTMLInputElement>('[data-atlas-material][data-atlas-parameter]').forEach((input) => {
        const materialId = input.dataset.atlasMaterial!
        const parameter = input.dataset.atlasParameter as AtlasMaterialParameter
        const value = normalizeAtlasParameter(input.value)
        input.value = String(value)
        materialSettings[materialId][parameter] = value
    })
}

function exportAtlasAsJpeg(texture: DynamicTexture, fileName: string) {
    const context = texture.getContext() as unknown as CanvasRenderingContext2D
    const exportCanvas = document.createElement('canvas')
    exportCanvas.width = context.canvas.width
    exportCanvas.height = context.canvas.height
    const exportContext = exportCanvas.getContext('2d')!
    exportContext.fillStyle = '#000'
    exportContext.fillRect(0, 0, exportCanvas.width, exportCanvas.height)
    exportContext.drawImage(context.canvas, 0, 0)
    exportCanvas.toBlob((blob) => {
        if (blob == null) return
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = fileName
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 0)
    }, 'image/jpeg', 0.82)
}

function appendModifierControls(container: HTMLElement) {
    const header = document.createElement('div')
    header.className = 'admin-utils__modifier-row admin-utils__modifier-row--header'
    header.append(document.createElement('span'))
    MODIFIER_AXES.forEach((axis) => {
        const axisLabel = document.createElement('span')
        axisLabel.textContent = axis.toUpperCase()
        header.append(axisLabel)
    })
    container.append(header)

    MODIFIER_COMPONENTS.forEach((component) => {
        const row = document.createElement('label')
        row.className = 'admin-utils__modifier-row'

        const componentLabel = document.createElement('span')
        componentLabel.textContent = component
        row.append(componentLabel)

        MODIFIER_AXES.forEach((axis) => {
            const input = document.createElement('input')
            input.type = 'number'
            input.step = '0.01'
            input.dataset.modifierComponent = component
            input.dataset.modifierAxis = axis
            input.setAttribute('aria-label', `${component} ${axis}`)
            row.append(input)
        })
        container.append(row)
    })
}

function createEquipmentControls(container: HTMLElement) {
    (Object.keys(slotOptions) as PreviewSlot[]).forEach((slot) => {
        const group = document.createElement('div')
        group.className = 'admin-utils__equipment-group'

        const label = document.createElement('label')
        label.className = 'admin-utils__field'

        const title = document.createElement('span')
        title.textContent = slotLabels[slot]
        label.append(title)

        const select = document.createElement('select')
        select.dataset.slot = slot
        select.disabled = true
        slotOptions[slot].forEach((option) => {
            const element = document.createElement('option')
            element.value = option.value?.toString() ?? ''
            element.textContent = option.label
            element.selected = option.value === slotSelections[slot]
            select.append(element)
        })
        label.append(select)

        const materialLabel = document.createElement('label')
        materialLabel.className = 'admin-utils__field admin-utils__material-field'

        const materialTitle = document.createElement('span')
        materialTitle.textContent = 'Materiál'
        materialLabel.append(materialTitle)

        const materialSelect = document.createElement('select')
        materialSelect.dataset.materialSlot = slot
        materialSelect.disabled = true
        populateMaterialSelect(materialSelect, slot)
        materialLabel.append(materialSelect)

        const toggle = document.createElement('button')
        toggle.type = 'button'
        toggle.className = 'admin-utils__modifier-toggle'
        toggle.dataset.modifierToggle = slot
        toggle.textContent = 'Editovat proporce'
        toggle.disabled = true

        const exportLink = document.createElement('a')
        exportLink.href = '#'
        exportLink.className = 'admin-utils__atlas-export'
        exportLink.dataset.exportAtlas = slot
        exportLink.textContent = 'Exportovat JPG'
        exportLink.setAttribute('aria-disabled', 'true')
        exportLink.tabIndex = -1

        const actions = document.createElement('div')
        actions.className = 'admin-utils__equipment-actions'
        actions.append(toggle, exportLink)

        const editor = document.createElement('div')
        editor.className = 'admin-utils__modifier-editor'
        editor.dataset.modifierEditor = slot
        editor.hidden = true

        if (slot === 'pauldrons' || slot === 'legs') {
            ;(['left', 'right'] as PauldronSide[]).forEach((side) => {
                const sideEditor = document.createElement('div')
                sideEditor.className = 'admin-utils__modifier-side'
                sideEditor.dataset.modifierSide = side
                const sideTitle = document.createElement('strong')
                sideTitle.textContent = slot === 'legs'
                    ? (side === 'left' ? 'Levá nohavice' : 'Pravá nohavice')
                    : (side === 'left' ? 'Levý pauldron' : 'Pravý pauldron')
                sideEditor.append(sideTitle)
                appendModifierControls(sideEditor)
                editor.append(sideEditor)
            })
        } else {
            appendModifierControls(editor)
        }

        group.append(label, materialLabel, actions, editor)
        container.append(group)
    })
}

function populateModifierEditor(editor: HTMLElement, modifier: EquipModelModifier | null) {
    const values: EquipModelModifier = modifier ?? {
        scale: Vector3.One(),
        position: Vector3.Zero(),
        rotation: Vector3.Zero(),
    }

    editor.querySelectorAll<HTMLInputElement>('[data-modifier-component]').forEach((input) => {
        const component = input.dataset.modifierComponent as ModifierComponent
        const axis = input.dataset.modifierAxis as ModifierAxis
        input.value = String(values[component][axis])
    })
}

function readModifierEditor(editor: HTMLElement): EquipModelModifier | null {
    const readVector = (component: ModifierComponent): Vector3 | null => {
        const values = MODIFIER_AXES.map((axis) => {
            const input = editor.querySelector<HTMLInputElement>(`[data-modifier-component="${component}"][data-modifier-axis="${axis}"]`)
            return input?.value.trim() ? Number(input.value) : NaN
        })
        if (!values.every(Number.isFinite)) return null
        return new Vector3(values[0], values[1], values[2])
    }

    const scale = readVector('scale')
    const position = readVector('position')
    const rotation = readVector('rotation')
    if (scale == null || position == null || rotation == null) return null
    return { scale, position, rotation }
}

async function installHeadControls(root: HTMLElement, model: CharacterModel) {
    // Load runtime dependencies only after mountAdminUtils initializes Renderer.
    const { characterHeadMatrix, getCharacterHeadType } = await import('@/babylon/character/characterHead')
    const head = getCharacterHeadType(model.parent.headTypeId, model.parent.gender)
    const constantName = model.parent.gender === 'F' ? 'HUMAN_FEMALE_HEAD_FITTING' : head.id === 1 ? 'HUMAN_HEAD_FITTING' : `HUMAN_HEAD${head.id}_FITTING`
    const panel = document.createElement('details')
    panel.className = 'admin-utils__equipment-group'
    panel.dataset.headGender = model.parent.gender ?? 'M'
    const title = document.createElement('summary')
    title.textContent = `Hlava · ${head.file} (offsety)`
    const editor = document.createElement('div')
    editor.className = 'admin-utils__modifier-editor'
    appendModifierControls(editor)
    const note = document.createElement('small')
    note.textContent = `Lokální transformace vůči hlavové kosti. Rotace v radiánech. Hodnoty přenes do ${constantName} v characterHead.ts.`
    const output = document.createElement('textarea')
    output.readOnly = true
    output.rows = 6
    output.setAttribute('aria-label', 'Hodnoty hlavy pro kód')
    const reset = document.createElement('button')
    reset.type = 'button'
    reset.textContent = 'Obnovit hodnoty z kódu'
    const storageKey = `adminUtils.${head.file}.fitting`
    const apply = (save = true) => {
        const fitting = readModifierEditor(editor)
        if (!fitting) return
        model.equipSet.get('FACE')?.attachUsingFullBoneTransform(characterHeadMatrix(fitting))
        output.value = `export const ${constantName}: EquipModelModifier = {\n`
            + MODIFIER_COMPONENTS.map(component => `    ${component}: new Vector3(${MODIFIER_AXES.map(axis => fitting[component][axis]).join(', ')}),`).join('\n')
            + '\n}'
        if (save) {
            const stored = Object.fromEntries(MODIFIER_COMPONENTS.map(component => [component, {
                x: fitting[component].x, y: fitting[component].y, z: fitting[component].z,
            }]))
            try { localStorage.setItem(storageKey, JSON.stringify(stored)) } catch { /* Storage may be unavailable. */ }
        }
    }
    populateModifierEditor(editor, head.fitting)
    try {
        const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
        if (saved && MODIFIER_COMPONENTS.every(component => MODIFIER_AXES.every(axis => typeof saved[component]?.[axis] === 'number' && Number.isFinite(saved[component][axis])))) {
            populateModifierEditor(editor, saved)
        }
    } catch { /* Use code defaults if storage is unavailable or invalid. */ }
    apply(false)
    editor.addEventListener('input', () => apply())
    reset.addEventListener('click', () => {
        populateModifierEditor(editor, head.fitting)
        apply()
    })
    output.addEventListener('click', () => output.select())
    panel.append(title, editor, note, output, reset)
    root.querySelector('#adminUtilsEquipment')!.prepend(panel)
}

async function installHairControls(root: HTMLElement, model: CharacterModel, config: {
    getHair(typeId: number): EquipModelModifier
    recordHair(typeId: number, fitting: EquipModelModifier): void
    getHairColorId(): number
    recordHairColorId(id: number): void
}, changed: () => void) {
    const { PREVIEW_HAIR_TYPES, FEMALE_PREVIEW_HAIR_TYPES, isPreviewHairHidden, loadPreviewHair, attachPreviewHair, hidePreviewHair, setPreviewHairColorId, HAIR_PALETTE } = await import('./hairPreview')
    const gender = model.parent.gender ?? 'M'
    const hairTypes = gender === 'F' ? FEMALE_PREVIEW_HAIR_TYPES : PREVIEW_HAIR_TYPES
    const { characterHeadMatrix } = await import('@/babylon/character/characterHead')
    const panel = document.createElement('details')
    panel.className = 'admin-utils__equipment-group'
    panel.dataset.hairGender = gender
    panel.open = true
    const title = document.createElement('summary')
    title.textContent = 'Účes · typ a offsety'
    const label = document.createElement('label')
    label.className = 'admin-utils__field'
    label.textContent = 'Typ účesu'
    const select = document.createElement('select')
    select.setAttribute('aria-label', 'Typ účesu pro nastavení offsetů')
    hairTypes.forEach(type => {
        const option = document.createElement('option')
        option.value = String(type.id)
        option.textContent = `Účes ${type.id} · ${type.file}`
        select.append(option)
    })
    label.append(select)
    const colorLabel = document.createElement('label')
    colorLabel.className = 'admin-utils__field'
    colorLabel.textContent = 'Barva vlas?'
    const colorPicker = document.createElement('select')
    colorPicker.setAttribute('aria-label', 'Barva vlas?')
    HAIR_PALETTE.forEach(({name, color}, index) => {
        const option = new Option(name, String(index + 1))
        option.style.backgroundColor = color
        colorPicker.append(option)
    })
    colorPicker.value = String(config.getHairColorId())
    colorLabel.append(colorPicker)
    const editor = document.createElement('div')
    editor.className = 'admin-utils__modifier-editor'
    appendModifierControls(editor)
    const note = document.createElement('small')
    const help = 'Rotace v radiánech. Ulož tlačítkem „Uložit proporce do souboru“; offsety se ukládají zvlášť pro každý typ účesu.'
    note.textContent = help
    panel.append(title, label, colorLabel, editor, note)
    root.querySelector('#adminUtilsEquipment')!.prepend(panel)
    let item: ReturnType<typeof attachPreviewHair> | null = null
    let activeTypeId = Number(select.value)
    let generation = 0
    const showSelected = async () => {
        const request = ++generation
        select.disabled = true
        editor.hidden = true
        try {
            const id = Number(select.value)
            const headEquipmentId = model.equipSet.get('HEAD')?.type.id
            if (isPreviewHairHidden(headEquipmentId, gender)) {
                hidePreviewHair(model)
                item = null
                activeTypeId = id
                note.textContent = 'Pod touto pokrývkou hlavy jsou vlasy skryté. ' + help
                return
            }
            const type = await loadPreviewHair(model.node.getScene(), id, gender)
            if (request !== generation || model.node.isDisposed() || !model.node.isEnabled()) return
            const headMesh = model.equipSet.get('FACE')?.type.mesh
            if (headMesh && type.mesh) {
                type.mesh._lightSources = headMesh.lightSources.slice()
                type.mesh._markSubMeshesAsLightDirty()
            }
            const fitting = config.getHair(id)
            item = attachPreviewHair(model, type, fitting, Number(colorPicker.value))
            activeTypeId = id
            populateModifierEditor(editor, fitting)
            editor.hidden = false
            note.textContent = help
        } finally {
            if (request === generation) select.disabled = false
        }
    }
    editor.addEventListener('input', () => {
        const fitting = readModifierEditor(editor)
        if (!fitting || !item) return
        item.attachUsingFullBoneTransform(characterHeadMatrix(fitting))
        config.recordHair(activeTypeId, fitting)
        changed()
    })
    colorPicker.addEventListener('change', () => {
        const id = Number(colorPicker.value)
        if (item) setPreviewHairColorId(item, id)
        config.recordHairColorId(id)
        changed()
    })
    const refresh = () => {
        void showSelected().catch(error => {
            console.error('Hair preview failed:', error)
            note.textContent = 'Účes se nepodařilo načíst. Podrobnosti jsou v konzoli.'
        })
    }
    select.addEventListener('change', refresh)
    root.addEventListener('change', event => {
        if (model.node.isEnabled() && (event.target as HTMLElement).matches('[data-slot="head"]')) refresh()
    })
    await showSelected()
    return showSelected
}

function setEquipmentSlot(model: CharacterModel, slot: PreviewSlot, modelId: number | null, materialIndex: number) {
    const modelSlots: Record<PreviewSlot, string> = {
        body: 'BODY',
        head: 'HEAD',
        pauldrons: 'PAULDRONS',
        legs: 'LEGS',
        shield: 'L_HAND',
        weapon: 'R_HAND',
    }

    model.removeEquippedItem(modelSlots[slot])
    slotSelections[slot] = modelId
    if (modelId == null) return

    switch (slot) {
        case 'body':
            model.assignArmor(modelId, materialIndex)
            break
        case 'head':
            model.assignHelmet(modelId, materialIndex)
            break
        case 'pauldrons':
            model.assignLeftPauldron(modelId, materialIndex)
            model.assignRightPauldron(modelId, materialIndex)
            break
        case 'legs':
            model.assignLeftLeg(modelId, materialIndex)
            model.assignRightLeg(modelId, materialIndex)
            break
        case 'shield':
            model.assignShield(modelId, materialIndex)
            break
        case 'weapon':
            model.assignWeapon(modelId, materialIndex)
            break
    }
    model.equipSet.forEach((item) => {
        if (item.type.id !== modelId) return
        previewArmorSources?.useSource(item, previewBodyVariant)
        if (slot === 'pauldrons' || slot === 'legs') {
            const side = item === model.equipSet.get(slot === 'legs' ? 'LEFT_LEG' : 'LEFT_PAULDRON') ? 'left' : 'right'
            const modifier = getPreviewPairedModifiers(slot, modelId)[side]
            item.modelModifierMatrix = Matrix.Compose(modifier.scale, Quaternion.FromEulerVector(modifier.rotation), modifier.position)
        }
        if (slot === 'weapon') bindPreviewWeapon(item, model)
        else bindPreviewEquipment(item, model, true)
    })
}

function playAnimation(model: CharacterModel, animationName: string, loop = true) {
    const animations = {
        idle: model.idleAnim,
        walk: model.walkAnim,
        run: model.runAnim,
        combatIdle: model.combatIdleAnim,
        combatIdleTwoHanded: model.combatIdleTwoHandedAnim,
        slash: model.slashAnim,
        jab: model.jabAnim,
        leftSlash: model.leftSlashAnim,
        rightSlash: model.rightSlashAnim,
        highJab: model.highJabAnim,
        slash2: model.slashAnim2,
        bowAim: model.bowAimAnim,
        greatAxeAttack: model.greatAxeAttackAnim,
        oreMining: model.oreMiningAnim,
        twoHandedSwordAttack: model.twoHandedSwordAttackAnim,
        twoHandedSwordAttack2: model.twoHandedSwordAttackAnim2,
        death: model.deathAnim,
    }
    Object.values(animations).forEach((animation) => animation?.stop())
    const animation = animations[animationName as keyof typeof animations]
    const attack = animationName === 'slash' || animationName === 'jab'
        || animationName === 'leftSlash' || animationName === 'rightSlash' || animationName === 'highJab' || animationName === 'slash2' || animationName === 'greatAxeAttack' || animationName === 'twoHandedSwordAttack' || animationName === 'twoHandedSwordAttack2'
    const speed = animationName === 'combatIdleTwoHanded' ? HUMAN_ANIMATION_SPEED.combatIdle : attack ? 1000 / 900
        : HUMAN_ANIMATION_SPEED[animationName as keyof typeof HUMAN_ANIMATION_SPEED] ?? HUMAN_ANIMATION_SPEED.idle
    animation?.start(loop, speed)
    model.actualAnim = animation
}

export async function mountAdminUtils() {
    const root = document.querySelector<HTMLElement>('#appWrapper')
    if (!root) throw new Error('Missing #appWrapper element')

    const savedSettings = loadAdminUtilsSettings()
    Object.assign(slotSelections, savedSettings.equipment)
    Object.assign(slotMaterialSelections, savedSettings.materials)
    Object.assign(sectionOpenStates, savedSettings.sections)
    materialOptions.forEach((option) => {
        Object.assign(plateAtlasMaterialSettings[String(option.value)], savedSettings.atlasMaterials[String(option.value)])
        Object.assign(chainAtlasMaterialSettings[String(option.value)], savedSettings.chainAtlasMaterials[String(option.value)])
    })
    weaponMaterialOptions.forEach((option) => {
        Object.assign(weaponAtlasMaterialSettings[String(option.value)], savedSettings.weaponAtlasMaterials[String(option.value)])
    })

    bowMaterialOptions.forEach((option) => {
        Object.assign(bowAtlasMaterialSettings[String(option.value)], savedSettings.bowAtlasMaterials[String(option.value)])
    })

    Object.assign(leatherAtlasMaterialSettings, savedSettings.leatherAtlasMaterials)

    document.title = 'Admin Utils · Darkenlight'
    createShell(root)
    createMaterialAtlasControls(root.querySelector('#adminUtilsMaterialAtlas')!, materialOptions, ['plate', 'chain'])
    createMaterialAtlasControls(root.querySelector('#adminUtilsLeatherMaterialAtlas')!, leatherMaterialOptions, ['leather'])
    createMaterialAtlasControls(root.querySelector('#adminUtilsWeaponMaterialAtlas')!, weaponMaterialOptions, ['weapon'])
    createMaterialAtlasControls(root.querySelector('#adminUtilsBowMaterialAtlas')!, bowMaterialOptions, ['bow'])
    createEquipmentControls(root.querySelector('#adminUtilsEquipment')!)

    const canvas = root.querySelector<HTMLCanvasElement>('#adminUtilsCanvas')!
    const status = root.querySelector<HTMLElement>('#adminUtilsStatus')!
    const animationSelect = root.querySelector<HTMLSelectElement>('#adminUtilsAnimation')!
    const weatheringSelect = root.querySelector<HTMLSelectElement>('#adminUtilsArmorWeathering')!
    const weatheringStrength = root.querySelector<HTMLInputElement>('#adminUtilsArmorWeatheringStrength')!
    const weatheringValue = root.querySelector<HTMLOutputElement>('#adminUtilsArmorWeatheringValue')!
    const collapsibleSections: Array<[AdminUtilsSection, HTMLDetailsElement]> = [
        ['materialAtlas', root.querySelector<HTMLDetailsElement>('#adminUtilsMaterialAtlasSection')!],
        ['leatherMaterialAtlas', root.querySelector<HTMLDetailsElement>('#adminUtilsLeatherMaterialAtlasSection')!],
        ['weaponMaterialAtlas', root.querySelector<HTMLDetailsElement>('#adminUtilsWeaponMaterialAtlasSection')!],
        ['bowMaterialAtlas', root.querySelector<HTMLDetailsElement>('#adminUtilsBowMaterialAtlasSection')!],
        ['equipment', root.querySelector<HTMLDetailsElement>('#adminUtilsEquipmentSection')!],
    ]
    const equipmentSelects = Array.from(root.querySelectorAll<HTMLSelectElement>('[data-slot]'))
    const materialSelects = Array.from(root.querySelectorAll<HTMLSelectElement>('[data-material-slot]'))
    const atlasMaterialConfirmButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-confirm-atlas-material]'))
    const atlasExportLinks = Array.from(root.querySelectorAll<HTMLAnchorElement>('[data-export-atlas]'))
    const modifierToggles = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-modifier-toggle]'))
    const modifierEditors = Array.from(root.querySelectorAll<HTMLElement>('[data-modifier-editor]'))
    animationSelect.value = savedSettings.animation
    collapsibleSections.forEach(([section, details]) => {
        details.open = sectionOpenStates[section]
        details.addEventListener('toggle', () => {
            sectionOpenStates[section] = details.open
            saveAdminUtilsSettings(animationSelect.value)
        })
    })

    const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true })
    const scene = new Scene(engine)
    scene.clearColor = new Color4(0.055, 0.082, 0.105, 1)

    // Renderer is initialized as the root of the existing game module graph.
    // Nothing is mounted and Connector.initialize() is never called here.
    const { Renderer } = await import('@/babylon/scene/renderer')
    Renderer.scene = scene
    const [
        { CharacterModel },
        { EquipManager },
        { WeaponsCbManager },
        { Materials },
        { Lights },
        { getPersonalLightRange },
        { Settings, GAME_SETTINGS_STORAGE_KEY, clampBrightness, resolveDeviceType },
        { CharacterModelEquipModifiers, CharacterModelPauldronModifiers },
    ] = await Promise.all([
        import('@/babylon/character/characterModel'),
        import('@/babylon/item/equipManager'),
        import('@/babylon/item/codebook/weaponModelsCb'),
        import('@/babylon/materials'),
        import('@/babylon/scene/lights'),
        import('@/babylon/scene/lighting/lightConfig'),
        import('@/settings/settings'),
        import('@/babylon/character/characterModelEquipModifiers'),
    ])

    const camera = new ArcRotateCamera('adminUtilsCamera', -Math.PI / 2, Math.PI / 2.35, 3.45, new Vector3(0, 1.05, 0), scene)
    camera.lowerRadiusLimit = 1.8
    camera.upperRadiusLimit = 9
    camera.lowerBetaLimit = 0.35
    camera.upperBetaLimit = Math.PI / 2.02
    camera.wheelPrecision = 45
    camera.panningSensibility = 0
    camera.attachControl(canvas, true)

    Lights.initialize(scene)
    Materials.initialize(scene)
    const setPreviewTime = (phase: number) => Lights.synchronizeDayNightCycle({
        phase,
        day: 1,
        cycleDurationMs: Lights.dayNightCycleDurationMs,
        paused: true,
    })
    setPreviewTime(0.5)
    Lights.sunLight.intensity = 2.2

    const fillLight = new HemisphericLight('adminUtilsFillLight', Vector3.Up(), scene)
    fillLight.diffuse = Color3.White()
    fillLight.groundColor = new Color3(0.18, 0.18, 0.18)
    fillLight.specular = new Color3(0.08, 0.08, 0.08)
    fillLight.intensity = 0.85

    const backLight = new DirectionalLight('adminUtilsBackLight', new Vector3(0.35, -0.45, -0.82), scene)
    backLight.diffuse = Color3.White()
    backLight.specular = new Color3(0.12, 0.12, 0.12)
    backLight.intensity = 1.4

    const setTerrainLighting = (active: boolean) => {
        Lights.setTerrainSunShadows(active)
        setPreviewTime(active ? 17.75 / 24 : 0.5)
        fillLight.intensity = active ? 0.55 : 0.85
        backLight.intensity = active ? 0 : 1.4
        const sun = Lights.sunLight
        if (!active) {
            sun.intensity = 2.2
            return
        }
        // Keep the sunset azimuth with oblique light for inspecting the normals.
        const elevation = 28 * Math.PI / 180
        const {direction, position} = sun
        const horizontal = Math.cos(elevation) / Math.hypot(direction.x, direction.z)
        direction.set(direction.x * horizontal, -Math.sin(elevation), direction.z * horizontal)
        direction.scaleToRef(-position.length(), position)
        sun.intensity *= 6.5
        Color3.LerpToRef(sun.diffuse, Color3.White(), 0.65, sun.diffuse)
        sun.specular.copyFrom(sun.diffuse)
    }

    let previewEnvironment: ReturnType<typeof Renderer.createEnvironmentTexture> | undefined
    const getPreviewEnvironment = () => previewEnvironment ??= Renderer.createEnvironmentTexture(scene)
    let previousEnvironment = scene.environmentTexture
    let previousBrightness = Settings.brightness
    let previousLightRange = Lights.personalLight.range
    let previousShadowMaxZ = Lights.personalLight.shadowMaxZ
    const setIndoorLighting = (active: boolean) => {
        if (active) {
            previousEnvironment = scene.environmentTexture
            previousBrightness = Settings.brightness
            previousLightRange = Lights.personalLight.range
            previousShadowMaxZ = Lights.personalLight.shadowMaxZ
            try {
                const saved = JSON.parse(localStorage.getItem(GAME_SETTINGS_STORAGE_KEY) ?? '{}')
                Settings.brightness = clampBrightness(parseFloat(saved?.brightness))
                Lights.personalLight.range = getPersonalLightRange(resolveDeviceType(saved?.deviceType))
                Lights.personalLight.shadowMaxZ = Lights.personalLight.range
            } catch { /* Use the current settings if storage is unavailable. */ }
            scene.environmentTexture = getPreviewEnvironment()
        } else {
            scene.environmentTexture = previousEnvironment
            Settings.brightness = previousBrightness
            Lights.personalLight.range = previousLightRange
            Lights.personalLight.shadowMaxZ = previousShadowMaxZ
        }
        Lights.setIndoor(active)
        fillLight.setEnabled(!active)
        backLight.setEnabled(!active)
        if (!active) setTerrainLighting(false)
    }

    const setStaticLighting = (phase?: number) => {
        if (phase === undefined) {
            scene.environmentTexture = null
            scene.fogMode = Scene.FOGMODE_NONE
            scene.imageProcessingConfiguration.exposure = 1
            setTerrainLighting(false)
            return
        }
        scene.environmentTexture = getPreviewEnvironment()
        scene.fogMode = Scene.FOGMODE_LINEAR
        scene.imageProcessingConfiguration.exposure = 1.2
        fillLight.intensity = backLight.intensity = 0
        Lights.setTerrainSunShadows(true)
        setPreviewTime(phase)
        // Center the directional shadow volume on the four preview plots.
        Lights.sunLight.position.addInPlaceFromFloats(31.5, 0, 31.5)
    }

    const ground = MeshBuilder.CreateGround('adminUtilsGrass', { width: 12, height: 12, subdivisions: 2 }, scene)
    const grassMaterial = new StandardMaterial('adminUtilsGrassMaterial', scene)
    const grassTexture = new DynamicTexture('adminUtilsGrassTexture', 64, scene, false, Texture.NEAREST_SAMPLINGMODE)
    const grassContext = grassTexture.getContext()
    grassContext.fillStyle = '#294d21'
    grassContext.fillRect(0, 0, 64, 64)
    for (let index = 0; index < 180; index++) {
        const x = (index * 29) % 64
        const y = (index * 47) % 64
        grassContext.fillStyle = index % 3 === 0 ? '#3d662e' : index % 3 === 1 ? '#1d3e1a' : '#52783a'
        grassContext.fillRect(x, y, 1, 2 + (index % 3))
    }
    grassTexture.update()
    grassTexture.wrapU = Texture.WRAP_ADDRESSMODE
    grassTexture.wrapV = Texture.WRAP_ADDRESSMODE
    grassTexture.uScale = 12
    grassTexture.vScale = 12
    grassMaterial.diffuseTexture = grassTexture
    grassMaterial.diffuseColor = new Color3(0.72, 0.82, 0.68)
    grassMaterial.specularColor = new Color3(0.03, 0.05, 0.02)
    ground.material = grassMaterial
    ground.receiveShadows = true

    try {
        await EquipManager.initializeArmors(scene)
        await WeaponsCbManager.initMelee(EquipManager.itemTypes, scene)
        const battleBowLayers = await loadArmorAtlasLayers(
            '/models/equip/weapons/battlebow_primary.png',
            '/models/equip/weapons/battlebow_secondary.png',
        )
        const generatedBattleBowAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedBattleBowAtlas', battleBowLayers, bowAtlasMaterialSettings, bowMaterialOptions)
        const battleBowMaterial = EquipManager.getItemType(MODEL_IDS.battleBow)?.mesh?.material
        if (!(battleBowMaterial instanceof PBRMaterial)) {
            throw new Error('Battle bow material is unavailable for generated atlas preview')
        }
        battleBowMaterial.albedoTexture?.dispose()
        battleBowMaterial.albedoTexture = generatedBattleBowAtlas
        const recurveBowLayers = await loadArmorAtlasLayers(
            '/models/equip/weapons/recurvebow_primary.png',
            '/models/equip/weapons/recurvebow_secondary.png',
        )
        const generatedRecurveBowAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedRecurveBowAtlas', recurveBowLayers, bowAtlasMaterialSettings, bowMaterialOptions)
        const recurveBowMaterial = EquipManager.getItemType(MODEL_IDS.recurveBow)?.mesh?.material
        if (!(recurveBowMaterial instanceof PBRMaterial)) {
            throw new Error('Recurve bow material is unavailable for generated atlas preview')
        }
        recurveBowMaterial.albedoTexture?.dispose()
        recurveBowMaterial.albedoTexture = generatedRecurveBowAtlas
        const crystalWandLayers = await loadArmorAtlasLayers(
            '/models/equip/weapons/crystalwand_primary.png',
            '/models/equip/weapons/crystalwand_secondary.png',
        )
        const generatedCrystalWandAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedCrystalWandAtlas', crystalWandLayers, bowAtlasMaterialSettings, bowMaterialOptions)
        const crystalWandMaterial = EquipManager.getItemType(MODEL_IDS.crystalWand)?.mesh?.material
        if (!(crystalWandMaterial instanceof PBRMaterial)) {
            throw new Error('Crystal wand material is unavailable for generated atlas preview')
        }
        crystalWandMaterial.albedoTexture?.dispose()
        crystalWandMaterial.albedoTexture = generatedCrystalWandAtlas
        const bowLayers = await loadArmorAtlasLayers(
            '/models/equip/weapons/huntingbow_primary.png',
            '/models/equip/weapons/huntingbow_secondary.png',
        )
        const generatedBowAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedBowAtlas', bowLayers, bowAtlasMaterialSettings, bowMaterialOptions)
        const bowMaterial = EquipManager.getItemType(MODEL_IDS.huntingBow)?.mesh?.material
        if (!(bowMaterial instanceof PBRMaterial)) {
            throw new Error('Hunting bow material is unavailable for generated atlas preview')
        }
        bowMaterial.albedoTexture?.dispose()
        bowMaterial.albedoTexture = generatedBowAtlas
        const longswordType = EquipManager.getItemType(MODEL_IDS.longsword)
        const longswordMaterial = longswordType?.mesh?.material
        const broadswordType = EquipManager.getItemType(MODEL_IDS.broadsword)
        const broadswordMaterial = broadswordType?.mesh?.material
        const greataxeType = EquipManager.getItemType(MODEL_IDS.greataxe)
        const greataxeMaterial = greataxeType?.mesh?.material
        const halberdType = EquipManager.getItemType(MODEL_IDS.halberd)
        const halberdMaterial = halberdType?.mesh?.material
        const pickaxeType = EquipManager.getItemType(MODEL_IDS.pickaxe)
        const pickaxeMaterial = pickaxeType?.mesh?.material
        const handAxeType = EquipManager.getItemType(MODEL_IDS.handAxe)
        const handAxeMaterial = handAxeType?.mesh?.material
        const battleAxeType = EquipManager.getItemType(MODEL_IDS.battleAxe)
        const battleAxeMaterial = battleAxeType?.mesh?.material
        const huntingSpearType = EquipManager.getItemType(MODEL_IDS.huntingSpear)
        const huntingSpearMaterial = huntingSpearType?.mesh?.material
        const lightMaceType = EquipManager.getItemType(MODEL_IDS.lightMace)
        const lightMaceMaterial = lightMaceType?.mesh?.material
        const warmaceType = EquipManager.getItemType(MODEL_IDS.warmace)
        const warhammerType = EquipManager.getItemType(MODEL_IDS.warhammer)
        const greatswordType = EquipManager.getItemType(MODEL_IDS.greatsword)
        const largeBattleAxeType = EquipManager.getItemType(MODEL_IDS.largeBattleAxe)
        const warmaceMaterial = warmaceType?.mesh?.material
        const warhammerMaterial = warhammerType?.mesh?.material
        const greatswordMaterial = greatswordType?.mesh?.material
        const largeBattleAxeMaterial = largeBattleAxeType?.mesh?.material
        const plateArmorType = EquipManager.getItemType(MODEL_IDS.armorPlate)
        const plateArmorMaterial = plateArmorType?.mesh?.material
        const plateHelmetType = EquipManager.getItemType(MODEL_IDS.helm)
        const plateHelmetMaterial = plateHelmetType?.mesh?.material
        const platePauldronType = EquipManager.getItemType(MODEL_IDS.pauldronsPlate)
        const platePauldronMaterial = platePauldronType?.mesh?.material
        const plateLegType = EquipManager.getItemType(MODEL_IDS.legsPlate)
        const plateLegMaterial = plateLegType?.mesh?.material
        const shieldType = EquipManager.getItemType(MODEL_IDS.shield)
        const shieldMaterial = shieldType?.mesh?.material
        const chainMailType = EquipManager.getItemType(MODEL_IDS.chainMail)
        const chainMailMaterial = chainMailType?.mesh?.material
        const chainCoifType = EquipManager.getItemType(MODEL_IDS.chainCoif)
        const chainCoifMaterial = chainCoifType?.mesh?.material
        const chainPauldronType = EquipManager.getItemType(MODEL_IDS.chainPauldrons)
        const chainPauldronMaterial = chainPauldronType?.mesh?.material
        const chainLegType = EquipManager.getItemType(MODEL_IDS.chainGreaves)
        const chainLegMaterial = chainLegType?.mesh?.material
        if (!(longswordMaterial instanceof PBRMaterial) || !(broadswordMaterial instanceof PBRMaterial) || !(greataxeMaterial instanceof PBRMaterial) || !(halberdMaterial instanceof PBRMaterial) || !(pickaxeMaterial instanceof PBRMaterial) || !(handAxeMaterial instanceof PBRMaterial) || !(battleAxeMaterial instanceof PBRMaterial) || !(huntingSpearMaterial instanceof PBRMaterial) || !(lightMaceMaterial instanceof PBRMaterial) || !(largeBattleAxeMaterial instanceof PBRMaterial) || !(greatswordMaterial instanceof PBRMaterial) || !(warhammerMaterial instanceof PBRMaterial) || !(warmaceMaterial instanceof PBRMaterial) || !(plateArmorMaterial instanceof PBRMaterial) || !(plateHelmetMaterial instanceof PBRMaterial) || !(platePauldronMaterial instanceof PBRMaterial) || !(plateLegMaterial instanceof PBRMaterial) || !(shieldMaterial instanceof PBRMaterial) || !(chainMailMaterial instanceof PBRMaterial) || !(chainCoifMaterial instanceof PBRMaterial) || !(chainPauldronMaterial instanceof PBRMaterial) || !(chainLegMaterial instanceof PBRMaterial)) {
            throw new Error('Equipment material is unavailable for generated atlas preview')
        }
        materialOptions.forEach((option) => {
            plateArmorType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            plateHelmetType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            platePauldronType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            plateLegType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            shieldType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            chainMailType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            chainCoifType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            chainPauldronType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            chainLegType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
        })
        weaponMaterialOptions.forEach((option) => {
            longswordType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            broadswordType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            greataxeType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            halberdType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            pickaxeType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            handAxeType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            battleAxeType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            huntingSpearType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            lightMaceType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            warmaceType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            warhammerType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            greatswordType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
            largeBattleAxeType!.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
        })
        const [plateArmorLayers, plateHelmetLayers, platePauldronLayers, plateLegLayers, shieldLayers, chainMailLayers, chainCoifLayers, chainPauldronLayers, chainLegLayers, broadswordLayers, longswordLayers, greataxeLayers, halberdLayers, pickaxeLayers, handAxeLayers, battleAxeLayers, huntingSpearLayers, lightMaceLayers, warmaceLayers, warhammerLayers, greatswordLayers, largeBattleAxeLayers] = await Promise.all([
            loadArmorAtlasLayers(PLATE_ARMOR_PRIMARY_TEXTURE, PLATE_ARMOR_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(PLATE_HELMET_PRIMARY_TEXTURE, PLATE_HELMET_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(PLATE_PAULDRON_PRIMARY_TEXTURE, PLATE_PAULDRON_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(PLATE_LEG_PRIMARY_TEXTURE, PLATE_LEG_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(SHIELD_PRIMARY_TEXTURE, SHIELD_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(CHAIN_MAIL_PRIMARY_TEXTURE, CHAIN_MAIL_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(CHAIN_COIF_PRIMARY_TEXTURE, CHAIN_COIF_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(CHAIN_PAULDRON_PRIMARY_TEXTURE, CHAIN_PAULDRON_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(CHAIN_LEG_PRIMARY_TEXTURE, CHAIN_LEG_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(BROADSWORD_PRIMARY_TEXTURE, BROADSWORD_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(LONGSWORD_PRIMARY_TEXTURE, LONGSWORD_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(GREATAXE_PRIMARY_TEXTURE, GREATAXE_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(HALBERD_PRIMARY_TEXTURE, HALBERD_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(PICKAXE_PRIMARY_TEXTURE, PICKAXE_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(HANDAXE_PRIMARY_TEXTURE, HANDAXE_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(BATTLEAXE_PRIMARY_TEXTURE, BATTLEAXE_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(HUNTINGSPEAR_PRIMARY_TEXTURE, HUNTINGSPEAR_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(LIGHTMACE_PRIMARY_TEXTURE, LIGHTMACE_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(WARMACE_PRIMARY_TEXTURE, WARMACE_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(WARHAMMER_PRIMARY_TEXTURE, WARHAMMER_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(GREATSWORD_PRIMARY_TEXTURE, GREATSWORD_SECONDARY_TEXTURE),
            loadArmorAtlasLayers(LARGE_BATTLE_AXE_PRIMARY_TEXTURE, LARGE_BATTLE_AXE_SECONDARY_TEXTURE),
        ])
        const generatedPlateArmorAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedPlateArmorAtlas', plateArmorLayers, plateAtlasMaterialSettings)
        const generatedPlateHelmetAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedPlateHelmetAtlas', plateHelmetLayers, plateAtlasMaterialSettings)
        const generatedPlatePauldronAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedPlatePauldronAtlas', platePauldronLayers, plateAtlasMaterialSettings)
        const generatedPlateLegAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedPlateLegAtlas', plateLegLayers, plateAtlasMaterialSettings)
        const generatedShieldAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedShieldAtlas', shieldLayers, plateAtlasMaterialSettings)
        const generatedChainMailAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedChainMailAtlas', chainMailLayers, chainAtlasMaterialSettings)
        const generatedChainCoifAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedChainCoifAtlas', chainCoifLayers, chainAtlasMaterialSettings)
        const generatedChainPauldronAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedChainPauldronAtlas', chainPauldronLayers, chainAtlasMaterialSettings)
        const generatedChainLegAtlas = createGeneratedArmorAtlas(scene, 'adminUtilsGeneratedChainLegAtlas', chainLegLayers, chainAtlasMaterialSettings)
        const generatedBroadswordAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedBroadswordAtlas',
            broadswordLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedLongswordAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedLongswordAtlas',
            longswordLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedGreataxeAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedGreataxeAtlas',
            greataxeLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedHalberdAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedHalberdAtlas',
            halberdLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedPickaxeAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedPickaxeAtlas',
            pickaxeLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedHandAxeAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedHandAxeAtlas',
            handAxeLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedBattleAxeAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedBattleAxeAtlas',
            battleAxeLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedHuntingSpearAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedHuntingSpearAtlas',
            huntingSpearLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedLightMaceAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedLightMaceAtlas',
            lightMaceLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedWarmaceAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedWarmaceAtlas',
            warmaceLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedWarhammerAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedWarhammerAtlas',
            warhammerLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedGreatswordAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedGreatswordAtlas',
            greatswordLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        const generatedLargeBattleAxeAtlas = createGeneratedArmorAtlas(
            scene,
            'adminUtilsGeneratedLargeBattleAxeAtlas',
            largeBattleAxeLayers,
            weaponAtlasMaterialSettings,
            weaponMaterialOptions,
        )
        plateArmorMaterial.albedoTexture?.dispose()
        plateArmorMaterial.albedoTexture = generatedPlateArmorAtlas
        plateHelmetMaterial.albedoTexture?.dispose()
        plateHelmetMaterial.albedoTexture = generatedPlateHelmetAtlas
        platePauldronMaterial.albedoTexture?.dispose()
        platePauldronMaterial.albedoTexture = generatedPlatePauldronAtlas
        plateLegMaterial.albedoTexture?.dispose()
        plateLegMaterial.albedoTexture = generatedPlateLegAtlas
        shieldMaterial.albedoTexture?.dispose()
        shieldMaterial.albedoTexture = generatedShieldAtlas
        chainMailMaterial.albedoTexture?.dispose()
        chainMailMaterial.albedoTexture = generatedChainMailAtlas
        chainCoifMaterial.albedoTexture?.dispose()
        chainCoifMaterial.albedoTexture = generatedChainCoifAtlas
        chainPauldronMaterial.albedoTexture?.dispose()
        chainPauldronMaterial.albedoTexture = generatedChainPauldronAtlas
        chainLegMaterial.albedoTexture?.dispose()
        chainLegMaterial.albedoTexture = generatedChainLegAtlas
        broadswordMaterial.albedoTexture?.dispose()
        broadswordMaterial.albedoTexture = generatedBroadswordAtlas
        longswordMaterial.albedoTexture?.dispose()
        longswordMaterial.albedoTexture = generatedLongswordAtlas
        greataxeMaterial.albedoTexture?.dispose()
        greataxeMaterial.albedoTexture = generatedGreataxeAtlas
        halberdMaterial.albedoTexture?.dispose()
        halberdMaterial.albedoTexture = generatedHalberdAtlas
        pickaxeMaterial.albedoTexture?.dispose()
        pickaxeMaterial.albedoTexture = generatedPickaxeAtlas
        handAxeMaterial.albedoTexture?.dispose()
        handAxeMaterial.albedoTexture = generatedHandAxeAtlas
        battleAxeMaterial.albedoTexture?.dispose()
        battleAxeMaterial.albedoTexture = generatedBattleAxeAtlas
        huntingSpearMaterial.albedoTexture?.dispose()
        huntingSpearMaterial.albedoTexture = generatedHuntingSpearAtlas
        lightMaceMaterial.albedoTexture?.dispose()
        lightMaceMaterial.albedoTexture = generatedLightMaceAtlas
        warmaceMaterial.albedoTexture?.dispose()
        warhammerMaterial.albedoTexture?.dispose()
        greatswordMaterial.albedoTexture?.dispose()
        largeBattleAxeMaterial.albedoTexture?.dispose()
        warmaceMaterial.albedoTexture = generatedWarmaceAtlas
        warhammerMaterial.albedoTexture = generatedWarhammerAtlas
        greatswordMaterial.albedoTexture = generatedGreatswordAtlas
        largeBattleAxeMaterial.albedoTexture = generatedLargeBattleAxeAtlas

        const { loadEquipmentModifierConfig } = await import('./equipmentModifierConfig')
        const maleModifierConfig = await loadEquipmentModifierConfig(CharacterModelEquipModifiers, CharacterModelPauldronModifiers)
        const femaleModifierConfig = await loadEquipmentModifierConfig(CharacterModelEquipModifiers, CharacterModelPauldronModifiers, 'female')
        const modifierConfigs = { male: maleModifierConfig, female: femaleModifierConfig }
        let modifierConfig = maleModifierConfig
        modifierConfig.activate()
        const createLeatherAtlas = async (path: string, name: string) => {
            const layers: ArmorAtlasLayers = {primary: await loadAtlasLayer(path), primaryOnTop: true}
            const atlas = createGeneratedArmorAtlas(scene, name, layers, leatherAtlasMaterialSettings, leatherMaterialOptions)
            return {atlas, layers}
        }
        const [maleLeather, femaleLeather, leatherPauldron, leatherLeg, leatherHelmet] = await Promise.all([
            createLeatherAtlas(MALE_LEATHER_PRIMARY_TEXTURE, 'adminUtilsMaleLeatherTorsoAtlas'),
            createLeatherAtlas(FEMALE_LEATHER_PRIMARY_TEXTURE, 'adminUtilsFemaleLeatherTorsoAtlas'),
            createLeatherAtlas(LEATHER_PAULDRON_PRIMARY_TEXTURE, 'adminUtilsLeatherPauldronAtlas'),
            createLeatherAtlas(LEATHER_LEG_PRIMARY_TEXTURE, 'adminUtilsLeatherLegAtlas'),
            createLeatherAtlas(LEATHER_HELMET_PRIMARY_TEXTURE, 'adminUtilsLeatherHelmetAtlas'),
        ])
        let model: CharacterModel
        const weathering: ArmorWeatheringSettings = {
            mode: 0,
            strength: weatheringStrength.valueAsNumber / 100,
            isCharacterVisible: () => model?.node.isEnabled() ?? false,
        }
        weatheringSelect.addEventListener('change', () => {
            weathering.mode = ARMOR_WEATHERING_PRESETS.find(preset => preset.id === weatheringSelect.value)?.mode ?? 0
            weatheringStrength.disabled = weathering.mode === 0
        })
        weatheringStrength.addEventListener('input', () => {
            weathering.strength = weatheringStrength.valueAsNumber / 100
            weatheringValue.value = `${weatheringStrength.value} %`
        })
        previewArmorSources = await initializePreviewArmorSources(scene, EquipManager.itemTypes,
            {
                male: maleLeather.atlas, female: femaleLeather.atlas, pauldron: leatherPauldron.atlas,
                leg: leatherLeg.atlas, helmet: leatherHelmet.atlas,
            },
            weathering,
        )
        const saveModifiers = document.createElement('button')
        saveModifiers.type = 'button'
        saveModifiers.textContent = 'Proporce načteny ze souboru'
        saveModifiers.disabled = true
        animationSelect.after(saveModifiers)
        let modifierRevision = 0
        let savedModifierRevision = 0
        let savingModifiers = false
        const markModifiersChanged = () => {
            modifierRevision++
            saveModifiers.disabled = savingModifiers
            saveModifiers.textContent = 'Uložit proporce do souboru *'
        }
        saveModifiers.addEventListener('click', async () => {
            const revision = modifierRevision
            savingModifiers = true
            saveModifiers.disabled = true
            saveModifiers.textContent = 'Ukládám proporce…'
            try {
                await Promise.all(Object.values(modifierConfigs).map(config => config.save()))
                savedModifierRevision = revision
                saveModifiers.disabled = revision === modifierRevision
                saveModifiers.textContent = revision === modifierRevision ? 'Proporce uloženy do souboru' : 'Uložit proporce do souboru *'
            } catch (error) {
                console.error(error)
                saveModifiers.disabled = false
                saveModifiers.textContent = 'Uložení selhalo – zkusit znovu (vyžaduje dev server)'
            } finally {
                savingModifiers = false
            }
        })
        window.addEventListener('beforeunload', (event) => {
            if (savedModifierRevision !== modifierRevision) event.preventDefault()
        })
        const container = await SceneLoader.LoadAssetContainerAsync('', modelAssetUrl('/models/human/' + HUMAN_MODEL_FILE), scene)
        scene.onDisposeObservable.addOnce(() => container.dispose())
        const entries = container.instantiateModelsToScene(undefined, false, { doNotInstantiate: true })
        entries.skeletons.forEach(preparePreviewSkeleton)
        model = await CharacterModel.create(createPreviewCharacter(), true, entries, { renderHelmet: true })
        const previewModels: Partial<Record<PreviewBodyVariant, CharacterModel>> = { male: model }
        // The preview controls own the chosen hair type, fitting and async refresh.
        model.hairEquipmentRefreshEnabled = false
        await installHeadControls(root, model)
        // Preview the full authored SLASH, Blender 220–250 (24 FPS -> 60 FPS).
        if (model.slashAnim) {
            model.slashAnim.from = 550
            model.slashAnim.to = 625
        }
        // LEFT SLASH preview only: Blender 300–330.
        if (model.leftSlashAnim) {
            model.leftSlashAnim.from = 750
            model.leftSlashAnim.to = 825
        }
        // RIGHT SLASH preview only: Blender 340–370.
        if (model.rightSlashAnim) {
            model.rightSlashAnim.from = 850
            model.rightSlashAnim.to = 925
        }
        // HIGH JAB preview only: Blender 380–410.
        if (model.highJabAnim) {
            model.highJabAnim.from = 950
            model.highJabAnim.to = 1025
        }
        // BOW AIM preview only: Blender 460–490.
        if (model.bowAimAnim) {
            model.bowAimAnim.from = 1150
            model.bowAimAnim.to = 1225
        }
        model.node.rotation.y = Math.PI / 2

        ;(Object.keys(slotSelections) as PreviewSlot[]).forEach((slot) => {
            setEquipmentSlot(model, slot, slotSelections[slot], slotMaterialSelections[slot] - 1)
        })
        const refreshMaleHair = await installHairControls(root, model, maleModifierConfig, markModifiersChanged)
        const refreshHair: Partial<Record<PreviewBodyVariant, () => Promise<void>>> = { male: refreshMaleHair }

        await Promise.all(model.model!.getChildMeshes().map((mesh) => Lights.warmLocalPlayerLightMaterial(mesh)))
        scene.meshes.forEach((mesh) => {
            if (mesh.material == null) return
            if (!mesh.lightSources.includes(fillLight)) mesh.lightSources.push(fillLight)
            if (!mesh.lightSources.includes(backLight)) mesh.lightSources.push(backLight)
            mesh._markSubMeshesAsLightDirty()
        })

        let expandedModifierSlot: PreviewSlot | null = null
        const closeModifierEditors = () => {
            modifierEditors.forEach((editor) => editor.hidden = true)
            modifierToggles.forEach((toggle) => toggle.classList.remove('admin-utils__modifier-toggle--expanded'))
            expandedModifierSlot = null
        }
        const populateSlotModifierEditor = (editor: HTMLElement, slot: PreviewSlot, modelId: number) => {
            if (slot !== 'pauldrons' && slot !== 'legs') {
                populateModifierEditor(editor, CharacterModelEquipModifiers.get(modelId) ?? null)
                return
            }
            const pairedModifiers = getPreviewPairedModifiers(slot, modelId)
            ;(['left', 'right'] as PauldronSide[]).forEach((side) => {
                const sideEditor = editor.querySelector<HTMLElement>(`[data-modifier-side="${side}"]`)!
                populateModifierEditor(sideEditor, pairedModifiers?.[side] ?? null)
            })
        }
        const refreshModifierControl = (slot: PreviewSlot) => {
            const modelId = slotSelections[slot]
            const toggle = root.querySelector<HTMLButtonElement>(`[data-modifier-toggle="${slot}"]`)!
            const editor = root.querySelector<HTMLElement>(`[data-modifier-editor="${slot}"]`)!
            const materialSelect = root.querySelector<HTMLSelectElement>(`[data-material-slot="${slot}"]`)!
            const exportLink = root.querySelector<HTMLAnchorElement>(`[data-export-atlas="${slot}"]`)!
            toggle.disabled = modelId == null
            toggle.textContent = 'Editovat proporce'
            toggle.title = ''
            populateMaterialSelect(materialSelect, slot)
            materialSelect.disabled = modelId == null
            const canExportAtlas = isLeatherArmorModelId(modelId) || modelId === MODEL_IDS.battleBow || modelId === MODEL_IDS.recurveBow || modelId === MODEL_IDS.crystalWand || modelId === MODEL_IDS.huntingBow || modelId === MODEL_IDS.longsword || modelId === MODEL_IDS.broadsword || modelId === MODEL_IDS.greataxe || modelId === MODEL_IDS.halberd || modelId === MODEL_IDS.pickaxe || modelId === MODEL_IDS.handAxe || modelId === MODEL_IDS.battleAxe || modelId === MODEL_IDS.huntingSpear || modelId === MODEL_IDS.lightMace || modelId === MODEL_IDS.warhammer || modelId === MODEL_IDS.warmace || modelId === MODEL_IDS.greatsword || modelId === MODEL_IDS.largeBattleAxe || modelId === MODEL_IDS.armorPlate || modelId === MODEL_IDS.helm || modelId === MODEL_IDS.pauldronsPlate || modelId === MODEL_IDS.legsPlate || modelId === MODEL_IDS.shield || modelId === MODEL_IDS.chainMail || modelId === MODEL_IDS.chainCoif || modelId === MODEL_IDS.chainPauldrons || modelId === MODEL_IDS.chainGreaves
            exportLink.setAttribute('aria-disabled', String(!canExportAtlas))
            exportLink.tabIndex = canExportAtlas ? 0 : -1
            exportLink.title = canExportAtlas ? '' : 'Export atlasu není pro tento typ výbavy dostupný'
            if (modelId == null) {
                if (expandedModifierSlot === slot) closeModifierEditors()
                return
            }
            if (expandedModifierSlot === slot) {
                populateSlotModifierEditor(editor, slot, modelId)
            }
        }

        modifierToggles.forEach((toggle) => {
            const slot = toggle.dataset.modifierToggle as PreviewSlot
            refreshModifierControl(slot)
            toggle.addEventListener('click', () => {
                if (expandedModifierSlot === slot) {
                    closeModifierEditors()
                    return
                }

                const modelId = slotSelections[slot]
                if (modelId == null) return
                closeModifierEditors()
                const editor = root.querySelector<HTMLElement>(`[data-modifier-editor="${slot}"]`)!
                populateSlotModifierEditor(editor, slot, modelId)
                editor.hidden = false
                toggle.classList.add('admin-utils__modifier-toggle--expanded')
                expandedModifierSlot = slot
            })
        })

        modifierEditors.forEach((editor) => {
            editor.addEventListener('input', (event) => {
                const slot = editor.dataset.modifierEditor as PreviewSlot
                const modelId = slotSelections[slot]
                if (modelId == null) return
                const sideEditor = slot === 'pauldrons' || slot === 'legs'
                    ? (event.target as HTMLElement).closest<HTMLElement>('[data-modifier-side]')
                    : editor
                if (sideEditor == null) return
                const modifier = readModifierEditor(sideEditor)
                if (modifier == null) return

                if (slot === 'pauldrons' || slot === 'legs') {
                    const side = sideEditor.dataset.modifierSide as PauldronSide
                    const pairedModifiers = getPreviewPairedModifiers(slot, modelId)
                    if (pairedModifiers == null) return
                    pairedModifiers[side] = modifier
                } else {
                    CharacterModelEquipModifiers.set(modelId, modifier)
                }
                modifierConfig.record(modelId, slot === 'pauldrons' || slot === 'legs' ? slot : undefined)
                markModifiersChanged()
                setEquipmentSlot(model, slot, modelId, slotMaterialSelections[slot] - 1)
            })
        })

        equipmentSelects.forEach((select) => {
            select.disabled = false
            select.addEventListener('change', () => {
                const value = select.value === '' ? null : Number(select.value)
                const slot = select.dataset.slot as PreviewSlot
                const options = getMaterialOptionsForSlot(slot, value)
                if (!options.some((option) => option.value === slotMaterialSelections[slot])) {
                    slotMaterialSelections[slot] = options[0].value
                }
                setEquipmentSlot(model, slot, value, slotMaterialSelections[slot] - 1)
                refreshModifierControl(slot)
                saveAdminUtilsSettings(animationSelect.value)
            })
        })

        materialSelects.forEach((select) => {
            select.addEventListener('change', () => {
                const slot = select.dataset.materialSlot as PreviewSlot
                const materialId = Number(select.value)
                slotMaterialSelections[slot] = materialId
                setEquipmentSlot(model, slot, slotSelections[slot], materialId - 1)
                saveAdminUtilsSettings(animationSelect.value)
            })
        })

        atlasMaterialConfirmButtons.forEach((button) => {
            button.disabled = false
            button.addEventListener('click', () => {
                const materialControls = button.closest<HTMLElement>('.admin-utils__atlas-material')!
                const family = materialControls.dataset.atlasFamily as MaterialFamily
                readMaterialAtlasControls(materialControls)
                if (family === 'plate') {
                    renderGeneratedArmorAtlas(generatedPlateArmorAtlas, plateArmorLayers, plateAtlasMaterialSettings)
                    renderGeneratedArmorAtlas(generatedPlateHelmetAtlas, plateHelmetLayers, plateAtlasMaterialSettings)
                    renderGeneratedArmorAtlas(generatedPlatePauldronAtlas, platePauldronLayers, plateAtlasMaterialSettings)
                    renderGeneratedArmorAtlas(generatedPlateLegAtlas, plateLegLayers, plateAtlasMaterialSettings)
                    renderGeneratedArmorAtlas(generatedShieldAtlas, shieldLayers, plateAtlasMaterialSettings)
                } else if (family === 'bow') {
                    renderGeneratedArmorAtlas(generatedBowAtlas, bowLayers, bowAtlasMaterialSettings, bowMaterialOptions)
                    renderGeneratedArmorAtlas(generatedRecurveBowAtlas, recurveBowLayers, bowAtlasMaterialSettings, bowMaterialOptions)
                    renderGeneratedArmorAtlas(generatedCrystalWandAtlas, crystalWandLayers, bowAtlasMaterialSettings, bowMaterialOptions)
                    renderGeneratedArmorAtlas(generatedBattleBowAtlas, battleBowLayers, bowAtlasMaterialSettings, bowMaterialOptions)
                } else if (family === 'leather') {
                    for (const {atlas, layers} of [maleLeather, femaleLeather, leatherPauldron, leatherLeg, leatherHelmet]) {
                        renderGeneratedArmorAtlas(atlas, layers, leatherAtlasMaterialSettings, leatherMaterialOptions)
                    }
                } else if (family === 'chain') {
                    renderGeneratedArmorAtlas(generatedChainMailAtlas, chainMailLayers, chainAtlasMaterialSettings)
                    renderGeneratedArmorAtlas(generatedChainCoifAtlas, chainCoifLayers, chainAtlasMaterialSettings)
                    renderGeneratedArmorAtlas(generatedChainPauldronAtlas, chainPauldronLayers, chainAtlasMaterialSettings)
                    renderGeneratedArmorAtlas(generatedChainLegAtlas, chainLegLayers, chainAtlasMaterialSettings)
                } else {
                    renderGeneratedArmorAtlas(generatedLongswordAtlas, longswordLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedBroadswordAtlas, broadswordLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedGreataxeAtlas, greataxeLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedHalberdAtlas, halberdLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedPickaxeAtlas, pickaxeLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedHandAxeAtlas, handAxeLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedBattleAxeAtlas, battleAxeLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedHuntingSpearAtlas, huntingSpearLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedLightMaceAtlas, lightMaceLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedWarmaceAtlas, warmaceLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedWarhammerAtlas, warhammerLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedGreatswordAtlas, greatswordLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                    renderGeneratedArmorAtlas(generatedLargeBattleAxeAtlas, largeBattleAxeLayers, weaponAtlasMaterialSettings, weaponMaterialOptions)
                }
                saveAdminUtilsSettings(animationSelect.value)
                button.textContent = 'hotovo'
                window.setTimeout(() => button.textContent = 'potvrdit', 900)
            })
        })

        atlasExportLinks.forEach((link) => {
            link.addEventListener('click', (event) => {
                event.preventDefault()
                const slot = link.dataset.exportAtlas as PreviewSlot
                const modelId = slotSelections[slot]
                if (modelId === MODEL_IDS.huntingBow) {
                    exportAtlasAsJpeg(generatedBowAtlas, 'huntingbow.jpg')
                } else if (modelId === MODEL_IDS.recurveBow) {
                    exportAtlasAsJpeg(generatedRecurveBowAtlas, 'recurvebow.jpg')
                } else if (modelId === MODEL_IDS.crystalWand) {
                    exportAtlasAsJpeg(generatedCrystalWandAtlas, 'crystalwand.jpg')
                } else if (modelId === MODEL_IDS.battleBow) {
                    exportAtlasAsJpeg(generatedBattleBowAtlas, 'battlebow.jpg')
                } else if (modelId === MODEL_IDS.longsword) {
                    exportAtlasAsJpeg(generatedLongswordAtlas, 'longsword.jpg')
                } else if (modelId === MODEL_IDS.broadsword) {
                    exportAtlasAsJpeg(generatedBroadswordAtlas, 'broadsword.jpg')
                } else if (modelId === MODEL_IDS.greataxe) {
                    exportAtlasAsJpeg(generatedGreataxeAtlas, 'greataxe.jpg')
                } else if (modelId === MODEL_IDS.halberd) {
                    exportAtlasAsJpeg(generatedHalberdAtlas, 'halberd.jpg')
                } else if (modelId === MODEL_IDS.pickaxe) {
                    exportAtlasAsJpeg(generatedPickaxeAtlas, 'pickaxe.jpg')
                } else if (modelId === MODEL_IDS.handAxe) {
                    exportAtlasAsJpeg(generatedHandAxeAtlas, 'handaxe.jpg')
                } else if (modelId === MODEL_IDS.battleAxe) {
                    exportAtlasAsJpeg(generatedBattleAxeAtlas, 'battleaxe.jpg')
                } else if (modelId === MODEL_IDS.huntingSpear) {
                    exportAtlasAsJpeg(generatedHuntingSpearAtlas, 'huntingspear.jpg')
                } else if (modelId === MODEL_IDS.lightMace) {
                    exportAtlasAsJpeg(generatedLightMaceAtlas, 'lightmace.jpg')
                } else if (modelId === MODEL_IDS.warhammer) {
                    exportAtlasAsJpeg(generatedWarhammerAtlas, 'warhammer.jpg')
                } else if (modelId === MODEL_IDS.warmace) {
                    exportAtlasAsJpeg(generatedWarmaceAtlas, 'warmace.jpg')
                } else if (modelId === MODEL_IDS.greatsword) {
                    exportAtlasAsJpeg(generatedGreatswordAtlas, 'greatsword.jpg')
                } else if (modelId === MODEL_IDS.largeBattleAxe) {
                    exportAtlasAsJpeg(generatedLargeBattleAxeAtlas, 'large_battleaxe.jpg')
                } else if (modelId === MODEL_IDS.leatherTorso) {
                    const {atlas} = previewBodyVariant === 'female' ? femaleLeather : maleLeather
                    exportAtlasAsJpeg(atlas, `leather_armor_${previewBodyVariant}.jpg`)
                } else if (modelId === MODEL_IDS.leatherPauldron) {
                    exportAtlasAsJpeg(leatherPauldron.atlas, 'leather_pauldron.jpg')
                } else if (modelId === MODEL_IDS.leatherLeg) {
                    exportAtlasAsJpeg(leatherLeg.atlas, 'leather_leg.jpg')
                } else if (modelId === MODEL_IDS.leatherHelmet) {
                    exportAtlasAsJpeg(leatherHelmet.atlas, 'leather_helmet.jpg')
                } else if (modelId === MODEL_IDS.armorPlate) {
                    exportAtlasAsJpeg(generatedPlateArmorAtlas, 'plate_armor.jpg')
                } else if (modelId === MODEL_IDS.helm) {
                    exportAtlasAsJpeg(generatedPlateHelmetAtlas, 'plate_helmet.jpg')
                } else if (modelId === MODEL_IDS.pauldronsPlate) {
                    exportAtlasAsJpeg(generatedPlatePauldronAtlas, 'plate_pauldron.jpg')
                } else if (modelId === MODEL_IDS.legsPlate) {
                    exportAtlasAsJpeg(generatedPlateLegAtlas, 'plate_leg.jpg')
                } else if (modelId === MODEL_IDS.shield) {
                    exportAtlasAsJpeg(generatedShieldAtlas, 'shield.jpg')
                } else if (modelId === MODEL_IDS.chainMail) {
                    exportAtlasAsJpeg(generatedChainMailAtlas, 'chain_mail.jpg')
                } else if (modelId === MODEL_IDS.chainCoif) {
                    exportAtlasAsJpeg(generatedChainCoifAtlas, 'chain_coif.jpg')
                } else if (modelId === MODEL_IDS.chainPauldrons) {
                    exportAtlasAsJpeg(generatedChainPauldronAtlas, 'chain_pauldron.jpg')
                } else if (modelId === MODEL_IDS.chainGreaves) {
                    exportAtlasAsJpeg(generatedChainLegAtlas, 'chain_leg.jpg')
                }
            })
        })

        const loopControl = document.createElement('label')
        loopControl.innerHTML = '<input type="checkbox" checked> Loop'
        animationSelect.after(loopControl)
        const replay = document.createElement('button')
        replay.textContent = 'Přehrát znovu'
        loopControl.after(replay)
        const play = () => playAnimation(model, animationSelect.value, loopControl.querySelector('input')!.checked)
        replay.onclick = play
        loopControl.onchange = play
        const { installAssetPreview } = await import('./assetPreview')
        const refreshIndoorCharacter = await installAssetPreview(root, scene, camera, ground, () => model,
            setTerrainLighting, setStaticLighting, setIndoorLighting, (character, mode) => {
                if (mode === 'restore') playAnimation(character, animationSelect.value, loopControl.querySelector('input')!.checked)
                else playAnimation(character, mode)
            })
        const bodyVariantSelect = root.querySelector<HTMLSelectElement>('#adminUtilsBodyVariant')!
        const switchBodyVariant = async (variant: PreviewBodyVariant) => {
            if (variant === previewBodyVariant) return
            bodyVariantSelect.disabled = true
            try {
                let next = previewModels[variant]
                if (!next) {
                    const femaleContainer = await SceneLoader.LoadAssetContainerAsync('', modelAssetUrl('/models/human/human_female.glb'), scene)
                    scene.onDisposeObservable.addOnce(() => femaleContainer.dispose())
                    const femaleEntries = femaleContainer.instantiateModelsToScene(undefined, false, { doNotInstantiate: true })
                    femaleEntries.skeletons.forEach(preparePreviewSkeleton)
                    next = await CharacterModel.create(createPreviewCharacter('F'), true, femaleEntries, {
                        renderHelmet: true,
                    })
                    if (!next.model || !next.skeleton) throw new Error('Female preview did not initialize')
                    next.hairEquipmentRefreshEnabled = false
                    await installHeadControls(root, next)
                    refreshHair[variant] = await installHairControls(root, next, femaleModifierConfig, markModifiersChanged)
                    previewModels[variant] = next
                }
                const visible = model.node.isEnabled()
                next.node.parent = model.node.parent
                next.node.rotation.copyFrom(model.node.rotation)
                model.actualAnim?.stop()
                model.node.setEnabled(false)
                model.equipSet.forEach(item => EquipManager.removeEquippedItem(item))
                model = next
                previewBodyVariant = variant
                modifierConfig = modifierConfigs[variant]
                modifierConfig.activate()
                model.node.setEnabled(visible)
                refreshIndoorCharacter()
                model.equipSet.forEach(item => EquipManager.addEquippedItem(item))
                ;(Object.keys(slotSelections) as PreviewSlot[]).forEach(slot => {
                    setEquipmentSlot(model, slot, slotSelections[slot], slotMaterialSelections[slot] - 1)
                    refreshModifierControl(slot)
                })
                root.querySelectorAll<HTMLElement>('[data-head-gender]').forEach(panel => { panel.hidden = panel.dataset.headGender !== (variant === 'female' ? 'F' : 'M') })
                root.querySelectorAll<HTMLElement>('[data-hair-gender]').forEach(panel => { panel.hidden = panel.dataset.hairGender !== (variant === 'female' ? 'F' : 'M') })
                if (visible) await refreshHair[variant]?.()
                if (!visible) model.equipSet.forEach(item => EquipManager.removeEquippedItem(item))
                await Promise.all(model.model!.getChildMeshes().map(mesh => Lights.warmLocalPlayerLightMaterial(mesh)))
                // Detached heads and equipment use source meshes outside the body hierarchy.
                if (!Lights.indoor) scene.meshes.forEach(mesh => {
                    if (mesh.material == null) return
                    if (!mesh.lightSources.includes(fillLight)) mesh.lightSources.push(fillLight)
                    if (!mesh.lightSources.includes(backLight)) mesh.lightSources.push(backLight)
                    mesh._markSubMeshesAsLightDirty()
                })
                if (!Lights.indoor) play()
                bodyVariantSelect.value = variant
                saveAdminUtilsSettings(animationSelect.value)
            } finally {
                bodyVariantSelect.value = previewBodyVariant
                bodyVariantSelect.disabled = false
            }
        }
        bodyVariantSelect.addEventListener('change', () => {
            void switchBodyVariant(bodyVariantSelect.value as PreviewBodyVariant).catch(error => {
                console.error('Character preview switch failed:', error)
                status.textContent = 'Model se nepodařilo přepnout. Podrobnosti jsou v konzoli.'
                status.classList.remove('admin-utils__status--hidden')
                status.classList.add('admin-utils__status--error')
            })
        })
        await switchBodyVariant(savedSettings.bodyVariant)
        bodyVariantSelect.disabled = false
        animationSelect.disabled = false
        weatheringSelect.disabled = false
        if (!Lights.indoor) playAnimation(model, savedSettings.animation)
        animationSelect.addEventListener('change', () => {
            play()
            saveAdminUtilsSettings(animationSelect.value)
        })

        status.textContent = 'Model připraven'
        status.classList.add('admin-utils__status--ready')
        window.setTimeout(() => status.classList.add('admin-utils__status--hidden'), 1200)

        scene.onBeforeRenderObservable.add(() => {
            model.model?.computeWorldMatrix(true)
            if (model.model) {
                model.worldMatrix.copyFrom(model.model.getWorldMatrix())
                model.worldMatrix.decompose(undefined, model.rotationQuaternion, undefined)
            }
            model.skeleton?.prepare()
            model.equipSet.forEach((item) => item.onFrame())
            EquipManager.onFrame()
        })
        engine.runRenderLoop(() => scene.render())
    } catch (error) {
        console.error('Admin character preview failed to initialize:', error)
        status.textContent = 'Model se nepodařilo načíst. Podrobnosti jsou v konzoli.'
        status.classList.add('admin-utils__status--error')
    }

    const resize = () => engine.resize()
    window.addEventListener('resize', resize)
    window.addEventListener('pagehide', () => {
        window.removeEventListener('resize', resize)
        engine.dispose()
    }, { once: true })
}
