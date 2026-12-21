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
                <h3>{{ t('interface.bag') }} <small><i class="pi pi-th-large"/> {{ used }} / {{ rows * bagColumns }}</small></h3>
                <EquipSet
                    :equip-slots="equipSlots"
                    :active-slot-key="activeEquipTooltipSlot"
                    :weapon-setup-images="weaponSetupImages"
                    :weapon-setup-pressed="weaponSetupPressed"
                    @slot-pointerdown="handleSlotPointerDown"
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
                @bind-consumable="onBindConsumableClick"
                @content-resized="onItemInfoOverlayContentResized"
            />
        </template>
    </GameDialog>

    <Teleport to="body">
        <div v-if="bindingConsumableCbId !== null" class="consumable-bind-dialog-layer">
            <div class="dialog-window adaptive consumable-bind-dialog">
                <DialogFrame />
                <div class="dialog-surface">
                    <div class="dialog-content">{{ t('interface.selectQuickSlot') }}</div>
                    <button class="dialog-button" type="button" @click="cancelConsumableBinding"><span class="ui-text-gradient--button-state">{{ t('localCharacters.cancel') }}</span></button>
                </div>
            </div>
        </div>
    </Teleport>
</div>
</template>

<script setup lang="ts">
import DialogFrame from '@/vue/views/DialogFrame.vue'
import { useItemInfoOverlayPosition } from './useItemInfoOverlayPosition'

import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import {GoldManager, GOLD_ICON_URL} from '@/gui/goldManager'
import {bagColumns} from '@/gui/bagLayout'
import {useBag} from './useBag'
import { MyPlayer } from '@/data/myPlayer'
import GameDialog from '@/vue/views/GameDialog.vue'
import EquipSet from '@/vue/views/inventory/equipSet.vue'
import Backpack from '@/vue/views/inventory/backpack.vue'
import {
    getEquipSetArmorSvg,
    getEquipSetArmsSvg, getEquipSetHandSvg,
    getEquipSetHelmetSvg, getEquipSetLegsSvg,
    getEquipSetNecklaceSvg, getEquipSetRingSvg,
} from '@/vue/icons/icons'
import { InventoryManager } from '@/data/inventoryManager'
import type {EnchantmentKind, EquipmentRarity} from '@game/character/items/enchantments'
import { Settings } from '@/settings/settings'
import ItemInfoOverlay from '@/vue/views/inventory/itemInfoOverlay.vue'
import { t } from '@/i18n'
import { AudioManager } from '@/babylon/audio/audioManager'
import { OnScreenMessageManager } from '@/gui/onScreenMessageManager'
import { ConsumableHelper } from '@/data/items/consumableHelper'
import {getItemDurabilityPercent, getItemDurabilityStatus, getItemImage, getItemTooltipData} from '@/vue/views/inventory/itemTooltip'
import {createPointerDoubleClickHandler} from '@/vue/views/inventory/usePointerDoubleClick'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'

type WeaponSetupType = 'primary' | 'secondary'
type WeaponSetupMarker = WeaponSetupType
type DurabilityStatus = 'worn' | 'warning' | 'danger' | 'critical'
type EquipSlotView = {
    rarity?: EquipmentRarity
    openEnchantSlots?: number
    customEnchantments?: readonly EnchantmentKind[]
    key: string
    className: string
    image: string | null
    emptyHtml: string
    markers: WeaponSetupMarker[]
    durabilityStatus: DurabilityStatus | null
    durabilityPercent: number | null
}

const emit = defineEmits(['close'])
const bag = useBag(() => { hideItemInfoOverlay(); handleInventorySlotPointerDown.cancel() })
const {tiles, rows, used, refreshBag} = bag
const equipSlotImages = ref({
    HEAD: null,
    NECKLACE: null,
    PAULDRONS: null,
    BODY: null,
    L_HAND: null,
    R_HAND: null,
    L_RING: null,
    R_RING: null,
    LEGS: null,
})
const inventorySlotImages = ref<string[]>([])

const EMPTY_ITEM_IMAGE = '/images/icons/buttons/btn_backpack.png'
const DOUBLE_CLICK_MS = 250
const WEAPON_SETUP_HOLD_MS = 500
const OVERLAY_CURSOR_OFFSET_X = 2
const OVERLAY_CURSOR_OFFSET_Y = 5

const dialogRef = ref(null)
const itemInfoOverlayRef = ref(null)
const inventoryActionButtonSize = ref(Settings.actionButtonSize)
const bindingConsumableCbId = ref<number | null>(null)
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
    itemInfoOverlay.value.showBindButton = sourceType === 'inventory' && item.isConsumable()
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

const resolveItemImage = (item) => getItemImage(item)

const resolveSlotImage = (slot) => {
    const item = MyPlayer.myChar?.equipSet?.get(slot)
    if (!item) {
        return null
    }
    return resolveItemImage(item)
}

const resolveEffectiveEquipSlot = (slot) => {
    if (slot !== 'L_HAND') {
        return slot
    }
    const rightHandItem = MyPlayer.myChar?.equipSet?.get('R_HAND')
    if (rightHandItem?.isTwoHanded()) {
        return 'R_HAND'
    }
    return slot
}

const refreshEquipSlotImages = () => {
    equipSlotImages.value.HEAD = resolveSlotImage('HEAD')
    equipSlotImages.value.NECKLACE = resolveSlotImage('NECKLACE')
    equipSlotImages.value.PAULDRONS = resolveSlotImage('PAULDRONS')
    equipSlotImages.value.BODY = resolveSlotImage('BODY')
    const rightHandItem = MyPlayer.myChar?.equipSet?.get('R_HAND')
    const rightHandImage = resolveSlotImage('R_HAND')
    const isTwoHandedWeaponEquipped = rightHandItem?.isTwoHanded()
    equipSlotImages.value.R_HAND = rightHandImage
    equipSlotImages.value.L_HAND = isTwoHandedWeaponEquipped ? rightHandImage : resolveSlotImage('L_HAND')
    equipSlotImages.value.L_RING = resolveSlotImage('L_RING')
    equipSlotImages.value.R_RING = resolveSlotImage('R_RING')
    equipSlotImages.value.LEGS = resolveSlotImage('LEGS')
    equipSlots.value = buildEquipSlots()
}

const refreshInventorySlotImages = () => {
    InventoryManager.sortInventory()

    inventorySlotImages.value = InventoryManager.inventory.map(resolveItemImage)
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
    itemInfoOverlay.value.showBindButton = liveItemInfo.sourceType === 'inventory' && item.isConsumable()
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

const getWeaponSetupMarkersForItem = (itemId): WeaponSetupMarker[] => {
    if (!Number.isFinite(Number(itemId))) {
        return []
    }

    const markers: WeaponSetupMarker[] = []
    const numericItemId = Number(itemId)
    const { primary, secondary } = storedWeaponSetups.value

    if (primary.rhand === numericItemId || primary.lhand === numericItemId) {
        markers.push('primary')
    }

    if (secondary.rhand === numericItemId || secondary.lhand === numericItemId) {
        markers.push('secondary')
    }

    return markers
}

const getWeaponSetupMarkersForEquipSlot = (slot) => {
    const effectiveSlot = resolveEffectiveEquipSlot(slot)
    const item = MyPlayer.myChar?.equipSet?.get(effectiveSlot)
    return getWeaponSetupMarkersForItem(item?.id)
}

const getWeaponSetupMarkersForInventorySlot = (index) => {
    const item = InventoryManager.inventory[index]
    return getWeaponSetupMarkersForItem(item?.id)
}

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

const getDurabilityStatusForEquipSlot = (slot): DurabilityStatus | null => {
    return getItemDurabilityStatus(MyPlayer.myChar?.equipSet?.get(resolveEffectiveEquipSlot(slot)))
}

const getDurabilityStatusForInventorySlot = (index): DurabilityStatus | null => {
    return getItemDurabilityStatus(InventoryManager.inventory[index])
}

const getDurabilityPercentForEquipSlot = (slot): number | null => {
    return getItemDurabilityPercent(MyPlayer.myChar?.equipSet?.get(resolveEffectiveEquipSlot(slot)))
}

const getDurabilityPercentForInventorySlot = (index): number | null => {
    return getItemDurabilityPercent(InventoryManager.inventory[index])
}

const buildEquipSlots = (): EquipSlotView[] => ([
    {
        key: 'HEAD',
        className: 'slot-helmet',
        image: equipSlotImages.value.HEAD,
        emptyHtml: getEquipSetHelmetSvg('icon-equipset icon-equipset-slot', 'icon-helmet'),
        markers: getWeaponSetupMarkersForEquipSlot('HEAD'),
        durabilityStatus: getDurabilityStatusForEquipSlot('HEAD'),
        durabilityPercent: getDurabilityPercentForEquipSlot('HEAD'),
    },
    {
        key: 'NECKLACE',
        className: 'slot-necklace',
        image: equipSlotImages.value.NECKLACE,
        emptyHtml: getEquipSetNecklaceSvg('icon-equipset icon-equipset-slot', 'icon-necklace'),
        markers: getWeaponSetupMarkersForEquipSlot('NECKLACE'),
        durabilityStatus: getDurabilityStatusForEquipSlot('NECKLACE'),
        durabilityPercent: getDurabilityPercentForEquipSlot('NECKLACE'),
    },
    {
        key: 'PAULDRONS',
        className: 'slot-arms-armor',
        image: equipSlotImages.value.PAULDRONS,
        emptyHtml: getEquipSetArmsSvg('icon-equipset icon-equipset-slot', 'icon-arms'),
        markers: getWeaponSetupMarkersForEquipSlot('PAULDRONS'),
        durabilityStatus: getDurabilityStatusForEquipSlot('PAULDRONS'),
        durabilityPercent: getDurabilityPercentForEquipSlot('PAULDRONS'),
    },
    {
        key: 'BODY',
        className: 'slot-body',
        image: equipSlotImages.value.BODY,
        emptyHtml: getEquipSetArmorSvg('icon-equipset icon-equipset-slot', 'icon-armor'),
        markers: getWeaponSetupMarkersForEquipSlot('BODY'),
        durabilityStatus: getDurabilityStatusForEquipSlot('BODY'),
        durabilityPercent: getDurabilityPercentForEquipSlot('BODY'),
    },
    {
        key: 'L_HAND',
        className: 'slot-left-hand',
        image: equipSlotImages.value.L_HAND,
        emptyHtml: getEquipSetHandSvg('icon-equipset icon-equipset-slot', 'icon-hand-left'),
        markers: getWeaponSetupMarkersForEquipSlot('L_HAND'),
        durabilityStatus: getDurabilityStatusForEquipSlot('L_HAND'),
        durabilityPercent: getDurabilityPercentForEquipSlot('L_HAND'),
    },
    {
        key: 'R_HAND',
        className: 'slot-right-hand',
        image: equipSlotImages.value.R_HAND,
        emptyHtml: getEquipSetHandSvg('icon-equipset icon-equipset-slot', 'icon-hand-right'),
        markers: getWeaponSetupMarkersForEquipSlot('R_HAND'),
        durabilityStatus: getDurabilityStatusForEquipSlot('R_HAND'),
        durabilityPercent: getDurabilityPercentForEquipSlot('R_HAND'),
    },
    {
        key: 'L_RING',
        className: 'slot-left-ring',
        image: equipSlotImages.value.L_RING,
        emptyHtml: getEquipSetRingSvg('icon-equipset icon-equipset-slot', 'icon-ring-left'),
        markers: getWeaponSetupMarkersForEquipSlot('L_RING'),
        durabilityStatus: getDurabilityStatusForEquipSlot('L_RING'),
        durabilityPercent: getDurabilityPercentForEquipSlot('L_RING'),
    },
    {
        key: 'R_RING',
        className: 'slot-right-ring',
        image: equipSlotImages.value.R_RING,
        emptyHtml: getEquipSetRingSvg('icon-equipset icon-equipset-slot', 'icon-ring-right'),
        markers: getWeaponSetupMarkersForEquipSlot('R_RING'),
        durabilityStatus: getDurabilityStatusForEquipSlot('R_RING'),
        durabilityPercent: getDurabilityPercentForEquipSlot('R_RING'),
    },
    {
        key: 'LEGS',
        className: 'slot-legs',
        image: equipSlotImages.value.LEGS,
        emptyHtml: getEquipSetLegsSvg('icon-equipset icon-equipset-slot', 'icon-legs'),
        markers: getWeaponSetupMarkersForEquipSlot('LEGS'),
        durabilityStatus: getDurabilityStatusForEquipSlot('LEGS'),
        durabilityPercent: getDurabilityPercentForEquipSlot('LEGS'),
    },
]).map(slot => {
    const item = MyPlayer.myChar?.equipSet?.get(resolveEffectiveEquipSlot(slot.key))
    return {...slot, weapon: item?.cbType === 'W' ? item.weaponCategory || 'weapon' : undefined, rarity: item?.rarity, openEnchantSlots: item?.openEnchantSlots, customEnchantments: item?.customEnchantments}
})

const weaponSetupImages = {
    get primary() {
        return getWeaponSetupImage('primary')
    },
    get secondary() {
        return getWeaponSetupImage('secondary')
    },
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

const onBindConsumableClick = () => {
    const liveItemInfo = getLiveItemInfoForOverlay()
    if (liveItemInfo?.sourceType !== 'inventory' || !liveItemInfo.item.isConsumable()) {
        return
    }

    bindingConsumableCbId.value = liveItemInfo.item.cbId
    ActionButtonsManager.startActionButtonCapture(completeConsumableBinding)
    emit('close')
}

const completeConsumableBinding = (index) => {
    if (bindingConsumableCbId.value === null || index < 1 || index > ActionButtonsManager.getSlotCount()) {
        return
    }

    ActionButtonsManager.setConsumableBindingForIndex(index, bindingConsumableCbId.value)
    cancelConsumableBinding()
}

const cancelConsumableBinding = () => {
    bindingConsumableCbId.value = null
    ActionButtonsManager.stopActionButtonCapture()
}

const onConsumableBindingKeyDown = (event) => {
    if (bindingConsumableCbId.value === null) {
        return
    }

    if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        cancelConsumableBinding()
        return
    }

    const match = /^F(10|[1-9])$/.exec(event.key)
    if (!match) {
        return
    }

    event.preventDefault()
    event.stopImmediatePropagation()
    completeConsumableBinding(Number(match[1]))
}

const onInventoryDoubleClick = (index) => {
    hideItemInfoOverlay()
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

const getWeaponSetupImage = (setupType) => {
    if (setupType === 'primary') {
        return '/images/icons/buttons/btn_romanian1.png'
    }

    return '/images/icons/buttons/btn_romanian2.png'
}

const clearWeaponSetupHoldTimer = (setupType) => {
    const state = weaponSetupPointerState[setupType]
    if (state.holdTimer) {
        clearTimeout(state.holdTimer)
        state.holdTimer = null
    }
}

const onWeaponSetupPointerDown = (setupType, event) => {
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
    if (state.pointerId !== null && event?.pointerId !== state.pointerId) {
        return
    }

    const wasHeld = state.held
    clearWeaponSetupHoldTimer(setupType)
    state.held = false
    state.pointerId = null
    weaponSetupPressed.value[setupType] = false

    if (!wasHeld) {
        equipWeaponSetup(setupType)
    }
}

const cancelWeaponSetupPointer = (setupType) => {
    const state = weaponSetupPointerState[setupType]
    clearWeaponSetupHoldTimer(setupType)
    state.held = false
    state.pointerId = null
    weaponSetupPressed.value[setupType] = false
}

const handleSlotPointerDown = createPointerDoubleClickHandler(onclick, onDoubleClick, DOUBLE_CLICK_MS)
const handleInventorySlotPointerDown = createPointerDoubleClickHandler(onInventoryClick, onInventoryDoubleClick, DOUBLE_CLICK_MS)

const handleInventoryScroll = () => {
    handleInventorySlotPointerDown.cancel()
    hideItemInfoOverlay()
}

onMounted(() => {
    window.addEventListener('keydown', onConsumableBindingKeyDown, true)
})

onUnmounted(() => {
    window.removeEventListener('keydown', onConsumableBindingKeyDown, true)
    cancelConsumableBinding()
    handleSlotPointerDown.cancel()
    handleInventorySlotPointerDown.cancel()
    cancelWeaponSetupPointer('primary')
    cancelWeaponSetupPointer('secondary')
})

const openDialog = () => {
    cancelConsumableBinding()
    hideItemInfoOverlay()
    refreshInventoryActionButtonSize()
    refreshStoredWeaponSetups()
    refreshEquipSlotImages()
    refreshInventorySlotImages()
}

const closeDialog = () => {
    bag.cancel()
    cancelConsumableBinding()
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
.consumable-bind-dialog-layer {
    position: fixed;
    inset: 0;
    z-index: 1100;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
}

.consumable-bind-dialog {
    width: min(320px, calc(100vw - 32px));
    height: auto;
    min-height: auto;
    pointer-events: auto;
}

.consumable-bind-dialog .dialog-surface {
    min-height: auto;
}

.consumable-bind-dialog .dialog-content {
    margin-bottom: var(--space-md);
}
</style>
