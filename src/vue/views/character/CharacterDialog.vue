<template>
    <GameDialog
        backdrop-id="character-dialog-backdrop"
        backdrop-class="inventory-dialog-backdrop"
        window-class="adaptive inventory-dialog-window character-dialog-window"
        @close="closeDialog"
    >
        <template #header>
            <button
                v-for="tab in tabs"
                :key="tab.id"
                type="button"
                class="tab-item"
                :class="{ active: tab.id === activeTabId }"
                :aria-pressed="tab.id === activeTabId"
                :disabled="tab.disabled"
                @click="selectTab(tab)"
            >
                <CharacterTabIcon :tab="tab.id" />
                <span class="noselect ui-text-gradient ui-text-gradient--no-shadow">{{ tab.name }}</span>
            </button>
        </template>

        <div class="inventory-content-shell character-content-shell">
            <CharacterOverviewTab v-if="activeTabId === 'character'" />
            <CharacterActionsTab v-else-if="activeTabId === 'actions'" ref="characterActionsTabRef" />
            <CharacterSkillsTab v-else-if="activeTabId === 'skills'" />
        </div>
    </GameDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import GameDialog from '@/vue/views/GameDialog.vue'
import CharacterOverviewTab from '@/vue/views/character/CharacterOverviewTab.vue'
import CharacterActionsTab from '@/vue/views/character/CharacterActionsTab.vue'
import CharacterSkillsTab from '@/vue/views/character/CharacterSkillsTab.vue'
import CharacterTabIcon from './CharacterTabIcon.vue'
import { useI18n } from '@/i18n'
import { AudioManager } from '@/babylon/audio/audioManager'
import { StoryManager } from '@/data/storyManager'

const emit = defineEmits(['close'])
const { t } = useI18n()

const tabs = computed(() => [
    { id: 'character', name: t('character.tabs.character'), disabled: false },
    { id: 'actions', name: t('character.tabs.actions'), disabled: StoryManager.characterProgressionLocked.value },
    { id: 'skills', name: t('character.tabs.skills'), disabled: StoryManager.characterProgressionLocked.value },
] as const)

const activeTabId = ref('character')
const characterActionsTabRef = ref()

watch(tabs, (availableTabs) => {
    if (availableTabs.find(tab => tab.id === activeTabId.value)?.disabled) activeTabId.value = 'character'
})

const selectTab = (tab: typeof tabs.value[number]) => {
    if (tab.disabled || activeTabId.value === tab.id) {
        return
    }

    AudioManager.playGuiButtonClick()
    activeTabId.value = tab.id
}

const openDialog = () => {
    characterActionsTabRef.value?.closeActionSelectionDialog?.()
}

const closeDialog = () => {
    emit('close')
}

defineExpose({openDialog})
</script>

<style scoped>
.tab-item { gap: var(--space-xs); }

:global(.inventory-dialog-window.character-dialog-window > .dialog-surface > .dialog-content) {
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
}

.character-content-shell {
    width: 100%;
    height: min(590px, calc(85dvh - 2 * var(--window-inset) - 78px));
    overflow: auto;
    padding: 0 var(--space-xs) var(--space-xs);
    box-sizing: border-box;
}
</style>
