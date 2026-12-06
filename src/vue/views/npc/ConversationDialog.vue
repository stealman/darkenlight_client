<template>
    <GameDialog class="conversation-dialog" window-class="adaptive inventory-dialog-window" role="dialog"
        aria-modal="true" aria-labelledby="conversation-speaker" :close-on-backdrop="false" :close-on-escape="false">
        <div class="inventory-content-shell conversation-layout">
            <header id="conversation-speaker" class="dialog-header">{{ page.speaker }}</header>
            <section :key="page.text" class="dialog-content conversation-content" aria-live="polite">
                <p>{{ t(page.text) }}</p>
                <ul v-if="rewards.length" class="conversation-rewards">
                    <li v-for="item in rewards" :key="item.id">
                        <img :src="getItemImage(item)" alt="" />
                        <span>{{ item.name }}</span>
                    </li>
                </ul>
                <p v-if="page.error" class="conversation-error" role="alert">{{ t(page.error) }}</p>
            </section>
            <footer ref="replyList" class="conversation-replies">
                <button v-for="reply in page.replies" :key="reply.id" type="button" class="conversation-reply"
                    :disabled="busy" @click="emit('reply', reply.id)">
                    <span class="quest-star" aria-hidden="true">{{ QUEST_MARKER_STAR }}</span>
                    <span>{{ t(reply.text) }}</span>
                </button>
            </footer>
        </div>
    </GameDialog>
</template>

<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue'
import type {ConversationPage} from '@game/game/story/mineExitConversation'
import {Item} from '@/data/items/item'
import {QUEST_MARKER_STAR} from '@/data/storyManager'
import {useI18n} from '@/i18n'
import GameDialog from '@/vue/views/GameDialog.vue'
import {getItemImage} from '@/vue/views/inventory/itemTooltip'

const props = defineProps<{page: ConversationPage, busy: boolean}>()
const emit = defineEmits<{reply: [id: string]}>()
const {t} = useI18n()
const replyList = ref<HTMLElement>()
const rewards = computed(() => (props.page.rewards ?? []).map(item =>
    Item.fromData({...item, atts: new Map(Object.entries(item.atts))})))

watch([() => props.page, () => props.busy], async ([, busy]) => {
    if (busy) return
    await nextTick()
    replyList.value?.querySelector('button')?.focus()
}, {immediate: true})
</script>

<style scoped>
.conversation-dialog { z-index: 110; }
.conversation-layout {
    display: flex;
    flex-direction: column;
    overflow: hidden;
}
.conversation-content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 14px 20px;
    text-align: left;
}
.conversation-content p { margin: 0; }
.conversation-content .conversation-error { margin-top: 12px; }
.conversation-rewards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
    gap: 6px 12px;
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
}
.conversation-rewards li { display: flex; align-items: center; gap: 8px; overflow-wrap: anywhere; }
.conversation-rewards img { width: 42px; height: 42px; object-fit: contain; flex: none; }
.conversation-replies {
    flex: none;
    display: grid;
    gap: 5px;
    border-top: 1px solid var(--ui-field-border);
    padding: 10px 20px;
}
.conversation-reply {
    display: flex;
    align-items: baseline;
    justify-self: start;
    gap: 8px;
    border: 0;
    padding: 8px 0;
    background: none;
    color: rgb(var(--ui-base));
    font: inherit;
    text-align: left;
    cursor: var(--ui-cursor-pointer);
}
.conversation-reply:not(:disabled):hover > :last-child { text-decoration: underline; }
.conversation-reply:focus-visible { outline: 1px solid var(--ui-field-border); outline-offset: 3px; }
.conversation-reply:disabled { opacity: 0.6; cursor: default; }
</style>
