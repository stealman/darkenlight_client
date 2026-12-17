import {getItemRarity, type Item} from '@/data/items/item'
import type {ItemTO} from '@/network/messageIfs'
import {getLocale, t} from '@/i18n'
import {getResourceDescription} from '@/data/items/resourceDescriptions'
import {getMealBonusRows, mealBonusKeys} from '@/data/items/mealBonuses'
import {ELEMENTAL_RESISTANCE_KEYS} from '@game/game/mechanics/constants'
import {clumsinessPrecisionPenalty, type EnchantmentKind} from '@game/character/items/enchantments'
import {WAND_CASTING_SPEED_BONUS} from '@game/game/spells/spellTiming'

type ItemTooltipSource = Item | ItemTO

const getAttribute = (item: ItemTooltipSource, key: string) => (item.atts as any)?.[key] ?? item.atts?.get?.(key) ?? null
const getItemType = (item: ItemTooltipSource) => (item as Item).cbType ?? (item as ItemTO).tp
const getWeaponCategory = (item: ItemTooltipSource) => (item as Item).weaponCategory ?? (item as ItemTO).wCat ?? null
const getArmorCategory = (item: ItemTooltipSource) => (item as Item).armorCategory ?? (item as ItemTO).aCat ?? null
const getWeaponDamageTypes = (item: ItemTooltipSource) => (item as Item).damageTypes ?? (item as ItemTO).dmgTypes ?? []
const weaponCategoryLabels: Record<string, string> = {SWORD: 'skills.weapons.swords', AXE: 'skills.weapons.axes', MACE: 'skills.weapons.maces', POLEARM: 'skills.weapons.polearms', BOW: 'skills.weapons.bows', WAND: 'skills.weapons.wands', STAFF: 'skills.weapons.staves'}
const armorCategoryLabels: Record<string, string> = {PLATE: 'skills.armor.plateArmor', CHAIN: 'skills.armor.chainArmor', LEATHER: 'skills.armor.leatherArmor', SHIELD: 'skills.armor.shields'}
const flatEnchantments = new Set(['precision', 'defense', 'reinforced', 'vitality', 'manaReserve', 'guarding', 'bracing'])
const reductionEnchantments = new Set(['skillCooldown', 'weaponDurability'])
const enchantmentColors: Record<EnchantmentKind, string> = {
    fireDamage: '--ui-accent-red',
    iceDamage: '--ui-item-quality-prefix',
    lightningDamage: '--gui-gold',
    poisonDamage: '--ui-success',
    fireResistance: '--ui-accent-red',
    iceResistance: '--ui-item-quality-prefix',
    lightningResistance: '--gui-gold',
    poisonResistance: '--ui-success',
    piercing: '--ui-accent-red',
    precision: '--gui-gold',
    defense: '--ui-accent-blue',
    perfectHitDamage: '--gui-gold',
    flanking: '--ui-accent-purple',
    lifeDrain: '--ui-danger',
    poisonOnHit: '--ui-success',
    bleeding: '--ui-danger',
    clumsiness: '--ui-accent-purple',
    skillCooldown: '--ui-accent-purple',
    weaponDurability: '--ui-base',
    highGround: '--gui-gold',
    reinforced: '--ui-base',
    vitality: '--ui-accent-red',
    manaReserve: '--ui-item-quality-prefix',
    healthRegeneration: '--ui-accent-red',
    staminaRegeneration: '--ui-durability-danger',
    manaRegeneration: '--ui-item-quality-prefix',
    incomingHealing: '--ui-success',
    guarding: '--ui-accent-blue',
    bracing: '--ui-accent-blue',
    tenacity: '--ui-base',
    awareness: '--ui-accent-purple',
}

function getItemBonusRows(item: ItemTooltipSource, itemType: string) {
    const locale = getLocale()
    const number = new Intl.NumberFormat(locale, {maximumFractionDigits: 1, signDisplay: 'always'})
    const percent = locale === 'cs' ? '\u00a0%' : '%'
    const rows: {kind: string, label: string, value: string, color: string}[] = []

    const addEnchantment = (kind: EnchantmentKind, amount: number) => {
        if (!Number.isFinite(amount) || amount === 0) return
        let value = number.format(reductionEnchantments.has(kind) ? -amount : amount)
        if (kind === 'clumsiness') {
            value = t('items.enchantments.clumsinessValue', {
                speed: number.format(-amount) + percent,
                precision: number.format(-clumsinessPrecisionPenalty(amount)),
            })
        } else if (kind === 'vitality' || kind === 'manaReserve') {
            value += kind === 'vitality' ? '\u00a0HP' : '\u00a0MP'
        } else if (!flatEnchantments.has(kind)) {
            value += percent
        }
        rows.push({kind, label: t(`items.enchantments.${kind}`), value, color: enchantmentColors[kind]})
    }

    if (itemType === 'W') {
        const magicAttack = Number(getAttribute(item, 'matk'))
        if (magicAttack > 0) {
            rows.push({kind: 'matk', label: t('character.magicAttack'), value: number.format(magicAttack), color: '--ui-item-special-stat'})
        }
        if (getWeaponCategory(item) === 'WAND') {
            rows.push({kind: 'castingSpeed', label: t('character.castingSpeed'), value: number.format(WAND_CASTING_SPEED_BONUS) + percent, color: '--ui-item-special-stat'})
        }
        for (const [attribute, label] of [['undeadDamageBonusPercent', 'undeadDamageBonus'], ['animalPrecisionBonusPercent', 'animalPrecisionBonusPercent']]) {
            const amount = Number(getAttribute(item, attribute))
            if (Number.isFinite(amount) && amount !== 0) {
                rows.push({kind: attribute, label: t(`inventory.${label}`), value: number.format(amount) + percent, color: '--ui-item-special-stat'})
            }
        }
        const damageElement = getAttribute(item, 'elementalDamageElement')
        const element = ELEMENTAL_RESISTANCE_KEYS.find(element => element === damageElement)
        if (element) addEnchantment(`${element}Damage`, Number(getAttribute(item, 'elementalDamagePercent')))
    }
    const attributes = item.atts instanceof Map ? item.atts : Object.entries(item.atts ?? {})
    for (const [key, value] of attributes) {
        if (!key.startsWith('enchant_')) continue
        const kind = key.slice('enchant_'.length) as EnchantmentKind
        if (Object.prototype.hasOwnProperty.call(enchantmentColors, kind)) addEnchantment(kind, Number(value))
    }
    for (const element of ELEMENTAL_RESISTANCE_KEYS) {
        addEnchantment(`${element}Resistance`, Number(getAttribute(item, `${element}Resistance`)))
    }
    return rows
}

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
    rarity: getItemRarity(item.atts) ?? null,
    openEnchantSlots: Number(getAttribute(item, 'openEnchantSlots') ?? 0),
    bonusRows: getItemBonusRows(item, itemType),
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
    weaponPrecision: itemType === 'W' ? getAttribute(item, 'precision') ?? 0 : null,
    weaponDefense: itemType === 'W' ? getAttribute(item, 'defense') ?? 0 : null,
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
