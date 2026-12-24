<template>
    <div class="gm-panel-content">
        <div class="gm-console">
            <nav v-if="!godmode" class="gm-action-selection" aria-label="GM tools">
                <button class="dialog-button" :aria-current="actualTab === GMTabs.OVERVIEW ? 'page' : undefined" :disabled="actualTab === GMTabs.OVERVIEW" @click="selectTab(GMTabs.OVERVIEW)">Overview</button>
                <button class="dialog-button" :aria-current="actualTab === GMTabs.STORY ? 'page' : undefined"
                    :disabled="actualTab === GMTabs.STORY" @click="selectTab(GMTabs.STORY)">{{ t('story.gmScenarios.title') }}</button>
                <template v-if="canEditWorld">
                    <button class="dialog-button" @click="openWorldsDialog">Worlds</button>
                    <button class="dialog-button" :aria-current="actualTab === GMTabs.TERRAIN_EDIT ? 'page' : undefined" :disabled="actualTab === GMTabs.TERRAIN_EDIT" @click="selectTab(GMTabs.TERRAIN_EDIT)">Terrain Edit</button>
                    <button class="dialog-button" :aria-current="actualTab === GMTabs.BIOME_EDIT ? 'page' : undefined" :disabled="actualTab === GMTabs.BIOME_EDIT" @click="selectTab(GMTabs.BIOME_EDIT)">Biome</button>
                    <button class="dialog-button" :aria-current="actualTab === GMTabs.WALLS_AND_FENCES_EDIT ? 'page' : undefined" :disabled="actualTab === GMTabs.WALLS_AND_FENCES_EDIT" @click="selectTab(GMTabs.WALLS_AND_FENCES_EDIT)">Walls & Fences</button>
                    <button class="dialog-button" :aria-current="actualTab === GMTabs.STATICS_EDIT ? 'page' : undefined" :disabled="actualTab === GMTabs.STATICS_EDIT" @click="selectTab(GMTabs.STATICS_EDIT)">Statics</button>
                    <button class="dialog-button" :aria-current="actualTab === GMTabs.EQUIPMENT_DECORATIONS_EDIT ? 'page' : undefined" :disabled="actualTab === GMTabs.EQUIPMENT_DECORATIONS_EDIT" aria-label="Equipment Decorations" title="Equipment Decorations" @click="selectTab(GMTabs.EQUIPMENT_DECORATIONS_EDIT)">Equipment</button>
                    <button class="dialog-button" :aria-current="actualTab === GMTabs.BUILDINGS_EDIT ? 'page' : undefined" :disabled="actualTab === GMTabs.BUILDINGS_EDIT" @click="selectTab(GMTabs.BUILDINGS_EDIT)">Buildings</button>
                    <button class="dialog-button" :aria-current="actualTab === GMTabs.SPAWNS_EDIT ? 'page' : undefined" :disabled="actualTab === GMTabs.SPAWNS_EDIT" @click="selectTab(GMTabs.SPAWNS_EDIT)">Spawns</button>
                    <button class="dialog-button" :aria-current="actualTab === GMTabs.FOG_EDIT ? 'page' : undefined" :disabled="actualTab === GMTabs.FOG_EDIT" @click="selectTab(GMTabs.FOG_EDIT)">Fog</button>
                    <button class="dialog-button" :aria-current="actualTab === GMTabs.NPCS_EDIT ? 'page' : undefined" :disabled="actualTab === GMTabs.NPCS_EDIT" @click="selectTab(GMTabs.NPCS_EDIT)">NPCs</button>
                    <button class="dialog-button" :aria-current="actualTab === GMTabs.BOTS_EDIT ? 'page' : undefined" :disabled="actualTab === GMTabs.BOTS_EDIT" @click="selectTab(GMTabs.BOTS_EDIT)">Bots</button>
                </template>
                <button class="dialog-button" @click="openModelRenderDialog">Model Render</button>
                <button class="dialog-button" @click="openItemCreationDialog">Item Creation</button>
                <button class="dialog-button" v-if="canEditWorld" @click="forceSaveData">Force Save Data</button>
            </nav>
            <p v-if="!godmode && !canEditWorld" class="gm-editor__hint">{{ t('localCharacters.gmBundledTools') }}</p>

            <section v-if="actualTab === GMTabs.OVERVIEW" class="gm-editor">
                <header class="gm-editor__header"><strong>{{ godmode ? t('app.godPanel') : 'World controls' }}</strong></header>
                <fieldset class="gm-editor__fields">
                    <legend v-if="!godmode">GM options</legend>
                    <label class="gm-editor__check"><input type="checkbox" :checked="GMManager.noAggro.value" @change="GMManager.setNoAggro($event.target.checked)"> Do not aggro</label>
                    <label class="gm-editor__check"><input type="checkbox" :checked="GMManager.fastMode.value" @change="GMManager.setFastMode($event.target.checked)"> Fast mode</label>
                    <template v-if="godmode">
                        <label class="gm-editor__check"><input type="checkbox" :checked="GMManager.oneShot.value" @change="GMManager.setOneShot($event.target.checked)"> One-shot</label>
                        <label class="gm-editor__check"><input type="checkbox" :checked="GMManager.weakHits.value" @change="GMManager.setWeakHits($event.target.checked)"> Weak hits</label>
                    </template>
                    <template v-else>
                        <label class="gm-editor__check"><input type="checkbox" :checked="GMManager.blockTerrain.value" @change="GMManager.setBlockTerrain($event.target.checked)"> Block terrain</label>
                        <button type="button" class="dialog-button" @click="GMManager.setPictureMode(true)">
                            <span>Picture mode<br><small>Esc to exit</small></span>
                        </button>
                    </template>
                </fieldset>
                <details class="gm-day-night-section" :open="godmode">
                    <summary>{{ godmode ? 'World time' : 'World time & weather' }}</summary>
                    <div class="gm-editor__fields">
                        <label class="gm-editor__field">
                            World time
                            <input v-model="dayNightTime" type="time" step="60" @keyup.enter="setDayNightTime()" />
                        </label>
                        <button class="dialog-button" @click="setDayNightTime()">Set &amp; freeze</button>
                        <div class="gm-editor__actions gm-editor__full">
                            <button class="dialog-button" @click="setDayNightTime('08:00')">Sunrise</button>
                            <button class="dialog-button" @click="setDayNightTime('12:00')">Day</button>
                            <button class="dialog-button" @click="setDayNightTime('18:00')">Sunset</button>
                            <button class="dialog-button" @click="setDayNightTime('00:00')">Night</button>
                            <button class="dialog-button" @click="resumeDayNightCycle">Natural cycle</button>
                            <button v-if="!godmode" class="dialog-button" @click="triggerLightning">Lightning</button>
                        </div>
                    </div>
                </details>
            </section>

            <TerrainPanel v-if="actualTab === GMTabs.TERRAIN_EDIT" />
            <BiomePanel v-if="actualTab === GMTabs.BIOME_EDIT" />
            <WallsFencesPanel v-if="actualTab === GMTabs.WALLS_AND_FENCES_EDIT" />
            <StaticsPanel v-if="actualTab === GMTabs.STATICS_EDIT" />
            <EquipmentDecorationsPanel v-if="actualTab === GMTabs.EQUIPMENT_DECORATIONS_EDIT" />
            <BuildingsPanel v-if="actualTab === GMTabs.BUILDINGS_EDIT" />
            <SpawnPanel v-if="actualTab === GMTabs.SPAWNS_EDIT" />
            <NpcPanel v-if="actualTab === GMTabs.NPCS_EDIT" />
            <BotPanel v-if="actualTab === GMTabs.BOTS_EDIT" />
            <StoryScenariosPanel v-if="actualTab === GMTabs.STORY" />
            <FoggyAreasPanel v-if="actualTab === GMTabs.FOG_EDIT" />
        </div>

        <GameDialog v-if="!godmode && pendingTerrainNavigation" window-class="adaptive" content-class="dialog-content--modal"
            :close-on-backdrop="false" @close="GMManager.cancelTerrainNavigation()">
            <template #header>Neuložené změny terénu</template>
            <div>Terén obsahuje neuložené změny. Před odchodem je ulož.</div>
            <div class="dialog-actions" style="margin-top: 20px">
                <button class="dialog-button" @click="GMManager.saveTerrainAndContinue()"><span class="ui-text-gradient--button-state">Uložit a pokračovat</span></button>
                <button class="dialog-button" @click="GMManager.cancelTerrainNavigation()"><span class="ui-text-gradient--button-state">Zůstat v editoru</span></button>
            </div>
        </GameDialog>

        <template v-if="!godmode">
            <ModelRenderPanel ref="modelRenderPanel" />
            <WorldsPanel v-if="canEditWorld" ref="worldsPanel" />
            <ItemCreationPanel ref="itemCreationPanel" />
        </template>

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
import StoryScenariosPanel from '@/vue/views/gm/StoryScenariosPanel.vue'
import FoggyAreasPanel from '@/vue/views/gm/FoggyAreasPanel.vue'
import ModelRenderPanel from '@/vue/views/gm/ModelRenderPanel.vue'
import WorldsPanel from '@/vue/views/gm/WorldsPanel.vue'
import ItemCreationPanel from '@/vue/views/gm/ItemCreationPanel.vue'
import { Lights } from '@/babylon/scene/lights'
import { LightningEffect } from '@/babylon/scene/lighting/lightningEffect'

const props = defineProps({godmode: Boolean})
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
    if (GMManager.pictureMode.value) return clearTerrainShortcut()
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
    if (props.godmode) return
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
