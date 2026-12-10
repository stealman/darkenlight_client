import { Camera, Matrix, Mesh, MeshBuilder, PBRMaterial, Scene, TransformNode, Vector2, Vector3 } from '@babylonjs/core'
import { Materials } from '@/babylon/materials'
import { WorldData, WorldDataManager } from '@/data/worldDataManager'
import { Lights } from '@/babylon/scene/lights'
import { MyPlayer } from '@/data/myPlayer'
import type { Ray } from '@babylonjs/core'
import { segmentAabbHitDistance } from '@/babylon/geometryUtils'
import { TargetingManager } from '@/gui/targettingManager'
import { Settings } from '@/settings/settings'
import { updateWorldInstanceBuffers } from '@/babylon/world/worldInstanceBuffers'
import { TerrainManager } from '../terrainManager'
import { createSunShadowGable, StaticSunShadowBoxes } from '../sunShadowProxyBatch'
import type { SunShadowProxyBatch } from '../sunShadowProxyBatch'
import { HumanHouseBatch } from './humanHouseBatch'
import { HUMAN_HOUSE_WIDTH } from './humanHouseLayout'
import { getHouseVisibility } from './houseVisibility'
import { projectScreenReveal } from '../screenReveal'
import type { ContactShadowFootprint, ContactShadowView } from '../terrainContactShadow'
import { OutdoorInstanceBatch } from '../outdoorInstanceBatch'
import type { OutdoorInstance } from '../outdoorInstanceBatch'
import { appendPavingAttributes, createSimpleHouseFloorPavingMesh, createStonePathRenderer, PAVING_INSTANCE_ATTRIBUTE } from '../stonePathRenderer'
import { StepMarksRenderer } from '../stepMarksRenderer'
import { type BuildingData, HOUSE_DEPTH, HUMAN_HOUSE_TYPE, SHED_TYPE, STONE_MAUSOLEUM_TYPE, CABIN_TYPE, MAUSOLEUM_SIZE, MAUSOLEUM_PILLAR_SIZE, MAUSOLEUM_WALL_THICKNESS, FLOOR_HEIGHT, WALL_THICKNESS, PILLAR_SIZE, MAUSOLEUM_SHADOW_HEIGHT, addBuildingShadowCaster, FADED_ALPHA, type BuildingPrefabs, type BuildingFloor, createBuildingFloor } from './buildingGeometry'
import { GabledBuildingView } from './gabledBuildingView'
import { PrimitiveCampBuildingView } from './primitiveCampBuildingView'
import { isPrimitiveDwelling } from '@game/world/buildings/primitiveDwelling'
import { StaticsManager } from '../statics/staticsManager'
import { CabinView } from './cabinView'
import { HumanHouseView, ShedView } from './humanBuildingViews'
import { MausoleumView } from './mausoleumView'
import { createCabinPrefab } from './cabinPrefab'

type ModernBuilding = HumanHouseView | ShedView | PrimitiveCampBuildingView
type RenderedBuilding = ModernBuilding | CabinView | MausoleumView

function isModernBuilding(building: RenderedBuilding): building is ModernBuilding {
    return building instanceof HumanHouseView || building instanceof ShedView || building instanceof PrimitiveCampBuildingView
}

const MAX_CACHED_BUILDINGS = 16
const buildingGeometryKey = (data: BuildingData) => JSON.stringify([
    data.tp, data.x, data.z, data.facing, data.width, data.depth, data.shedHighSide,
    data.shedSideFills?.['+X'], data.shedSideFills?.['-X'],
    data.shedSideFills?.['+Z'], data.shedSideFills?.['-Z'],
    data.appearance,
])

export const BuildingManager = {
    buildings: new Map<number, RenderedBuilding>(),
    cachedBuildings: new Map<number, RenderedBuilding>(),
    floorTiles: new Map<string, RenderedBuilding>(),
    floorTilesRevision: 0,
    collisionTiles: new Map<string, Set<RenderedBuilding>>(),
    humanHouses: null as HumanHouseBatch | null,
    humanHouseFloor: null as BuildingFloor | null,
    houseVisibility: null as ReturnType<typeof getHouseVisibility> | null,
    houseRevealCenter: Vector3.Zero(),
    houseRevealProjection: Vector3.Zero(),
    cabinPrefabs: null as BuildingPrefabs | null,
    mausoleumFloor: null as BuildingFloor | null,
    opaqueBatchMesh: null as Mesh | null,
    gableSunShadows: null as SunShadowProxyBatch | null,
    glassBatchMesh: null as Mesh | null,
    floorBatch: null as OutdoorInstanceBatch | null,
    detailedFloor: true,
    floorViews: new Map<GabledBuildingView | MausoleumView, {world?: WorldData, revision?: number, height: number, instances: OutdoorInstance[]}>(),
    fadeMaterial: null as PBRMaterial | null,
    parent: null as TransformNode | null,
    occlusionCheckIntervalFrames: 10,
    occlusionCheckFrame: 0,
    selectionPreviewBuilding: null as RenderedBuilding | null,
    selectionPreviewStartTime: 0,
    renderLegacyBuildings: false,

    initialize(scene: Scene, parent: TransformNode, renderLegacyBuildings = false) {
        this.renderLegacyBuildings = renderLegacyBuildings
        this.cachedBuildings.clear()
        this.floorViews.clear()
        this.floorBatch = null
        this.detailedFloor = !Settings.isDetalLevelLow()
        this.parent = parent
        this.humanHouses = null
        this.houseVisibility = getHouseVisibility(scene)
        this.houseVisibility.reset()
        this.gableSunShadows = renderLegacyBuildings && StaticSunShadowBoxes.batch?.scene === scene ? createSunShadowGable(scene, parent) : null
        const gableSunShadows = this.gableSunShadows
        scene.onDisposeObservable.addOnce(() => {
            if (this.gableSunShadows === gableSunShadows) this.gableSunShadows = null
        })
        // Offset building occlusion from entity and tree visibility passes.
        this.occlusionCheckFrame = 5
        Lights.enableTransparentShadowCasters()
        const fadeMaterial = Materials.createBlockMat1(scene)
        fadeMaterial.name = 'building_faded_material'
        fadeMaterial.alpha = 1
        fadeMaterial.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND
        this.fadeMaterial = fadeMaterial
        this.humanHouseFloor = createBuildingFloor(HUMAN_HOUSE_WIDTH, HOUSE_DEPTH, WALL_THICKNESS, PILLAR_SIZE, this.detailedFloor, true)
        this.cabinPrefabs = createCabinPrefab(scene, this.fadeMaterial, this.detailedFloor)
        this.mausoleumFloor = createBuildingFloor(MAUSOLEUM_SIZE, MAUSOLEUM_SIZE, MAUSOLEUM_WALL_THICKNESS,
            MAUSOLEUM_PILLAR_SIZE, this.detailedFloor)
        this.opaqueBatchMesh = this.glassBatchMesh = null
        if (!renderLegacyBuildings) return
        this.opaqueBatchMesh = MeshBuilder.CreateBox('buildingOpaqueBlockBatch', {width: 1, height: 1, depth: 1, wrap: true}, scene)
        this.opaqueBatchMesh.parent = parent
        this.opaqueBatchMesh.position.y = -0.5
        this.opaqueBatchMesh.material = Materials.blockMat1!
        this.opaqueBatchMesh.isPickable = false
        this.opaqueBatchMesh.alwaysSelectAsActiveMesh = true
        this.opaqueBatchMesh.doNotSyncBoundingInfo = true
        this.opaqueBatchMesh.receiveShadows = true
        this.opaqueBatchMesh.setEnabled(false)
        Lights.registerSharedLightMesh(this.opaqueBatchMesh)
        addBuildingShadowCaster(this.opaqueBatchMesh)
        this.glassBatchMesh = MeshBuilder.CreatePlane('buildingGlassBatch', {width: 1, height: 1}, scene)
        this.glassBatchMesh.parent = parent
        this.glassBatchMesh.material = Materials.blockMatTrans!
        this.glassBatchMesh.isPickable = false
        this.glassBatchMesh.alwaysSelectAsActiveMesh = true
        this.glassBatchMesh.doNotSyncBoundingInfo = true
        this.glassBatchMesh.setEnabled(false)
        Lights.registerSharedLightMesh(this.glassBatchMesh)
    },

    async warmUpFadeShader() {
        if (!this.renderLegacyBuildings) return
        const source = this.cabinPrefabs?.roof
        if (source == null || this.parent == null || this.fadeMaterial == null) {
            return
        }

        const mesh = source.clone('building_faded_shader_warmup', this.parent)
        if (mesh == null) {
            return
        }
        mesh.material = this.fadeMaterial
        mesh.visibility = FADED_ALPHA
        mesh.isPickable = false
        mesh.setEnabled(false)
        Lights.registerSharedLightMesh(mesh)
        addBuildingShadowCaster(mesh)
        try {
            await this.fadeMaterial.forceCompilationAsync(mesh)
        } finally {
            Lights.unregisterSharedLightMesh(mesh)
            Lights.removeShadowCaster(mesh, true, true)
            mesh.dispose(false, false)
        }
    },

    consumeBuildings(data: BuildingData[]) {
        data.forEach((building) => this.addBuilding(building))
    },

    addBuilding(data: BuildingData) {
        if ((data.tp !== HUMAN_HOUSE_TYPE && data.tp !== SHED_TYPE && data.tp !== STONE_MAUSOLEUM_TYPE && data.tp !== CABIN_TYPE && !isPrimitiveDwelling(data.tp))
            || this.buildings.has(data.id) || !this.cabinPrefabs || !this.parent || !this.fadeMaterial) {
            return
        }
        let building = this.cachedBuildings.get(data.id)
        if (building) {
            this.cachedBuildings.delete(data.id)
            if (buildingGeometryKey(building.data) !== buildingGeometryKey(data)) {
                building.dispose()
                building = undefined
            } else {
                Object.assign(building.data, data)
                building.data.doorOpen = building instanceof PrimitiveCampBuildingView || data.doorOpen === true
                if (!isModernBuilding(building)) building.shouldOcclusionFade = false
                building.setPreviewYOffset(0)
                building.recountYPosition()
                // Snap to the server's current door/fade state without playing
                // sounds for changes that happened while the chunk was absent.
                if (building instanceof GabledBuildingView || building instanceof MausoleumView) {
                    building.playCloseSoundWhenClosed = false
                }
                if (!(building instanceof PrimitiveCampBuildingView)) building.updateDoorAnimation(1)
                if (!isModernBuilding(building)) building.updateFade(1, false, false)
            }
        }
        if (!building && (data.tp === HUMAN_HOUSE_TYPE || data.tp === SHED_TYPE)) {
            if (!this.humanHouses) {
                this.humanHouses = new HumanHouseBatch(this.parent.getScene(), this.parent)
                for (const {mesh} of [this.humanHouses.timber, this.humanHouses.glass, this.humanHouses.stone.prefab!]) {
                    Lights.registerSharedLightMesh(mesh)
                }
            }
            building = data.tp === SHED_TYPE ? new ShedView(data, this.humanHouses)
                : new HumanHouseView(data, this.humanHouseFloor!, this.humanHouses)
        }
        if (!building && isPrimitiveDwelling(data.tp)) building = new PrimitiveCampBuildingView(data, data.tp)
        building ??= data.tp === STONE_MAUSOLEUM_TYPE ? new MausoleumView(data, this.parent, this.fadeMaterial, this.mausoleumFloor!, this.renderLegacyBuildings)
                : new CabinView(data, this.cabinPrefabs, this.parent, this.fadeMaterial, this.renderLegacyBuildings)
        this.buildings.set(data.id, building)
        const floorTiles = building.getFloorTiles()
        if (floorTiles.length > 0) {
            this.floorTilesRevision++
        }
        floorTiles.forEach((tile) => this.floorTiles.set(`${tile.x};${tile.z}`, building))
        building.getCollisionIndexTiles().forEach((tile) => {
            const key = `${tile.x};${tile.z}`
            if (!this.collisionTiles.has(key)) this.collisionTiles.set(key, new Set())
            this.collisionTiles.get(key)!.add(building)
        })
    },

    removeBuildings(data: BuildingData[]) {
        // Only chunk eviction retains geometry. Explicit building deletion
        // must still dispose it immediately, including an inactive cached view.
        data.forEach((building) => this.removeBuilding(building.id, true))
    },

    removeBuilding(id: number, retainGeometry = false) {
        const cached = this.cachedBuildings.get(id)
        if (cached && !retainGeometry) {
            cached.dispose()
            this.cachedBuildings.delete(id)
        }
        const building = this.buildings.get(id)
        if (!building) return
        if (this.selectionPreviewBuilding === building) this.selectionPreviewBuilding = null
        building.getFloorTiles().forEach((tile) => {
            const key = `${tile.x};${tile.z}`
            if (this.floorTiles.get(key) === building) {
                this.floorTiles.delete(key)
                this.floorTilesRevision++
            }
        })
        building.getCollisionIndexTiles().forEach((tile) => {
            const key = `${tile.x};${tile.z}`
            this.collisionTiles.get(key)?.delete(building)
            if (this.collisionTiles.get(key)?.size === 0) this.collisionTiles.delete(key)
        })
        if (retainGeometry) {
            building.setVisible(false)
            this.cachedBuildings.set(id, building)
            if (this.cachedBuildings.size > MAX_CACHED_BUILDINGS) {
                const oldestId = this.cachedBuildings.keys().next().value!
                this.cachedBuildings.get(oldestId)!.dispose()
                this.cachedBuildings.delete(oldestId)
            }
        } else {
            building.dispose()
        }
        this.buildings.delete(id)
    },

    getBuildingOnTile(x: number, z: number): BuildingData | null {
        const building = Array.from(this.buildings.values()).find((candidate) => {
            return x >= candidate.data.x && x < candidate.data.x + candidate.getWidth()
                && z >= candidate.data.z && z < candidate.data.z + candidate.getDepth()
        })
        return building?.data ?? null
    },

    getBuildingOnRay(ray: Ray, maxDistance = ray.length): BuildingData | null {
        const minimum = Vector3.Zero(), maximum = Vector3.Zero()
        let closest: BuildingData | null = null
        for (const building of this.buildings.values()) {
            if (!building.visible) continue
            const {x, z} = building.data
            const groundY = building instanceof ShedView ? building.groundY
                : building instanceof GabledBuildingView ? building.position.y : building.roofMesh.position.y
            const top = isModernBuilding(building) ? building.roofTopY : groundY + 3.5
            minimum.set(x - 0.85, groundY, z - 0.85)
            maximum.set(x + building.getWidth() - 0.15, top, z + building.getDepth() - 0.15)
            const distance = segmentAabbHitDistance(ray.origin, ray.direction, maxDistance, minimum, maximum)
            if (distance < maxDistance) {
                maxDistance = distance
                closest = building.data
            }
        }
        return closest
    },

    updateSelectionPreview(active: boolean, x: number, z: number, time: number) {
        const target = active
            ? Array.from(this.buildings.values()).find((candidate) => {
                return x >= candidate.data.x && x < candidate.data.x + candidate.getWidth()
                    && z >= candidate.data.z && z < candidate.data.z + candidate.getDepth()
            }) ?? null
            : null
        let changed = false
        if (target !== this.selectionPreviewBuilding) {
            changed = this.selectionPreviewBuilding?.setPreviewYOffset(0) === true || changed
            this.selectionPreviewBuilding = target
            this.selectionPreviewStartTime = time
        }
        if (target) {
            const elapsed = time - this.selectionPreviewStartTime
            const offset = ((Math.sin((elapsed * 0.008) - (Math.PI / 2)) + 1) * 0.5) * 0.175
            changed = target.setPreviewYOffset(offset) || changed
        }
        if (changed) {
            this.rebuildOpaqueBatch()
            this.refreshSunShadows()
        }
    },

    getFloorHeightAtTile(x: number, z: number) {
        return this.floorTiles.has(`${x};${z}`) ? FLOOR_HEIGHT : 0
    },

    hasFloorAtTile(x: number, z: number) {
        return this.floorTiles.has(`${x};${z}`)
    },

    getClosestDoorIdInDistance(position: Vector3, maxDistance: number) {
        let closestId: number | null = null
        let closestDistanceSquared = maxDistance * maxDistance
        this.buildings.forEach((building) => {
            if (building instanceof PrimitiveCampBuildingView) return
            const door = building.getDoorPosition()
            if (!door) return
            const dx = position.x - door.x
            const dz = position.z - door.z
            const distanceSquared = dx * dx + dz * dz
            if (distanceSquared <= closestDistanceSquared) {
                closestDistanceSquared = distanceSquared
                closestId = building.data.id
            }
        })
        return closestId
    },

    setDoorOpen(id: number, open: boolean) {
        const building = this.buildings.get(id)
        if (!(building instanceof PrimitiveCampBuildingView)) building?.setDoorOpen(open)
    },

    getPointInBuilding(x: number, z: number, size: number, coveredBlocks: {x: number, z: number}[]) {
        const candidates = new Set<RenderedBuilding>()
        coveredBlocks.forEach((tile) => {
            this.collisionTiles.get(`${tile.x};${tile.z}`)?.forEach((building) => candidates.add(building))
        })
        for (const building of candidates) {
            if (building.isPointInCollision(x, z, size)) {
                return building.getCollisionCenter()
            }
        }
        return null
    },

    recountYPositions() {
        this.buildings.forEach((building) => building.recountYPosition())
        this.rebuildOpaqueBatch()
        this.refreshSunShadows()
    },

    onFrame(timeRate: number, camera: Camera | null) {
        const playerX = MyPlayer.myChar?.pos.x ?? null
        const playerZ = MyPlayer.myChar?.pos.z ?? null
        const selectedTarget = TargetingManager.selectedTarget
        const selectedTargetX = selectedTarget != null && selectedTarget !== MyPlayer.myChar
            ? selectedTarget.pos.x
            : null
        const selectedTargetZ = selectedTarget != null && selectedTarget !== MyPlayer.myChar
            ? selectedTarget.pos.z
            : null
        if (this.renderLegacyBuildings && ++this.occlusionCheckFrame >= this.occlusionCheckIntervalFrames) {
            this.occlusionCheckFrame = 0
            this.updateOcclusion(camera)
        }
        let playerInsideBuilding = false
        let rebuildOpaqueBatch = false
        let hasVisibleDwelling = false
        const house = this.houseVisibility
        house?.interior.set(-2, -2)
        this.buildings.forEach((building) => {
            const playerInside = playerX != null
                && playerZ != null
                && building.containsInteriorPoint(playerX, playerZ)
            const selectedTargetInside = selectedTargetX != null
                && selectedTargetZ != null
                && building.containsInteriorPoint(selectedTargetX, selectedTargetZ)
            playerInsideBuilding ||= playerInside && building.affectsInteriorLighting()
            if (isModernBuilding(building)) {
                if (building instanceof PrimitiveCampBuildingView) hasVisibleDwelling ||= building.visible
                else building.updateDoorAnimation(timeRate)
                const slot = building.renderSlot
                if (house && camera && slot >= 0 && (playerInside || selectedTargetInside)) {
                    const walls = building.nearWalls(camera)
                    if (playerInside) {
                        house.interior.x = slot
                        house.nearWalls.x = walls
                    }
                    if (selectedTargetInside) {
                        house.interior.y = slot
                        house.nearWalls.y = walls
                    }
                }
            } else if (this.renderLegacyBuildings) {
                rebuildOpaqueBatch = building.updateDoorAnimation(timeRate) || rebuildOpaqueBatch
                rebuildOpaqueBatch = building.updateFade(timeRate, playerInside, selectedTargetInside) || rebuildOpaqueBatch
            }
        })
        if (house) {
            house.player.z = house.target.z = 0
            if (camera && (hasVisibleDwelling || this.humanHouses?.timber.mesh.thinInstanceCount) && MyPlayer.myChar) {
                const {houseRevealCenter: center, houseRevealProjection: projection} = this
                center.copyFrom(MyPlayer.myModel?.node.getAbsolutePosition() ?? MyPlayer.myChar.pos)
                center.y += MyPlayer.myChar.getModelHeight() * 0.5
                projectScreenReveal(camera, center, house.interior.x >= 0 ? 1.66 : 1.12, house.player, projection)
                if (selectedTargetX != null && selectedTarget) {
                    center.copyFrom(selectedTarget.pos)
                    center.y += selectedTarget.getModelHeight() * 0.5
                    projectScreenReveal(camera, center, house.interior.y >= 0 ? 1.66 : 1.12, house.target, projection)
                }
            }
        }
        if (rebuildOpaqueBatch) this.rebuildOpaqueBatch()
        Lights.setInsideBuilding(playerInsideBuilding)
        this.humanHouses?.updateCutouts(camera)
        StaticsManager.primitiveCamp?.updateCutouts(camera)
    },

    updateOcclusion(camera: Camera | null) {
        if (camera == null || MyPlayer.myModel == null) {
            for (const building of this.buildings.values()) {
                if (!isModernBuilding(building)) building.shouldOcclusionFade = false
            }
            return
        }

        const cameraPosition = camera.globalPosition
        const playerCenter = MyPlayer.myModel.node.getAbsolutePosition().clone()
        playerCenter.y += MyPlayer.myChar.getModelHeight() / 2
        const occlusionTargets = [playerCenter]
        const selectedTarget = TargetingManager.selectedTarget
        if (selectedTarget != null && selectedTarget !== MyPlayer.myChar) {
            occlusionTargets.push(new Vector3(
                selectedTarget.pos.x,
                selectedTarget.pos.y + (selectedTarget.getModelHeight() / 2),
                selectedTarget.pos.z,
            ))
        }
        const segments = occlusionTargets.map(target => {
            const direction = target.subtract(cameraPosition)
            const distance = direction.length()
            if (distance > 0) direction.scaleInPlace(1 / distance)
            return { direction, distance }
        }).filter(segment => segment.distance > 0)

        this.buildings.forEach((building) => {
            if (isModernBuilding(building)) return
            building.shouldOcclusionFade = building.isVisible()
                && segments.some(segment => building.intersectsOcclusionSegment(
                    cameraPosition,
                    segment.direction,
                    segment.distance,
                ))
        })
    },

    getBuildingFloorShadowFootprints(view: ContactShadowView): ContactShadowFootprint[] {
        const footprints: ContactShadowFootprint[] = []
        const map = WorldDataManager.getBlockMap()
        for (const building of this.buildings.values()) {
            if (building instanceof ShedView) continue
            if (!this.renderLegacyBuildings && !(building instanceof HumanHouseView)) continue
            const {x, z} = building.data
            const height = map[x]?.[z]?.height
            if (height === undefined || x > view.maxX || z > view.maxZ
                || x + building.getWidth() < view.minX || z + building.getDepth() < view.minZ) continue

            for (const footprint of building.floor.shadows) {
                const a = building.localTileToWorld(footprint.minX, footprint.minZ)
                const b = building.localTileToWorld(footprint.maxX, footprint.maxZ)
                footprints.push({minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
                    minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z), height, reach: footprint.reach})
            }
        }
        return footprints
    },

    renderBuildings() {
        const world = WorldDataManager.worldDataMap.get(MyPlayer.worldId)
        this.humanHouses?.clear()
        const camp = StaticsManager.primitiveCamp
        this.buildings.forEach((building) => {
            const modern = isModernBuilding(building)
            building.setVisible((this.renderLegacyBuildings || modern) && building.isVisible())
            if (!modern || !building.visible) return
            if (building instanceof PrimitiveCampBuildingView) {
                if (camp) building.appendBatchedDwelling(camp, world?.blockMap ?? [])
            } else building.appendBatchedHouse(world?.blockMap ?? [])
        })
        this.humanHouses?.flush()
        this.rebuildOpaqueBatch()
        this.refreshSunShadows()
    },

    refreshSunShadows() {
        const gables = this.gableSunShadows
        if (!gables) return
        const boxes = StaticSunShadowBoxes.buildings
        boxes.length = 0
        gables.clear()
        if (!Lights.indoor) {
            for (const building of this.buildings.values()) {
                if (!building.visible || isModernBuilding(building)) continue
                if (building instanceof CabinView) {
                    building.appendSunShadowProxies(gables)
                    continue
                }
                const width = building.getWidth(), depth = building.getDepth()
                const height = MAUSOLEUM_SHADOW_HEIGHT
                const overhang = 0.25
                const {x, z} = building.data
                boxes.push(Matrix.Scaling(width + 2 * overhang, height, depth + 2 * overhang)
                    .setTranslationFromFloats(x + (width - 1) / 2, building.roofMesh.position.y + height / 2, z + (depth - 1) / 2))
            }
        }
        StaticSunShadowBoxes.flush()
        gables.flush()
    },

    rebuildOpaqueBatch() {
        if (!this.opaqueBatchMesh || !this.glassBatchMesh) {
            this.updateFloorBatch()
            return
        }
        const matrices: Matrix[] = []
        const uvData: Vector2[] = []
        const glassMatrices: Matrix[] = []
        const glassUvData: Vector2[] = []
        this.buildings.forEach((building) => {
            if (!isModernBuilding(building)) building.appendBatchedBlocks(matrices, uvData)
            if (building instanceof CabinView) building.appendBatchedGlass(glassMatrices, glassUvData)
        })
        updateWorldInstanceBuffers(this.opaqueBatchMesh, matrices, uvData)
        updateWorldInstanceBuffers(this.glassBatchMesh, glassMatrices, glassUvData)
        this.opaqueBatchMesh.setEnabled(matrices.length > 0)
        this.glassBatchMesh.setEnabled(glassMatrices.length > 0)
        this.updateFloorBatch()
    },

    updateFloorBatch() {
        const world = WorldDataManager.worldDataMap.get(MyPlayer.worldId)
        const revision = this.detailedFloor ? world?.renderRevision : undefined
        for (const [building, view] of this.floorViews) {
            if (building.visible && this.buildings.get(building.data.id) === building
                && view.world === world && view.revision === revision && view.height === building.floorTransform.position.y) continue
            for (const instance of view.instances) instance.batch.remove(instance)
            this.floorViews.delete(building)
        }
        for (const building of this.buildings.values()) {
            if (building instanceof ShedView || building instanceof PrimitiveCampBuildingView || !building.visible || this.floorViews.has(building)) continue
            if (!this.floorBatch && this.parent) {
                const scene = this.parent.getScene()
                let mesh: Mesh
                if (this.detailedFloor) {
                    const floor = createStonePathRenderer(scene, this.parent, true)
                    const terrainMarks = StepMarksRenderer.field
                    terrainMarks?.configure(floor.material)
                    TerrainManager.contactShadow?.configure(floor.material, !!terrainMarks)
                    mesh = floor.mesh
                } else {
                    mesh = createSimpleHouseFloorPavingMesh(scene, this.parent)
                }
                mesh.alwaysSelectAsActiveMesh = true
                Lights.registerSharedLightMesh(mesh)
                mesh.onDisposeObservable.addOnce(() => Lights.unregisterSharedLightMesh(mesh))
                this.floorBatch = new OutdoorInstanceBatch(mesh)
            }
            const batch = this.floorBatch
            if (!batch) continue
            const {position, rotation} = building.floorTransform
            const transform = Matrix.RotationY(rotation.y).multiply(Matrix.Translation(position.x, position.y, position.z))
            const uv = Vector2.Zero()
            const pavingData: number[] = []
            const attributes = this.detailedFloor
                ? [{kind: PAVING_INSTANCE_ATTRIBUTE, stride: 4, values: pavingData}] : building.floor.colors
            const instances = building.floor.paving.map(({stone, matrix}, index) => {
                const placed = matrix.multiply(transform)
                if (this.detailedFloor) {
                    const terrain = world?.blockMap[Math.round(placed.m[12])]?.[Math.round(placed.m[14])]?.type ?? 0
                    appendPavingAttributes(pavingData, stone, terrain)
                }
                return {batch, matrix: placed, uv, attributes, index, slot: -1}
            })
            for (const instance of instances) batch.add(instance)
            this.floorViews.set(building, {world, revision, height: position.y, instances})
        }
        this.floorBatch?.flush()
    },

    clearWorld() {
        Lights.setInsideBuilding(false)
        this.houseVisibility?.reset()
        this.humanHouses?.clear()
        this.humanHouses?.flush()
        this.selectionPreviewBuilding = null
        this.buildings.forEach((building) => building.dispose())
        this.buildings.clear()
        this.cachedBuildings.forEach((building) => building.dispose())
        this.cachedBuildings.clear()
        this.floorTiles.clear()
        this.floorTilesRevision++
        this.collisionTiles.clear()
        this.rebuildOpaqueBatch()
        this.refreshSunShadows()
    },
}

export type { BuildingData } from './buildingGeometry'
