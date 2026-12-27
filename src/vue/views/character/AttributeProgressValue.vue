<template>
    <button type="button" class="attribute-progress" :aria-label="`${label} ${value}, ${tooltip.title}, ${experience}`"
            @mouseenter="show($event)" @mousemove="TooltipOverlayManager.moveFromEvent(owner, $event)"
            @mouseleave="TooltipOverlayManager.hideOwnerIfNotPinned(owner)" @click.stop="show($event, true)">
        <span class="attribute-number" :style="{backgroundSize: '100% ' + percent + '%'}">{{ value }}</span>
    </button>
</template>

<script setup lang="ts">
import {computed, onUnmounted, watch} from 'vue'
import type {Attribute, AttributeProgress} from '@game/character/attributeTraining'
import {TooltipOverlayManager} from '@/gui/tooltipOverlayManager'
import {useI18n} from '@/i18n'

const props = defineProps<{stat: Attribute, label: string, value: number, progress: AttributeProgress[Attribute]}>()
const {locale} = useI18n()
const owner = 'attribute-training-' + props.stat
const percent = computed(() => Math.min(100, props.progress.xp / props.progress.required * 100))
const format = computed(() => new Intl.NumberFormat(locale.value, {maximumFractionDigits: 2}))
const experience = computed(() => `${format.value.format(props.progress.xp)} / ${format.value.format(props.progress.required)} XP`)
const tooltip = computed(() => ({
    title: Math.floor(percent.value) + '%',
    titleMeta: experience.value,
    titleMetaClassName: 'ui-tooltip-title-meta--skill-rank',
}))

function show(event: MouseEvent, pin = false) {
    const options = {ownerKey: owner, event, content: tooltip.value}
    if (pin) TooltipOverlayManager.togglePinnedFromEvent(options)
    else if (!TooltipOverlayManager.pinned) TooltipOverlayManager.showFromEvent(options)
}

watch(tooltip, () => {
    if (TooltipOverlayManager.isVisibleFor(owner)) TooltipOverlayManager.refresh(tooltip.value)
})
onUnmounted(() => {
    TooltipOverlayManager.hideOwner(owner)
})
</script>

<style scoped>
.attribute-progress {
    display: grid;
    place-items: center;
    min-width: 2em;
    min-height: 1.15em;
    background: none;
    border: 0;
    padding: 0;
    color: rgb(var(--character-attribute-accent));
    font: 900 clamp(2.25rem, 6vmin, 3.4rem)/1 var(--font-body);
    font-variant-numeric: lining-nums tabular-nums;
    cursor: var(--ui-cursor-pointer);
}
.attribute-number {
    /* Match the fill range to the digits, excluding the font's leading. */
    line-height: .65;
    letter-spacing: .075em;
    padding-inline-start: .075em;
    text-box: trim-both cap alphabetic;
    -webkit-text-stroke: .022em currentColor;
    -webkit-text-fill-color: transparent;
    background: linear-gradient(to top, rgba(var(--character-attribute-accent), .72), currentColor 85%,
        color-mix(in srgb, currentColor 65%, var(--paper))) bottom / 100% 0 no-repeat;
    background-clip: text;
    text-shadow: none;
}
.attribute-progress:is(:hover, :focus-visible) .attribute-number {
    filter: drop-shadow(0 0 5px rgba(var(--character-attribute-accent), .45));
}
@media (prefers-reduced-motion: no-preference) {
    .attribute-number { transition: background-size .25s ease; }
}
</style>
