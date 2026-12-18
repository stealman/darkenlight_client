<template>
    <div class="character-actions-tab" @click="closeActionSelectionDialog">
        <div class="action-slots-list">
            <div
                v-for="slotIndex in actionButtonIndexes"
                :key="slotIndex"
                class="action-slot-row"
                :class="{ 'action-slot-row--empty': getSelectedActionName(slotIndex) === null }"
            >
                <div class="action-slot-label ui-text-gradient">F{{ slotIndex }}</div>
                <button
                    type="button"
                    class="action-slot-icon-shell"
                    :class="{
                        selected: selectedSlotIndex === slotIndex,
                        'action-slot-icon-shell--multiple': getBindingIcons(slotIndex).length > 1,
                    }"
                    @click.stop="openActionSelectionDialog(slotIndex)"
                >
                    <div v-if="getBindingIcons(slotIndex).length" class="action-slot-icon-stack">
                        <img
                            v-for="(icon, iconIndex) in getBindingIcons(slotIndex)"
                            :key="`${icon}-${iconIndex}`"
                            :src="icon"
                            :alt="`Action button ${slotIndex}`"
                            class="action-slot-icon"
                            :class="{ 'action-slot-item-icon': isItemIconUrl(icon) }"
                        />
                    </div>
                </button>
                <div class="action-slot-description">
                    <div
                        v-for="(description, descriptionIndex) in getBindingDescriptionParts(slotIndex)"
                        :key="descriptionIndex"
                        class="action-slot-description-line"
                    >
                        <strong v-if="description.title" :class="actionTitleClass(getSelectedActionName(slotIndex))">{{ description.title }}</strong><span>{{ description.rest }}</span>
                    </div>
                </div>
            </div>
        </div>

        <div v-if="selectedSlotIndex !== null" class="action-selection-dialog-layer">
            <div class="dialog-window action-selection-dialog-window" @click.stop>
                <div ref="actionSelectionContentRef" class="dialog-content action-selection-dialog-content">
                    <div class="action-option-row">
                        <button
                            type="button"
                            class="action-option"
                            data-action-key="NONE"
                            :class="getSelectedActionName(selectedSlotIndex) === null ? 'selected' : ''"
                            @click="clearActionSelection"
                        >
                            <img
                                src="/images/icons/buttons/btn_stop.png"
                                :alt="t('actions.noneTitle')"
                                class="action-option-icon"
                            />
                            <div class="action-option-text">
                                <strong class="ui-text-gradient">{{ t('actions.noneTitle') }}</strong>
                                <span>{{ t('actions.noneDescription') }}</span>
                            </div>
                        </button>
                    </div>

                    <div
                        v-for="option in availableActions"
                        :key="option.name"
                        class="action-option-row"
                    >
                        <button
                            type="button"
                            class="action-option"
                            :data-action-key="option.name"
                            :class="getSelectedActionName(selectedSlotIndex) === option.name ? 'selected' : ''"
                            @click="selectAction(option.name)"
                        >
                            <div class="action-option-entries">
                                <div
                                    v-for="action in option.actions"
                                    :key="action.name"
                                    class="action-option-entry"
                                >
                                    <img
                                        :src="getActionImage(action.image)"
                                        :alt="action.nameLoc"
                                        class="action-option-icon"
                                        :class="{ 'item-icon-frame': isItemIconUrl(action.image) }"
                                    />
                                    <div class="action-option-text">
                                        <strong :class="actionTitleClass(action.name)">{{ action.nameLoc }}</strong>
                                        <span>{{ getActionDescription(action.name) }}</span>
                                    </div>
                                </div>
                            </div>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import { isItemIconUrl } from '@/gui/uiIconManager'
import { useI18n } from '@/i18n'

const actionButtonIndexes = Array.from({ length: 10 }, (_, index) => index + 1)
const selectedSlotIndex = ref<number | null>(null)
const bindingsRevision = ref(0)
const availableActions = computed(() => {
    bindingsRevision.value
    return ActionButtonsManager.getAvailableActionsForBindings()
})
const actionSelectionContentRef = ref<HTMLElement | null>(null)
const { t } = useI18n()

const actionTitleClass = (name: string | null) => {
    switch (name) {
        case 'BURNING_FLAMES': return 'spell-title--fire'
        case 'MAGIC_ARROW': return 'spell-title--air'
        case 'HEALING_SPELL': return 'spell-title--light'
        default: return 'ui-text-gradient'
    }
}

const getBindingIcons = (index: number) => {
    bindingsRevision.value
    return ActionButtonsManager.getBindingIconsForIndex(index)
}

const getBindingDescriptions = (index: number) => {
    bindingsRevision.value
    return ActionButtonsManager.getBindingDescriptionsForIndex(index)
}

const getActionDescription = (actionName: string) => ActionButtonsManager.getActionDescription(actionName)

const getBindingDescriptionParts = (index: number) => {
    return getBindingDescriptions(index).map((description) => {
        const separatorIndex = description.indexOf(':')

        if (separatorIndex === -1) {
            return {
                title: '',
                rest: description,
            }
        }

        return {
            title: description.slice(0, separatorIndex + 1),
            rest: description.slice(separatorIndex + 1),
        }
    })
}

const getSelectedActionName = (index: number) => {
    bindingsRevision.value
    return ActionButtonsManager.getBindingActionNameForIndex(index)
}

const refreshBindings = () => {
    bindingsRevision.value++
}

const getActionImage = (imageName: string) => {
    const currentSlotIndex = selectedSlotIndex.value
    if (currentSlotIndex !== null) {
        const button = ActionButtonsManager.actionButtons.get(currentSlotIndex)
        if (button) {
            return button.resolveImagePath(imageName)
        }
    }

    return imageName.startsWith('/') ? imageName : `/images/icons/buttons/${imageName}.png`
}

const openActionSelectionDialog = (index: number) => {
    if (selectedSlotIndex.value === index) {
        closeActionSelectionDialog()
        return
    }

    selectedSlotIndex.value = index
}

const closeActionSelectionDialog = () => {
    selectedSlotIndex.value = null
}

const selectAction = (actionName: string) => {
    if (selectedSlotIndex.value === null) {
        return
    }

    ActionButtonsManager.setBindingForIndex(selectedSlotIndex.value, actionName)
    closeActionSelectionDialog()
}

const clearActionSelection = () => {
    if (selectedSlotIndex.value === null) {
        return
    }

    ActionButtonsManager.clearBindingForIndex(selectedSlotIndex.value)
    closeActionSelectionDialog()
}

const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || selectedSlotIndex.value === null) {
        return
    }

    event.stopPropagation()
    closeActionSelectionDialog()
}

onMounted(() => {
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('ui:action-bindings-updated', refreshBindings)
})

onUnmounted(() => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('ui:action-bindings-updated', refreshBindings)
})

watch(selectedSlotIndex, async (index) => {
    if (index === null) {
        return
    }

    await nextTick()

    const container = actionSelectionContentRef.value
    if (!container) {
        return
    }

    const selectedActionName = getSelectedActionName(index)
    const selectedKey = selectedActionName ?? 'NONE'
    const selectedElement = container.querySelector<HTMLElement>(`[data-action-key="${selectedKey}"]`)

    if (!selectedElement) {
        container.scrollTop = 0
        return
    }

    const targetScrollTop = Math.max(0, selectedElement.offsetTop - container.offsetTop)
    container.scrollTop = targetScrollTop
})

defineExpose({
    closeActionSelectionDialog
})
</script>

<style scoped>
.character-actions-tab {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding-left: 5px;
    box-sizing: border-box;
}

.action-slots-list {
    height: 100%;
    overflow-y: auto;
    padding-right: 4px;
    box-sizing: border-box;
}

.action-slot-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 10px;
}

.action-slot-label {
    width: 26px;
    font-size: 0.85rem;
    text-align: right;
    flex: 0 0 26px;
}

.action-slot-icon-shell {
    width: 48px;
    height: 48px;
    flex: 0 0 48px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--gui-button-surface) center / auto 100%;
    border: 0 solid transparent;
    border-image: var(--gui-slot) 18 / 3px / 0 stretch;
    border-radius: 4px;
    box-sizing: border-box;
    padding: 0;
    cursor: var(--ui-cursor-pointer);
}

.action-slot-icon-shell:hover {
    border-image-source: var(--gui-slot-selected);
    background-image: var(--gui-selected-surface);
}

.action-slot-icon-shell.selected {
    border-image-source: var(--gui-slot-selected);
    background-image: var(--gui-selected-surface);
}

.action-slot-icon-shell:has(.action-slot-item-icon) {
    background: var(--gui-item-icon-surface) center / 100% 100% no-repeat;
}

.action-slot-icon-shell:focus-visible {
    outline: 2px solid rgb(var(--gui-gold));
    outline-offset: 2px;
}

.action-slot-icon-shell--multiple {
    height: 80px;
}

.action-slot-icon-stack {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
}

.action-slot-icon-shell--multiple .action-slot-icon-stack {
    flex-direction: column;
    gap: 2px;
}

.action-slot-icon {
    width: 80%;
    height: 80%;
    object-fit: contain;
    display: block;
}

.action-slot-icon-shell--multiple .action-slot-icon {
    width: 34px;
    height: 34px;
}

.action-slot-description {
    color: rgb(var(--ui-base));
    font-size: 0.8rem;
    line-height: 1.25;
    text-align: left;
}

.action-slot-description span {
    color: rgb(var(--ui-dark));
}

.spell-title--fire {
    color: rgb(var(--ui-accent-red));
}

.spell-title--air {
    color: rgb(var(--ui-item-special-stat));
}

.spell-title--light {
    color: rgb(var(--gui-gold));
}

.action-slot-description-line + .action-slot-description-line {
    margin-top: 6px;
}

.action-slot-row--empty .action-slot-label {
    background: none;
    color: rgb(var(--ui-dark));
    -webkit-text-fill-color: rgb(var(--ui-dark));
}

.action-slot-row--empty .action-slot-description {
    color: rgb(var(--ui-dark));
}

.action-selection-dialog-layer {
    position: absolute;
    inset: -42px 0 0 0;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding-top: 0px;
    box-sizing: border-box;
    pointer-events: none;
    z-index: 20;
}

.action-selection-dialog-window {
    width: 400px;
    height: min(500px, calc(100% - 4px));
    max-width: min(400px, 94vw);
    max-height: min(500px, calc(100% - 4px), 90vh);
    box-sizing: border-box;
    overflow: hidden;
    padding: 8px;
    padding-bottom: 12px;
    padding-top: 0px;
    pointer-events: auto;
}

.action-selection-dialog-window .action-selection-dialog-content {
    display: block;
    flex: none;
    height: 100%;
    margin-top: 8px;
    padding: 0;
    box-sizing: border-box;
    overflow-y: auto;
    align-items: initial;
    justify-content: initial;
}

.action-option-row {
    display: block;
    width: 98%;
    margin-bottom: 8px;
}

.action-option-row:last-child {
    margin-bottom: 0;
}

.action-option {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 60px;
    padding: 10px;
    border: 1px solid rgb(var(--ui-dark));
    background: var(--dialog-bg);
    color: rgb(var(--ui-base));
    text-align: left;
    cursor: var(--ui-cursor-pointer);
    box-sizing: border-box;
    margin: 0;
}

.action-option.selected {
    border-color: rgb(var(--ui-dark));
    background: rgba(var(--ui-darkest), 0.75);
}

.action-option-icon {
    width: 40px;
    height: 40px;
    object-fit: contain;
    flex: 0 0 40px;
}

.action-option-entries {
    display: flex;
    flex-direction: column;
    width: 100%;
}

.action-option-entry {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
}

.action-option-entry + .action-option-entry {
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid rgba(var(--ui-dark), 0.45);
}

.action-option-text {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}

.action-option-text strong {
    width: fit-content;
}

.action-option-text span {
    color: rgb(var(--ui-dark));
    font-size: 0.78rem;
    line-height: 1.25;
    white-space: normal;
}
</style>
