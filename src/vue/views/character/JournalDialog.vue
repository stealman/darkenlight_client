<template>
    <GameDialog backdrop-id="journal-dialog-backdrop" backdrop-class="inventory-dialog-backdrop"
        window-class="adaptive inventory-dialog-window journal-dialog-window"
        content-class="story-panel" :title="t('story.journal.title')" @close="emit('close')">
        <template #header>
            <nav class="story-tabs" role="tablist" :aria-label="t('story.journal.title')" @keydown.space.stop>
                <button type="button" class="tab-item" role="tab" :aria-selected="tab === 'quests'"
                    :class="{active: tab === 'quests'}" aria-controls="story-quests" id="story-quests-tab" @click="tab = 'quests'">
                    <span class="quest-star" aria-hidden="true">{{ QUEST_MARKER_STAR }}</span>
                    {{ t('story.journal.quests') }}
                </button>
                <button type="button" class="tab-item" role="tab" :aria-selected="tab === 'log'"
                    :class="{active: tab === 'log'}" aria-controls="story-log" id="story-log-tab" @click="tab = 'log'">
                    <CharacterTabIcon tab="log" /> Log
                </button>
                <button type="button" class="tab-item" role="tab" :aria-selected="tab === 'bestiary'"
                    :class="{active: tab === 'bestiary'}" aria-controls="story-bestiary" id="story-bestiary-tab" @click="tab = 'bestiary'">
                    <CharacterTabIcon tab="bestiary" /> {{ t('story.journal.bestiary') }}
                </button>
            </nav>
        </template>
        <CharacterQuestList v-show="tab === 'quests'" :initial-quest-id="target.tab === 'quests' ? target.questId : undefined" />
        <div v-if="tab === 'bestiary'" id="story-bestiary" class="bestiary" role="tabpanel" aria-labelledby="story-bestiary-tab">
            <div v-if="!bestiary.length" class="story-empty">{{ t('skills.monsterKnowledge.noKills') }}</div>
            <section v-for="row in bestiary" :key="row.category">
                <h3>
                    <span class="ui-text-gradient">{{ row.title }}</span>
                    <span class="bestiary-bonus">{{ t('skills.monsterKnowledge.damageBonus', {percent: row.damageBonusPercent}) }}</span>
                </h3>
                <div class="bestiary-grid">
                    <figure v-for="mob in row.monsters" :key="mob.icon">
                        <button type="button" class="bestiary-icon" :id="tooltipKey(mob)" :aria-label="mob.name"
                            @mouseenter="showMonster(mob, $event)" @click.stop="showMonster(mob, $event, true)"
                            @mousemove="TooltipOverlayManager.moveFromEvent(tooltipKey(mob), $event)"
                            @mouseleave="TooltipOverlayManager.hideOwnerIfNotPinned(tooltipKey(mob))">
                            <img :src="UiIconManager.getUrl(`/images/monsters/${mob.icon}.png`)" alt="" draggable="false">
                            <strong>{{ mob.count.toLocaleString(locale) }}×</strong>
                        </button>
                        <figcaption :style="{color: monsterNameColor(mob)}">{{ mob.name }}</figcaption>
                    </figure>
                </div>
            </section>
        </div>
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
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue'
import GameDialog from '../GameDialog.vue'
import {ActivityLogManager, groupActivityEntries} from '@/data/activityLogManager'
import {bestiaryRows, type BestiaryMonster, MonsterCatalog} from '@/data/monsterCatalog'
import {getMonsterDangerColor, getRelationColor} from '@/gui/combatColors'
import {monsterAttributeRows} from '@/gui/monsterAttributes'
import {TooltipOverlayManager} from '@/gui/tooltipOverlayManager'
import {MyPlayer} from '@/data/myPlayer'
import {StoryManager} from '@/data/storyManager'
import {QUEST_MARKER_STAR} from '@/gui/questMarkers'
import {UiIconManager} from '@/gui/uiIconManager'
import CharacterQuestList from './CharacterQuestList.vue'
import CharacterTabIcon from './CharacterTabIcon.vue'
import {getDamageHeightSuffix, getHeightColorToken} from '@/gui/combatText'
import {useI18n} from '@/i18n'
const {t, locale} = useI18n()
const {questUnread, questObjectivesUnread} = StoryManager
export type JournalTarget = {tab: 'quests', questId?: string} | {tab: 'bestiary', monsterIcon: string}
const props = defineProps<{target: JournalTarget}>()
const emit = defineEmits(['close'])
const tab = ref<'quests' | 'log' | 'bestiary'>(props.target.tab)
const bestiary = computed(() => bestiaryRows(MyPlayer.myCharRef.value?.monsterKnowledge ?? []))
const tooltipKey = (mob: BestiaryMonster) => 'bestiary-' + mob.icon
const monsterNameColor = (mob: BestiaryMonster) =>
    mob.powerRatio == null ? getRelationColor('NEUTRAL') : getMonsterDangerColor(mob.powerRatio)
function monsterTooltip(mob: BestiaryMonster) {
    const hp = mob.lowestHp != null && mob.lowestHp !== mob.maxHp ? `${mob.lowestHp}–${mob.maxHp}` : mob.maxHp
    return {
        title: mob.name,
        titleColor: monsterNameColor(mob),
        topRightText: hp == null ? undefined : `${hp} HP`,
        description: mob.locations?.join(', '),
        rows: monsterAttributeRows(MonsterCatalog.get(mob.type)?.specialAttributes, true),
    }
}
function showMonster(mob: BestiaryMonster, event: MouseEvent, pin = false) {
    if (!pin && TooltipOverlayManager.pinned) return
    const options = {ownerKey: tooltipKey(mob), event, content: monsterTooltip(mob)}
    if (pin) TooltipOverlayManager.togglePinnedFromEvent(options)
    else TooltipOverlayManager.showFromEvent(options)
}
function hideBestiaryTooltip() {
    if (TooltipOverlayManager.ownerKey?.startsWith('bestiary-')) TooltipOverlayManager.hide()
}
onMounted(() => {
    const target = props.target
    if (target.tab !== 'bestiary') return
    const mob = bestiary.value.flatMap(row => row.monsters).find(m => m.icon === target.monsterIcon)
    if (!mob) return
    const ownerKey = tooltipKey(mob)
    const triggerEl = document.getElementById(ownerKey)
    if (!triggerEl) return
    triggerEl.scrollIntoView({block: 'center', behavior: 'instant'})
    triggerEl.focus({preventScroll: true})
    const rect = triggerEl.getBoundingClientRect()
    TooltipOverlayManager.show(monsterTooltip(mob), rect.right, rect.top, {ownerKey, triggerEl, pinned: true})
})
// Refresh even a pinned tooltip when the catalog arrives or the party's power changes.
watch(() => tab.value === 'bestiary' ? bestiary.value : null, rows => {
    if (!TooltipOverlayManager.ownerKey?.startsWith('bestiary-')) return
    const mob = rows?.flatMap(row => row.monsters).find(m => TooltipOverlayManager.isVisibleFor(tooltipKey(m)))
    if (mob) TooltipOverlayManager.refresh(monsterTooltip(mob))
    else hideBestiaryTooltip()
})
onBeforeUnmount(hideBestiaryTooltip)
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
    } else if (activeTab === 'log' && stickToBottom) {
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
.story-log, .bestiary { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: var(--space-sm) var(--space-md); text-align: left; }
.story-log { font-weight: 200; text-shadow: none; font-synthesis: none; }
.bestiary section + section { margin-top: var(--space-lg); }
.bestiary h3 {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: var(--space-xs) var(--space-md);
    margin: 0 0 var(--space-sm);
    padding-block: var(--space-xs);
    border-bottom: var(--edge);
    font-size: 1rem;
}
.bestiary-bonus { color: rgb(var(--ui-success)); font-size: .9rem; }
.bestiary-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
    gap: var(--space-sm);
    text-align: center;
}
.bestiary figure { margin: 0; min-width: 0; }
.bestiary-icon {
    display: block;
    width: 100%;
    padding: 0;
    cursor: var(--ui-cursor-pointer);
    font: inherit;
    position: relative;
    max-width: 100px;
    margin-inline: auto;
    border: var(--edge);
    border-radius: var(--radius);
    background: var(--gui-item-icon-surface) center / 100% 100% no-repeat;
}
.bestiary-icon:is(:hover, :focus-visible) { border-color: var(--gold); }
.bestiary-icon img { display: block; width: 100%; aspect-ratio: 1; filter: drop-shadow(var(--text-shadow)); }
.bestiary-icon strong {
    position: absolute;
    bottom: 0;
    right: 0;
    padding: var(--space-2xs) var(--space-compact);
    border-radius: var(--radius) 0;
    background: var(--inset);
    color: var(--gold-bright);
    font-variant-numeric: tabular-nums;
    font-size: .95rem;
}
.bestiary figcaption { margin-top: var(--space-xs); font-size: .9rem; line-height: 1.2; overflow-wrap: anywhere; }
.story-empty { opacity: .55; padding: var(--space-2xl) var(--space-md); font-size: .95rem; text-align: center; }
.activity-entry { padding: var(--space-xs) var(--space-compact); white-space: pre-wrap; overflow-wrap: anywhere; border-bottom: 1px solid rgba(var(--ui-base), .06); font-size: .95rem; line-height: 1.4; }
.activity-count { margin-inline-start: var(--space-sm); color: var(--gold); font-variant-numeric: tabular-nums; white-space: nowrap; font-weight: 600; }
.activity-entry--kill, .activity-item-name { font-weight: 700; }
.activity-kill-name { color: rgb(var(--ui-item-special-stat)); }
.activity-entry--positive { color: rgb(var(--ui-success)); }
.activity-entry--negative { background: rgba(var(--ui-danger), .1); }
@media (max-width: 600px) {
    .story-log, .bestiary { padding: var(--space-xs) var(--space-sm); }
    .bestiary-grid { grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); }
    .story-empty { padding: var(--space-md) var(--space-compact); }
}
</style>
