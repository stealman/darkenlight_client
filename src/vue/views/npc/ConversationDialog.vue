<template>
    <GameDialog backdrop-class="dialog-backdrop--foreground" window-class="adaptive inventory-dialog-window" role="dialog"
        aria-modal="true" aria-labelledby="conversation-speaker" :close-on-backdrop="false" :close-on-escape="false">
        <div class="inventory-content-shell conversation-window-body">
            <header id="conversation-speaker" class="dialog-header conversation-header">
                <span class="ui-text-gradient">{{ page.speaker }}</span>
            </header>
            <ConversationContent :page="page" :busy="busy" @reply="emit('reply', $event)" />
        </div>
    </GameDialog>
</template>

<script setup lang="ts">
import type {ConversationPage} from '@game/game/story/conversation'
import GameDialog from '@/vue/views/GameDialog.vue'
import ConversationContent from './ConversationContent.vue'

defineProps<{page: ConversationPage, busy: boolean}>()
const emit = defineEmits<{reply: [id: string]}>()
</script>

<style scoped>
.conversation-window-body {
    display: flex;
    flex-direction: column;
    overflow: hidden;
}
.conversation-header {
    margin-bottom: 0;
    padding: 9px 16px;
    border-bottom: 1px solid rgba(var(--gui-gold), 0.4);
    letter-spacing: 0.08em;
    text-shadow: none;
}
.conversation-header .ui-text-gradient {
    filter: drop-shadow(0 1px 2px rgb(var(--ui-darkest)));
}
</style>
