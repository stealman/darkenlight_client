import {nextTick, ref} from 'vue'
import type {WorldMapDataMessage} from '@/network/messageIfs'

export const worldLoading = ref(false)
export const worldLoadingArea = ref<{key: string, name?: string}>()

export async function coverWorld({id, entryAreaId, areas}: Pick<WorldMapDataMessage, 'id' | 'entryAreaId' | 'areas'>) {
    // Area IDs are local to a world. The arrival packet comes after the map.
    worldLoadingArea.value = entryAreaId == null ? undefined : {
        key: `${id}:${entryAreaId}`,
        name: areas?.find(area => area.id === entryAreaId)?.name,
    }
    worldLoading.value = true
    await nextTick()
    // Let the outgoing view fade out before the message queue replaces it.
    const animations = document.getElementById('world-loading')?.getAnimations() ?? []
    await Promise.allSettled(animations.map(animation => animation.finished))
}
