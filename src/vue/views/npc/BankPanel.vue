<template>
    <div ref="bankPanelRef" class="bank-panel" @click.self="hideItemInfoOverlay">
        <div class="bank-column">
            <div class="bank-column-title">
                <button class="dialog-button bank-mode-button" :class="{selected: leftMode === 'equipment'}" @click="setLeftMode('equipment')">
                    <span class="ui-text-gradient--button-state">{{ t('vendor.equipment') }}</span>
                </button>
                <button class="dialog-button bank-mode-button" :class="{selected: leftMode === 'inventory'}" @click="setLeftMode('inventory')">
                    <span class="ui-text-gradient--button-state">{{ t('vendor.inventory') }}</span>
                </button>
            </div>
            <TransferBag
                v-if="leftMode === 'inventory'"
                :items="inventoryItems"
                :tooltip-active-slot-index="activeInventoryTooltipIndex"
                @slot-pointerdown="onInventoryPointerDown"
                @scroll="hideItemInfoOverlay"
            />
            <div v-else class="bank-equipment adventurer">
                <EquipSet
                    :class="{female: MyPlayer.myChar?.gender === 'F'}"
                    :equip-slots="equipSlots"
                    :active-slot-key="activeEquipTooltipSlot"
                    :show-weapon-setups="false"
                    @slot-pointerdown="onEquipPointerDown"
                />
            </div>
        </div>
        <div class="bank-column">
            <div class="bank-column-title bank-storage-title">
                <h3 class="bank-storage-title-label"><span class="ui-text-gradient">{{ storageTitle }}</span></h3>
                <span class="bank-storage-capacity">{{ storageItems.length }}/{{ storageCapacity }}</span>
            </div>
            <TransferBag
                :items="storageItems"
                :tooltip-active-slot-index="activeBankTooltipIndex"
                @slot-pointerdown="onBankPointerDown"
                @scroll="hideItemInfoOverlay"
            />
        </div>

        <item-info-overlay
            v-if="itemInfoOverlay.visible"
            ref="itemInfoOverlayRef"
            :item-info="itemInfoOverlay"
            context="BANK"
            :x="itemInfoOverlay.x"
            :y="itemInfoOverlay.y"
            :action-button-size="actionButtonSize"
            @close="hideItemInfoOverlay"
            @drop-item="dropInventoryItem"
            @split-item="splitItem"
            @merge-item="mergeItem"
            @create-camp="createCamp"
            @content-resized="onItemInfoOverlayContentResized"
        />
    </div>
</template>

<script setup lang="ts">
import { useItemInfoOverlayPosition } from '../inventory/useItemInfoOverlayPosition'
import {computed, nextTick, onMounted, onUnmounted, ref} from 'vue'
import TransferBag from '@/vue/views/inventory/TransferBag.vue'
import ItemInfoOverlay from '@/vue/views/inventory/itemInfoOverlay.vue'
import {BankManager} from '@/data/bankManager'
import {ContainerManager} from '@/data/containerManager'
import {InventoryManager} from '@/data/inventoryManager'
import {NpcInteractionManager} from '@/data/npcInteractionManager'
import {ConsumableHelper} from '@/data/items/consumableHelper'
import {Settings} from '@/settings/settings'
import {t} from '@/i18n'
import {getItemTooltipData} from '@/vue/views/inventory/itemTooltip'
import {createPointerDoubleClickHandler} from '@/vue/views/inventory/usePointerDoubleClick'
import EquipSet from '@/vue/views/inventory/equipSet.vue'
import {MyPlayer} from '@/data/myPlayer'
import {playerEquipment, resolveEffectiveEquipSlot} from '@/vue/views/inventory/playerEquipment'

const props = withDefaults(defineProps<{npcId?: number, storage?: 'bank' | 'container'}>(), {
    storage: 'bank',
})
const BANK_LEFT_MODE_STORAGE_KEY = 'DARKENLIGHT_BANK_LEFT_MODE'
const OVERLAY_CURSOR_OFFSET_Y = 5
const actionButtonSize = ref(Settings.actionButtonSize)
const bankPanelRef = ref<HTMLElement | null>(null)
const itemInfoOverlayRef = ref()
const itemInfoOverlay = ref<any>({visible: false, weaponCategory: null})
const version = ref(0)
const activeInventoryTooltipIndex = computed(() => itemInfoOverlay.value.visible && itemInfoOverlay.value.source === 'inventory' && Number.isInteger(itemInfoOverlay.value.index)
    ? itemInfoOverlay.value.index
    : null)
const activeBankTooltipIndex = computed(() => itemInfoOverlay.value.visible && itemInfoOverlay.value.source === 'bank' && Number.isInteger(itemInfoOverlay.value.index)
    ? itemInfoOverlay.value.index
    : null)
const activeEquipTooltipSlot = computed(() => itemInfoOverlay.value.visible && itemInfoOverlay.value.source === 'equip' && typeof itemInfoOverlay.value.slotKey === 'string'
    ? itemInfoOverlay.value.slotKey
    : null)
const getStoredLeftMode = (): 'inventory' | 'equipment' => {
    try {
        return localStorage.getItem(BANK_LEFT_MODE_STORAGE_KEY) === 'equipment' ? 'equipment' : 'inventory'
    } catch {
        return 'inventory'
    }
}
const leftMode = ref<'inventory' | 'equipment'>(getStoredLeftMode())
const storageItems = computed(() => {
    version.value
    return [...(props.storage === 'container' ? ContainerManager.items : BankManager.items)]
})
const storageCapacity = computed(() => {
    version.value
    return props.storage === 'container' ? ContainerManager.capacity : BankManager.capacity
})
const storageTitle = computed(() => props.storage === 'container' ? t(ContainerManager.titleKey.value) : t('vendor.banker'))

const inventoryItems = computed(() => {
    version.value
    return [...InventoryManager.inventory]
})

const equipSlots = computed(() => {
    version.value
    return playerEquipment(InventoryManager.getStoredWeaponSetups())
})

const hideItemInfoOverlay = () => {
    itemInfoOverlay.value.visible = false
}

const {clampItemInfoOverlayPosition, onItemInfoOverlayContentResized} = useItemInfoOverlayPosition(
    itemInfoOverlay, itemInfoOverlayRef, () => bankPanelRef.value,
)

const setLeftMode = (mode: 'inventory' | 'equipment') => {
    if (leftMode.value === mode) return
    leftMode.value = mode
    hideItemInfoOverlay()
    try {
        localStorage.setItem(BANK_LEFT_MODE_STORAGE_KEY, mode)
    } catch {
        // Bank remains usable when browser storage is unavailable.
    }
}

const showItemInfoOverlay = (item: any, pointer: {clientX: number, clientY: number}, source: 'inventory' | 'bank' | 'equip', index: number, slotKey: string | null = null) => {
    if (!item) {
        hideItemInfoOverlay()
        return
    }
    if (itemInfoOverlay.value.visible && itemInfoOverlay.value.source === source && itemInfoOverlay.value.id === item.id) {
        hideItemInfoOverlay()
        return
    }
    const lootOnly = source === 'bank' && props.storage === 'container' && ContainerManager.lootOnly
    Object.assign(itemInfoOverlay.value, getItemTooltipData(item), {
        visible: true,
        x: pointer.clientX + 4,
        y: pointer.clientY + OVERLAY_CURSOR_OFFSET_Y,
        source,
        index,
        slotKey,
        showDropButton: false,
        showSplitButton: item.cbType === 'R' && !lootOnly,
        showMergeButton: !lootOnly && (source === 'inventory'
            ? InventoryManager.canMergeResourceItem(item)
            : source === 'bank' && (props.storage === 'container' ? ContainerManager.canMergeResourceItem(item) : BankManager.canMergeResourceItem(item))),
        showCampButton: source === 'inventory' && ConsumableHelper.isItemCampWood(item),
    })

    nextTick(() => {
        clampItemInfoOverlayPosition()
    })
}

const onInventoryClick = (index: number, pointer: {clientX: number, clientY: number}) => showItemInfoOverlay(InventoryManager.inventory[index], pointer, 'inventory', index)
const onBankClick = (index: number, pointer: {clientX: number, clientY: number}) => showItemInfoOverlay(storageItems.value[index], pointer, 'bank', index)
const storageAction = (action: string, itemId: number, splitCount?: number) => {
    if (props.storage === 'container') {
        ContainerManager.action(action, itemId, splitCount)
    } else if (Number.isInteger(props.npcId)) {
        NpcInteractionManager.bankAction(props.npcId!, action, itemId, splitCount)
    }
}
const onInventoryDoubleClick = (index: number) => {
    const item = InventoryManager.inventory[index]
    if (item) storageAction('DEPOSIT', item.id)
    hideItemInfoOverlay()
}
const onBankDoubleClick = (index: number) => {
    const item = storageItems.value[index]
    if (item) storageAction(leftMode.value === 'equipment' && item.isEquippable() ? 'EQUIP_FROM_BANK' : 'WITHDRAW', item.id)
    hideItemInfoOverlay()
}
const onInventoryPointerDown = createPointerDoubleClickHandler(onInventoryClick, onInventoryDoubleClick)
const onBankPointerDown = createPointerDoubleClickHandler(onBankClick, onBankDoubleClick)
const onEquipClick = (slot: string, pointer: {clientX: number, clientY: number}) => showItemInfoOverlay(MyPlayer.myChar?.equipSet?.get(resolveEffectiveEquipSlot(slot)), pointer, 'equip', -1, slot)
const onEquipDoubleClick = (slot: string) => {
    const item = MyPlayer.myChar?.equipSet?.get(resolveEffectiveEquipSlot(slot))
    if (item) storageAction('UNEQUIP_TO_BANK', item.id)
    hideItemInfoOverlay()
}
const onEquipPointerDown = createPointerDoubleClickHandler(onEquipClick, onEquipDoubleClick)

const dropInventoryItem = () => {
    const item = InventoryManager.inventory[itemInfoOverlay.value.index]
    if (item) InventoryManager.dropItem(item)
    hideItemInfoOverlay()
}
const splitItem = (payload: any) => {
    const itemId = Number(payload?.itemId)
    const splitCount = Number(payload?.splitCount)
    if (!Number.isInteger(itemId) || !Number.isInteger(splitCount)) return
    if (itemInfoOverlay.value.source === 'bank') {
        storageAction('BANK_SPLIT', itemId, splitCount)
    } else {
        InventoryManager.splitInventoryItem(itemId, splitCount)
    }
}
const mergeItem = (payload: any) => {
    const itemId = Number(payload?.itemId)
    if (!Number.isInteger(itemId)) return
    if (itemInfoOverlay.value.source === 'bank') {
        storageAction('BANK_STACK', itemId)
    } else {
        InventoryManager.mergeInventoryItem(itemId)
    }
}
const createCamp = () => {
    const cbId = Number(itemInfoOverlay.value.cbId)
    if (Number.isInteger(cbId)) ConsumableHelper.clickOnCreateCamp(cbId)
    hideItemInfoOverlay()
}

const refresh = () => {
    version.value++
    actionButtonSize.value = Settings.actionButtonSize
    if (itemInfoOverlay.value.visible) hideItemInfoOverlay()
}

onMounted(() => {
    window.addEventListener('ui:bank-updated', refresh)
    window.addEventListener('ui:container-updated', refresh)
    window.addEventListener('ui:inventory-updated', refresh)
})
onUnmounted(() => {
    onInventoryPointerDown.cancel()
    onBankPointerDown.cancel()
    onEquipPointerDown.cancel()
    window.removeEventListener('ui:bank-updated', refresh)
    window.removeEventListener('ui:container-updated', refresh)
    window.removeEventListener('ui:inventory-updated', refresh)
})
</script>

<style scoped>
.bank-panel { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-md); width: 100%; height: 100%; min-height: 0; }
.bank-column { display: flex; min-width: 0; min-height: 0; flex-direction: column; }
.bank-column-title { display: flex; align-items: center; justify-content: space-between; min-height: 32px; margin: 0 var(--space-2xs) var(--space-md); color: var(--paper); font-size: 13px; font-weight: 700; text-transform: uppercase; }
.bank-column-title > span { color: rgb(var(--ui-dark)); }
.bank-storage-title { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; }
.bank-storage-title-label { grid-column: 2; margin: 0; padding: 0 var(--space-2xs); color: var(--paper); font-size: clamp(14px, 2vh, 17px); font-weight: 700; line-height: 1.15; text-align: center; text-transform: none; }
.bank-storage-capacity { grid-column: 3; justify-self: end; }
.bank-mode-button { min-width: 0; flex: 1 1 50%; padding: var(--space-xs) var(--space-2xs); font-size: 0.9rem; line-height: 1; }
.bank-mode-button.selected,
.bank-mode-button:not(:disabled):hover {
    background-image: var(--gui-selected-surface);
}
.bank-equipment { flex: 1 1 0; min-height: 0; }
.bank-equipment :deep(.equipment-panel) { display: grid; place-items: center; container-type: size; height: 100%; }
.bank-equipment :deep(.equipment-layout) { width: min(100%, 100cqh); height: min(100%, 110cqw); }
.bank-panel :deep(.inventory-item-overlay) { text-align: left; }
@media (max-width: 700px) { .bank-panel { gap: var(--space-compact); } }
</style>
