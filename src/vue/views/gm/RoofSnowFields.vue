<template>
    <label class="gm-editor__field">
        Roof snow
        <select v-model="mode">
            <option value="auto">From terrain</option>
            <option value="fixed">Fixed</option>
        </select>
    </label>
    <label v-if="mode === 'fixed'" class="gm-editor__field">
        Snow coverage
        <input v-model.number="coverage" type="number" min="0" max="1" step="0.05">
    </label>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { normalizeRoofSnow, type RoofSnow } from '@game/world/buildings/buildingAppearance'

const props = defineProps<{modelValue?: RoofSnow}>()
const emit = defineEmits<{(event: 'update:modelValue', value: RoofSnow): void}>()
const mode = computed({
    get: () => typeof props.modelValue === 'number' ? 'fixed' : 'auto',
    set: value => emit('update:modelValue', value === 'fixed' ? .5 : 'auto'),
})
const coverage = computed({
    get: () => typeof props.modelValue === 'number' ? props.modelValue : .5,
    set: value => {
        const snow = normalizeRoofSnow(value)
        if (typeof snow === 'number') emit('update:modelValue', snow)
    },
})
</script>
