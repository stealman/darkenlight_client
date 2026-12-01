import {nextTick, type Ref} from 'vue'

interface OverlayPosition {
    x: number
    y: number
    visible: boolean
}

export function useItemInfoOverlayPosition(
    position: Ref<OverlayPosition>,
    overlay: Ref<HTMLElement | null>,
    getContainer: () => HTMLElement | null | undefined,
) {
    const padding = 4
    function clampItemInfoOverlayPosition() {
        const containerRect = getContainer()?.getBoundingClientRect?.()
        const overlayRect = overlay.value?.getBoundingClientRect?.()
        if (!containerRect || !overlayRect) return

        const minX = containerRect.left + padding
        const minY = containerRect.top + padding
        const maxX = containerRect.right - overlayRect.width - padding
        const maxY = containerRect.bottom - overlayRect.height - padding
        position.value.x = Math.max(minX, Math.min(position.value.x, maxX))
        position.value.y = Math.max(minY, Math.min(position.value.y, maxY))
    }

    function onItemInfoOverlayContentResized() {
        if (position.value.visible) nextTick(clampItemInfoOverlayPosition)
    }

    return {clampItemInfoOverlayPosition, onItemInfoOverlayContentResized}
}
