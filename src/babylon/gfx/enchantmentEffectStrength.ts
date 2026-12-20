import { ELEMENT_REFERENCE } from '@/data/items/weaponEffect'

export function enchantmentStrength(ratio: number) {
    if (!Number.isFinite(ratio) || ratio <= 0) return 0
    if (ratio <= 1) return Math.sqrt(Math.max(.25, ratio))
    // Same slope at the join, approaching 125% even with stacked enchants.
    return 1 + .25 * (1 - 1 / (2 * ratio - 1))
}

export function elementalEffectStrength(percent: number) {
    return enchantmentStrength(percent / ELEMENT_REFERENCE)
}
