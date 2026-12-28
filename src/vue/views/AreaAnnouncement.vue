<template>
    <div class="area-announcement" :class="{ 'area-announcement--foreground': (showQuest && questAnnouncement?.foreground) || showSkill }"
        role="status" aria-live="polite" aria-atomic="true">
        <div v-if="showQuest && questAnnouncement" class="ui-area-title area-announcement-name quest-announcement quest-announcement--story"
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
        <div v-else-if="skill" :key="skill.title + skill.rank" class="ui-area-title area-announcement-name quest-announcement"
            @animationstart.self="playSkillSound" @animationend.self="skillQueue.shift()">
            <small>{{ t(skill.rankTitle ? 'skills.increased' : 'character.training.increased') }}</small>
            <span class="ui-text-gradient ui-text-gradient--no-shadow">
                {{ t(skill.title) }} – {{ skill.rankTitle ? t(skill.rankTitle, {rank: skill.rank}) : skill.rank }}
            </span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { MyPlayer } from '@/data/myPlayer'
import { ActivityLogManager } from '@/data/activityLogManager'
import { attributeLabels, MyCombatData } from '@/data/myCombatData'
import { SkillDefinitions, skillRankTranslationKeys } from '@/data/skills/skillDefinitions'
import { computed, onUnmounted, ref, watch } from 'vue'
import { WorldAreaManager } from '@/data/worldAreaManager'
import type { QuestAnnouncement } from '@/data/storyManager'
import { useI18n } from '@/i18n'

const {t} = useI18n()
const props = defineProps<{questAnnouncement: QuestAnnouncement | null}>()
const emit = defineEmits<{skillShown: [], questShown: [], questDismissed: []}>()
const announcement = ref(WorldAreaManager.announcement.value)
const showQuest = ref(false)
const skillQueue = ref<{title: string, rank: number, rankTitle?: string, played?: boolean}[]>([])
const skill = computed(() => skillQueue.value[0])
const playSkillSound = () => {
    if (!skill.value || skill.value.played) return
    skill.value.played = true
    emit('skillShown')
}
const showSkill = computed(() => !showQuest.value && !announcement.value && !!skill.value)
watch([MyPlayer.myCharRef, () => MyPlayer.myCharRef.value?.skillSet], ([character, current], [previousCharacter, previous]) => {
    if (character !== previousCharacter) {
        skillQueue.value = []
        return
    }
    if (!current || !previous) return
    for (const {key, translationKey} of SkillDefinitions) {
        const rank = current[key]?.rank ?? 0
        const oldRank = previous[key]?.rank ?? 0
        if (rank > oldRank) {
            const rankTitle = skillRankTranslationKeys[rank] ?? 'skills.ranks.fallback'
            skillQueue.value.push({title: translationKey, rank, rankTitle})
            ActivityLogManager.add(t('activityLog.skillIncreased', {
                name: t(translationKey), from: oldRank, to: rank, rank: t(rankTitle, {rank}),
            }), undefined, undefined, {positive: true})
        }
    }
}, {flush: 'sync'})
watch(() => MyCombatData.training, (current, previous) => {
    if (!current || !previous) return
    for (const key of Object.keys(attributeLabels) as (keyof typeof attributeLabels)[]) {
        if (current[key].base > previous[key].base) {
            skillQueue.value.push({title: attributeLabels[key], rank: MyCombatData[key]})
            ActivityLogManager.add(t('activityLog.attributeIncreased', {
                name: t(attributeLabels[key]), from: previous[key].base, to: current[key].base,
            }), undefined, undefined, {positive: true})
        }
    }
}, {flush: 'sync'})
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

<style>
/* v-show hides either the backdrop itself or a wrapper around it. */
body:has(.dialog-backdrop:not([style*="display: none"], [style*="display: none"] *)) .area-announcement:has(.quest-announcement--story) {
    z-index: 2600;
    /* HUD opacity would isolate the backdrop filter from the dialog. */
    opacity: 1;

    & .quest-announcement--story {
        -webkit-backdrop-filter: blur(5px);
        backdrop-filter: blur(5px);
        border-radius: 0.4em;
    }

    & .quest-announcement--story::before {
        content: '';
        position: absolute;
        inset: -0.55em -0.25em -0.3em;
        z-index: -1;
        border-radius: 0.4em;
        background: rgba(var(--ui-menu-backdrop), 0.6);
        filter: blur(0.25em);
    }
}
</style>
