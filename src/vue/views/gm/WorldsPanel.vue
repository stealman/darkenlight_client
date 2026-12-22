<template>
    <div v-if="dialogVisible" class="dialog-backdrop worlds-dialog-backdrop" @click.self="closeDialog" data-click-sound="self">
        <div class="dialog-window adaptive worlds-dialog-window">
            <DialogFrame />
            <div class="dialog-surface">
                <div class="dialog-header">Worlds</div>
                <div class="worlds-subtabs">
                    <button class="dialog-button" :disabled="worldTab === 'maps'" @click="changeWorldTab('maps')">Maps &amp; settings</button>
                    <button class="dialog-button" :disabled="worldTab === 'areas'" @click="changeWorldTab('areas')">Areas</button>
                    <button class="dialog-button worlds-close" @click="closeDialog">Close</button>
                </div>
                <div class="dialog-content worlds-dialog-content">
                    <aside v-show="worldTab === 'maps'" class="worlds-sidebar">
                        <label class="worlds-control">
                            <span>World</span>
                            <select v-model.number="selectedWorldId">
                                <option v-for="world in worlds" :key="world.id" :value="world.id">
                                    {{ world.name }} ({{ world.id }})
                                </option>
                            </select>
                        </label>
                        <section class="worlds-settings">
                            <template v-if="worldSettings">
                                <div class="worlds-control-row">
                                    <label class="worlds-control">
                                        <span>ID</span>
                                        <input :value="worldSettings.id" type="number" readonly>
                                    </label>
                                    <label class="worlds-control">
                                        <span>Size</span>
                                        <input :value="worldSettings.size" type="number" readonly>
                                    </label>
                                </div>
                                <label class="worlds-control">
                                    <span>Name</span>
                                    <input v-model="name" type="text">
                                </label>
                                <div class="worlds-control-row">
                                    <label class="worlds-control">
                                        <span>Map ID</span>
                                        <input v-model.number="mapId" type="number" min="0">
                                    </label>
                                    <label class="worlds-control">
                                        <span>Sea Water Level</span>
                                        <input v-model.number="seaWaterLevel" type="number" step="0.1">
                                    </label>
                                </div>
                                <label class="worlds-control">
                                    <span>Environment</span>
                                    <select v-model="environmentType">
                                        <option value="outdoor">Outdoor</option>
                                        <option value="indoor">Indoor</option>
                                    </select>
                                </label>
                                <label class="worlds-control">
                                    <span>Environment Category</span>
                                    <select v-model="environmentCategory" :disabled="environmentType === 'outdoor'">
                                        <option value="" :disabled="environmentType === 'indoor'"></option>
                                        <template v-if="environmentType === 'indoor'">
                                            <option v-for="map in cavernMaps" :key="map.id" :value="map.id">{{ map.name }}</option>
                                        </template>
                                    </select>
                                </label>
                                <label class="worlds-control">
                                    <span>{{ environmentType === 'outdoor' ? 'Environment intensity (day)' : 'Environment intensity' }}</span>
                                    <input v-model.number="environmentIntensity" type="number" min="0" step="any">
                                </label>
                                <label v-if="environmentType === 'outdoor'" class="worlds-control">
                                    <span>Environment intensity (night)</span>
                                    <input v-model.number="nightEnvironmentIntensity" type="number" min="0" step="any">
                                </label>
                                <CavernRandomizationFields v-if="environmentType === 'indoor'" v-model="cavernRandomization" />
                                <label class="worlds-control worlds-attributes-control">
                                    <span>Attributes (JSON)</span>
                                    <textarea v-model="attributesJson" spellcheck="false"></textarea>
                                </label>
                                <div v-if="attributesError" class="worlds-settings-error">{{ attributesError }}</div>
                                <div class="worlds-settings-actions">
                                    <span>Cavern randomization applies when saved. Map and environment type changes apply after a world reload.</span>
                                    <button class="dialog-button" @click="saveSettings"><span class="ui-text-gradient--button-state">SAVE SETTINGS</span></button>
                                </div>
                                <div class="worlds-teleport-action">
                                    <label class="worlds-control">
                                        <span>Online player</span>
                                        <select v-model.number="selectedTeleportCharacterId">
                                            <option v-for="character in onlineCharacters" :key="character.id" :value="character.id">
                                                {{ character.name }} (world {{ character.worldId }})
                                            </option>
                                        </select>
                                    </label>
                                    <button class="dialog-button" :disabled="!Number.isInteger(selectedTeleportCharacterId)" @click="teleportPicking = !teleportPicking">
                                        <span class="ui-text-gradient--button-state">{{ teleportPicking ? 'CANCEL' : 'TELEPORT' }}</span>
                                    </button>
                                </div>
                            </template>
                        </section>
                    </aside>
                    <WorldAreasPanel v-if="worldTab === 'areas'" ref="areasPanel" :world-id="selectedWorldId" :worlds="worlds"
                        :world-environment="worldSettings?.environment" @world-change="selectedWorldId = $event" />
                    <section v-show="worldTab === 'maps'" class="worlds-workspace">
                        <div class="world-map-toolbar">
                            <div v-if="worldSettings" class="world-map-type-buttons">
                                <button
                                    v-for="mapType in mapTypes"
                                    :key="mapType.id"
                                    :disabled="selectedMapType === mapType.id"
                                    @click="selectedMapType = mapType.id"
                                >{{ mapType.label }}</button>
                            </div>
                            <span v-if="indoorMap" class="world-map-hover-value world-map-hover-value--cavern" :title="mapHoverValue">{{ mapHoverValue }}</span>
                            <div class="world-map-zoom-controls">
                                <span>Zoom {{ mapZoom }}×</span>
                                <button :disabled="mapZoom <= 1" @click="changeMapZoom(-1)">−</button>
                                <button :disabled="mapZoom >= 8" @click="changeMapZoom(1)">+</button>
                            </div>
                        </div>
                        <div v-if="indoorMap && selectedMapType === 'terrain'" class="world-map-cavern-palette">
                            <div v-for="group in CAVERN_TERRAIN_GROUPS" :key="group.name" class="world-map-cavern-group" role="group" :aria-label="group.name">
                                <span>{{ group.name }}</span>
                                <div class="world-map-cavern-tiles">
                                    <button
                                        v-for="tile in group.tiles"
                                        :key="tile.id"
                                        type="button"
                                        :aria-label="`${group.name} ${tile.label}`"
                                        :aria-pressed="selectedTerrainType === tile.id"
                                        @click="selectedTerrainType = tile.id"
                                    >
                                        <span class="world-map-cavern-swatch" :style="{backgroundColor: `rgb(${tile.previewColor.join(', ')})`}" aria-hidden="true"></span>
                                        {{ tile.label }}
                                    </button>
                                </div>
                            </div>
                        </div>
                        <div class="world-map-info-row">
                            <div v-if="selectedMapType === 'height'" class="world-map-height-tool-controls">
                                <div class="world-map-height-mode-controls">
                                    <label>
                                        <input v-model="heightEditMode" type="radio" value="exact"> Exact
                                        <input v-if="heightEditMode === 'exact' || (heightEditMode === 'area' && areaAction === 'exact')" v-model.number="targetHeight" class="world-map-target-height-input" type="number" :min="minimumHeight" max="31" step="1">
                                    </label>
                                    <label><input v-model="heightEditMode" type="radio" value="up"> Up</label>
                                    <label><input v-model="heightEditMode" type="radio" value="down"> Down</label>
                                    <label><input v-model="heightEditMode" type="radio" value="area"> Area</label>
                                </div>
                                <label class="world-map-highlight-control"><input v-model="highlightImpassable" type="checkbox"> Highlight impassable</label>
                            </div>
                            <div v-if="selectedMapType === 'terrain'" class="world-map-terrain-tool-controls">
                                <div class="world-map-height-mode-controls">
                                    <label><input v-model="terrainEditMode" type="radio" value="brush"> Brush</label>
                                    <label><input v-model="terrainEditMode" type="radio" value="area"> Area</label>
                                </div>
                                <label v-if="!indoorMap" class="world-map-terrain-select">Terrain
                                    <select v-model.number="selectedTerrainType">
                                        <option v-for="terrain in terrainTypes" :key="terrain.id" :value="terrain.id">{{ terrain.label }}</option>
                                    </select>
                                </label>
                            </div>
                            <div v-if="selectedMapType === 'surface'" class="world-map-terrain-tool-controls">
                                <div class="world-map-height-mode-controls">
                                    <label><input v-model="snowEditMode" type="radio" value="brush"> Brush</label>
                                    <label><input v-model="snowEditMode" type="radio" value="area"> Area</label>
                                </div>
                                <div class="world-map-height-mode-controls">
                                    <label><input v-model="snowAction" type="radio" value="SNOW"> Snow</label>
                                    <label><input v-model="snowAction" type="radio" value="STONE_PATH"> Stone path</label>
                                    <label><input v-model="snowAction" type="radio" value="BEIGE_STONE_PATH"> Beige stone path</label>
                                    <label><input v-model="snowAction" type="radio" value="NONE"> Clear surface</label>
                                </div>
                            </div>
                            <div v-if="selectedMapType === 'biome'" class="world-map-terrain-tool-controls">
                                <div class="world-map-height-mode-controls">
                                    <label><input v-model="biomeEditMode" type="radio" value="brush"> Brush</label>
                                    <label><input v-model="biomeEditMode" type="radio" value="area"> Area</label>
                                </div>
                                <label class="world-map-terrain-select">Preset
                                    <select v-model="selectedBiomePreset">
                                        <option v-for="preset in biomePresets" :key="preset.id" :value="preset.id">{{ preset.label }}</option>
                                    </select>
                                </label>
                                <label class="world-map-area-field">Density
                                    <input v-model.number="biomeDensity" type="number" min="1" max="10" step="1">
                                </label>
                            </div>
                            <div v-if="selectedMapType === 'height' && heightEditMode === 'area' && !selectedAreaPixels.size" class="world-map-area-history">
                                <span>Previous area</span>
                                <select :value="selectedAreaHistoryIndex" @change="loadSavedArea($event.target.value)">
                                    <option value="">Select saved area...</option>
                                    <option v-for="(area, index) in savedAreas" :key="area.savedAt" :value="index">Area {{ index + 1 }} ({{ area.pixelCount }} px)</option>
                                </select>
                            </div>
                            <div v-else-if="selectedMapType === 'terrain' && terrainEditMode === 'area' && !selectedAreaPixels.size" class="world-map-area-history">
                                <span>Previous area</span>
                                <select :value="selectedAreaHistoryIndex" @change="loadSavedArea($event.target.value)">
                                    <option value="">Select saved area...</option>
                                    <option v-for="(area, index) in savedAreas" :key="area.savedAt" :value="index">Area {{ index + 1 }} ({{ area.pixelCount }} px)</option>
                                </select>
                            </div>
                            <div v-else-if="selectedMapType === 'surface' && snowEditMode === 'area' && !selectedAreaPixels.size" class="world-map-area-history">
                                <span>Previous area</span>
                                <select :value="selectedAreaHistoryIndex" @change="loadSavedArea($event.target.value)">
                                    <option value="">Select saved area...</option>
                                    <option v-for="(area, index) in savedAreas" :key="area.savedAt" :value="index">Area {{ index + 1 }} ({{ area.pixelCount }} px)</option>
                                </select>
                                <label class="world-map-terrain-select">Pickup mode
                                    <select v-model="snowAreaPickupMode">
                                        <option value="height">Height</option>
                                        <option value="terrain">Terrain</option>
                                    </select>
                                </label>
                            </div>
                            <div v-else-if="selectedMapType === 'biome' && biomeEditMode === 'area' && !selectedAreaPixels.size" class="world-map-area-history">
                                <span>Previous area</span>
                                <select :value="selectedAreaHistoryIndex" @change="loadSavedArea($event.target.value)">
                                    <option value="">Select saved area...</option>
                                    <option v-for="(area, index) in savedAreas" :key="area.savedAt" :value="index">Area {{ index + 1 }} ({{ area.pixelCount }} px)</option>
                                </select>
                            </div>
                            <div v-else-if="selectedMapType === 'height' && (!selectedAreaPixels.size || heightEditMode !== 'area')" class="world-map-brush-controls">
                                <span>Brush</span>
                                <button v-for="size in squareBrushSizes" :key="`square-${size}`" :disabled="brushShape === 'square' && brushSize === size" @click="selectBrush('square', size)">{{ size }}</button>
                                <button v-for="size in circleBrushSizes" :key="`circle-${size}`" class="world-map-circle-brush-button" :disabled="brushShape === 'circle' && brushSize === size" @click="selectBrush('circle', size)">◯ {{ size }}</button>
                            </div>
                            <div v-else-if="selectedMapType === 'terrain' && terrainEditMode === 'brush'" class="world-map-brush-controls">
                                <span>Brush</span>
                                <button v-for="size in squareBrushSizes" :key="`terrain-square-${size}`" :disabled="brushShape === 'square' && brushSize === size" @click="selectBrush('square', size)">{{ size }}</button>
                                <button v-for="size in circleBrushSizes" :key="`terrain-circle-${size}`" class="world-map-circle-brush-button" :disabled="brushShape === 'circle' && brushSize === size" @click="selectBrush('circle', size)">◯ {{ size }}</button>
                            </div>
                            <div v-else-if="selectedMapType === 'surface' && snowEditMode === 'brush'" class="world-map-brush-controls">
                                <span>Brush</span>
                                <button v-for="size in squareBrushSizes" :key="`snow-square-${size}`" :disabled="brushShape === 'square' && brushSize === size" @click="selectBrush('square', size)">{{ size }}</button>
                                <button v-for="size in circleBrushSizes" :key="`snow-circle-${size}`" class="world-map-circle-brush-button" :disabled="brushShape === 'circle' && brushSize === size" @click="selectBrush('circle', size)">◯ {{ size }}</button>
                            </div>
                            <div v-else-if="selectedMapType === 'biome' && biomeEditMode === 'brush'" class="world-map-brush-controls">
                                <span>Brush</span>
                                <button v-for="size in squareBrushSizes" :key="`biome-square-${size}`" :disabled="brushShape === 'square' && brushSize === size" @click="selectBrush('square', size)">{{ size }}</button>
                                <button v-for="size in circleBrushSizes" :key="`biome-circle-${size}`" class="world-map-circle-brush-button" :disabled="brushShape === 'circle' && brushSize === size" @click="selectBrush('circle', size)">◯ {{ size }}</button>
                            </div>
                            <div v-else-if="selectedMapType === 'height' && heightEditMode === 'area'" class="world-map-area-actions">
                                <button @click="cancelAreaSelection">Cancel</button>
                                <select v-model="areaAction">
                                    <option value="">Choose action...</option>
                                    <option value="exact">Exact</option>
                                    <option value="up">Up</option>
                                    <option value="down">Down</option>
                                    <option value="randomize">Randomize</option>
                                </select>
                                <template v-if="areaAction === 'randomize'">
                                    <label class="world-map-area-field">Elevation
                                        <select v-model="randomizeElevationMode">
                                            <option value="exact">Exact</option>
                                            <option value="overlay">Overlay</option>
                                        </select>
                                    </label>
                                    <label class="world-map-area-field">{{ randomizeElevationMode === 'overlay' ? 'Min ΔY' : 'Min Y' }}<input v-model.number="randomizeMinY" type="number" :min="randomizeElevationMode === 'overlay' ? -31 : minimumHeight" max="31"></label>
                                    <label class="world-map-area-field">{{ randomizeElevationMode === 'overlay' ? 'Max ΔY' : 'Max Y' }}<input v-model.number="randomizeMaxY" type="number" :min="randomizeElevationMode === 'overlay' ? -31 : minimumHeight" max="31"></label>
                                    <label class="world-map-area-field">Large feature size<input v-model.number="randomizeLargeFeatureSize" type="number" min="1" max="1024"></label>
                                    <label class="world-map-area-field">Detail size<input v-model.number="randomizeDetailSize" type="number" min="1" max="1024"></label>
                                    <label class="world-map-area-field">Detail strength<input v-model.number="randomizeDetailStrength" type="number" min="0" max="31"></label>
                                    <label class="world-map-area-field">Roughness<input v-model.number="randomizeRoughness" type="number" min="0" max="6"></label>
                                    <label class="world-map-area-field">MaxSlope<input v-model.number="randomizeMaxSlope" type="number" min="0" max="31"></label>
                                    <label class="world-map-area-field">Seed<input v-model.number="randomizeSeed" type="number" min="0" max="2147483647"></label>
                                    <button @click="rerollRandomizeSeed">Re-roll</button>
                                </template>
                                <button v-if="overlayRandomizeActive" @click="previewRandomizeOverlay">PREVIEW</button>
                                <label class="world-map-area-field">Edge size<input v-model.number="areaEdgeRandomizeStrength" type="number" min="0" max="32" :disabled="!!areaAction"></label>
                                <label class="world-map-area-field">Edge density<input v-model.number="areaEdgeRandomizeDensity" type="number" min="1" max="10" :disabled="!!areaAction"></label>
                                <button :disabled="!!areaAction" @click="randomizeSelectedAreaEdges">RANDOMIZE EDGES</button>
                                <button :disabled="!areaAction || (overlayRandomizeActive && !hasRandomizePreview)" @click="applyAreaAction">OK</button>
                            </div>
                            <div v-else-if="selectedMapType === 'terrain' && terrainEditMode === 'area' && selectedAreaPixels.size" class="world-map-area-actions">
                                <button @click="cancelAreaSelection">Cancel</button>
                                <span>{{ selectedAreaPixels.size }} tiles selected</span>
                                <label class="world-map-area-field">Edge size<input v-model.number="areaEdgeRandomizeStrength" type="number" min="0" max="32"></label>
                                <label class="world-map-area-field">Edge density<input v-model.number="areaEdgeRandomizeDensity" type="number" min="1" max="10"></label>
                                <button @click="randomizeSelectedAreaEdges">RANDOMIZE EDGES</button>
                                <button :disabled="savingMapData" @click="applyTerrainArea(false)">Fill selected terrain</button>
                                <button :disabled="savingMapData" @click="applyTerrainArea(true)">Clear terrain &amp; height</button>
                            </div>
                            <div v-else-if="selectedMapType === 'surface' && snowEditMode === 'area' && selectedAreaPixels.size" class="world-map-area-actions">
                                <button @click="cancelAreaSelection">Cancel</button>
                                <label class="world-map-area-field">Edge size<input v-model.number="areaEdgeRandomizeStrength" type="number" min="0" max="32"></label>
                                <label class="world-map-area-field">Edge density<input v-model.number="areaEdgeRandomizeDensity" type="number" min="1" max="10"></label>
                                <button @click="randomizeSelectedAreaEdges">RANDOMIZE EDGES</button>
                                <button @click="applySnowArea">OK</button>
                            </div>
                            <div v-else-if="selectedMapType === 'biome' && biomeEditMode === 'area' && selectedAreaPixels.size" class="world-map-area-actions">
                                <button @click="cancelAreaSelection">Cancel</button>
                                <span>{{ selectedAreaPixels.size }} tiles selected</span>
                                <button @click="deforestBiomeArea">DEFOREST</button>
                                <button @click="applyBiomeArea">OK</button>
                            </div>
                            <span v-else>{{ selectedMapTypeLabel }} map</span>
                            <span v-if="!indoorMap" class="world-map-hover-value" :title="mapHoverValue">{{ mapHoverValue }}</span>
                        </div>
                        <div
                            ref="mapViewportRef"
                            class="world-map-viewport"
                            :class="{'world-map-viewport--teleport': teleportPicking}"
                            @contextmenu.prevent
                            @pointerdown="handleMapPointerDown"
                            @pointermove="handleMapPointerMove"
                            @pointerup="handleMapPointerUp"
                            @pointercancel="handleMapPointerUp"
                            @click="editMapPixel"
                            @wheel.prevent="handleMapWheel"
                        >
                            <canvas ref="mapCanvasRef" class="world-map-canvas"></canvas>
                        </div>
                        <div v-if="selectedMapType === 'biome'" class="world-map-save-actions">
                            <span>Biome changes are generated and saved immediately.</span>
                        </div>
                        <div v-else class="world-map-save-actions">
                            <span v-if="pendingMapChangeCount">{{ pendingMapChangeCount }} pending {{ selectedMapType }} {{ pendingMapChangeCount === 1 ? 'change' : 'changes' }}</span>
                            <span v-else>No pending map changes</span>
                            <div class="world-map-save-buttons">
                                <button class="dialog-button" :disabled="!isSavableMapType || pendingMapChangeCount === 0 || savingMapData" @click="saveMapData">
                                    <span class="ui-text-gradient--button-state">{{ savingMapData ? 'SAVING...' : 'SAVE MAP DATA' }}</span>
                                </button>
                                <button class="dialog-button" :disabled="!isSavableMapType || pendingMapChangeCount === 0 || savingMapData" @click="discardMapChanges">
                                    <span class="ui-text-gradient--button-state">STORNO</span>
                                </button>
                            </div>
                        </div>
                    </section>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>
import DialogFrame from '@/vue/views/DialogFrame.vue'
import CavernRandomizationFields from './CavernRandomizationFields.vue'
import { environmentMaps, isCavernEnvironmentMapId, isEnvironmentIntensity } from '@game/world/environmentMaps'
import { DAY_ENVIRONMENT_INTENSITY, INDOOR_ENVIRONMENT_INTENSITY, NIGHT_ENVIRONMENT_INTENSITY } from '@/babylon/scene/lighting/lightConfig'
import { normalizeCavernRandomization } from '@game/world/cavernRandomization'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { GMManager } from '@/gm/GM'
import { WorldAreaPreview } from '@/gm/worldAreaPreview'
import { MyPlayer } from '@/data/myPlayer'
import { HEIGHT_EDIT_MODES } from './worldMaps/heightMapEditor'
import { CAVERN_TERRAIN_GROUPS } from './worldMaps/terrainMapEditor'
import { useWorldMapEditor } from './worldMaps/useWorldMapEditor'
import WorldAreasPanel from './WorldAreasPanel.vue'

const emit = defineEmits(['close'])

const dialogVisible = ref(false)
const worldTab = ref('maps')
const areasPanel = ref(null)

const changeWorldTab = (tab) => {
    if (tab === worldTab.value || (worldTab.value === 'areas' && !areasPanel.value?.canLeave())) return
    teleportPicking.value = false
    worldTab.value = tab
    if (tab === 'maps') { loadMapImage(); nextTick(drawMap) }
}

const selectedWorldId = ref(null)
const worldSettings = computed(() => {
    const settings = GMManager.worldSettings.value
    return settings?.id === selectedWorldId.value ? settings : null
})
const worlds = computed(() => GMManager.teleportWorlds.value)
const onlineCharacters = computed(() => GMManager.onlineCharacters.value)
const selectedTeleportCharacterId = ref(null)
const name = ref('')
const mapId = ref(0)
const seaWaterLevel = ref(null)
const environmentType = ref('outdoor')
const environmentCategory = ref('')
const environmentIntensity = ref(DAY_ENVIRONMENT_INTENSITY)
const nightEnvironmentIntensity = ref(NIGHT_ENVIRONMENT_INTENSITY)
const cavernMaps = environmentMaps.filter(map => isCavernEnvironmentMapId(map.id))
const cavernRandomization = ref(normalizeCavernRandomization())
const attributesJson = ref('{}')
const attributesError = ref('')
const teleportPicking = ref(false)
let playerMarkerTimer = null

const openDialog = () => {
    WorldAreaPreview.clear()
    dialogVisible.value = true
    selectInitialTeleportCharacter()
    const storedMapView = getStoredMapView()
    if (storedMapView) {
        selectedMapType.value = storedMapView.mapType
        if (selectedWorldId.value === storedMapView.worldId) {
            mapPanX.value = storedMapView.panX
            mapPanY.value = storedMapView.panY
        }
    }
    GMManager.loadTeleportWorlds()
    if (Number.isInteger(selectedWorldId.value)) {
        GMManager.loadWorldSettings(selectedWorldId.value)
        loadMapImage()
    }
    selectInitialWorld()
    startPlayerMarkerUpdates()
    nextTick(drawMap)
}

const closeDialog = () => {
    if (worldTab.value === 'areas' && areasPanel.value && !areasPanel.value.canLeave()) return false
    if (dialogVisible.value && worldTab.value === 'areas') areasPanel.value?.showSelectedPreview()
    stopPlayerMarkerUpdates()
    teleportPicking.value = false
    dialogVisible.value = false
    emit('close')
    return true
}

const startPlayerMarkerUpdates = () => {
    stopPlayerMarkerUpdates()
    playerMarkerTimer = window.setInterval(drawMap, 200)
}

const stopPlayerMarkerUpdates = () => {
    if (playerMarkerTimer !== null) {
        window.clearInterval(playerMarkerTimer)
        playerMarkerTimer = null
    }
}

const onDialogKeyDown = (event) => {
    if (!dialogVisible.value || worldTab.value === 'areas') {
        return
    }
    if (event.target instanceof HTMLInputElement && event.target.type === 'range' && event.key !== 'Escape') return
    if (selectedMapType.value === 'height' && heightEditMode.value === 'exact' && event.key === 'Shift') {
        event.preventDefault()
        targetHeight.value = Math.min(31, targetHeight.value + 1)
        return
    }
    if (selectedMapType.value === 'height' && heightEditMode.value === 'exact' && event.key === 'Control') {
        event.preventDefault()
        targetHeight.value = Math.max(minimumHeight.value, targetHeight.value - 1)
        return
    }
    if (selectedMapType.value === 'height' && event.key === 'Tab') {
        event.preventDefault()
        const index = HEIGHT_EDIT_MODES.indexOf(heightEditMode.value)
        heightEditMode.value = HEIGHT_EDIT_MODES[(index + 1) % HEIGHT_EDIT_MODES.length]
        drawMap()
        return
    }
    if (event.key === 'Escape') {
        closeDialog()
    }
}

const selectInitialWorld = () => {
    if (selectedWorldId.value || worlds.value.length === 0) {
        return
    }
    const storedMapView = getStoredMapView()
    const storedWorld = worlds.value.find((world) => world.id === storedMapView?.worldId)
    const currentWorld = worlds.value.find((world) => world.id === GMManager.selectedTeleportWorld.value)
    selectedWorldId.value = storedWorld?.id ?? currentWorld?.id ?? worlds.value[0].id
}

const selectInitialTeleportCharacter = () => {
    const ownCharacter = onlineCharacters.value.find((character) => character.id === MyPlayer.myChar?.id)
    selectedTeleportCharacterId.value = ownCharacter?.id ?? onlineCharacters.value[0]?.id ?? null
}

const saveSettings = () => {
    if (!worldSettings.value || !Number.isInteger(selectedWorldId.value)) {
        return
    }

    if (!isEnvironmentIntensity(environmentIntensity.value)
        || (environmentType.value === 'outdoor' && !isEnvironmentIntensity(nightEnvironmentIntensity.value))) {
        attributesError.value = 'Environment intensity must be a non-negative number.'
        return
    }
    let attributes
    try {
        attributes = JSON.parse(attributesJson.value)
    } catch {
        attributesError.value = 'Attributes must be valid JSON.'
        return
    }
    if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) {
        attributesError.value = 'Attributes must be a JSON object.'
        return
    }

    attributesError.value = ''
    GMManager.saveWorldSettings(selectedWorldId.value, {
        name: name.value,
        mapId: mapId.value,
        seaWaterLevel: seaWaterLevel.value === '' ? null : seaWaterLevel.value,
        environment: {
            type: environmentType.value,
            environmentIntensity: environmentIntensity.value,
            ...(environmentType.value === 'outdoor' ? {nightEnvironmentIntensity: nightEnvironmentIntensity.value} : {}),
            ...(environmentCategory.value.trim() ? {category: environmentCategory.value.trim()} : {}),
            ...(environmentType.value === 'indoor' ? {cavernRandomization: normalizeCavernRandomization(cavernRandomization.value)} : {}),
        },
        attributes,
    })
}

watch(worlds, () => {
    if (dialogVisible.value) {
        selectInitialWorld()
    }
})

watch(onlineCharacters, () => {
    if (!dialogVisible.value) return
    const selectionExists = onlineCharacters.value.some((character) => character.id === selectedTeleportCharacterId.value)
    if (!selectionExists) selectInitialTeleportCharacter()
})

const {
    applyAreaAction, applyBiomeArea, applySnowArea, applyTerrainArea, areaAction, areaEdgeRandomizeDensity,
    areaEdgeRandomizeStrength, biomeDensity, biomeEditMode, biomePresets, brushShape, brushSize,
    cancelAreaSelection, changeMapZoom, circleBrushSizes, createWaterOverlay, deforestBiomeArea,
    discardMapChanges, drawMap, editMapPixel, getStoredMapView, handleMapPointerDown, handleMapPointerMove,
    handleMapPointerUp, handleMapWheel, hasRandomizePreview, heightEditMode, highlightImpassable,
    indoorMap, isSavableMapType, loadMapImage, loadSavedArea, mapCanvasRef, mapHoverValue, mapPanX, mapPanY, mapTypes,
    mapViewportRef, mapZoom, minimumHeight, overlayRandomizeActive, pendingMapChangeCount, previewRandomizeOverlay,
    randomizeDetailSize, randomizeDetailStrength, randomizeElevationMode, randomizeLargeFeatureSize,
    randomizeMaxSlope, randomizeMaxY, randomizeMinY, randomizeRoughness, randomizeSeed,
    randomizeSelectedAreaEdges, rerollRandomizeSeed, saveMapData, savedAreas, savingMapData, selectBrush,
    selectedAreaHistoryIndex, selectedAreaPixels, selectedBiomePreset, selectedMapType, selectedMapTypeLabel,
    selectedTerrainType, snowAction, snowAreaPickupMode, snowEditMode, squareBrushSizes, targetHeight,
    terrainEditMode, terrainTypes,
} = useWorldMapEditor({
    selectedWorldId, worldSettings, selectedTeleportCharacterId, teleportPicking, worldTab,
})

watch(environmentType, (type) => {
    environmentCategory.value = type === 'indoor' ? 'rocky-cavern' : ''
    environmentIntensity.value = type === 'indoor' ? INDOOR_ENVIRONMENT_INTENSITY : DAY_ENVIRONMENT_INTENSITY
}, {flush: 'sync'})

watch(worldSettings, (settings) => {
    if (!settings) {
        return
    }
    name.value = settings.name
    mapId.value = settings.mapId
    seaWaterLevel.value = settings.seaWaterLevel
    environmentType.value = settings.environment.type
    environmentIntensity.value = settings.environment.environmentIntensity
        ?? (environmentType.value === 'indoor' ? INDOOR_ENVIRONMENT_INTENSITY : DAY_ENVIRONMENT_INTENSITY)
    nightEnvironmentIntensity.value = settings.environment.nightEnvironmentIntensity ?? NIGHT_ENVIRONMENT_INTENSITY
    environmentCategory.value = settings.environment.type === 'indoor'
        ? settings.environment.category || 'rocky-cavern' : ''
    cavernRandomization.value = normalizeCavernRandomization(settings.environment.cavernRandomization)
    attributesJson.value = JSON.stringify(settings.attributes ?? {}, null, 2)
    attributesError.value = ''
    createWaterOverlay()
})

onMounted(() => {
    window.addEventListener('keydown', onDialogKeyDown)
    window.addEventListener('resize', drawMap)
})

onUnmounted(() => {
    stopPlayerMarkerUpdates()
    window.removeEventListener('keydown', onDialogKeyDown)
    window.removeEventListener('resize', drawMap)
})

defineExpose({
    openDialog,
    closeDialog,
})
</script>

<style scoped src="./worldMaps/worldsPanel.css"></style>
