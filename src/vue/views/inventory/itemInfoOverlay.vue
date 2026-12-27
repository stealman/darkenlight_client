<template>
    <div
        ref="overlayRootRef"
        class="inventory-item-overlay"
        :data-rarity="itemInfo.rarity"
        :class="{
            'inventory-item-overlay--equipment': equipmentCategoryLabel || itemInfo.armorStats || itemInfo.jewelStats,
        }"
        :style="{
            left: `${x}px`,
            top: `${y}px`,
            '--inventory-action-btn-size': `${actionButtonSize}px`,
        }"
        @click="onOverlayClick"
    >
        <div class="inventory-item-overlay-name">
            <span class="inventory-item-overlay-name-text">
                <span v-if="displayItemQualityPrefix" class="inventory-item-overlay-quality-prefix">{{ displayItemQualityPrefix + ' ' }}</span><span class="ui-text-gradient">{{ displayItemBaseName }}</span>
            </span>
            <span v-if="displayItemQuantity" class="inventory-item-overlay-name-quantity">({{ displayItemQuantity }})</span>
        </div>

        <p v-if="itemInfo.description" class="item-resource-description">
            {{ itemInfo.description }}
            <span v-if="itemInfo.essenceRange" class="essence-range">
                {{ itemInfo.essenceRange.label }} <span>{{ itemInfo.essenceRange.value }}</span>
            </span>
        </p>
        <div v-if="itemInfo.mealRows?.length" class="inventory-item-overlay-stats">
            <span v-for="row in itemInfo.mealRows" :key="row.label" :class="row.className">{{ row.label }} <strong :class="{'ui-text-gradient': row.className !== 'ui-tooltip-row--meal-experience'}">{{ row.value }}</strong></span>
        </div>

        <div v-if="itemInfo.quality || equipmentCategoryLabel" class="inventory-item-overlay-status-row">
            <div v-if="itemInfo.quality" :class="['inventory-item-overlay-dur', durabilityStatusClass]">{{ t('inventory.durability') }}: <strong>{{ itemInfo.durabilityDisplay ?? `${itemInfo.durability} / ${itemInfo.durabilityMax}` }}</strong></div>
            <span v-if="equipmentCategoryLabel" class="inventory-item-overlay-weapon-category">{{ equipmentCategoryLabel }}</span>
        </div>

        <div v-if="itemInfo.weaponAttack !== null" class="inventory-item-overlay-stats" :class="{'inventory-item-overlay-magic': itemInfo.weaponMagicStats?.length}">
            <span v-for="stat in itemInfo.weaponMagicStats" :key="stat.label">{{ stat.label }} <strong class="ui-text-gradient">{{ stat.value }}</strong></span>
            <span class="weapon-attack">{{ t('vendor.attack') }} <strong class="ui-text-gradient">{{ itemInfo.weaponAttack }}</strong></span>
            <span
                >{{ t('vendor.attackType') }} <strong class="ui-text-gradient">{{ formatDamageTypes(itemInfo.weaponDamageTypes) }}</strong></span
            >
            <span
                >{{ t('vendor.speed') }} <strong class="ui-text-gradient">{{ formatSpeed(itemInfo.weaponSpeed) }}</strong></span
            >
            <span v-if="isNonZero(itemInfo.weaponPrecision)"
                >{{ t('inventory.precision') }} <strong class="ui-text-gradient">{{ formatModifier(itemInfo.weaponPrecision) }}%</strong></span
            >
            <span v-if="isNonZero(itemInfo.weaponDefense)"
                >{{ t('inventory.defense') }} <strong class="ui-text-gradient">{{ formatModifier(itemInfo.weaponDefense) }}%</strong></span
            >
        </div>

        <div v-if="itemInfo.armorStats" class="inventory-item-overlay-stats">
            <span v-if="isNonZero(itemInfo.armorStats.precision)">{{ t('inventory.precision') }} <strong class="ui-text-gradient">{{ formatModifier(itemInfo.armorStats.precision) }}%</strong></span>
            <span v-if="isNonZero(itemInfo.armorStats.defense)">{{ t('inventory.defense') }} <strong class="ui-text-gradient">{{ formatModifier(itemInfo.armorStats.defense) }}%</strong></span>
            <span
                >{{ t('inventory.armor') }} <strong class="ui-text-gradient">{{ itemInfo.armorStats.pdef }}</strong></span
            >
            <span v-if="isNonZero(itemInfo.armorStats.arcaneInterference)"
                >{{ t('inventory.magicInterference') }} <strong class="ui-text-gradient">{{ itemInfo.armorStats.arcaneInterference }}</strong></span
            >
            <span v-if="isNonZero(itemInfo.armorStats.str)"
                >{{ t('character.strength') }} <strong class="ui-text-gradient">{{ formatModifier(itemInfo.armorStats.str) }}</strong></span
            >
            <span v-if="isNonZero(itemInfo.armorStats.agi)"
                >{{ t('character.agility') }} <strong class="ui-text-gradient">{{ formatModifier(itemInfo.armorStats.agi) }}</strong></span
            >
            <span v-if="isNonZero(itemInfo.armorStats.int)"
                >{{ t('character.intelligence') }} <strong class="ui-text-gradient">{{ formatModifier(itemInfo.armorStats.int) }}</strong></span
            >
            <span v-if="isNonZero(itemInfo.armorStats.wis)"
                >{{ t('character.wisdom') }} <strong class="ui-text-gradient">{{ formatModifier(itemInfo.armorStats.wis) }}</strong></span
            >
            <span v-if="isNonZero(itemInfo.armorStats.maxHp)"
                >{{ t('inventory.maxHealth') }} <strong class="ui-text-gradient">{{ formatModifier(itemInfo.armorStats.maxHp) }}</strong></span
            >
        </div>

        <div v-if="itemInfo.jewelStats" class="inventory-item-overlay-stats jewel-stats">
            <span v-if="itemInfo.jewelStats.defense != null">
                {{ t('items.jewelry.defense') }}
                <strong class="ui-text-gradient">{{ formatModifier(itemInfo.jewelStats.defense) }}</strong>
            </span>
            <span v-for="(stone, index) in itemInfo.jewelStats.stones" :key="index">
                {{ stone.label }}
                <strong v-if="stone.bonus" class="stone-bonus" :style="{color: `rgb(var(${stone.bonus.color}))`}">
                    <span>{{ stone.bonus.flat }}</span>
                    <span>{{ stone.bonus.percent }}</span>
                </strong>
            </span>
        </div>

        <table v-if="itemInfo.bonusRows?.length" class="inventory-item-overlay-bonuses">
            <tbody>
                <tr v-for="bonus in itemInfo.bonusRows" :key="bonus.kind" :style="{'--item-bonus-color': `var(${bonus.color})`}">
                    <th scope="row">{{ bonus.label }}</th>
                    <td>{{ bonus.value }}</td>
                </tr>
            </tbody>
        </table>

        <div v-if="hasVisibleActions || $slots.actions" class="inventory-item-overlay-interactive inventory-item-overlay-actions">
            <slot name="actions" />
            <button
                v-if="shouldShowDropButton"
                class="action-button inventory-action-button inventory-drop-button"
                type="button"
                @pointerdown.prevent.stop
                @click.stop="onDropItemClick"
            >
                <img class="action-icon" src="/images/icons/buttons/btn_drop.png" :alt="t('inventory.dropItem')" />
            </button>

            <button
                v-if="shouldShowSplitButton"
                class="action-button inventory-action-button inventory-split-button"
                type="button"
                @pointerdown.prevent.stop
                @click.stop="onSplitItemClick"
            >
                <img class="action-icon" src="/images/icons/buttons/btn_split.png" :alt="t('inventory.splitItem')" />
            </button>

            <button
                v-if="shouldShowMergeButton"
                class="action-button inventory-action-button inventory-merge-button"
                type="button"
                @pointerdown.prevent.stop
                @click.stop="onMergeItemClick"
            >
                <img class="action-icon" src="/images/icons/buttons/btn_stack.png" :alt="t('inventory.mergeItem')" />
            </button>

            <button
                v-if="shouldShowCampButton"
                class="action-button inventory-action-button inventory-camp-button"
                type="button"
                @pointerdown.prevent.stop
                @click.stop="onCreateCampClick"
            >
                <img class="action-icon" src="/images/icons/buttons/btn_camp.png" alt="Create camp" />
            </button>

            <button
                v-if="shouldShowBindButton"
                class="action-button inventory-action-button inventory-text-action-button"
                type="button"
                @pointerdown.prevent.stop
                @click.stop="onBindConsumableClick"
            >
                <img class="action-icon" src="/images/icons/buttons/btn_keybind.png" />
            </button>

            <button
                v-if="showSplitControls"
                class="dialog-button inventory-action-button"
                type="button"
                @pointerdown.prevent.stop
                @click.stop="onSplitConfirmClick"
            >
                <img class="action-icon" src="/images/icons/buttons/btn_ok.png" :alt="t('inventory.confirmSplit')" />
            </button>

            <button
                v-if="showSplitControls"
                class="dialog-button inventory-action-button"
                type="button"
                @pointerdown.prevent.stop
                @click.stop="onSplitCancelClick"
            >
                <img class="action-icon" src="/images/icons/buttons/btn_stop.png" :alt="t('inventory.cancelSplit')" />
            </button>
        </div>

        <div v-if="showSplitControls" class="inventory-item-overlay-interactive inventory-item-overlay-split-panel">
            <div class="inventory-item-overlay-split-controls">
                <span class="inventory-item-overlay-split-value">{{ splitMinQuantity }}</span>
                <input
                    ref="splitSliderRef"
                    v-model.number="splitQuantity"
                    class="range-slider inventory-item-overlay-split-slider"
                    type="range"
                    :aria-label="t('inventory.splitItem')"
                    :min="splitMinQuantity"
                    :max="splitMaxQuantity"
                    :step="splitStep"
                    style="zoom: 1.5"
                    @pointerdown.stop
                    @click.stop
                    @input="onSplitSliderInput"
                    @keydown="onSplitSliderKeydown"
                />
                <span class="inventory-item-overlay-split-value">{{ splitMaxQuantity }}</span>
            </div>
            <div class="inventory-item-overlay-split-current">{{ splitQuantity }}</div>
        </div>
    </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { AudioManager } from '@/babylon/audio/audioManager'
import { useI18n } from '@/i18n'
import { Settings } from '@/settings/settings'
import {getArmorCategoryLabel, getWeaponCategoryLabel} from '@/vue/views/inventory/itemTooltip'

const props = defineProps({
    itemInfo: {
        type: Object,
        required: true,
    },
    context: {
        type: String,
        required: true,
    },
    x: {
        type: Number,
        required: true,
    },
    y: {
        type: Number,
        required: true,
    },
    actionButtonSize: {
        type: Number,
        required: true,
    },
})

const emit = defineEmits(['close', 'drop-item', 'split-item', 'merge-item', 'create-camp', 'bind-consumable', 'content-resized'])
const overlayRootRef = ref(null)
const splitSliderRef = ref(null)
const showSplitControls = ref(false)
const keyboardSplitEnabled = Settings.getDeviceType() === 'DESKTOP'
const { t } = useI18n()
const damageTypeLabels = { PHYSICAL_SLASH: 'vendor.damageSlash', PHYSICAL_PIERCE: 'vendor.damagePierce', PHYSICAL_BLUNT: 'vendor.damageBlunt' }

const formatDamageTypes = (damageTypes) => {
    const values = Array.isArray(damageTypes) ? damageTypes : []
    return values.length ? values.map((type) => t(damageTypeLabels[type] ?? type)).join(' / ') : '-'
}

const formatSpeed = (speed) => {
    const milliseconds = Number(speed)
    return Number.isFinite(milliseconds) ? `${(milliseconds / 1000).toFixed(milliseconds % 100 === 0 ? 1 : 2)}s` : '-'
}

const isNonZero = (value) => Number(value ?? 0) !== 0

const formatModifier = (value) => {
    const number = Number(value)
    return `${number > 0 ? '+' : ''}${number}`
}

const durabilityStatusClass = computed(() => {
    const value = props.itemInfo?.durability
    if (value === null || value === undefined || value === '') {
        return props.itemInfo?.durabilityDisplay ? 'item-durability--worn' : ''
    }

    const durability = Number(value)
    if (!Number.isFinite(durability)) {
        return ''
    }
    if (durability < 5) return 'item-durability--critical'
    if (durability < 15) return 'item-durability--danger'
    if (durability < 25) return 'item-durability--warning'
    return 'item-durability--worn'
})

const shouldShowDropButton = computed(() => {
    return props.itemInfo.showDropButton === true && !showSplitControls.value
})

const displayItemName = computed(() => {
    return props.itemInfo?.name ?? t('inventory.unknownItem')
})

const displayItemQualityPrefix = computed(() => {
    const quality = Number(props.itemInfo?.quality)
    if (!Number.isFinite(quality) || quality < 90 || (!props.itemInfo.weaponCategory && !props.itemInfo.armorStats)) return ''
    const tier = quality >= 98 ? 'perfect' : quality >= 95 ? 'superior' : 'fine'
    return ['masculine', 'feminine', 'neuter', 'plural']
        .map(gender => t(`items.qualityPrefixes.${tier}.${gender}`))
        .find(prefix => displayItemName.value.startsWith(`${prefix} `)) ?? ''
})

const displayItemBaseName = computed(() => displayItemQualityPrefix.value
    ? displayItemName.value.slice(displayItemQualityPrefix.value.length + 1)
    : displayItemName.value)

const displayItemQuantity = computed(() => {
    const quantity = Number(props.itemInfo?.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0) {
        return null
    }
    return quantity
})

const weaponCategoryLabel = computed(() => {
    return getWeaponCategoryLabel(props.itemInfo?.weaponCategory)
})
const armorCategoryLabel = computed(() => {
    return getArmorCategoryLabel(props.itemInfo?.armorCategory)
})
const equipmentCategoryLabel = computed(() => weaponCategoryLabel.value || armorCategoryLabel.value)

const splitMaxQuantity = computed(() => {
    const quantity = Number(props.itemInfo.quantity)
    if (!Number.isFinite(quantity) || quantity <= 1) {
        return 0
    }
    return quantity - 1
})

const canSplitItem = computed(() => {
    return (props.itemInfo.showDropButton === true || props.itemInfo.showSplitButton === true) && splitMaxQuantity.value >= 1
})

const shouldShowSplitButton = computed(() => {
    return canSplitItem.value && !showSplitControls.value
})

const shouldShowMergeButton = computed(() => {
    return props.itemInfo.showMergeButton === true && !showSplitControls.value
})

const shouldShowCampButton = computed(() => {
    return props.itemInfo.showCampButton === true && !showSplitControls.value
})

const shouldShowBindButton = computed(() => {
    return props.itemInfo.showBindButton === true && !showSplitControls.value
})

const hasVisibleActions = computed(() => {
    return shouldShowDropButton.value
        || shouldShowSplitButton.value
        || shouldShowMergeButton.value
        || shouldShowCampButton.value
        || shouldShowBindButton.value
        || showSplitControls.value
})

const splitStep = computed(() => {
    const quantity = Number(props.itemInfo.quantity)
    if (keyboardSplitEnabled || !Number.isFinite(quantity) || quantity <= 100) {
        return 1
    }
    if (quantity <= 1000) {
        return 5
    }
    return 25
})

const splitMinQuantity = computed(() => {
    return splitStep.value
})

const splitQuantity = ref(splitMinQuantity.value)
const lastSplitSliderTickAt = ref(0)
let splitDigits = ''

const resetSplitControls = () => {
    showSplitControls.value = false
    splitQuantity.value = splitMinQuantity.value
    splitDigits = ''
}

const onDropItemClick = () => {
    emit('drop-item')
}

const onSplitItemClick = () => {
    if (!shouldShowSplitButton.value) {
        return
    }
    showSplitControls.value = !showSplitControls.value
    if (splitQuantity.value < splitMinQuantity.value) {
        splitQuantity.value = splitMinQuantity.value
    }
    if (splitQuantity.value > splitMaxQuantity.value) {
        splitQuantity.value = splitMaxQuantity.value
    }
}

const onMergeItemClick = () => {
    const itemId = Number(props.itemInfo.id)
    if (!Number.isFinite(itemId)) {
        return
    }
    emit('merge-item', { itemId })
    emit('close')
}

const onSplitConfirmClick = () => {
    const itemId = Number(props.itemInfo.id)
    if (!Number.isFinite(itemId)) {
        return
    }
    emit('split-item', { itemId, splitCount: splitQuantity.value })
    resetSplitControls()
    emit('close')
}

const onCreateCampClick = () => {
    emit('create-camp')
    emit('close')
}

const onBindConsumableClick = () => {
    emit('bind-consumable')
    emit('close')
}

const onSplitCancelClick = () => {
    resetSplitControls()
    emit('close')
}

const playSplitTick = () => {
    const now = Date.now()
    if (now - lastSplitSliderTickAt.value < 100) {
        return
    }
    lastSplitSliderTickAt.value = now
    AudioManager.playGuiTick()
}

const onSplitSliderInput = () => {
    splitDigits = ''
    playSplitTick()
}

const onSplitSliderKeydown = (event) => {
    if (!keyboardSplitEnabled || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
    if (/^[0-9]$/.test(event.key)) {
        splitDigits += event.key
    } else if (event.key === 'Backspace' && splitDigits) {
        splitDigits = splitDigits.slice(0, -1)
    } else {
        return
    }

    event.preventDefault()
    event.stopPropagation()
    const quantity = Math.min(splitMaxQuantity.value, Math.max(splitMinQuantity.value, Number(splitDigits)))
    if (quantity === splitQuantity.value) return
    splitQuantity.value = quantity
    playSplitTick()
}

const onOverlayClick = (event) => {
    const clickedControl = event?.target?.closest?.('button, input, select, textarea, a, [role="button"]')
    if (clickedControl) {
        return
    }
    emit('close')
}

watch(
    () => [props.itemInfo.id, props.itemInfo.quantity],
    () => {
        resetSplitControls()
    },
)

watch(canSplitItem, (canSplit) => {
    if (!canSplit) {
        resetSplitControls()
    }
})

watch(showSplitControls, (visible) => {
    nextTick(() => {
        if (visible && keyboardSplitEnabled) splitSliderRef.value?.focus({ preventScroll: true })
        emit('content-resized')
    })
})

defineExpose({
    getBoundingClientRect: () => overlayRootRef.value?.getBoundingClientRect?.(),
})
</script>

<style scoped>
.essence-range {
    display: flex;
    justify-content: space-between;
    gap: var(--space-sm);
    margin-top: 1lh;
}

.jewel-stats {
    grid-template-columns: 1fr;
    row-gap: var(--space-sm);
}

.stone-bonus {
    display: grid;
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}

.ui-tooltip-row--meal-duration,
.ui-tooltip-row--meal-experience,
.ui-tooltip-row--meal-duration + span,
.ui-tooltip-row--meal-experience + span {
    grid-column: 1;
}

.ui-tooltip-row--meal-experience,
.ui-tooltip-row--meal-experience strong {
    color: rgb(var(--ui-success));
}
</style>
