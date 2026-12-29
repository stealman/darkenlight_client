<template>
    <GameDialog guard-opening role="dialog" aria-modal="true" :aria-label="area" aria-describedby="teleport-question"
        backdrop-id="teleport-prompt" backdrop-class="dialog-backdrop--foreground" window-class="adaptive"
        content-class="dialog-content--modal" :title="area" @close="emit('reply', false, false)">
        <div id="teleport-question">
            <p v-if="warning" class="text-warning">{{ t(warning) }}</p>
            {{ t('teleport.question') }}
        </div>
        <label for="teleport-remember">
            <Checkbox input-id="teleport-remember" v-model="remember" binary />
            {{ t('teleport.remember') }}
        </label>
        <div class="dialog-actions dialog-actions--spaced">
            <button type="button" class="dialog-button primary" @click="emit('reply', true, remember)">
                <span class="ui-text-gradient--button-state">{{ t('teleport.enter') }}</span>
            </button>
            <button type="button" class="dialog-button" @click="emit('reply', false, false)">
                <span class="ui-text-gradient--button-state">{{ t('teleport.stay') }}</span>
            </button>
        </div>
    </GameDialog>
</template>

<script setup lang="ts">
import {ref} from 'vue'
import Checkbox from 'primevue/checkbox'
import {useI18n} from '@/i18n'
import GameDialog from './GameDialog.vue'

defineProps<{area: string, warning?: string}>()
const emit = defineEmits<{reply: [enter: boolean, remember: boolean]}>()
const {t} = useI18n()
const remember = ref(false)
</script>

<style scoped>
label {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: var(--space-sm);
    margin-top: var(--space-lg);
    cursor: pointer;
}
</style>
