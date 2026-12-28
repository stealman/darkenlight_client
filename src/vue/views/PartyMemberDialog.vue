<template>
    <GameDialog ref="dialog" :title="member.name" backdrop-class="inventory-dialog-backdrop"
        window-class="adaptive inventory-dialog-window" content-class="party-member-content" @close="$emit('close')">
        <template #header>
            <button v-for="tab in tabs" :key="tab.id" type="button" class="tab-item"
                :class="{active: activeTab === tab.id}" :aria-pressed="activeTab === tab.id"
                @click="selectTab(tab.id)">
                <CharacterTabIcon :tab="tab.id" />
                <span class="ui-text-gradient ui-text-gradient--no-shadow">{{ t(tab.label) }}</span>
            </button>
        </template>

        <div class="member-content character-content-shell" @scroll="closeItem">
            <p v-if="!member.details">{{ t('common.loading') }}</p>
            <CharacterOverviewTab v-else-if="activeTab === 'character'" :member="member.details"
                :weapon="member.equipSet.get('R_HAND')" />
            <CharacterSkillsTab v-else-if="activeTab === 'skills'" :member="member.details" />
            <div v-else class="adventurer" @pointerdown.capture="closeItem">
                <div class="inventory-layout">
                    <h3>{{ t('vendor.equipment') }}</h3>
                    <h3>{{ t('interface.bag') }} <small><i class="pi pi-th-large"/> {{ used }} / {{ bagCapacity }}</small></h3>
                    <EquipSet :class="{female: member.gender === 'F'}" :equip-slots="slots"
                        :show-weapon-setups="false" :active-slot-key="overlay.slot"
                        @slot-pointerdown="showItem" />
                    <Backpack :layout="layout" :items="items" :slot-count="items.length" :slot-images="images"
                        :tooltip-active-slot-index="overlay.index" :get-markers="() => []"
                        :get-stack-count="index => getItemStackCount(items[index])"
                        :get-durability-status="index => getItemDurabilityStatus(items[index])"
                        :get-durability-percent="index => getItemDurabilityPercent(items[index])"
                        @slot-pointerdown="showItem" @scroll="closeItem" />
                    <div class="bag-footer">
                        <span><img :src="GOLD_ICON_URL" :alt="t('currency.gold')" />{{ GoldManager.formatGoldAmount(member.details.gold) }}</span>
                    </div>
                </div>
            </div>
        </div>
        <template #overlay>
            <ItemInfoOverlay v-if="overlay.visible && itemInfo" ref="itemOverlay" context="PARTY"
                :item-info="itemInfo" :x="overlay.x" :y="overlay.y" :action-button-size="Settings.actionButtonSize"
                @close="closeItem" @content-resized="onItemInfoOverlayContentResized" />
        </template>
    </GameDialog>
</template>

<script setup lang="ts">
import {computed, nextTick, ref} from 'vue'
import type {InspectedMember} from '@/data/partyManager'
import {Item} from '@/data/items/item'
import {bagCapacity} from '@game/character/items/bag'
import {bagColumns, bagMinRows, bagRows, layoutInventory} from '@/gui/bagLayout'
import {GOLD_ICON_URL, GoldManager} from '@/gui/goldManager'
import {useI18n} from '@/i18n'
import {Settings} from '@/settings/settings'
import GameDialog from './GameDialog.vue'
import CharacterOverviewTab from './character/CharacterOverviewTab.vue'
import CharacterSkillsTab from './character/CharacterSkillsTab.vue'
import CharacterTabIcon from './character/CharacterTabIcon.vue'
import Backpack from './inventory/backpack.vue'
import EquipSet from './inventory/equipSet.vue'
import ItemInfoOverlay from './inventory/itemInfoOverlay.vue'
import {equipmentView, resolveEffectiveEquipSlot} from './inventory/playerEquipment'
import {getItemDurabilityPercent, getItemDurabilityStatus, getItemImage, getItemStackCount, getItemTooltipData} from './inventory/itemTooltip'
import {useItemInfoOverlayPosition} from './inventory/useItemInfoOverlayPosition'

const props = defineProps<{member: InspectedMember}>()
defineEmits(['close'])
const {t} = useI18n()
const tabs = [
    {id: 'character', label: 'character.tabs.character'},
    {id: 'inventory', label: 'vendor.inventory'},
    {id: 'skills', label: 'character.tabs.skills'},
] as const
type TabId = typeof tabs[number]['id']
const tabStorageKey = 'DARKENLIGHT_PARTY_MEMBER_TAB'
const activeTab = ref<TabId>('inventory')
try {
    const stored = localStorage.getItem(tabStorageKey)
    activeTab.value = tabs.find(tab => tab.id === stored)?.id ?? 'inventory'
} catch { /* Storage may be disabled. */ }

function selectTab(id: TabId) {
    closeItem()
    activeTab.value = id
    try {
        localStorage.setItem(tabStorageKey, id)
    } catch { /* Keep the dialog usable without storage. */ }
}

const slots = computed(() => equipmentView(props.member.equipSet))
const items = computed(() => props.member.details?.inventory.map(Item.fromData) ?? [])
const images = computed(() => items.value.map(getItemImage))
const layout = computed(() => {
    const tiles = layoutInventory(items.value, {})
    return {tiles, columns: bagColumns, rows: Math.max(bagMinRows, bagRows(tiles)), visibleRows: bagMinRows}
})
const used = computed(() => layout.value.tiles.reduce((sum, tile) => sum + tile.w * tile.h, 0))

const dialog = ref<InstanceType<typeof GameDialog>>()
const itemOverlay = ref()
const overlay = ref({visible: false, x: 0, y: 0, slot: '', index: -1})
const itemInfo = computed(() => {
    const {index, slot} = overlay.value
    const equipment = props.member.equipSet
    const item = index >= 0 ? items.value[index] : equipment.get(resolveEffectiveEquipSlot(slot, equipment))
    return item && getItemTooltipData(item)
})
const {clampItemInfoOverlayPosition, onItemInfoOverlayContentResized} = useItemInfoOverlayPosition(
    overlay, itemOverlay, () => dialog.value?.windowRef,
)
function closeItem() {
    overlay.value.visible = false
    overlay.value.slot = ''
    overlay.value.index = -1
}
function showItem(source: string | number, event: PointerEvent) {
    overlay.value = {
        visible: true, x: event.clientX, y: event.clientY + 5,
        slot: typeof source === 'string' ? source : '',
        index: typeof source === 'number' ? source : -1,
    }
    if (!itemInfo.value) return closeItem()
    nextTick(clampItemInfoOverlayPosition)
}
</script>

<style scoped>
:global(.party-member-content) { height: 530px; }
.member-content {
    container-type: size;
    width: 100%;
    align-self: stretch;
    overflow: auto;
    box-sizing: border-box;
    padding: var(--space-xs);
}
.adventurer {
    display: flex;
    min-height: 100%;
    padding-inline: var(--space-xs);
}
.inventory-layout {
    margin: auto;
    max-width: calc((100cqh - var(--footer-height) - 62px) * 2.55);
}
.bag-footer { grid-column: 2; }
.adventurer :deep(.inventory-item-slot) { touch-action: pan-y; }
@media (max-height: 560px) {
    .inventory-layout { max-width: calc((100cqh - var(--footer-height) - 34px) * 2.55); }
}
@media (max-width: 560px) {
    .tab-item { padding-inline: var(--space-xs); }
    .tab-item svg { display: none; }
}
@media (max-width: 560px) and (orientation: portrait) {
    .adventurer .inventory-layout { grid-template-columns: 100%; max-width: none; }
    .adventurer .inventory-layout > h3:nth-child(2) { grid-row: 3; }
    .bag-footer { grid-column: 1; }
}
</style>
