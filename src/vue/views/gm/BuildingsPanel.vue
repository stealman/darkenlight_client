<template>
    <section class="gm-editor">
        <header class="gm-editor__header">
            <strong>{{ isEditing ? buildingName : 'Place a building' }}</strong>
            <small v-if="editing">#{{ editing.id }} · X {{ editing.x }} · Z {{ editing.z }}</small>
        </header>

        <label v-if="!isEditing" class="gm-editor__field">
            Building type
            <select v-model.number="typeSelection">
                <option :value="0">Select a type</option>
                <option v-for="(name, type) in buildingNames" :key="type" :value="Number(type)">{{ name }}</option>
            </select>
        </label>

        <template v-if="typeSelection > 0">
            <fieldset class="gm-editor__fields">
                <legend>Placement</legend>
                <template v-if="typeSelection === 2">
                    <label class="gm-editor__field">
                        Width
                        <input v-model.number="width" type="number" min="2" step="1">
                    </label>
                    <label class="gm-editor__field">
                        Depth
                        <input v-model.number="depth" type="number" min="2" step="1">
                    </label>
                    <label class="gm-editor__field">
                        High side of roof
                        <select v-model="shedHighSide">
                            <option v-for="side in directions" :key="side">{{ side }}</option>
                        </select>
                    </label>
                </template>
                <label v-else class="gm-editor__field">
                    {{ typeSelection === 3 || isPrimitiveDwelling(typeSelection) ? 'Entrance facing' : 'Door facing' }}
                    <select v-model="facing">
                        <option v-for="side in directions" :key="side">{{ side }}</option>
                    </select>
                </label>
            </fieldset>

            <fieldset v-if="typeSelection === 2" class="gm-editor__fields">
                <legend>Wall infill</legend>
                <label v-for="side in directions" :key="side" class="gm-editor__field">
                    {{ side }}
                    <select v-model="shedSideFills[side]">
                        <option value="">Open</option>
                        <option value="CAMP_FENCE">Camp fence</option>
                    </select>
                </label>
            </fieldset>

            <fieldset v-if="isPrimitiveDwelling(typeSelection)" class="gm-editor__fields">
                <legend>Construction</legend>
                <label class="gm-editor__check"><input v-model="appearance.woodland" type="checkbox"> Woodland hides</label>
                <label class="gm-editor__check"><input v-model="appearance.lantern" type="checkbox"> Hanging lantern</label>
            </fieldset>

            <fieldset v-if="hasAppearance" class="gm-editor__fields">
                <legend>Construction</legend>
                <template v-if="typeSelection === 1">
                    <label class="gm-editor__check"><input v-model="appearance.lantern" type="checkbox"> Hanging lantern</label>
                    <label class="gm-editor__check"><input v-model="appearance.chimney" type="checkbox"> Chimney</label>
                    <label class="gm-editor__check"><input v-model="appearance.porch" type="checkbox"> Side lean-to</label>
                    <label v-if="appearance.porch" class="gm-editor__field">
                        Lean-to side
                        <select v-model="appearance.porchSide"><option value="left">Left</option><option value="right">Right</option></select>
                    </label>
                </template>
                <template v-else>
                    <label class="gm-editor__field">
                        Low eave height
                        <input v-model.number="appearance.height" type="number" min="1.45" max="3.4" step="0.01">
                    </label>
                    <label class="gm-editor__field">
                        Roof pitch (°)
                        <input v-model.number="appearance.roofPitch" type="number" min="4" max="30" step="1">
                    </label>
                    <label class="gm-editor__field">
                        Roof overhang
                        <input v-model.number="appearance.overhang" type="number" min="0.12" max="0.70" step="0.01">
                    </label>
                    <label class="gm-editor__field">
                        Post thickness
                        <input v-model.number="appearance.postSize" type="number" min="0.12" max="0.34" step="0.01">
                    </label>
                    <label class="gm-editor__check"><input v-model="appearance.stoneFeet" type="checkbox"> Stone footings</label>
                </template>
                <label class="gm-editor__field">
                    Seed
                    <input v-model.number="appearance.seed" type="number" step="1" placeholder="From location">
                </label>
                <label class="gm-editor__field">
                    Roof tiles
                    <select v-model="appearance.roofTone">
                        <option v-for="tone in ROOF_TILE_TONES" :key="tone" :value="tone">{{ roofTileToneLabels[tone] }}</option>
                    </select>
                </label>
                <label class="gm-editor__field">
                    Wood
                    <select v-model="appearance.woodTone">
                        <option v-for="tone in BUILDING_WOOD_TONES" :key="tone" :value="tone">{{ buildingWoodToneLabels[tone] }}</option>
                    </select>
                </label>
            </fieldset>

            <fieldset v-if="hasAppearance || isPrimitiveDwelling(typeSelection)" class="gm-editor__fields">
                <legend>Weather</legend>
                <RoofSnowFields v-model="appearance.roofSnow" />
            </fieldset>

            <fieldset v-if="hasAppearance" class="gm-editor__fields">
                <legend>Wear</legend>
                <label class="gm-editor__field">
                    <span class="gm-editor__range-label">Precision <output>{{ appearance.precision }}</output></span>
                    <input v-model.number="appearance.precision" type="range" min="1" max="10" step="1" aria-label="Precision">
                </label>
                <label class="gm-editor__field">
                    <span class="gm-editor__range-label">Damage <output>{{ appearance.damage }}</output></span>
                    <input v-model.number="appearance.damage" type="range" min="0" max="10" step="1" aria-label="Damage">
                </label>
            </fieldset>
        </template>

        <div v-if="isEditing" class="gm-editor__actions">
            <button class="dialog-button gm-editor__primary" :disabled="!canApply" @click="GMManager.saveBuildingEdit()">Save</button>
            <button type="button" class="dialog-button" aria-keyshortcuts="M" :aria-pressed="moving" @click="GMManager.toggleSelectionMove()">{{ moving ? 'Cancel move' : 'Move' }}</button>
            <button type="button" class="dialog-button gm-editor__danger" @click="GMManager.deleteSelectedBuilding()">Delete</button>
            <button type="button" class="dialog-button" @click="GMManager.cancelBuildingEdit()">Close</button>
        </div>
        <p v-if="typeSelection === 2 && !canApply" class="gm-editor__hint">Width and depth need at least two whole tiles.</p>
        <p v-else-if="moving" class="gm-editor__hint">Click the destination tile.</p>
        <p v-else-if="!isEditing" class="gm-editor__hint">
            {{ typeSelection > 0 ? 'Click an empty tile to place, or an existing building to open it.' : 'Click a building to open it.' }}
        </p>
    </section>
</template>

<script setup>
import { computed } from 'vue'
import { GMManager } from '@/gm/GM'
import { buildingWoodToneLabels, roofTileToneLabels } from '@/babylon/world/buildings/buildingWear'
import { BUILDING_WOOD_TONES, ROOF_TILE_TONES } from '@game/world/buildings/buildingAppearance'

import { isPrimitiveDwelling, primitiveDwellings } from '@game/world/buildings/primitiveDwelling'
import RoofSnowFields from './RoofSnowFields.vue'

const buildingNames = {...Object.fromEntries(Object.entries(primitiveDwellings).map(([id, {name}]) => [id, name])), 1: 'Human House · 5 × 3', 2: 'Human Shelter', 3: 'Stone Mausoleum · 4 × 4', 4: 'Cabin · 4 × 3'}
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
</script>
