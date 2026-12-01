import { Connector } from '@/network/connector'
import { GMCreateItemMsg, GMDayNightCycleMsg, GMForceSaveDataMsg, GMGenerateBiomeMsg, GMLoadItemCodebookMsg, GMLoadWorldMapImageMsg, GMLoadWorldSettingsMsg, GMLoadWorldsMsg, GMSaveMapDataMsg, GMSaveWorldMapHeightChangesMsg, GMSaveWorldMapSurfaceChangesMsg, GMSaveWorldMapTerrainChangesMsg, GMSaveWorldSettingsMsg, GMTeleportMsg } from '@/network/messages'
import { GMItemCodebookItem, GMWorldBiomeTreesChangedData, GMWorldMapImageData, GMWorldSettingsData, GMWorldsData } from '@/network/messageIfs'
import { OnScreenMessageManager } from '@/gui/onScreenMessageManager'
import { MyPlayer } from '@/data/myPlayer'
import { ref } from 'vue'
import type { GMWorldMapTerrainChange } from '@/network/messages'

export const gmWorldCommands = {
    terrainHasUnsavedChanges: ref(false),
    teleportWorlds: ref([] as Array<{id: number, name: string}>),
    onlineCharacters: ref([] as Array<{id: number, name: string, worldId: number}>),
    worldSettings: ref<GMWorldSettingsData | null>(null),
    worldMapImage: ref<GMWorldMapImageData | null>(null),
    worldBiomeTreesChanged: ref<GMWorldBiomeTreesChangedData | null>(null),
    itemCodebook: ref([] as GMItemCodebookItem[]),
    selectedTeleportWorld: ref(0),
    entranceDestinationWorld: ref(0),

    saveMapData() {
        Connector.sendMessage(new GMSaveMapDataMsg())
        this.terrainHasUnsavedChanges.value = false
    },

    forceSaveData() {
        Connector.sendMessage(new GMForceSaveDataMsg())
        OnScreenMessageManager.addMessage("Hra uložena")
    },

    teleport(worldId: number, x: number, z: number, characterId: number) {
        Connector.sendMessage(new GMTeleportMsg(worldId, x, z, characterId))
    },

    setDayNightTime(time: string) {
        const match = /^(\d{2}):(\d{2})$/.exec(time)
        if (!match) {
            return
        }
        const hours = Number(match[1])
        const minutes = Number(match[2])
        if (hours > 23 || minutes > 59) {
            return
        }
        Connector.sendMessage(new GMDayNightCycleMsg('SET', hours * 60 + minutes))
    },

    resumeDayNightCycle() {
        Connector.sendMessage(new GMDayNightCycleMsg('RESUME'))
    },

    loadTeleportWorlds() {
        Connector.sendMessage(new GMLoadWorldsMsg())
    },

    consumeTeleportWorlds(data: GMWorldsData) {
        this.teleportWorlds.value = data.worlds
        this.onlineCharacters.value = data.characters
        this.selectedTeleportWorld.value = MyPlayer.worldId
        this.entranceDestinationWorld.value = MyPlayer.worldId
    },

    loadWorldSettings(worldId: number) {
        Connector.sendMessage(new GMLoadWorldSettingsMsg(worldId))
    },

    consumeWorldSettings(settings: GMWorldSettingsData) {
        this.worldSettings.value = settings
    },

    saveWorldSettings(worldId: number, settings: Omit<GMWorldSettingsData, 'id' | 'size'>) {
        Connector.sendMessage(new GMSaveWorldSettingsMsg(worldId, settings))
    },

    loadWorldMapImage(worldId: number, mapType: 'height' | 'terrain' | 'surface' | 'biome' | 'gathering') {
        Connector.sendMessage(new GMLoadWorldMapImageMsg(worldId, mapType))
    },

    consumeWorldMapImage(image: GMWorldMapImageData) {
        this.worldMapImage.value = image
    },

    consumeWorldBiomeTreesChanged(change: GMWorldBiomeTreesChangedData) {
        this.worldBiomeTreesChanged.value = change
    },

    saveWorldMapHeightChanges(worldId: number, changes: Array<{x: number, z: number, height: number}>) {
        Connector.sendMessage(new GMSaveWorldMapHeightChangesMsg(worldId, changes))
    },

    saveWorldMapTerrainChanges(worldId: number, changes: GMWorldMapTerrainChange[]) {
        Connector.sendMessage(new GMSaveWorldMapTerrainChangesMsg(worldId, changes))
    },

    saveWorldMapSurfaceChanges(worldId: number, changes: Array<{x: number, z: number, surface: 'SNOW' | 'STONE_PATH' | 'BEIGE_STONE_PATH' | 'NONE'}>) {
        Connector.sendMessage(new GMSaveWorldMapSurfaceChangesMsg(worldId, changes))
    },

    generateBiome(worldId: number, preset: 'NORTH_WOOD' | 'NORTH_WOOD_SHRUBS', density: number, rows: number[][]) {
        Connector.sendMessage(new GMGenerateBiomeMsg(worldId, 'GENERATE', preset, density, rows))
    },

    deforestBiome(worldId: number, rows: number[][]) {
        Connector.sendMessage(new GMGenerateBiomeMsg(worldId, 'DEFOREST', 'NORTH_WOOD', 1, rows))
    },

    loadItemCodebook() {
        Connector.sendMessage(new GMLoadItemCodebookMsg())
    },

    consumeItemCodebook(items: GMItemCodebookItem[]) {
        this.itemCodebook.value = items
    },

    createItem(type: string, codebookId: number, quantity: number | null, quality: number | null) {
        Connector.sendMessage(new GMCreateItemMsg(type, codebookId, quantity, quality))
    },
}
