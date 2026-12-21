<template>
    <GameDialog
        ref="dialogRef"
        backdrop-class="inventory-dialog-backdrop"
        window-class="adaptive inventory-dialog-window crafting-dialog-window"
        content-class="crafting-dialog-content"
        :close-on-backdrop="false"
        @backdrop-click="onBackdropClick"
        @close="closeDialog"
    >
        <div class="inventory-content-shell crafting-content-shell">
                    <div class="crafting-recipes-section">
                        <div v-if="recipes.length === 0" class="crafting-empty-state">
                            {{ t('crafting.noRecipes') }}
                        </div>

                        <div v-else class="crafting-recipe-list">
                            <template v-for="(recipe, index) in recipes" :key="getRecipeKey(recipe, index)">
                                <div
                                    class="crafting-recipe-row"
                                    :class="{ 'crafting-recipe-row-selected': selectedRecipeIndex === index }"
                                    @click="selectRecipe(index)"
                                >
                                    <button
                                        class="item-icon-frame crafting-result-icon-button"
                                        :class="{ 'crafting-result-icon-button--selected': selectedRecipeIndex === index }"
                                        type="button"
                                        @pointerdown.stop
                                        @click.stop="onResultIconClick(recipe.item, index, $event)"
                                    >
                                        <img
                                            :class="['crafting-result-icon', { 'crafting-result-icon--selected': selectedRecipeIndex === index }]"
                                            :src="resolveItemImage(recipe.item)"
                                            :alt="resolveItemName(recipe.item)"
                                        />
                                        <ItemSlotPips :count="getOpenEnchantSlots(recipe.item.atts)" :custom="getCustomEnchantments(recipe.item.atts)" />
                                    </button>

                                    <div class="crafting-result-summary">
                                        <div
                                            class="crafting-result-name"
                                            :class="{ 'crafting-result-name-disabled': getRecipeCraftableQty(recipe) <= 0 }"
                                        >
                                            <span :class="{ 'ui-text-gradient': getRecipeCraftableQty(recipe) > 0 }">{{ resolveRecipeName(recipe) }}</span>
                                        </div>
                                        <div v-if="getRecipeCraftableQty(recipe) > 0" class="crafting-result-note">
                                            {{ t('crafting.craftable') }}: {{ getRecipeCraftableQty(recipe) }}
                                        </div>
                                        <div v-else class="crafting-result-note crafting-result-note-missing">
                                            {{ t('crafting.noResources') }}
                                        </div>
                                    </div>

                                        <div class="crafting-ingredients">
                                            <div
                                                v-for="(ingredient, ingredientIndex) in recipe.ing"
                                            :key="getIngredientKey(ingredient, ingredientIndex)"
                                            class="crafting-ingredient-chip"
                                        >
                                            <img
                                                class="crafting-ingredient-icon"
                                                :src="resolveItemImage(ingredient.res)"
                                                :alt="resolveItemName(ingredient.res)"
                                            />
                                            <span
                                                class="crafting-ingredient-name"
                                                :class="{
                                                    'crafting-ingredient-name-missing': isIngredientQuantityMissing(ingredient, index),
                                                    'ui-text-gradient': !isIngredientQuantityMissing(ingredient, index),
                                                }"
                                            >
                                                {{ resolveItemName(ingredient.res) }}
                                            </span>
                                            <span
                                                :class="[
                                                    'crafting-ingredient-qty',
                                                    'ui-text-gradient',
                                                    {
                                                        'crafting-ingredient-qty--selected': selectedRecipeIndex === index,
                                                        'ui-text-gradient--accent': selectedRecipeIndex === index,
                                                    },
                                                ]"
                                            >
                                                {{ getDisplayedIngredientQuantity(ingredient, index) }}
                                            </span>
                                            <span
                                                class="crafting-ingredient-owned"
                                                :class="{ 'crafting-ingredient-owned-missing': isIngredientQuantityMissing(ingredient, index) }"
                                            >
                                                ({{ ingredient.inventoryQty }})
                                            </span>
                                        </div>
                                    </div>
                                    <div
                                        v-if="Number(recipe.price) > 0"
                                        :class="['crafting-ingredient-chip', 'crafting-price-chip', { 'crafting-price-chip--selected': selectedRecipeIndex === index }]"
                                    >
                                        <span class="crafting-price-value ui-gold-text-gradient">{{ getDisplayedRecipePrice(recipe, index) }}</span>
                                        <img class="crafting-price-icon" src="/images/icons/gold-coin.png" :alt="t('currency.gold')" />
                                    </div>
                                </div>
                            </template>
                        </div>
                    </div>

                    <div
                        class="crafting-selection-row"
                        :class="{ 'crafting-selection-row-empty': !selectedRecipe }"
                        :style="{ '--inventory-action-btn-size': `${craftingActionButtonSize}px` }"
                    >
                        <div class="crafting-selection-summary">
                            <img
                                v-if="selectedRecipe && Settings.getDeviceType() === 'DESKTOP'"
                                class="crafting-selection-preview"
                                :src="resolveItemImage(selectedRecipe.item)"
                                alt=""
                                draggable="false"
                            />
                            <div class="crafting-selection-label">
                                <div class="crafting-selection-title">
                                    <span :class="{ 'ui-text-gradient': selectedRecipe }">{{ selectedRecipe ? resolveRecipeName(selectedRecipe) : '' }}</span>
                                </div>
                                <div v-if="selectedRecipe?.qualityMin != null && selectedRecipe?.qualityMax != null" class="crafting-selection-note">
                                    {{ t('crafting.qualityRange', {min: selectedRecipe.qualityMin, max: selectedRecipe.qualityMax}) }}
                                </div>
                                <div v-else-if="!selectedRecipe" class="crafting-selection-note crafting-selection-note-muted">
                                    {{ recipes.length > 0 ? t('crafting.selectRecipe') : t('crafting.noRecipes') }}
                                </div>
                            </div>
                        </div>

                        <div class="crafting-selection-controls">
                            <template v-if="selectedRecipe && selectedRecipeCraftableQty > 0">
                                <div class="crafting-selection-slider-panel">
                                    <div class="crafting-selection-slider-row">
                                        <span class="crafting-selection-boundary">{{ selectedRecipeMinQuantity }}</span>
                                        <input
                                            class="range-slider crafting-selection-slider"
                                            type="range"
                                            :min="selectedRecipeMinQuantity"
                                            :max="selectedRecipeCraftableQty"
                                            :step="selectedRecipeStep"
                                            :value="selectedRecipeQuantity"
                                            style="zoom: 1.5;"
                                            @pointerdown.stop
                                            @click.stop
                                            @input="onSelectedRecipeSliderInput"
                                        />
                                        <span class="crafting-selection-boundary">{{ selectedRecipeCraftableQty }}</span>
                                    </div>
                                    <div class="crafting-selection-current"><span class="ui-text-gradient">{{ selectedRecipeQuantity }}</span></div>
                                </div>
                                <button
                                    class="dialog-button inventory-action-button crafting-selection-action-button"
                                    type="button"
                                    @pointerdown.prevent.stop
                                    @click.stop="onConfirmSelectedRecipe"
                                >
                                    <img class="action-icon" src="/images/icons/buttons/btn_ok.png" :alt="t('crafting.confirmCraft')" />
                                </button>
                            </template>
                            <button
                                class="dialog-button inventory-action-button crafting-selection-action-button"
                                type="button"
                                @pointerdown.prevent.stop
                                @click.stop="onCancelSelectionAction"
                            >
                                <img class="action-icon" src="/images/icons/buttons/btn_stop.png" :alt="t(selectedRecipe ? 'crafting.cancelSelection' : 'common.close')" />
                            </button>
                        </div>
                    </div>
        </div>

        <template #overlay>
            <ItemInfoOverlay
                v-if="itemInfoOverlay.visible"
                ref="itemInfoOverlayRef"
                :item-info="itemInfoOverlay"
                context="CRAFTING"
                :x="itemInfoOverlay.x"
                :y="itemInfoOverlay.y"
                :action-button-size="craftingActionButtonSize"
                @close="hideItemInfoOverlay"
            />
        </template>
    </GameDialog>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { CraftingInitMenuData, CraftingRecipe, ItemTO } from '@/network/messageIfs'
import { t } from '@/i18n'
import { AudioManager } from '@/babylon/audio/audioManager'
import { CraftingManager } from '@/data/crafting/craftingManager'
import { Settings } from '@/settings/settings'
import ItemInfoOverlay from '@/vue/views/inventory/itemInfoOverlay.vue'
import ItemSlotPips from '@/vue/views/inventory/ItemSlotPips.vue'
import {getCustomEnchantments, getOpenEnchantSlots} from '@/data/items/item'
import { getItemTooltipData } from '@/vue/views/inventory/itemTooltip'
import GameDialog from '@/vue/views/GameDialog.vue'

const emit = defineEmits(['close'])

const EMPTY_ITEM_IMAGE = '/images/icons/buttons/btn_backpack.png'
const OVERLAY_PADDING = 4
const OVERLAY_CURSOR_OFFSET_X = 2
const IGNORE_BACKDROP_CLICK_AFTER_OPEN_MS = 350

type CraftingIngredientWithInventoryQty = CraftingRecipe['ing'][number] & {
    inventoryQty?: number
}

type CraftingRecipeWithCraftableQty = CraftingRecipe & {
    craftableQty?: number
}

const dialogRef = ref(null)
const itemInfoOverlayRef = ref<{ getBoundingClientRect?: () => DOMRect } | null>(null)
const craftingMenuData = ref<CraftingInitMenuData | null>(null)
const craftingActionButtonSize = ref(Settings.actionButtonSize)
const openedAt = ref(0)
const selectedRecipeIndex = ref<number | null>(null)
const selectedRecipeQuantity = ref(1)
const lastSelectedRecipeSliderTickAt = ref(0)

const itemInfoOverlay = ref({
    visible: false,
    x: 0,
    y: 0,
    sourceKey: null as string | null,
    name: '',
    quality: null as number | null,
    durability: null as number | null,
    durabilityMax: null as number | null,
    quantity: null as number | null,
    weaponCategory: null as string | null,
    durabilityDisplay: null as string | null,
})

const recipes = computed(() => craftingMenuData.value?.recipes ?? [])
const selectedRecipe = computed(() => {
    if (selectedRecipeIndex.value === null) {
        return null
    }

    return recipes.value[selectedRecipeIndex.value] ?? null
})

const itemTypeLocalizationSections: Record<string, string> = {
    W: 'weapons',
    A: 'armors',
    J: 'jewels',
    T: 'trinkets',
    R: 'resources',
}

const hideItemInfoOverlay = () => {
    itemInfoOverlay.value.visible = false
    itemInfoOverlay.value.sourceKey = null
    itemInfoOverlay.value.name = ''
    itemInfoOverlay.value.quality = null
    itemInfoOverlay.value.durability = null
    itemInfoOverlay.value.durabilityMax = null
    itemInfoOverlay.value.quantity = null
    itemInfoOverlay.value.weaponCategory = null
    itemInfoOverlay.value.durabilityDisplay = null
}

const refreshCraftingActionButtonSize = () => {
    craftingActionButtonSize.value = Settings.actionButtonSize
}

const resolveItemName = (item: ItemTO | null | undefined) => {
    if (!item?.name) {
        return t('inventory.unknownItem')
    }

    const section = itemTypeLocalizationSections[item.tp]
    if (section) {
        const sectionKey = `items.${section}.${item.name}`
        const sectionName = t(sectionKey)
        if (sectionName !== sectionKey) {
            return sectionName
        }
    }

    const directName = t(item.name)
    return directName === item.name ? item.name : directName
}

const resolveItemImage = (item: Partial<ItemTO> & { imgUrl?: string | null } | null | undefined) => {
    const imagePath = item?.imgUrl || (item?.img ? `images/items/${item.img}.png` : null)
    if (!imagePath) {
        return EMPTY_ITEM_IMAGE
    }

    return imagePath.startsWith('/') ? imagePath : `/${imagePath}`
}

const getItemAttribute = (item: ItemTO | null | undefined, key: string) => {
    const atts = item?.atts as Map<string, number | string> | Record<string, number | string> | undefined
    if (!atts) {
        return null
    }
    if (atts instanceof Map) {
        return atts.get(key) ?? null
    }
    return atts[key] ?? null
}

const getRecipeKey = (recipe: CraftingRecipe, index: number) => `${recipe.item?.cb ?? 'item'}-${recipe.skill ?? 'skill'}-${index}`

const resolveRecipeName = (recipe: CraftingRecipe) => {
    const quantity = recipe.outputQuantity ?? 1
    return `${quantity > 1 ? `${quantity}× ` : ''}${resolveItemName(recipe.item)}`
}

const getIngredientKey = (ingredient: CraftingIngredientWithInventoryQty, index: number) => `${ingredient.res?.cb ?? 'res'}-${index}`

const getRecipeCraftableQty = (recipe: CraftingRecipeWithCraftableQty) => {
    const craftableQty = Number(recipe?.craftableQty)
    return Number.isFinite(craftableQty) && craftableQty >= 0 ? craftableQty : 0
}

const getDisplayedRecipePrice = (recipe: CraftingRecipe, recipeIndex: number) => {
    const price = Number(recipe.price)
    if (!Number.isFinite(price)) {
        return recipe.price
    }

    const quantity = selectedRecipeIndex.value === recipeIndex ? selectedRecipeQuantity.value : 1
    return price * quantity
}

const getDisplayedIngredientQuantity = (ingredient: CraftingIngredientWithInventoryQty, recipeIndex: number) => {
    const quantity = Number(ingredient.qty)
    if (!Number.isFinite(quantity)) {
        return ingredient.qty
    }

    const multiplier = selectedRecipeIndex.value === recipeIndex ? selectedRecipeQuantity.value : 1
    return quantity * multiplier
}

const isIngredientQuantityMissing = (ingredient: CraftingIngredientWithInventoryQty, recipeIndex: number) =>
    Number(ingredient.inventoryQty ?? 0) < Number(getDisplayedIngredientQuantity(ingredient, recipeIndex))

const getQuantityStep = (quantity: number) => {
    if (!Number.isFinite(quantity) || quantity <= 100) {
        return 1
    }
    if (quantity <= 1000) {
        return 5
    }
    return 25
}

const selectedRecipeCraftableQty = computed(() => {
    if (!selectedRecipe.value) {
        return 0
    }

    return getRecipeCraftableQty(selectedRecipe.value)
})

const selectedRecipeStep = computed(() => {
    const maximum = selectedRecipeCraftableQty.value
    const step = getQuantityStep(maximum)
    return (maximum - selectedRecipeMinQuantity.value) % step === 0 ? step : 1
})

const selectedRecipeMinQuantity = computed(() => 1)

const selectRecipe = (recipeIndex: number) => {
    if (!recipes.value[recipeIndex]) {
        return
    }

    AudioManager.playGuiButtonClick()
    if (selectedRecipeIndex.value !== recipeIndex) {
        hideItemInfoOverlay()
    }

    selectedRecipeIndex.value = recipeIndex
}

const clampItemInfoOverlayPosition = () => {
    const dialogRect = dialogRef.value?.windowRef?.getBoundingClientRect?.()
    const overlayRect = itemInfoOverlayRef.value?.getBoundingClientRect?.()
    if (!dialogRect || !overlayRect) {
        return
    }

    const minX = dialogRect.left + OVERLAY_PADDING
    const minY = dialogRect.top + OVERLAY_PADDING
    const maxX = dialogRect.right - overlayRect.width - OVERLAY_PADDING
    const maxY = dialogRect.bottom - overlayRect.height - OVERLAY_PADDING

    itemInfoOverlay.value.x = Math.max(minX, Math.min(itemInfoOverlay.value.x, maxX))
    itemInfoOverlay.value.y = Math.max(minY, Math.min(itemInfoOverlay.value.y, maxY))
}

const showItemInfoOverlay = (item: ItemTO, sourceKey: string, pointer: PointerEvent | MouseEvent) => {
    itemInfoOverlay.value.visible = true
    itemInfoOverlay.value.sourceKey = sourceKey
    itemInfoOverlay.value.x = pointer.clientX + OVERLAY_CURSOR_OFFSET_X
    itemInfoOverlay.value.y = pointer.clientY
    const isEquipment = item.tp === 'W' || item.tp === 'A'
    Object.assign(itemInfoOverlay.value, getItemTooltipData(item), {
        name: resolveItemName(item),
        quality: isEquipment ? 1 : null,
        durability: null,
        durabilityMax: null,
        durabilityDisplay: isEquipment ? 'N/A' : null,
    })

    nextTick(() => {
        clampItemInfoOverlayPosition()
    })
}

const onResultIconClick = (item: ItemTO, recipeIndex: number, event: PointerEvent | MouseEvent) => {
    selectRecipe(recipeIndex)

    const sourceKey = `recipe-${recipeIndex}`
    if (itemInfoOverlay.value.visible && itemInfoOverlay.value.sourceKey === sourceKey) {
        hideItemInfoOverlay()
        return
    }

    showItemInfoOverlay(item, sourceKey, event)
}

const onSelectedRecipeSliderInput = (event: Event) => {
    selectedRecipeQuantity.value = Number((event.target as HTMLInputElement).value)
    const now = Date.now()
    if ((now - lastSelectedRecipeSliderTickAt.value) < 100) {
        return
    }

    lastSelectedRecipeSliderTickAt.value = now
    AudioManager.playGuiTick()
}

const clearSelectedRecipe = () => {
    selectedRecipeIndex.value = null
    selectedRecipeQuantity.value = 1
    hideItemInfoOverlay()
}

const onConfirmSelectedRecipe = () => {
    if (!selectedRecipe.value || selectedRecipeCraftableQty.value <= 0 || selectedRecipeQuantity.value < 1) {
        return
    }

    AudioManager.playGuiButtonClick()
    CraftingManager.submitCraftRequest(selectedRecipe.value, selectedRecipeQuantity.value)
    closeDialog(false)
}

const onCancelSelectedRecipe = () => {
    if (!selectedRecipe.value) {
        return
    }

    AudioManager.playGuiButtonClick()
    clearSelectedRecipe()
}

const onCancelSelectionAction = () => {
    if (selectedRecipe.value) {
        onCancelSelectedRecipe()
        return
    }

    AudioManager.playGuiButtonClick()
    closeDialog()
}

const openDialog = (data: CraftingInitMenuData) => {
    craftingMenuData.value = data
    refreshCraftingActionButtonSize()
    openedAt.value = Date.now()
    clearSelectedRecipe()
}

const closeDialog = (returnToNpc = true) => {
    hideItemInfoOverlay()
    emit('close', returnToNpc ? craftingMenuData.value?.npcId : undefined)
}

const onBackdropClick = () => {
    if ((Date.now() - openedAt.value) < IGNORE_BACKDROP_CLICK_AFTER_OPEN_MS) {
        return
    }

    closeDialog()
}

watch(selectedRecipeCraftableQty, (craftableQty) => {
    if (craftableQty <= 0) {
        selectedRecipeQuantity.value = 0
        return
    }

    if (selectedRecipeQuantity.value < selectedRecipeMinQuantity.value) {
        selectedRecipeQuantity.value = selectedRecipeMinQuantity.value
        return
    }

    if (selectedRecipeQuantity.value > craftableQty) {
        selectedRecipeQuantity.value = craftableQty
    }
})

watch(selectedRecipeIndex, () => {
    const craftableQty = selectedRecipeCraftableQty.value
    const type = craftingMenuData.value?.type
    const selectMaximum = type === 'NPC_RESOURCES'
    selectedRecipeQuantity.value = selectMaximum ? craftableQty : craftableQty > 0 ? 1 : 0
})

defineExpose({
    openDialog,
})
</script>

<style scoped>
.crafting-dialog-window { min-height: auto; }
.crafting-dialog-content { display: flex; align-items: center; justify-content: center; padding: 0; }
.crafting-content-shell { display: flex; flex-direction: column; width: 100%; max-height: min(600px, 85vh); overflow: hidden; box-sizing: border-box; padding: var(--space-sm); gap: var(--space-md); }
.crafting-recipes-section { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; }
.crafting-empty-state { padding: var(--space-xl) var(--space-md); text-align: center; color: rgb(var(--ui-dark)); }
.crafting-recipe-list { display: flex; flex-direction: column; }

.crafting-selection-row {
    border: 1px solid rgba(var(--ui-darker), 0.65);
    border-radius: 0;
    background: var(--wash-hover);
}

.crafting-recipe-row {
    display: grid;
    grid-template-columns: 46px minmax(140px, 1fr) minmax(0, 1.6fr) max-content;
    gap: var(--space-md);
    align-items: center;
    min-height: 46px;
    padding: var(--space-xs) var(--space-sm);
    border-bottom: 1px solid rgba(var(--ui-darker), 0.65);
    color: var(--paper);
    cursor: var(--ui-cursor-pointer);
}

.crafting-recipe-row:hover { background: var(--wash-light); }
.crafting-recipe-row-selected { background: var(--wash-hover); }
.crafting-recipe-row:last-child { border-bottom: 0; }
.crafting-result-summary,
.crafting-selection-summary,
.crafting-selection-label,
.crafting-ingredients,
.crafting-ingredient-chip,
.crafting-selection-controls,
.crafting-selection-slider-row { min-width: 0; }

.crafting-result-name,
.crafting-selection-title {
    font-size: 14px;
    font-weight: 700;
    line-height: 1.15;
    color: var(--paper);
    text-align: left;
    word-break: break-word;
}

.crafting-result-note,
.crafting-selection-note {
    font-size: var(--font-small);
    line-height: 1.15;
    text-align: left;
    color: rgb(var(--ui-dark));
}

.crafting-selection-title { font-size: 16px; line-height: 1.25; }
.crafting-selection-note { font-size: 13px; }
.crafting-result-note { margin-top: var(--space-2xs); }
.crafting-selection-note { margin-top: var(--space-2xs); white-space: nowrap; }
.crafting-result-name-disabled { color: rgb(var(--ui-darker)); font-weight: 400; }
.crafting-selection-note-muted,
.crafting-selection-current-disabled { color: rgb(var(--ui-darkest)); }
.crafting-result-note-missing,
.crafting-ingredient-name-missing,
.crafting-ingredient-owned-missing { color: rgb(var(--ui-danger)); }

.crafting-result-icon-button {
    position: relative;
    --item-slot-pip-size: 7px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    margin: 0;
    padding: 0;
    cursor: var(--ui-cursor-pointer);
}

.crafting-result-icon-button:is(:hover, :focus-visible, .crafting-result-icon-button--selected) { border-image-source: var(--gui-slot-selected); }
.crafting-result-icon { width: 88%; height: 88%; object-fit: contain; pointer-events: none; }
.crafting-result-icon--selected { animation: inventory-tooltip-item-image-pulse 1.2s ease-in-out infinite; }
.crafting-ingredients { display: flex; flex-wrap: wrap; gap: var(--space-xs) var(--space-md); align-items: center; justify-content: center; }
.crafting-ingredient-chip { display: inline-flex; align-items: center; gap: var(--space-xs); color: var(--paper); }
.crafting-ingredient-icon { width: 28px; height: 28px; object-fit: contain; flex: 0 0 auto; }
.crafting-price-chip { justify-self: end; gap: var(--space-xs); }
.crafting-price-chip--selected { transform-origin: center; animation: crafting-selected-price-pulse 1.2s ease-in-out infinite; }
.crafting-price-value { font-size: 15px; }
.crafting-price-icon { width: 19px; height: 19px; object-fit: contain; flex: 0 0 auto; }
.crafting-ingredient-name { font-size: 13px; line-height: 1.15; }
.crafting-ingredient-qty { font-size: 15px; font-weight: 700; text-align: center; }
.crafting-ingredient-qty--selected { --ui-text-gradient-accent: var(--ui-accent-red); transform-origin: center; animation: crafting-selected-price-pulse 1.2s ease-in-out infinite; }
.crafting-selection-boundary,
.crafting-selection-current { font-weight: 700; color: var(--paper); text-align: center; }

@keyframes crafting-selected-price-pulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.25); }
}
.crafting-ingredient-owned,
.crafting-selection-boundary { font-size: var(--font-small); }
.crafting-ingredient-owned { color: rgb(var(--ui-dark)); }
.crafting-selection-boundary { min-width: 12px; }
.crafting-selection-current { min-width: 32px; font-size: 16px; line-height: 1.25; }

.crafting-selection-row { display: flex; align-items: center; gap: var(--space-lg); flex-wrap: nowrap; padding: var(--space-md) var(--space-md); flex: 0 0 auto; }
.crafting-selection-row-empty { opacity: 0.8; }
.crafting-selection-row-empty .crafting-selection-title { display: none; }
.crafting-selection-summary { flex: 1 1 0; display: flex; align-items: center; gap: var(--space-md); }
.crafting-selection-preview {
    flex: none;
    width: calc(var(--inventory-action-btn-size) + 2 * var(--space-sm));
    aspect-ratio: 1;
    margin-block: calc(-1 * var(--space-sm));
    object-fit: contain;
    filter: drop-shadow(0 2px 3px var(--shadow-heavy));
}
.crafting-selection-note-muted { margin-top: 0; color: rgb(var(--ui-dark)); font-size: 16px; line-height: 1.25; }
.crafting-selection-controls { display: flex; align-items: center; gap: var(--space-md); flex: 0 1 auto; }
.crafting-selection-slider-panel { flex: 0 1 188px; min-width: 0; }
.crafting-selection-slider-row,
.crafting-selection-action-button { flex: 0 0 auto; }
.crafting-selection-slider-row { display: flex; align-items: center; gap: var(--space-md); }
.crafting-selection-slider { flex: 1 1 auto; }

@media (max-width: 600px) {
    .crafting-selection-row { flex-direction: column; align-items: stretch; gap: var(--space-sm); }
    .crafting-selection-controls { justify-content: flex-end; }
    .crafting-selection-slider { min-width: 0; }
}

@media (min-height: 700px) {
    .crafting-recipe-row { grid-template-columns: 54px minmax(160px, 1fr) minmax(0, 1.6fr) max-content; min-height: 58px; padding-block: var(--space-xs); }
    .crafting-result-icon-button { width: 48px; height: 48px; }
    .crafting-ingredient-icon { width: 30px; height: 30px; }
}
</style>
