import {nextTick, ref} from 'vue'

export const worldLoading = ref(false)

export async function coverWorld() {
    worldLoading.value = true
    await nextTick()
    // Let the outgoing view fade out before the message queue replaces it.
    const animations = document.getElementById('world-loading')?.getAnimations() ?? []
    await Promise.allSettled(animations.map(animation => animation.finished))
}
