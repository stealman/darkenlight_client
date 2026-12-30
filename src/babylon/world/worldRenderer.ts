import {
    Color3,
    Matrix,
    Mesh,
    MeshBuilder,
    Scene,
    StandardMaterial,
    TransformNode, Vector2, Vector3,
} from '@babylonjs/core'
import { Builder } from '@/babylon/builder'
import { Materials, TerrainEnum1 } from '@/babylon/materials'
import { TreeManager } from '@/babylon/world/treeManager'
import { treeSnowFootprintInRegion, treeSnowRegion } from '@/babylon/world/trees/treeGroundSurface'
import { updateWorldInstanceBuffers } from '@/babylon/world/worldInstanceBuffers'
import { TerrainManager, WATER_BLOCK_TYPE } from '@/babylon/world/terrainManager'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { GMSpawns } from '@/gm/GmSpawns'
import { GMManager, GmTabs } from '@/gm/GM'
import { Lights } from '@/babylon/scene/lights'
import { ViewportManager } from '@/utils/viewport'
import { WorldDataManager } from '@/data/worldDataManager'
import { TargetingManager } from '@/gui/targettingManager'
import { MyPlayer } from '@/data/myPlayer'
import { createEntranceSnowCoverMask, sameSnowMask } from '@/babylon/world/snowCoverMask'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { FoggyAreaManager } from '@/babylon/world/foggyAreaManager'
import { GMFoggyAreas } from '@/gm/GmFoggyAreas'
import { EquipmentDecorationsManager } from '@/babylon/world/equipmentDecorationsManager'
import { Settings } from '@/settings/settings'
import { TerrainDebrisManager } from '@/babylon/world/terrainDebrisManager'
import { StoneBatch } from '@/babylon/world/stoneBatch'
import { taperedBlockBatches } from '@/babylon/world/taperedBlockBatch'
import { createTowerCutoutMaterial, MasonryBatch, masonryBatches } from '@/babylon/world/masonryBatch'
import { TowerCutouts } from './statics/towerCutouts'
import { GreyveinThornBatch } from './trees/greyveinThorn'
import { StaticFireParticleManager } from './statics/staticFireParticleManager'
import { staticShapeBatches, staticShapeCasters } from '@/babylon/world/staticPrismBatch'
import { StaticSunShadowBoxes } from './sunShadowProxyBatch'
import { isSnowRoof, outdoorSurfaceHeight } from '@/babylon/world/terrainRoofShape'
import {
    GROUND_WEAR_HIGH_HEIGHT, GROUND_WEAR_MEDIUM_HEIGHT, SNOW_CONTACT_MAX_HEIGHT, StaticTerrainContact,
} from '@/babylon/world/statics/staticTerrainContact'
import type { DampContact } from '@/babylon/world/statics/staticTerrainContact'
import { configureStaticBlockDamage, markJoinedStoneEdges } from '@/babylon/world/statics/staticBlockDamage'

// The viewport already renders a four-tile reserve. On touch devices, keep one
// tile of that reserve instead of rebuilding every world buffer on every tile.
const TOUCH_WORLD_RENDER_STEP_TILES = 2
const STATIC_TERRAIN_CONTACT_ENABLED = true

function updateGroundMarkers(parent: TransformNode, mesh: Mesh | null, name: string, color: string, matrices: Matrix[]) {
    if (!matrices.length) {
        mesh?.setEnabled(false)
        return mesh
    }
    if (!mesh) {
        const scene = parent.getScene()
        mesh = MeshBuilder.CreateGround(name, {width: 0.96, height: 0.96}, scene)
        mesh.parent = parent
        mesh.isPickable = false
        const material = new StandardMaterial(name, scene)
        material.disableLighting = true
        material.emissiveColor = Color3.FromHexString(color)
        material.alpha = 0.26
        mesh.material = material
    }
    updateWorldInstanceBuffers(mesh, matrices, [])
    mesh.setEnabled(true)
    return mesh
}

export interface StaticBaseContact {
    height: number
    snowHeight: number | undefined
}

export interface StaticBlockContactTarget {
    prefab: Prefab | null
    contact: StaticTerrainContact | null
}

export const WorldRenderer = {
    towerCutouts: undefined as TowerCutouts | undefined,
    snowCoverMask: new Set<number>(),
    block1: null as SymmetricBlock | null,
    staticTerrainContact: null as StaticTerrainContact | null,
    translucentPlane: null as SymmetricBlock | null,
    worldParentNode: null as TransformNode | null,
    grassExclusionMarkers: null as Mesh | null,
    stoneExclusionMarkers: null as Mesh | null,
    forcedGrassMarkers: null as Mesh | null,

    lastPos: null as Vector3 | null,
    pendingStreamingRender: false,
    pendingOutdoorStage: null as 'scenery' | 'trees' | null,
    pendingTreeGround: undefined as (() => void) | undefined,

    async initialize(scene: Scene) {
        this.lastPos = null
        this.pendingStreamingRender = false
        this.pendingOutdoorStage = null
        this.pendingTreeGround = undefined
        this.grassExclusionMarkers?.dispose(false, true)
        this.grassExclusionMarkers = null
        this.stoneExclusionMarkers?.dispose(false, true)
        this.stoneExclusionMarkers = null
        this.forcedGrassMarkers?.dispose(false, true)
        this.forcedGrassMarkers = null
        this.worldParentNode = new TransformNode("worldNode", scene)

        // Global blocks
        const blockMaterial = this.createStaticBlockMaterial(scene, !Settings.isDetalLevelLow())
        this.block1 = new SymmetricBlock(Builder.createWrappedBlock(scene, this.worldParentNode), blockMaterial)
        this.block1.mesh.doNotSyncBoundingInfo = true
        this.block1.mesh.receiveShadows = true


        this.translucentPlane = new SymmetricBlock(Builder.createHorizontalPlane(scene, this.worldParentNode, 1, 0), Materials.blockMatTrans!)
        this.translucentPlane.mesh.doNotSyncBoundingInfo = true
        this.translucentPlane.mesh.receiveShadows = true
        StoneBatch.initialize(scene, this.worldParentNode, Settings.isDetalLevelHigh())
        for (const {batch} of [...taperedBlockBatches, ...masonryBatches, ...staticShapeBatches]) {
            batch.initialize(scene, this.worldParentNode, this.staticTerrainContact !== null)
        }
        if (Settings.isShadowsEnabled()) StaticSunShadowBoxes.initialize(scene, this.worldParentNode)

        // Initialize managers
        await TerrainManager.initialize(scene)
        this.towerCutouts = new TowerCutouts(MasonryBatch.prefab!, () => createTowerCutoutMaterial(GreyveinThornBatch.reveal))
        await TreeManager.initialize(scene, this.worldParentNode)
        StaticsManager.initialize(scene)
        BuildingManager.initialize(scene, this.worldParentNode)
        FoggyAreaManager.initialize(scene)

        Lights.addShadowCaster(this.block1.mesh, true, true)
        Lights.addShadowCaster(StoneBatch.prefab!.mesh, true, true, false, true, undefined, false, false)
        for (const {batch, castsSunShadow} of [...taperedBlockBatches, ...masonryBatches, ...staticShapeCasters]) {
            Lights.addShadowCaster(batch.prefab!.mesh, true, true, false, true, undefined, false, castsSunShadow)
        }
        // Transparent/alpha world geometry is not a local static-light caster.
    },

    checkRenderWorld() {
        const {x, y, z} = MyPlayer.myChar.pos
        const outdoor = TerrainManager.usesOutdoorTerrain()
        const renderStep = outdoor ? (Settings.isPhoneOrTablet() ? TOUCH_WORLD_RENDER_STEP_TILES : 1) : 3
        const renderDue = this.lastPos == null
            || Math.abs(Math.round(x) - this.lastPos.x) >= renderStep
            || Math.abs(Math.round(z) - this.lastPos.z) >= renderStep
        if (renderDue || this.pendingStreamingRender) {
            if (ViewportManager.viewPortInitialized) {
                WorldDataManager.fetchWorldDataIfNeeded()
                const stepX = Math.abs(x - (this.lastPos?.x ?? Infinity))
                const stepZ = Math.abs(z - (this.lastPos?.z ?? Infinity))
                if (outdoor && Math.max(stepX, stepZ) <= renderStep + 1) {
                    if (this.pendingOutdoorStage) return false
                    // The viewport reserve covers two frames of normal movement.
                    // Keep the terrain, static batches and tree uploads on separate frames.
                    this.renderTerrain(true, renderDue ? undefined : this.lastPos ?? undefined)
                    this.pendingStreamingRender = false
                    this.pendingOutdoorStage = 'scenery'
                } else {
                    this.renderWorld()
                }
                TargetingManager.resetCycleIndex()
                if (renderDue) {
                    this.lastPos ??= new Vector3()
                    this.lastPos.set(Math.round(x), Math.round(y), Math.round(z))
                }
                return true
            }
        }
        return false
    },

    requestStreamingRender() {
        if (TerrainManager.usesOutdoorTerrain()) this.pendingStreamingRender = true
        else this.renderWorld()
    },

    refreshTreeRendering() {
        this.renderTrees(TerrainManager.usesOutdoorTerrain())
        Lights.invalidateStaticShadowMaps()
    },

    renderTrees(outdoor: boolean, deferGround = false) {
        const sampleSurface = outdoor && !GMManager.blockTerrain.value ? TerrainManager.outdoorTerrain?.sampleSurface : undefined
        const footprints = TreeManager.renderTrees(outdoor, StaticsManager.visibleShrubs, sampleSurface)
        let region = TreeManager.snowRegion
        const playerPosition = MyPlayer.myChar?.pos
        if (outdoor && !Lights.indoor && playerPosition && StaticsManager.shrubs.size) {
            region ??= treeSnowRegion(playerPosition.x, playerPosition.z, ViewportManager)
            const map = WorldDataManager.getBlockMap()
            // Include the window reserve so sliding it keeps all previously painted texels valid.
            for (const shrub of StaticsManager.shrubs) {
                if (!treeSnowFootprintInRegion(shrub.snowFootprint, region)) continue
                const foot = shrub.getSnowFootprint(map, this.snowCoverMask, sampleSurface)
                if (foot) footprints.push(foot)
            }
        }
        const revision = TreeManager.collisionGrid.revision + TreeManager.stumpRevision
            + StaticsManager.shrubSnowRevision + BuildingManager.floorTilesRevision
        this.pendingTreeGround = undefined
        if (deferGround && footprints.length) {
            // The tree manager gathers footprints in a reusable array.
            const snapshot = footprints.slice()
            this.pendingTreeGround = () => TerrainManager.outdoorTerrain?.updateTreeSnow(snapshot, region, revision)
        } else {
            TerrainManager.outdoorTerrain?.updateTreeSnow(footprints, region, revision)
        }
    },

    flushMovementRendering() {
        if (!ViewportManager.viewPortInitialized) return
        if (!TerrainManager.usesOutdoorTerrain()) {
            if (TerrainManager.cavernTerrain?.flushUpload()) {
                StaticsManager.refreshCavernSurfaceScenery()
                EquipmentDecorationsManager.refreshTerrainHeights()
            }
            return
        }
        if (this.pendingOutdoorStage === 'scenery') {
            this.renderWorld(true)
            return
        }
        if (this.pendingOutdoorStage === 'trees') {
            this.pendingOutdoorStage = null
            this.renderTrees(true, true)
            Lights.invalidateStaticShadowMaps()
            return
        }
        if (TerrainManager.outdoorTerrain?.flushPreparedRegions()) return
        const update = this.pendingTreeGround
        this.pendingTreeGround = undefined
        if (update) update()
        else if (!TerrainManager.flushContactShadow()) TerrainManager.outdoorTerrain?.prepareFrame()
    },

    isTerrainReadyAtPlayer() {
        const {x, z} = MyPlayer.myChar.pos
        return TerrainManager.usesOutdoorTerrain() || TerrainManager.cavernTerrain?.isReadyAt(x, z) === true
    },

    /**
     * Renders the world around the player
     */
    renderWorld(outdoorTerrainReady = false) {
        this.pendingOutdoorStage = outdoorTerrainReady ? 'trees' : null
        if (!outdoorTerrainReady) this.pendingStreamingRender = false
        this.block1!.clearMatrices()
        this.staticTerrainContact?.clear()
        this.translucentPlane!.clearMatrices()
        StoneBatch.clear()
        this.towerCutouts?.reset()
        const staticBatches = [...taperedBlockBatches, ...masonryBatches, ...staticShapeBatches]
        for (const {batch} of staticBatches) batch.clear()
        StaticSunShadowBoxes.walls.length = 0
        // Render terrain
        const outdoorTerrain = outdoorTerrainReady || this.renderTerrain()
        StaticsManager.prepareRender()

        // Render trees
        if (!outdoorTerrainReady) this.renderTrees(outdoorTerrain)

        // Render statics
        // Visibility and render captures were prepared before terrain contact shadows.
        StaticsManager.primitiveCamp?.clear()
        StaticsManager.renderObjects(true)
        TreeManager.renderStumps(outdoorTerrain && !GMManager.blockTerrain.value ? TerrainManager.outdoorTerrain?.sampleSurface : undefined)
        if (outdoorTerrain) TerrainDebrisManager.render()

        // Buildings own their meshes so they can later fade independently.
        BuildingManager.renderBuildings()
        StaticsManager.primitiveCamp?.flush()
        StaticFireParticleManager.flush()

        // Runtime chunks are wider than the visual viewport. Keep loaded
        // equipment decorations in memory, but only submit visible ones to
        // the shared equipment thin-instance meshes.
        EquipmentDecorationsManager.refreshVisibility()

        StoneBatch.flush()
        for (const {batch} of staticBatches) batch.flush()
        FoggyAreaManager.refreshVisibleAreas()

        if (GMManager.gmPanelVisible.value && GMManager.tab === GmTabs.SPAWNS_EDIT) {
            GMSpawns.renderSpawnMarkers()
        }
        if (GMManager.gmPanelVisible.value && GMManager.tab === GmTabs.FOG_EDIT) {
            GMFoggyAreas.renderMarkers()
        }
        this.refreshGroundCoverMarkers()

        this.block1!.setThinInstanceBuffers()
        this.staticTerrainContact?.upload(this.block1!.mesh, this.block1!.matrices.length)


        this.translucentPlane!.setThinInstanceBuffers()

        // Refresh cached shadow maps once all instance buffers are ready.
        // During outdoor movement the tree upload finishes on the next frame.
        if (!outdoorTerrainReady) Lights.invalidateStaticShadowMaps()

        // Static light slots are excluded from ordinary scene meshes and are
        // attached explicitly. Keep this registration separate from shader
        // warm-up so fireplaces and torches continue to illuminate terrain.
        Lights.registerSharedLightMesh(this.block1!.mesh)
        Lights.registerSharedLightMesh(this.translucentPlane!.mesh)
        Lights.registerSharedLightMesh(StoneBatch.prefab!.mesh)
        for (const {batch} of staticBatches) Lights.registerSharedLightMesh(batch.prefab!.mesh)
    },

    renderTerrain(deferContactShadow = false, center?: Vector3) {
        const snowCoverMask = createEntranceSnowCoverMask(StaticsManager.dungeonEntrances, WorldDataManager.getBlockMap().length)
        if (!sameSnowMask(this.snowCoverMask, snowCoverMask)) this.snowCoverMask = snowCoverMask
        return TerrainManager.renderTerrain(this.snowCoverMask, deferContactShadow, center, GMManager.blockTerrain.value)
    },

    hideGroundCoverMarkers() {
        this.grassExclusionMarkers?.setEnabled(false)
        this.forcedGrassMarkers?.setEnabled(false)
        this.stoneExclusionMarkers?.setEnabled(false)
    },

    refreshGroundCoverMarkers() {
        const parent = this.worldParentNode
        if (!parent || !MyPlayer.myChar || Lights.indoor || !GMManager.gmPanelVisible.value || GMManager.tab !== GmTabs.BIOME_EDIT) {
            this.hideGroundCoverMarkers()
            return
        }
        const world = WorldDataManager.worldDataMap.get(MyPlayer.worldId)
        const stones = GMManager.groundCoverTool.value === 'stones'
        if (!world || (stones ? !world.noStoneTiles.size : !world.noGrassTiles.size && !world.forcedGrassTiles.size)) {
            this.hideGroundCoverMarkers()
            return
        }
        const center = MyPlayer.myChar.getPositionRounded()
        const markerMatrix = (tile: number, size: number) => {
            const x = Math.floor(tile / world.worldSize), z = tile % world.worldSize
            const block = world.blockMap[x]?.[z]
            if (!block || block.type <= 0 || block.type >= WATER_BLOCK_TYPE
                || !ViewportManager.isPointInVisibleMatrix(x, z, 2, block.totalHeight, 0, center)) return
            const surface = TerrainManager.outdoorTerrain?.sampleSurface
            const height = surface?.(x, z) ?? block.totalHeight
            const matrix = Matrix.Scaling(size, 1, size).setTranslationFromFloats(x, height + 0.065, z)
            if (surface && height !== block.totalHeight) {
                const half = size / 2
                const riseX = (surface(x + half, z) ?? height) - (surface(x - half, z) ?? height)
                const riseZ = (surface(x, z + half) ?? height) - (surface(x, z - half) ?? height)
                matrix.setRowFromFloats(0, size, riseX, 0, 0)
                matrix.setRowFromFloats(2, 0, riseZ, size, 0)
            }
            return matrix
        }
        if (stones) {
            this.grassExclusionMarkers?.setEnabled(false)
            this.forcedGrassMarkers?.setEnabled(false)
            const orange: Matrix[] = []
            for (const tile of world.noStoneTiles) {
                const matrix = markerMatrix(tile, 1)
                if (matrix) orange.push(matrix)
            }
            this.stoneExclusionMarkers = updateGroundMarkers(parent, this.stoneExclusionMarkers, 'stoneExclusionMarkers', '#FF8A14', orange)
            return
        }
        this.stoneExclusionMarkers?.setEnabled(false)
        const red: Matrix[] = [], blue: Matrix[] = []
        for (const tile of world.noGrassTiles) {
            const matrix = markerMatrix(tile, 1)
            if (matrix) red.push(matrix)
        }
        for (const [tile, level] of world.forcedGrassTiles) {
            const matrix = markerMatrix(tile, 0.4 + 0.12 * level)
            if (matrix) blue.push(matrix)
        }
        this.grassExclusionMarkers = updateGroundMarkers(parent, this.grassExclusionMarkers, 'grassExclusionMarkers', '#E62938', red)
        this.forcedGrassMarkers = updateGroundMarkers(parent, this.forcedGrassMarkers, 'forcedGrassMarkers', '#277EF0', blue)
    },

    createStaticBlockMaterial(scene: Scene, terrainContact: boolean) {
        this.staticTerrainContact = null
        if (!terrainContact || !STATIC_TERRAIN_CONTACT_ENABLED) return Materials.blockMat1!
        const material = Materials.createBlockMat1(scene)
        material.maxSimultaneousLights = Materials.blockMat1!.maxSimultaneousLights
        this.staticTerrainContact = new StaticTerrainContact(material)
        configureStaticBlockDamage(material)
        return material
    },

    prepareStaticBlockDamage(start: number) {
        const contact = this.staticTerrainContact
        const batch = this.block1!
        if (!contact) return
        if (batch.matrices.length - start >= 2) {
            markJoinedStoneEdges(batch.matrices, batch.uvData, start, (index, mask) => contact.markJoinedEdges(index, mask))
        }
    },

    addTerrainContactBlock(matrix: Matrix, uv: Vector2, blendGroundLighting = false, snowReach = 4 / 3,
        damp?: DampContact, baseContact?: StaticBaseContact, target?: StaticBlockContactTarget, contactPoint?: Vector3,
        snowProfile?: DampContact) {
        const batch = target?.prefab ?? this.block1!
        const contact = target ? target.contact : this.staticTerrainContact
        const index = batch.matrices.length
        batch.matrices.push(matrix)
        batch.uvData.push(uv)
        if (!contact) return

        if (baseContact) {
            if (baseContact.snowHeight !== undefined) {
                contact.addSnow(index, baseContact.snowHeight, snowReach, blendGroundLighting, snowProfile)
            } else if (damp) {
                contact.addDamp(index, baseContact.height, damp)
            }
            return
        }
        if (snowReach <= 0 && !damp) return

        const m = matrix.m
        const foot = contactPoint?.y ?? (m[13] - m[5] * 0.5 - 0.5) // The wrapped mesh sits half a unit lower.
        const groundMossWithTop = damp === 'woodTopAndGroundMoss'
        const woodTop = groundMossWithTop ? 'woodTopWithMoss' : undefined
        // The top weathers even when the foot has no contact with soil or snow.
        if (woodTop) {
            contact.addDamp(index, foot, woodTop)
        }
        if (damp === 'wellRoofMoss') {
            // The eave is the low end of the panel's local X axis on its upper face.
            const eaveHeight = foot + m[5] - Math.abs(m[1]) * 0.5
            contact.addDamp(index, eaveHeight, damp)
            return
        }
        if (damp === 'wellRim') {
            contact.addDamp(index, foot, damp)
            return
        }
        // Upright parts use the center of the lower cap. A horizontal part supplies its contact point.
        const x = Math.round(contactPoint?.x ?? (m[12] - m[4] * 0.5))
        const z = Math.round(contactPoint?.z ?? (m[14] - m[6] * 0.5))
        const snowHeight = this.getSnowSurfaceHeight(x, z)
        const edgeDamp = damp === 'walkableEdges' ? damp : undefined
        if (snowReach > 0 && snowHeight !== undefined && Math.abs(foot - snowHeight) <= 0.15) {
            contact.addSnow(index, snowHeight, snowReach, blendGroundLighting,
                snowProfile ?? woodTop ?? edgeDamp)
        } else if (edgeDamp) {
            contact.addDamp(index, foot, edgeDamp)
        } else if (damp && snowHeight === undefined && !Lights.indoor) {
            const tile = WorldDataManager.getBlockMap()[x]?.[z]
            if (!tile || tile.type <= 0 || tile.type >= WATER_BLOCK_TYPE) return
            const type = tile.type
            const floor = BuildingManager.getFloorHeightAtTile(x, z)
            if ((damp === 'moss' || groundMossWithTop) && (tile.stonePath || tile.beigeStonePath || floor > 0
                || (type !== TerrainEnum1.TERRAIN_GRASS.index && type !== TerrainEnum1.TERRAIN_GRASS_WINTER.index
                    && type !== TerrainEnum1.TERRAIN_DIRT.index && type !== TerrainEnum1.TERRAIN_MUDDY_DIRT.index))) return
            const terrainHeight = outdoorSurfaceHeight(tile)
            if (terrainHeight !== undefined && Math.abs(foot - (terrainHeight + floor)) <= 0.15) {
                contact.addDamp(index, terrainHeight + floor, damp)
            }
        }
    },

    addWeatheredBlock(matrix: Matrix, uv: Vector2, anchor: Vector3, wear: number,
        options?: {snowReach?: number, blendGroundLighting?: boolean, includeMaskedSnow?: boolean,
            target?: StaticBlockContactTarget, sampleAtCenter?: boolean, highGroundWear?: DampContact,
            snowProfile?: DampContact, groundDamp?: DampContact}) {
        const target = options?.target
        const batch = target?.prefab ?? this.block1!
        const index = batch.matrices.length
        batch.matrices.push(matrix)
        batch.uvData.push(uv)
        const contact = target ? target.contact : this.staticTerrainContact
        if (!contact || Lights.indoor) return

        const m = matrix.m
        const fromCenter = options?.sampleAtCenter ? 0 : 0.5
        const x = Math.round(m[12] - m[4] * fromCenter)
        const z = Math.round(m[14] - m[6] * fromCenter)
        const tile = WorldDataManager.getBlockMap()[x]?.[z]
        if (!tile || tile.type <= 0 || tile.type >= WATER_BLOCK_TYPE || tile.stonePath || tile.beigeStonePath
            || BuildingManager.hasFloorAtTile(x, z)) return
        const height = outdoorSurfaceHeight(tile)!
        if (Math.abs(anchor.y - height) > 0.15) return

        const bottom = m[13] - 0.5 - (Math.abs(m[1]) + Math.abs(m[5]) + Math.abs(m[9])) * 0.5
        if (tile.snowed) {
            const snowReach = options?.snowReach ?? 1.4
            if (snowReach > 0 && bottom < height + SNOW_CONTACT_MAX_HEIGHT * snowReach
                && (options?.includeMaskedSnow ? isSnowRoof(tile) : this.getSnowSurfaceHeight(x, z) !== undefined)) {
                contact.addSnow(index, height, snowReach, options?.blendGroundLighting ?? true, options?.snowProfile)
            }
        } else if (options?.groundDamp) {
            if (Math.abs(bottom - height) <= 0.15) {
                contact.addDamp(index, height, options.groundDamp)
            }
        } else if (wear > 0) {
            const damp = tile.type === TerrainEnum1.TERRAIN_MUDDY_DIRT.index ? 1
                : tile.type === TerrainEnum1.TERRAIN_GRASS_WINTER.index ? 0.63 : 0
            const high = Settings.isDetalLevelHigh()
            const reach = high ? GROUND_WEAR_HIGH_HEIGHT : GROUND_WEAR_MEDIUM_HEIGHT
            if (damp && bottom < height + reach) {
                const seed = Math.sin(anchor.x * 91.7 + anchor.z * 37.3) * 43758.5453
                const variation = 0.38 + (seed - Math.floor(seed)) * 0.83
                contact.addDamp(index, height, high ? options?.highGroundWear ?? 'groundWearHigh' : 'groundWear',
                    Math.min(1.5, wear * damp * variation))
            }
        }
    },

    getSnowContactHeight(x: number, z: number) {
        if (this.staticTerrainContact) return this.getSnowSurfaceHeight(x, z)
    },

    getMuddyDirtContactHeight(x: number, z: number) {
        if (!this.staticTerrainContact || Lights.indoor) return
        const tile = WorldDataManager.getBlockMap()[x]?.[z]
        if (!tile || tile.type !== TerrainEnum1.TERRAIN_MUDDY_DIRT.index || tile.snowed
            || tile.stonePath || tile.beigeStonePath || BuildingManager.hasFloorAtTile(x, z)) return
        return outdoorSurfaceHeight(tile)
    },

    boneSnowInset({x, y, z}: Vector3) {
        const snow = this.getSnowSurfaceHeight(Math.round(x), Math.round(z))
        if (snow === undefined) return 0
        const surface = TerrainManager.outdoorTerrain?.sampleSurface(x, z) ?? snow
        return Math.abs(y - surface) < .05 ? .032 : 0
    },

    getSnowSurfaceHeight(x: number, z: number) {
        if (Lights.indoor) return
        const map = WorldDataManager.getBlockMap()
        const tile = map[x]?.[z]
        if (!tile || !isSnowRoof(tile) || tile.stonePath || tile.beigeStonePath
            || this.snowCoverMask.has(x * map.length + z) || BuildingManager.hasFloorAtTile(x, z)) return
        return outdoorSurfaceHeight(tile)
    },
}

export class Prefab {
    mesh: Mesh
    matrices: Matrix[] = []
    uvData: Vector2[] = []
    matrixBuffer: Float32Array = new Float32Array(0)

    constructor(mesh: Mesh, readonly usesInstanceUvs = true) {
        this.mesh = mesh
        this.mesh.doNotSyncBoundingInfo = true
    }

    clearMatrices() {
        this.matrices = []
        this.uvData = []
    }

    setThinInstanceBuffers() {
        this.matrixBuffer = updateWorldInstanceBuffers(this.mesh, this.matrices, this.usesInstanceUvs ? this.uvData : null)
    }
}

export class SymmetricBlock {
    mesh: Mesh
    matrices: Matrix[] = []
    uvData: Vector2[] = []
    matrixBuffer: Float32Array = new Float32Array(0)

    constructor(mesh: Mesh, material: PBRCustomMaterial) {
        this.mesh = mesh
        this.mesh.material = material
        this.mesh.setEnabled(false)
    }

    clearMatrices() {
        this.matrices = []
        this.uvData = []
    }

    setThinInstanceBuffers() {
        this.matrixBuffer = updateWorldInstanceBuffers(this.mesh, this.matrices, this.uvData)
        // Babylon draws the source mesh itself when a batch has no instances.
        this.mesh.setEnabled(this.matrices.length > 0)
    }
}
