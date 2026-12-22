<template>
    <div class="inventory-panel" :class="{'bag-skin': tiles, 'transfer-bag': layout}">
        <div ref="scrollViewport" class="inventory-grid-wrapper" @scroll="onScroll">
            <div ref="slotGrid" class="inventory-grid" :class="{'bag-scrollable': bag && bag.rows.value > bagMinRows}"
                :style="gridStyle">
                <component
                    v-for="slotIndex in slotCount"
                    :is="getSlotActionLabel ? 'button' : 'div'"
                    :key="tiles?.[slotIndex - 1].id ?? slotIndex"
                    :style="tiles && bagStyle(tiles[slotIndex - 1])"
                    :type="getSlotActionLabel ? 'button' : undefined"
                    :disabled="getSlotActionLabel ? !getSlotActionLabel(slotIndex - 1) : undefined"
                    :aria-label="getSlotActionLabel?.(slotIndex - 1)"
                    :data-weapon="tiles && items[slotIndex - 1]?.cbType === 'W' ? items[slotIndex - 1].weaponCategory || 'weapon' : undefined"
                    :data-rarity="items[slotIndex - 1]?.rarity"
                    :class="[
                        'inventory-item-slot',
                        getDurabilityStatus(slotIndex - 1) ? `item-durability--${getDurabilityStatus(slotIndex - 1)}` : null,
                        { 'inventory-item-slot--tooltip-active': tooltipActiveSlotIndex === slotIndex - 1 },
                    ]"
                    @pointerenter="getSlotActionLabel && emit('slot-enter', slotIndex - 1, $event)"
                    @pointerleave="getSlotActionLabel && emit('slot-leave', $event)"
                    @pointerdown="bag ? bag.begin(slotIndex - 1, $event) : onSlotPointerDown(slotIndex - 1, $event)"
                    @pointermove="bag ? bag.move($event) : onSlotPointerMove($event)"
                    @pointerup="bag ? bag.end($event, tap) : onSlotPointerUp(slotIndex - 1, $event)"
                    @pointercancel="bag ? bag.cancel() : cancelSlotPointer()" @lostpointercapture="bag?.cancel()"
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
                            :style="{'--digits': String(getStackCount(slotIndex - 1)).length}"
                        >
                            {{ getStackCount(slotIndex - 1) }}
                        </span>
                        <span v-for="marker in getMarkers(slotIndex - 1)" :key="marker" class="weapon-setup-marker">{{ weaponSetLabels[marker] }}</span>
                        <slot name="item-badge" :index="slotIndex - 1" />
                    </template>
                </component>
                <div v-if="bag?.target.value" class="bag-target" :class="{valid: bag.valid.value}" :style="bagStyle(bag.target.value)"/>
                <Teleport v-if="bag?.ghost.value" to="body">
                    <img class="bag-ghost" :src="bag.ghost.value.src" alt=""
                        :style="{left: bag.ghost.value.x+'px', top: bag.ghost.value.y+'px', width: bag.ghost.value.w+'px', height: bag.ghost.value.h+'px'}"/>
                </Teleport>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import {bagColumns, bagMinRows, bagStyle, type BagTile} from '@/gui/bagLayout'
import {AudioManager} from '@/babylon/audio/audioManager'
import type {useBag} from './useBag'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type {EnchantmentKind, EquipmentRarity} from '@game/character/items/enchantments'
import ItemSlotPips from './ItemSlotPips.vue'
import {weaponSetLabels, type WeaponSetupType} from './equipmentSlots'

const props = defineProps<{
    bag?: ReturnType<typeof useBag>
    layout?: {tiles: BagTile[], columns: number, rows: number, visibleRows: number}
    slotCount: number
    columnCount?: number
    slotImages: Array<string | null>
    items: readonly {cbType?: string, weaponCategory?: string | null, rarity?: EquipmentRarity, openEnchantSlots?: number, customEnchantments?: readonly EnchantmentKind[]}[]
    getMarkers: (index: number) => WeaponSetupType[]
    getStackCount: (index: number) => number | null
    getDurabilityStatus: (index: number) => string | null
    getDurabilityPercent: (index: number) => number | null
    tooltipActiveSlotIndex?: number | null
    getSlotActionLabel?: (index: number) => string | undefined
}>()

const tiles = computed(() => props.bag?.tiles.value ?? props.layout?.tiles)
const gridStyle = computed(() => ({
    '--inventory-grid-columns': props.bag ? bagColumns : props.layout?.columns ?? props.columnCount,
    '--bag-rows': props.bag?.rows.value ?? props.layout?.rows,
    '--visible-rows': props.layout?.visibleRows,
}))

const TAP_MOVE_TOLERANCE = 8

const emit = defineEmits(['slot-pointerdown', 'slot-enter', 'slot-leave', 'slot-activate', 'scroll', 'viewport-size'])

// A captured pointer can also fire click after a drag. Only sound a confirmed tap.
const tap = (index: number, event: PointerEvent) => {
    if (event.button === 0 && props.items[index]) AudioManager.playGuiButtonClick()
    emit('slot-pointerdown', index, event)
}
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
    scrollResizeObserver = new ResizeObserver(entries => {
        const view = scrollViewport.value
        if (props.layout && view && entries.some(entry => entry.target === view) && view.offsetWidth && view.offsetHeight) {
            emit('viewport-size', view.offsetWidth, view.offsetHeight)
        }
        updateScrollFade()
    })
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
        tap(slotIndex, event)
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
    tap(slotIndex, event)
}

const cancelSlotPointer = () => {
    activePointerId = null
    activeSlotIndex = null
    touchMoved = false
}
</script>

<style scoped>
button.inventory-item-slot { -webkit-tap-highlight-color: transparent; }
button.inventory-item-slot:focus-visible { outline: 2px solid var(--gold); outline-offset: -2px; }
button.inventory-item-slot:disabled { cursor: var(--ui-cursor-default); }
button.inventory-item-slot:disabled .inventory-item-image { opacity: 0.45; }

.inventory-item-slot { container-type: inline-size; }

.inventory-item-slot:has(.weapon-setup-marker + .weapon-setup-marker) .weapon-setup-marker {
    max-width: calc(50% - var(--space-2xs) - 1px);
}

.stack-count-label {
    position: absolute;
    top: var(--space-2xs);
    left: var(--space-xs);
    /* Only shrink the count if its digits would run outside a narrow cell. */
    font-size: min(var(--font-small), calc((100cqw - var(--space-xs)) / (.56 * var(--digits))));
    font-variant-numeric: lining-nums tabular-nums;
    line-height: 1;
    font-weight: 700;
    color: var(--gold-bright);
    opacity: .8;
    transition: opacity 120ms ease-out;
    text-shadow:
        -1px 0 0 var(--black),
        1px 0 0 var(--black),
        0 -1px 0 var(--black),
        0 1px 0 var(--black);
    pointer-events: none;
    z-index: 2;
}
.inventory-item-slot:is(:hover, :focus-visible) .stack-count-label { opacity: 1; }
</style>
