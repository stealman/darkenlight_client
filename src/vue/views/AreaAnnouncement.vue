<template>
    <div class="area-announcement" :class="{ 'area-announcement--foreground': showQuest && questAnnouncement?.foreground }"
        role="status" aria-live="polite" aria-atomic="true">
        <div v-if="showQuest && questAnnouncement" class="ui-area-title area-announcement-name quest-announcement"
            :key="questAnnouncement.kind + questAnnouncement.title"
            @animationstart.self="emit('questShown')" @animationend.self="dismissQuest">
            <small :class="{ 'quest-completion-label': questAnnouncement.kind === 'completed' }">
                {{ t(questAnnouncement.kind === 'completed' ? 'story.journal.questCompleted' : 'story.journal.newQuest') }}
            </small>
            <span class="ui-text-gradient ui-text-gradient--no-shadow">{{ t(questAnnouncement.title) }}</span>
        </div>
        <div v-else-if="announcement" :key="announcement.sequence" class="ui-area-title area-announcement-name"
            :data-sequence="announcement.sequence" @animationend="dismiss">
            <span class="ui-text-gradient ui-text-gradient--no-shadow">{{ announcement.name }}</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import { WorldAreaManager } from '@/data/worldAreaManager'
import type { QuestAnnouncement } from '@/data/storyManager'
import { useI18n } from '@/i18n'

const {t} = useI18n()
const props = defineProps<{questAnnouncement: QuestAnnouncement | null}>()
const emit = defineEmits<{questShown: [], questDismissed: []}>()
const announcement = ref(WorldAreaManager.announcement.value)
const showQuest = ref(false)
watch(WorldAreaManager.announcement, value => { announcement.value = value })
watch([announcement, () => props.questAnnouncement], ([area, quest]) => {
    const priority = quest?.kind === 'completed' || quest?.foreground === true
    if (priority) announcement.value = null
    showQuest.value = !!quest && (!area || priority)
}, {immediate: true})
const dismiss = (event: AnimationEvent) => {
    if ((event.currentTarget as HTMLElement).dataset.sequence === String(announcement.value?.sequence)) announcement.value = null
}
const dismissQuest = () => {
    showQuest.value = false
    emit('questDismissed')
}
onUnmounted(() => WorldAreaManager.resetLocation())
</script>

<style scoped>
.area-announcement {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    z-index: 100;
}
.area-announcement--foreground { z-index: 2600; }
.area-announcement-name {
    animation: area-announcement 2.7s ease-out both;
}
@keyframes area-announcement {
    0% { opacity: 0; }
    8%, 74.074% { opacity: 1; }
    100% { opacity: 0; }
}
.quest-announcement {
    animation: quest-announcement 2.8s both;
}

.quest-announcement small {
    display: block;
    margin-bottom: 5px;
    color: rgb(var(--ui-durability-warning));
    font-size: 0.48em;
    font-weight: 600;
}
.quest-announcement .quest-completion-label { color: rgb(var(--ui-success)); }

@keyframes quest-announcement {
    0% { opacity: 0; transform: scale(0.82); }
    6% { opacity: 1; transform: scale(1.16); }
    15%, 79% { opacity: 1; transform: scale(1); }
    100% { opacity: 0; transform: scale(1); }
}

@media (prefers-reduced-motion: reduce) {
    .quest-announcement { animation-name: area-announcement; }
    @keyframes area-announcement {
        0%, 74.074% { opacity: 1; }
        100% { opacity: 0; }
    }
}
</style>
