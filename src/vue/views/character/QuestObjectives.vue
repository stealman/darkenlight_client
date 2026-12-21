<template>
    <ul class="quest-objectives">
        <li v-for="objective in objectives" :key="objective.text" class="quest-objective"
            :class="{ 'quest-hint--completed': objective.completed }">
            <span class="quest-objective-gem" aria-hidden="true"></span>
            {{ t(objective.text, {remaining: objective.remaining ?? 0}) }}
        </li>
    </ul>
</template>

<script setup lang="ts">
import type {QuestObjective} from '@/data/storyManager'
import {useI18n} from '@/i18n'

defineProps<{objectives: QuestObjective[]}>()
const {t} = useI18n()
</script>

<style scoped>
.quest-objectives { list-style: none; margin: 0; padding: 0; line-height: 1.5; }
.quest-objective {
    display: grid;
    grid-template-columns: 10px 1fr;
    align-items: start;
    gap: var(--space-sm);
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
        conic-gradient(rgba(0, 0, 0, .2) 25%, var(--shadow-deep) 25% 50%,
            transparent 50% 75%, var(--highlight) 75%),
        rgba(var(--gem-color), var(--gem-fill-opacity));
}

.quest-hint--completed { color: rgb(var(--ui-success)); }

.quest-hint--completed .quest-objective-gem {
    --gem-color: var(--ui-success);
    --gem-fill-opacity: 1;
}
</style>
