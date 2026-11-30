<template>
    <section class="building-editor">
        <header class="building-editor__header">
            <strong>{{ isEditing ? buildingName : 'Place a building' }}</strong>
            <small v-if="editing">#{{ editing.id }} · X {{ editing.x }} · Z {{ editing.z }}</small>
        </header>

        <label v-if="!isEditing" class="building-editor__field">
            Building type
            <select v-model.number="typeSelection">
                <option :value="0">Select a type</option>
                <option v-for="(name, type) in buildingNames" :key="type" :value="Number(type)">{{ name }}</option>
            </select>
        </label>

        <template v-if="typeSelection > 0">
            <fieldset class="building-editor__fields">
                <legend>Placement</legend>
                <template v-if="typeSelection === 2">
                    <label class="building-editor__field">
                        Width
                        <input v-model.number="width" type="number" min="2" step="1">
                    </label>
                    <label class="building-editor__field">
                        Depth
                        <input v-model.number="depth" type="number" min="2" step="1">
                    </label>
                    <label class="building-editor__field">
                        High side of roof
                        <select v-model="shedHighSide">
                            <option v-for="side in directions" :key="side">{{ side }}</option>
                        </select>
                    </label>
                </template>
                <label v-else class="building-editor__field">
                    {{ typeSelection === 3 ? 'Entrance facing' : 'Door facing' }}
                    <select v-model="facing">
                        <option v-for="side in directions" :key="side">{{ side }}</option>
                    </select>
                </label>
            </fieldset>

            <fieldset v-if="typeSelection === 2" class="building-editor__fields">
                <legend>Wall infill</legend>
                <label v-for="side in directions" :key="side" class="building-editor__field">
                    {{ side }}
                    <select v-model="shedSideFills[side]">
                        <option value="">Open</option>
                        <option value="CAMP_FENCE">Camp fence</option>
                    </select>
                </label>
            </fieldset>

            <fieldset v-if="hasAppearance" class="building-editor__fields">
                <legend>Construction</legend>
                <template v-if="typeSelection === 1">
                    <label class="building-editor__check"><input v-model="appearance.chimney" type="checkbox"> Chimney</label>
                    <label class="building-editor__check"><input v-model="appearance.porch" type="checkbox"> Side lean-to</label>
                </template>
                <template v-else>
                    <label class="building-editor__field">
                        Low eave height
                        <input v-model.number="appearance.height" type="number" min="1.45" max="3.4" step="0.01">
                    </label>
                    <label class="building-editor__field">
                        Roof pitch (°)
                        <input v-model.number="appearance.roofPitch" type="number" min="4" max="30" step="1">
                    </label>
                    <label class="building-editor__field">
                        Roof overhang
                        <input v-model.number="appearance.overhang" type="number" min="0.12" max="0.70" step="0.01">
                    </label>
                    <label class="building-editor__field">
                        Post thickness
                        <input v-model.number="appearance.postSize" type="number" min="0.12" max="0.34" step="0.01">
                    </label>
                    <label class="building-editor__check"><input v-model="appearance.stoneFeet" type="checkbox"> Stone footings</label>
                </template>
                <label class="building-editor__field">
                    Seed
                    <input v-model.number="appearance.seed" type="number" step="1" placeholder="From location">
                </label>
                <label class="building-editor__field">
                    Roof tiles
                    <select v-model="appearance.roofTone">
                        <option v-for="tone in ROOF_TILE_TONES" :key="tone" :value="tone">{{ roofTileToneLabels[tone] }}</option>
                    </select>
                </label>
                <label class="building-editor__field">
                    Roof snow
                    <select v-model="snowMode">
                        <option value="auto">From terrain</option>
                        <option value="fixed">Fixed</option>
                    </select>
                </label>
                <label v-if="snowMode === 'fixed'" class="building-editor__field">
                    Snow coverage
                    <input v-model.number="appearance.roofSnow" type="number" min="0" max="1" step="0.05">
                </label>
            </fieldset>

            <fieldset v-if="hasAppearance" class="building-editor__fields">
                <legend>Wear</legend>
                <label class="building-editor__field">
                    <span class="building-editor__range-label">Precision <output>{{ appearance.precision }}</output></span>
                    <input v-model.number="appearance.precision" type="range" min="1" max="10" step="1" aria-label="Precision">
                </label>
                <label class="building-editor__field">
                    <span class="building-editor__range-label">Damage <output>{{ appearance.damage }}</output></span>
                    <input v-model.number="appearance.damage" type="range" min="0" max="10" step="1" aria-label="Damage">
                </label>
            </fieldset>
        </template>

        <div v-if="isEditing" class="building-editor__actions">
            <button class="dialog-button" :disabled="!canApply" @click="GMManager.saveBuildingEdit()">Save</button>
            <button type="button" class="dialog-button" :aria-pressed="moving" @click="moving = !moving">{{ moving ? 'Cancel move' : 'Move' }}</button>
            <button type="button" class="dialog-button building-editor__delete" @click="GMManager.deleteSelectedBuilding()">Delete</button>
            <button type="button" class="dialog-button" @click="GMManager.cancelBuildingEdit()">Close</button>
        </div>
        <p v-if="typeSelection === 2 && !canApply" class="building-editor__hint">Width and depth need at least two whole tiles.</p>
        <p v-else-if="moving" class="building-editor__hint">Click the destination tile.</p>
        <p v-else-if="!isEditing" class="building-editor__hint">
            {{ typeSelection > 0 ? 'Click an empty tile to place, or an existing building to open it.' : 'Click a building to open it.' }}
        </p>
    </section>
</template>

<script setup>
import { computed } from 'vue'
import { GMManager } from '@/gm/GM'
import { roofTileToneLabels } from '@/babylon/world/buildings/buildingWear'
import { ROOF_TILE_TONES } from '@game/world/buildings/buildingAppearance'

const buildingNames = {1: 'Human House · 5 × 3', 2: 'Human Shelter', 3: 'Stone Mausoleum · 4 × 4', 4: 'Cabin · 4 × 3'}
const directions = ['+Z', '-Z', '+X', '-X']
const editing = GMManager.editingBuilding
const isEditing = computed(() => editing.value !== null)
const buildingName = computed(() => buildingNames[editing.value?.tp] ?? 'Building')
const typeSelection = computed({
    get: () => GMManager.selectedBuildingType.value,
    set: value => GMManager.selectBuildingType(value),
})
const hasAppearance = computed(() => typeSelection.value === 1 || typeSelection.value === 2)
const canApply = computed(() => GMManager.canApplyBuildingChanges())
const facing = GMManager.buildingFacing
const width = GMManager.buildingWidth
const depth = GMManager.buildingDepth
const shedHighSide = GMManager.shedHighSide
const shedSideFills = GMManager.shedSideFills
const appearance = GMManager.buildingAppearance
const moving = GMManager.movingBuilding
const snowMode = computed({
    get: () => appearance.value.roofSnow == null || appearance.value.roofSnow === 'auto' ? 'auto' : 'fixed',
    set: mode => { appearance.value.roofSnow = mode === 'fixed' ? 0.5 : 'auto' },
})
</script>

<style scoped>
.building-editor {
    display: grid;
    gap: 0.65rem;
    max-width: 35rem;
}

.building-editor__header,
.building-editor__actions,
.building-editor__range-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.35rem 0.65rem;
}

.building-editor__header {
    padding: 0.3rem 0;
    border-bottom: 1px solid var(--ui-field-border);
}

.building-editor__fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
    align-items: end;
    gap: 0.55rem 0.75rem;
    min-width: 0;
    margin: 0;
    padding: 0.55rem 0.75rem 0.7rem;
    border: 1px solid var(--ui-field-border);
}

.building-editor__fields legend {
    padding: 0 0.3rem;
    font-weight: 600;
}

.building-editor__field {
    display: grid;
    align-content: start;
    gap: 0.25rem;
    min-width: 0;
}

.building-editor__field input,
.building-editor__field select {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
}

.building-editor__field input[type="range"] {
    accent-color: rgb(var(--ui-accent-blue));
}

.building-editor__check {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    align-self: center;
}

.building-editor__actions {
    justify-content: flex-start;
}

.building-editor__actions .dialog-button {
    padding: 0.35rem 0.65rem;
}

.building-editor__delete {
    border-color: rgb(var(--ui-accent-red));
}

.building-editor__hint {
    margin: 0;
}

.building-editor__hint,
.building-editor__header small {
    color: rgb(var(--ui-dark));
}
</style>
