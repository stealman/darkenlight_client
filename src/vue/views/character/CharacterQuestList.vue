<template>
    <div id="story-quests" class="quest-list" role="tabpanel" aria-labelledby="story-quests-tab">
        <p v-if="!questSections.length" class="quest-empty">{{ t('story.journal.noQuests') }}</p>
        <section v-for="section in questSections" :key="section.id" class="quest-section">
            <h3 v-if="section.title" class="quest-section-title">
                <span class="ui-text-gradient">{{ t(section.title) }}</span>
            </h3>
            <article v-for="quest in section.quests" :key="quest.id" class="quest-row"
                :class="{ 'quest-row--expanded': expandedQuest === quest.id }">
                <button type="button" class="quest-toggle" :aria-expanded="expandedQuest === quest.id"
                    :aria-controls="'quest-details-' + quest.id" @click="toggleQuest(quest.id)">
                    <span class="quest-chevron" aria-hidden="true"></span>
                    <span class="quest-title ui-text-gradient--no-shadow"
                        :class="quest.active ? 'quest-title--active' : 'ui-text-gradient'">{{ t(quest.title) }}</span>
                    <span v-if="quest.active" class="quest-status">{{ t('story.journal.activeQuest') }}</span>
                    <span v-else class="quest-status">{{ t('story.journal.completed') }}</span>
                </button>
                <div :id="'quest-details-' + quest.id" class="quest-details" :aria-hidden="expandedQuest !== quest.id">
                    <div class="quest-details-clip">
                        <p>{{ t(quest.description) }}</p>
                        <ul v-if="quest.objectives.length">
                            <li v-for="objective in quest.objectives" :key="objective.text" class="quest-objective"
                                :class="{ 'quest-hint--completed': objective.completed }">
                                <span class="quest-objective-gem" aria-hidden="true"></span>
                                {{ t(objective.text, {remaining: objective.remaining ?? 0}) }}
                            </li>
                        </ul>
                    </div>
                </div>
            </article>
        </section>
    </div>
</template>

<script setup lang="ts">
import {ref} from 'vue'
import {StoryManager} from '@/data/storyManager'
import {useI18n} from '@/i18n'

const {t} = useI18n()
const {questSections} = StoryManager
const expandedQuest = ref<string | null>(null)

function toggleQuest(id: string) {
    expandedQuest.value = expandedQuest.value === id ? null : id
}

defineExpose({
    expandQuest(id: string) {
        expandedQuest.value = id
    },
})
</script>

<style scoped>
.quest-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    text-align: left;
    padding: 8px;
}

.quest-empty {
    color: rgb(var(--ui-dark));
    padding: 10px 6px;
    font-size: 0.8rem;
}

.quest-section + .quest-section { margin-top: 14px; }
.quest-section-title {
    margin: 0 0 6px;
    padding: 4px 8px 6px;
    border-bottom: 1px solid var(--ui-field-border);
    font-size: 0.95rem;
    line-height: 1.35;
}
.quest-row + .quest-row { margin-top: 6px; }

.quest-row {
    border: 1px solid rgba(var(--ui-base), 0.15);
    border-radius: 6px;
    background: rgba(var(--ui-darkest), 0.45);
}

.quest-row--expanded {
    border-color: rgba(var(--ui-durability-warning), 0.5);
}

.quest-toggle {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 6px 12px;
    border: 0;
    background: transparent;
    color: rgb(var(--ui-base));
    cursor: var(--ui-cursor-pointer);
    font: inherit;
    text-align: left;
}

.quest-toggle:hover { background: rgba(var(--ui-base), 0.07); }
.quest-toggle:focus-visible { outline: 1px solid rgb(var(--ui-durability-warning)); outline-offset: -2px; }
.quest-title { flex: 1; font-size: 0.85rem; font-weight: 500; }
.quest-title--active, .quest-status { color: rgb(var(--ui-success)); }
.quest-status { font-size: 0.72rem; white-space: nowrap; }
.quest-chevron {
    width: 6px;
    height: 6px;
    border: solid rgb(var(--ui-dark));
    border-width: 0 1px 1px 0;
    transform: rotate(-45deg);
    transition: transform 230ms ease;
}
.quest-row--expanded .quest-chevron { transform: rotate(45deg); }

.quest-details {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 260ms ease;
}
.quest-row--expanded .quest-details { grid-template-rows: 1fr; }
.quest-details-clip { min-height: 0; overflow: hidden; }
.quest-details p, .quest-details ul { margin: 0; padding: 0 12px 12px 28px; font-size: 0.85rem; line-height: 1.5; }
.quest-details p { font-size: 0.8rem; }
.quest-details ul { list-style: none; }

.quest-objective {
    display: grid;
    grid-template-columns: 10px 1fr;
    align-items: start;
    gap: 8px;
    color: rgb(var(--ui-dark));
}

.quest-objective-gem {
    --gem-color: var(--ui-danger);
    --gem-fill-opacity: .3;
    box-sizing: border-box;
    width: 9px;
    height: 9px;
    margin: calc((1.5em - 9px) / 2) auto 0;
    border: 1px solid rgba(var(--gem-color), .8);
    border-radius: 1px;
    transform: rotate(45deg);
    background:
        conic-gradient(rgba(0, 0, 0, .2) 25%, rgba(0, 0, 0, .5) 25% 50%,
            transparent 50% 75%, rgba(255, 255, 255, .16) 75%),
        rgba(var(--gem-color), var(--gem-fill-opacity));
}

.quest-hint--completed { color: rgb(var(--ui-success)); }

.quest-hint--completed .quest-objective-gem {
    --gem-color: var(--ui-success);
    --gem-fill-opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
    .quest-details, .quest-chevron { transition: none; }
}
</style>
