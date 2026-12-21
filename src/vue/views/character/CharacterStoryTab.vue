<template>
    <section class="story-panel" @keydown="onJournalKeydown" @keyup="visible && $event.stopPropagation()" @pointerdown.stop @wheel.stop>
        <nav class="story-tabs" role="tablist" :aria-label="t('story.journal.title')">
            <button type="button" role="tab" :aria-selected="tab === 'quests'" aria-controls="story-quests" id="story-quests-tab" @click="openQuests()">
                <span class="quest-star" aria-hidden="true">{{ QUEST_MARKER_STAR }}</span>
                <span class="ui-text-gradient ui-text-gradient--no-shadow">{{ t('story.journal.quests') }}</span>
            </button>
            <button type="button" role="tab" :aria-selected="tab === 'log'" aria-controls="story-log" id="story-log-tab" @click="tab = 'log'">
                <span class="ui-text-gradient ui-text-gradient--no-shadow">LOG</span>
            </button>
        </nav>
        <CharacterQuestList v-show="tab === 'quests'" ref="questList" />
        <div v-show="tab === 'log'" id="story-log" ref="log" class="story-log" role="log" aria-labelledby="story-log-tab" @scroll="onScroll">
            <div v-if="!activityEntries.length" class="story-empty">{{ t('activityLog.empty') }}</div>
            <div v-for="entry in activityEntries" :key="entry.id" class="activity-entry"
                :class="{'activity-entry--negative': entry.negative, 'activity-entry--positive': entry.positive, 'activity-entry--kill': !!entry.kill}"
                :title="new Date(entry.time).toLocaleString()">
                <template v-if="entry.kill">{{ entry.kill.before }}<span class="activity-kill-name" :style="{color: entry.kill.color}">{{ entry.kill.name }}</span>{{ entry.kill.after }}</template>
                <template v-else-if="entry.damage">
                    {{ entry.damage.before }}<span :style="{color: entry.color}">{{ entry.damage.heightBlocks ? entry.damage.value.slice(0, -getDamageHeightSuffix(entry.damage.heightBlocks).length) : entry.damage.value }}<span v-if="entry.damage.heightBlocks" :style="{color: `rgb(var(${getHeightColorToken(entry.damage.heightBlocks)}))`}">{{ getDamageHeightSuffix(entry.damage.heightBlocks) }}</span></span><span v-if="entry.damage.drain" class="activity-entry--positive">{{ entry.damage.drain }}</span>{{ entry.damage.after }}
                </template>
                <template v-else-if="entry.item">{{ entry.item.before }}<strong class="activity-item-name">{{ entry.item.name }}{{ entry.item.after }}</strong></template>
                <template v-else>{{ entry.text }}</template>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import {computed, nextTick, onMounted, ref, watch} from 'vue'
import {ActivityLogManager} from '@/data/activityLogManager'
import {StoryManager} from '@/data/storyManager'
import {QUEST_MARKER_STAR} from '@/gui/questMarkers'
import CharacterQuestList from './CharacterQuestList.vue'
import {getDamageHeightSuffix, getHeightColorToken} from '@/gui/combatText'
import {useI18n} from '@/i18n'
const {t} = useI18n()
const {questSections, questUnread, questObjectivesUnread} = StoryManager
const props = defineProps<{visible?: boolean}>()
const tab = ref<'quests' | 'log'>(questSections.value.length ? 'quests' : 'log')
const questList = ref<InstanceType<typeof CharacterQuestList>>()
function onJournalKeydown(event: KeyboardEvent) {
    // A tab button can retain keyboard focus until the next paint after closing.
    if (props.visible && event.code !== 'KeyJ' && event.key.toLowerCase() !== 'j') event.stopPropagation()
}
function openQuests(questId?: string) {
    tab.value = 'quests'
    if (questId !== undefined) questList.value?.expandQuest(questId)
}
defineExpose({openQuests})
const activityEntries = computed(() => ActivityLogManager.state.entries)
const log = ref<HTMLElement | null>(null)
let stickToBottom = true
function scrollBottom() { nextTick(() => { if (log.value) log.value.scrollTop = log.value.scrollHeight }) }
function onScroll() { const el = log.value; if (el) stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40 }
watch(() => activityEntries.value.at(-1)?.id, () => { if (stickToBottom) scrollBottom() })
watch([tab, () => props.visible, questUnread, questObjectivesUnread], ([activeTab, visible]) => {
    if (!visible) return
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
.story-panel { width: 100%; min-height: 0; display: flex; flex-direction: column; margin: var(--space-md); overflow: hidden; color: var(--paper); border: var(--edge); border-radius: var(--radius); background: var(--inset); }
.story-tabs { display: flex; flex-shrink: 0; }
.story-tabs button { flex: 1; font: inherit; font-size: 1rem; font-weight: 600; border: 0; padding: var(--space-compact) var(--space-md); color: inherit; background: rgba(var(--ui-base), .05); cursor: var(--ui-cursor-pointer); }
.story-tabs button[aria-selected="true"] { background: var(--warm-wash); box-shadow: inset 0 -2px var(--bronze); }
#story-quests-tab { display: flex; align-items: center; justify-content: center; gap: var(--space-xs); }
.story-log { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: var(--space-sm) var(--space-md); text-align: left; font-weight: 200; text-shadow: none; font-synthesis: none; }
.story-empty { opacity: .55; padding: var(--space-2xl) var(--space-md); font-size: .95rem; }
.activity-entry { padding: var(--space-xs) var(--space-compact); white-space: pre-wrap; overflow-wrap: anywhere; border-bottom: 1px solid rgba(var(--ui-base), .06); font-size: .95rem; line-height: 1.4; }
.activity-entry--kill, .activity-item-name { font-weight: 700; }
.activity-kill-name { color: rgb(var(--ui-item-special-stat)); }
.activity-entry--positive { color: rgb(var(--ui-success)); }
.activity-entry--negative { background: rgba(var(--ui-danger), .1); }
@media (max-width: 600px) {
    .story-panel { margin: var(--space-compact); }
    .story-log { padding: var(--space-xs) var(--space-sm); }
    .story-empty { padding: var(--space-md) var(--space-compact); }
}
</style>
