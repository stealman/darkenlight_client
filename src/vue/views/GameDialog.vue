<template>
    <div
        :id="backdropId"
        :class="backdropClass"
        :data-click-sound="closeOnBackdrop ? 'self' : undefined"
        @click.self="onBackdropClick"
    >
        <div
            ref="windowRef"
            :class="windowClass"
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
import { computed, onMounted, onUnmounted, onUpdated, ref } from 'vue'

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
