<template>
    <section class="gm-editor">
        <header class="gm-editor__header">
            <strong>{{ toolName }}</strong>
            <small v-if="terrainHasUnsavedChanges" role="status">Unsaved changes</small>
        </header>

        <fieldset class="gm-editor__fields">
            <legend>Brush</legend>
            <label class="gm-editor__field">
                Size
                <select :value="affectedSize" @change="GMManager.affectedSizeChanged(Number($event.target.value))">
                    <option v-for="size in [1, 3, 5]" :key="size" :value="size">{{ size }} × {{ size }}</option>
                </select>
            </label>
            <button type="button" class="dialog-button" :aria-pressed="terrainEditMode === 'terrain' && selectedTerrain === 0" @click="selectTerrain(0)">
                Elevation · {{ shiftKeyPressed ? 'Lower' : 'Raise' }}
            </button>
            <small v-if="terrainEditMode === 'terrain' && selectedTerrain === 0" class="gm-editor__hint gm-editor__full">Hold Shift to lower the terrain.</small>
        </fieldset>

        <div v-if="indoorTerrain" class="cavern-tools" role="group" aria-label="Cavern brush">
            <button type="button" class="dialog-button" :aria-pressed="terrainEditMode === 'terrain'"
                @click="selectTerrain(selectedTerrain)">Surface</button>
            <button type="button" class="dialog-button" :aria-pressed="terrainEditMode === 'minable'"
                @click="selectMinable(selectedMinable)">Ore veins</button>
        </div>

        <fieldset v-if="!indoorTerrain || terrainEditMode === 'terrain'" class="gm-editor__fields">
            <legend>{{ indoorTerrain ? 'Cavern terrain' : 'Surface' }}</legend>
            <div v-if="indoorTerrain" class="cavern-terrain-picker gm-editor__full">
                <div v-for="row in cavernRows" :key="row[0].id" class="cavern-terrain-row" role="group" :aria-label="row[0].name">
                    <button v-for="terrain in row" :key="terrain.id" type="button" class="dialog-button"
                        :aria-pressed="terrainEditMode === 'terrain' && selectedTerrain === terrain.id"
                        @click="selectTerrain(terrain.id)">{{ terrain.name }}</button>
                </div>
                <button type="button" class="dialog-button"
                    :aria-pressed="terrainEditMode === 'terrain' && selectedTerrain === CAVERN_WATER"
                    @click="selectTerrain(CAVERN_WATER)">Water</button>
            </div>
            <div v-else class="terrain-picker gm-editor__full">
                <button v-for="terrain in terrains" :key="terrain.id" type="button" class="terrain-tile"
                    :aria-pressed="terrainEditMode === 'terrain' && selectedTerrain === terrain.id"
                    @click="selectTerrain(terrain.id)">
                    <span class="terrain-swatch" :class="terrain.swatchClass" :style="getTerrainStyle(terrain)" aria-hidden="true">{{ terrain.mark }}</span>
                    {{ terrain.name }}
                </button>
            </div>
        </fieldset>

        <fieldset v-else class="gm-editor__fields vein-picker">
            <legend>Resource</legend>
            <button v-for="ore in minableOptions" :key="ore.marker" type="button" class="dialog-button vein-option"
                :aria-pressed="terrainEditMode === 'minable' && selectedMinable === ore.marker"
                @click="selectMinable(ore.marker)">
                <img :src="`/images/items/resources/ore/${ore.tier ? ore.name.toLowerCase() + '_ore' : 'coal'}.png`" alt="">
                {{ ore.name }}
            </button>
            <button type="button" class="dialog-button" :aria-pressed="terrainEditMode === 'minable' && !selectedMinable"
                @click="selectMinable('')">Erase vein</button>
            <small class="gm-editor__hint gm-editor__full">Cavern floors only · {{ DEPOSIT_CAPACITY }} pieces per tile</small>
        </fieldset>

        <div class="gm-editor__actions">
            <button class="dialog-button" @click="GMManager.saveMapData()">Save Data</button>
            <label class="gm-editor__check"><input type="checkbox" :checked="GMManager.blockTerrain.value" @change="GMManager.setBlockTerrain($event.target.checked)"> Block terrain (Ctrl)</label>
        </div>
    </section>
</template>

<script setup>

import { BEIGE_STONE_PATH_TERRAIN_SELECTION, GMManager, STONE_PATH_TERRAIN_SELECTION, VOID_TERRAIN_SELECTION } from '@/gm/GM'
import { muddyDirtPatterns, terrainCoverPatterns, TERRAIN_ATLAS_TILES } from '@/babylon/world/terrainAtlasPlacement'
import { terrainTextureUrls } from '@/babylon/world/terrainTextureUrls'
import { CAVERN_VOID, CAVERN_WATER, cavernTerrainRows } from '@game/world/cavernTerrain'
import { deposits } from '@game/world/oreDeposits'
import { DEPOSIT_CAPACITY } from '@game/game/mechanics/gathering'
import { computed } from 'vue'

const terrainHasUnsavedChanges = GMManager.terrainHasUnsavedChanges
const affectedSize = GMManager.affectedSize
const shiftKeyPressed = GMManager.shiftKeyPressed
const selectedTerrain = GMManager.selectedTerrain
const terrainEditMode = GMManager.terrainEditMode
const selectedMinable = GMManager.selectedMinable
const indoorTerrain = GMManager.indoorTerrain
const cavernRows = cavernTerrainRows.map(row => [
    {id: row.floor.id, name: row.name},
    {id: row.wall.id === CAVERN_VOID ? VOID_TERRAIN_SELECTION : row.wall.id, name: 'WALLS'},
    {id: row.depths.id, name: 'DEPTHS'},
])
const minableOptions = [...deposits].sort((a, b) => a.displayOrder - b.displayOrder)
const terrains = [
    { id: 2, name: 'Grass', atlas: terrainTextureUrls.grass },
    { id: 1, name: 'Dirt', atlas: terrainTextureUrls.dirt, soil: true },
    { id: 3, name: 'Rock', atlas: terrainTextureUrls.rock },
    { id: 4, name: 'Mud', atlas: terrainTextureUrls.muddyDirt, soil: true },
    { id: 50, name: 'Water', swatchClass: 'water-tile' },
    { id: 5, name: 'Winter grass', atlas: terrainTextureUrls.winterGrass },
    { id: 100, name: 'Snow', atlas: terrainTextureUrls.snow },
    { id: STONE_PATH_TERRAIN_SELECTION, name: 'Stone path', swatchClass: 'stone-path-tile' },
    { id: BEIGE_STONE_PATH_TERRAIN_SELECTION, name: 'Beige path', swatchClass: 'beige-stone-path-tile' },
    { id: 101, name: 'Clear surface', atlas: terrainTextureUrls.snow, mark: '×' },
    { id: VOID_TERRAIN_SELECTION, name: 'Void', swatchClass: 'void-tile' },
]

const toolName = computed(() => {
    if (terrainEditMode.value === 'minable') return selectedMinable.value
        ? `Paint vein · ${deposits.find(d => d.marker === selectedMinable.value)?.name}` : 'Erase veins'
    if (selectedTerrain.value === 0) return 'Edit elevation'
    return 'Paint terrain'
})

const getTerrainStyle = (terrain) => {
    if (!terrain.atlas) return undefined
    const patterns = terrain.soil ? muddyDirtPatterns : terrainCoverPatterns
    const [x, y] = patterns.find(pattern => pattern.size === 1).origins[0]
    const percent = 100 / (TERRAIN_ATLAS_TILES - 1)
    const size = `${100 * TERRAIN_ATLAS_TILES}%`
    return {
        backgroundImage: `url("${terrain.atlas}")`,
        backgroundSize: `${size} ${size}`,
        backgroundPosition: `${x * percent}% ${y * percent}%`,
    }
}

const selectTerrain = (id) => {
    terrainEditMode.value = 'terrain'
    selectedTerrain.value = id
}

const selectMinable = marker => {
    selectedMinable.value = marker
    terrainEditMode.value = 'minable'
}
</script>

<style scoped>
.cavern-tools {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.4rem;
}

.gm-editor__fields.vein-picker {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 6.75rem), 1fr));
    align-items: stretch;
    gap: 0.35rem;
}

.gm-editor .vein-picker .dialog-button.vein-option {
    display: flex;
    padding-inline: 0.3rem;
    font-size: min(var(--font-small), 0.82rem);
    letter-spacing: normal;
    white-space: nowrap;
    align-items: center;
    gap: 0.25rem;
    justify-content: flex-start;
}

.vein-option img {
    width: 1.15rem;
    height: 1.15rem;
    object-fit: contain;
}

.cavern-terrain-picker {
    display: grid;
    gap: 0.35rem;
}

.cavern-terrain-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) repeat(2, minmax(0, 0.75fr));
    gap: 0.35rem;
}

.terrain-picker {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 3.5rem), 1fr));
    align-items: start;
    gap: 0.35rem;
}

.terrain-tile {
    display: grid;
    justify-items: center;
    gap: 0.2rem;
    min-width: 0;
    height: 100%;
    padding: 0.2rem;
    color: inherit;
    background: var(--ui-field-bg);
    border: 1px solid var(--ui-field-border);
    font-size: var(--font-small);
    overflow-wrap: anywhere;
    cursor: var(--ui-cursor-pointer);
}

.terrain-tile[aria-pressed="true"] {
    outline: 2px solid rgb(var(--ui-accent-blue));
}

.terrain-swatch {
    width: 100%;
    height: 2rem;
    color: rgb(var(--ui-accent-red));
    font-size: 1.6rem;
    font-weight: bold;
    background-repeat: no-repeat;
}

.water-tile {
    background: #40565b;
}

.stone-path-tile {
    background: #777;
    box-shadow: inset 0 0 0 2px var(--muted-grey);
}

.beige-stone-path-tile {
    background: rgb(var(--ui-surface-beige-path));
    box-shadow: inset 0 0 0 2px #ead3a2;
}

.void-tile {
    background: var(--black);
}
</style>
