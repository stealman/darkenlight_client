<template>
    <GameDialog guard-opening role="dialog" aria-modal="true" :aria-label="t('opportunities.wait')"
        :title="t('opportunities.wait')" window-class="adaptive" class="wait-dialog dialog-backdrop--foreground"
        :class="{'wait-dark': dark}" :style="{'--wait-fade': fadeMs + 'ms'}"
        :close-on-backdrop="!busy" :close-on-escape="!busy" @close="emit('close')">
        <div class="wait-times">
            <div>{{ t('campfireWait.now') }}<strong>{{ t('dayNight.dateTime', now) }}</strong></div>
            <span aria-hidden="true">→</span>
            <div>{{ t('campfireWait.after') }}<strong>{{ t('dayNight.dateTime', after) }}</strong></div>
        </div>
        <div class="wait-duration">
            <button type="button" class="dialog-button" :aria-label="t('campfireWait.less')"
                :disabled="busy || hours <= 1" @click="hours--">−</button>
            <output for="wait-hours">{{ hours }} h</output>
            <button type="button" class="dialog-button" :aria-label="t('campfireWait.more')"
                :disabled="busy || hours >= 24" @click="hours++">+</button>
        </div>
        <input id="wait-hours" v-model.number="hours" class="range-slider" type="range" min="1" max="24" step="1"
            :aria-label="t('campfireWait.hours')" :disabled="busy">
        <div class="wait-limits" aria-hidden="true"><span>1 h</span><span>24 h</span></div>
        <p v-if="error" role="alert" class="text-warning">{{ t(`campfireWait.${error}`) }}</p>
        <button class="dialog-button primary" type="button" :disabled="busy" @click="confirm">
            {{ t(busy ? 'campfireWait.waiting' : 'opportunities.wait') }}
        </button>
    </GameDialog>
</template>

<script setup lang="ts">
import {computed, onUnmounted, ref, watch} from 'vue'
import {Lights} from '@/babylon/scene/lights'
import {useI18n} from '@/i18n'
import {Connector} from '@/network/connector'
import type {CampfireWaitResult} from '@/network/messageIfs'
import {CampfireWaitMsg} from '@/network/messages'
import GameDialog from './GameDialog.vue'

const props = defineProps<{fire: {worldId: number, x: number, z: number, result?: CampfireWaitResult}}>()
const emit = defineEmits(['close'])
const {t} = useI18n()
const hours = ref(1)
const now = ref(Lights.getGameTimeInfo())
const after = computed(() => {
    const [hour, minute] = now.value.time.split(':')
    const end = Number(hour) + hours.value
    return {day: now.value.day + Math.floor(end / 24), time: String(end % 24).padStart(2, '0') + ':' + minute}
})
const busy = ref(false)
const dark = ref(false)
const error = ref('')
const fadeMs = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 550
const clock = window.setInterval(() => {
    if (!busy.value) now.value = Lights.getGameTimeInfo()
}, 500)
let timer: number

function confirm() {
    if (busy.value) return
    error.value = ''
    busy.value = dark.value = true
    timer = window.setTimeout(() => {
        const {worldId, x, z} = props.fire
        timer = window.setTimeout(() => finish('timeout'), 8000)
        Connector.sendMessage(new CampfireWaitMsg({worldId, x, z, hours: hours.value}))
    }, fadeMs)
}

watch(() => props.fire.result, result => {
    if (result && busy.value) finish('error' in result ? result.error : '')
})

function finish(reason: string) {
    window.clearTimeout(timer)
    dark.value = false
    error.value = reason
    timer = window.setTimeout(() => {
        if (reason) busy.value = false
        else emit('close')
    }, fadeMs)
}

onUnmounted(() => {
    window.clearInterval(clock)
    window.clearTimeout(timer)
})
</script>

<style scoped>
.wait-dialog { transition: background-color var(--wait-fade) ease-in-out; }
.wait-dialog.wait-dark { background-color: var(--black); }
.wait-dialog :deep(.dialog-window) { width: min(420px, 94vw); }
.wait-dialog :deep(.dialog-title) { white-space: nowrap; }
.wait-dialog :deep(.dialog-title::before),
.wait-dialog :deep(.dialog-title::after) { flex: 1 1 0; max-width: 82px; }
.wait-times, .wait-duration, .wait-limits { display: flex; align-items: center; justify-content: space-between; }
.wait-times { color: var(--paper-dim); padding-bottom: var(--space-md); border-bottom: var(--edge); }
.wait-times div { flex: 1; }
.wait-times strong { display: block; color: var(--gold-bright); }
.wait-duration { justify-content: center; gap: var(--space-lg); margin: var(--space-md) auto; }
.wait-duration output { font-size: 1.5rem; min-width: 4ch; color: var(--gold); }
.range-slider { width: calc(100% - var(--space-lg)); margin: var(--space-sm) auto; }
.wait-limits { font-size: var(--font-small); color: var(--paper-dim); margin-bottom: var(--space-sm); }
.primary { min-width: 45%; }
</style>
