import { WOODEN_WEAPON_MATERIAL_NAMES } from '@/babylon/item/codebook/weaponAtlasMaterials'
import { isMagicWeaponModel, magicWeaponModels } from '@/data/items/item'
import { LeatherArmorMaterials, LeatherArmorModelIds, isLeatherArmorModelId } from '@game/character/items/codebook/armorsCodebook'
import type { PreviewSlot, PreviewAnimation } from './adminUtils'

export const PREVIEW_ANIMATIONS: PreviewAnimation[] = ['idle', 'walk', 'run', 'combatIdle', 'combatIdleTwoHanded', 'slash', 'jab', 'leftSlash', 'rightSlash', 'highJab', 'slash2', 'bowAim', 'greatAxeAttack', 'oreMining', 'twoHandedSwordAttack', 'twoHandedSwordAttack2', 'death', 'getUp', 'groundSitDown', 'groundStandUp']
export const meleeAttackAnimations = new Set([
    'slash', 'jab', 'leftSlash', 'rightSlash', 'highJab', 'slash2', 'greatAxeAttack', 'twoHandedSwordAttack', 'twoHandedSwordAttack2',
])
const MODEL_IDS = {
    longsword: 10,
    broadsword: 20,
    greataxe: 155,
    halberd: 330,
    pickaxe: 150,
    handAxe: 110,
    battleAxe: 120,
    huntingSpear: 310,
    guardSpear: 340,
    bardiche: 350,
    lightMace: 210,
    warmace: 220,
    warhammer: 230,
    greatsword: 30,
    saber: 40,
    falchion: 50,
    twoHandedSword: 60,
    largeBattleAxe: 165,
    beardedHandAxe: 130,
    doubleBitHandAxe: 140,
    huntingBow: 510,
    recurveBow: 520,
    battleBow: 530,
    rangerBow: 535,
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

export const armorSlots = ['body', 'head', 'pauldrons', 'legs'] as const
export const armorSets = {
    plate: {body: MODEL_IDS.armorPlate, head: MODEL_IDS.helm, pauldrons: MODEL_IDS.pauldronsPlate, legs: MODEL_IDS.legsPlate},
    chain: {body: MODEL_IDS.chainMail, head: MODEL_IDS.chainCoif, pauldrons: MODEL_IDS.chainPauldrons, legs: MODEL_IDS.chainGreaves},
    leather: {body: MODEL_IDS.leatherTorso, head: MODEL_IDS.leatherHelmet, pauldrons: MODEL_IDS.leatherPauldron, legs: MODEL_IDS.leatherLeg},
    none: {body: null, head: null, pauldrons: null, legs: null},
}
export const defaultSlotSelections: Record<PreviewSlot, number | null> = {
    ...armorSets.plate,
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

const materialOptions: Array<{ label: string, value: number }> = [
    { label: 'Steel', value: 1 },
    { label: 'Agapyte', value: 3 },
    { label: 'Astracyte', value: 2 },
    { label: 'Gold', value: 4 },
    { label: 'Blood stone', value: 5 },
    { label: 'Dark stone', value: 6 },
    { label: 'Mythril', value: 8 },
]

const leatherMaterialOptions = LeatherArmorMaterials
    .map(material => ({
        label: material.name.split('-')
            .map(word => word[0].toUpperCase() + word.slice(1)).join(' '),
        value: material.id,
    }))

const weaponMaterialOptions: Array<{ label: string, value: number }> = [
    { label: 'Steel', value: 1 },
    { label: 'Pyroxide', value: 2 },
    { label: 'Geonite', value: 3 },
    { label: 'Mythril', value: 4 },
    { label: 'Chaotite', value: 5 },
    { label: 'Silver', value: 7 },
]

const woodenWeaponMaterialOptions = WOODEN_WEAPON_MATERIAL_NAMES.map((label, index) => ({
    label, value: index + 1,
}))

export function getMaterialOptionsForSlot(slot: PreviewSlot, modelId = slotSelections[slot]) {
    if (isLeatherArmorModelId(modelId)) return leatherMaterialOptions
    if (slot !== 'weapon') return materialOptions
    return (modelId != null && isMagicWeaponModel(modelId)) || modelId === MODEL_IDS.huntingBow ||
        modelId === MODEL_IDS.recurveBow || modelId === MODEL_IDS.battleBow || modelId === MODEL_IDS.rangerBow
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
        { label: 'Bez nohavic', value: null },
        { label: 'Plátové nohavice', value: MODEL_IDS.legsPlate },
        { label: 'Kroužkové nohavice', value: MODEL_IDS.chainGreaves },
        { label: 'Kožené nohavice', value: MODEL_IDS.leatherLeg },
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
        { label: 'Saber', value: MODEL_IDS.saber },
        { label: 'Falchion', value: MODEL_IDS.falchion },
        { label: 'Two-Handed Sword', value: MODEL_IDS.twoHandedSword },
        { label: 'Large battle axe', value: MODEL_IDS.largeBattleAxe },
        { label: 'Bearded Hand Axe', value: MODEL_IDS.beardedHandAxe },
        { label: 'Double-Bit Hand Axe', value: MODEL_IDS.doubleBitHandAxe },
        { label: 'Hunting spear', value: MODEL_IDS.huntingSpear },
        { label: 'Guard Spear', value: MODEL_IDS.guardSpear },
        { label: 'Bardiche', value: MODEL_IDS.bardiche },
        { label: 'Hunting bow', value: MODEL_IDS.huntingBow },
        { label: 'Recurve bow', value: MODEL_IDS.recurveBow },
        { label: 'Battle bow', value: MODEL_IDS.battleBow },
        { label: 'Ranger Bow', value: MODEL_IDS.rangerBow },
        ...magicWeaponModels.map(({label, modelId}) => ({label, value: modelId})),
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
