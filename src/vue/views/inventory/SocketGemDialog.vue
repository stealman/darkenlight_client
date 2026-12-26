<template>
    <Teleport to="body">
        <GameDialog :title="gem.name ?? ''" :subtitle="t('items.jewelry.choose')" class="gem-dialog"
                    window-class="adaptive" @close="emit('close')">
            <div v-if="!choices.length">{{ t('items.jewelry.none') }}</div>
            <div v-else-if="!selected" class="gem-choices">
                <button v-for="choice in choices" :key="choice.itemId + '-' + choice.socket" type="button"
                        class="dialog-button" :disabled="choice.previous === gem.cbId" @click="selected = choice">
                    <img :src="choice.image" alt="" />
                    <span>{{ choice.title }}<br>{{ choice.label }}</span>
                </button>
            </div>
            <div v-else class="gem-confirm">
                <img :src="selected.image" alt="" />
                <div>{{ selected.title }}</div>
                <div>{{ selected.label }} → {{ gem.name }}</div>
                <strong v-if="selected.previous">{{ t('items.jewelry.warning') }}</strong>
                <button type="button" class="dialog-button" @click="confirm">
                    {{ t(selected.previous ? 'items.jewelry.replace' : 'items.jewelry.set') }}
                </button>
                <button type="button" class="dialog-button" @click="selected = null">{{ t('items.jewelry.back') }}</button>
            </div>
        </GameDialog>
    </Teleport>
</template>

<script setup lang="ts">
import {shallowRef} from 'vue'
import {t} from '@/i18n'
import {MyPlayer} from '@/data/myPlayer'
import {InventoryManager} from '@/data/inventoryManager'
import type {Item} from '@/data/items/item'
import {Connector} from '@/network/connector'
import {SocketGemMsg} from '@/network/messages'
import GameDialog from '../GameDialog.vue'
import {gemName, getItemImage, jewelStones} from './itemTooltip'

const props = defineProps<{gem: Item}>()
const emit = defineEmits(['close'])
const equipped = MyPlayer.myChar.equipSet
function location(item: Item) {
    if (equipped.get('L_RING')?.id === item.id) return t('items.jewelry.left')
    if (equipped.get('R_RING')?.id === item.id) return t('items.jewelry.right')
    return equipped.get('NECKLACE')?.id === item.id ? t('items.jewelry.equip') : t('interface.bag')
}
const choices = [...equipped.values(), ...InventoryManager.inventory].filter(item => item.cbType === 'J')
    .flatMap(item => jewelStones(item).map((previous, socket) => ({
        itemId: item.id, socket, previous, image: getItemImage(item),
        title: item.name + ' · ' + location(item),
        label: (socket + 1) + '. ' + gemName(previous),
    })))
const selected = shallowRef<typeof choices[number] | null>(null)

function confirm() {
    if (!selected.value) return
    const {itemId, socket, previous} = selected.value
    Connector.sendMessage(new SocketGemMsg({itemId, gemId: props.gem.id, socket, previous}))
    emit('close')
}
</script>

<style scoped>
.gem-dialog { z-index: 1100; }
.gem-dialog :deep(.dialog-window) { width: min(440px, 94vw); height: auto; }
.gem-choices, .gem-confirm { display: grid; gap: var(--space-sm); max-height: 60vh; overflow-y: auto; }
.gem-choices button { display: flex; align-items: center; gap: var(--space-md); height: auto; text-align: left; }
.gem-choices img, .gem-confirm img { width: 48px; height: 48px; object-fit: contain; }
.gem-confirm { justify-items: center; }
.gem-confirm strong { color: rgb(var(--ui-accent-red)); }
</style>
