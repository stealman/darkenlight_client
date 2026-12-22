<template>
    <div class="character-actions-tab" :data-device="Settings.deviceType" @click="closeActionSelectionDialog">
        <div class="binding-summary">
            <span>{{ t('interface.hint') }}</span>
            <strong>{{ actionButtonIndexes.filter(i => getSelectedActionName(i) !== null).length }} / {{ actionButtonIndexes.length }}</strong>
        </div>
        <div class="action-slots-list">
            <button type="button" @click.stop="openActionSelectionDialog(slotIndex)"
                v-for="slotIndex in actionButtonIndexes"
                :key="slotIndex"
                class="action-slot-row"
                :class="{ 'action-slot-row--empty': getSelectedActionName(slotIndex) === null }"
            >
                <div class="action-slot-label ui-text-gradient">{{ slotLabel(slotIndex) }}</div>
                <span class="action-slot-icon-shell"
                    :class="{
                        'action-slot-icon-shell--multiple': getBindingIcons(slotIndex).length > 1,
                    }"
                >
                    <div v-if="getBindingIcons(slotIndex).length" class="action-slot-icon-stack">
                        <img
                            v-for="(icon, iconIndex) in getBindingIcons(slotIndex)"
                            :key="`${icon}-${iconIndex}`"
                            :src="icon"
                            :alt="`Action button ${slotIndex}`"
                            class="action-slot-icon"
                            :class="{ 'item-icon-frame': isItemIconUrl(icon) }"
                        />
                    </div>
                    <i v-else class="pi pi-plus" />
                </span>
                <div class="action-slot-description">
                    <span v-if="getSelectedActionName(slotIndex) === null">{{ t('interface.empty') }}</span>
                    <div
                        v-for="(description, descriptionIndex) in getBindingDescriptionParts(slotIndex)"
                        :key="descriptionIndex"
                        class="action-slot-description-line"
                    >
                        <strong v-if="description.title" :class="actionTitleClass(getSelectedActionName(slotIndex))">{{ description.title }}</strong><span>{{ description.rest }}</span>
                    </div>
                </div>
                <i class="pi pi-angle-right" />
            </button>
        </div>

        <div v-if="selectedSlotIndex !== null" class="action-selection-dialog-layer" data-click-sound="self">
            <div class="dialog-window action-selection-dialog-window" @click.stop>
                <DialogFrame />
                <div class="picker-title">{{ t('interface.assign') }} · {{ slotLabel(selectedSlotIndex) }}
                    <button class="dialog-close" :aria-label="t('common.close')" @click="closeActionSelectionDialog">×</button>
                </div>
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
import DialogFrame from '@/vue/views/DialogFrame.vue'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import { Settings } from '@/settings/settings'
import { isItemIconUrl } from '@/gui/uiIconManager'
import { useI18n } from '@/i18n'

const slotLabel = (index: number) => Settings.isPhoneOrTablet() ? String(index) : 'F' + index
const actionButtonIndexes = computed(() => {
    bindingsRevision.value
    return Array.from({length: ActionButtonsManager.getSlotCount()}, (_, index) => index + 1)
})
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
            title: description.slice(0, separatorIndex),
            rest: description.slice(separatorIndex + 1).trim(),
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

    return `/images/icons/buttons/${imageName}.png`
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

    event.stopImmediatePropagation()
    closeActionSelectionDialog()
}

onMounted(() => {
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('ui:action-bindings-updated', refreshBindings)
})

onUnmounted(() => {
    window.removeEventListener('keydown', onKeyDown, true)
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
    width: 100%;
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    text-align: left;
}
.binding-summary, .picker-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--paper-dim);
    padding-inline: var(--space-sm);
}
.binding-summary strong { color: var(--gold); }
.action-slots-list {
    overflow-y: auto;
    padding: var(--space-xs);
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
    gap: var(--space-sm);
    align-content: start;
}
.action-slot-row, .action-option {
    display: flex;
    align-items: center;
    gap: var(--space-md);
    padding: var(--space-md);
    border-radius: var(--radius);
    background: var(--inset);
    border: var(--edge);
    color: var(--paper);
    width: 100%;
    box-sizing: border-box;
    cursor: var(--ui-cursor-pointer);
    text-align: left;
}
.action-slot-row:hover, .action-option:hover, .action-option.selected {
    background: var(--warm-wash);
    border-color: var(--bronze);
}
.action-slot-row--empty { background: var(--wash); }
.action-slot-row--empty .action-slot-icon-shell { border-style: dashed; color: var(--paper-dim); }
.action-slot-label {
    flex: none;
    width: 2em;
    text-align: center;
    font: 600 1.05rem var(--font-title);
}
.action-slot-icon-shell {
    width: 46px;
    height: 46px;
    flex: none;
    display: grid;
    place-items: center;
    background: var(--inset);
    box-shadow: var(--shadow-inset);
    border: var(--edge-active);
    border-radius: var(--radius);
}
.action-slot-icon-shell--multiple { height: 76px; }
.action-slot-icon-stack { height: 100%; display: grid; place-items: center; }
.action-slot-icon { width: 38px; height: 38px; object-fit: contain; }
.action-slot-icon-shell--multiple .action-slot-icon { width: 32px; height: 32px; }
.action-slot-description { flex: 1; min-width: 0; line-height: 1.25; }
.action-slot-description strong { display: block; font-size: 1.08rem; }
.action-slot-description span, .action-option-text span, .action-slot-row .pi {
    color: var(--paper-dim);
    font-size: .96rem;
}
.action-slot-description-line + .action-slot-description-line { margin-top: var(--space-xs); }
/* The picker keeps full descriptions. Leave room for both rows of bindings on a phone. */
[data-device="PHONE"].character-actions-tab { gap: var(--space-xs); }
[data-device="PHONE"] .action-slots-list {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, max(204px, 46%)), 1fr));
    gap: var(--space-xs);
}
[data-device="PHONE"] .action-slot-row {
    padding: var(--space-xs);
    gap: var(--space-sm);
}
[data-device="PHONE"] .action-slot-icon-shell:not(.action-slot-icon-shell--multiple) { width: 36px; height: 36px; }
[data-device="PHONE"] .action-slot-icon { width: 32px; height: 32px; }
[data-device="PHONE"] .action-slot-label { width: 1.25em; }
[data-device="PHONE"] .action-slot-description-line strong + span { display: none; }
.spell-title--fire { color: rgb(var(--ui-accent-red)); }
.spell-title--air { color: rgb(var(--ui-item-special-stat)); }
.spell-title--light { color: var(--gold); }
.action-selection-dialog-layer {
    position: fixed;
    inset: 0;
    background: var(--shade);
    display: grid;
    place-items: center;
    z-index: 20;
}
.action-selection-dialog-window {
    display: flex;
    flex-direction: column;
    width: min(570px, 90%);
    min-height: 0;
    max-height: 82dvh;
    padding: var(--window-inset);
}
.picker-title {
    color: var(--gold);
    font: 600 1.1rem var(--font-title);
    margin-bottom: var(--space-md);
    justify-content: center;
    padding: var(--space-sm) var(--space-xl) 0;
}
.action-selection-dialog-content { overflow-y: auto; padding: var(--space-xs); }
.action-option-row + .action-option-row { margin-top: var(--space-sm); }
.action-option-icon { width: 42px; height: 42px; object-fit: contain; flex: none; }
.action-option-entry { display: flex; align-items: center; gap: var(--space-md); }
.action-option-entry + .action-option-entry {
    margin-top: var(--space-sm);
    padding-top: var(--space-sm);
    border-top: var(--edge);
}
.action-option-text { display: grid; gap: var(--space-xs); line-height: 1.25; }

</style>
