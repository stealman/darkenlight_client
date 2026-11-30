import { Connector } from '@/network/connector'
import { GMEditGrass } from '@/network/messages'
import { GMFastModeMsg, GMNoAggroMsg, GMBotAction, GMBuildingChange, GMCreateItemMsg, GMDayNightCycleMsg, GMEquipmentDecorationChange, GMForceSaveDataMsg, GMGenerateBiomeMsg, GMLoadItemCodebookMsg, GMLoadWorldMapImageMsg, GMLoadWorldSettingsMsg, GMLoadWorldsMsg, GMNpcAction, GMSaveMapDataMsg, GMSaveWorldMapHeightChangesMsg, GMSaveWorldMapSurfaceChangesMsg, GMSaveWorldMapTerrainChangesMsg, GMSaveWorldSettingsMsg, GMStaticDeleteInfoRequest, GMStaticObjectChange, GMTeleportMsg, GMTerrainChange } from '@/network/messages'
import { GMBotStatusData, GMExistingBotsData, GMItemCodebookItem, GMStaticDeleteInfoData, GMWorldBiomeTreesChangedData, GMWorldMapImageData, GMWorldSettingsData, GMWorldsData } from '@/network/messageIfs'
import { WorldAreaPreview } from '@/gm/worldAreaPreview'
import { GMSceneManager } from '@/babylon/gm/GmSceneManager'
import { WorldDataManager } from '@/data/worldDataManager'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { WATER_BLOCK_TYPE } from '@/babylon/world/terrainRoofShape'
import { CAVERN_FLOOR, isCavernGap } from '@game/world/cavernTerrain'
import { TerrainEnum1 } from '@/babylon/materials'
import { defaultTreeFoliage, isTreeSize, treeFoliageOptions, type TreeFoliage } from '@game/world/treeAppearance'
import { DEFAULT_CEMETERY_FENCE_CORNER, isCemeteryFenceCorner } from '@game/world/statics/cemeteryFence'
import { DEFAULT_WALKABLE_BLOCK_WIDTH, normalizeWalkableBlockWidth } from '@game/world/statics/walkableBlock'
import { computed, ref, shallowRef, watch } from 'vue'
import { Vector3 } from '@babylonjs/core'
import type { Ray } from '@babylonjs/core'
import { BUILDING_WEAR_DEFAULTS, normalizeBuildingAppearance, SHELTER_SHAPE_DEFAULTS } from '@game/world/buildings/buildingAppearance'
import type { BuildingAppearance } from '@game/world/buildings/buildingAppearance'
import { Utils } from '@/utils/utils'
import { GMSpawns } from '@/gm/GmSpawns'
import { Renderer } from '@/babylon/scene/renderer'
import { OnScreenMessageManager } from '@/gui/onScreenMessageManager'
import { NpcManager } from '@/babylon/npc/npcManager'
import { TargetingManager } from '@/gui/targettingManager'
import { MyPlayer } from '@/data/myPlayer'
import { DEFAULT_STONE_WALL_PRECISION, DEFAULT_STONE_WALL_WIDTH, StaticObjectsCodebook } from '@/babylon/world/statics/staticsCodebook'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { TreeManager } from '@/babylon/world/treeManager'
import type { StaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import type { BuildingData } from '@/babylon/world/buildings/buildingManager'
import { GMFoggyAreas } from '@/gm/GmFoggyAreas'
import { EquipmentDecorationsManager } from '@/babylon/world/equipmentDecorationsManager'
import type { EquipmentDecorationData } from '@/babylon/world/equipmentDecorationsManager'

/**
 * Main GM tabs
 *
 * OVERVIEW
 * TERRAIN_EDIT
 */
export const GmTabs = {
    OVERVIEW: 'overview',
    WORLDS: 'worlds',
    TERRAIN_EDIT: 'terrain_edit',
    BIOME_EDIT: 'biome_edit',
    WALLS_AND_FENCES_EDIT: 'walls_and_fences_edit',
    STATICS_EDIT: 'statics_edit',
    EQUIPMENT_DECORATIONS_EDIT: 'equipment_decorations_edit',
    BUILDINGS_EDIT: 'buildings_edit',
    SPAWNS_EDIT: 'spawns_edit',
    NPCS_EDIT: 'npcs_edit',
    BOTS_EDIT: 'bots_edit',
    FOG_EDIT: 'fog_edit'
}

export const VOID_TERRAIN_SELECTION = 102
export const STONE_PATH_TERRAIN_SELECTION = 103
export const BEIGE_STONE_PATH_TERRAIN_SELECTION = 104
export const WALL_TORCH_STATIC_ID = 261
export const TORCH_STAND_STATIC_ID = 262
export const LANTERN_STAND_STATIC_ID = 263
export const STONE_ENTRANCE_STATIC_ID = 281
export const FIREPLACE_SMALL_STATIC_ID = 241
export const FIREPLACE_LARGE_STATIC_ID = 242
export const CEMETERY_EMBER_BOWL_STATIC_ID = 337
export const PALISADE_WALL_2_STATIC_ID = 203
export const PALISADE_SMALL_STATIC_ID = 204
export const PALISADE_SPIKED_STATIC_ID = 205
export const WALKABLE_BLOCK_STATIC_ID = 206
export const CAMP_FENCE_STATIC_ID = 207
export const CEMETERY_IRON_FENCE_STATIC_ID = 208
export const STONE_WALL_STATIC_ID = 210
export const CAMP_BENCH_STATIC_ID = 301
export const PLANK_PILE_STATIC_ID = 302
export const LOG_PILE_STATIC_ID = 303
export const SUPPLY_CRATE_STATIC_ID = 304
export const CAMP_BARREL_STATIC_ID = 305
export const STUMP_WITH_AXE_STATIC_ID = 307
export const WATER_TROUGH_1X1_STATIC_ID = 308
export const WATER_TROUGH_2X1_STATIC_ID = 309
export const STONE_WELL_STATIC_ID = 310
export const STONE_FRAME_GRAVE_STATIC_ID = 329
export const CEMETERY_STATIC_IDS = new Set([321, 322, 323, 324, STONE_FRAME_GRAVE_STATIC_ID, 333, 334])

const WALL_FENCE_STATIC_IDS = new Set([201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 221, 222])
const GENERAL_STATIC_IDS = new Set([404, 241, 242, 261, 262, 263, 281, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, ...CEMETERY_STATIC_IDS, 335, 336, 337])
const LIGHT_SOURCE_STATIC_IDS = new Set([FIREPLACE_SMALL_STATIC_ID, FIREPLACE_LARGE_STATIC_ID, WALL_TORCH_STATIC_ID, TORCH_STAND_STATIC_ID, LANTERN_STAND_STATIC_ID, STONE_ENTRANCE_STATIC_ID, CEMETERY_EMBER_BOWL_STATIC_ID])
const SELECTION_PREVIEW_INTERVAL_MS = 50

const stoneWallAttributes = ['precision', 'damage', 'height', 'width'] as const
type StoneWallAttribute = typeof stoneWallAttributes[number]
type StoneWallBounds = {
    orientation: 'X' | 'Z' | '–'
    ranges: Record<StoneWallAttribute, {min: number, max: number}>
}

export const stoneWallAttributeValues = {
    precision: Array.from({length: 10}, (_, index) => index + 1),
    damage: Array.from({length: 11}, (_, index) => index),
    height: Array.from({length: 8}, (_, index) => (index + 1) / 4),
    width: Array.from({length: 9}, (_, index) => (index + 2) / 10),
}

export function validStoneWallBounds(bounds: StoneWallBounds) {
    return stoneWallAttributes.every(attribute => {
        const {min, max} = bounds.ranges[attribute]
        const values = stoneWallAttributeValues[attribute]
        return min <= max && values.includes(min) && values.includes(max)
    })
}

const rectangularFootprint = (sizeX: number, sizeZ: number) => {
    const offsets: Array<{x: number, z: number}> = []
    for (let x = 0; x < sizeX; x++) {
        for (let z = 0; z < sizeZ; z++) offsets.push({x, z})
    }
    return offsets
}

const buildingFootprint = (type: number, facing: string, width: number, depth: number) => {
    if (type === 2) return rectangularFootprint(Math.max(2, width), Math.max(2, depth))
    if (type === 3) return rectangularFootprint(4, 4)
    if (type === 4) return rectangularFootprint(facing === '+X' || facing === '-X' ? 3 : 4,
        facing === '+X' || facing === '-X' ? 4 : 3)
    const houseWidth = facing === '+X' || facing === '-X' ? 3 : 5
    const houseDepth = facing === '+X' || facing === '-X' ? 5 : 3
    const offsets = rectangularFootprint(houseWidth, houseDepth)
    for (const localX of [1, 2, 3]) {
        if (facing === '+X') offsets.push({x: 3, z: 4 - localX})
        else if (facing === '-Z') offsets.push({x: 4 - localX, z: -1})
        else if (facing === '-X') offsets.push({x: -1, z: localX})
        else offsets.push({x: localX, z: 3})
    }
    return offsets
}

export const GMManager = {
    gmPanelVisible: ref(false),
    terrainHasUnsavedChanges: ref(false),
    pendingTerrainNavigation: ref<(() => void) | null>(null),

    deferTerrainNavigation(action: () => void): boolean {
        if (this.tab !== GmTabs.TERRAIN_EDIT || !this.terrainHasUnsavedChanges.value) return false
        this.pendingTerrainNavigation.value = action
        return true
    },

    cancelTerrainNavigation() {
        this.pendingTerrainNavigation.value = null
    },

    saveTerrainAndContinue() {
        const action = this.pendingTerrainNavigation.value
        this.saveMapData()
        this.pendingTerrainNavigation.value = null
        action?.()
    },
    fastMode: ref(false),

    setFastMode(enabled: boolean) {
        if (MyPlayer.myChar?.className !== 'GM') return
        this.fastMode.value = enabled
        Connector.sendMessage(new GMFastModeMsg({enabled}))
    },
    blockTerrain: ref(false),
    indoorTerrain: ref(false),

    setBlockTerrain(enabled: boolean) {
        if (MyPlayer.myChar?.className !== 'GM' || this.blockTerrain.value === enabled) return
        this.blockTerrain.value = enabled
        WorldRenderer.renderWorld()
    },
    noAggro: ref(false),

    setNoAggro(enabled: boolean) {
        this.noAggro.value = enabled
        Connector.sendMessage(new GMNoAggroMsg(enabled))
    },

    restoreNoAggro(enabled: boolean = true) {
        this.noAggro.value = MyPlayer.myChar?.className === 'GM' && enabled
    },
    consumePointerMoveEvents: false,
    consumeLeftClickEvents: false,
    consumeMiddleClickEvents: false,

    affectedSize: ref(1),
    shiftKeyPressed: ref(false),
    selectedTerrain: ref (0),
    terrainEditMode: ref('terrain'),
    selectedMinable: ref('M1'),
    selectedTree: ref (0),
    grassTool: ref<'exclude' | 'force' | null>(null),
    treeLevel: ref(1),
    editingTree: ref<{x: number, z: number} | null>(null),
    treeSize: ref<number | ''>(''),
    treeFoliage: ref<TreeFoliage | null>(null),
    selectedShrub: ref (0),

    selectedWallFence: ref (0),
    palisadeOrientation: ref('Z'),
    campFenceDamaged: ref(false),
    cemeteryFenceIsCorner: ref(false),
    stoneWallPrecision: ref(DEFAULT_STONE_WALL_PRECISION),
    stoneWallDamage: ref(1),
    stoneWallHeight: ref(1),
    stoneWallWidth: ref(DEFAULT_STONE_WALL_WIDTH),
    spikedPalisadeFacing: ref('+Z'),
    walkableBlockHeight: ref(1),
    walkableBlockWidthX: ref(DEFAULT_WALKABLE_BLOCK_WIDTH),
    walkableBlockWidthZ: ref(DEFAULT_WALKABLE_BLOCK_WIDTH),
    walkableBlockMaterial: ref('WOOD'),
    selectedStatic: ref (0),
    equipmentDecorationAction: ref<'ADD' | 'EDIT' | 'REMOVE_ON_TILE'>('ADD'),
    equipmentDecorationCategory: ref<'WEAPON' | 'ARMOR'>('WEAPON'),
    equipmentDecorationCodebookId: ref(0),
    equipmentDecorationOffset: ref({x: 0, y: 0, z: 0}),
    equipmentDecorationRotation: ref({x: 0, y: 0, z: 0}),
    equipmentDecorationDraftTile: ref<{x: number, z: number} | null>(null),
    equipmentDecorationEditing: ref<EquipmentDecorationData | null>(null),
    selectedBuildingType: ref(0),
    buildingFacing: ref('+Z'),
    buildingWidth: ref(2),
    buildingDepth: ref(2),
    shedHighSide: ref('+Z'),
    shedSideFills: ref({'+X': '', '-X': '', '+Z': '', '-Z': ''} as Record<string, string>),
    buildingAppearance: ref<BuildingAppearance>({}),
    movingBuilding: ref(false),
    campObjectFacing: ref('+Z'),
    graveSlabDisplaced: ref(false),
    logPileLength: ref(1),
    torchFacing: ref('-Z'),
    torchMountHeight: ref(2),
    lightIntensity: ref(5),
    lightRange: ref(5),
    signCount: ref(4),
    signDirections: ref(['+X', '-X', '+Z', '-Z']),
    signTexts: ref(['', '', '', '']),
    entranceFacing: ref('+Z'),
    entranceDestinationWorld: ref(0),
    entranceDestinationX: ref(99),
    entranceDestinationZ: ref(80),
    selectedNpcName: ref(''),
    selectedNpcType: ref<'common' | 'guard'>('common'),
    selectedNpc: ref<any | null>(null),
    npcDetailsDialogOpenRequested: ref(false),
    selectedBot: ref<any | null>(null),
    botDetailsDialogOpenRequested: ref(false),
    botStatuses: ref([] as GMBotStatusData[]),
    botStatusesUpdatedAt: ref(0),
    teleportWorlds: ref([] as Array<{id: number, name: string}>),
    onlineCharacters: ref([] as Array<{id: number, name: string, worldId: number}>),
    worldSettings: ref<GMWorldSettingsData | null>(null),
    worldMapImage: ref<GMWorldMapImageData | null>(null),
    worldBiomeTreesChanged: ref<GMWorldBiomeTreesChangedData | null>(null),
    itemCodebook: ref([] as GMItemCodebookItem[]),
    selectedTeleportWorld: ref(0),
    deleteConfirmationVisible: ref(false),
    deleteConfirmationTitle: ref(''),
    deleteConfirmationMessage: ref(''),
    pendingDelete: null as ({type: 'STATIC', x: number, z: number, staticType?: number}
        | {type: 'BUILDING', id: number}) | null,
    editingStatic: shallowRef<StaticObject | null>(null),
    selectedStoneWallTiles: shallowRef<Array<{x: number, z: number}>>([]),
    staticHoverActive: false,
    nextSelectionPreviewTime: 0,
    editingBuilding: ref<BuildingData | null>(null),

    tab: GmTabs.OVERVIEW,

    onEscape() {
        if (Connector.localGameMode === 'play') {
            this.toggleGmPanel()
        } else if (this.editingStatic.value) {
            this.clearStaticSelection()
        } else if (this.editingBuilding.value) {
            if (this.movingBuilding.value) this.movingBuilding.value = false
            else this.cancelBuildingEdit()
        } else if (this.equipmentDecorationDraftTile.value || this.equipmentDecorationEditing.value) {
            this.cancelEquipmentDecorationDraft()
        } else if (GMSpawns.selectedSpawn.value) {
            const spawn = GMSpawns.selectedSpawn.value
            if (spawn.markerMesh) spawn.markerMesh.position.y = spawn.origYPos
            GMSpawns.selectedSpawn.value = null
            GMSpawns.selectedSpawnAction.value = ''
        } else if (GMFoggyAreas.selectedArea.value) {
            GMFoggyAreas.cancel()
        } else if (this.selectedNpc.value) {
            this.cancelSelectedNpc()
        } else if (this.selectedBot.value) {
            this.cancelSelectedBot()
        } else if (this.editingTree.value) {
            this.editingTree.value = null
        } else {
            this.toggleGmPanel()
        }
    },

    toggleGmPanel() {
        if (MyPlayer.myChar?.className !== 'GM') return
        if (Connector.localGameMode === 'play') {
            this.tab = GmTabs.OVERVIEW
            this.consumePointerMoveEvents = false
            this.consumeLeftClickEvents = false
            this.consumeMiddleClickEvents = false
            this.gmPanelVisible.value = !this.gmPanelVisible.value
            return
        }
        if (this.gmPanelVisible.value && this.deferTerrainNavigation(() => this.toggleGmPanel())) return
        if (this.gmPanelVisible.value) {
            WorldAreaPreview.clear()
            this.cancelEquipmentDecorationDraft()
            this.consumePointerMoveEvents = false
            this.consumeLeftClickEvents = false
            this.consumeMiddleClickEvents = false
            GMSceneManager.hoverBlockMarker?.setEnabled(false)
            GMSceneManager.spawnMarker?.setEnabled(false)
            GMSpawns.removeAllMarkers()
            GMFoggyAreas.removeMarkers()
            this.clearStaticSelection()
            this.staticHoverActive = false
            StaticsManager.updateSelectionPreview(false, 0, 0, 0)
            TreeManager.updateDeletePreview(false, 0, 0, 0)
            BuildingManager.updateSelectionPreview(false, 0, 0, 0)
            this.closeDeleteConfirmation()
            this.cancelBuildingEdit()
        }
        GMSceneManager.initialize(Renderer.scene)
        this.gmPanelVisible.value = !this.gmPanelVisible.value
        if (this.gmPanelVisible.value) {
            this.loadTeleportWorlds()
        }
    },

    onLeftClickEvent(extendSelection = false) {
        if (this.pendingTerrainNavigation.value) return
        if (this.tab === GmTabs.TERRAIN_EDIT) {
            const data = []
            const markerPos = new Vector3(GMSceneManager.hoverBlockMarker!.position.x, 0, GMSceneManager.hoverBlockMarker!.position.z)
            const halfSize = Math.floor(this.affectedSize.value / 2)
            const lowestHeight = this.getLowestAffectedBlockHeight(markerPos, this.affectedSize.value)
            const highestHeight = this.getHighestAffectedBlockHeight(markerPos, this.affectedSize.value)
            const sanitizedMinable = this.getSanitizedMinableValue()
            for (let offsetX = -halfSize; offsetX <= halfSize; offsetX++) {
                for (let offsetZ = -halfSize; offsetZ <= halfSize; offsetZ++) {
                    const block = WorldDataManager.getBlockMap()[markerPos.x + offsetX]?.[markerPos.z + offsetZ]
                    if (!block) continue
                    let height = block.height
                    let type = block.type
                    let snowed = block.snowed
                    let stonePath = block.stonePath
                    let beigeStonePath = block.beigeStonePath
                    let minable = block.getMinableValue()

                    if (this.terrainEditMode.value === 'minable') {
                        minable = sanitizedMinable
                    } else if (this.selectedTerrain.value === 0) {

                        // For elevation UP, only elevate blocks with lowest height
                        if (!this.shiftKeyPressed.value) {
                            if (block.height === lowestHeight) {
                                height += 1
                            }
                        } else {
                            // For elevation DOWN, only lower blocks with highest height
                            if (block.height === highestHeight) {
                                height -= 1
                            }
                        }
                    } else {
                        // Terrain type change
                        if (this.selectedTerrain.value == 100) {
                            snowed = true
                            stonePath = false
                            beigeStonePath = false
                        } else if (this.selectedTerrain.value == 101) {
                            snowed = false
                            stonePath = false
                            beigeStonePath = false
                        } else if (this.selectedTerrain.value === STONE_PATH_TERRAIN_SELECTION) {
                            snowed = false
                            stonePath = true
                            beigeStonePath = false
                        } else if (this.selectedTerrain.value === BEIGE_STONE_PATH_TERRAIN_SELECTION) {
                            snowed = false
                            stonePath = false
                            beigeStonePath = true
                        } else {
                            type = this.selectedTerrain.value === VOID_TERRAIN_SELECTION ? 0 : this.selectedTerrain.value
                            if (this.indoorTerrain.value) {
                                if (type === CAVERN_FLOOR && isCavernGap(block.type) && block.height === 0) {
                                    const x = markerPos.x + offsetX, z = markerPos.z + offsetZ
                                    const map = WorldDataManager.getBlockMap()
                                    const neighbors = [map[x - 1]?.[z], map[x + 1]?.[z], map[x]?.[z - 1], map[x]?.[z + 1]]
                                    height = neighbors.find(tile => tile && !isCavernGap(tile.type))?.height ?? height
                                }
                                snowed = stonePath = beigeStonePath = false
                                minable = null
                            }
                        }
                    }

                    data.push({
                        x: markerPos.x + offsetX,
                        z: markerPos.z + offsetZ,
                        height: height,
                        type: type,
                        snowed: snowed,
                        stonePath: stonePath,
                        beigeStonePath: beigeStonePath,
                        minable: minable
                    })
                }
            }
            Connector.sendMessage(new GMTerrainChange(data))
            this.terrainHasUnsavedChanges.value = true
        }

        if (this.tab === GmTabs.BIOME_EDIT) {
            const markerPos = new Vector3(GMSceneManager.hoverBlockMarker!.position.x, 0, GMSceneManager.hoverBlockMarker!.position.z)
            if (this.grassTool.value) {
                const {x, z} = markerPos
                const block = WorldDataManager.worldDataMap.get(MyPlayer.worldId)?.blockMap[x]?.[z]
                if (Renderer.environmentType !== 'outdoor' || !block || block.type <= 0 || block.type >= WATER_BLOCK_TYPE) return
                const force = this.grassTool.value === 'force'
                if (force && block.type === TerrainEnum1.TERRAIN_ROCK.index) return
                Connector.sendMessage(new GMEditGrass({worldId: MyPlayer.worldId, x, z, mode: force ? 'force' : undefined}))
                return
            }
            const tree = TreeManager.getTreeAt(markerPos.x, markerPos.z)
            this.editingTree.value = null
            if (this.selectedTree.value === -1 && this.selectedShrub.value === -1) {
                this.requestStaticDelete(markerPos.x, markerPos.z)
            } else if (tree) {
                this.treeLevel.value = tree.level ?? 1
                this.treeSize.value = tree.size ?? ''
                this.treeFoliage.value = tree.foliage
                this.editingTree.value = {x: markerPos.x, z: markerPos.z}
            } else if (this.selectedTree.value > 0) {
                if (this.treeSize.value !== '' && !isTreeSize(this.treeSize.value)) return
                const type = this.selectedTree.value
                const treeData = {x: markerPos.x, z: markerPos.z, type, level: this.treeLevel.value, ...this.getTreeAppearance(type)}
                Connector.sendMessage(new GMStaticObjectChange("ADD_TREE", [treeData] ) )

            } else if (this.selectedShrub.value > 0) {
                const shrubData = { x: markerPos.x, z: markerPos.z, type: this.selectedShrub.value }
                Connector.sendMessage(new GMStaticObjectChange("ADD_OBJECT", [shrubData] ) )

            }
        }

        const staticTypes = this.activeStaticTypes
        if (staticTypes) {
            const {x, z} = GMSceneManager.hoverBlockMarker!.position
            if (extendSelection && this.tab === GmTabs.WALLS_AND_FENCES_EDIT) {
                const wall = StaticsManager.getStoneWallAt(x, z)
                if (wall) this.toggleStoneWallSelection(wall)
                return
            }
            const object = this.placingStatic ? undefined : StaticsManager.getObjectsOnTile(x, z, staticTypes)[0]
            if (object) {
                this.beginStaticEdit(object)
            } else if (this.editingStatic.value) {
                this.clearStaticSelection()
            } else {
                const wallsAndFences = this.tab === GmTabs.WALLS_AND_FENCES_EDIT
                const type = wallsAndFences ? this.selectedWallFence.value : this.selectedStatic.value
                if (type > 0) {
                    const data = wallsAndFences ? this.createWallFenceData(x, z, type) : this.createStaticData(x, z, type)
                    Connector.sendMessage(new GMStaticObjectChange('ADD_OBJECT', [data]))
                }
            }
            return
        }

        if (this.tab === GmTabs.EQUIPMENT_DECORATIONS_EDIT) {
            const markerPos = GMSceneManager.hoverBlockMarker!.position
            const action = this.equipmentDecorationAction.value
            if (action === 'ADD') {
                this.beginEquipmentDecorationDraft(Math.round(markerPos.x), Math.round(markerPos.z))
            } else if (action === 'EDIT') {
                this.beginEquipmentDecorationEdit(Math.round(markerPos.x), Math.round(markerPos.z))
            } else {
                Connector.sendMessage(new GMEquipmentDecorationChange(action, {
                    x: Math.round(markerPos.x),
                    z: Math.round(markerPos.z),
                }))
            }
        }

        if (this.tab === GmTabs.SPAWNS_EDIT) {
            const markerPos = new Vector3(GMSceneManager.hoverBlockMarker!.position.x, 0, GMSceneManager.hoverBlockMarker!.position.z)
            GMSpawns.onClick(markerPos.x, markerPos.z)
        }

        if (this.tab === GmTabs.FOG_EDIT) {
            const markerPos = GMSceneManager.hoverBlockMarker!.position
            GMFoggyAreas.onClick(markerPos.x, markerPos.z)
        }

        if (this.tab === GmTabs.NPCS_EDIT) {
            const markerPos = new Vector3(GMSceneManager.hoverBlockMarker!.position.x, 0, GMSceneManager.hoverBlockMarker!.position.z)
            const npc = NpcManager.getNpcOnTile(markerPos.x, markerPos.z)
            if (npc) {
                this.selectNpcForEditing(npc)
                return
            }
            if (this.selectedNpc.value) {
                this.selectedNpc.value = null
                return
            }
            const name = this.selectedNpcName.value.trim() || (this.selectedNpcType.value === 'guard' ? 'Guard' : '')
            if (!name) {
                return
            }
            Connector.sendMessage(new GMNpcAction('CREATE', {
                x: markerPos.x,
                z: markerPos.z,
                name: name,
                type: this.selectedNpcType.value,
                wanderingRange: 0
            }))
        }

        if (this.tab === GmTabs.BOTS_EDIT) {
            const markerPos = GMSceneManager.hoverBlockMarker!.position
            Connector.sendMessage(new GMBotAction('CREATE', {
                x: Math.round(markerPos.x),
                z: Math.round(markerPos.z),
            }))
        }
    },

    deleteSelectedStatic() {
        const object = this.editingStatic.value
        if (!object || this.selectedStoneWallTiles.value.length > 1) return false
        this.requestStaticDelete(object.position.x, object.position.z, object.type)
        return true
    },

    deleteSelectedWallOrFence() {
        const object = this.editingStatic.value
        return this.gmPanelVisible.value && this.tab === GmTabs.WALLS_AND_FENCES_EDIT
            && !!object && WALL_FENCE_STATIC_IDS.has(object.type)
            && !this.deleteConfirmationVisible.value && this.deleteSelectedStatic()
    },

    requestStaticDelete(x: number, z: number, staticType?: number) {
        const isBarrel = staticType === undefined
            ? StaticsManager.getObjectsOnTile(x, z).some((obj) => obj.type === CAMP_BARREL_STATIC_ID)
            : staticType === CAMP_BARREL_STATIC_ID
        if (!isBarrel) {
            this.removeStatic(x, z, staticType)
            this.closeDeleteConfirmation()
            return
        }
        this.deleteConfirmationVisible.value = false
        this.pendingDelete = {type: 'STATIC', x, z, staticType}
        Connector.sendMessage(new GMStaticDeleteInfoRequest(x, z, staticType))
    },

    consumeStaticDeleteInfo(data: GMStaticDeleteInfoData) {
        if (this.pendingDelete?.type !== 'STATIC'
            || this.pendingDelete.x !== data.x || this.pendingDelete.z !== data.z
            || this.pendingDelete.staticType !== data.staticType) return
        if (data.barrelCount === 0) {
            if (data.staticType === undefined) this.removeStatic(data.x, data.z)
            this.closeDeleteConfirmation()
            return
        }
        const itemLabel = data.itemCount === 1 ? 'item' : data.itemCount >= 2 && data.itemCount <= 4 ? 'itemy' : 'itemů'
        this.deleteConfirmationTitle.value = data.barrelCount === 1 ? 'Smazat barel' : 'Smazat barely'
        this.deleteConfirmationMessage.value = data.barrelCount === 1
            ? `Opravdu chcete smazat barel? Obsahuje ${data.itemCount} ${itemLabel}.`
            : `Opravdu chcete smazat ${data.barrelCount} barely? Celkem obsahují ${data.itemCount} ${itemLabel}.`
        this.deleteConfirmationVisible.value = true
    },

    confirmDelete() {
        if (!this.pendingDelete) return
        if (this.pendingDelete.type === 'BUILDING') {
            Connector.sendMessage(new GMBuildingChange('REMOVE', {id: this.pendingDelete.id}))
            if (this.editingBuilding.value?.id === this.pendingDelete.id) this.cancelBuildingEdit()
        } else {
            const {x, z, staticType} = this.pendingDelete
            this.removeStatic(x, z, staticType)
        }
        this.closeDeleteConfirmation()
    },

    removeStatic(x: number, z: number, staticType?: number) {
        Connector.sendMessage(new GMStaticObjectChange('REMOVE_ON_TILE', [{x, z, type: staticType}]))
        const selected = this.editingStatic.value
        if (selected && selected.type === staticType && selected.position.x === x && selected.position.z === z) {
            this.clearStaticSelection()
        }
    },

    closeDeleteConfirmation() {
        this.deleteConfirmationVisible.value = false
        this.pendingDelete = null
    },

    createWallFenceData(x: number, z: number, type: number) {
        const data: {x: number, z: number, type: number, meta?: Record<string, number | string | boolean>} = {x, z, type}
        if (type === PALISADE_WALL_2_STATIC_ID || type === PALISADE_SMALL_STATIC_ID || type === CAMP_FENCE_STATIC_ID
            || type === CEMETERY_IRON_FENCE_STATIC_ID
            || type === STONE_WALL_STATIC_ID) {
            data.meta = {orientation: this.palisadeOrientation.value}
            if (type === CAMP_FENCE_STATIC_ID) data.meta.damaged = this.campFenceDamaged.value
            if (type === CEMETERY_IRON_FENCE_STATIC_ID) {
                data.meta.corner = this.cemeteryFenceIsCorner.value ? DEFAULT_CEMETERY_FENCE_CORNER : ''
            }
            if (type === STONE_WALL_STATIC_ID) {
                data.meta.precision = this.stoneWallPrecision.value
                data.meta.damage = this.stoneWallDamage.value
                data.meta.height = this.stoneWallHeight.value
                data.meta.width = this.stoneWallWidth.value
            }
        } else if (type === PALISADE_SPIKED_STATIC_ID) {
            data.meta = {facing: this.spikedPalisadeFacing.value}
        } else if (type === WALKABLE_BLOCK_STATIC_ID) {
            data.meta = {
                surfaceHeight: this.walkableBlockHeight.value,
                widthX: this.walkableBlockWidthX.value,
                widthZ: this.walkableBlockWidthZ.value,
                material: this.walkableBlockMaterial.value,
            }
        }
        return data
    },

    createStaticData(x: number, z: number, type: number) {
        const data: {x: number, z: number, type: number, meta?: Record<string, number | string | boolean>} = {x, z, type}
        if (type === 404) {
            data.meta = {signCount: this.signCount.value}
            this.signDirections.value.forEach((direction, index) => { data.meta![`sign${index + 1}`] = direction })
            this.signTexts.value.forEach((text, index) => { data.meta![`sign${index + 1}Text`] = text })
            return data
        }
        const lightMetadata = {lightIntensity: this.lightIntensity.value, lightRange: this.lightRange.value}
        if (type === FIREPLACE_SMALL_STATIC_ID || type === FIREPLACE_LARGE_STATIC_ID || type === CEMETERY_EMBER_BOWL_STATIC_ID) {
            data.meta = lightMetadata
        } else if (type === WALL_TORCH_STATIC_ID) {
            data.meta = {facing: this.torchFacing.value, mountHeight: this.torchMountHeight.value, ...lightMetadata}
        } else if (type === TORCH_STAND_STATIC_ID || type === LANTERN_STAND_STATIC_ID) {
            data.meta = {facing: this.torchFacing.value, ...lightMetadata}
        } else if (type === LOG_PILE_STATIC_ID) {
            data.meta = {facing: this.campObjectFacing.value, length: this.logPileLength.value}
        } else if (type === CAMP_BENCH_STATIC_ID || type === PLANK_PILE_STATIC_ID
            || type === SUPPLY_CRATE_STATIC_ID || type === CAMP_BARREL_STATIC_ID
            || type === STUMP_WITH_AXE_STATIC_ID || type === WATER_TROUGH_2X1_STATIC_ID
            || CEMETERY_STATIC_IDS.has(type)) {
            data.meta = {facing: this.campObjectFacing.value}
            if (type === STONE_FRAME_GRAVE_STATIC_ID) data.meta.displaced = this.graveSlabDisplaced.value
        } else if (type === STONE_ENTRANCE_STATIC_ID) {
            data.meta = {
                facing: this.entranceFacing.value,
                destinationWorldId: this.entranceDestinationWorld.value,
                destinationX: this.entranceDestinationX.value,
                destinationZ: this.entranceDestinationZ.value,
                ...lightMetadata,
            }
        }
        return data
    },

    get activeStaticTypes() {
        if (this.tab === GmTabs.WALLS_AND_FENCES_EDIT) return WALL_FENCE_STATIC_IDS
        if (this.tab === GmTabs.STATICS_EDIT) return GENERAL_STATIC_IDS
        return null
    },

    get placingStatic() {
        return this.tab === GmTabs.STATICS_EDIT && this.selectedStatic.value > 0 && !this.editingStatic.value
    },

    applyStoneWallBounds(bounds: StoneWallBounds, mode: 'randomize' | 'keepRatio') {
        const walls = selectedStoneWalls.value
        const current = selectedStoneWallAttributes.value
        if (this.tab !== GmTabs.WALLS_AND_FENCES_EDIT || !current || !validStoneWallBounds(bounds)) return

        const data = walls.map(wall => {
            const {x, z} = wall.position
            const meta: Record<string, number | string> = {}
            for (const attribute of stoneWallAttributes) {
                const values = stoneWallAttributeValues[attribute]
                const min = values.indexOf(bounds.ranges[attribute].min)
                const max = values.indexOf(bounds.ranges[attribute].max)
                const original = current.ranges[attribute]
                const originalIndex = values.indexOf(wall[attribute])
                let index: number
                if (mode === 'randomize') {
                    index = min + Math.floor(Math.random() * (max - min + 1))
                } else if (original.min === original.max) {
                    index = Math.max(min, Math.min(max, originalIndex))
                } else {
                    const originalMin = values.indexOf(original.min)
                    const originalMax = values.indexOf(original.max)
                    index = min + Math.round((originalIndex - originalMin) * (max - min) / (originalMax - originalMin))
                }
                meta[attribute] = values[index]
            }
            if (bounds.orientation !== '–') meta.orientation = bounds.orientation
            return {x, z, type: STONE_WALL_STATIC_ID, meta}
        })
        Connector.sendMessage(new GMStaticObjectChange('UPDATE_OBJECT', data))
    },

    toggleStoneWallSelection(wall: StaticObject) {
        const {x, z} = wall.position
        const tiles = this.selectedStoneWallTiles.value
        if (tiles.length === 0) {
            this.beginStaticEdit(wall)
            return
        }
        const remaining = tiles.filter(tile => tile.x !== x || tile.z !== z)
        if (remaining.length === tiles.length) {
            this.selectedStoneWallTiles.value = [...tiles, {x, z}]
        } else if (remaining.length > 1) {
            this.selectedStoneWallTiles.value = remaining
        } else {
            this.clearStaticSelection()
            const tile = remaining[0]
            const selected = tile && StaticsManager.getStoneWallAt(tile.x, tile.z)
            if (selected) this.beginStaticEdit(selected)
        }
    },

    beginStaticEdit(object: StaticObject) {
        const selected = this.editingStatic.value
        if (this.selectedStoneWallTiles.value.length <= 1 && selected && selected.type === object.type
            && selected.position.x === object.position.x && selected.position.z === object.position.z) return
        this.clearStaticSelection()

        this.editingStatic.value = object
        if (this.tab === GmTabs.WALLS_AND_FENCES_EDIT) this.selectedWallFence.value = object.type
        else this.selectedStatic.value = object.type

        if (object.type === STONE_WALL_STATIC_ID) {
            const {x, z} = object.position
            this.selectedStoneWallTiles.value = [{x, z}]
        }
        const status = object.status ?? {}
        if (object.type === 404) {
            this.signCount.value = status.signCount ?? 4
            this.signTexts.value = [status.sign1Text ?? '', status.sign2Text ?? '', status.sign3Text ?? '', status.sign4Text ?? '']
            this.signDirections.value = [status.sign1 ?? '+X', status.sign2 ?? '-X', status.sign3 ?? '+Z', status.sign4 ?? '-Z']
        }
        if (LIGHT_SOURCE_STATIC_IDS.has(object.type)) {
            this.lightIntensity.value = status.lightIntensity ?? 5
            this.lightRange.value = status.lightRange ?? 5
        }
        if (object.type === PALISADE_WALL_2_STATIC_ID || object.type === PALISADE_SMALL_STATIC_ID || object.type === CAMP_FENCE_STATIC_ID
            || object.type === CEMETERY_IRON_FENCE_STATIC_ID
            || object.type === STONE_WALL_STATIC_ID) {
            this.palisadeOrientation.value = status.orientation === 'X' ? 'X' : 'Z'
            if (object.type === CAMP_FENCE_STATIC_ID) this.campFenceDamaged.value = status.damaged === true
            if (object.type === CEMETERY_IRON_FENCE_STATIC_ID) {
                this.cemeteryFenceIsCorner.value = isCemeteryFenceCorner(status.corner)
            }
            if (object.type === STONE_WALL_STATIC_ID) {
                this.stoneWallPrecision.value = status.precision ?? DEFAULT_STONE_WALL_PRECISION
                this.stoneWallDamage.value = status.damage ?? 1
                this.stoneWallHeight.value = status.height ?? 1
                this.stoneWallWidth.value = status.width ?? DEFAULT_STONE_WALL_WIDTH
            }
        } else if (object.type === PALISADE_SPIKED_STATIC_ID) {
            this.spikedPalisadeFacing.value = status.facing ?? '+Z'
        } else if (object.type === WALKABLE_BLOCK_STATIC_ID) {
            this.walkableBlockHeight.value = status.surfaceHeight === 0.5 ? 0.5 : 1
            this.walkableBlockWidthX.value = normalizeWalkableBlockWidth(status.widthX ?? status.width)
            this.walkableBlockWidthZ.value = normalizeWalkableBlockWidth(status.widthZ ?? status.width)
            this.walkableBlockMaterial.value = status.material ?? 'WOOD'
        } else if (object.type === WALL_TORCH_STATIC_ID) {
            this.torchFacing.value = status.facing ?? '-Z'
            this.torchMountHeight.value = status.mountHeight ?? 2
        } else if (object.type === TORCH_STAND_STATIC_ID || object.type === LANTERN_STAND_STATIC_ID) {
            this.torchFacing.value = status.facing ?? '+Z'
        } else if (object.type === LOG_PILE_STATIC_ID) {
            this.campObjectFacing.value = status.facing ?? '+Z'
            this.logPileLength.value = status.length === 2 || status.length === 3 ? status.length : 1
        } else if (object.type === CAMP_BENCH_STATIC_ID || object.type === PLANK_PILE_STATIC_ID
            || object.type === SUPPLY_CRATE_STATIC_ID || object.type === CAMP_BARREL_STATIC_ID
            || object.type === STUMP_WITH_AXE_STATIC_ID || object.type === WATER_TROUGH_2X1_STATIC_ID
            || CEMETERY_STATIC_IDS.has(object.type)) {
            this.campObjectFacing.value = status.facing ?? '+Z'
            if (object.type === STONE_FRAME_GRAVE_STATIC_ID) this.graveSlabDisplaced.value = status.displaced === true
        } else if (object.type === STONE_ENTRANCE_STATIC_ID) {
            this.entranceFacing.value = status.facing ?? '+Z'
            this.entranceDestinationWorld.value = status.destinationWorldId ?? MyPlayer.worldId
            this.entranceDestinationX.value = status.destinationX ?? 0
            this.entranceDestinationZ.value = status.destinationZ ?? 0
        }
    },

    clearStaticSelection() {
        const object = this.editingStatic.value
        if (!object) return
        this.editingStatic.value = null
        if (this.selectedStoneWallTiles.value.length) this.selectedStoneWallTiles.value = []
        this.closeDeleteConfirmation()
        if (object.type === CAMP_FENCE_STATIC_ID) this.campFenceDamaged.value = false
        if (object.type === CEMETERY_IRON_FENCE_STATIC_ID) this.cemeteryFenceIsCorner.value = false
        if (object.type === STONE_FRAME_GRAVE_STATIC_ID) this.graveSlabDisplaced.value = false
        if (object.type === STONE_WALL_STATIC_ID) {
            this.stoneWallPrecision.value = DEFAULT_STONE_WALL_PRECISION
            this.stoneWallDamage.value = 1
            this.stoneWallHeight.value = 1
            this.stoneWallWidth.value = DEFAULT_STONE_WALL_WIDTH
        }
        if (this.tab === GmTabs.WALLS_AND_FENCES_EDIT) this.selectedWallFence.value = 0
        if (this.tab === GmTabs.STATICS_EDIT) this.selectedStatic.value = 0
    },

    onBuildingClick(ray: Ray, foundTile: boolean) {
        if (this.pendingTerrainNavigation.value || this.deleteConfirmationVisible.value) return
        const {x, z} = GMSceneManager.hoverBlockMarker!.position
        const editing = this.editingBuilding.value
        if (this.movingBuilding.value && editing) {
            if (foundTile) {
                Connector.sendMessage(new GMBuildingChange('MOVE', {id: editing.id, x, z}))
                this.cancelBuildingEdit()
            }
            return
        }

        const building = BuildingManager.getBuildingOnRay(ray) ?? (foundTile ? BuildingManager.getBuildingOnTile(x, z) : null)
        if (building) {
            if (building.id !== editing?.id) this.beginBuildingEdit(building)
        } else if (foundTile && !editing && this.canApplyBuildingChanges()) {
            Connector.sendMessage(new GMBuildingChange('ADD', {x, z, ...this.buildingChanges()}))
        }
    },

    selectBuildingType(type: number) {
        this.cancelBuildingEdit()
        this.selectedBuildingType.value = type
        this.buildingFacing.value = '+Z'
        this.buildingWidth.value = 2
        this.buildingDepth.value = 2
        this.shedHighSide.value = '+Z'
        this.shedSideFills.value = { '+X': '', '-X': '', '+Z': '', '-Z': '' }
        this.buildingAppearance.value = {
            ...BUILDING_WEAR_DEFAULTS, roofSnow: 'auto', roofTone: 'terracotta',
            ...(type === 1 ? {chimney: true, porch: false} : type === 2 ? SHELTER_SHAPE_DEFAULTS : {}),
        }
    },

    beginBuildingEdit(building: BuildingData) {
        this.selectBuildingType(building.tp)
        this.editingBuilding.value = building
        this.buildingFacing.value = building.facing ?? '+Z'
        this.buildingWidth.value = building.width ?? 2
        this.buildingDepth.value = building.depth ?? 2
        this.shedHighSide.value = building.shedHighSide ?? '+Z'
        this.shedSideFills.value = { '+X': '', '-X': '', '+Z': '', '-Z': '', ...building.shedSideFills }
        this.buildingAppearance.value = {...this.buildingAppearance.value, ...building.appearance}
    },

    buildingChanges() {
        const type = this.selectedBuildingType.value
        return {
            type, facing: this.buildingFacing.value,
            width: this.buildingWidth.value, depth: this.buildingDepth.value,
            shedHighSide: this.shedHighSide.value, shedSideFills: {...this.shedSideFills.value},
            appearance: normalizeBuildingAppearance(type, this.buildingAppearance.value),
        }
    },

    canApplyBuildingChanges() {
        const type = this.selectedBuildingType.value
        return type > 0 && (type !== 2 || [this.buildingWidth.value, this.buildingDepth.value]
            .every(value => Number.isInteger(value) && value >= 2))
    },

    saveBuildingEdit() {
        const building = this.editingBuilding.value
        if (!building || !this.canApplyBuildingChanges()) return
        Connector.sendMessage(new GMBuildingChange('UPDATE', {id: building.id, ...this.buildingChanges()}))
        this.movingBuilding.value = false
    },

    deleteSelectedBuilding() {
        const building = this.editingBuilding.value
        if (!this.gmPanelVisible.value || this.tab !== GmTabs.BUILDINGS_EDIT || !building) return false
        this.movingBuilding.value = false
        this.pendingDelete = {type: 'BUILDING', id: building.id}
        this.deleteConfirmationTitle.value = 'Smazat budovu'
        this.deleteConfirmationMessage.value = `Opravdu chcete smazat budovu na X ${building.x}, Z ${building.z}?`
        this.deleteConfirmationVisible.value = true
        return true
    },

    cancelBuildingEdit() {
        this.editingBuilding.value = null
        this.selectedBuildingType.value = 0
        this.movingBuilding.value = false
    },

    getLowestAffectedBlockHeight(centerPos: Vector3, size: number): number {
        let lowestHeight = Number.MAX_SAFE_INTEGER
        const halfSize = Math.floor(size / 2)
        for (let offsetX = -halfSize; offsetX <= halfSize; offsetX++) {
            for (let offsetZ = -halfSize; offsetZ <= halfSize; offsetZ++) {
                const block = WorldDataManager.getBlockMap()[centerPos.x + offsetX]?.[centerPos.z + offsetZ]
                if (block && block.height < lowestHeight) {
                    lowestHeight = block.height
                }
            }
        }
        return lowestHeight
    },

    getHighestAffectedBlockHeight(centerPos: Vector3, size: number): number {
        let highestHeight = Number.MIN_SAFE_INTEGER
        const halfSize = Math.floor(size / 2)
        for (let offsetX = -halfSize; offsetX <= halfSize; offsetX++) {
            for (let offsetZ = -halfSize; offsetZ <= halfSize; offsetZ++) {
                const block = WorldDataManager.getBlockMap()[centerPos.x + offsetX]?.[centerPos.z + offsetZ]
                if (block && block.height > highestHeight) {
                    highestHeight = block.height
                }
            }
        }
        return highestHeight
    },

    onFrame(timeRate: number, actualTime: number) {
        if (this.gmPanelVisible.value) WorldAreaPreview.update()
        else WorldAreaPreview.clear()
        if (this.tab === GmTabs.SPAWNS_EDIT) {
            GMSpawns.onFrame(timeRate, actualTime)
        }
        // Selection animations can upload instance buffers and rebuild building shadows.
        if (actualTime < this.nextSelectionPreviewTime) return
        this.nextSelectionPreviewTime = actualTime + SELECTION_PREVIEW_INTERVAL_MS

        const deletingStatics = this.gmPanelVisible.value && this.tab === GmTabs.BIOME_EDIT
            && this.selectedTree.value === -1 && this.selectedShrub.value === -1
        const marker = GMSceneManager.hoverBlockMarker
        const staticTypes = this.activeStaticTypes
        StaticsManager.updateSelectionPreview(
            marker?.isEnabled() === true && (deletingStatics
                || (this.gmPanelVisible.value && staticTypes !== null && this.staticHoverActive && !this.placingStatic)),
            Math.round(marker?.position.x ?? 0),
            Math.round(marker?.position.z ?? 0),
            actualTime,
            staticTypes ?? undefined,
        )
        TreeManager.updateDeletePreview(
            deletingStatics && marker?.isEnabled() === true,
            Math.round(marker?.position.x ?? 0),
            Math.round(marker?.position.z ?? 0),
            actualTime,
        )
        const previewingBuilding = this.gmPanelVisible.value && this.tab === GmTabs.BUILDINGS_EDIT
            && !this.editingBuilding.value
        BuildingManager.updateSelectionPreview(
            previewingBuilding && marker?.isEnabled() === true,
            Math.round(marker?.position.x ?? 0),
            Math.round(marker?.position.z ?? 0),
            actualTime,
        )
    },

    onMiddleClickEvent() {
    },

    shiftPressed(pressed: boolean) {
        this.shiftKeyPressed.value = pressed
    },

    affectedSizeChanged(size: number) {
        this.affectedSize.value = size
        GMSceneManager.setHoverBlockMarkerSize(size)
    },

    updateStaticMarkerFootprint() {
        const objectInfo = this.editingStatic.value ? undefined : StaticObjectsCodebook.get(this.selectedStatic.value)
        if (!objectInfo) {
            GMSceneManager.setHoverBlockMarkerFootprint([{x: 0, z: 0}])
            return
        }

        let sizeX = objectInfo.sizeX
        let sizeZ = objectInfo.sizeZ
        let facing = this.selectedStatic.value === STONE_ENTRANCE_STATIC_ID
            ? this.entranceFacing.value
            : this.campObjectFacing.value
        if (this.selectedStatic.value === LOG_PILE_STATIC_ID) {
            sizeX = 1
            sizeZ = this.logPileLength.value
        }
        if (facing === '-X' || facing === '+X') [sizeX, sizeZ] = [sizeZ, sizeX]
        GMSceneManager.setHoverBlockMarkerFootprint(rectangularFootprint(sizeX, sizeZ))
    },

    updateBuildingMarkerFootprint() {
        GMSceneManager.setHoverBlockMarkerFootprint(this.selectedBuildingType.value > 0
            ? buildingFootprint(
                this.selectedBuildingType.value,
                this.buildingFacing.value,
                this.buildingWidth.value,
                this.buildingDepth.value,
            )
            : [{x: 0, z: 0}])
    },

    getSanitizedMinableValue(): string | null {
        const value = (this.selectedMinable.value ?? '').trim().toUpperCase()

        if (value === '') {
            return null
        }

        if (value === 'C') {
            return value
        }

        if (/^M([1-9]|10)$/.test(value)) {
            return value.substring(1)
        }

        return null
    },

    openTab(tab: string) {
        if (tab !== this.tab) WorldAreaPreview.clear()
        // Close current tab
        switch (this.tab) {
            case GmTabs.TERRAIN_EDIT:
                this.closeTabTerrainEdit()
                break
            case GmTabs.BIOME_EDIT:
                this.closeTabBiomeEdit()
                break
            case GmTabs.WALLS_AND_FENCES_EDIT:
                this.closeTabWallsAndFencesEdit()
                break
            case GmTabs.STATICS_EDIT:
                this.closeTabStaticsEdit()
                break
            case GmTabs.EQUIPMENT_DECORATIONS_EDIT:
                this.closeTabEquipmentDecorationsEdit()
                break
            case GmTabs.BUILDINGS_EDIT:
                this.closeTabBuildingsEdit()
                break
            case GmTabs.SPAWNS_EDIT:
                this.closeTabSpawnsEdit()
                break
            case GmTabs.NPCS_EDIT:
                this.closeTabNpcsEdit()
                break
            case GmTabs.BOTS_EDIT:
                this.closeTabBotsEdit()
                break
            case GmTabs.FOG_EDIT:
                this.closeTabFogEdit()
                break

        }

        // Open new tab
        switch (tab) {
            case GmTabs.OVERVIEW:
                this.openTabOverview()
                break
            case GmTabs.WORLDS:
                this.openTabWorlds()
                break
            case GmTabs.TERRAIN_EDIT:
                this.openTabTerrainEdit()
                break
            case GmTabs.BIOME_EDIT:
                this.openTabBiomeEdit()
                break
            case GmTabs.WALLS_AND_FENCES_EDIT:
                this.openTabWallsAndFencesEdit()
                break
            case GmTabs.STATICS_EDIT:
                this.openTabStaticsEdit()
                break
            case GmTabs.EQUIPMENT_DECORATIONS_EDIT:
                this.openTabEquipmentDecorationsEdit()
                break
            case GmTabs.BUILDINGS_EDIT:
                this.openTabBuildingsEdit()
                break
            case GmTabs.SPAWNS_EDIT:
                this.openTabSpawnsEdit()
                break
            case GmTabs.NPCS_EDIT:
                this.openTabNpcsEdit()
                break
            case GmTabs.BOTS_EDIT:
                this.openTabBotsEdit()
                break
            case GmTabs.FOG_EDIT:
                this.openTabFogEdit()
                break
        }
    },

    openTabOverview() {
        this.tab = GmTabs.OVERVIEW
    },

    openTabWorlds() {
        this.tab = GmTabs.WORLDS
    },

    openTabTerrainEdit() {
        this.tab = GmTabs.TERRAIN_EDIT
        this.consumePointerMoveEvents = true
        this.consumeLeftClickEvents = true
        this.consumeMiddleClickEvents = true
        this.selectedTerrain.value = 0
        this.terrainEditMode.value = 'terrain'
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
    },

    saveTreeLevel() {
        const tree = this.editingTree.value
        if (!tree) return
        Connector.sendMessage(new GMStaticObjectChange('UPDATE_TREE_LEVEL', [{...tree, level: this.treeLevel.value}]))
    },

    getTreeAppearance(type: number) {
        const size = this.treeSize.value
        const foliage = this.treeFoliage.value
        return {
            size: isTreeSize(size) ? size : undefined,
            foliage: foliage && treeFoliageOptions(type).includes(foliage) ? foliage : defaultTreeFoliage(type),
        }
    },

    saveTreeAppearance() {
        const position = this.editingTree.value
        if (!position) return
        const tree = TreeManager.getTreeAt(position.x, position.z)
        if (!tree || (this.treeSize.value !== '' && !isTreeSize(this.treeSize.value))) return
        Connector.sendMessage(new GMStaticObjectChange('UPDATE_TREE_APPEARANCE', [{...position, ...this.getTreeAppearance(tree.type)}]))
    },

    openTabBiomeEdit() {
        this.tab = GmTabs.BIOME_EDIT
        this.consumePointerMoveEvents = true
        this.consumeLeftClickEvents = true
        this.selectedTree.value = 0
        this.treeSize.value = ''
        this.treeFoliage.value = null
        this.selectedShrub.value = 0
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
        WorldRenderer.refreshGrassOverrideMarkers()
    },

    openTabWallsAndFencesEdit() {
        this.tab = GmTabs.WALLS_AND_FENCES_EDIT
        this.consumePointerMoveEvents = true
        this.consumeLeftClickEvents = true
        this.selectedWallFence.value = 0
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    openTabSpawnsEdit() {
        GMSpawns.rangeMarkersEnabled = true
        this.tab = GmTabs.SPAWNS_EDIT
        this.consumePointerMoveEvents = true
        this.consumeLeftClickEvents = true
        // Load all spawns
        GMSpawns.checkAndLoadSpawns()
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
        GMSpawns.renderSpawnMarkers()
    },

    openTabStaticsEdit() {
        this.tab = GmTabs.STATICS_EDIT
        this.consumePointerMoveEvents = true
        this.consumeLeftClickEvents = true
        this.selectedStatic.value = 0
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    openTabEquipmentDecorationsEdit() {
        this.tab = GmTabs.EQUIPMENT_DECORATIONS_EDIT
        this.consumePointerMoveEvents = true
        this.consumeLeftClickEvents = true
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
        this.loadItemCodebook()
    },

    beginEquipmentDecorationDraft(x: number, z: number) {
        this.cancelEquipmentDecorationDraft()
        this.equipmentDecorationDraftTile.value = {x, z}
        this.refreshEquipmentDecorationPreview()
    },

    beginEquipmentDecorationEdit(x: number, z: number) {
        this.cancelEquipmentDecorationDraft()
        const decoration = EquipmentDecorationsManager.getFirstOnTile(x, z)
        if (!decoration) return

        this.equipmentDecorationEditing.value = decoration
        EquipmentDecorationsManager.remove(decoration.id)
        this.equipmentDecorationCategory.value = decoration.category
        this.equipmentDecorationCodebookId.value = decoration.codebookId
        this.equipmentDecorationOffset.value = {...decoration.offset}
        this.equipmentDecorationRotation.value = {...decoration.rotation}
        this.equipmentDecorationDraftTile.value = {x, z}
        this.refreshEquipmentDecorationPreview()
    },

    getEquipmentDecorationDraftData() {
        const tile = this.equipmentDecorationDraftTile.value
        const item = this.itemCodebook.value.find((candidate) =>
            candidate.type === this.equipmentDecorationCategory.value
            && candidate.id === this.equipmentDecorationCodebookId.value
            && candidate.modelId !== undefined
            && candidate.materialId !== undefined,
        )
        if (!tile || !item) return null
        return {
            category: this.equipmentDecorationCategory.value,
            codebookId: item.id,
            modelId: item.modelId!,
            materialId: item.materialId!,
            x: tile.x,
            z: tile.z,
            offset: {...this.equipmentDecorationOffset.value},
            rotation: {...this.equipmentDecorationRotation.value},
        }
    },

    refreshEquipmentDecorationPreview() {
        const data = this.getEquipmentDecorationDraftData()
        if (!data) {
            EquipmentDecorationsManager.clearPreview()
            return
        }
        EquipmentDecorationsManager.setPreview(data)
    },

    saveEquipmentDecorationDraft() {
        const data = this.getEquipmentDecorationDraftData()
        if (!data) return
        const editing = this.equipmentDecorationEditing.value
        EquipmentDecorationsManager.clearPreview()
        this.equipmentDecorationDraftTile.value = null
        this.equipmentDecorationEditing.value = null
        Connector.sendMessage(new GMEquipmentDecorationChange(editing ? 'UPDATE' : 'ADD', {
            ...data,
            id: editing?.id,
        }))
    },

    cancelEquipmentDecorationDraft() {
        EquipmentDecorationsManager.clearPreview()
        if (this.equipmentDecorationEditing.value) {
            EquipmentDecorationsManager.add(this.equipmentDecorationEditing.value)
        }
        this.equipmentDecorationEditing.value = null
        this.equipmentDecorationDraftTile.value = null
    },

    openTabBuildingsEdit() {
        this.tab = GmTabs.BUILDINGS_EDIT
        this.consumePointerMoveEvents = true
        this.consumeLeftClickEvents = true
        this.cancelBuildingEdit()
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
    },

    openTabNpcsEdit() {
        this.tab = GmTabs.NPCS_EDIT
        this.consumePointerMoveEvents = true
        this.consumeLeftClickEvents = true
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
        const selectedTarget = TargetingManager.selectedTarget
        if (selectedTarget?.getObjectType() === 'N' || (selectedTarget?.getObjectType() === 'M' && NpcManager.guards.has(selectedTarget.id))) {
            const npc = selectedTarget.getObjectType() === 'N'
                ? NpcManager.npcs.get(selectedTarget.id)
                : NpcManager.guards.get(selectedTarget.id)
            if (npc) {
                this.selectNpcForEditing(npc)
            }
        }
    },

    openTabBotsEdit() {
        this.tab = GmTabs.BOTS_EDIT
        this.consumePointerMoveEvents = true
        this.consumeLeftClickEvents = true
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
    },

    openTabFogEdit() {
        this.tab = GmTabs.FOG_EDIT
        this.consumePointerMoveEvents = true
        this.consumeLeftClickEvents = true
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
        GMFoggyAreas.renderMarkers()
    },

    closeTabTerrainEdit() {
        this.consumePointerMoveEvents = false
        this.consumeLeftClickEvents = false
        this.consumeMiddleClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    closeTabBiomeEdit() {
        this.editingTree.value = null
        this.grassTool.value = null
        WorldRenderer.hideGrassOverrideMarkers()
        this.consumePointerMoveEvents = false
        this.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    closeTabWallsAndFencesEdit() {
        this.staticHoverActive = false
        this.consumePointerMoveEvents = false
        this.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
        this.clearStaticSelection()
    },

    closeTabStaticsEdit() {
        this.staticHoverActive = false
        this.consumePointerMoveEvents = false
        this.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
        this.clearStaticSelection()
    },

    closeTabEquipmentDecorationsEdit() {
        this.cancelEquipmentDecorationDraft()
        this.consumePointerMoveEvents = false
        this.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    closeTabBuildingsEdit() {
        this.consumePointerMoveEvents = false
        this.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
        this.cancelBuildingEdit()
    },

    closeTabSpawnsEdit() {
        this.consumePointerMoveEvents = false
        this.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
        GMSpawns.removeAllMarkers()
    },

    closeTabNpcsEdit() {
        this.consumePointerMoveEvents = false
        this.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    closeTabBotsEdit() {
        this.consumePointerMoveEvents = false
        this.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    closeTabFogEdit() {
        this.consumePointerMoveEvents = false
        this.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
        GMFoggyAreas.cancel()
        GMFoggyAreas.removeMarkers()
    },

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

    saveWorldMapTerrainChanges(worldId: number, changes: Array<{x: number, z: number, type: number}>) {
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

    saveSelectedNpc() {
        if (!this.selectedNpc.value) {
            return
        }
        Connector.sendMessage(new GMNpcAction('UPDATE', this.selectedNpc.value))
        this.selectedNpc.value = null
    },

    deleteSelectedNpc() {
        if (!this.selectedNpc.value) {
            return
        }
        Connector.sendMessage(new GMNpcAction('DELETE', {id: this.selectedNpc.value.id}))
        this.selectedNpc.value = null
    },

    selectNpcForEditing(npc: any) {
        this.selectedNpc.value = {
            id: npc.definitionId ?? npc.id,
            spawn: npc.spawn ? {...npc.spawn} : undefined,
            name: npc.name,
            titleCZ: npc.titleCZ ?? npc.title ?? '',
            titleEN: npc.titleEN ?? npc.title ?? '',
            type: npc.type,
            bodyType: npc.bodyType ?? 'steve',
            gender: npc.gender === 'F' ? 'F' : 'M',
            hairTypeId: npc.hairTypeId ?? 1,
            hairColorId: npc.hairColorId ?? 1,
            equipment: {...(npc.equipment ?? {})},
            features: (npc.features ?? []).map((feature: any) => ({
                type: feature.type,
                settings: feature.type === 'vendor' || feature.type === 'repairer' ? {
                    itemCategories: [...(feature.settings?.itemCategories ?? [])],
                    weaponMaterials: [...(feature.settings?.weaponMaterials ?? [])],
                    armorMaterials: [...(feature.settings?.armorMaterials ?? [])],
                    leatherArmorMaterials: [...(feature.settings?.leatherArmorMaterials ?? [])],
                    bowMaterials: [...(feature.settings?.bowMaterials ?? [])],
                    wandMaterials: [...(feature.settings?.wandMaterials ?? [])],
                    individualItems: {
                        weapons: [...(feature.settings?.individualItems?.weapons ?? [])],
                        bows: [...(feature.settings?.individualItems?.bows ?? [])],
                        stavesAndWands: [...(feature.settings?.individualItems?.stavesAndWands ?? [])],
                        metalArmor: [...(feature.settings?.individualItems?.metalArmor ?? [])],
                        leatherArmor: [...(feature.settings?.individualItems?.leatherArmor ?? [])],
                        resources: [...(feature.settings?.individualItems?.resources ?? [])],
                        potions: [...(feature.settings?.individualItems?.potions ?? [])],
                        food: [...(feature.settings?.individualItems?.food ?? [])],
                        ingredients: [...(feature.settings?.individualItems?.ingredients ?? [])],
                    },
                } : feature.type === 'crafting'
                    ? {itemCategories: [...(feature.settings?.itemCategories ?? [])], categoryLevels: {...(feature.settings?.categoryLevels ?? {})}}
                    : feature.type === 'healer'
                        ? {potionTiers: [...(feature.settings?.potionTiers ?? ['small', 'normal', 'great'])]}
                    : {}
            })),
            wanderingRange: npc.wanderingRange ?? npc.wr ?? 0,
            guard: npc.guard ?? npc.guardMetadata ?? {level: npc.level ?? 1, aggroRange: 6, pursueRange: 12, respawnSeconds: 15, patrolPoints: []},
        }
    },

    openNpcDetails(npc?: any) {
        if (npc) {
            this.selectNpcForEditing(npc)
        }
        const id = npc?.definitionId ?? npc?.id ?? this.selectedNpc.value?.id
        if (Number.isInteger(id)) {
            Connector.sendMessage(new GMNpcAction('DETAILS', {id: id}))
        }
    },

    processNpcDetails(data: any) {
        this.selectNpcForEditing(data)
        this.npcDetailsDialogOpenRequested.value = true
    },

    openBotDetails(bot: any) {
        if (!bot?.isBot) {
            return
        }
        Connector.sendMessage(new GMBotAction('DETAILS', {id: bot.id}))
    },

    processBotDetails(data: any) {
        this.selectedBot.value = {...data}
        this.botDetailsDialogOpenRequested.value = true
    },

    requestBotStatuses() {
        Connector.sendMessage(new GMBotAction('LIST', {}))
    },

    processBotStatuses(data: GMExistingBotsData) {
        this.botStatuses.value = data.bots
        this.botStatusesUpdatedAt.value = Date.now()
    },

    respawnSelectedBot() {
        if (!this.selectedBot.value) return
        Connector.sendMessage(new GMBotAction('RESPAWN', {id: this.selectedBot.value.id}))
        this.selectedBot.value = null
    },

    saveSelectedBot(name: string, x: number, z: number, gender: 'M' | 'F' = 'M') {
        if (!this.selectedBot.value) {
            return
        }
        Connector.sendMessage(new GMBotAction('UPDATE', {id: this.selectedBot.value.id, name, x, z, gender}))
        this.selectedBot.value = null
    },

    cancelSelectedBot() {
        this.selectedBot.value = null
    },

    cancelSelectedNpc() {
        this.selectedNpc.value = null
        this.selectedNpcName.value = ''
    },

    setSelectedNpcDetails(name: string, titleCZ: string, titleEN: string, bodyType: string, equipment: any, features: any[], wanderingRange: number, guard: any, spawn: {x: number, z: number}, gender: 'M' | 'F' = 'M', hairTypeId = 1, hairColorId = 1) {
        if (this.selectedNpc.value) {
            this.selectedNpc.value.name = name
            this.selectedNpc.value.spawn = {...spawn}
            this.selectedNpc.value.titleCZ = titleCZ
            this.selectedNpc.value.titleEN = titleEN
            this.selectedNpc.value.bodyType = bodyType
            this.selectedNpc.value.gender = gender
            this.selectedNpc.value.hairTypeId = hairTypeId
            this.selectedNpc.value.hairColorId = hairColorId
            this.selectedNpc.value.equipment = equipment
            this.selectedNpc.value.features = features
            this.selectedNpc.value.wanderingRange = wanderingRange
            this.selectedNpc.value.guard = guard
        }
    }
}

watch(GMManager.gmPanelVisible, visible => {
    if (!visible) {
        GMManager.grassTool.value = null
        WorldRenderer.hideGrassOverrideMarkers()
    }
})

watch(() => {
    const object = GMManager.editingStatic.value
    if (!object || GMManager.selectedStoneWallTiles.value.length > 1) return null
    const {x, z} = object.position
    const data = GMManager.tab === GmTabs.WALLS_AND_FENCES_EDIT
        ? GMManager.createWallFenceData(x, z, object.type)
        : GMManager.createStaticData(x, z, object.type)
    return {object, data}
}, (current, previous) => {
    if (!current || current.object !== previous?.object || !current.data.meta) return
    const {meta, ...target} = current.data
    const {destinationWorldId, destinationX, destinationZ, ...attributes} = meta
    const previousMeta = previous.data.meta
    const changes = Object.fromEntries(Object.entries(attributes).filter(([key, value]) =>
        value !== previousMeta?.[key]
        && (key !== 'mountHeight' || (typeof value === 'number' && value >= -10 && value <= 10)),
    ))
    // A destination is validated as a whole, including when its world changes.
    if (target.type === STONE_ENTRANCE_STATIC_ID
        && Number.isInteger(destinationWorldId) && Number.isFinite(destinationX) && Number.isFinite(destinationZ)
        && (destinationWorldId !== previousMeta?.destinationWorldId
            || destinationX !== previousMeta?.destinationX || destinationZ !== previousMeta?.destinationZ)) {
        Object.assign(changes, {destinationWorldId, destinationX, destinationZ})
    }
    if (Object.keys(changes).length) {
        Connector.sendMessage(new GMStaticObjectChange('UPDATE_OBJECT', [{...target, meta: changes}]))
    }
})

watch(GMManager.selectedStoneWallTiles, tiles => GMSceneManager.showSelectedStaticTiles(tiles))

const selectedStoneWalls = computed(() => {
    const tiles = GMManager.selectedStoneWallTiles.value
    if (tiles.length < 2) return []
    // Network updates can replace a wall instance at the same tile.
    StaticsManager.objectsRevision.value
    return tiles.flatMap(({x, z}) => {
        const wall = StaticsManager.getStoneWallAt(x, z)
        return wall ? [wall] : []
    })
})

export const selectedStoneWallAttributes = computed<StoneWallBounds | null>(() => {
    const walls = selectedStoneWalls.value
    if (walls.length < 2) return null
    const orientation = walls[0].getOrientation()
    const range = (attribute: StoneWallAttribute) => {
        const values = walls.map(wall => wall[attribute])
        return {min: Math.min(...values), max: Math.max(...values)}
    }
    return {
        orientation: walls.every(wall => wall.getOrientation() === orientation) ? orientation : '–',
        ranges: {precision: range('precision'), damage: range('damage'), height: range('height'), width: range('width')},
    }
})

watch([
    GMManager.editingStatic,
    GMManager.selectedStatic,
    GMManager.campObjectFacing,
    GMManager.logPileLength,
    GMManager.entranceFacing,
], () => GMManager.updateStaticMarkerFootprint())

watch([
    GMManager.selectedBuildingType,
    GMManager.buildingFacing,
    GMManager.buildingWidth,
    GMManager.buildingDepth,
], () => GMManager.updateBuildingMarkerFootprint())
