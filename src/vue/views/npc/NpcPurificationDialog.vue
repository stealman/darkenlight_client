<template>
    <GameDialog
        ref="dialogRef"
        backdrop-class="inventory-dialog-backdrop"
        window-class="adaptive inventory-dialog-window npc-purification-window"
        :close-on-backdrop="false"
        :data-click-sound="!pendingAttempt || inspectedItem ? 'self' : undefined"
        @backdrop-click="closeOrDismissDetails"
        @close="closeOrDismissDetails"
    >
        <template #header>
            <div class="purification-header">
                <h2 class="ui-text-gradient">{{ t(enchanting ? 'vendor.enchanting' : `${props.mode}.title`) }}</h2>
                <button type="button" class="dialog-button" :disabled="pendingAttempt" @click="closeDialog">
                    <span class="ui-text-gradient--button-state">{{ t('common.close') }}</span>
                </button>
            </div>
        </template>

        <div class="purification-layout">
            <section v-if="merging" class="purification-inventory merge-inventory" :aria-label="t('enchanting.essences')" :inert="pendingAttempt">
                <h3 class="ui-text-gradient">{{ t('enchanting.essences') }}</h3>
                <label v-for="group in merge.groups" :key="group.cbId" class="enchantment-option"
                    :class="{'enchantment-option--selected': merge.group?.cbId === group.cbId}">
                    <input type="radio" name="merge-essence" :checked="merge.group?.cbId === group.cbId"
                        :disabled="!group.options.length" @change="merge.select(group.cbId)" />
                    <span class="item-icon-frame enchantment-essence-icon">
                        <img :src="getItemImage(group.item)" alt="" />
                    </span>
                    <span class="enchantment-choice-text">
                        <span class="enchantment-choice-name">{{ group.item.name }} <small>T{{ group.tier }}</small></span>
                        <span v-if="group.options.length" class="enchantment-choice-effect" :style="{color: `rgb(var(${group.effect.color}))`}">
                            {{ group.effect.label }} {{ group.effect.value }}
                        </span>
                        <span v-else class="purification-hint">{{ t('essenceMerge.capped') }}</span>
                    </span>
                    <strong class="enchantment-choice-cost">×{{ group.available }}</strong>
                </label>
                <p v-if="!merge.groups.length && pendingRequest === null && !merge.error" class="purification-empty">
                    {{ t('essenceMerge.empty') }}
                </p>
            </section>
            <section v-else class="purification-inventory" :aria-label="t('vendor.inventory')" :inert="pendingAttempt"
                @scroll="inspectedItem && hideDetails()">
                <div v-for="{label, items, images} in availableGroups" :key="label" class="purification-grid">
                    <h3 class="ui-text-gradient">{{ t(label) }}</h3>
                    <Backpack
                        :slot-count="items.length"
                        :items="items"
                        :slot-images="images"
                        :get-markers="() => []"
                        :get-stack-count="() => null"
                        :get-durability-status="index => getItemDurabilityStatus(items[index])"
                        :get-durability-percent="index => getItemDurabilityPercent(items[index])"
                        :get-slot-action-label="index => t('purification.inspectItem', {item: items[index].name ?? t('inventory.unknownItem')})"
                        :tooltip-active-slot-index="items.findIndex(item => item.id === inspectedItem?.id)"
                        @slot-activate="(index, event) => onItemClick(items[index].id, event)"
                    />
                </div>
                <p v-if="!availableGroups.length && eligibleItemIds && !listError" class="purification-empty">
                    {{ t(`${props.mode}.${selectedItem ? 'noOtherItems' : 'noEligibleItems'}`) }}
                </p>
            </section>

            <section class="purification-selection" :aria-label="t(`${props.mode}.selectedItem`)">
                <template v-if="merging">
                    <template v-if="merge.group && merge.option && merge.result">
                        <div class="purification-item">
                            <img :src="getItemImage(merge.group.item)" width="50" height="50" alt="" />
                            <div class="purification-item-text">
                                <p class="purification-item-name">{{ merge.group.item.name }} · T{{ merge.group.tier }}</p>
                                <p class="purification-hint">{{ merge.result.label }}</p>
                            </div>
                        </div>
                        <div class="merge-count">
                            <span>{{ t('essenceMerge.count') }}</span>
                            <button class="dialog-button" type="button" :aria-label="t('essenceMerge.less')"
                                :disabled="pendingAttempt || !merge.index" @click="merge.adjust(-1)">−</button>
                            <strong>{{ merge.option.quantity }} / {{ merge.group.available }}</strong>
                            <button class="dialog-button" type="button" :aria-label="t('essenceMerge.more')"
                                :disabled="pendingAttempt || merge.index + 1 >= merge.group.options.length" @click="merge.adjust(1)">+</button>
                        </div>
                        <div class="merge-power" aria-live="polite">
                            <span class="purification-hint">{{ t('essenceMerge.power') }}</span>
                            <div>{{ merge.group.effect.value }} <span aria-hidden="true">→</span>
                                <strong :style="{color: `rgb(var(${merge.result.color}))`}">{{ merge.result.value }}</strong>
                            </div>
                            <small v-if="merge.option.value === merge.group.maximum">{{ t('essenceMerge.maximum') }}</small>
                        </div>
                        <p class="purification-hint">{{ t('essenceMerge.rule') }}</p>
                    </template>
                    <div v-else class="purification-item purification-item--empty">
                        <img src="/images/icons/buttons/btn_essence_merge.png" width="82" height="82" alt="" />
                        <p v-if="merge.groups.length && !merge.success && !merge.error" class="purification-hint">{{ t('essenceMerge.choose') }}</p>
                    </div>
                </template>
                <div v-else class="purification-item" :class="{'purification-item--empty': !selectedItem}" :data-rarity="selectedItem?.rarity">
                    <button
                        v-if="selectedItem"
                        type="button"
                        class="inventory-item-slot purification-slot"
                        :class="[
                            selectedDurability && `item-durability--${selectedDurability}`,
                            {'inventory-item-slot--tooltip-active': inspectedItem?.id === selectedItem.id},
                        ]"
                        :data-rarity="selectedItem.rarity"
                        :aria-label="t('purification.inspectItem', {item: selectedName})"
                        :disabled="pendingAttempt"
                        @click="onItemClick(selectedItem.id, $event)"
                    >
                        <img :src="getItemImage(selectedItem)" class="inventory-item-image" draggable="false" alt="" />
                        <ItemSlotPips :count="selectedItem.openEnchantSlots" :custom="selectedItem.customEnchantments" />
                        <span v-if="selectedDurability" class="item-durability-indicator"
                            :style="{width: `${getItemDurabilityPercent(selectedItem)}%`}" />
                    </button>
                    <div v-else class="inventory-item-slot purification-slot" aria-hidden="true"></div>
                    <div v-if="selectedItem" class="purification-item-text">
                        <p class="purification-item-name">{{ selectedName }}</p>
                        <p v-if="selectedGroup" class="purification-hint">{{ t(selectedGroup.label) }}</p>
                        <button type="button" class="purification-return" :disabled="pendingAttempt" @click="returnItem">
                            {{ t('purification.returnItem') }}
                        </button>
                    </div>
                    <p v-else-if="availableGroups.length" class="purification-hint">{{ t(`${props.mode}.chooseItem`) }}</p>
                </div>

                <fieldset v-if="essences.length" class="enchantment-essences" :disabled="pendingAttempt">
                    <legend>{{ t('enchanting.essences') }}</legend>
                    <div class="enchantment-options">
                        <label v-for="{option, item, effect} in essences" :key="option.essenceId" class="enchantment-option"
                            :class="{'enchantment-option--selected': essenceId === option.essenceId}">
                            <input v-model="essenceId" type="radio" name="enchanting-essence" :value="option.essenceId" />
                            <span class="item-icon-frame enchantment-essence-icon">
                                <img :src="getItemImage(item)" alt="" />
                            </span>
                            <span class="enchantment-choice-text">
                                <span class="enchantment-choice-name">{{ item.name }} <small>T{{ option.tier }}</small></span>
                                <span class="enchantment-choice-effect" :style="{color: `rgb(var(${effect.color}))`}">
                                    {{ effect.label }} {{ effect.value }}
                                </span>
                            </span>
                            <span class="enchantment-choice-cost">{{ t('enchanting.oneEssence') }}</span>
                        </label>
                    </div>
                </fieldset>
                <p v-else-if="enchanting && quote" class="purification-hint enchantment-no-essences">{{ t('enchanting.noEssences') }}</p>

                <dl v-if="quote && (!enchanting || essences.length)" class="purification-terms">
                    <div class="purification-term">
                        <dt>{{ t(`${props.mode}.cost`) }}</dt>
                        <dd class="purification-amount purification-gold">
                            <strong class="ui-gold-text-gradient">{{ GoldManager.formatGoldAmount(quote.gold) }}</strong>
                            <img :src="GOLD_ICON_URL" :alt="t('currency.gold')" />
                        </dd>
                    </div>
                    <div class="purification-term purification-material">
                        <dt class="purification-amount">
                            <img :src="`/images/items/${quote.material.img}.png`" alt="" />
                            <span>{{ getLocalizedItemName('R', quote.material.name) }}</span>
                        </dt>
                        <dd>
                            <strong>{{ t('purification.materialRequired', {quantity: quote.material.quantity}) }}</strong>
                            <small :class="{'purification-problem': ownedMaterial < quote.material.quantity}">
                                {{ t('purification.materialOwned', {quantity: ownedMaterial}) }}
                            </small>
                        </dd>
                    </div>
                    <div v-if="'chance' in quote" class="purification-term purification-chance">
                        <dt>{{ t('purification.chance') }}</dt>
                        <dd><strong>{{ quote.chance }} %</strong></dd>
                    </div>
                </dl>

                <div v-if="resultText || problem" class="purification-feedback" aria-live="polite">
                    <p v-if="resultText" class="purification-result"
                        :class="{'purification-success': applied || openedSlots || merge.success, 'purification-problem': openedSlots === 0}">
                        {{ resultText }}
                    </p>
                    <p v-if="problem" class="purification-problem">{{ t(problem) }}</p>
                </div>

                <div v-if="pendingAttempt" class="purification-progress">
                    <span aria-hidden="true">{{ t(`${props.mode}.inProgress`) }}</span>
                    <div class="loading-progress-track" role="progressbar" :aria-label="t(`${props.mode}.inProgress`)"
                        :aria-valuenow="pendingRequest === null ? undefined : 100">
                        <div class="loading-progress-fill" :style="{animationDuration: `${ENCHANTING_DURATION_MS}ms`}"
                            @animationend.self="submitAttempt"></div>
                    </div>
                </div>
                <button v-else-if="quote && (!enchanting || essences.length)" type="button" class="dialog-button purification-confirm"
                    :disabled="!canConfirm" @click="confirmAttempt">
                    <span class="ui-text-gradient--button-state">{{ t(`${props.mode}.confirm`) }}</span>
                </button>
            </section>
        </div>

        <template #overlay>
            <ItemInfoOverlay
                v-if="inspectedItem && itemDetails"
                ref="itemDetailsRef"
                :item-info="itemDetails"
                context="PURIFICATION"
                :x="detailsPosition.x"
                :y="detailsPosition.y"
                :action-button-size="0"
                @close="hideDetails"
                @content-resized="onItemInfoOverlayContentResized"
            >
                <template v-if="inspectedItem.id !== selectedId" #actions>
                    <button ref="chooseItemButton" type="button" class="dialog-button purification-tooltip-action"
                        :disabled="pendingAttempt" @click.stop="selectItem(inspectedItem.id)">
                        <span class="ui-text-gradient--button-state">{{ t(`${props.mode}.selectItem`) }}</span>
                    </button>
                </template>
            </ItemInfoOverlay>
        </template>
    </GameDialog>
</template>

<script setup lang="ts">
import {computed, nextTick, onMounted, onUnmounted, reactive, ref} from 'vue'
import {AudioManager} from '@/babylon/audio/audioManager'
import {InventoryManager} from '@/data/inventoryManager'
import {MyPlayer} from '@/data/myPlayer'
import {getLocalizedItemName} from '@/data/items/item'
import {NpcInteractionManager} from '@/data/npcInteractionManager'
import {GOLD_ICON_URL, GoldManager} from '@/gui/goldManager'
import {t} from '@/i18n'
import type {NpcEnchantingResultData, NpcEssenceMergeResultData, NpcPurificationResultData} from '@/network/messageIfs'
import {useEssenceMerge} from './useEssenceMerge'
import GameDialog from '@/vue/views/GameDialog.vue'
import Backpack from '@/vue/views/inventory/backpack.vue'
import ItemInfoOverlay from '@/vue/views/inventory/itemInfoOverlay.vue'
import ItemSlotPips from '@/vue/views/inventory/ItemSlotPips.vue'
import {formatEnchantment, getItemDurabilityPercent, getItemDurabilityStatus, getItemImage, getItemTooltipData} from '@/vue/views/inventory/itemTooltip'
import {useItemInfoOverlayPosition} from '@/vue/views/inventory/useItemInfoOverlayPosition'
import {createPointerDoubleClickHandler} from '@/vue/views/inventory/usePointerDoubleClick'

const props = withDefaults(defineProps<{npcId: number, mode?: 'purification' | 'enchanting' | 'essenceMerge'}>(), {mode: 'purification'})
const emit = defineEmits<{close: []}>()
const ENCHANTING_DURATION_MS = 3000
const inventoryVersion = ref(0)
const selectedId = ref<number | null>(null)
const essenceId = ref<number | null>(null)
const pendingRequest = ref<number | null>(null)
const pendingAttempt = ref(false)
const state = ref<NpcPurificationResultData | NpcEnchantingResultData | null>(null)
const eligibleItemIds = ref<Set<number> | null>(null)
const listError = ref<string>()
const dialogRef = ref<InstanceType<typeof GameDialog> | null>(null)
const itemDetailsRef = ref<HTMLElement | null>(null)
const chooseItemButton = ref<HTMLButtonElement | null>(null)
const detailsPosition = ref({itemId: null as number | null, visible: false, x: 0, y: 0})
let refreshNeeded = false
let stopProcessSound: (() => void) | undefined
const enchanting = computed(() => props.mode === 'enchanting')
const merging = computed(() => props.mode === 'essenceMerge')
const merge = reactive(useEssenceMerge())
const resultEvent = `ui:npc-${props.mode}-result`

const itemGroups = computed(() => {
    inventoryVersion.value
    return [
        {label: 'vendor.equipment', items: [...MyPlayer.myChar.equipSet.values()]},
        {label: 'interface.bag', items: [...InventoryManager.inventory]},
    ]
})
const inventory = computed(() => itemGroups.value.flatMap(group => group.items))
const selectedGroup = computed(() => itemGroups.value.find(group => group.items.some(item => item.id === selectedId.value)))
const selectedItem = computed(() => selectedGroup.value?.items.find(item => item.id === selectedId.value))
const selectedName = computed(() => selectedItem.value?.name ?? t('inventory.unknownItem'))
const selectedDurability = computed(() => getItemDurabilityStatus(selectedItem.value))
const availableGroups = computed(() => itemGroups.value.flatMap(group => {
    const items = group.items.filter(item => item.id !== selectedId.value && eligibleItemIds.value?.has(item.id))
    return items.length ? [{label: group.label, items, images: items.map(getItemImage)}] : []
}))
const inspectedItem = computed(() => detailsPosition.value.visible
    ? inventory.value.find(item => item.id === detailsPosition.value.itemId &&
        (item.id === selectedId.value || eligibleItemIds.value?.has(item.id)))
    : undefined)
const itemDetails = computed(() => inspectedItem.value ? getItemTooltipData(inspectedItem.value) : null)
const {clampItemInfoOverlayPosition, onItemInfoOverlayContentResized} = useItemInfoOverlayPosition(
    detailsPosition, itemDetailsRef, () => dialogRef.value?.windowRef,
)
const quote = computed(() => merging.value ? merge.quote : state.value?.quote)
const applied = computed(() => state.value && 'applied' in state.value ? state.value.applied : undefined)
const openedSlots = computed(() => state.value && 'openedSlots' in state.value ? state.value.openedSlots : undefined)
const essences = computed(() => {
    if (!quote.value || !('options' in quote.value)) return []
    return quote.value.options.flatMap(option => {
        const item = inventory.value.find(stored => stored.id === option.essenceId)
        const effect = formatEnchantment(option.kind, option.value, selectedItem.value?.weaponCategory)
        return item && effect ? [{option, item, effect}] : []
    })
})
const ownedMaterial = computed(() => {
    inventoryVersion.value
    return quote.value ? InventoryManager.getTotalResourceItemCountByType(quote.value.material.id) : 0
})
const missingPayment = computed(() => {
    if (!quote.value || (enchanting.value && !essences.value.length)) return
    if (GoldManager.gold.value < quote.value.gold) return 'messages.notEnoughGold'
    if (ownedMaterial.value < quote.value.material.quantity) return `${props.mode}.notEnoughMaterial`
})
const problem = computed(() => pendingAttempt.value
    ? undefined
    : merging.value ? merge.error ?? missingPayment.value
    : state.value?.error ?? (selectedItem.value ? missingPayment.value : listError.value))
const canConfirm = computed(() =>
    !pendingAttempt.value && (merging.value || !!selectedItem.value) && !!quote.value && !missingPayment.value && pendingRequest.value === null
    && (!enchanting.value || essences.value.some(({option}) => option.essenceId === essenceId.value)))
const resultText = computed(() => {
    if (pendingAttempt.value) return
    if (merge.success) return t('essenceMerge.done', {effect: `${merge.success.label} ${merge.success.value}`})
    if (applied.value) {
        const effect = formatEnchantment(applied.value.kind, applied.value.value, selectedItem.value?.weaponCategory)
        if (effect) return t('enchanting.applied', {effect: `${effect.label} ${effect.value}`})
    }
    if (openedSlots.value === undefined) return
    if (openedSlots.value === 0) return t('purification.failed')
    return t(openedSlots.value === 1 ? 'purification.openedOne' : 'purification.openedMany', {count: openedSlots.value})
})

function showDetails(itemId: number, pointer: {clientX: number, clientY: number}) {
    if (inspectedItem.value?.id === itemId) {
        hideDetails()
        return
    }
    detailsPosition.value = {itemId, visible: true, x: pointer.clientX + 8, y: pointer.clientY + 8}
    nextTick(clampItemInfoOverlayPosition)
}

function hideDetails() {
    detailsPosition.value.visible = false
    handleItemClick.cancel()
}

function closeOrDismissDetails() {
    if (inspectedItem.value) hideDetails()
    else closeDialog()
}

function closeDialog() {
    if (!pendingAttempt.value) emit('close')
}

const handleItemClick = createPointerDoubleClickHandler(showDetails, (itemId: number) => {
    if (itemId === selectedId.value) {
        returnItem()
    } else {
        selectItem(itemId)
    }
})

function onItemClick(itemId: number, event: MouseEvent) {
    if (pendingAttempt.value) return
    if (event.detail === 0 && !event.clientX && !event.clientY) {
        const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
        handleItemClick.cancel()
        showDetails(itemId, {clientX: bounds.right, clientY: bounds.top})
        if (inspectedItem.value?.id === itemId) nextTick(() => chooseItemButton.value?.focus())
        return
    }
    handleItemClick(itemId, event)
}

function sendRequest(itemId?: number, quoteId?: number) {
    pendingRequest.value = enchanting.value
        ? NpcInteractionManager.requestEnchanting(props.npcId, itemId, quoteId, quoteId !== undefined ? essenceId.value ?? undefined : undefined)
        : NpcInteractionManager.requestPurification(props.npcId, itemId, quoteId)
}

function refreshEligibleItems() {
    if (pendingRequest.value !== null) {
        refreshNeeded = true
        return
    }
    refreshNeeded = false
    if (merging.value) pendingRequest.value = NpcInteractionManager.requestEssenceMerge(props.npcId)
    else sendRequest(enchanting.value ? selectedId.value ?? undefined : undefined)
}

function selectItem(itemId: number) {
    if (pendingAttempt.value || itemId === selectedId.value || !eligibleItemIds.value?.has(itemId)
        || !inventory.value.some(item => item.id === itemId)) return
    hideDetails()
    selectedId.value = itemId
    essenceId.value = null
    state.value = null
    if (enchanting.value) AudioManager.playBackpackHandle2()
    sendRequest(itemId)
}

function returnItem() {
    if (pendingAttempt.value || selectedId.value === null) return
    clearSelection()
    if (enchanting.value) AudioManager.playBackpackHandle2()
}

function clearSelection() {
    hideDetails()
    selectedId.value = null
    essenceId.value = null
    state.value = null
}

function confirmAttempt() {
    if (!canConfirm.value) return
    hideDetails()
    pendingAttempt.value = true
    stopProcessSound = AudioManager.playPurificationProcess()
}

function submitAttempt() {
    if (!pendingAttempt.value || pendingRequest.value !== null || !quote.value) return
    stopProcessSound?.()
    stopProcessSound = undefined
    if ('attempt' in quote.value) pendingRequest.value = NpcInteractionManager.requestEssenceMerge(props.npcId, quote.value.attempt)
    else if (selectedId.value !== null) sendRequest(selectedId.value, quote.value.id)
}

function onInventoryUpdated(event: Event) {
    if (merging.value) {
        inventoryVersion.value++
        if (!pendingAttempt.value) refreshEligibleItems()
        return
    }
    const previousInventory = inventory.value
    inventoryVersion.value++
    if (pendingAttempt.value) return

    const {changedItemIds} = (event as CustomEvent<{changedItemIds: number[]}>).detail
    if (selectedId.value !== null) {
        if (!selectedItem.value) {
            clearSelection()
        } else if (changedItemIds.includes(selectedId.value) && !enchanting.value) {
            state.value = null
            sendRequest(selectedId.value)
            return
        }
    }

    const relevantChange = [...previousInventory, ...inventory.value].some(item => changedItemIds.includes(item.id)
        && (item.cbType === 'W' || item.cbType === 'A'
            || (enchanting.value && selectedId.value !== null && item.cbType === 'R' && item.essenceValue > 0)))
    if (!changedItemIds.length || relevantChange) refreshEligibleItems()
}

function onResult(event: Event) {
    const result = (event as CustomEvent<NpcPurificationResultData | NpcEnchantingResultData | NpcEssenceMergeResultData>).detail
    if (result.npcId !== props.npcId || result.requestId !== pendingRequest.value) return
    pendingAttempt.value = false
    pendingRequest.value = null
    if ('groups' in result) {
        merge.receive(result)
        if (refreshNeeded) refreshEligibleItems()
        return
    }
    eligibleItemIds.value = new Set(result.eligibleItemIds)
    listError.value = result.itemId === undefined ? result.error : undefined
    if (result.itemId === selectedId.value) {
        state.value = result
        if (applied.value || !essences.value.some(({option}) => option.essenceId === essenceId.value)) essenceId.value = null
    }
    if (refreshNeeded) refreshEligibleItems()
}

onMounted(() => {
    window.addEventListener('ui:inventory-updated', onInventoryUpdated)
    window.addEventListener(resultEvent, onResult)
    refreshEligibleItems()
})

onUnmounted(() => {
    stopProcessSound?.()
    handleItemClick.cancel()
    window.removeEventListener('ui:inventory-updated', onInventoryUpdated)
    window.removeEventListener(resultEvent, onResult)
})

defineExpose({pendingAttempt})
</script>

<style scoped>
:global(.npc-purification-window.inventory-dialog-window) {
    width: min(960px, 94vw);
    max-width: 94vw;
}
.purification-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
    width: 100%;
    padding-inline: var(--space-sm) var(--space-xs);
    box-sizing: border-box;
}
.purification-header h2 { margin: 0; font-size: 1.15rem; }
.purification-header .dialog-button { padding: var(--space-compact) var(--space-md); }
.purification-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-self: stretch;
    gap: var(--space-md);
    width: 100%;
    padding: var(--space-xs) var(--space-md) var(--space-md);
    box-sizing: border-box;
    color: var(--paper);
}
.purification-inventory, .purification-selection {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    padding: var(--space-md);
    min-width: 0;
    overflow-y: auto;
    border: var(--edge);
    border-radius: var(--radius-sm);
    background: rgba(var(--ui-darkest), 0.3);
}
.purification-grid { flex: none; }
.purification-grid h3 { margin: 0 0 var(--space-xs); font-size: 1rem; text-align: center; }
.purification-grid :deep(.inventory-panel) { width: 100%; height: auto; padding: 0; }
.purification-grid :deep(.inventory-grid-wrapper) { height: auto; overflow: visible; }
.purification-grid :deep(.inventory-grid) {
    grid-template-columns: repeat(auto-fill, minmax(clamp(52px, 6vw, 60px), 1fr));
    gap: var(--space-compact);
}
.purification-grid :deep(button.inventory-item-slot) { touch-action: manipulation; }
.purification-empty {
    margin: auto;
    padding: var(--space-md) 0;
    color: rgba(var(--ui-base), 0.8);
    text-align: center;
    font-size: var(--font-small);
}
.purification-selection { overflow-wrap: anywhere; }
.purification-item {
    display: flex;
    align-items: center;
    gap: var(--space-md);
    min-width: 0;
    padding: 0 0 var(--space-md);
    border-bottom: var(--edge);
}
.purification-item--empty {
    justify-content: center;
    flex-direction: column;
    flex: 1;
    text-align: center;
    border: 0;
    padding: 0;
}
.purification-slot { width: clamp(62px, 12vw, 82px); flex: 0 0 auto; touch-action: manipulation; }
div.purification-slot { cursor: var(--ui-cursor-default); opacity: 0.78; }
div.purification-slot::after {
    content: '';
    width: 22%;
    aspect-ratio: 1;
    border: var(--edge);
    transform: rotate(45deg);
    box-shadow: inset 0 0 0 3px rgba(var(--ui-darkest), 0.7);
    pointer-events: none;
}
button.purification-slot:focus-visible { outline: 2px solid var(--gold); outline-offset: -2px; }
.purification-item-text { min-width: 0; text-align: left; }
.purification-item-name { font-weight: 700; font-size: 1rem; line-height: 1.25; }
[data-rarity="green"] > .purification-item-text { color: rgb(var(--ui-success)); }
[data-rarity="blue"] > .purification-item-text { color: rgb(var(--ui-item-quality-prefix)); }
.purification-return {
    margin-top: var(--space-xs);
    padding: var(--space-xs) 0;
    border: 0;
    background: none;
    color: var(--paper);
    font: inherit;
    cursor: var(--ui-cursor-pointer);
    text-decoration: underline;
    text-underline-offset: 3px;
}
.purification-return:disabled { opacity: 0.45; }
.purification-item-name, .purification-hint, .purification-result, .purification-problem { margin: 0; }
.purification-hint { color: rgba(var(--ui-base), 0.8); font-size: var(--font-small); }
.purification-feedback { text-align: center; font-size: 0.85rem; }
.purification-feedback p + p { margin-top: var(--space-xs); }
.purification-success { color: rgb(var(--ui-success)); }
.purification-problem { color: rgb(var(--ui-danger)); }
.purification-terms { margin: 0; font-size: 0.85rem; }
.purification-term {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    padding: var(--space-compact) 0;
    text-align: left;
}
.purification-term dd { margin: 0; text-align: right; flex-shrink: 0; }
.purification-amount { display: flex; align-items: center; gap: var(--space-compact); }
.purification-amount img { width: 19px; height: 19px; object-fit: contain; flex: 0 0 auto; }
.purification-material small { display: block; opacity: 0.85; font-size: var(--font-small); }
.purification-chance {
    margin-top: var(--space-xs);
    padding: var(--space-sm) var(--space-sm);
    border-radius: 2px;
    background: rgba(var(--gui-gold), 0.08);
}
.purification-chance dd { color: var(--gold); font-size: 1rem; }
.enchantment-essences {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
}
.enchantment-essences legend {
    padding: 0 0 var(--space-xs);
    font-weight: 700;
    font-size: var(--font-small);
}
.enchantment-options {
    display: grid;
    gap: var(--space-xs);
    padding: var(--space-2xs);
    overflow: auto;
}
.enchantment-option {
    position: relative;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: var(--space-sm);
    align-items: center;
    padding: var(--space-xs) var(--space-sm) var(--space-xs) var(--space-xs);
    border: var(--edge);
    border-radius: var(--radius-sm);
    background: rgba(var(--ui-menu-backdrop), 0.36);
    cursor: var(--ui-cursor-pointer);
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
}
.enchantment-option:not(.enchantment-option--selected):not(:has(input:disabled)):hover {
    border-color: rgba(var(--ui-base), 0.45);
    background: rgba(var(--ui-menu-backdrop), 0.18);
}
.enchantment-option--selected {
    border-color: rgba(var(--gui-gold), 0.72);
    background: linear-gradient(110deg, rgba(var(--gui-gold), 0.16), rgba(var(--ui-dark), 0.6));
}
.enchantment-option:has(input:focus-visible) {
    outline: 2px solid var(--gold);
    outline-offset: -2px;
}
.enchantment-option input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
}
.enchantment-essence-icon {
    display: grid;
    place-items: center;
    width: 35px;
    height: 35px;
}
.enchantment-essence-icon img { width: 30px; height: 30px; object-fit: contain; }
.enchantment-choice-text { display: grid; gap: var(--space-2xs); min-width: 0; text-align: left; }
.enchantment-choice-name { font-size: var(--font-small); font-weight: 700; }
.enchantment-choice-name small { color: rgba(var(--ui-base), 0.78); white-space: nowrap; }
.enchantment-choice-effect, .enchantment-choice-cost { font-size: var(--font-small); }
.enchantment-choice-cost { white-space: nowrap; color: var(--gold); }
.enchantment-no-essences { text-align: center; padding: var(--space-compact) 0; }
.merge-inventory { gap: var(--space-xs); }
.merge-inventory h3 { margin: 0 0 var(--space-xs); font-size: 1rem; text-align: center; }
.merge-inventory .enchantment-option--selected {
    background: linear-gradient(110deg, rgba(var(--gui-gold), 0.1), rgba(var(--ui-menu-backdrop), 0.65));
    box-shadow: inset 3px 0 var(--gold);
}
.merge-inventory .enchantment-option:has(input:disabled) { opacity: 0.65; cursor: var(--ui-cursor-default); }
.merge-count { display: flex; align-items: center; gap: var(--space-sm); font-size: 0.9rem; }
.merge-count span { margin-right: auto; }
.merge-count strong { white-space: nowrap; font-variant-numeric: tabular-nums; }
.merge-count button { width: 34px; min-height: 34px; padding: 0; font-size: 1.15rem; }
.merge-count button:disabled { opacity: 0.5; }
.merge-power {
    display: grid;
    gap: var(--space-xs);
    padding: var(--space-sm);
    border: var(--edge);
    border-radius: var(--radius-sm);
    background: rgba(var(--gui-gold), 0.08);
    text-align: center;
}
.merge-power strong { font-size: 1.2rem; }
.merge-power div span { margin-inline: var(--space-sm); }
.merge-power small, .merge-power div span { color: var(--gold); }
.purification-confirm, .purification-tooltip-action { padding: var(--space-sm) var(--space-md); }
.purification-confirm:not(:disabled) {
    border-image-source: var(--gui-selected);
    background-image: var(--gui-selected-surface);
}
.purification-confirm:active:not(:disabled) {
    border-image-source: var(--gui-pressed);
    background-image: var(--gui-pressed-surface);
}
.purification-progress {
    display: grid;
    align-content: center;
    gap: var(--space-xs);
    min-height: 36px;
    text-align: center;
}
.purification-progress .loading-progress-fill {
    transition: none;
    transform-origin: left center;
    animation: purification-progress linear both;
}
@keyframes purification-progress {
    from { transform: scaleX(0); }
    to { transform: scaleX(1); }
}
@media (min-width: 561px) {
    :global(.npc-purification-window > .dialog-surface > .dialog-content) { max-height: min(580px, 70dvh); }
    .purification-layout { min-height: min(330px, 45dvh); }
    .purification-layout :deep(.inventory-item-image) { width: 94%; height: 94%; object-fit: contain; }
    .enchantment-essences { display: flex; flex-direction: column; min-height: 100px; }
}
@media (max-width: 560px) {
    :global(.npc-purification-window.inventory-dialog-window) { max-height: 92dvh; }
    .purification-layout {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-sm);
        padding: var(--space-2xs) var(--space-compact) var(--space-compact);
        overflow: auto;
        min-height: min(268px, 68dvh);
        max-height: calc(92dvh - 60px);
    }
    .purification-inventory, .purification-selection { padding: var(--space-sm); }
    .purification-selection { gap: var(--space-sm); overflow: visible; }
    .purification-inventory { max-height: min(40dvh, calc(50vw + 3rem)); }
    .enchantment-options { max-height: min(230px, 30dvh); }
    .purification-grid :deep(.inventory-grid) { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .purification-item--empty { min-height: 120px; }
    .purification-term { padding-block: var(--space-xs); }
}
</style>
