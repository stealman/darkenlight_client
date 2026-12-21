<template>
    <div class="npc-sell-panel">
        <div class="npc-sell-summary">
            <h3 class="ui-text-gradient">{{ t('vendor.inventory') }}</h3>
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
                <Backpack
                    :slot-count="Math.max(24, availableItems.length)"
                    :column-count="4"
                    :items="availableItems"
                    :slot-images="availableImages"
                    :get-markers="emptyMarkers"
                    :get-stack-count="index => getItemStackCount(availableItems[index])"
                    :get-durability-status="index => getItemDurabilityStatus(availableItems[index])"
                    :get-durability-percent="index => getItemDurabilityPercent(availableItems[index])"
                    :get-slot-action-label="getAddLabel"
                    @slot-activate="addItem"
                >
                    <template #item-badge="{index}">
                        <span v-if="availablePrices[index]" class="npc-sale-slot-price" aria-hidden="true">
                            {{ formatGoldAmount(availablePrices[index]) }} <img :src="GOLD_ICON_URL" alt="" />
                        </span>
                    </template>
                </Backpack>
            </section>
            <section :aria-label="t('vendor.saleSelection')">
                <Backpack
                    :slot-count="Math.max(24, saleItems.length)"
                    :column-count="4"
                    :items="saleItems"
                    :slot-images="saleImages"
                    :get-markers="emptyMarkers"
                    :get-stack-count="index => getItemStackCount(saleItems[index])"
                    :get-durability-status="index => getItemDurabilityStatus(saleItems[index])"
                    :get-durability-percent="index => getItemDurabilityPercent(saleItems[index])"
                    :get-slot-action-label="getRemoveLabel"
                    @slot-activate="removeItem"
                >
                    <template #item-badge="{index}">
                        <span v-if="saleEntries[index]" class="npc-sale-slot-price" aria-hidden="true">
                            {{ formatGoldAmount(saleEntries[index].offer.price) }} <img :src="GOLD_ICON_URL" alt="" />
                        </span>
                    </template>
                </Backpack>
            </section>
        </div>
    </div>
</template>

<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref} from 'vue'
import {InventoryManager} from '@/data/inventoryManager'
import type {Item} from '@/data/items/item'
import {NpcInteractionManager} from '@/data/npcInteractionManager'
import {GOLD_ICON_URL, GoldManager} from '@/gui/goldManager'
import {t} from '@/i18n'
import type {NpcSaleOffer, NpcSellResultData} from '@/network/messageIfs'
import Backpack from '@/vue/views/inventory/backpack.vue'
import {getItemDurabilityPercent, getItemDurabilityStatus, getItemImage, getItemStackCount} from '@/vue/views/inventory/itemTooltip'

const props = defineProps<{npcId: number}>()
const formatGoldAmount = GoldManager.formatGoldAmount
const emptyMarkers = () => []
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
const availableImages = computed(() => availableItems.value.map(getItemImage))
const availablePrices = computed(() => availableItems.value.map(item => getOffer(item)?.price ?? 0))
const saleImages = computed(() => saleItems.value.map(getItemImage))
const total = computed(() => saleEntries.value.reduce((sum, {offer}) => sum + offer.price, 0))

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

function addItem(index: number) {
    const offer = getOffer(availableItems.value[index])
    if (pendingRequest.value === null && offer) selected.value.set(offer.id, offer)
}

function removeItem(index: number) {
    const item = saleItems.value[index]
    if (pendingRequest.value === null && item) selected.value.delete(item.id)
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
    inventoryVersion.value++
    if (pendingRequest.value === null) requestSale()
}

function onSaleResult(event: Event) {
    const {npcId, requestId, sold, offers: receivedOffers} = (event as CustomEvent<NpcSellResultData>).detail
    if (npcId !== props.npcId || requestId !== pendingRequest.value) return

    offers.value = new Map(receivedOffers.map(offer => [offer.id, offer]))
    for (const [id, previous] of selected.value) {
        const current = offers.value.get(id)
        if (!current || current.quantity !== previous.quantity || current.price !== previous.price) selected.value.delete(id)
    }
    pendingRequest.value = null
    if (!sold && requestedInventoryVersion !== inventoryVersion.value) requestSale()
}

onMounted(() => {
    window.addEventListener('ui:inventory-updated', onInventoryUpdated)
    window.addEventListener('ui:npc-sell-result', onSaleResult)
    requestSale()
})

onUnmounted(() => {
    window.removeEventListener('ui:inventory-updated', onInventoryUpdated)
    window.removeEventListener('ui:npc-sell-result', onSaleResult)
})
</script>

<style scoped>
.npc-sell-panel { display: flex; flex-direction: column; gap: var(--space-md); height: 100%; min-height: 0; }
.npc-sell-summary { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: 8px clamp(4px, 2vw, 14px); }
.npc-sell-summary h3 { margin: 0 auto 0 0; font-size: 0.9rem; }
.npc-sell-total { display: flex; align-items: center; gap: var(--space-compact); color: var(--paper); }
.npc-sell-total img { width: 18px; height: 18px; }
.npc-sell-summary .dialog-button { padding: var(--space-compact) var(--space-md); }
.npc-sell-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-md); flex: 1 1 auto; min-height: 0; }
.npc-sell-columns section { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.npc-sell-columns :deep(.inventory-panel) { width: 100%; flex: 1 1 auto; min-height: 0; padding: 0; }
.npc-sale-slot-price {
    position: absolute;
    right: 2px;
    bottom: 4px;
    display: flex;
    align-items: center;
    gap: var(--space-2xs);
    padding: 1px var(--space-2xs);
    border-radius: 2px;
    background: rgba(var(--ui-menu-backdrop), 0.82);
    color: var(--gold);
    font-size: clamp(8px, 2.4vw, 11px);
    font-weight: 700;
    line-height: 1;
    white-space: nowrap;
    pointer-events: none;
}
.npc-sale-slot-price img { width: 0.9em; height: 0.9em; }
@media (max-width: 700px) { .npc-sell-columns { gap: var(--space-compact); } }
@media (max-width: 520px) { .npc-sell-columns :deep(.inventory-grid) { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
</style>
