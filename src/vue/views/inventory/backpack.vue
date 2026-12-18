<template>
    <div class="inventory-panel">
        <div ref="scrollViewport" class="inventory-grid-wrapper" @scroll="onScroll">
            <div ref="slotGrid" class="inventory-grid" :style="{'--inventory-grid-columns': columnCount}">
                <component
                    v-for="slotIndex in slotCount"
                    :is="getSlotActionLabel ? 'button' : 'div'"
                    :key="slotIndex"
                    :type="getSlotActionLabel ? 'button' : undefined"
                    :disabled="getSlotActionLabel ? !getSlotActionLabel(slotIndex - 1) : undefined"
                    :aria-label="getSlotActionLabel?.(slotIndex - 1)"
                    :data-rarity="items[slotIndex - 1]?.rarity"
                    :class="[
                        'inventory-item-slot',
                        getDurabilityStatus(slotIndex - 1) ? `item-durability--${getDurabilityStatus(slotIndex - 1)}` : null,
                        { 'inventory-item-slot--tooltip-active': tooltipActiveSlotIndex === slotIndex - 1 },
                    ]"
                    @pointerdown="onSlotPointerDown(slotIndex - 1, $event)"
                    @pointermove="onSlotPointerMove($event)"
                    @pointerup="onSlotPointerUp(slotIndex - 1, $event)"
                    @pointercancel="cancelSlotPointer"
                    @click="getSlotActionLabel && emit('slot-activate', slotIndex - 1, $event)"
                >
                    <template v-if="slotImages[slotIndex - 1]">
                        <img :src="slotImages[slotIndex - 1]" alt="Inventory item" class="inventory-item-image" draggable="false" />
                        <ItemSlotPips v-if="items[slotIndex - 1]?.openEnchantSlots || items[slotIndex - 1]?.customEnchantments?.length"
                            :count="items[slotIndex - 1].openEnchantSlots" :custom="items[slotIndex - 1].customEnchantments" />
                        <span
                            v-if="getDurabilityStatus(slotIndex - 1)"
                            class="item-durability-indicator"
                            :style="{ width: `${getDurabilityPercent(slotIndex - 1)}%` }"
                        ></span>
                        <span
                            v-if="getStackCount(slotIndex - 1) !== null"
                            class="stack-count-label"
                        >
                            {{ getStackCount(slotIndex - 1) }}
                        </span>
                        <img
                            v-for="marker in getMarkers(slotIndex - 1)"
                            :key="`inventory-${slotIndex - 1}-${marker}`"
                            :src="getWeaponSetupMarkerImage(marker)"
                            :alt="`${marker} weapon setup marker`"
                            :class="['weapon-setup-marker', `weapon-setup-marker-${marker}`]"
                        />
                        <slot name="item-badge" :index="slotIndex - 1" />
                    </template>
                </component>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import type {EnchantmentKind, EquipmentRarity} from '@game/character/items/enchantments'
import ItemSlotPips from './ItemSlotPips.vue'

type WeaponMarker = 'primary' | 'secondary'

const props = defineProps<{
    slotCount: number
    columnCount?: number
    slotImages: Array<string | null>
    items: readonly {rarity?: EquipmentRarity, openEnchantSlots?: number, customEnchantments?: readonly EnchantmentKind[]}[]
    getMarkers: (index: number) => WeaponMarker[]
    getStackCount: (index: number) => number | null
    getDurabilityStatus: (index: number) => string | null
    getDurabilityPercent: (index: number) => number | null
    tooltipActiveSlotIndex?: number | null
    getSlotActionLabel?: (index: number) => string | undefined
}>()

const TAP_MOVE_TOLERANCE = 8

const emit = defineEmits(['slot-pointerdown', 'slot-activate', 'scroll'])

const scrollViewport = ref<HTMLDivElement | null>(null)
const slotGrid = ref<HTMLDivElement | null>(null)
let scrollResizeObserver: ResizeObserver | null = null

const updateScrollFade = () => {
    const viewport = scrollViewport.value
    if (!viewport) return
    const remaining = Math.max(0, viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop)
    // Reduce the mask's strength near the ends, not its height: shrinking a
    // transparent edge to 1px keeps hiding the last border until scrolling stops.
    // Allow 1px for fractional scroll positions / rounded scrollHeight values.
    const edgeOpacity = (distance: number) => 1 - Math.min(1, Math.max(0, distance - 1) / 14)
    const topOpacity = String(edgeOpacity(viewport.scrollTop))
    if (viewport.style.getPropertyValue('--inventory-edge-top-opacity') !== topOpacity) {
        viewport.style.setProperty('--inventory-edge-top-opacity', topOpacity)
    }
    const bottomOpacity = String(edgeOpacity(remaining))
    if (viewport.style.getPropertyValue('--inventory-edge-bottom-opacity') !== bottomOpacity) {
        viewport.style.setProperty('--inventory-edge-bottom-opacity', bottomOpacity)
    }
}

const onScroll = () => {
    updateScrollFade()
    emit('scroll')
}

onMounted(() => {
    updateScrollFade()
    scrollResizeObserver = new ResizeObserver(updateScrollFade)
    if (scrollViewport.value) scrollResizeObserver.observe(scrollViewport.value)
    if (slotGrid.value) scrollResizeObserver.observe(slotGrid.value)
})
onUnmounted(() => scrollResizeObserver?.disconnect())

let activePointerId: number | null = null
let activeSlotIndex: number | null = null
let touchStartX = 0
let touchStartY = 0
let touchMoved = false

const onSlotPointerDown = (slotIndex: number, event: PointerEvent) => {
    if (props.getSlotActionLabel) return

    if (event.pointerType !== 'touch') {
        emit('slot-pointerdown', slotIndex, event)
        return
    }

    activePointerId = event.pointerId
    activeSlotIndex = slotIndex
    touchStartX = event.clientX
    touchStartY = event.clientY
    touchMoved = false
}

const onSlotPointerMove = (event: PointerEvent) => {
    if (event.pointerId !== activePointerId || touchMoved) {
        return
    }

    const movedX = event.clientX - touchStartX
    const movedY = event.clientY - touchStartY
    if (Math.hypot(movedX, movedY) < TAP_MOVE_TOLERANCE) {
        return
    }

    touchMoved = true
    emit('scroll')
}

const onSlotPointerUp = (slotIndex: number, event: PointerEvent) => {
    const isTap = event.pointerId === activePointerId
        && activeSlotIndex === slotIndex
        && !touchMoved

    cancelSlotPointer()
    if (!isTap) {
        return
    }

    event.preventDefault()
    emit('slot-pointerdown', slotIndex, event)
}

const cancelSlotPointer = () => {
    activePointerId = null
    activeSlotIndex = null
    touchMoved = false
}

const getWeaponSetupMarkerImage = (setupType: WeaponMarker) => {
    return setupType === 'primary'
        ? '/images/icons/buttons/btn_romanian1.png'
        : '/images/icons/buttons/btn_romanian2.png'
}
</script>

<style scoped>
.inventory-item-slot {
    position: relative;
}

button.inventory-item-slot { -webkit-tap-highlight-color: transparent; }
button.inventory-item-slot:focus-visible { outline: 2px solid rgb(var(--gui-gold)); outline-offset: -2px; }
button.inventory-item-slot:disabled { cursor: var(--ui-cursor-default); }
button.inventory-item-slot:disabled .inventory-item-image { opacity: 0.45; }

.weapon-setup-marker {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 18px;
    height: 18px;
    object-fit: contain;
    pointer-events: none;
    z-index: 2;
}

.weapon-setup-marker-secondary {
    left: 3px;
    transform: translateX(-3px);
}

.stack-count-label {
    position: absolute;
    top: 2px;
    left: 4px;
    font-size: 10px;
    line-height: 1;
    font-weight: 700;
    color: #f4ead2;
    text-shadow:
        -1px 0 0 #000,
        1px 0 0 #000,
        0 -1px 0 #000,
        0 1px 0 #000;
    pointer-events: none;
    z-index: 2;
}
</style>
