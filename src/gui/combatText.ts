import type {AutoAttackResult} from '@/network/messageIfs'
import {getLocale, t} from '@/i18n'

export function formatCombatLogAmount(amount: number): string {
    return amount.toLocaleString(getLocale(), {maximumFractionDigits: 1, useGrouping: false})
}

export function getAttackDamageLogText(result: AutoAttackResult): string {
    const breakdown = result.ed
    if (!breakdown) return String(Math.round(result.d))
    const locale = getLocale()
    const parts = breakdown.base > 0 ? [formatCombatLogAmount(breakdown.base)] : []
    for (const [element, damage] of Object.entries(breakdown.elements)) {
        const label = t(`character.resistances.${element}`).toLocaleLowerCase(locale)
        parts.push(`${formatCombatLogAmount(damage)} ${label}`)
    }
    return parts.join(' + ')
}

export function getDamagePositionSuffix(direction?: AutoAttackResult['a'], heightBlocks?: number): string {
    const side = direction === 's' ? ' >' : direction === 'b' ? ' ^' : ''
    return side + getDamageHeightSuffix(heightBlocks)
}

export function getDamageHeightSuffix(heightBlocks?: number): string {
    return heightBlocks ? ` ${'▣'.repeat(heightBlocks > 0 ? Math.min(3, heightBlocks) : Math.abs(heightBlocks))}` : ''
}

export function getHeightColorToken(heightBlocks: number): string {
    return heightBlocks > 0 ? '--ui-attribute-agility' : '--ui-accent-red'
}
