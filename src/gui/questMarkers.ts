import type {NpcQuestMarker} from '@game/game/story/npcQuests'

export const QUEST_MARKER_STAR = '★'

let colors: Record<NpcQuestMarker['status'], string> | undefined

export function getQuestMarkerColor(status: NpcQuestMarker['status']) {
    if (!colors) {
        const theme = getComputedStyle(document.documentElement)
        colors = {
            available: `rgb(${theme.getPropertyValue('--ui-quest-marker-available').trim()})`,
            active: `rgb(${theme.getPropertyValue('--ui-quest-marker-active').trim()})`,
        }
    }
    return colors[status]
}
