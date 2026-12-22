<template>
    <GameDialog guard-opening backdrop-class="dialog-backdrop--foreground" window-class="adaptive conversation-window" role="dialog"
        aria-modal="true" :aria-label="page.speaker" :title="page.speaker" :close-on-backdrop="false" :close-on-escape="false">
        <ConversationContent :heading="page.speaker" :page="page" :busy="busy" @reply="emit('reply', $event)" />
    </GameDialog>
</template>

<script setup lang="ts">
import type {ConversationPage} from '@game/game/story/conversation'
import GameDialog from '@/vue/views/GameDialog.vue'
import ConversationContent from './ConversationContent.vue'

defineProps<{page: ConversationPage, busy: boolean}>()
const emit = defineEmits<{reply: [id: string]}>()
</script>
