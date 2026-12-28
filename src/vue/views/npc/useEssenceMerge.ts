import {computed, ref, shallowRef} from 'vue'
import {AudioManager} from '@/babylon/audio/audioManager'
import {InventoryManager} from '@/data/inventoryManager'
import type {NpcEssenceMergeResultData} from '@/network/messageIfs'
import {formatEnchantment} from '../inventory/itemTooltip'

export function useEssenceMerge() {
    const state = shallowRef<NpcEssenceMergeResultData>()
    const selected = ref<number>()
    const index = ref(0)
    const error = ref<string>()
    const success = computed(() => {
        const merged = state.value?.merged
        if (merged && !selected.value) return formatEnchantment(merged.kind, merged.value)
    })

    const groups = computed(() => (state.value?.groups ?? []).flatMap(group => {
        const item = InventoryManager.getResourceItemsByType(group.cbId)[0]
        const effect = formatEnchantment(group.kind, group.base)
        return item && effect ? [{...group, item, effect}] : []
    }))
    const group = computed(() => groups.value.find(entry => entry.cbId === selected.value))
    const option = computed(() => group.value?.options[index.value])
    const result = computed(() => group.value && option.value && formatEnchantment(group.value.kind, option.value.value))
    const quote = computed(() => {
        const id = state.value?.quoteId
        if (!group.value || !option.value || id === undefined) return
        return {
            id, gold: group.value.gold,
            material: {...group.value.material, quantity: option.value.materialQuantity},
            attempt: {quoteId: id, cbId: group.value.cbId, quantity: option.value.quantity},
        }
    })

    function select(cbId: number) {
        const entry = groups.value.find(group => group.cbId === cbId)
        if (!entry?.options.length) return
        selected.value = cbId
        error.value = undefined
        const owned = InventoryManager.getTotalResourceItemCountByType(entry.material.id)
        index.value = Math.max(0, entry.options.filter(o => o.materialQuantity <= owned).length - 1)
        AudioManager.playBackpackHandle2()
    }

    function receive(data: NpcEssenceMergeResultData) {
        state.value = data
        error.value = data.error
        if (data.merged || !group.value?.options.length) selected.value = undefined
        if (group.value) index.value = Math.min(index.value, group.value.options.length - 1)
    }

    function adjust(delta: number) {
        if (!group.value?.options[index.value + delta]) return
        index.value += delta
        error.value = undefined
    }

    return {groups, group, index, option, result, quote, error, success, select, adjust, receive}
}
