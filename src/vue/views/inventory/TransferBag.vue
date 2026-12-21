<template>
    <Backpack
        :layout="layout"
        :items="items"
        :slot-count="items.length"
        :slot-images="images"
        :get-markers="() => []"
        :get-stack-count="index => getItemStackCount(items[index])"
        :get-durability-status="index => getItemDurabilityStatus(items[index])"
        :get-durability-percent="index => getItemDurabilityPercent(items[index])"
        @viewport-size="resize"
    >
        <template #item-badge="{index}"><slot name="item-badge" :index="index" /></template>
    </Backpack>
</template>

<script setup lang="ts">
import {computed, ref} from 'vue'
import type {Item} from '@/data/items/item'
import {bagRows, layoutBag, layoutTransfer, transferGrid} from '@/gui/bagLayout'
import Backpack from './backpack.vue'
import {getItemDurabilityPercent, getItemDurabilityStatus, getItemImage, getItemStackCount} from './itemTooltip'

const props = defineProps<{items: readonly Item[], limitToViewport?: boolean}>()
const images = computed(() => props.items.map(getItemImage))
const viewport = ref({width: 400, height: 400})

function resize(width: number, height: number) {
    viewport.value = {width, height}
}

const layout = computed(() => layoutTransfer(props.items, viewport.value.width, viewport.value.height, !!props.limitToViewport))

function canAdd(item: Item) {
    const {columns, rows} = transferGrid(viewport.value.width, viewport.value.height)
    return bagRows(layoutBag([...props.items, item], {}, columns)) <= rows
}

defineExpose({canAdd})
</script>
