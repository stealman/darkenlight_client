<template>
    <div
        :id="backdropId"
        :class="backdropClass"
        :data-click-sound="closeOnBackdrop && !inputGuarded ? 'self' : undefined"
        @pointerdown.capture="onDialogPress"
        @click.capture="guardDialogClick"
        @click.self="onBackdropClick"
    >
        <div
            ref="windowRef"
            :class="windowClass"
            :inert="inputGuarded"
            @input="updateRangeSkin"
            @change="updateRangeSkin"
        >
            <DialogFrame />
            <button v-if="closeOnEscape && (closeOnBackdrop || showClose)" type="button" class="dialog-close" :aria-label="t('common.close')" @click="closeDialog">×</button>
            <div class="dialog-surface">
                <div v-if="title" class="dialog-title">{{ title }}</div>
                <div v-if="subtitle" class="dialog-subtitle">{{ subtitle }}</div>
                <div v-if="$slots.header" class="dialog-header">
                    <slot name="header" />
                </div>
                <div :class="contentClass">
                    <slot />
                </div>
                <slot name="footer" />
            </div>
        </div>
        <slot name="overlay" />
    </div>
</template>

<script setup lang="ts">
import DialogFrame from '@/vue/views/DialogFrame.vue'
import { computed, onMounted, onUnmounted, onUpdated, ref, watch } from 'vue'
import { Settings } from '@/settings/settings'

import { useI18n } from '@/i18n'

const { t } = useI18n()
const props = withDefaults(defineProps<{
    title?: string
    subtitle?: string
    showClose?: boolean
    backdropId?: string
    backdropClass?: string | string[]
    windowClass?: string | string[]
    contentClass?: string | string[]
    closeOnBackdrop?: boolean
    closeOnEscape?: boolean
    guardOpening?: boolean
}>(), {
    backdropId: undefined,
    backdropClass: '',
    windowClass: '',
    contentClass: '',
    closeOnBackdrop: true,
    closeOnEscape: true,
})

const emit = defineEmits(['close', 'backdrop-click'])
const windowRef = ref<HTMLElement | null>(null)

// Keep the backdrop hit-testable so a trailing tap cannot reach the game either.
const PHONE_OPEN_GUARD_MS = 500
const inputGuarded = ref(false)
let awaitingFreshPress = false
watch(() => props.guardOpening, (opening, _, onCleanup) => {
    inputGuarded.value = !!opening && Settings.deviceType === 'PHONE'
    awaitingFreshPress = inputGuarded.value
    if (!inputGuarded.value) return
    const timer = window.setTimeout(() => { inputGuarded.value = false }, PHONE_OPEN_GUARD_MS)
    onCleanup(() => window.clearTimeout(timer))
}, { immediate: true })

// A touch that starts on the inert window can generate a click on a reply
// after the timer expires. Only a new press can arm pointer clicks.
function onDialogPress() {
    if (!inputGuarded.value) awaitingFreshPress = false
}

function guardDialogClick(event: MouseEvent) {
    if (!inputGuarded.value && (!awaitingFreshPress || event.detail === 0)) return
    event.preventDefault()
    event.stopImmediatePropagation()
}

// Native range controls keep their behavior; only expose the fill to the skin.
const updateRangeSkin = () => {
    windowRef.value?.querySelectorAll<HTMLInputElement>('input.range-slider').forEach((input) => {
        const min = Number(input.min || 0)
        const max = Number(input.max || 100)
        const fraction = max > min ? (Number(input.value) - min) / (max - min) : 0
        const fill = `${Math.max(0, Math.min(1, fraction)) * 100}%`
        if (input.style.getPropertyValue('--gui-range-fill') !== fill) input.style.setProperty('--gui-range-fill', fill)
    })
}
onUpdated(updateRangeSkin)

const backdropClass = computed(() => ['dialog-backdrop', props.backdropClass])
const windowClass = computed(() => ['dialog-window', props.windowClass])
const contentClass = computed(() => ['dialog-content', props.contentClass])

const closeDialog = () => {
    emit('close')
}

const onBackdropClick = () => {
    if (inputGuarded.value) return
    emit('backdrop-click')
    if (!props.closeOnBackdrop) return
    closeDialog()
}

const onDialogKeyDown = (event: KeyboardEvent) => {
    if (!props.closeOnEscape) return
    if (event.key === 'Escape') {
        closeDialog()
    }
}

onMounted(() => {
    updateRangeSkin()
    window.addEventListener('keydown', onDialogKeyDown)
})

onUnmounted(() => {
    window.removeEventListener('keydown', onDialogKeyDown)
})

defineExpose({
    windowRef,
})
</script>
