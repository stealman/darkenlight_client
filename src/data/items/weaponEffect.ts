import type { EnchantmentKind } from '@game/character/items/enchantments'
import type { WeaponElementalDamage } from '@game/game/mechanics/constants'

// The visual reference is one full-strength roll. Rank before applying the
// rendering cap, so two exceptionally strong rolls still have a clear winner.
export const weaponEffectReference = {
    piercing: 50, precision: 4, defense: 3, perfectHitDamage: 50, flanking: 40,
    lifeDrain: 4, poisonOnHit: 30, bleeding: 16, clumsiness: 25, highGround: 150,
    healingPower: 25, manaDrain: 2.5, magicPenetration: 12.5, interferenceReduction: 10,
} as const satisfies Partial<Record<EnchantmentKind, number>>

export type WeaponAuraKind = keyof typeof weaponEffectReference
export type WeaponAuraEffect = {kind: WeaponAuraKind, element?: never, ratio: number}
export type WeaponEffect = WeaponElementalDamage | WeaponAuraEffect
export const ELEMENT_REFERENCE = 20

const kinds = Object.keys(weaponEffectReference) as WeaponAuraKind[]

export function strongestWeaponEffect(attributes: Map<string, number | string> | Record<string, number | string>): WeaponEffect | undefined {
    const read = (key: string) => attributes instanceof Map ? attributes.get(key) : attributes[key]
    const element = read('elementalDamageElement')
    const percent = Number(read('elementalDamagePercent'))
    if ((element === 'fire' || element === 'water' || element === 'nature' || element === 'air') && Number.isFinite(percent) && percent > 0) {
        return {element, percent}
    }
    // ItemTO already combines repeated rolls according to their gameplay rules.
    let best: WeaponAuraEffect | undefined
    for (const kind of kinds) {
        const ratio = Number(read(`enchant_${kind}`)) / weaponEffectReference[kind]
        if (Number.isFinite(ratio) && ratio > (best?.ratio ?? 0)) {
            best = {kind, ratio}
        }
    }
    return best
}
