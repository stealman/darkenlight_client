<template>
    <div class="gm-panel-content" :class="{ 'gm-panel-content--buildings': actualTab === GMTabs.BUILDINGS_EDIT }">
        <!-- Action select buttons -->
        <div class="gm-action-selection" style="margin: 10px 0;">
            <button :disabled="actualTab === GMTabs.OVERVIEW" @click="selectTab(GMTabs.OVERVIEW)">Overview</button>
            <template v-if="canEditWorld">
                <button @click="openWorldsDialog">Worlds</button>
                <button :disabled="actualTab === GMTabs.TERRAIN_EDIT" @click="selectTab(GMTabs.TERRAIN_EDIT)">Terrain Edit</button>
                <button :disabled="actualTab === GMTabs.BIOME_EDIT" @click="selectTab(GMTabs.BIOME_EDIT)">Biome</button>
                <button :disabled="actualTab === GMTabs.WALLS_AND_FENCES_EDIT" @click="selectTab(GMTabs.WALLS_AND_FENCES_EDIT)">Walls & Fences</button>
                <button :disabled="actualTab === GMTabs.STATICS_EDIT" @click="selectTab(GMTabs.STATICS_EDIT)">Statics</button>
                <button :disabled="actualTab === GMTabs.EQUIPMENT_DECORATIONS_EDIT" @click="selectTab(GMTabs.EQUIPMENT_DECORATIONS_EDIT)">Equipment Decorations</button>
                <button :disabled="actualTab === GMTabs.BUILDINGS_EDIT" @click="selectTab(GMTabs.BUILDINGS_EDIT)">Buildings</button>
                <button :disabled="actualTab === GMTabs.SPAWNS_EDIT" @click="selectTab(GMTabs.SPAWNS_EDIT)">Spawns</button>
                <button :disabled="actualTab === GMTabs.FOG_EDIT" @click="selectTab(GMTabs.FOG_EDIT)">Fog</button>
                <button :disabled="actualTab === GMTabs.NPCS_EDIT" @click="selectTab(GMTabs.NPCS_EDIT)">NPCs</button>
                <button :disabled="actualTab === GMTabs.BOTS_EDIT" @click="selectTab(GMTabs.BOTS_EDIT)">Bots</button>
            </template>
            <button @click="openModelRenderDialog">Model Render</button>
            <button @click="openItemCreationDialog">Item Creation</button>
            <button v-if="canEditWorld" @click="forceSaveData">Force Save Data</button>
        </div>
        <p v-if="!canEditWorld">{{ t('localCharacters.gmBundledTools') }}</p>

        <!-- Overview -->
        <div v-if="actualTab === GMTabs.OVERVIEW">
            <details class="gm-day-night-section">
                <summary>World time controls</summary>
                <div class="gm-day-night-controls">
                    <label>
                        World time
                        <input v-model="dayNightTime" type="time" step="60" @keyup.enter="setDayNightTime()" />
                    </label>
                    <button @click="setDayNightTime()">SET &amp; FREEZE</button>
                    <button @click="setDayNightTime('08:00')">SUNRISE</button>
                    <button @click="setDayNightTime('12:00')">DAY</button>
                    <button @click="setDayNightTime('18:00')">SUNSET</button>
                    <button @click="setDayNightTime('00:00')">NIGHT</button>
                    <button @click="resumeDayNightCycle">NATURAL CYCLE</button>
                    <button @click="triggerLightning">LIGHTNING</button>
                </div>
            </details>
            <label><input type="checkbox" :checked="GMManager.noAggro.value" @change="GMManager.setNoAggro($event.target.checked)"> Do not aggro</label>
            <div><label><input type="checkbox" :checked="GMManager.fastMode.value" @change="GMManager.setFastMode($event.target.checked)"> Fast mode</label></div>
            <div><label><input type="checkbox" :checked="GMManager.blockTerrain.value" @change="GMManager.setBlockTerrain($event.target.checked)"> Block terrain</label></div>
        </div>

        <!-- Terrain -->
        <div v-if="actualTab === GMTabs.TERRAIN_EDIT">
            <TerrainPanel />
        </div>

        <!-- Biome -->
        <div v-if="actualTab === GMTabs.BIOME_EDIT">
            <BiomePanel />
         </div>

        <!-- Walls and Fences -->
        <div v-if="actualTab === GMTabs.WALLS_AND_FENCES_EDIT">
            <WallsFencesPanel />
        </div>

        <div v-if="actualTab === GMTabs.STATICS_EDIT">
            <StaticsPanel />
        </div>

        <div v-if="actualTab === GMTabs.EQUIPMENT_DECORATIONS_EDIT">
            <EquipmentDecorationsPanel />
        </div>

        <div v-if="actualTab === GMTabs.BUILDINGS_EDIT">
            <BuildingsPanel />
        </div>

        <!-- Spawns -->
        <div v-if="actualTab === GMTabs.SPAWNS_EDIT">
            <SpawnPanel />
        </div>

        <div v-if="actualTab === GMTabs.NPCS_EDIT">
            <NpcPanel />
        </div>

        <div v-if="actualTab === GMTabs.BOTS_EDIT">
            <BotPanel />
        </div>

        <div v-if="actualTab === GMTabs.FOG_EDIT">
            <FoggyAreasPanel />
        </div>

        <GameDialog v-if="pendingTerrainNavigation" window-class="adaptive" content-class="dialog-content--modal"
            :close-on-backdrop="false" @close="GMManager.cancelTerrainNavigation()">
            <template #header>Neuložené změny terénu</template>
            <div>Terén obsahuje neuložené změny. Před odchodem je ulož.</div>
            <div class="dialog-actions" style="margin-top: 20px">
                <button class="dialog-button" @click="GMManager.saveTerrainAndContinue()"><span class="ui-text-gradient--button-state">Uložit a pokračovat</span></button>
                <button class="dialog-button" @click="GMManager.cancelTerrainNavigation()"><span class="ui-text-gradient--button-state">Zůstat v editoru</span></button>
            </div>
        </GameDialog>

        <ModelRenderPanel ref="modelRenderPanel" />
        <WorldsPanel v-if="canEditWorld" ref="worldsPanel" />
        <ItemCreationPanel ref="itemCreationPanel" />

    </div>
</template>

<script setup>

import { GMManager, GmTabs as GMTabs } from '@/gm/GM'
import { Connector } from '@/network/connector'
import { useI18n } from '@/i18n'
import { onMounted, onUnmounted, ref } from 'vue'
import GameDialog from '@/vue/views/GameDialog.vue'
import BiomePanel from '@/vue/views/gm/BiomePanel.vue'
import TerrainPanel from '@/vue/views/gm/TerrainPanel.vue'
import WallsFencesPanel from '@/vue/views/gm/WallsFencesPanel.vue'
import StaticsPanel from '@/vue/views/gm/StaticsPanel.vue'
import EquipmentDecorationsPanel from '@/vue/views/gm/EquipmentDecorationsPanel.vue'
import BuildingsPanel from '@/vue/views/gm/BuildingsPanel.vue'
import SpawnPanel from '@/vue/views/gm/SpawnPanel.vue'
import NpcPanel from '@/vue/views/gm/NpcPanel.vue'
import BotPanel from '@/vue/views/gm/BotPanel.vue'
import FoggyAreasPanel from '@/vue/views/gm/FoggyAreasPanel.vue'
import ModelRenderPanel from '@/vue/views/gm/ModelRenderPanel.vue'
import WorldsPanel from '@/vue/views/gm/WorldsPanel.vue'
import ItemCreationPanel from '@/vue/views/gm/ItemCreationPanel.vue'
import { Lights } from '@/babylon/scene/lights'
import { LightningEffect } from '@/babylon/scene/lighting/lightningEffect'

const pendingTerrainNavigation = GMManager.pendingTerrainNavigation
const { t } = useI18n()
const canEditWorld = Connector.localGameMode !== 'play'
const actualTab = ref(GMTabs.OVERVIEW)
const modelRenderPanel = ref(null)
const worldsPanel = ref(null)
const itemCreationPanel = ref(null)
const dayNightTime = ref(Lights.getGameTimeInfo().time)

let terrainShortcutKey
const clearTerrainShortcut = () => { terrainShortcutKey = undefined }
const onTerrainShortcutDown = (event) => {
    if (event.key === 'Control' && event.repeat) return
    terrainShortcutKey = event.key === 'Control' && !event.shiftKey && !event.altKey && !event.metaKey && !event.isComposing
        ? event.code : undefined
}
const onTerrainShortcutUp = (event) => {
    if (event.key !== 'Control') return
    // Wait for release so Ctrl combinations such as Undo keep their behavior.
    const toggle = terrainShortcutKey !== undefined && terrainShortcutKey === event.code && !event.ctrlKey
    clearTerrainShortcut()
    if (toggle) GMManager.setBlockTerrain(!GMManager.blockTerrain.value)
}

onMounted(() => {
    window.addEventListener('keydown', onTerrainShortcutDown, true)
    window.addEventListener('keyup', onTerrainShortcutUp, true)
    window.addEventListener('blur', clearTerrainShortcut)
})
onUnmounted(() => {
    window.removeEventListener('keydown', onTerrainShortcutDown, true)
    window.removeEventListener('keyup', onTerrainShortcutUp, true)
    window.removeEventListener('blur', clearTerrainShortcut)
})

const selectTab = (tab) => {
    if (tab !== actualTab.value && GMManager.deferTerrainNavigation(() => selectTab(tab))) return
    if (actualTab.value === GMTabs.WORLDS) {
        if (worldsPanel.value?.closeDialog() === false) return
    }
    actualTab.value = tab
    GMManager.openTab(tab)
}

const openModelRenderDialog = () => {
    if (actualTab.value === GMTabs.WORLDS) {
        if (worldsPanel.value?.closeDialog() === false) return
    }
    modelRenderPanel.value?.openDialog()
}

const openWorldsDialog = () => {
    if (GMManager.deferTerrainNavigation(openWorldsDialog)) return
    actualTab.value = GMTabs.WORLDS
    GMManager.openTab(GMTabs.WORLDS)
    worldsPanel.value?.openDialog()
}

const openItemCreationDialog = () => {
    if (actualTab.value === GMTabs.WORLDS) {
        if (worldsPanel.value?.closeDialog() === false) return
    }
    itemCreationPanel.value?.openDialog()
}

const forceSaveData = () => {
    if (actualTab.value === GMTabs.WORLDS) {
        if (worldsPanel.value?.closeDialog() === false) return
    }
    GMManager.forceSaveData()
}

const setDayNightTime = (time = dayNightTime.value) => {
    dayNightTime.value = time
    GMManager.setDayNightTime(time)
}

const resumeDayNightCycle = () => {
    GMManager.resumeDayNightCycle()
}

const triggerLightning = () => {
    LightningEffect.trigger()
}
</script>

<style scoped>
.gm-panel-content {
    color: #fff;
}

#gmPanel.gm-panel-content--buildings {
    box-sizing: border-box;
    left: 6px;
    width: min(400px, calc(100vw - 12px));
    max-height: calc(100dvh - 56px);
    overflow: auto;
    padding: 0.65rem;
    color: rgb(var(--ui-base));
    background: rgba(var(--ui-menu-backdrop), 0.92);
    border: 1px solid var(--ui-field-border);
}

.gm-panel-content--buildings .gm-action-selection {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 6rem), 1fr));
    gap: 0.25rem;
}

.gm-panel-content--buildings .gm-action-selection button {
    min-width: 0;
    margin: 0;
    font-size: 0.8rem;
}

.gm-day-night-section {
    margin-top: 12px;
}

.gm-day-night-section summary {
    cursor: var(--ui-cursor-pointer);
    user-select: none;
}

.gm-day-night-controls {
    display: flex;
    align-items: end;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
}
</style>
