<template>
    <span v-if="count || custom?.length" class="item-slot-pips" role="img" :aria-label="slotLabel">
        <span v-for="(kind, index) in custom" :key="`filled-${index}`" class="item-slot-pip item-slot-pip--filled"
            :style="{'--slot-gem-color': gemTint(kind)}" />
        <span v-for="slot in count" :key="slot" class="item-slot-pip"></span>
    </span>
</template>

<script setup lang="ts">
import {t} from '@/i18n'
import {computed} from 'vue'
import {getSocketGemColor} from '@/data/items/enchantmentColors'
import type {EnchantmentKind} from '@game/character/items/enchantments'

const props = defineProps<{count?: number, custom?: readonly EnchantmentKind[]}>()
function gemTint(kind: EnchantmentKind) {
    const token = getSocketGemColor(kind)
    return token ? `rgb(var(${token}))` : 'transparent'
}

const slotLabel = computed(() => [
    ...(props.custom ?? []).map(kind => t(`items.enchantments.${kind}`)),
    props.count ? t('items.enchantments.openSlots', {count: props.count}) : '',
].filter(Boolean).join(', '))
</script>

<style scoped>
.item-slot-pips {
    --pip-size: var(--item-slot-pip-size, clamp(7px, 0.8vw, 11px));
    position: absolute;
    z-index: 4;
    left: max(4px, 6%);
    bottom: max(5px, 7%);
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    pointer-events: none;
}
.item-slot-pip {
    width: var(--pip-size);
    aspect-ratio: 1;
    border-radius: 50%;
    box-sizing: border-box;
    border: 1px solid rgba(var(--gui-gold), 0.9);
    background: radial-gradient(circle at 50% 70%, rgb(var(--ui-dark)), rgb(var(--ui-darkest)) 72%);
    box-shadow: inset 0 1px 2px rgb(var(--ui-darkest)), 0 0 0 1px rgba(var(--ui-darkest), 0.85);
}
.item-slot-pip--filled {
    position: relative;
    isolation: isolate;
    width: calc(var(--pip-size) + 2px);
    border: 0;
    background: url('/images/icons/enchant-socket.png') center / 100% no-repeat;
    box-shadow: 0 1px 2px rgba(var(--ui-menu-backdrop), 0.9);
}
.item-slot-pip--filled::after {
    content: '';
    position: absolute;
    inset: 10%;
    border-radius: 50%;
    background: var(--slot-gem-color);
    mix-blend-mode: color;
}
</style>
