import { WOODEN_PIER_STATIC_ID, woodenPierSize } from '@game/world/statics/woodenPier'
import { WALL_FENCE_STATIC_IDS, GENERAL_STATIC_IDS } from './gmObjectTypes'
import { normalizeTimberBeamTransform } from '@game/world/statics/timberBeam'
import { gmTabTools } from './gmTabTools'
import { gmStaticTools } from './gmStaticTools'
import { gmBuildingTools } from './gmBuildingTools'
import { gmEntityCommands } from './gmEntityCommands'
import {defaultGuardWeapon, type GuardUniform} from '@game/npc/guardUniform'
import { gmWorldCommands } from './gmWorldCommands'
import { Connector } from '@/network/connector'
import { GMEditGroundCover, OneShotMsg, WeakHitsMsg } from '@/network/messages'
import { GMFastModeMsg, GMNoAggroMsg, GMBotAction, GMEquipmentDecorationChange, GMNpcAction, GMStaticObjectChange, GMTerrainChange } from '@/network/messages'
import { WorldAreaPreview } from '@/gm/worldAreaPreview'
import { GMSceneManager } from '@/babylon/gm/GmSceneManager'
import { WorldDataManager } from '@/data/worldDataManager'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { WATER_BLOCK_TYPE } from '@/babylon/world/terrainRoofShape'
import { CAVERN_DEFAULT_HEIGHT, cavernTerrainForType, isCavernDepths, isCavernGap, isCavernWater, type CavernBiome } from '@game/world/cavernTerrain'
import { CAVERN_ARCHWAY_STATIC_ID, normalizeCavernArchway } from '@game/world/statics/cavernArchway'
import { normalizeSpiderNestOffset, SPIDER_NEST_STATIC_ID, type SpiderNestColor, type SpiderNestTheme } from '@game/world/statics/spiderNest'
import { TRASH_PILE_STATIC_ID } from '@game/world/statics/trashPile'
import { normalizeStoneObstacleRequirements, STONE_OBSTACLE_STATIC_ID, stoneObstacleSize, type StoneObstacleMetadata } from '@game/world/statics/stoneObstacle'
import { TerrainEnum1 } from '@/babylon/materials'
import { isTreeSize, type TreeFoliage } from '@game/world/treeAppearance'
import { DEFAULT_WALKABLE_BLOCK_WIDTH } from '@game/world/statics/walkableBlock'
import { primitiveCampScale } from '@game/world/statics/primitiveCamp'
import { WALL_TORCH_OFFSET_LIMIT } from '@game/world/statics/wallTorch'
import { CAVERN_CRYSTAL_STATIC_ID, crystalFace, normalizeCavernCrystal, type CrystalPlacement } from '@game/world/statics/cavernCrystal'
import { cemeteryFenceSize, DEFAULT_CEMETERY_FENCE_CORNER, type CemeteryFenceMetadata } from '@game/world/statics/cemeteryFence'
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { Vector3 } from '@babylonjs/core'
import type { RuinFinish } from '@game/world/statics/ruins'
import type { BuildingAppearance, RoofSnow } from '@game/world/buildings/buildingAppearance'
import { GMSpawns } from '@/gm/GmSpawns'
import { Renderer } from '@/babylon/scene/renderer'
import { NpcManager } from '@/babylon/npc/npcManager'
import { MyPlayer } from '@/data/myPlayer'
import { DEFAULT_STONE_WALL_PRECISION, DEFAULT_STONE_WALL_WIDTH, StaticObjectsCodebook } from '@/babylon/world/statics/staticsCodebook'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { TreeManager } from '@/babylon/world/treeManager'
import type { StaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import type { BuildingData } from '@/babylon/world/buildings/buildingManager'
import { GMFoggyAreas } from '@/gm/GmFoggyAreas'
import type { EquipmentDecorationData } from '@/babylon/world/equipmentDecorationsManager'
import { VOID_TERRAIN_SELECTION, STONE_PATH_TERRAIN_SELECTION, BEIGE_STONE_PATH_TERRAIN_SELECTION, STONE_ENTRANCE_STATIC_ID, LOG_PILE_STATIC_ID, CEMETERY_IRON_FENCE_STATIC_ID, WALL_TORCH_STATIC_ID } from './gmObjectTypes'
import { rectangularFootprint, buildingFootprint } from './gmSelectionFootprints'

/**
 * Main GM tabs
 *
 * OVERVIEW
 * TERRAIN_EDIT
 */
export const GmTabs = {
    OVERVIEW: 'overview',
    STORY: 'story',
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
const SELECTION_PREVIEW_INTERVAL_MS = 50
const CAVERN_BIOME_STATIC_IDS = new Set([151, 152, 153, 154, 155, CAVERN_ARCHWAY_STATIC_ID, SPIDER_NEST_STATIC_ID, TRASH_PILE_STATIC_ID])

export const GMManager = {
    gmPanelVisible: ref(false),
    pictureMode: ref(false),

    setPictureMode(enabled: boolean) {
        const player = MyPlayer.myChar
        if (enabled === this.pictureMode.value || (enabled && player?.className !== 'GM')) return
        this.pictureMode.value = enabled
        if (player?.className === 'GM' && player.model) player.setVisible(!enabled)
    },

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
    oneShot: ref(false),
    weakHits: ref(false),

    canUseTestControls() {
        return MyPlayer.myChar?.className === 'GM' || MyPlayer.myChar?.godmode === true
    },

    setWeakHits(enabled: boolean) {
        if (!MyPlayer.myChar?.godmode) return
        this.weakHits.value = enabled
        Connector.sendMessage(new WeakHitsMsg({enabled}))
    },

    setOneShot(enabled: boolean) {
        if (!MyPlayer.myChar?.godmode) return
        this.oneShot.value = enabled
        Connector.sendMessage(new OneShotMsg({enabled}))
    },

    setFastMode(enabled: boolean) {
        if (!this.canUseTestControls()) return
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
        if (!this.canUseTestControls()) return
        this.noAggro.value = enabled
        Connector.sendMessage(new GMNoAggroMsg(enabled))
    },
    consumePointerMoveEvents: false,
    consumeLeftClickEvents: false,

    affectedSize: ref(1),
    shiftKeyPressed: ref(false),
    selectedTerrain: ref (0),
    terrainEditMode: ref('terrain'),
    selectedMinable: ref('M1'),
    selectedTree: ref (0),
    groundCoverTool: ref<'exclude' | 'force' | 'stones' | null>(null),
    treeLevel: ref(1),
    editingTree: ref<{x: number, z: number} | null>(null),
    movingTree: ref(false),
    treeSize: ref<number | ''>(''),
    treeFoliage: ref<TreeFoliage | null>(null),
    selectedShrub: ref (0),
    cavernArchwayLength: ref(2),
    cavernArchwayOrientation: ref<'X' | 'Z'>('X'),
    cavernArchwayPrecision: ref(10),
    spiderNestSize: ref(1),
    spiderNestColor: ref<SpiderNestColor | ''>(''),
    spiderNestTheme: ref<SpiderNestTheme>('Cavern'),
    spiderNestOffset: reactive(normalizeSpiderNestOffset()),
    trashPileSize: ref(1),

    selectedWallFence: ref (0),
    palisadeOrientation: ref('Z'),
    campFenceDamaged: ref(false),
    cemeteryFenceIsCorner: ref(false),
    stoneWallPrecision: ref(DEFAULT_STONE_WALL_PRECISION),
    stoneWallDamage: ref(1),
    stoneWallHeight: ref(1),
    stoneWallWidth: ref(DEFAULT_STONE_WALL_WIDTH),
    spikedPalisadeFacing: ref('+Z'),
    pierLength: ref(4),
    pierOrientation: ref<'X' | 'Z'>('Z'),
    walkableBlockHeight: ref(1),
    walkableBlockWidthX: ref(DEFAULT_WALKABLE_BLOCK_WIDTH),
    walkableBlockWidthZ: ref(DEFAULT_WALKABLE_BLOCK_WIDTH),
    walkableBlockMaterial: ref('WOOD'),
    selectedStatic: ref (0),
    equipmentDecorationAction: ref<'ADD' | 'EDIT' | 'REMOVE_ON_TILE'>('ADD'),
    equipmentDecorationCategory: ref<EquipmentDecorationData['category']>('WEAPON'),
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
    woodland: ref(false),
    crypt: ref(false),
    stoneTone: ref<NonNullable<RuinFinish['stoneTone']>>('grey'),
    compactRuin: ref(false),
    overgrown: ref(false),
    primitiveCampLantern: ref(false),
    primitiveCampRoofSnow: ref<RoofSnow>('auto'),
    primitiveCampSize: ref(1),
    primitiveCampDiagonal: ref<-1 | 0 | 1>(0),
    primitiveCampFenceStyle: ref<'stakes' | 'rails' | 'hide'>('stakes'),
    graveSlabDisplaced: ref(false),
    cemeteryMourner: ref(false),
    logPileLength: ref(1),
    benchFur: ref(false),
    currentCavernBiome: ref<CavernBiome>(),
    stoneObstacleLength: ref<StoneObstacleMetadata['length']>(1),
    stoneObstacleOrientation: ref<StoneObstacleMetadata['orientation']>('Z'),
    stoneObstacleRequirements: reactive(normalizeStoneObstacleRequirements()),
    torchFacing: ref('-Z'),
    torchMountHeight: ref(2),
    torchOffset: ref({x: 0, z: 0}),
    torchRotation: ref({x: 0, y: 0, z: 0}),
    timberBeamTransform: reactive(normalizeTimberBeamTransform()),
    pendingWallObject: null as {worldId: number; x: number; z: number; type: number} | null,
    crystal: reactive(normalizeCavernCrystal()),
    crystalMovePlacement: ref<CrystalPlacement | null>(null),
    get crystalPlacement(): CrystalPlacement {
        return this.crystalMovePlacement.value ?? this.crystal.crystalPlacement
    },
    setCrystalPlacement(placement: CrystalPlacement) {
        // Moving between floor and wall requires a new anchor. Keep the saved mode until the click.
        if (this.editingStatic.value && (placement === 'floor') !== (this.crystal.crystalPlacement === 'floor')) {
            this.crystalMovePlacement.value = placement
            this.movingStatic.value = true
            return
        }
        if (this.crystalMovePlacement.value) this.movingStatic.value = false
        this.crystal.crystalPlacement = placement
    },
    lightIntensity: ref(5),
    lightRange: ref(5),
    allowWaiting: ref(false),
    signCount: ref(4),
    signDirections: ref(['+X', '-X', '+Z', '-Z']),
    signTexts: ref(['', '', '', '']),
    passage: ref<'' | 'down' | 'up'>(''),
    entranceFacing: ref('+Z'),
    entranceDestinationX: ref(99),
    entranceDestinationZ: ref(80),
    deleteConfirmationVisible: ref(false),
    deleteConfirmationTitle: ref(''),
    deleteConfirmationMessage: ref(''),
    pendingDelete: null as ({type: 'STATIC', x: number, z: number, staticType?: number}
        | {type: 'BUILDING', id: number}) | null,
    editingStatic: shallowRef<StaticObject | null>(null),
    staticPickTile: shallowRef<{x: number, z: number} | null>(null),
    movingStatic: ref(false),
    selectedStoneWallTiles: shallowRef<Array<{x: number, z: number}>>([]),
    staticHoverActive: false,
    nextSelectionPreviewTime: 0,
    editingBuilding: ref<BuildingData | null>(null),

    tab: GmTabs.OVERVIEW,

    onEscape() {
        if (MyPlayer.myChar?.godmode || Connector.localGameMode === 'play') {
            this.toggleGmPanel()
        } else if (this.editingStatic.value) {
            if (this.movingStatic.value) this.movingStatic.value = false
            else this.clearStaticSelection()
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
            if (this.movingTree.value) this.movingTree.value = false
            else this.editingTree.value = null
        } else {
            this.toggleGmPanel()
        }
    },

    toggleSelectionMove() {
        if (!this.gmPanelVisible.value || this.pendingDelete) return false
        if (this.tab === GmTabs.BIOME_EDIT && this.editingTree.value && !this.indoorTerrain.value) {
            this.movingTree.value = !this.movingTree.value
            return true
        }
        if (this.tab === GmTabs.BUILDINGS_EDIT && this.editingBuilding.value) {
            this.movingBuilding.value = !this.movingBuilding.value
            return true
        }
        if (this.activeStaticTypes && this.editingStatic.value && this.selectedStoneWallTiles.value.length <= 1) {
            this.movingStatic.value = !this.movingStatic.value
            return true
        }
        return false
    },

    toggleGmPanel() {
        if (!this.canUseTestControls()) return
        if (MyPlayer.myChar?.godmode || Connector.localGameMode === 'play') {
            this.tab = GmTabs.OVERVIEW
            this.consumePointerMoveEvents = false
            this.consumeLeftClickEvents = false
            this.gmPanelVisible.value = !this.gmPanelVisible.value
            return
        }
        if (this.gmPanelVisible.value && this.deferTerrainNavigation(() => this.toggleGmPanel())) return
        if (this.gmPanelVisible.value) {
            WorldAreaPreview.clear()
            this.cancelEquipmentDecorationDraft()
            this.consumePointerMoveEvents = false
            this.consumeLeftClickEvents = false
            GMSceneManager.hoverBlockMarker?.setEnabled(false)
            GMSceneManager.spawnMarker?.setEnabled(false)
            GMSpawns.removeAllMarkers()
            GMFoggyAreas.removeMarkers()
            this.clearStaticSelection()
            this.staticHoverActive = false
            StaticsManager.updateSelectionPreview(false, 0, 0, 0)
            this.editingTree.value = null
            TreeManager.updateSelectionPreview(null, 0)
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

    deleteTree(x: number, z: number) {
        if (MyPlayer.worldTransitionPending || !TreeManager.getTreeAt(x, z)) return
        Connector.sendMessage(new GMStaticObjectChange('REMOVE_TREE', [{x, z}]))
        this.editingTree.value = null
    },

    onLeftClickEvent(extendSelection = false) {
        if (this.pendingTerrainNavigation.value) return
        if (this.tab === GmTabs.TERRAIN_EDIT) {
            const data = []
            const veins = []
            const markerPos = new Vector3(GMSceneManager.hoverBlockMarker!.position.x, 0, GMSceneManager.hoverBlockMarker!.position.z)
            const halfSize = Math.floor(this.affectedSize.value / 2)
            const editElevation = this.terrainEditMode.value !== 'minable' && this.selectedTerrain.value === 0
            const mining = this.terrainEditMode.value === 'minable'
            for (let offsetX = -halfSize; offsetX <= halfSize; offsetX++) {
                for (let offsetZ = -halfSize; offsetZ <= halfSize; offsetZ++) {
                    const block = WorldDataManager.getBlockMap()[markerPos.x + offsetX]?.[markerPos.z + offsetZ]
                    if (!block || (editElevation && this.indoorTerrain.value
                        && (isCavernDepths(block.type) || isCavernWater(block.type)))) continue
                    if (mining) {
                        if (this.indoorTerrain.value && cavernTerrainForType(block.type)?.kind === 'floor') {
                            veins.push({x: markerPos.x + offsetX, z: markerPos.z + offsetZ, minable: this.selectedMinable.value || null})
                        }
                        continue
                    }
                    let height = block.height
                    let type = block.type
                    let snowed = block.snowed
                    let stonePath = block.stonePath
                    let beigeStonePath = block.beigeStonePath
                    if (!editElevation) {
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
                                if (!isCavernGap(type) && isCavernGap(block.type) && block.height === CAVERN_DEFAULT_HEIGHT) {
                                    const x = markerPos.x + offsetX, z = markerPos.z + offsetZ
                                    const map = WorldDataManager.getBlockMap()
                                    const neighbors = [map[x - 1]?.[z], map[x + 1]?.[z], map[x]?.[z - 1], map[x]?.[z + 1]]
                                    height = neighbors.find(tile => tile && !isCavernGap(tile.type))?.height ?? height
                                }
                                snowed = stonePath = beigeStonePath = false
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
                    })
                }
            }
            if (!data.length && !veins.length) return
            if (editElevation) {
                const heights = data.map(tile => tile.height)
                const lower = this.shiftKeyPressed.value
                const edgeHeight = lower ? Math.max(...heights) : Math.min(...heights)
                for (const tile of data) {
                    if (tile.height === edgeHeight) tile.height += lower ? -1 : 1
                }
            }
            Connector.sendMessage(mining ? new GMTerrainChange(veins, 'mining') : new GMTerrainChange(data, 'terrain'))
            this.terrainHasUnsavedChanges.value = true
        }

        if (this.tab === GmTabs.BIOME_EDIT) {
            const markerPos = new Vector3(GMSceneManager.hoverBlockMarker!.position.x, 0, GMSceneManager.hoverBlockMarker!.position.z)
            if (this.indoorTerrain.value) {
                const {x, z} = markerPos
                const type = this.selectedShrub.value
                if (type === -1) {
                    const objects = StaticsManager.getObjectsOnTile(x, z, CAVERN_BIOME_STATIC_IDS)
                    const object = StaticsManager.getSpiderNestAt(x, z) ?? objects[0]
                    if (object) this.requestStaticDelete(object.position.x, object.position.z, object.type)
                } else if (type === CAVERN_ARCHWAY_STATIC_ID) {
                    const meta = normalizeCavernArchway({length: this.cavernArchwayLength.value,
                        orientation: this.cavernArchwayOrientation.value, precision: this.cavernArchwayPrecision.value})
                    Connector.sendMessage(new GMStaticObjectChange('ADD_OBJECT', [{
                        x: x - (meta.orientation === 'X' ? 1 : 0), z: z - (meta.orientation === 'Z' ? 1 : 0), type, meta,
                    }]))
                } else if (type === SPIDER_NEST_STATIC_ID || type === TRASH_PILE_STATIC_ID) {
                    Connector.sendMessage(new GMStaticObjectChange('ADD_OBJECT', [this.createStaticData(x, z, type)]))
                } else if (CAVERN_BIOME_STATIC_IDS.has(type)) {
                    Connector.sendMessage(new GMStaticObjectChange('ADD_OBJECT', [{x, z, type}]))
                } else {
                    const objects = StaticsManager.getObjectsOnTile(x, z, CAVERN_BIOME_STATIC_IDS)
                    const editable = StaticsManager.getSpiderNestAt(x, z)
                        ?? objects.find(object => object.type === TRASH_PILE_STATIC_ID)
                        ?? objects.find(object => object.type === CAVERN_ARCHWAY_STATIC_ID)
                    if (editable) this.beginStaticEdit(editable)
                    else this.clearStaticSelection()
                }
                return
            }
            if (this.groundCoverTool.value) {
                const {x, z} = markerPos
                const block = WorldDataManager.worldDataMap.get(MyPlayer.worldId)?.blockMap[x]?.[z]
                if (Renderer.environmentType !== 'outdoor' || !block || block.type <= 0 || block.type >= WATER_BLOCK_TYPE) return
                const tool = this.groundCoverTool.value
                if (tool === 'force' && block.type === TerrainEnum1.TERRAIN_ROCK.index) return
                Connector.sendMessage(new GMEditGroundCover({worldId: MyPlayer.worldId, x, z, mode: tool === 'exclude' ? undefined : tool}))
                return
            }
            const tree = TreeManager.getTreeAt(markerPos.x, markerPos.z)
            const source = this.editingTree.value
            if (this.movingTree.value && source) {
                const {x: toX, z: toZ} = markerPos
                const tile = WorldDataManager.getBlockMap()[toX]?.[toZ]
                if (MyPlayer.worldTransitionPending || tree || !tile || tile.type <= 0 || tile.type >= WATER_BLOCK_TYPE) return
                const original = TreeManager.getTreeAt(source.x, source.z)
                if (original) {
                    Connector.sendMessage(new GMStaticObjectChange('MOVE_TREE', [{...source, type: original.type, toX, toZ}]))
                }
                this.editingTree.value = null
                return
            }
            this.editingTree.value = null
            if (this.selectedTree.value === -1 && this.selectedShrub.value === -1) {
                const {x, z} = markerPos
                if (tree) this.deleteTree(x, z)
                else this.requestStaticDelete(x, z)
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
            if (this.selectedStatic.value === CAVERN_CRYSTAL_STATIC_ID && (this.placingStatic || this.movingStatic.value)
                && (Renderer.environmentType !== 'indoor' || !crystalFace(WorldDataManager.getBlockMap(), x, z, this.crystalPlacement))) return
            if (this.movingStatic.value) {
                this.moveSelectedStatic(x, z)
                return
            }
            if (extendSelection && this.tab === GmTabs.WALLS_AND_FENCES_EDIT) {
                const wall = StaticsManager.getStoneWallAt(x, z)
                if (wall) this.toggleStoneWallSelection(wall)
                return
            }
            const objects = this.placingStatic ? [] : StaticsManager.getObjectsOnTile(x, z, staticTypes)
            const picked = this.staticPickTile.value
            const selected = picked?.x === x && picked.z === z ? selectedStaticMarkerObject.value : null
            const index = selected && this.tab === GmTabs.STATICS_EDIT ? objects.indexOf(selected) : -1
            const object = objects[index + 1] ?? objects[0]
            if (object) {
                this.beginStaticEdit(object, {x, z})
            } else if (this.editingStatic.value) {
                this.clearStaticSelection()
            } else {
                const wallsAndFences = this.tab === GmTabs.WALLS_AND_FENCES_EDIT
                const type = wallsAndFences ? this.selectedWallFence.value : this.selectedStatic.value
                if (type > 0) {
                    if (type === WALL_TORCH_STATIC_ID || type === CAVERN_CRYSTAL_STATIC_ID) {
                        const existing = StaticsManager.getObjectsOnTile(x, z, staticTypes)
                            .find(object => object.type === type && object.position.x === x && object.position.z === z)
                        if (existing) {
                            this.beginStaticEdit(existing)
                            return
                        }
                        this.pendingWallObject = {worldId: MyPlayer.worldId, x, z, type}
                    }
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
            const {kind, materialId, weapon} = this.guardEquipment.value
            Connector.sendMessage(new GMNpcAction('CREATE', {
                x: markerPos.x,
                z: markerPos.z,
                name: name,
                type: this.selectedNpcType.value,
                ...(this.selectedNpcType.value === 'guard' && {guard: {kind, materialId}, equipment: {weapon}}),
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
    ...gmStaticTools,

    get activeStaticTypes() {
        if (this.tab === GmTabs.WALLS_AND_FENCES_EDIT) return WALL_FENCE_STATIC_IDS
        if (this.tab === GmTabs.STATICS_EDIT) return GENERAL_STATIC_IDS
        return null
    },

    get placingStatic(): boolean {
        return this.tab === GmTabs.STATICS_EDIT && this.selectedStatic.value > 0 && !this.editingStatic.value
    },
    ...gmBuildingTools,

    onFrame(timeRate: number, actualTime: number) {
        if (MyPlayer.myChar?.godmode) return
        if (this.gmPanelVisible.value) WorldAreaPreview.update()
        else WorldAreaPreview.clear()
        if (this.tab === GmTabs.SPAWNS_EDIT) {
            GMSpawns.onFrame(timeRate, actualTime)
        }
        // Selection animations can upload instance buffers and rebuild building shadows.
        if (actualTime < this.nextSelectionPreviewTime) return
        this.nextSelectionPreviewTime = actualTime + SELECTION_PREVIEW_INTERVAL_MS

        if (this.tab === GmTabs.STATICS_EDIT) {
            const pos = MyPlayer.myChar?.pos
            const block = pos && Renderer.environmentType === 'indoor'
                ? WorldDataManager.worldDataMap.get(MyPlayer.worldId)?.blockMap[Math.round(pos.x)]?.[Math.round(pos.z)]
                : undefined
            this.currentCavernBiome.value = block && !isCavernGap(block.type)
                ? cavernTerrainForType(block.type)?.biome ?? 0 : undefined
        }

        const editingBiome = this.gmPanelVisible.value && this.tab === GmTabs.BIOME_EDIT
        const deletingStatics = editingBiome
            && this.selectedTree.value === -1 && this.selectedShrub.value === -1
        const marker = GMSceneManager.hoverBlockMarker
        const hoveredTreeTile = deletingStatics && !this.indoorTerrain.value && marker?.isEnabled()
            && TreeManager.getTreeAt(marker.position.x, marker.position.z) ? marker.position : null
        const staticTypes = this.activeStaticTypes
        StaticsManager.updateSelectionPreview(
            marker?.isEnabled() === true && ((deletingStatics && !hoveredTreeTile)
                || (this.gmPanelVisible.value && staticTypes !== null && this.staticHoverActive && !this.placingStatic && !this.movingStatic.value)),
            Math.round(marker?.position.x ?? 0),
            Math.round(marker?.position.z ?? 0),
            actualTime,
            deletingStatics && this.indoorTerrain.value ? CAVERN_BIOME_STATIC_IDS : staticTypes ?? undefined,
            staticTypes && this.editingStatic.value ? selectedStaticMarkerObject.value : null,
        )
        TreeManager.updateSelectionPreview(
            editingBiome && !this.indoorTerrain.value ? hoveredTreeTile ?? this.editingTree.value : null,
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

    shiftPressed(pressed: boolean) {
        this.shiftKeyPressed.value = pressed
    },

    affectedSizeChanged(size: number) {
        this.affectedSize.value = size
        GMSceneManager.setHoverBlockMarkerSize(size)
    },

    updateStaticMarkerFootprint() {
        if (!this.activeStaticTypes) return

        const movingObject = this.movingStatic.value ? selectedStaticMarkerObject.value : null
        if (movingObject) {
            GMSceneManager.setHoverBlockMarkerFootprint(rectangularFootprint(movingObject.getSizeX(), movingObject.getSizeZ()))
            return
        }

        if (this.tab === GmTabs.WALLS_AND_FENCES_EDIT) {
            if (this.selectedWallFence.value === WOODEN_PIER_STATIC_ID && !this.editingStatic.value) {
                const meta = {length: this.pierLength.value, orientation: this.pierOrientation.value}
                GMSceneManager.setHoverBlockMarkerFootprint(rectangularFootprint(woodenPierSize(meta, 'X'), woodenPierSize(meta, 'Z')))
                return
            }
            const metadata: CemeteryFenceMetadata | undefined = this.selectedWallFence.value === CEMETERY_IRON_FENCE_STATIC_ID && !this.editingStatic.value
                ? {
                    orientation: this.palisadeOrientation.value === 'X' ? 'X' : 'Z',
                    corner: this.cemeteryFenceIsCorner.value ? DEFAULT_CEMETERY_FENCE_CORNER : undefined,
                    length: 2,
                }
                : undefined
            GMSceneManager.setHoverBlockMarkerFootprint(rectangularFootprint(
                cemeteryFenceSize(metadata, 'X'), cemeteryFenceSize(metadata, 'Z'),
            ))
            return
        }

        const objectInfo = this.editingStatic.value ? undefined : StaticObjectsCodebook.get(this.selectedStatic.value)
        if (!objectInfo) {
            GMSceneManager.setHoverBlockMarkerFootprint([{x: 0, z: 0}])
            return
        }

        if (this.selectedStatic.value === STONE_OBSTACLE_STATIC_ID) {
            const metadata = {length: this.stoneObstacleLength.value, orientation: this.stoneObstacleOrientation.value}
            GMSceneManager.setHoverBlockMarkerFootprint(rectangularFootprint(
                stoneObstacleSize(metadata, 'X'), stoneObstacleSize(metadata, 'Z'),
            ))
            return
        }

        if (this.selectedStatic.value === STONE_ENTRANCE_STATIC_ID && Renderer.environmentType === 'indoor' && this.passage.value) {
            GMSceneManager.setHoverBlockMarkerFootprint(rectangularFootprint(4, 4))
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
        const scale = primitiveCampScale(this.selectedStatic.value, this.primitiveCampSize.value)
        GMSceneManager.setHoverBlockMarkerFootprint(rectangularFootprint(sizeX * scale, sizeZ * scale))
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

    ...gmTabTools,
    ...gmWorldCommands,
    ...gmEntityCommands,
    guardEquipment: ref<GuardUniform & {weapon: ReturnType<typeof defaultGuardWeapon>}>({
        kind: 'fighter', materialId: 1, weapon: defaultGuardWeapon('fighter'),
    }),
}

watch(GMManager.gmPanelVisible, visible => {
    if (!visible) {
        GMManager.setPictureMode(false)
        GMManager.groundCoverTool.value = null
        WorldRenderer.hideGroundCoverMarkers()
    }
})

watch(() => GMManager.groundCoverTool.value === 'stones', () => WorldRenderer.refreshGroundCoverMarkers())

watch(GMManager.movingStatic, moving => {
    if (!moving) GMManager.crystalMovePlacement.value = null
}, {flush: 'sync'})
watch(GMManager.editingTree, () => { GMManager.movingTree.value = false }, {flush: 'sync'})

watch([GMManager.indoorTerrain, GMManager.selectedShrub, GMManager.cavernArchwayLength, GMManager.cavernArchwayOrientation],
    ([indoor, type, length, orientation], [, previousType]) => {
        if (GMManager.tab !== GmTabs.BIOME_EDIT) return
        if (!indoor) {
            const size = StaticObjectsCodebook.get(type)?.size ?? 1
            GMSceneManager.setHoverBlockMarkerFootprint(rectangularFootprint(size, size))
        } else if (type === CAVERN_ARCHWAY_STATIC_ID) {
            GMSceneManager.setHoverBlockMarkerFootprint(Array.from({length: length + 2}, (_, i) =>
                orientation === 'X' ? {x: i - 1, z: 0} : {x: 0, z: i - 1}))
        } else if (previousType === CAVERN_ARCHWAY_STATIC_ID) {
            GMSceneManager.setHoverBlockMarkerSize(1)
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
    const changes = Object.fromEntries(Object.entries(attributes).filter(([key, value]) => {
        if (value === previousMeta?.[key]) return false
        if (key === 'mountHeight') return typeof value === 'number' && Math.abs(value) <= 10
        if (target.type === WALL_TORCH_STATIC_ID) {
            if (key === 'offsetX' || key === 'offsetZ') return typeof value === 'number' && Math.abs(value) <= WALL_TORCH_OFFSET_LIMIT
            if (key === 'rotationX' || key === 'rotationY' || key === 'rotationZ') return Number.isFinite(value)
        }
        return true
    }))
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

const selectedStaticMarkerObject = computed(() => {
    const selected = GMManager.editingStatic.value
    if (!selected) return null
    StaticsManager.objectsRevision.value
    const {x, z} = selected.position
    const stack = StaticsManager.staticsByTile.get(`${x};${z}`)
    return stack ? Array.from(stack).find(object => object.type === selected.type) ?? selected : selected
})

// A multi-tile object's origin can differ from the tile shared with other props.
export const pickedStaticObjects = computed(() => {
    const tile = GMManager.staticPickTile.value
    if (!tile || GMManager.tab !== GmTabs.STATICS_EDIT) return []
    StaticsManager.objectsRevision.value
    return StaticsManager.getObjectsOnTile(tile.x, tile.z, GENERAL_STATIC_IDS)
})
export const pickedStaticIndex = computed(() => {
    const object = selectedStaticMarkerObject.value
    return object ? pickedStaticObjects.value.indexOf(object) : -1
})

watch([selectedStaticMarkerObject, GMManager.selectedStoneWallTiles], ([object, walls]) => {
    if (walls.length > 1 || !object) {
        GMSceneManager.showSelectedStaticTiles(walls)
        return
    }
    const {x, z} = object.position
    GMSceneManager.showSelectedStaticTiles(rectangularFootprint(object.getSizeX(), object.getSizeZ())
        .map(offset => ({x: x + offset.x, z: z + offset.z})))
})


export { selectedStoneWallAttributes } from './gmStaticTools'

watch([
    selectedStaticMarkerObject,
    GMManager.movingStatic,
    GMManager.selectedStatic,
    GMManager.selectedWallFence,
    GMManager.palisadeOrientation,
    GMManager.cemeteryFenceIsCorner,
    GMManager.campObjectFacing,
    GMManager.primitiveCampLantern,
    GMManager.primitiveCampSize,
    GMManager.primitiveCampDiagonal,
    GMManager.primitiveCampFenceStyle,
    GMManager.logPileLength,
    GMManager.benchFur,
    GMManager.pierLength,
    GMManager.pierOrientation,
    GMManager.stoneObstacleLength,
    GMManager.stoneObstacleOrientation,
    GMManager.entranceFacing,
    GMManager.passage,
], () => GMManager.updateStaticMarkerFootprint())

watch([
    GMManager.selectedBuildingType,
    GMManager.buildingFacing,
    GMManager.buildingWidth,
    GMManager.buildingDepth,
], () => GMManager.updateBuildingMarkerFootprint())

export * from './gmObjectTypes'
export { stoneWallAttributeValues, validStoneWallBounds } from './gmStoneWallAttributes'
