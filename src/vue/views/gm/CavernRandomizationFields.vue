<template>
    <fieldset class="cavern-randomization">
        <legend>Cavern randomization</legend>
        <label v-for="{key, label} in fields" :key="key">
            <span>{{ label }}</span>
            <output>{{ modelValue[key] }}</output>
            <input type="range" :min="key === 'frostPlants' ? 0 : 1" max="10" step="1" :value="modelValue[key]"
                @input="update(key, $event)">
        </label>
    </fieldset>
</template>

<script setup lang="ts">
import type { CavernRandomization } from '@game/world/cavernRandomization'

const props = defineProps<{modelValue: CavernRandomization}>()
const emit = defineEmits<{(event: 'update:modelValue', value: CavernRandomization): void}>()

const fields = [
    {key: 'roughness', label: 'Terrain ruggedness'},
    {key: 'moisture', label: 'Moisture frequency'},
    {key: 'webs', label: 'Cobweb amount'},
    {key: 'mist', label: 'Mist amount'},
    {key: 'debris', label: 'Ground debris amount'},
    {key: 'frostPlants', label: 'Cavern shrubs and frost plants'},
] as const

function update(key: keyof CavernRandomization, event: Event) {
    emit('update:modelValue', {...props.modelValue, [key]: (event.target as HTMLInputElement).valueAsNumber})
}
</script>

<style scoped>
.cavern-randomization {
    display: grid;
    gap: var(--space-sm);
    min-width: 0;
    margin: 0;
    padding: var(--space-sm);
}

.cavern-randomization label {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    gap: var(--space-2xs) var(--space-sm);
}

.cavern-randomization input {
    grid-column: 1 / -1;
    width: 100%;
    margin: 0;
}

.cavern-randomization output {
    font-variant-numeric: tabular-nums;
}
</style>
