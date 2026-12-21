<template>
    <GameDialog backdrop-id="journal-dialog-backdrop" backdrop-class="inventory-dialog-backdrop"
        window-class="adaptive inventory-dialog-window journal-dialog-window"
        content-class="story-panel" :title="t('story.journal.title')" @close="emit('close')">
        <template #header>
            <nav class="story-tabs" role="tablist" :aria-label="t('story.journal.title')" @keydown.space.stop>
                <button type="button" class="tab-item" role="tab" :aria-selected="tab === 'quests'"
                    :class="{active: tab === 'quests'}" aria-controls="story-quests" id="story-quests-tab" @click="selectTab('quests')">
                    <span class="quest-star" aria-hidden="true">{{ QUEST_MARKER_STAR }}</span>
                    {{ t('story.journal.quests') }}
                </button>
                <button type="button" class="tab-item" role="tab" :aria-selected="tab === 'log'"
                    :class="{active: tab === 'log'}" aria-controls="story-log" id="story-log-tab" @click="selectTab('log')">
                    <CharacterTabIcon tab="log" /> Log
                </button>
            </nav>
        </template>
        <CharacterQuestList v-show="tab === 'quests'" :initial-quest-id="questId" />
        <div v-show="tab === 'log'" id="story-log" ref="log" class="story-log" role="log" aria-labelledby="story-log-tab" @scroll="onScroll">
            <div v-if="!activityEntries.length" class="story-empty">{{ t('activityLog.empty') }}</div>
            <div v-for="{entry, count, lastTime} in activityEntries" :key="entry.id" class="activity-entry"
                :class="{'activity-entry--negative': entry.negative, 'activity-entry--positive': entry.positive, 'activity-entry--kill': !!entry.kill}"
                :title="entryTime(entry.time, lastTime)">
                <template v-if="entry.kill">{{ entry.kill.before }}<span class="activity-kill-name" :style="{color: entry.kill.color}">{{ entry.kill.name }}</span>{{ entry.kill.after }}</template>
                <template v-else-if="entry.damage">
                    {{ entry.damage.before }}<span :style="{color: entry.color}">{{ entry.damage.heightBlocks ? entry.damage.value.slice(0, -getDamageHeightSuffix(entry.damage.heightBlocks).length) : entry.damage.value }}<span v-if="entry.damage.heightBlocks" :style="{color: `rgb(var(${getHeightColorToken(entry.damage.heightBlocks)}))`}">{{ getDamageHeightSuffix(entry.damage.heightBlocks) }}</span></span><span v-if="entry.damage.drain" class="activity-entry--positive">{{ entry.damage.drain }}</span>{{ entry.damage.after }}
                </template>
                <template v-else-if="entry.item">{{ entry.item.before }}<strong class="activity-item-name">{{ entry.item.name }}{{ entry.item.after }}</strong></template>
                <template v-else>{{ entry.text }}</template>
                <span v-if="count > 1" class="activity-count">×{{ count }}</span>
            </div>
        </div>
    </GameDialog>
</template>

<script setup lang="ts">
import {computed, nextTick, onMounted, ref, watch} from 'vue'
import GameDialog from '../GameDialog.vue'
import {AudioManager} from '@/babylon/audio/audioManager'
import {ActivityLogManager, groupActivityEntries} from '@/data/activityLogManager'
import {StoryManager} from '@/data/storyManager'
import {QUEST_MARKER_STAR} from '@/gui/questMarkers'
import CharacterQuestList from './CharacterQuestList.vue'
import CharacterTabIcon from './CharacterTabIcon.vue'
import {getDamageHeightSuffix, getHeightColorToken} from '@/gui/combatText'
import {useI18n} from '@/i18n'
const {t} = useI18n()
const {questUnread, questObjectivesUnread} = StoryManager
defineProps<{questId?: string}>()
const emit = defineEmits(['close'])
const tab = ref<'quests' | 'log'>('quests')
function selectTab(next: typeof tab.value) {
    if (tab.value === next) return
    AudioManager.playGuiButtonClick()
    tab.value = next
}
const activityEntries = computed(() => groupActivityEntries(ActivityLogManager.state.entries))
function entryTime(first: number, last: number) {
    const start = new Date(first).toLocaleString()
    return first === last ? start : start + ' – ' + new Date(last).toLocaleString()
}
const log = ref<HTMLElement | null>(null)
let stickToBottom = true
function scrollBottom() { nextTick(() => { if (log.value) log.value.scrollTop = log.value.scrollHeight }) }
function onScroll() { const el = log.value; if (el) stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40 }
watch(() => ActivityLogManager.state.entries.at(-1)?.id, () => { if (stickToBottom) scrollBottom() })
watch([tab, questUnread, questObjectivesUnread], ([activeTab]) => {
    if (activeTab === 'quests') {
        questUnread.value = false
        questObjectivesUnread.value = false
    } else if (stickToBottom) {
        scrollBottom()
    }
}, {immediate: true})
onMounted(scrollBottom)
</script>

<style scoped>
:global(.journal-dialog-window > .dialog-surface > .dialog-content.story-panel) {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    height: min(520px, 60dvh);
    min-height: 0;
    overflow: hidden;
    border: var(--edge);
    border-radius: var(--radius);
    background: var(--inset);
}
.story-tabs { display: flex; width: 100%; }
.story-tabs .tab-item { gap: var(--space-xs); }
.story-log { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: var(--space-sm) var(--space-md); text-align: left; font-weight: 200; text-shadow: none; font-synthesis: none; }
.story-empty { opacity: .55; padding: var(--space-2xl) var(--space-md); font-size: .95rem; text-align: center; }
.activity-entry { padding: var(--space-xs) var(--space-compact); white-space: pre-wrap; overflow-wrap: anywhere; border-bottom: 1px solid rgba(var(--ui-base), .06); font-size: .95rem; line-height: 1.4; }
.activity-count { margin-inline-start: var(--space-sm); color: var(--gold); font-variant-numeric: tabular-nums; white-space: nowrap; font-weight: 600; }
.activity-entry--kill, .activity-item-name { font-weight: 700; }
.activity-kill-name { color: rgb(var(--ui-item-special-stat)); }
.activity-entry--positive { color: rgb(var(--ui-success)); }
.activity-entry--negative { background: rgba(var(--ui-danger), .1); }
@media (max-width: 600px) {
    .story-log { padding: var(--space-xs) var(--space-sm); }
    .story-empty { padding: var(--space-md) var(--space-compact); }
}
</style>
