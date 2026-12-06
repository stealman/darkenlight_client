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
                <span class="noselect ui-text-gradient ui-text-gradient--no-shadow">{{ tab.name }}</span>
            </button>
        </template>

        <div class="inventory-content-shell character-content-shell" :class="{'story-content-shell': activeTabId === 'story'}">
            <CharacterOverviewTab v-if="activeTabId === 'character'" />
            <CharacterActionsTab v-else-if="activeTabId === 'actions'" ref="characterActionsTabRef" />
            <CharacterSkillsTab v-else-if="activeTabId === 'skills'" />
            <CharacterStoryTab v-else-if="activeTabId === 'story'" ref="characterStoryTabRef" :visible="visible" />
        </div>
    </GameDialog>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import GameDialog from '@/vue/views/GameDialog.vue'
import CharacterOverviewTab from '@/vue/views/character/CharacterOverviewTab.vue'
import CharacterActionsTab from '@/vue/views/character/CharacterActionsTab.vue'
import CharacterSkillsTab from '@/vue/views/character/CharacterSkillsTab.vue'
import CharacterStoryTab from '@/vue/views/character/CharacterStoryTab.vue'
import { useI18n } from '@/i18n'
import { AudioManager } from '@/babylon/audio/audioManager'
import { StoryManager } from '@/data/storyManager'

const emit = defineEmits(['close'])
defineProps<{visible?: boolean}>()
const { t } = useI18n()

const tabs = computed(() => [
    { id: 'character', name: t('character.tabs.character') },
    { id: 'actions', name: t('character.tabs.actions'), disabled: StoryManager.characterProgressionLocked.value },
    { id: 'skills', name: t('character.tabs.skills'), disabled: StoryManager.characterProgressionLocked.value },
    { id: 'story', name: t('story.journal.title') },
])

const activeTabId = ref('character')
const characterActionsTabRef = ref()
const characterStoryTabRef = ref<InstanceType<typeof CharacterStoryTab>>()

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

const openDialog = async (showQuests = false, questId?: string) => {
    characterActionsTabRef.value?.closeActionSelectionDialog?.()
    if (showQuests) {
        activeTabId.value = 'story'
        await nextTick()
        characterStoryTabRef.value?.openQuests(questId)
    }
}

const closeDialog = () => {
    emit('close')
}

defineExpose({openDialog})
</script>

<style scoped>
.tab-item {
    font-family: inherit;
}

:global(.inventory-dialog-window.character-dialog-window > .dialog-surface > .dialog-content) {
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: visible;
}

.character-content-shell {
    width: 100%;
    aspect-ratio: 16 / 10;
    max-height: min(calc(650px - 48px), calc(85vh - 48px));
    overflow: visible;
    padding: 0 4px 4px;
    box-sizing: border-box;
}

.story-content-shell { display: flex; }

</style>
