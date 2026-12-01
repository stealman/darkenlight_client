<template>
    <section class="gm-editor">
        <header class="gm-editor__header">
            <strong>{{ editorTitle }}</strong>
            <small v-if="selectedArea">X {{ selectedArea.x }} · Z {{ selectedArea.z }}</small>
            <small v-else>{{ areas.length }} areas</small>
        </header>

        <template v-if="selectedArea">
            <fieldset class="gm-editor__fields gm-editor__fields--compact" :disabled="locked">
                <legend>Shape</legend>
                <label class="gm-editor__field">
                    Width
                    <input v-model.number="selectedArea.width" type="number" min="1" max="128" step="1" @input="refreshPreview">
                </label>
                <label class="gm-editor__field">
                    Depth
                    <input v-model.number="selectedArea.depth" type="number" min="1" max="128" step="1" @input="refreshPreview">
                </label>
                <label class="gm-editor__field">
                    Rotation (°)
                    <input v-model.number="selectedArea.rotation" type="number" min="0" max="359" step="5" @input="refreshPreview">
                </label>
            </fieldset>

            <fieldset class="gm-editor__fields" :disabled="locked">
                <legend>Appearance</legend>
                <label class="gm-editor__field">
                    Intensity (1–10)
                    <input v-model.number="selectedArea.intensity" type="number" min="1" max="10" step="1" @input="refreshPreview">
                </label>
                <label class="gm-editor__check"><input v-model="selectedArea.ground" type="checkbox"> Ground fog</label>
            </fieldset>

            <div class="gm-editor__actions">
                <template v-if="selectedArea.id && !selectedAction">
                    <button class="dialog-button gm-editor__primary" @click="selectedAction = 'EDIT'">Edit</button>
                    <button class="dialog-button" @click="selectedAction = 'MOVE'">Move</button>
                    <button class="dialog-button gm-editor__danger" @click="remove">Delete</button>
                </template>
                <template v-else-if="selectedArea.id && selectedAction === 'EDIT'">
                    <button class="dialog-button gm-editor__primary" @click="saveEdit">Save</button>
                    <button class="dialog-button" @click="cancel">Cancel</button>
                </template>
                <button v-else-if="selectedAction === 'MOVE'" class="dialog-button" @click="cancel">Cancel</button>
                <template v-else>
                    <button class="dialog-button gm-editor__primary" @click="saveCreate">Create</button>
                    <button class="dialog-button" @click="cancel">Cancel</button>
                </template>
            </div>
            <p v-if="selectedAction === 'MOVE'" class="gm-editor__hint">Click the new center on the map.</p>
        </template>

        <p v-else class="gm-editor__hint">Click an empty tile to start a new fog area, or inside an existing area to select it.</p>
    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { GMFoggyAreas } from '@/gm/GmFoggyAreas'
import { FoggyAreaManager } from '@/babylon/world/foggyAreaManager'

const areas = FoggyAreaManager.areas
const selectedArea = GMFoggyAreas.selectedArea
const selectedAction = GMFoggyAreas.selectedAction
const locked = computed(() => selectedArea.value?.id !== 0 && selectedAction.value !== 'EDIT')
const editorTitle = computed(() => {
    const area = selectedArea.value
    if (!area) return 'Fog areas'
    if (!area.id) return 'New fog area'
    const name = 'fog area #' + area.id
    if (selectedAction.value === 'EDIT') return 'Edit ' + name
    if (selectedAction.value === 'MOVE') return 'Move ' + name
    return 'Fog area #' + area.id
})
const refreshPreview = () => GMFoggyAreas.renderMarkers()
const saveCreate = () => GMFoggyAreas.saveCreate()
const saveEdit = () => GMFoggyAreas.saveEdit()
const remove = () => GMFoggyAreas.deleteSelected()
const cancel = () => GMFoggyAreas.cancel()
</script>
