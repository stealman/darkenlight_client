import { WOODEN_WEAPON_ATLAS_MATERIAL_NAMES, WAND_MATERIAL_ATLAS_TILES } from '@/babylon/item/codebook/weaponAtlasMaterials'
import { LeatherArmorMaterials, LeatherArmorModelIds, isLeatherArmorModelId } from '@game/character/items/codebook/armorsCodebook'
import { type PreviewSlot, type PreviewAnimation, type AdminUtilsSection, type MaterialFamily, type ModifierComponent, type ModifierAxis, type GeneratedArmorMaterialParameters } from './adminUtils'

export const PREVIEW_ANIMATIONS: PreviewAnimation[] = ['idle', 'walk', 'run', 'combatIdle', 'combatIdleTwoHanded', 'slash', 'jab', 'leftSlash', 'rightSlash', 'highJab', 'slash2', 'bowAim', 'greatAxeAttack', 'oreMining', 'twoHandedSwordAttack', 'twoHandedSwordAttack2', 'death', 'getUp', 'groundSitDown', 'groundStandUp']
export const meleeAttackAnimations = new Set([
    'slash', 'jab', 'leftSlash', 'rightSlash', 'highJab', 'slash2', 'greatAxeAttack', 'twoHandedSwordAttack', 'twoHandedSwordAttack2',
])
export const MODIFIER_COMPONENTS: ModifierComponent[] = ['scale', 'position', 'rotation']
export const MODIFIER_AXES: ModifierAxis[] = ['x', 'y', 'z']
export const GENERATED_ARMOR_ATLAS_SIZE = 1024
export const GENERATED_ARMOR_ATLAS_COLUMNS = 4
export const GENERATED_ARMOR_TILE_SIZE = GENERATED_ARMOR_ATLAS_SIZE / GENERATED_ARMOR_ATLAS_COLUMNS
export const MALE_LEATHER_PRIMARY_TEXTURE = '/models/equip/armors/leather_armor_male_primary.png'
export const FEMALE_LEATHER_PRIMARY_TEXTURE = '/models/equip/armors/leather_armor_female_primary.png'
export const LEATHER_PAULDRON_PRIMARY_TEXTURE = '/models/equip/armors/leather_pauldron_primary.png'
export const LEATHER_LEG_PRIMARY_TEXTURE = '/models/equip/armors/leather_leg_primary.png'
export const LEATHER_HELMET_PRIMARY_TEXTURE = '/models/equip/armors/leather_helmet_primary.png'

export const MODEL_IDS = {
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
    crystalStaff: 541,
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

export const defaultSlotSelections: Record<PreviewSlot, number | null> = {
    body: MODEL_IDS.armorPlate,
    head: MODEL_IDS.helm,
    pauldrons: MODEL_IDS.pauldronsPlate,
    legs: MODEL_IDS.legsPlate,
    shield: null,
    weapon: MODEL_IDS.broadsword,
}

export const slotSelections = { ...defaultSlotSelections }
export const defaultMaterialSelections: Record<PreviewSlot, number> = {
    body: 1,
    head: 1,
    pauldrons: 1,
    legs: 1,
    shield: 1,
    weapon: 1,
}
export const slotMaterialSelections = { ...defaultMaterialSelections }
export const sectionOpenStates: Record<AdminUtilsSection, boolean> = {
    materialAtlas: true,
    leatherMaterialAtlas: true,
    weaponMaterialAtlas: true,
    bowMaterialAtlas: true,
    equipment: true,
}

export const materialOptions: Array<{ label: string, value: number, atlasTile: number }> = [
    { label: 'Steel', value: 1, atlasTile: 0 },
    { label: 'Agapyte', value: 3, atlasTile: 1 },
    { label: 'Astracyte', value: 2, atlasTile: 2 },
    { label: 'Gold', value: 4, atlasTile: 3 },
    { label: 'Blood stone', value: 5, atlasTile: 4 },
    { label: 'Dark stone', value: 6, atlasTile: 5 },
    { label: 'Mythril', value: 8, atlasTile: 6 },
]

export const leatherMaterialOptions = LeatherArmorMaterials
    .map((material, index) => ({
        label: material.name.split('-')
            .map(word => word[0].toUpperCase() + word.slice(1)).join(' '),
        value: material.id,
        atlasTile: index,
    }))

export const weaponMaterialOptions: Array<{ label: string, value: number, atlasTile: number }> = [
    { label: 'Steel', value: 1, atlasTile: 0 },
    { label: 'Pyroxide', value: 2, atlasTile: 1 },
    { label: 'Geonite', value: 3, atlasTile: 2 },
    { label: 'Mythril', value: 4, atlasTile: 3 },
    { label: 'Chaotite', value: 5, atlasTile: 4 },
    { label: 'Silver', value: 7, atlasTile: 5 },
]

export const bowMaterialOptions = WOODEN_WEAPON_ATLAS_MATERIAL_NAMES.map((label, index) => ({
    label,
    value: index + 1,
    atlasTile: index,
}))

const woodenWeaponMaterialOptions = WAND_MATERIAL_ATLAS_TILES.map((tile, index) => ({
    ...bowMaterialOptions[tile],
    value: index + 1,
}))

export function getMaterialOptionsForSlot(slot: PreviewSlot, modelId = slotSelections[slot]) {
    if (isLeatherArmorModelId(modelId)) return leatherMaterialOptions
    if (slot !== 'weapon') return materialOptions
    return modelId === MODEL_IDS.crystalWand || modelId === MODEL_IDS.crystalStaff || modelId === MODEL_IDS.huntingBow ||
        modelId === MODEL_IDS.recurveBow || modelId === MODEL_IDS.battleBow
        ? woodenWeaponMaterialOptions
        : weaponMaterialOptions
}

export function populateMaterialSelect(select: HTMLSelectElement, slot: PreviewSlot) {
    select.replaceChildren(...getMaterialOptionsForSlot(slot).map((option) => {
        const element = document.createElement('option')
        element.value = String(option.value)
        element.textContent = option.label
        element.selected = option.value === slotMaterialSelections[slot]
        return element
    }))
}

export const slotOptions: Record<PreviewSlot, Array<{ label: string, value: number | null }>> = {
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
        { label: 'Crystal staff', value: MODEL_IDS.crystalStaff },
        { label: 'Battle bow', value: MODEL_IDS.battleBow },
    ],
}

export const slotLabels: Record<PreviewSlot, string> = {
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

export function createDefaultAtlasMaterialSettings(options = materialOptions): Record<string, GeneratedArmorMaterialParameters> {
    return Object.fromEntries(options.map((option) => [
        String(option.value),
        { ...defaultGeneratedArmorMaterialParameters },
    ]))
}

export function createDefaultLeatherAtlasMaterialSettings() {
    const settings = createDefaultAtlasMaterialSettings(leatherMaterialOptions)
    Object.assign(settings[1], {brightness: 6, hueR: 15, hueG: 2, hueB: -10})
    Object.assign(settings[2], {brightness: -12, hueR: 5})
    Object.assign(settings[3], {brightness: 7, hueR: -6, hueB: 7})
    Object.assign(settings[4], {hueR: -10, hueG: 14})
    Object.assign(settings[5], {brightness: -14, hueR: 14, hueG: -5, hueB: 3})
    return settings
}

export const plateAtlasMaterialSettings = createDefaultAtlasMaterialSettings()
export const chainAtlasMaterialSettings = createDefaultAtlasMaterialSettings()
export const leatherAtlasMaterialSettings = createDefaultLeatherAtlasMaterialSettings()
export const weaponAtlasMaterialSettings = createDefaultAtlasMaterialSettings(weaponMaterialOptions)
export function createDefaultBowAtlasMaterialSettings() {
    // RGB offsets sampled from the shipped bow atlas in tile order.
    const offsets = [[27, -13, -38], [38, -26, -38], [38, 26, -26], [-38, 0, -39], [51, 51, 51], [-39, -76, -102]]
    const settings = createDefaultAtlasMaterialSettings(bowMaterialOptions)
    bowMaterialOptions.forEach(({value, atlasTile}) => {
        const [red, green, blue] = offsets[atlasTile]
        Object.assign(settings[value], {hueR: red / 2.55, hueG: green / 2.55, hueB: blue / 2.55})
    })
    return settings
}

export const bowAtlasMaterialSettings = createDefaultBowAtlasMaterialSettings()
export const atlasMaterialSettingsByFamily: Record<MaterialFamily, Record<string, GeneratedArmorMaterialParameters>> = {
    plate: plateAtlasMaterialSettings,
    chain: chainAtlasMaterialSettings,
    leather: leatherAtlasMaterialSettings,
    weapon: weaponAtlasMaterialSettings,
    bow: bowAtlasMaterialSettings,
}
