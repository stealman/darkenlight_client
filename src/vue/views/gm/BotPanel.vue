<template>
    <section class="gm-editor">
        <header class="gm-editor__header"><strong>Place a server bot</strong></header>
        <p class="gm-editor__hint">
            Click a free tile to place a Fighter named BOT. Its name and origin persist; gameplay state resets after a server restart.
        </p>
        <div class="gm-editor__actions">
            <button class="dialog-button" @click="existingBotsDialog?.openDialog()">Existing Bots</button>
        </div>
    </section>
    <ExistingBotsDialog ref="existingBotsDialog" />
</template>

<script setup lang="ts">
import { ref } from 'vue'
import ExistingBotsDialog from '@/vue/views/gm/ExistingBotsDialog.vue'

const existingBotsDialog = ref<InstanceType<typeof ExistingBotsDialog> | null>(null)
</script>
