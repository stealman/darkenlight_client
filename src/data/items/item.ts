import type { ItemTO } from '@/network/messageIfs'
import { ConsumablesCodebook } from './consumablesCodebook'
import { t } from '@/i18n'
import { LeatherArmorModelIds } from '@game/character/items/codebook/armorsCodebook'
import { paleWeaponModels } from '@game/world/equipmentDecorations'
import type {EnchantmentKind, EquipmentRarity} from '@game/character/items/enchantments'
import { strongestWeaponEffect, type WeaponEffect } from './weaponEffect'

const itemTypeLocalizationSections: Record<string, string> = {
    W: 'weapons',
    A: 'armors',
    J: 'jewels',
    T: 'trinkets',
    R: 'resources',
}

export function getLocalizedItemName(itemType: string, name: string): string {
    const section = itemTypeLocalizationSections[itemType]
    if (section) {
        const key = `items.${section}.${name}`
        const localized = t(key)
        if (localized !== key) return localized
    }
    return t(name)
}

export function getItemRarity(attributes: Map<string, number | string> | Record<string, number | string> | undefined): EquipmentRarity | undefined {
    const rarity = attributes instanceof Map ? attributes.get('rarity') : attributes?.rarity
    return rarity === 'green' || rarity === 'blue' ? rarity : undefined
}

export function getOpenEnchantSlots(attributes?: Map<string, number | string> | Record<string, number | string>): number {
    const count = Number(attributes instanceof Map ? attributes.get('openEnchantSlots') : attributes?.openEnchantSlots)
    return Number.isSafeInteger(count) && count > 0 ? count : 0
}

export function getCustomEnchantments(attributes?: Map<string, number | string> | Record<string, number | string>): EnchantmentKind[] {
    const kinds = attributes instanceof Map ? attributes.get('customEnchantments') : attributes?.customEnchantments
    return typeof kinds === 'string' && kinds ? kinds.split(',') as EnchantmentKind[] : []
}

export function isStackableItemType(type: string): boolean {
    return type === 'R'
}

export class Item {
    id: number
    cbId: number
    cbType: string
    modelId: number
    materialId: number | null = null
    nameKey: string | null = null
    imgUrl: string | null = null
    slotInfo: EquipSlotModel | null
    weaponCategory: string | null = null
    armorCategory: string | null = null
    handsRequired: number | null = null
    weaponTags: string[] = []
    damageTypes: string[] = []

    atts: Map<string, number | string> = new Map()
    readonly weaponEffect?: WeaponEffect

    constructor(id: number, cbId: number, cbType: string, modelId: number, matId: number, name: string | null, imgUrl: string, atts: Map<string, number | string>,
                weaponCategory: string | null = null, handsRequired: number | null = null, weaponTags: string[] = [], damageTypes: string[] = [], slot: string | null = null,
                armorCategory: string | null = null) {
        this.id = id
        this.cbType = cbType
        this.cbId = cbId
        this.modelId = modelId
        this.materialId = matId
        this.nameKey = name
        this.imgUrl = imgUrl ? "images/items/" + imgUrl + ".png" : null
        const clientSlot = slot === 'ring' ? 'L_RING' : slot === 'necklace' ? 'NECKLACE' : slot === 'trinket' ? 'TRINKET' : slot
        this.slotInfo = EquipSlotModelsCb.getById(modelId) || (clientSlot ? new EquipSlotModel(modelId, clientSlot, null) : null)
        this.atts = atts
        if (cbType === 'W' && atts) this.weaponEffect = strongestWeaponEffect(atts)
        this.weaponCategory = weaponCategory
        this.armorCategory = armorCategory
        this.handsRequired = handsRequired
        this.weaponTags = weaponTags
        this.damageTypes = damageTypes
        if (!this.slotInfo && (cbType === 'W' || cbType === 'A')) {
            throw new Error(`EquipSlotInfo not found for modelId: ${modelId}`)
        }
    }

    get name(): string | null {
        if (!this.nameKey) {
            return null
        }

        return this.withQualityPrefix(getLocalizedItemName(this.cbType, this.nameKey))
    }

    get rarity(): EquipmentRarity | undefined {
        return getItemRarity(this.atts)
    }

    get openEnchantSlots(): number {
        return getOpenEnchantSlots(this.atts)
    }

    get customEnchantments(): EnchantmentKind[] {
        return getCustomEnchantments(this.atts)
    }

    get essenceValue(): number {
        return this.enchantmentValue('essenceValue')
    }

    private enchantmentValue(key: string): number {
        const attributes = this.atts as Map<string, number | string> | Record<string, number | string>
        return Number((attributes instanceof Map ? attributes.get(key) : attributes?.[key]) ?? 0)
    }

    get skillCooldownReduction(): number {
        return this.enchantmentValue('enchant_skillCooldown')
    }

    get manaEfficiency(): number {
        return this.enchantmentValue('enchant_manaEfficiency')
    }

    private withQualityPrefix(name: string): string {
        if (this.cbType !== 'W' && this.cbType !== 'A') return name
        const attributes = this.atts as Map<string, number | string> | Record<string, number | string>
        const quality = Number((attributes instanceof Map ? attributes.get('qual') : attributes?.qual) ?? 0)
        if (!Number.isFinite(quality) || quality < 90) return name
        const tier = quality >= 98 ? 'perfect' : quality >= 95 ? 'superior' : 'fine'
        let gender = 'masculine'
        if (this.cbType === 'W') {
            if (this.weaponCategory === WeaponCategories.WAND || this.weaponCategory === WeaponCategories.STAFF ||
                (this.nameKey?.endsWith('axe') && !this.nameKey.endsWith('pickaxe')) || this.nameKey?.endsWith('halberd') ||
                this.nameKey?.endsWith('-saber') || this.nameKey?.endsWith('-bardiche')) gender = 'feminine'
            else if (this.nameKey?.endsWith('spear') || this.nameKey?.endsWith('warhammer')) gender = 'neuter'
        } else {
            if (this.nameKey?.endsWith('greaves') || this.nameKey?.endsWith('pauldrons')) gender = 'plural'
            else if (this.armorCategory !== 'SHIELD') gender = 'feminine'
        }
        return `${t(`items.qualityPrefixes.${tier}.${gender}`)} ${name}`
    }

    static fromData(data: ItemTO): Item {
        return new Item(data.id, data.cb, data.tp, data.mId, data.matId, data.name || null, data.img, data.atts,
            data.wCat || null, data.hReq || null, data.tags || [], data.dmgTypes || [], data.slot || null, data.aCat || null)
    }

    is3DModel(): boolean {
        return this.modelId > 0
    }

    isEquippable(): this is this & {slotInfo: EquipSlotModel} {
        return this.slotInfo !== null
    }

    isStackable(): boolean {
        return isStackableItemType(this.cbType)
    }

    isConsumable(): boolean {
        return ConsumablesCodebook.isItemConsumable(this)
    }

    hasWeaponTag(tag: string): boolean {
        return this.weaponCategory === tag || this.weaponTags.includes(tag)
    }

    isTwoHanded(): boolean {
        return this.handsRequired === 2
    }
}

export class EquipSlotModel {
    modelId: number = 0
    slot: string
    weaponType: string | null

    constructor(modelId: number, slot: string, weaponType: string | null) {
        this.modelId = modelId
        this.slot = slot
        this.weaponType = weaponType
    }

}

export const EquipItemSlots = {
    R_HAND: "R_HAND",
    L_HAND: "L_HAND",
    HEAD: "HEAD",
    BODY: "BODY",
    PAULDRONS: "PAULDRONS",
    LEGS: "LEGS",
}

export const WeaponTypes = {
    SWORD: "SWORD",
    MACE: "MACE",
    AXE: "AXE",
    PICKAXE: "PICKAXE",
    POLEARM: "POLEARM",
    TWO_HANDED_POLEARM: "TWO_HANDED_POLEARM",
    TWO_HANDED_MACE: "TWO_HANDED_MACE",
    TWO_HANDED_SWORD: "TWO_HANDED_SWORD",
    BOW: "BOW",
    WAND: "WAND",
}

export const WeaponCategories = {
    SWORD: "SWORD",
    AXE: "AXE",
    MACE: "MACE",
    POLEARM: "POLEARM",
    BOW: "BOW",
    WAND: "WAND",
    STAFF: "STAFF",
}

export const WeaponTags = {
    PICKAXE: "PICKAXE",
    MINING_TOOL: "MINING_TOOL",
    GREAT_AXE: "GREAT_AXE",
    WOODCUTTING_TOOL: "WOODCUTTING_TOOL",
}

function magicWeaponSlot(modelId: number, school: string, category: string) {
    const type = category === WeaponCategories.WAND ? WeaponTypes.WAND : WeaponTypes.TWO_HANDED_POLEARM
    return Object.assign(new EquipSlotModel(modelId, EquipItemSlots.R_HAND, type), {school, category})
}

const MagicWeaponSlots = {
    WATERWAND: magicWeaponSlot(540, 'Water', WeaponCategories.WAND),
    WATERSTAFF: magicWeaponSlot(541, 'Water', WeaponCategories.STAFF),
    FIREWAND: magicWeaponSlot(542, 'Fire', WeaponCategories.WAND),
    FIRESTAFF: magicWeaponSlot(543, 'Fire', WeaponCategories.STAFF),
    AIRWAND: magicWeaponSlot(544, 'Air', WeaponCategories.WAND),
    AIRSTAFF: magicWeaponSlot(545, 'Air', WeaponCategories.STAFF),
    NATUREWAND: magicWeaponSlot(546, 'Nature', WeaponCategories.WAND),
    NATURESTAFF: magicWeaponSlot(547, 'Nature', WeaponCategories.STAFF),
    ARCANEWAND: magicWeaponSlot(548, 'Arcane', WeaponCategories.WAND),
    ARCANESTAFF: magicWeaponSlot(549, 'Arcane', WeaponCategories.STAFF),
}

export const magicWeaponModels = Object.entries(MagicWeaponSlots).map(([key, slot]) => ({
    key: key as keyof typeof MagicWeaponSlots,
    modelId: slot.modelId,
    category: slot.category,
    label: slot.school + (slot.category === WeaponCategories.WAND ? ' wand' : ' staff'),
}))

const magicWeaponIds = new Set(magicWeaponModels.map(model => model.modelId))
export const isMagicWeaponModel = (modelId: number) => magicWeaponIds.has(modelId)

export const EquipSlotModelsCb = {
    LONGSWORD: new EquipSlotModel(10, EquipItemSlots.R_HAND, WeaponTypes.SWORD),
    BROADSWORD: new EquipSlotModel(20, EquipItemSlots.R_HAND, WeaponTypes.SWORD),
    GREATSWORD: new EquipSlotModel(30, EquipItemSlots.R_HAND, WeaponTypes.TWO_HANDED_SWORD),
    SABER: new EquipSlotModel(40, EquipItemSlots.R_HAND, WeaponTypes.SWORD),
    FALCHION: new EquipSlotModel(50, EquipItemSlots.R_HAND, WeaponTypes.SWORD),
    TWO_HANDED_SWORD: new EquipSlotModel(60, EquipItemSlots.R_HAND, WeaponTypes.TWO_HANDED_SWORD),

    HAND_AXE: new EquipSlotModel(110, EquipItemSlots.R_HAND, WeaponTypes.AXE),
    BATTLE_AXE: new EquipSlotModel(120, EquipItemSlots.R_HAND, WeaponTypes.AXE),
    GREATAXE: new EquipSlotModel(155, EquipItemSlots.R_HAND, WeaponTypes.SWORD),
    LARGE_BATTLE_AXE: new EquipSlotModel(165, EquipItemSlots.R_HAND, WeaponTypes.AXE),
    BEARDED_HAND_AXE: new EquipSlotModel(130, EquipItemSlots.R_HAND, WeaponTypes.AXE),
    DOUBLE_BIT_HAND_AXE: new EquipSlotModel(140, EquipItemSlots.R_HAND, WeaponTypes.AXE),

    PICKAXE: new EquipSlotModel(150, EquipItemSlots.R_HAND, WeaponTypes.PICKAXE),
    LIGHT_MACE: new EquipSlotModel(210, EquipItemSlots.R_HAND, WeaponTypes.MACE),
    WARMACE: new EquipSlotModel(220, EquipItemSlots.R_HAND, WeaponTypes.MACE),
    WARHAMMER: new EquipSlotModel(230, EquipItemSlots.R_HAND, WeaponTypes.TWO_HANDED_MACE),

    HUNTING_SPEAR: new EquipSlotModel(310, EquipItemSlots.R_HAND, WeaponTypes.POLEARM),
    HALBERD: new EquipSlotModel(330, EquipItemSlots.R_HAND, WeaponTypes.TWO_HANDED_POLEARM),
    GUARD_SPEAR: new EquipSlotModel(340, EquipItemSlots.R_HAND, WeaponTypes.POLEARM),
    BARDICHE: new EquipSlotModel(350, EquipItemSlots.R_HAND, WeaponTypes.TWO_HANDED_POLEARM),

    HUNTINGBOW: new EquipSlotModel(510, EquipItemSlots.R_HAND, WeaponTypes.BOW),
    RECURVE_BOW: new EquipSlotModel(520, EquipItemSlots.R_HAND, WeaponTypes.BOW),
    BATTLEBOW: new EquipSlotModel(530, EquipItemSlots.R_HAND, WeaponTypes.BOW),
    RANGER_BOW: new EquipSlotModel(535, EquipItemSlots.R_HAND, WeaponTypes.BOW),
    ...MagicWeaponSlots,

    PRIMITIVE_SPEAR: new EquipSlotModel(550, EquipItemSlots.R_HAND, WeaponTypes.POLEARM),
    PRIMITIVE_SWORD: new EquipSlotModel(551, EquipItemSlots.R_HAND, WeaponTypes.SWORD),
    PRIMITIVE_AXE: new EquipSlotModel(552, EquipItemSlots.R_HAND, WeaponTypes.AXE),
    PRIMITIVE_MACE: new EquipSlotModel(553, EquipItemSlots.R_HAND, WeaponTypes.MACE),
    PRIMITIVE_BOW: new EquipSlotModel(554, EquipItemSlots.R_HAND, WeaponTypes.BOW),

    PALE_SWORD: new EquipSlotModel(paleWeaponModels.sword, EquipItemSlots.R_HAND, WeaponTypes.SWORD),
    PALE_AXE: new EquipSlotModel(paleWeaponModels.axe, EquipItemSlots.R_HAND, WeaponTypes.AXE),
    PALE_SPEAR: new EquipSlotModel(paleWeaponModels.spear, EquipItemSlots.R_HAND, WeaponTypes.POLEARM),
    PALE_GREATSWORD: new EquipSlotModel(paleWeaponModels.greatsword, EquipItemSlots.R_HAND, WeaponTypes.TWO_HANDED_SWORD),
    PALE_RECURVE: new EquipSlotModel(564, EquipItemSlots.R_HAND, WeaponTypes.BOW),
    PALE_LONGBOW: new EquipSlotModel(565, EquipItemSlots.R_HAND, WeaponTypes.BOW),
    PALE_LANTERN_STAFF: new EquipSlotModel(566, EquipItemSlots.R_HAND, WeaponTypes.TWO_HANDED_POLEARM),
    PALE_CRYSTAL_STAFF: new EquipSlotModel(567, EquipItemSlots.R_HAND, WeaponTypes.TWO_HANDED_POLEARM),

    ARMOR_PLATE: new EquipSlotModel(1000, EquipItemSlots.BODY, null),

    HELM: new EquipSlotModel(1100, EquipItemSlots.HEAD, null),

    PAULDRONS_PLATE: new EquipSlotModel(1200, EquipItemSlots.PAULDRONS, null),

    LEGS_PLATE: new EquipSlotModel(1300, EquipItemSlots.LEGS, null),

    SHIELD: new EquipSlotModel(1400, EquipItemSlots.L_HAND, null),
    PRIMITIVE_SHIELD: new EquipSlotModel(1401, EquipItemSlots.L_HAND, null),
    PALE_SHIELD: new EquipSlotModel(1402, EquipItemSlots.L_HAND, null),

    CHAIN_MAIL: new EquipSlotModel(2000, EquipItemSlots.BODY, null),

    CHAIN_COIF: new EquipSlotModel(2100, EquipItemSlots.HEAD, null),

    CHAIN_PAULDRONS: new EquipSlotModel(2200, EquipItemSlots.PAULDRONS, null),

    CHAIN_GREAVES: new EquipSlotModel(2300, EquipItemSlots.LEGS, null),

    LEATHER_ARMOR: new EquipSlotModel(LeatherArmorModelIds.body, EquipItemSlots.BODY, null),

    LEATHER_HELMET: new EquipSlotModel(LeatherArmorModelIds.head, EquipItemSlots.HEAD, null),

    LEATHER_PAULDRONS: new EquipSlotModel(LeatherArmorModelIds.arms, EquipItemSlots.PAULDRONS, null),

    LEATHER_GREAVES: new EquipSlotModel(LeatherArmorModelIds.legs, EquipItemSlots.LEGS, null),

    getById(id: number): EquipSlotModel | null {
        for (const key in this) {
            const slotInfo = (this as any)[key]
            if (slotInfo instanceof EquipSlotModel && slotInfo.modelId === id) {
                return slotInfo
            }
        }
        return null
    }
}
