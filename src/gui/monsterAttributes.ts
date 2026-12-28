import {t} from '@/i18n'
import type {MonsterSpecialAttribute} from '@/network/messageIfs'
import type {TooltipOverlayRow} from './tooltipOverlayManager'

export function monsterAttributeIcon(attribute: MonsterSpecialAttribute) {
    const icon = document.createElement('span')
    icon.className = `affectIcon ${attribute.value > 0 ? 'adverse' : 'positive'}`
    const image = document.createElement('img')
    image.className = 'affectIconImage'
    const kind = attribute.value > 0 ? 'resistance' : 'weakness'
    image.src = `/images/icons/attributes/${attribute.type.toLowerCase()}-${kind}.png`
    image.alt = t(`skills.monsterKnowledge.${attribute.type.startsWith('DEFENSE_') ? 'defenseTypes' : 'physicalTypes'}.${attribute.type}`)
    const level = document.createElement('span')
    level.className = 'affectIconCount'
    level.textContent = String(Math.abs(attribute.value))
    icon.append(image, level)
    return icon
}

export function monsterAttributeRows(attributes: readonly MonsterSpecialAttribute[] = [], withIcons = false) {
    const rows: TooltipOverlayRow[] = []
    for (const attribute of attributes) {
        if (!attribute.value) continue
        const isDefense = attribute.type.startsWith('DEFENSE_')
        const changePercent = attribute.value * (isDefense ? 10 : -10)
        rows.push({
            icon: withIcons ? monsterAttributeIcon(attribute) : undefined,
            separator: withIcons ? '' : undefined,
            label: t(`skills.monsterKnowledge.${isDefense ? 'defenseTypes' : 'damageReceived'}.${attribute.type}`),
            value: `${changePercent > 0 ? '+' : ''}${changePercent} %`,
            className: attribute.value < 0 ? 'ui-tooltip-row--monster-weakness' : 'ui-tooltip-row--monster-resistance',
        })
    }
    return rows
}
