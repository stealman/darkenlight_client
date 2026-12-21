<template>
    <div class="npc-sell-panel" @click="onPanelClick">
        <div class="npc-sell-summary">
            <h3 aria-live="polite" :class="noSpace ? 'text-warning' : 'ui-text-gradient'">{{ t(noSpace ? 'vendor.saleNoSpace' : 'vendor.inventory') }}</h3>
            <div class="npc-sell-total" aria-live="polite">
                <span>{{ t('vendor.saleTotal') }}</span>
                <strong class="ui-gold-text-gradient">{{ formatGoldAmount(total) }}</strong>
                <img :src="GOLD_ICON_URL" :alt="t('currency.gold')" />
            </div>
            <button type="button" class="dialog-button" :disabled="pendingRequest !== null || !total" @click="confirmSale">
                <span class="ui-text-gradient--button-state">{{ t('vendor.confirmSale') }}</span>
            </button>
        </div>
        <div class="npc-sell-columns">
            <section :aria-label="t('vendor.inventory')">
                <TransferBag
                    :items="availableItems"
                    :get-slot-action-label="getAddLabel"
                    :tooltip-active-slot-index="preview?.side === 'inventory' ? preview.index : null"
                    @slot-enter="(index, event) => hoverSlot('inventory', index, event)"
                    @slot-leave="leaveSlot"
                    @slot-activate="(index, event) => activateSlot('inventory', index, event)"
                    @scroll="hidePreview"
                >
                    <template #item-badge="{index}">
                        <span v-if="availablePrices[index]" class="npc-sale-slot-price" aria-hidden="true">
                            {{ formatGoldAmount(availablePrices[index]) }} <img :src="GOLD_ICON_URL" alt="" />
                        </span>
                    </template>
                </TransferBag>
            </section>
            <section :aria-label="t('vendor.saleSelection')">
                <TransferBag
                    ref="saleBag"
                    limit-to-viewport
                    :items="saleItems"
                    :get-slot-action-label="getRemoveLabel"
                    :tooltip-active-slot-index="preview?.side === 'sale' ? preview.index : null"
                    @slot-enter="(index, event) => hoverSlot('sale', index, event)"
                    @slot-leave="leaveSlot"
                    @slot-activate="(index, event) => activateSlot('sale', index, event)"
                    @scroll="hidePreview"
                >
                    <template #item-badge="{index}">
                        <span v-if="saleEntries[index]" class="npc-sale-slot-price" aria-hidden="true">
                            {{ formatGoldAmount(saleEntries[index].offer.price) }} <img :src="GOLD_ICON_URL" alt="" />
                        </span>
                    </template>
                </TransferBag>
            </section>
        </div>
        <ItemInfoOverlay
            v-if="preview"
            ref="tooltip"
            class="sale-tooltip"
            :class="{'sale-tooltip-hover': !preview.touch}"
            :style="{maxHeight: preview.maxHeight}"
            context="SELL"
            :item-info="preview.info"
            :x="preview.x"
            :y="preview.y"
            :action-button-size="Settings.actionButtonSize"
            @close="hidePreview"
        />
    </div>
</template>

<script setup lang="ts">
import {computed, nextTick, onMounted, onUnmounted, ref} from 'vue'
import {InventoryManager} from '@/data/inventoryManager'
import type {Item} from '@/data/items/item'
import {NpcInteractionManager} from '@/data/npcInteractionManager'
import {GOLD_ICON_URL, GoldManager} from '@/gui/goldManager'
import {t} from '@/i18n'
import type {NpcSaleOffer, NpcSellResultData} from '@/network/messageIfs'
import TransferBag from '@/vue/views/inventory/TransferBag.vue'
import {Settings} from '@/settings/settings'
import ItemInfoOverlay from '@/vue/views/inventory/itemInfoOverlay.vue'
import {getItemStackCount, getItemTooltipData} from '@/vue/views/inventory/itemTooltip'

const props = defineProps<{npcId: number}>()
const formatGoldAmount = GoldManager.formatGoldAmount
const saleBag = ref<InstanceType<typeof TransferBag> | null>(null)
const noSpace = ref(false)
const inventoryVersion = ref(0)
const offers = ref(new Map<number, NpcSaleOffer>())
const selected = ref(new Map<number, NpcSaleOffer>())
const pendingRequest = ref<number | null>(null)
let requestedInventoryVersion = 0

const inventory = computed(() => {
    inventoryVersion.value
    return [...InventoryManager.inventory]
})
const inventoryById = computed(() => new Map(inventory.value.map(item => [item.id, item])))
const saleEntries = computed(() => [...selected.value.values()].flatMap(offer => {
    const item = inventoryById.value.get(offer.id)
    return item && (getItemStackCount(item) ?? 1) === offer.quantity ? [{item, offer}] : []
}))
const saleItems = computed(() => saleEntries.value.map(({item}) => item))
const availableItems = computed(() => {
    const saleIds = new Set(saleItems.value.map(item => item.id))
    return inventory.value.filter(item => !saleIds.has(item.id))
})
const availablePrices = computed(() => availableItems.value.map(item => getOffer(item)?.price ?? 0))
const total = computed(() => saleEntries.value.reduce((sum, {offer}) => sum + offer.price, 0))

const DOUBLE_TAP_MS = 350
type Side = 'inventory' | 'sale'
const tooltip = ref<InstanceType<typeof ItemInfoOverlay> | null>(null)
const preview = ref<{
    side: Side, index: number, info: ReturnType<typeof getItemTooltipData>,
    x: number, y: number, touch: boolean, time: number, maxHeight?: string,
} | null>(null)

function hidePreview() {
    preview.value = null
}

function onPanelClick(event: MouseEvent) {
    if (!(event.target as Element).closest('.inventory-item-slot')) hidePreview()
}

function showPreview(side: Side, index: number, item: Item, event: MouseEvent, touch: boolean) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const gap = 10
    preview.value = {side, index, info: getItemTooltipData(item), touch, time: event.timeStamp, x: gap, y: gap}
    nextTick(() => {
        const tip = tooltip.value?.getBoundingClientRect()
        const current = preview.value
        if (!tip || !current) return
        // Keep the slot uncovered for a second tap. In portrait use the space above or below.
        const maxX = window.innerWidth - tip.width - gap
        const maxY = window.innerHeight - tip.height - gap
        const right = rect.right + gap
        const left = rect.left - tip.width - gap
        if (right <= maxX || left >= gap) {
            current.x = right <= maxX ? right : left
            current.y = Math.max(gap, Math.min(maxY, rect.top))
            return
        }

        const above = rect.top - 2 * gap
        const below = window.innerHeight - rect.bottom - 2 * gap
        const placeBelow = below >= tip.height || below >= above
        current.x = Math.max(gap, Math.min(maxX, rect.left))
        current.y = placeBelow ? rect.bottom + gap : Math.max(gap, rect.top - tip.height - gap)
        if (touch) current.maxHeight = Math.max(above, below) + 'px'
    })
}

function hoverSlot(side: Side, index: number, event: PointerEvent) {
    if (Settings.isPhoneOrTablet() || event.pointerType !== 'mouse') return
    const item = (side === 'inventory' ? availableItems : saleItems).value[index]
    if (item) showPreview(side, index, item, event, false)
}

function leaveSlot() {
    if (!preview.value?.touch) hidePreview()
}

function activateSlot(side: Side, index: number, event: PointerEvent) {
    const item = (side === 'inventory' ? availableItems : saleItems).value[index]
    if (!item || pendingRequest.value !== null) return
    const touch = Settings.isPhoneOrTablet() || event.pointerType === 'touch' || event.pointerType === 'pen'
    const last = preview.value
    const doubleTap = last?.touch && last.side === side && last.info.id === item.id
        && event.timeStamp - last.time <= DOUBLE_TAP_MS
    if (touch && !doubleTap) {
        showPreview(side, index, item, event, true)
        return
    }
    hidePreview()
    if (side === 'inventory') addItem(item)
    else {
        noSpace.value = false
        selected.value.delete(item.id)
    }
}

function getOffer(item: Item | undefined) {
    if (!item) return
    const offer = offers.value.get(item.id)
    if (offer?.quantity === (getItemStackCount(item) ?? 1)) return offer
}

function getAddLabel(index: number) {
    const item = availableItems.value[index]
    const offer = getOffer(item)
    if (offer) return t('vendor.addToSale', {item: item.name ?? t('inventory.unknownItem'), price: formatGoldAmount(offer.price)})
}

function getRemoveLabel(index: number) {
    const entry = saleEntries.value[index]
    if (entry) return t('vendor.removeFromSale', {item: entry.item.name ?? t('inventory.unknownItem'), price: formatGoldAmount(entry.offer.price)})
}

function addItem(item: Item) {
    const offer = getOffer(item)
    if (!offer || !saleBag.value) return
    noSpace.value = !saleBag.value.canAdd(item)
    if (!noSpace.value) selected.value.set(offer.id, offer)
}

function requestSale(items?: NpcSaleOffer[]) {
    requestedInventoryVersion = inventoryVersion.value
    pendingRequest.value = NpcInteractionManager.requestSale(props.npcId, items)
}

function confirmSale() {
    if (pendingRequest.value !== null || !total.value) return
    requestSale(saleEntries.value.map(({offer}) => offer))
}

function onInventoryUpdated() {
    hidePreview()
    noSpace.value = false
    inventoryVersion.value++
    if (pendingRequest.value === null) requestSale()
}

function onSaleResult(event: Event) {
    const {npcId, requestId, sold, offers: receivedOffers} = (event as CustomEvent<NpcSellResultData>).detail
    if (npcId !== props.npcId || requestId !== pendingRequest.value) return

    hidePreview()
    offers.value = new Map(receivedOffers.map(offer => [offer.id, offer]))
    for (const [id, previous] of selected.value) {
        const current = offers.value.get(id)
        if (!current || current.quantity !== previous.quantity || current.price !== previous.price) selected.value.delete(id)
    }
    pendingRequest.value = null
    if (!sold && requestedInventoryVersion !== inventoryVersion.value) requestSale()
}

onMounted(() => {
    window.addEventListener('resize', hidePreview)
    window.addEventListener('ui:inventory-updated', onInventoryUpdated)
    window.addEventListener('ui:npc-sell-result', onSaleResult)
    requestSale()
})

onUnmounted(() => {
    window.removeEventListener('resize', hidePreview)
    window.removeEventListener('ui:inventory-updated', onInventoryUpdated)
    window.removeEventListener('ui:npc-sell-result', onSaleResult)
})
</script>

<style scoped>
.npc-sell-panel { display: flex; flex-direction: column; gap: var(--space-md); height: 100%; min-height: 0; }
.npc-sell-summary { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: var(--space-sm) var(--space-md); }
.npc-sell-summary h3 { margin: 0 auto 0 0; font-size: 0.9rem; }
.npc-sell-total { display: flex; align-items: center; gap: var(--space-compact); color: var(--paper); }
.npc-sell-total img { width: 18px; height: 18px; }
.npc-sell-summary .dialog-button { padding: var(--space-compact) var(--space-md); }
.npc-sell-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-md); flex: 1 1 auto; min-height: 0; }
.npc-sell-columns section { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.npc-sell-columns :deep(button.inventory-item-slot) { touch-action: manipulation; }
.sale-tooltip { text-align: left; }
.sale-tooltip-hover { pointer-events: none; }
.npc-sale-slot-price {
    position: absolute;
    z-index: 2;
    right: var(--space-2xs);
    bottom: var(--space-xs);
    display: flex;
    align-items: center;
    gap: var(--space-2xs);
    padding: 1px var(--space-2xs);
    border-radius: 2px;
    background: rgba(var(--ui-menu-backdrop), 0.82);
    color: var(--gold);
    font-size: min(11px, 22cqw);
    font-variant-numeric: lining-nums tabular-nums;
    font-weight: 700;
    line-height: 1;
    white-space: nowrap;
    pointer-events: none;
}
.npc-sale-slot-price img { width: 0.9em; height: 0.9em; }
@container (width < 44px) {
    .npc-sale-slot-price { right: 1px; bottom: 1px; padding: 0 1px; font-size: min(10px, 30cqw); }
    .npc-sale-slot-price img { display: none; }
}
@media (max-width: 700px) { .npc-sell-columns { gap: var(--space-compact); } }
</style>
