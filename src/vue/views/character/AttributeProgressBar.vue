<template>
    <button type="button" class="attribute-progress" :aria-label="summary"
            @mouseenter="show($event)" @mousemove="TooltipOverlayManager.moveFromEvent(owner, $event)"
            @mouseleave="TooltipOverlayManager.hideOwnerIfNotPinned(owner)" @click.stop="show($event, true)">
        <span class="attribute-track" role="progressbar" :aria-label="label" :aria-valuenow="Math.floor(percent)"
              :aria-valuetext="summary">
            <span class="attribute-fill" :style="{width: percent + '%'}"></span>
        </span>
        <span>{{ Math.floor(percent) }}%</span>
    </button>
</template>

<script setup lang="ts">
import {computed, onUnmounted, watch} from 'vue'
import type {Attribute, AttributeProgress} from '@game/character/attributeTraining'
import {TooltipOverlayManager} from '@/gui/tooltipOverlayManager'
import {useI18n} from '@/i18n'

const props = defineProps<{stat: Attribute, label: string, progress: AttributeProgress[Attribute]}>()
const {t, locale} = useI18n()
const owner = 'attribute-training-' + props.stat
const percent = computed(() => Math.min(100, props.progress.xp / props.progress.required * 100))
const format = computed(() => new Intl.NumberFormat(locale.value, {maximumFractionDigits: 2}))
const summary = computed(() => t('character.training.next', {
    name: props.label, value: props.progress.base + 1,
    xp: format.value.format(props.progress.xp), required: format.value.format(props.progress.required),
}))
const tooltip = computed(() => ({
    title: summary.value,
    rows: [
        {label: t('character.training.base'), value: String(props.progress.base)},
        {label: t('character.training.softCap'), value: String(props.progress.softCap)},
    ],
    description: t(props.progress.base >= props.progress.softCap ? 'character.training.slower' : 'character.training.hint'),
}))

function show(event: MouseEvent, pin = false) {
    const options = {ownerKey: owner, event, content: tooltip.value}
    if (pin) TooltipOverlayManager.togglePinnedFromEvent(options)
    else if (!TooltipOverlayManager.pinned) TooltipOverlayManager.showFromEvent(options)
}

watch(() => props.progress, () => {
    if (TooltipOverlayManager.isVisibleFor(owner)) TooltipOverlayManager.refresh(tooltip.value)
})
onUnmounted(() => {
    if (TooltipOverlayManager.isVisibleFor(owner)) TooltipOverlayManager.hide()
})
</script>

<style scoped>
.attribute-progress {
    width: 92%;
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    background: none;
    border: 0;
    padding: var(--space-xs) 0;
    color: rgb(var(--character-attribute-accent));
    font: 600 .875rem var(--font-body);
    font-variant-numeric: tabular-nums;
    cursor: var(--ui-cursor-pointer);
}
.attribute-track {
    flex: 1;
    height: 7px;
    background: var(--ink);
    box-shadow: var(--track-shadow);
    border-radius: var(--radius);
}
.attribute-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, rgba(var(--character-attribute-accent), .55), currentColor);
}
.attribute-progress:hover .attribute-track, .attribute-progress:focus-visible .attribute-track {
    outline: 1px solid currentColor;
}
@media (prefers-reduced-motion: no-preference) {
    .attribute-fill { transition: width .25s ease; }
}
</style>
