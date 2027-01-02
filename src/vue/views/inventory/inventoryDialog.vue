<template>
<div class="inventory-dialog-root">
    <GameDialog
        ref="dialogRef"
        backdrop-id="inventory-dialog-backdrop"
        backdrop-class="inventory-dialog-backdrop"
        window-class="adaptive inventory-dialog-window adventurer"
        :title="t('vendor.inventory')"
        @close="closeDialog"
    >
        <div class="inventory-content-shell">
            <div class="inventory-layout" :class="{female: MyPlayer.myChar?.gender === 'F'}">
                <h3>{{ t('vendor.equipment') }}</h3>
                <h3>{{ t('interface.bag') }} <small><i class="pi pi-th-large"/> {{ used }} / {{ bagCapacity }}</small></h3>
                <EquipSet
                    :equip-slots="equipSlots"
                    :active-slot-key="activeEquipTooltipSlot"
                    :weapon-setup-pressed="weaponSetupPressed"
                    @slot-pointerdown="handleSlotPointerDown"
                    @weapon-setup-hover="showWeaponSetupTooltip"
                    @weapon-setup-pointerdown="onWeaponSetupPointerDown"
                    @weapon-setup-pointerup="onWeaponSetupPointerUp"
                    @weapon-setup-pointercancel="cancelWeaponSetupPointer"
                />

                <Backpack
                    :slot-count="tiles.length"
                    :bag="bag"
                    :tooltip-active-slot-index="activeInventoryTooltipIndex"
                    :slot-images="inventorySlotImages"
                    :items="InventoryManager.inventory"
                    :get-markers="getWeaponSetupMarkersForInventorySlot"
                    :get-stack-count="getStackCountForInventorySlot"
                    :get-durability-status="getDurabilityStatusForInventorySlot"
                    :get-durability-percent="getDurabilityPercentForInventorySlot"
                    @slot-pointerdown="handleInventorySlotPointerDown"
                    @scroll="handleInventoryScroll"
                />
                <div class="set-label">{{ t('interface.set') }}</div>
                <div class="bag-footer">
                    <span><img :src="GOLD_ICON_URL" :alt="t('currency.gold')" />{{ GoldManager.formatGoldAmount(GoldManager.gold.value) }}</span>
                    <button class="dialog-button" @click="hideItemInfoOverlay(); refreshBag(true)">
                        <i class="pi pi-sort-amount-down" /> {{ t('interface.sort') }}
                    </button>
                </div>
            </div>
        </div>

        <template #overlay>
            <item-info-overlay
                v-if="itemInfoOverlay.visible"
                ref="itemInfoOverlayRef"
                :item-info="itemInfoOverlay"
                context="INVENTORY"
                :x="itemInfoOverlay.x"
                :y="itemInfoOverlay.y"
                :action-button-size="inventoryActionButtonSize"
                @close="hideItemInfoOverlay"
                @drop-item="onDropItemClick"
                @split-item="onSplitItemClick"
                @merge-item="onMergeItemClick"
                @create-camp="onCreateCampClick"
                @bind-item="onBindItemClick"
                @content-resized="onItemInfoOverlayContentResized"
            />
        </template>
    </GameDialog>

    <SocketGemDialog v-if="selectedGem" :gem="selectedGem" @close="selectedGem = null" />
    <Teleport to="body">
        <div v-if="bindingItem !== null" class="item-bind-dialog-layer">
            <div class="dialog-window adaptive item-bind-dialog">
                <DialogFrame />
                <div class="dialog-surface">
                    <div class="dialog-content">{{ t('interface.selectQuickSlot') }}</div>
                    <button class="dialog-button" type="button" @click="cancelItemBinding"><span class="ui-text-gradient--button-state">{{ t('localCharacters.cancel') }}</span></button>
                </div>
            </div>
        </div>
    </Teleport>
</div>
</template>

<script setup lang="ts">
import DialogFrame from '@/vue/views/DialogFrame.vue'
import type {Item as BagItem} from '@/data/items/item'
import {gemstones} from '@game/character/items/codebook/jewelsCodebook'
import SocketGemDialog from './SocketGemDialog.vue'
import { useItemInfoOverlayPosition } from './useItemInfoOverlayPosition'

import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import {GoldManager, GOLD_ICON_URL} from '@/gui/goldManager'
import {bagCapacity} from '@game/character/items/bag'
import {useBag} from './useBag'
import { MyPlayer } from '@/data/myPlayer'
import GameDialog from '@/vue/views/GameDialog.vue'
import EquipSet from '@/vue/views/inventory/equipSet.vue'
import Backpack from '@/vue/views/inventory/backpack.vue'
import {weaponSetLabels, type EquipSlotView, type WeaponSetupType} from './equipmentSlots'
import {playerEquipment, resolveEffectiveEquipSlot, weaponMarkers} from './playerEquipment'
import { InventoryManager } from '@/data/inventoryManager'
import { Settings } from '@/settings/settings'
import ItemInfoOverlay from '@/vue/views/inventory/itemInfoOverlay.vue'
import { t } from '@/i18n'
import { AudioManager } from '@/babylon/audio/audioManager'
import { OnScreenMessageManager } from '@/gui/onScreenMessageManager'
import { TooltipOverlayManager } from '@/gui/tooltipOverlayManager'
import { ConsumableHelper } from '@/data/items/consumableHelper'
import {getItemDurabilityPercent, getItemDurabilityStatus, getItemImage, getItemTooltipData} from '@/vue/views/inventory/itemTooltip'
import {createPointerDoubleClickHandler} from '@/vue/views/inventory/usePointerDoubleClick'
import { ActionButtonsManager, actionButtonIndexForKey } from '@/gui/actionButtonsManager'

const emit = defineEmits(['close'])
const bag = useBag(() => { hideItemInfoOverlay(); handleInventorySlotPointerDown.cancel() })
const {tiles, used, refreshBag} = bag
const inventorySlotImages = ref<string[]>([])

const DOUBLE_CLICK_MS = 250
const WEAPON_SETUP_HOLD_MS = 500
const WEAPON_SETUP_TOOLTIP = 'inventory-weapon-setup'
const OVERLAY_CURSOR_OFFSET_X = 2
const OVERLAY_CURSOR_OFFSET_Y = 5

const dialogRef = ref(null)
const itemInfoOverlayRef = ref(null)
const inventoryActionButtonSize = ref(Settings.actionButtonSize)
const bindingItem = shallowRef<BagItem | null>(null)
const storedWeaponSetups = ref(InventoryManager.getStoredWeaponSetups())
const equipSlots = ref<EquipSlotView[]>([])
const weaponSetupPressed = ref({
    primary: false,
    secondary: false,
})
const weaponSetupPointerState = {
    primary: { holdTimer: null as ReturnType<typeof setTimeout> | null, held: false, pointerId: null as number | null },
    secondary: { holdTimer: null as ReturnType<typeof setTimeout> | null, held: false, pointerId: null as number | null },
}

const itemInfoOverlay = ref({
    visible: false,
    x: 0,
    y: 0,
    name: '',
    id: null,
    cbId: null,
    quality: null,
    durability: null,
    durabilityMax: null,
    quantity: null,
    weaponCategory: null,
    weaponAttack: null,
    weaponDamageTypes: [],
    weaponSpeed: null,
    weaponRange: null,
    jewelStats: null,
    essenceRange: null,
    bonusRows: [],
    weaponPrecision: null,
    weaponDefense: null,
    armorStats: null,
    showDropButton: false,
    showMergeButton: false,
    showCampButton: false,
    showBindButton: false,
    inventoryIndex: null,
    sourceType: null,
    sourceKey: null,
})

const activeInventoryTooltipIndex = computed(() => {
    const sourceKey = itemInfoOverlay.value.sourceKey
    return itemInfoOverlay.value.visible && itemInfoOverlay.value.sourceType === 'inventory' && Number.isInteger(sourceKey)
        ? sourceKey
        : null
})

const activeEquipTooltipSlot = computed(() => {
    const sourceKey = itemInfoOverlay.value.sourceKey
    return itemInfoOverlay.value.visible && itemInfoOverlay.value.sourceType === 'equip' && typeof sourceKey === 'string'
        ? sourceKey
        : null
})

const hideItemInfoOverlay = () => {
    itemInfoOverlay.value.visible = false
    itemInfoOverlay.value.id = null
    itemInfoOverlay.value.cbId = null
    itemInfoOverlay.value.showDropButton = false
    itemInfoOverlay.value.showMergeButton = false
    itemInfoOverlay.value.showCampButton = false
    itemInfoOverlay.value.showBindButton = false
    itemInfoOverlay.value.inventoryIndex = null
    itemInfoOverlay.value.sourceType = null
    itemInfoOverlay.value.sourceKey = null
}

const refreshInventoryActionButtonSize = () => {
    inventoryActionButtonSize.value = Settings.actionButtonSize
}

const refreshStoredWeaponSetups = () => {
    storedWeaponSetups.value = InventoryManager.getStoredWeaponSetups()
}

const showItemInfoOverlay = (item, pointer, options = {}) => {
    if (!item) {
        hideItemInfoOverlay()
        return
    }

    const showDropButton = options.showDropButton === true
    const showMergeButton = options.showMergeButton === true
    const inventoryIndex = Number.isInteger(options.inventoryIndex) ? options.inventoryIndex : null
    const sourceType = options.sourceType ?? null
    const sourceKey = options.sourceKey ?? null

    itemInfoOverlay.value.visible = true
    itemInfoOverlay.value.x = pointer.clientX + OVERLAY_CURSOR_OFFSET_X
    itemInfoOverlay.value.y = pointer.clientY + OVERLAY_CURSOR_OFFSET_Y
    Object.assign(itemInfoOverlay.value, getItemTooltipData(item))
    itemInfoOverlay.value.showDropButton = showDropButton
    itemInfoOverlay.value.showMergeButton = showMergeButton
    itemInfoOverlay.value.showCampButton = sourceType === 'inventory' && ConsumableHelper.isItemCampWood(item)
    itemInfoOverlay.value.showBindButton = sourceType === 'inventory' && ActionButtonsManager.getInventoryAction(item) !== null
    itemInfoOverlay.value.inventoryIndex = inventoryIndex
    itemInfoOverlay.value.sourceType = sourceType
    itemInfoOverlay.value.sourceKey = sourceKey

    nextTick(() => {
        clampItemInfoOverlayPosition()
    })
}

const {clampItemInfoOverlayPosition, onItemInfoOverlayContentResized} = useItemInfoOverlayPosition(
    itemInfoOverlay, itemInfoOverlayRef, () => dialogRef.value?.windowRef,
)

const shouldToggleItemInfoOverlayOff = (sourceType, sourceKey) => {
    if (!itemInfoOverlay.value.visible) {
        return false
    }
    return itemInfoOverlay.value.sourceType === sourceType
        && itemInfoOverlay.value.sourceKey === sourceKey
}

const refreshEquipSlotImages = () => {
    equipSlots.value = playerEquipment(storedWeaponSetups.value)
}

const refreshInventorySlotImages = () => {
    InventoryManager.sortInventory()

    inventorySlotImages.value = InventoryManager.inventory.map(getItemImage)
    refreshBag()
}

const getLiveItemInfoForOverlay = () => {
    const overlayItemId = Number(itemInfoOverlay.value.id)
    if (!Number.isFinite(overlayItemId)) {
        return null
    }

    const inventoryIndex = InventoryManager.inventory.findIndex(item => item?.id === overlayItemId)
    if (inventoryIndex >= 0) {
        return {
            item: InventoryManager.inventory[inventoryIndex],
            sourceType: 'inventory',
            sourceKey: inventoryIndex,
            inventoryIndex,
            showDropButton: true,
            showMergeButton: InventoryManager.canMergeResourceItem(InventoryManager.inventory[inventoryIndex]),
        }
    }

    for (const [slotKey, equippedItem] of MyPlayer.myChar?.equipSet?.entries?.() ?? []) {
        if (equippedItem?.id === overlayItemId) {
            return {
                item: equippedItem,
                sourceType: 'equip',
                sourceKey: slotKey,
                inventoryIndex: null,
                showDropButton: false,
                showMergeButton: false,
            }
        }
    }

    return null
}

const refreshItemInfoOverlayFromLiveData = (changedItemIds = null) => {
    if (!itemInfoOverlay.value.visible) {
        return
    }

    const overlayItemId = Number(itemInfoOverlay.value.id)
    if (!Number.isFinite(overlayItemId)) {
        hideItemInfoOverlay()
        return
    }

    if (Array.isArray(changedItemIds) && changedItemIds.length > 0 && !changedItemIds.includes(overlayItemId)) {
        return
    }

    const liveItemInfo = getLiveItemInfoForOverlay()
    if (!liveItemInfo?.item) {
        hideItemInfoOverlay()
        return
    }

    const item = liveItemInfo.item
    Object.assign(itemInfoOverlay.value, getItemTooltipData(item))
    itemInfoOverlay.value.showDropButton = liveItemInfo.showDropButton
    itemInfoOverlay.value.showMergeButton = liveItemInfo.showMergeButton
    itemInfoOverlay.value.showCampButton = liveItemInfo.sourceType === 'inventory' && ConsumableHelper.isItemCampWood(item)
    itemInfoOverlay.value.showBindButton = liveItemInfo.sourceType === 'inventory' && ActionButtonsManager.getInventoryAction(item) !== null
    itemInfoOverlay.value.inventoryIndex = liveItemInfo.inventoryIndex
    itemInfoOverlay.value.sourceType = liveItemInfo.sourceType
    itemInfoOverlay.value.sourceKey = liveItemInfo.sourceKey

    nextTick(() => {
        clampItemInfoOverlayPosition()
    })
}

const refreshDialogFromInventoryUpdate = (update = {}) => {
    refreshStoredWeaponSetups()
    refreshEquipSlotImages()
    refreshInventorySlotImages()
    refreshItemInfoOverlayFromLiveData(update.changedItemIds)
}

const getWeaponSetupMarkersForInventorySlot = (index: number) =>
    weaponMarkers(InventoryManager.inventory[index]?.id, storedWeaponSetups.value)

const getStackCountForInventorySlot = (index) => {
    const item = InventoryManager.inventory[index]
    if (!item?.isStackable?.()) {
        return null
    }

    const quantity = Number(item.atts?.qty)
    if (!Number.isFinite(quantity) || quantity <= 0) {
        return null
    }

    return quantity
}

const getDurabilityStatusForInventorySlot = (index: number) => {
    return getItemDurabilityStatus(InventoryManager.inventory[index])
}

const getDurabilityPercentForInventorySlot = (index): number | null => {
    return getItemDurabilityPercent(InventoryManager.inventory[index])
}

const onclick = (slot, pointer) => {
    const effectiveSlot = resolveEffectiveEquipSlot(slot)
    const item = MyPlayer.myChar?.equipSet?.get(effectiveSlot)
    if (shouldToggleItemInfoOverlayOff('equip', effectiveSlot)) {
        hideItemInfoOverlay()
        return
    }
    showItemInfoOverlay(item, pointer, { showDropButton: false, sourceType: 'equip', sourceKey: effectiveSlot })
}

const onDoubleClick = (slot) => {
    const effectiveSlot = resolveEffectiveEquipSlot(slot)
    hideItemInfoOverlay()
    InventoryManager.unequipSlot(effectiveSlot)
    refreshEquipSlotImages()
    refreshInventorySlotImages()
}

const onInventoryClick = (index, pointer) => {
    const item = InventoryManager.inventory[index]
    if (shouldToggleItemInfoOverlayOff('inventory', index)) {
        hideItemInfoOverlay()
        return
    }
    showItemInfoOverlay(item, pointer, {
        showDropButton: true,
        showMergeButton: InventoryManager.canMergeResourceItem(item),
        inventoryIndex: index,
        sourceType: 'inventory',
        sourceKey: index
    })
}

const onDropItemClick = () => {
    const index = itemInfoOverlay.value.inventoryIndex
    if (index === null) {
        return
    }
    const item = InventoryManager.inventory[index]
    if (!item) {
        return
    }
    InventoryManager.dropItem(item)
    hideItemInfoOverlay()
    refreshInventorySlotImages()
}

const onSplitItemClick = (payload) => {
    const itemId = Number(payload?.itemId)
    const splitCount = Number(payload?.splitCount)
    if (!Number.isFinite(itemId) || !Number.isFinite(splitCount) || splitCount < 1) {
        return
    }
    InventoryManager.splitInventoryItem(itemId, splitCount)
}

const onMergeItemClick = (payload) => {
    const itemId = Number(payload?.itemId ?? itemInfoOverlay.value.id)
    if (!Number.isFinite(itemId)) {
        return
    }
    InventoryManager.mergeInventoryItem(itemId)
}

const onCreateCampClick = () => {
    const cbId = Number(itemInfoOverlay.value.cbId)
    if (!Number.isFinite(cbId)) {
        return
    }

    ConsumableHelper.clickOnCreateCamp(cbId)
    hideItemInfoOverlay()
}

const onBindItemClick = () => {
    const liveItemInfo = getLiveItemInfoForOverlay()
    if (liveItemInfo?.sourceType !== 'inventory' || !ActionButtonsManager.getInventoryAction(liveItemInfo.item)) {
        return
    }

    bindingItem.value = liveItemInfo.item
    ActionButtonsManager.startActionButtonCapture(completeItemBinding)
    emit('close')
}

const completeItemBinding = (index) => {
    if (bindingItem.value === null || index < 1 || index > ActionButtonsManager.getSlotCount()) {
        return
    }

    ActionButtonsManager.setInventoryBindingForIndex(index, bindingItem.value)
    cancelItemBinding()
}

const cancelItemBinding = () => {
    bindingItem.value = null
    ActionButtonsManager.stopActionButtonCapture()
}

const onItemBindingKeyDown = (event) => {
    if (bindingItem.value === null) {
        return
    }

    if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        cancelItemBinding()
        return
    }

    const index = actionButtonIndexForKey(event.key)
    if (index === null) {
        return
    }

    event.preventDefault()
    event.stopImmediatePropagation()
    completeItemBinding(index)
}

const selectedGem = shallowRef<BagItem | null>(null)
const onInventoryDoubleClick = (index) => {
    hideItemInfoOverlay()
    const item = InventoryManager.inventory[index]
    if (MyPlayer.isDead.value) return
    if (item?.cbType === 'R' && gemstones.has(item.cbId)) {
        selectedGem.value = item
        return
    }
    InventoryManager.handleInventoryDoubleClick(index)
    refreshEquipSlotImages()
    refreshInventorySlotImages()
}

const storeWeaponSetup = (setupType) => {
    InventoryManager.updateWeaponSetup(setupType)
    refreshStoredWeaponSetups()
    refreshEquipSlotImages()
    AudioManager.playGuiButtonToggle(true)
    OnScreenMessageManager.addMessage(t('messages.weaponSet-' + setupType))
}

const equipWeaponSetup = (setupType) => {
    AudioManager.playGuiButtonClick()
    InventoryManager.equipStoredWeaponSetup(setupType)
}

const clearWeaponSetupHoldTimer = (setupType) => {
    const state = weaponSetupPointerState[setupType]
    if (state.holdTimer) {
        clearTimeout(state.holdTimer)
        state.holdTimer = null
    }
}

const showWeaponSetupTooltip = (setupType: WeaponSetupType, event: PointerEvent) => {
    const pinned = event.pointerType === 'touch'
    if (!pinned && TooltipOverlayManager.pinned) return
    TooltipOverlayManager.showFromEvent({
        ownerKey: WEAPON_SETUP_TOOLTIP,
        event,
        pinned,
        content: {
            title: t('interface.set') + ' ' + weaponSetLabels[setupType],
            description: t('interface.weaponSetHint'),
            aboveTrigger: true,
        },
    })
}

const onWeaponSetupPointerDown = (setupType, event) => {
    if (event.pointerType === 'touch') TooltipOverlayManager.hideOwner(WEAPON_SETUP_TOOLTIP)
    const state = weaponSetupPointerState[setupType]
    clearWeaponSetupHoldTimer(setupType)
    state.held = false
    state.pointerId = event?.pointerId ?? null
    weaponSetupPressed.value[setupType] = true
    state.holdTimer = setTimeout(() => {
        state.holdTimer = null
        state.held = true
        storeWeaponSetup(setupType)
    }, WEAPON_SETUP_HOLD_MS)
}

const onWeaponSetupPointerUp = (setupType, event) => {
    const state = weaponSetupPointerState[setupType]
    if (event.pointerType && event.pointerId !== state.pointerId) {
        return
    }

    const wasHeld = state.held
    clearWeaponSetupHoldTimer(setupType)
    state.held = false
    state.pointerId = null
    weaponSetupPressed.value[setupType] = false

    if (!wasHeld) {
        equipWeaponSetup(setupType)
        if (event.pointerType === 'touch') showWeaponSetupTooltip(setupType, event)
    }
}

const cancelWeaponSetupPointer = (setupType) => {
    TooltipOverlayManager.hideOwnerIfNotPinned(WEAPON_SETUP_TOOLTIP)
    const state = weaponSetupPointerState[setupType]
    clearWeaponSetupHoldTimer(setupType)
    state.held = false
    state.pointerId = null
    weaponSetupPressed.value[setupType] = false
}

const resetWeaponSetupControls = () => {
    TooltipOverlayManager.hideOwner(WEAPON_SETUP_TOOLTIP)
    cancelWeaponSetupPointer('primary')
    cancelWeaponSetupPointer('secondary')
}

const handleSlotPointerDown = createPointerDoubleClickHandler(onclick, onDoubleClick, DOUBLE_CLICK_MS)
const handleInventorySlotPointerDown = createPointerDoubleClickHandler(onInventoryClick, onInventoryDoubleClick, DOUBLE_CLICK_MS)

const handleInventoryScroll = () => {
    handleInventorySlotPointerDown.cancel()
    hideItemInfoOverlay()
}

onMounted(() => {
    window.addEventListener('keydown', onItemBindingKeyDown, true)
})

onUnmounted(() => {
    window.removeEventListener('keydown', onItemBindingKeyDown, true)
    cancelItemBinding()
    handleSlotPointerDown.cancel()
    handleInventorySlotPointerDown.cancel()
    resetWeaponSetupControls()
})

const openDialog = () => {
    cancelItemBinding()
    hideItemInfoOverlay()
    refreshInventoryActionButtonSize()
    refreshStoredWeaponSetups()
    refreshEquipSlotImages()
    refreshInventorySlotImages()
}

const closeDialog = () => {
    resetWeaponSetupControls()
    selectedGem.value = null
    bag.cancel()
    cancelItemBinding()
    hideItemInfoOverlay()
    emit('close');
}

defineExpose({
    openDialog,
    refreshDialogFromInventoryUpdate,
    forceClose: closeDialog
})

</script>

<style scoped>
.item-bind-dialog-layer {
    position: fixed;
    inset: 0;
    z-index: 1100;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
}

.item-bind-dialog {
    width: min(320px, calc(100vw - 32px));
    height: auto;
    min-height: auto;
    pointer-events: auto;
}

.item-bind-dialog .dialog-surface {
    min-height: auto;
}

.item-bind-dialog .dialog-content {
    margin-bottom: var(--space-md);
}
</style>
