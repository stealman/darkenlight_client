import type {Item} from '@/data/items/item'
import type {ItemTO} from '@/network/messageIfs'
import {t} from '@/i18n'
import {getResourceDescription} from '@/data/items/resourceDescriptions'
import {getMealBonusRows, mealBonusKeys} from '@/data/items/mealBonuses'
import {ELEMENTAL_RESISTANCE_KEYS} from '@game/game/mechanics/constants'

type ItemTooltipSource = Item | ItemTO

const getAttribute = (item: ItemTooltipSource, key: string) => (item.atts as any)?.[key] ?? item.atts?.get?.(key) ?? null
const getItemType = (item: ItemTooltipSource) => (item as Item).cbType ?? (item as ItemTO).tp
const getWeaponCategory = (item: ItemTooltipSource) => (item as Item).weaponCategory ?? (item as ItemTO).wCat ?? null
const getArmorCategory = (item: ItemTooltipSource) => (item as Item).armorCategory ?? (item as ItemTO).aCat ?? null
const getWeaponDamageTypes = (item: ItemTooltipSource) => (item as Item).damageTypes ?? (item as ItemTO).dmgTypes ?? []
const weaponCategoryLabels: Record<string, string> = {SWORD: 'skills.weapons.swords', AXE: 'skills.weapons.axes', MACE: 'skills.weapons.maces', POLEARM: 'skills.weapons.polearms', BOW: 'skills.weapons.bows', WAND: 'skills.weapons.stavesAndWands'}
const armorCategoryLabels: Record<string, string> = {PLATE: 'skills.armor.plateArmor', CHAIN: 'skills.armor.chainArmor', LEATHER: 'skills.armor.leatherArmor', SHIELD: 'skills.armor.shields'}

export type ItemDurabilityStatus = 'worn' | 'warning' | 'danger' | 'critical'

export const getWeaponCategoryLabel = (category: string | null | undefined): string | null => {
    if (!category) {
        return null
    }

    return t(weaponCategoryLabels[category] ?? category)
}

export const getArmorCategoryLabel = (category: string | null | undefined): string | null => {
    if (!category) {
        return null
    }

    return t(armorCategoryLabels[category] ?? category)
}

export const formatWeaponAttack = (value: number | string | null | undefined): number | null => {
    if (value == null) return null
    const damage = Number(value)
    return Number.isFinite(damage) ? Math.round(damage * 2) / 2 : null
}

export const getItemTooltipData = (item: ItemTooltipSource) => {
    const itemType = getItemType(item)
    const cbId = (item as Item).cbId ?? (item as ItemTO).cb

    return {
    name: item.name || t('inventory.unknownItem'),
    description: itemType === 'R' && getAttribute(item, 'meal_duration')
        ? t('affects.mealDescription')
        : itemType === 'R' ? getResourceDescription(cbId) : null,
    mealRows: itemType === 'R' ? getMealBonusRows({
        duration: Number(getAttribute(item, 'meal_duration')),
        ...Object.fromEntries(mealBonusKeys.map(key => [key, Number(getAttribute(item, `meal_${key}`))])),
    }) : [],
    id: item.id ?? null,
    cbId: cbId ?? null,
    quality: getAttribute(item, 'qual'),
    durability: getAttribute(item, 'dur'),
    durabilityMax: getAttribute(item, 'durM'),
    quantity: getAttribute(item, 'qty'),
    weaponCategory: itemType === 'W' ? getWeaponCategory(item) : null,
    armorCategory: itemType === 'A' ? getArmorCategory(item) : null,
    weaponAttack: itemType === 'W' ? formatWeaponAttack(getAttribute(item, 'patk')) : null,
    weaponDamageTypes: itemType === 'W' ? getWeaponDamageTypes(item) : [],
    weaponSpeed: itemType === 'W' ? getAttribute(item, 'speed') : null,
    weaponRange: itemType === 'W' ? getAttribute(item, 'range') : null,
    weaponUndeadDamageBonusPercent: itemType === 'W' ? getAttribute(item, 'undeadDamageBonusPercent') ?? 0 : null,
    weaponAnimalPrecisionBonusPercent: itemType === 'W' ? getAttribute(item, 'animalPrecisionBonusPercent') ?? 0 : null,
    weaponPrecision: itemType === 'W' ? getAttribute(item, 'precision') ?? 0 : null,
    weaponDefense: itemType === 'W' ? getAttribute(item, 'defense') ?? 0 : null,
    weaponElementalDamage: itemType === 'W' ? getAttribute(item, 'elementalDamagePercent') : null,
    weaponElementalDamageElement: itemType === 'W' ? getAttribute(item, 'elementalDamageElement') : null,
    resistances: ELEMENTAL_RESISTANCE_KEYS.flatMap(element => {
        const value = Number(getAttribute(item, `${element}Resistance`))
        return value ? [{element, value}] : []
    }),
    armorStats: itemType === 'A' ? {
        pdef: getAttribute(item, 'pdef') ?? 0,
        precision: getAttribute(item, 'precision') ?? 0,
        defense: getAttribute(item, 'defense') ?? 0,
        str: getAttribute(item, 'str') ?? 0,
        agi: getAttribute(item, 'agi') ?? 0,
        int: getAttribute(item, 'int') ?? 0,
        wis: getAttribute(item, 'wis') ?? 0,
        maxHp: getAttribute(item, 'maxHp') ?? 0,
        arcaneInterference: getAttribute(item, 'arcaneInterference') ?? 0,
    } : null,
    }
}

export const getItemImage = (item: Item | null | undefined) => {
    if (!item?.imgUrl) {
        return '/images/icons/buttons/btn_backpack.png'
    }
    return item.imgUrl.startsWith('/') ? item.imgUrl : `/${item.imgUrl}`
}

export const getItemStackCount = (item: Item | null | undefined): number | null => {
    if (!item?.isStackable?.()) {
        return null
    }
    const quantity = Number(getAttribute(item, 'qty'))
    return Number.isFinite(quantity) && quantity > 0 ? quantity : null
}

export const getItemDurabilityStatus = (item: Item | null | undefined): ItemDurabilityStatus | null => {
    if (!item || (item.cbType !== 'W' && item.cbType !== 'A')) {
        return null
    }

    const durability = Number(getAttribute(item, 'dur'))
    const maxDurability = Number(getAttribute(item, 'durM'))
    if (!Number.isFinite(durability) || !Number.isFinite(maxDurability) || maxDurability <= 0 || durability >= maxDurability) {
        return null
    }

    if (durability < 5) return 'critical'
    if (durability < 15) return 'danger'
    if (durability < 25) return 'warning'
    return 'worn'
}

export const getItemDurabilityPercent = (item: Item | null | undefined): number | null => {
    if (!item || (item.cbType !== 'W' && item.cbType !== 'A')) {
        return null
    }

    const durability = Number(getAttribute(item, 'dur'))
    const maxDurability = Number(getAttribute(item, 'durM'))
    if (!Number.isFinite(durability) || !Number.isFinite(maxDurability) || maxDurability <= 0 || durability >= maxDurability) {
        return null
    }

    return Math.max(4, Math.min(100, (durability / maxDurability) * 100))
}
