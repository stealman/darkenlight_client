<template>
    <div class="conversation-layout">
        <section ref="transcript" class="dialog-content conversation-content" role="log" aria-live="polite">
            <div v-for="(line, index) in lines" :key="index" class="conversation-line"
                :class="{ 'conversation-line--player': line.player }">
                <strong v-if="lines.length > 1 || line.speakerKey || line.speaker !== heading" class="conversation-name">{{ line.speakerKey ? t(line.speakerKey) : line.speaker }}</strong>
                <p v-if="line.stageDirection" class="conversation-direction"><em>{{ t(line.stageDirection) }}</em></p>
                <p v-if="index === lines.length - 1">
                    <span class="conversation-readable">{{ spokenText }}</span>
                    <span aria-hidden="true">{{ revealedText }}<span class="conversation-unrevealed">{{ remainingText }}</span></span>
                </p>
                <p v-else>{{ t(line.text) }}</p>
                <ul v-if="line.items.length" class="conversation-rewards" :class="{
                    'conversation-rewards--waiting': index === lines.length - 1 && speaking,
                    'conversation-rewards--reveal': index === lines.length - 1 && !speaking,
                }">
                    <li v-for="({item, count}, itemIndex) in line.items" :key="item.id" :style="{ '--reward-index': itemIndex }">
                        <span class="item-icon-frame conversation-reward-icon">
                            <img :src="getItemImage(item)" alt="" />
                            <ItemSlotPips :count="item.openEnchantSlots" :custom="item.customEnchantments" />
                        </span>
                        <span>{{ count && count > 1 ? `${count}× ${item.name}` : item.name }}</span>
                    </li>
                </ul>
                <p v-for="hint in line.hints" :key="hint.text" class="conversation-hint"
                    :class="{ 'conversation-rewards--waiting': index === lines.length - 1 && speaking }">
                    {{ t(hint.text) }}
                    <img v-if="hint.icon" :src="hint.icon" alt="" />
                </p>
            </div>
            <p v-if="page.error" class="conversation-error" role="alert">{{ t(page.error) }}</p>
        </section>
        <footer ref="replyList" class="conversation-replies" :class="{'conversation-topics': chat}">
            <em v-if="continuing" role="status">{{ t('story.talk.continuing') }}</em>
            <template v-else>
                <button v-for="reply in page.replies" :key="reply.id" type="button" class="conversation-reply"
                    :disabled="busy" @click="chooseReply(reply.id)">
                    <span v-if="!chat" class="quest-star" aria-hidden="true">{{ reply === page.replies[0] ? QUEST_MARKER_STAR : '◇' }}</span>
                    <span>{{ t(reply.text) }}</span>
                    <span v-if="reply.read" class="topic-read" :title="t('story.talk.read')">
                        <span aria-hidden="true">✓</span>
                        <span class="conversation-readable">{{ t('story.talk.read') }}</span>
                    </span>
                </button>
            </template>
        </footer>
    </div>
</template>

<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue'
import type {ConversationPage} from '@game/game/story/conversation'
import {Item} from '@/data/items/item'
import {CharacterActions} from '@/data/actions/characterActions'
import {QUEST_MARKER_STAR} from '@/gui/questMarkers'
import {useI18n} from '@/i18n'
import {getItemImage, getItemStackCount} from '@/vue/views/inventory/itemTooltip'
import ItemSlotPips from '@/vue/views/inventory/ItemSlotPips.vue'

const props = defineProps<{page: ConversationPage, busy: boolean, chat?: boolean, heading?: string}>()
const emit = defineEmits<{reply: [id: string], topicRead: [id: string]}>()
const {t} = useI18n()
const transcript = ref<HTMLElement>()
const replyList = ref<HTMLElement>()
const step = ref(0)
const continuation = computed(() => props.page.continuation ?? [])
const continuing = computed(() => step.value < continuation.value.length)
const spokenText = computed(() => t((continuation.value[step.value - 1] ?? props.page).text))
const letters = computed(() => Array.from(spokenText.value))
const visibleCount = ref(0)
const speaking = computed(() => visibleCount.value < letters.value.length)
const revealedText = computed(() => letters.value.slice(0, visibleCount.value).join(''))
const remainingText = computed(() => letters.value.slice(visibleCount.value).join(''))
const lines = computed(() => [...(props.page.history ?? []), props.page, ...continuation.value.slice(0, step.value)].map(line => {
    const items = (line.rewards ?? []).map(reward => {
        const item = Item.fromData({...reward, atts: new Map(Object.entries(reward.atts))})
        return {item, count: getItemStackCount(item)}
    })
    const hints: {text: string, icon?: string}[] = []
    if (line.tutorialHint) {
        hints.push({text: line.tutorialHint})
    }
    if (line.partyInviteHint) {
        hints.push({text: line.partyInviteHint, icon: '/images/icons/buttons/btn_party_invite.png'})
    }
    if (line.equipRewardHint && items.length) {
        hints.push({text: 'story.escapeMine.conversation.equipRewardHint', icon: '/images/icons/buttons/btn_backpack.png'})
    }
    if (line.switchRewardWeaponsHint) {
        hints.push({text: 'story.escapeMine.conversation.switchRewardWeaponsHint',
            icon: `/images/icons/buttons/${CharacterActions.EQUIP_STORED_WEAPONS.image}.png`})
    }
    return {...line, items, hints}
}))

watch(() => props.page, () => { step.value = 0 })

watch([() => props.page, step, spokenText], (_, __, onCleanup) => {
    if (!continuing.value) return
    const readingTime = Math.min(2200, Math.max(1400, letters.value.length * 10))
    const timer = window.setTimeout(() => step.value++, readingTime)
    onCleanup(() => window.clearTimeout(timer))
}, {immediate: true})

watch([spokenText, () => props.page.history?.length, () => props.page.error], ([, , error], _, onCleanup) => {
    const length = letters.value.length
    if (error || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        visibleCount.value = length
        return
    }

    visibleCount.value = 0
    const duration = Math.min(1100, Math.max(220, length * 14))
    const start = performance.now()
    let frame = requestAnimationFrame(function reveal(time) {
        const progress = Math.max(0, time - start) / duration
        visibleCount.value = Math.min(length, Math.floor(progress * length))
        if (visibleCount.value < length) frame = requestAnimationFrame(reveal)
    })
    onCleanup(() => cancelAnimationFrame(frame))
}, {immediate: true})

watch([() => props.page, speaking, continuing], ([page, revealing, pending]) => {
    if (page.topicId && !revealing && !pending) emit('topicRead', page.topicId)
}, {flush: 'post', immediate: true})

function chooseReply(id: string) {
    if (props.busy || continuing.value) return
    emit('reply', id)
}

let lastAutoScroll = 0
watch([() => props.page, step], async ([page, index]) => {
    if (!page.history?.length && !index) return
    const log = transcript.value
    // Keep following long lines on small screens unless the reader scrolled back.
    if (index && log && log.scrollTop < lastAutoScroll - 8) return
    await nextTick()
    const container = transcript.value
    const latest = container?.lastElementChild
    if (!container || !latest) return
    if (page.continuation) {
        container.scrollTop += latest.getBoundingClientRect().top - container.getBoundingClientRect().top
        lastAutoScroll = container.scrollTop
    } else container.scrollTop = container.scrollHeight
}, {immediate: true})

watch([() => props.page, () => props.busy, continuing], async ([, busy, pending]) => {
    if (busy || pending) return
    await nextTick()
    replyList.value?.querySelector('button')?.focus()
}, {immediate: true})
</script>

<style scoped>
.conversation-layout {
    --conversation-inset: var(--space-lg);
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
}
.conversation-content {
    flex: 1 1 auto;
    max-height: 36dvh;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-md) var(--conversation-inset) var(--space-lg);
    text-align: left;
    font-size: 1.16rem;
    line-height: 1.65;
}
.conversation-content p {
    margin: 0;
    white-space: pre-line;
    overflow-wrap: anywhere;
}
.conversation-readable {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}
.conversation-unrevealed,
.conversation-rewards--waiting { visibility: hidden; }
.conversation-line {
    padding: var(--space-2xs) 0 var(--space-xs) var(--space-md);
    border-left: 2px solid rgba(var(--gui-gold), 0.35);
}
.conversation-line + .conversation-line { margin-top: var(--space-xl); }
.conversation-name {
    display: block;
    color: var(--gold);
    font-size: 1.05rem;
    letter-spacing: 0.03em;
    text-shadow: 0 1px 2px rgb(var(--ui-darkest));
    overflow-wrap: anywhere;
}
.conversation-line--player {
    border-left-color: rgba(var(--ui-success), 0.42);
    color: rgb(var(--ui-success));
    background: linear-gradient(90deg, rgba(var(--ui-success), 0.06), transparent 75%);
}
.conversation-line--player .conversation-name { color: inherit; }
.conversation-content .conversation-direction {
    margin-bottom: var(--space-2xs);
    color: rgb(var(--ui-dark));
}
.conversation-content .conversation-error { margin-top: var(--space-md); }
.conversation-rewards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 185px), 1fr));
    gap: var(--space-sm);
    max-width: 780px;
    margin: var(--space-md) 0 var(--space-2xs);
    padding: 0;
    list-style: none;
}
.conversation-rewards li {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    padding: var(--space-xs) var(--space-sm);
    border: var(--edge);
    border-radius: var(--radius-sm);
    background: rgba(var(--ui-dark), 0.07);
    font-size: var(--font-small);
    line-height: 1.4;
    overflow-wrap: anywhere;
}
.conversation-reward-icon { position: relative; display: grid; place-items: center; width: 42px; height: 42px; flex: none; --item-slot-pip-size: 7px; }
.conversation-reward-icon img { width: 88%; height: 88%; object-fit: contain; }
.conversation-content .conversation-hint {
    margin-top: var(--space-compact);
    color: rgb(var(--ui-dark));
    font-size: var(--font-small);
}
.conversation-hint img {
    width: 22px;
    height: 22px;
    vertical-align: middle;
}
.conversation-rewards--reveal li {
    animation: conversation-reward-in 240ms ease-out both;
    animation-delay: calc(var(--reward-index) * 70ms);
}
@keyframes conversation-reward-in {
    from { opacity: 0; transform: translateY(3px); }
    to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
    .conversation-rewards--reveal li { animation: none; }
}
.conversation-replies {
    flex: none;
    display: grid;
    gap: var(--space-sm);
    padding: var(--space-sm) var(--conversation-inset);
}
.conversation-topics {
    max-height: 32dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
}
.conversation-reply {
    display: flex;
    align-items: baseline;
    width: 100%;
    gap: var(--space-md);
    border: var(--edge);
    border-radius: var(--radius);
    padding: var(--space-md) var(--space-lg);
    background: var(--inset);
    color: var(--paper);
    font: inherit;
    text-align: left;
    cursor: var(--ui-cursor-pointer);
}
.conversation-reply:first-child .quest-star { color: var(--teal); }
.conversation-reply::after { content: "›"; color: var(--gold); margin-left: auto; }
.topic-read { margin-left: auto; color: rgb(var(--ui-success)); font-weight: 700; }
.conversation-reply:has(.topic-read)::after { margin-left: 0; }
.conversation-reply:first-child, .conversation-reply:not(:disabled):hover { background: var(--warm-wash); border-color: var(--bronze); color: var(--gold-bright); }
.conversation-reply:focus-visible { outline: 1px solid var(--ui-field-border); outline-offset: 3px; }
.conversation-reply:disabled { opacity: 0.6; cursor: default; }
@media (max-height: 480px) {
    .conversation-layout { --conversation-inset: var(--space-sm); }
    .conversation-content { padding-block: var(--space-xs); font-size: 1rem; line-height: 1.4; }
    .conversation-reply { padding: var(--space-sm) var(--space-md); }
}
</style>
