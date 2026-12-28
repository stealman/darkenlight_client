import {enchantmentColors} from '@/data/items/enchantmentColors'
import {gemstones} from '@game/character/items/codebook/jewelsCodebook'
import {getItemRarity, type Item} from '@/data/items/item'
import type {ItemTO, NpcVendorCatalogItem} from '@/network/messageIfs'
import {getLocale, t} from '@/i18n'
import {getResourceDescription} from '@/data/items/resourceDescriptions'
import {getMealBonusRows, mealBonusKeys} from '@/data/items/mealBonuses'
import {ELEMENTAL_RESISTANCE_KEYS, characterAutoAttackCooldown} from '@game/game/mechanics/constants'
import {clumsinessPrecisionPenalty, type EnchantmentKind} from '@game/character/items/enchantments'
import {essencePools} from '@game/character/items/essenceDrops'
import {WAND_CASTING_SPEED_BONUS} from '@game/game/spells/spellTiming'
import {isSpellWeapon} from '@game/character/items/codebook/weaponsCodebook'

type ItemTooltipSource = Item | ItemTO | NpcVendorCatalogItem

const getAttribute = (item: ItemTooltipSource, key: string) => (item.atts instanceof Map ? item.atts.get(key) : item.atts?.[key]) ?? null
const getItemType = (item: ItemTooltipSource) => (item as Item).cbType ?? (item as ItemTO).tp
const getWeaponCategory = (item: ItemTooltipSource) => (item as Item).weaponCategory ?? (item as ItemTO).wCat ?? null
const getArmorCategory = (item: ItemTooltipSource) => (item as Item).armorCategory ?? (item as ItemTO).aCat ?? null
const getWeaponDamageTypes = (item: ItemTooltipSource) => (item as Item).damageTypes ?? (item as ItemTO).dmgTypes ?? []
const weaponCategoryLabels: Record<string, string> = {SWORD: 'skills.weapons.swords', AXE: 'skills.weapons.axes', MACE: 'skills.weapons.maces', POLEARM: 'skills.weapons.polearms', BOW: 'skills.weapons.bows', WAND: 'skills.weapons.wands', STAFF: 'skills.weapons.staves'}
const armorCategoryLabels: Record<string, string> = {PLATE: 'skills.armor.plateArmor', CHAIN: 'skills.armor.chainArmor', LEATHER: 'skills.armor.leatherArmor', SHIELD: 'skills.armor.shields'}
const flatEnchantments = new Set(['precision', 'defense', 'reinforced', 'vitality', 'manaReserve', 'guarding', 'bracing', 'interferenceReduction'])
const reductionEnchantments = new Set(['skillCooldown', 'weaponDurability', 'interferenceReduction'])
const essences = new Map(Object.values(essencePools).flat().map(essence => [essence.cbId, essence]))
function formatEquipmentStat(value: number | string | null | undefined) {
    if (value == null) return null
    const stat = Number(value)
    return Number.isFinite(stat) ? stat.toLocaleString(getLocale(), {maximumFractionDigits: 1, useGrouping: false}) : null
}

export function getWeaponMagicStats(item: ItemTooltipSource) {
    const power = Number(getAttribute(item, 'matk'))
    if (!power) return []
    const stats = [{label: t('character.magicPower'), value: formatEquipmentStat(power)}]
    if (getWeaponCategory(item) === 'WAND') {
        const percent = getLocale() === 'cs' ? '\u00a0%' : '%'
        stats.push({label: t('character.magicSpeed'), value: '+' + WAND_CASTING_SPEED_BONUS + percent})
    }
    return stats
}

function formatEnchantmentValue(kind: EnchantmentKind, amount: number, maximum?: number) {
    const locale = getLocale()
    const number = new Intl.NumberFormat(locale, {maximumFractionDigits: 3, signDisplay: 'always'})
    const percent = locale === 'cs' ? '\u00a0%' : '%'
    if (kind === 'clumsiness') {
        const penalty = (slow: number) => number.format(-clumsinessPrecisionPenalty(slow))
        if (maximum != null) return `${number.format(-amount)}…${number.format(-maximum)}${percent} / ${penalty(amount)}…${penalty(maximum)}`
        return t('items.enchantments.clumsinessValue', {
            speed: number.format(-amount) + percent,
            precision: penalty(amount),
        })
    }
    const format = (value: number) => number.format(reductionEnchantments.has(kind) ? -value : value)
    const value = maximum == null ? format(amount) : t('items.essenceInterval', {min: format(amount), max: format(maximum)})
    if (kind === 'vitality') return value + '\u00a0HP'
    if (kind === 'manaReserve') return value + '\u00a0MP'
    return flatEnchantments.has(kind) ? value : value + percent
}

export function formatEnchantment(kind: EnchantmentKind, amount: number, weaponCategory?: string | null) {
    if (!Number.isFinite(amount) || amount === 0) return
    const value = formatEnchantmentValue(kind, amount)
    const label = kind === 'skillCooldown' && isSpellWeapon(weaponCategory) ? 'spellCooldown' : kind
    return {kind, label: t(`items.enchantments.${label}`), value, color: enchantmentColors[kind]}
}

export function jewelStones(item: ItemTooltipSource): number[] {
    const ids = getAttribute(item, 'stones')
    return typeof ids === 'string' && ids ? ids.split(',').map(Number) : []
}

const gemStats = {
    ruby: {stat: 'HP', color: '--ui-accent-red'},
    sapphire: {stat: 'MP', color: '--ui-item-quality-prefix'},
    emerald: {stat: 'ST', color: '--ui-success'},
}

function getJewelStats(item: ItemTooltipSource, itemType: string, cbId: number) {
    const jewelry = itemType === 'J'
    if (!jewelry && (itemType !== 'R' || !gemstones.has(cbId))) return null

    const percent = getLocale() === 'cs' ? '\u00a0%' : '%'
    const ids = jewelry ? jewelStones(item) : [cbId]
    return {
        defense: jewelry ? getAttribute(item, 'mdef') : null,
        stones: ids.map(id => {
            const gem = gemstones.get(id)
            if (!gem) return {label: gemName(id), bonus: null}
            const {stat, color} = gemStats[gem.kind]
            return {
                label: gemName(id),
                bonus: {color, flat: `+${gem.size * 2} ${stat}`, percent: `+${gem.size}${percent} ${stat}`},
            }
        }),
    }
}

export function gemName(id: number) {
    const gem = gemstones.get(id)
    return gem ? t('items.resources.' + gem.name) : t('items.jewelry.empty')
}

export function getItemBonusRows(item: ItemTooltipSource, itemType: string) {
    const locale = getLocale()
    const number = new Intl.NumberFormat(locale, {maximumFractionDigits: 1, signDisplay: 'always'})
    const percent = locale === 'cs' ? '\u00a0%' : '%'
    const rows: {kind: string, label: string, value: string, color: string}[] = []

    const addEnchantment = (kind: EnchantmentKind, amount: number) => {
        const row = formatEnchantment(kind, amount, getWeaponCategory(item))
        if (row) rows.push(row)
    }

    if (itemType === 'W') {
        const school = getAttribute(item, 'magicPowerSchool')
        const bonus = Number(getAttribute(item, 'magicPowerBonusPercent'))
        const magicElement = ELEMENTAL_RESISTANCE_KEYS.find(key => key === school)
        if (magicElement && bonus > 0) {
            rows.push({kind: 'magicPowerBonus', label: t(`character.schoolPower.${magicElement}`), value: number.format(bonus) + percent,
                color: enchantmentColors[`${magicElement}Damage`]})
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
    const essence = getAttribute(item, 'essenceKind') as EnchantmentKind | null
    if (essence && Object.prototype.hasOwnProperty.call(enchantmentColors, essence)) {
        addEnchantment(essence, Number(getAttribute(item, 'essenceValue')))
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

export const getItemTooltipData = (item: ItemTooltipSource) => {
    const itemType = getItemType(item)
    const cbId = (item as Item).cbId ?? (item as ItemTO).cb
    const essenceKind = itemType === 'R' && getAttribute(item, 'essenceKind')
    const essence = essenceKind ? essences.get(cbId) : undefined
    const weaponSpeed = itemType === 'W' ? getAttribute(item, 'speed') : null

    return {
    name: item.name || t('inventory.unknownItem'),
    rarity: getItemRarity(item.atts) ?? null,
    jewelStats: getJewelStats(item, itemType, cbId),
    bonusRows: getItemBonusRows(item, itemType),
    essenceRange: essence && essence.kind === essenceKind
        ? {label: t('items.essenceRange'), value: formatEnchantmentValue(essence.kind, ...essence.range)}
        : null,
    description: essenceKind ? t(`items.essenceDescriptions.${essenceKind}`)
        : itemType === 'R' && getAttribute(item, 'meal_duration')
        ? t('affects.mealDescription')
        : itemType === 'R' ? getResourceDescription(cbId) : null,
    mealRows: itemType === 'R' ? getMealBonusRows({
        duration: Number(getAttribute(item, 'meal_duration')),
        ...Object.fromEntries(mealBonusKeys.map(key => [key, Number(getAttribute(item, `meal_${key}`))])),
    }) : [],
    id: 'id' in item ? item.id : null,
    cbId: cbId ?? null,
    quality: getAttribute(item, 'qual'),
    durability: getAttribute(item, 'dur'),
    durabilityMax: getAttribute(item, 'durM'),
    quantity: getAttribute(item, 'qty'),
    weaponCategory: itemType === 'W' ? getWeaponCategory(item) : null,
    armorCategory: itemType === 'A' ? getArmorCategory(item) : null,
    weaponMagicStats: itemType === 'W' ? getWeaponMagicStats(item) : [],
    weaponAttack: itemType === 'W' ? formatEquipmentStat(getAttribute(item, 'patk')) : null,
    weaponDamageTypes: itemType === 'W' ? getWeaponDamageTypes(item) : [],
    weaponSpeed: weaponSpeed == null ? null : characterAutoAttackCooldown(Number(weaponSpeed)),
    weaponRange: itemType === 'W' ? getAttribute(item, 'range') : null,
    weaponPrecision: itemType === 'W' ? getAttribute(item, 'precision') ?? 0 : null,
    weaponDefense: itemType === 'W' ? getAttribute(item, 'defense') ?? 0 : null,
    armorStats: itemType === 'A' ? {
        pdef: formatEquipmentStat(getAttribute(item, 'pdef')) ?? '0',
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
