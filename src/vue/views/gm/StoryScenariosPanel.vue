<template>
    <section class="gm-editor">
        <header class="gm-editor__header"><strong>{{ t('story.gmScenarios.title') }}</strong></header>
        <details v-for="chapter in chapters" :key="chapter" class="gm-day-night-section">
            <summary>{{ chapter === 0 ? t('story.gmScenarios.intro') : t('story.gmScenarios.act', {number: chapter}) }}</summary>
            <div class="gm-editor__fields">
                <button v-if="chapter === 0" type="button" class="dialog-button" @click="preview('mineExit')">
                    {{ t('story.gmScenarios.mineExit') }}
                </button>
                <template v-else-if="chapter === 1">
                    <button type="button" class="dialog-button" @click="preview('mineCleanup')">
                        {{ t('story.gmScenarios.mineCleanup') }}
                    </button>
                    <button type="button" class="dialog-button" @click="preview('mineCamp')">
                        {{ t('story.gmScenarios.mineCamp') }}
                    </button>
                </template>
                <p v-else class="gm-editor__hint">{{ t('story.gmScenarios.empty') }}</p>
            </div>
        </details>
    </section>
</template>

<script setup lang="ts">
import {Connector} from '@/network/connector'
import {GMStoryScenarioMsg} from '@/network/messages'
import {useI18n} from '@/i18n'

const {t} = useI18n()
const chapters = [0, 1, 2, 3, 4]

function preview(scenario: GMStoryScenarioMsg['d']['scenario']) {
    Connector.sendMessage(new GMStoryScenarioMsg({scenario}))
}
</script>
