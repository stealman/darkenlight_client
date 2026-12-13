export const MIN_ELEMENTAL_ENCHANT_PERCENT = 5
export const MAX_ELEMENTAL_ENCHANT_PERCENT = 20

export function elementalEffectStrength(percent: number): number {
    if (!Number.isFinite(percent) || percent <= 0) return 0
    const clampedPercent = Math.min(MAX_ELEMENTAL_ENCHANT_PERCENT, Math.max(MIN_ELEMENTAL_ENCHANT_PERCENT, percent))
    return Math.sqrt(clampedPercent / MAX_ELEMENTAL_ENCHANT_PERCENT)
}
