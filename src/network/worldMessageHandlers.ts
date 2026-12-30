import {ActivityLogManager} from '@/data/activityLogManager'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { TreeManager } from '@/babylon/world/treeManager'
import type { TreeData } from '@/babylon/world/treeManager'
import { WorldDataManager } from '@/data/worldDataManager'
import { MiniMap } from '@/utils/minimap'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { Renderer } from '@/babylon/scene/renderer'
import { Lights } from '@/babylon/scene/lights'
import { WorldAreaManager } from '@/data/worldAreaManager'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { TerrainManager } from '@/babylon/world/terrainManager'
import { WeatherManager } from '@/babylon/world/weather/weatherManager'
import { StepMarksRenderer } from '@/babylon/world/stepMarksRenderer'
import { GMSpawns } from '@/gm/GmSpawns'
import { MyPlayer } from '@/data/myPlayer'
import { FightSplatsRenderer } from '@/babylon/world/fightSplatsRenderer'
import { GameManager } from '@/GameManager'
import { CharacterManager } from '@/babylon/character/characterManager'
import { WorldMapDataMessage } from '@/network/messageIfs'
import { GroundItemsManager } from '@/babylon/world/groundItemsManager'
import { OnScreenMessageManager } from '@/gui/onScreenMessageManager'
import type { GroundCoverChange, StoneObstacleMove, WorldAreasData } from '@/network/messageIfs'
import { NpcManager } from '@/babylon/npc/npcManager'
import {GMManager} from '@/gm/GM'
import {BuildingManager} from '@/babylon/world/buildings/buildingManager'
import { CharacterActions } from '@/data/actions/characterActions'
import { FoggyAreaManager } from '@/babylon/world/foggyAreaManager'
import { GMFoggyAreas } from '@/gm/GmFoggyAreas'
import { EquipmentDecorationsManager } from '@/babylon/world/equipmentDecorationsManager'
import { ViewportManager } from '@/utils/viewport'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import type { WorldMapChangeData } from '@game/world/mapData'

type WorldChunkVisibilityData = {
    terrainBounds?: {x: number, z: number, size: number}
    trees: Array<{x: number, z: number}>
    statics: Array<{x: number, z: number}>
    buildings?: Array<{x: number, z: number, width?: number, depth?: number}>
    equipmentDecorations?: Array<{x: number, z: number}>
}

function refreshBuildingScenery() {
    EquipmentDecorationsManager.recountYPositions()
    WorldRenderer.renderWorld()
}

export const worldMessageHandlers = {
    processWorldData(data: WorldMapDataMessage) {
        const worldChanged = MyPlayer.worldId !== data.id
        if (worldChanged) {
            if (!GameManager.started || !MyPlayer.myChar) MyPlayer.stopMovementForTeleport()
            if (MyPlayer.activeAction?.name !== CharacterActions.HEAL.name) {
                MyPlayer.setAction(null)
            }
        }
        const environmentType = data.environment?.type
        if (worldChanged) {
            // Dispose the previous world's entities while they still use their
            // original environment. Otherwise they are dirtied for the new
            // light layout immediately before disposal, which can leave stale
            // mobile WebGL/shadow resources behind.
            this.clearWorldForTransition()
        }
        const indoor = environmentType === 'indoor'
        if (GMManager.indoorTerrain.value !== indoor) {
            GMManager.indoorTerrain.value = indoor
            GMManager.selectedTerrain.value = 0
            GMManager.terrainEditMode.value = 'terrain'
        }
        MiniMap.setEnvironmentType(environmentType)
        if ((worldChanged && indoor) || Renderer.environmentType !== (indoor ? 'indoor' : 'outdoor')) {
            Renderer.setWorldEnvironmentType(environmentType, data.environment?.category)
        }
        Lights.synchronizeDayNightCycle(data.dayNightCycle)
        WeatherManager.setEnabled(environmentType !== 'indoor')
        if (worldChanged) {
            WorldDataManager.replaceWorldData(data.id, data.size, indoor)
            WorldDataManager.prepareTerrainRenderData(data.id, environmentType !== 'indoor')
            TerrainManager.setSeaWaterLevel(data.seaWaterLevel ?? null)
        }
        if (worldChanged && MyPlayer.myChar && MyPlayer.worldName) {
            ActivityLogManager.worldChanged(MyPlayer.worldName, data.name)
        }
        MyPlayer.worldId = data.id
        MyPlayer.worldName = data.name
        if (data.terrainSceneryTiles) {
            const world = WorldDataManager.worldDataMap.get(data.id)!
            world.terrainSceneryTiles = new Set(data.terrainSceneryTiles)
            world.terrainSceneryRevision++
        }
        if (data.noGrassTiles) {
            WorldDataManager.worldDataMap.get(data.id)!.noGrassTiles = new Set(data.noGrassTiles)
        }
        if (data.noStoneTiles) {
            WorldDataManager.worldDataMap.get(data.id)!.noStoneTiles = new Set(data.noStoneTiles)
        }
        if (data.forcedGrassTiles) {
            WorldDataManager.worldDataMap.get(data.id)!.forcedGrassTiles = new Map(data.forcedGrassTiles)
        }
        if (worldChanged || data.areas) {
            WorldAreaManager.setWorld(data.id, data.areas ?? [], data.areasRevision ?? 0, data.name, data.environment)
            if (indoor) WorldDataManager.worldDataMap.get(data.id)?.configureCavernRandomization(data.environment?.cavernRandomization,
                WorldAreaManager.index.areas)
        }
        FoggyAreaManager.setAreas(data.foggyAreas ?? [])
        if (data.mapChunk) {
            WorldDataManager.consumeMapChunk(data.mapChunk)
            if (data.completeTerrain) {
                WorldDataManager.worldDataMap.get(data.id)!.allChunksLoaded = true
            }
            MiniMap.redrawMapChunk(data.mapChunk, data.completeTerrain ?? false)
            // A teleport can deliver entity chunk data before its terrain
            // chunk. Re-anchor objects that may have been created from the
            // placeholder height map, then rebuild the now-loaded area.
            TreeManager.recountYPositions()
            StaticsManager.resolveStackedStaticPositions()
            BuildingManager.recountYPositions()
            EquipmentDecorationsManager.recountYPositions()
            if (MyPlayer.myChar != null && WorldRenderer.block1 != null && (!indoor || !MyPlayer.worldTransitionPending)) {
                WorldRenderer.renderWorld()
            }
        }
    },

    processWorldAreasChanged(data: WorldAreasData) {
        const previousRevision = WorldAreaManager.revision
        WorldAreaManager.receive(data)
        if (data.error || data.worldId !== MyPlayer.worldId || data.worldId !== WorldAreaManager.worldId || !Lights.indoor
            || data.revision < previousRevision || (data.revision === previousRevision && !data.cavernRandomization)) return
        const world = WorldDataManager.worldDataMap.get(data.worldId)
        if (world?.configureCavernRandomization(data.cavernRandomization ?? world.cavernLevels, WorldAreaManager.index.areas)
            && MyPlayer.myChar && !MyPlayer.worldTransitionPending && WorldRenderer.block1) WorldRenderer.renderWorld()
    },

    processGroundCoverChange(data: GroundCoverChange) {
        if ('error' in data) {
            OnScreenMessageManager.addMessage('Could not save the ground cover edit.', 'ERROR')
            return
        }
        const world = WorldDataManager.worldDataMap.get(data.worldId)
        if (!world) return
        if ('stonesExcluded' in data) {
            const tiles = new Set(world.noStoneTiles)
            if (data.stonesExcluded) tiles.add(data.tile)
            else tiles.delete(data.tile)
            world.noStoneTiles = tiles
            if (data.worldId === MyPlayer.worldId && MyPlayer.myChar && !MyPlayer.worldTransitionPending && WorldRenderer.block1) {
                WorldRenderer.renderWorld()
            }
            return
        }
        if (data.excluded) world.noGrassTiles.add(data.tile)
        else world.noGrassTiles.delete(data.tile)
        if (data.level) world.forcedGrassTiles.set(data.tile, data.level)
        else world.forcedGrassTiles.delete(data.tile)
        if (data.worldId !== MyPlayer.worldId) return
        TerrainManager.refreshGrassOverrides(data.tile)
        WorldRenderer.refreshGroundCoverMarkers()
    },

    processWorldChunkData(data, render = true) {
        let staticsChanged = false
        data.a.forEach(chunk => {
            if (chunk.terrainBounds) {
                WorldDataManager.worldDataMap.get(MyPlayer.worldId)?.updateTerrainSceneryChunk(chunk.terrainBounds, true)
            }
            TreeManager.consumeTrees(chunk.trees)
            StaticsManager.consumeObjects(chunk.statics, false)
            staticsChanged ||= chunk.statics.length > 0
            BuildingManager.consumeBuildings(chunk.buildings ?? [])
            EquipmentDecorationsManager.consume(chunk.equipmentDecorations ?? [])
            FightSplatsRenderer.consumeSplats(chunk.splats)
        })
        data.r.forEach(chunk => {
            if (chunk.terrainBounds) {
                WorldDataManager.worldDataMap.get(MyPlayer.worldId)?.updateTerrainSceneryChunk(chunk.terrainBounds, false)
            }
            TreeManager.removeTrees(chunk.trees)
            StaticsManager.removeObjects(chunk.statics, false)
            staticsChanged ||= chunk.statics.length > 0
            BuildingManager.removeBuildings(chunk.buildings ?? [])
            EquipmentDecorationsManager.removeMany((chunk.equipmentDecorations ?? []).map((item) => item.id))
            FightSplatsRenderer.removeSplats(chunk.splats)
        })
        if (staticsChanged) {
            StaticsManager.resolveStackedStaticPositions()
            StaticFireParticleManager.flush()
        }
        // WorldRenderer may already have recorded the teleport destination
        // before this asynchronous entity payload arrived, so movement alone
        // will not necessarily trigger another rebuild.
        if (render && MyPlayer.myChar != null && WorldRenderer.block1 != null) {
            const rebuild = WorldRenderer.lastPos == null || !ViewportManager.viewPortInitialized
                || data.a.some((chunk: WorldChunkVisibilityData) => this.chunkAffectsVisibleWorld(chunk))
                || data.r.some((chunk: WorldChunkVisibilityData) => this.chunkAffectsVisibleWorld(chunk))
            if (rebuild) {
                if (GameManager.started && !MyPlayer.worldTransitionPending) WorldRenderer.requestStreamingRender()
                else if (!Lights.indoor || !GameManager.started) WorldRenderer.renderWorld()
            } else if (staticsChanged) {
                // Static lights can reach beyond the visual footprint. Keep
                // their visibility current without rebuilding geometry.
                StaticsManager.updateVisibleObjects()
            }
        }
    },

    chunkAffectsVisibleWorld(chunk: WorldChunkVisibilityData) {
        // Check a conservative bounding rectangle, including the position of
        // the last geometry rebuild and a reserve for snow/connected statics.
        const pos = MyPlayer.myChar.pos
        const last = WorldRenderer.lastPos
        const reserve = 8 + (last ? Math.max(Math.abs(pos.x - last.x), Math.abs(pos.z - last.z)) : 0)
        const near = (point: {x: number, z: number}, extra = 0) =>
            ViewportManager.isPointNearVisibleBounds(point.x, point.z, reserve + extra)
        return chunk.trees.some(point => near(point))
            || chunk.statics.some(point => near(point))
            || (chunk.buildings ?? []).some(building => near(building, Math.max(building.width ?? 5, building.depth ?? 5)))
            || (chunk.equipmentDecorations ?? []).some(point => near(point))
    },

    processAddTree(data: TreeData) {
        if (TreeManager.addTree(data)) WorldRenderer.renderWorld()
    },

    processRemoveTree(data) {
        TreeManager.removeTreeAt(data.x, data.z)
        WorldRenderer.renderWorld()
    },

    processStoneObstacleMoved(data: StoneObstacleMove) {
        if (data.worldId === MyPlayer.worldId) StaticsManager.moveStoneObstacle(data)
    },

    processAddStaticObject(data: Parameters<typeof StaticsManager.addObject>[0]) {
        const object = StaticsManager.addObject(data, false)
        if (object) GMManager.consumePlacedWallObject(object)
    },

    processRemoveStaticObject(data) {
        if (Array.isArray(data.objects)) {
            StaticsManager.removeObjects(data.objects, false)
        } else {
            StaticsManager.removeObjectAt(data.x, data.z, undefined, false)
        }
    },

    processAddBuilding(data) {
        BuildingManager.addBuilding(data)
        refreshBuildingScenery()
    },

    processRemoveBuilding(data) {
        BuildingManager.removeBuilding(data.id)
        refreshBuildingScenery()
    },

    processBuildingDoorState(data) {
        BuildingManager.setDoorOpen(data.id, data.open === true)
    },

    processBiomeChanged(data) {
        TreeManager.removeTrees(data.removedTrees ?? [])
        TreeManager.consumeTrees(data.addedTrees ?? [])
        StaticsManager.removeObjects(data.removedShrubs ?? [])
        StaticsManager.consumeObjects(data.addedShrubs ?? [])
        WorldRenderer.renderWorld()
    },

    processWorldChangedData(data: WorldMapChangeData) {
        WorldDataManager.consumeMapUpdate(data.worldId, data.changes, data.cavernTerrainVariant)
        MiniMap.redrawMapChanges(data.worldId, data.changes)
        EquipmentDecorationsManager.recountYPositions()
    },

    processAddEquipmentDecoration(data) {
        EquipmentDecorationsManager.add(data)
    },

    processRemoveEquipmentDecorations(data) {
        EquipmentDecorationsManager.removeMany(data.ids ?? [])
    },

    clearWorldForTransition() {
        if (!MyPlayer.myChar) {
            return
        }
        CharacterManager.clearWorld()
        MonsterManager.clearWorld()
        NpcManager.clearWorld()
        TreeManager.clearWorld()
        GMManager.editingTree.value = null
        GMManager.clearStaticSelection()
        GMManager.closeDeleteConfirmation()
        StaticsManager.clearWorld()
        BuildingManager.clearWorld()
        EquipmentDecorationsManager.clearWorld()
        GroundItemsManager.clearWorld()
        FightSplatsRenderer.clearWorld()
        StepMarksRenderer.clearWorld()
        FoggyAreaManager.clearWorld()
        GMSpawns.removeAllMarkers()
        GMFoggyAreas.removeMarkers()
        WorldRenderer.hideGroundCoverMarkers()
        Lights.pruneDisposedMeshReferences()
    },

    processFoggyAreaChanged(data) {
        if (data.worldId !== MyPlayer.worldId) return
        FoggyAreaManager.applyChange(data.area, data.deleted === true)
        if (GMManager.gmPanelVisible.value && GMManager.tab === 'fog_edit') GMFoggyAreas.renderMarkers()
    },
}
