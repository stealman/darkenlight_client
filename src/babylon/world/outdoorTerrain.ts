import { BoundingInfo, Frustum, Matrix, TransformNode, Vector3, type AbstractMesh, type Mesh } from '@babylonjs/core'
import type { Observer, Plane } from '@babylonjs/core'
import { MapBlock } from '@/data/worldDataManager'
import type { WorldData } from '@/data/worldDataManager'
import { Lights } from '@/babylon/scene/lights'
import { ViewportManager } from '@/utils/viewport'
import { Settings } from '@/settings/settings'
import { TerrainEnum1 } from '@/babylon/materials'
import { TERRAIN_ATLAS_REGION_SIZE } from './terrainAtlasPlacement'
import { getTreeGroundSurface } from './trees/treeGroundSurface'
import type { TreeSnowFootprint, TreeSnowRegion } from './trees/treeGroundSurface'
import { visitBakedPaving } from './terrainRenderData'
import type { TerrainRenderData } from './terrainRenderData'
import { createTerrainSurfaceRenderer } from '@/adminUtils/terrainSurfaceRenderer'
import { terrainWithoutSnow } from '@/adminUtils/terrainLocalTransitions'
import { createTerrainFoliageRenderer } from '@/adminUtils/terrainFoliageRenderer'
import { createGrassRenderer, GAME_GRASS_ENABLED, GRASS_MAX_BEND } from './grassRenderer'
import type { GrassTuft } from './grassRenderer'
import { createForcedGrassTufts, getGrassSources } from './grassPlacement'
import { createForestFloor } from './forestFloor'
import { BuildingManager } from './buildings/buildingManager'
import { StaticsManager } from './statics/staticsManager'
import { TreeManager } from './treeManager'
import { WATER_BLOCK_TYPE } from './terrainManager'
import { sameSnowMask } from './snowCoverMask'
import { OutdoorInstanceBatch } from './outdoorInstanceBatch'
import type { IdlePreparation } from '../scene/idlePreparation'
import type { OutdoorInstance } from './outdoorInstanceBatch'
import { PBRCustomMaterial } from '@babylonjs/materials'
import type { TerrainContactShadow } from './terrainContactShadow'
import { createOutdoorPaving } from './outdoorPaving'
import { TERRAIN_SNOW_SURFACE } from './terrainTransitionField'
import { visitPavingStones } from './stonePathLayout'
import type { PavingStone } from './stonePathLayout'
import { outdoorSurfaceHeight } from './terrainRoofShape'
import type { TerrainStepField } from './terrainStepField'
import { configureTerrainSlopeNormals, TERRAIN_SLOPE_NORMALS } from '@/adminUtils/terrainPreviewBatch'
import type { TerrainInstanceAttribute } from '@/adminUtils/terrainPreviewBatch'
import { createTerrainPreviewSlopes } from '@/adminUtils/terrainPreviewSlopes'
import type { TerrainPreviewSlopes } from '@/adminUtils/terrainPreviewSlopes'
import { hasTerrainSlopeSteps, isTerrainSlopeBank, prepareTerrainSlopeField, TERRAIN_SLOPE_BORDER } from './terrainSlopeProfiles'
import { isSlopeOccupied, packTerrainSlopeWindow, setSlopeOccupied } from './terrainSlopeData'
import type { BakedTerrainSlopes } from './terrainSlopeData'


const REGION_SIZE = TERRAIN_ATLAS_REGION_SIZE
const GRASS_TILE_RANGE = 20
const TERRAIN_CACHE_REGIONS = 320
const TERRAIN_WARM_MARGIN = REGION_SIZE * 2

type GrassTile = {x: number, z: number, tufts: GrassTuft[], minimum: Vector3, maximum: Vector3}
type GrassOverrides = Pick<WorldData, 'noGrassTiles' | 'forcedGrassTiles'>
type SlopeInputs = {terrain: Uint32Array, occupied: Uint8Array}
type CachedSlope = {inputs: SlopeInputs} & (
    {baked: true} | {baked: false, data: BakedTerrainSlopes}
)
type VisibleTile = {seen: number, faces?: OutdoorInstance[], foliage?: OutdoorInstance[], grass?: GrassTile}
type TerrainPatch = {key: number, span: number, faces: OutdoorInstance[]}
type Region = {
    blocks: MapBlock[]
    hiddenSnow: number[]
    faces: (OutdoorInstance[] | undefined)[]
    patches: (TerrainPatch | undefined)[]
    used: number
    map: MapBlock[][]
    left: number
    top: number
    visible: number[]
    foliage?: (OutdoorInstance[] | undefined)[]
    litterBeds?: {x: number, z: number, radiusSquared: number}[]
    grass?: (GrassTile | undefined)[]
    foliageKey?: string
    buildingRevision?: number
    treeRevision?: number
    stumpRevision?: number
    staticRevision?: number
    revision?: number
    snowRevision: number
    hasPaving: boolean
    snowEdges?: Map<number, number[]>
    occupancyRevision: string
    slopes?: TerrainPreviewSlopes
}

function replaceInstances(previous?: OutdoorInstance[], next?: OutdoorInstance[]) {
    if (previous === next) return
    if (previous) for (const instance of previous) instance.batch.remove(instance)
    if (next) for (const instance of next) instance.batch.add(instance)
}

function grassTileInView({minimum, maximum}: GrassTile, planes: Plane[], padding: number) {
    for (const {normal, d} of planes) {
        // Test the corner farthest inside each plane instead of testing every root or corner.
        const x = normal.x >= 0 ? maximum.x + padding : minimum.x - padding
        const y = normal.y >= 0 ? maximum.y : minimum.y
        const z = normal.z >= 0 ? maximum.z + padding : minimum.z - padding
        if (x * normal.x + y * normal.y + z * normal.z + d < 0) return false
    }
    return true
}

function addGrassTuft(tile: GrassTile | undefined, x: number, z: number, tuft: GrassTuft,
    footprintRadius: number, bladeHeight: number): GrassTile {
    tile ??= {x, z, tufts: [], minimum: new Vector3(Infinity, Infinity, Infinity),
        maximum: new Vector3(-Infinity, -Infinity, -Infinity)}
    const m = tuft.matrix.m
    const radius = footprintRadius * Math.hypot(m[0], m[2])
    tile.minimum.set(Math.min(tile.minimum.x, m[12] - radius), Math.min(tile.minimum.y, m[13]),
        Math.min(tile.minimum.z, m[14] - radius))
    tile.maximum.set(Math.max(tile.maximum.x, m[12] + radius), Math.max(tile.maximum.y, m[13] + bladeHeight * m[5]),
        Math.max(tile.maximum.z, m[14] + radius))
    tile.tufts.push(tuft)
    return tile
}

type TerrainView = {minX: number, minZ: number, maxX: number, maxZ: number}

export function createOutdoorTerrain(parent: TransformNode, fixedView?: TerrainView, contactShadow?: TerrainContactShadow,
    terrainSteps?: TerrainStepField) {
    const terrain = new TransformNode('outdoorTerrain', parent.getScene())
    terrain.parent = parent
    const lowDetail = Settings.isDetalLevelLow()
    const detailedPaving = Settings.detailLevel.paving === 'detailed'
    const treeGround = getTreeGroundSurface(parent.getScene())
    const renderer = createTerrainSurfaceRenderer(parent.getScene(), terrain, new Vector3(0, 0, 1), undefined, detailedPaving,
        {steps: terrainSteps})
    const batches = new Map<Mesh, OutdoorInstanceBatch>()
    const nearbySurfaces = new Set<Mesh>()
    const registerSurface = (mesh: Mesh) => {
        const material = mesh.material
        if (material instanceof PBRCustomMaterial) {
            terrainSteps?.configure(material, renderer.stepMaterials.get(material))
            terrainSteps?.configureGlow(material)
            contactShadow?.configure(material, !!terrainSteps)
            configureTerrainSlopeNormals(material)
        }
        const {minimum, maximum} = mesh.getBoundingInfo()
        mesh.rawBoundingInfo = new BoundingInfo(minimum, maximum)
        const batch = new OutdoorInstanceBatch(mesh)
        batches.set(mesh, batch)
        return batch
    }
    renderer.meshes.forEach(registerSurface)
    const paving = createOutdoorPaving(terrain, detailedPaving, renderer.snowSamplers,
        batch => batches.set(batch.mesh, batch), contactShadow, terrainSteps)
    const highDetail = Settings.isDetalLevelHigh()
    const foliage = createTerrainFoliageRenderer(parent.getScene(), terrain, highDetail, highDetail ? 1 : 2 / 3, !lowDetail)
    const forest = createForestFloor(parent.getScene(), terrain, highDetail, lowDetail)
    const grass = GAME_GRASS_ENABLED ? createGrassRenderer(parent.getScene(), terrain, lowDetail ? 0 : 1,
        lowDetail ? 0 : highDetail ? 15 : 10, !lowDetail) : undefined
    for (const mesh of grass?.meshes ?? []) {
        mesh.receiveShadows = Settings.isShadowsEnabled()
        Lights.registerSharedLightMesh(mesh)
        mesh.onDisposeObservable.addOnce(() => Lights.unregisterSharedLightMesh(mesh))
    }
    const foliageBatches = new Map<Mesh, OutdoorInstanceBatch>()
    for (const mesh of [...foliage.meshes, ...forest.meshes]) {
        mesh.receiveShadows = Settings.isShadowsEnabled()
        Lights.registerSharedLightMesh(mesh)
        mesh.onDisposeObservable.addOnce(() => Lights.unregisterSharedLightMesh(mesh))
        foliageBatches.set(mesh, new OutdoorInstanceBatch(mesh))
    }
    const visibleTiles = new Map<number, VisibleTile>()
    const minimum = new Vector3()
    const maximum = new Vector3()
    const maximumFoliage = new Vector3()
    const foliageJobs: (() => void)[] = []
    const grassTufts: GrassTuft[] = []
    const grassFrustum = grass ? Frustum.GetPlanes(Matrix.Identity()) : []
    const grassDetail = lowDetail ? 'low' : highDetail ? 'high' : 'medium'
    let grassCenterX = 0, grassCenterZ = 0
    let grassOverrides: GrassOverrides | undefined
    let currentSeaLevel: number | null = null
    let terrainRevision: number | undefined
    let surfaceRevision = 0
    // Profile fitting is independent of the instance LRU and of snow cover.
    let previousOccupancyRevision: string | undefined
    let staticFootprintRevision = -1
    const staticFootprints = new Set<number>()
    const slopeCache = new Map<number, CachedSlope>()
    const sameInputs = (a: SlopeInputs | undefined, b: SlopeInputs) => !!a
        && a.terrain.every((tile, index) => tile === b.terrain[index])
        && a.occupied.every((byte, index) => byte === b.occupied[index])
    const getSurfaceRegion = (x: number, z: number) => {
        if (!currentMap || !terrain.isEnabled()) return undefined
        const tx = Math.floor((x + 0.5) / REGION_SIZE) * REGION_SIZE
        const tz = Math.floor((z + 0.5) / REGION_SIZE) * REGION_SIZE
        return regions.get(tx * currentMap[0].length + tz)
    }
    const sampleSurface = (x: number, z: number) => {
        const region = getSurfaceRegion(x, z)
        return region?.slopes?.sample(x - region.left, z - region.top)
    }
    const forcedGrassCache = new Map<number, GrassTile | undefined>()
    const refreshGrass = () => {
        if (!grass) return
        grassTufts.length = 0
        const camera = terrain.getScene().activeCamera
        const filterToCamera = camera && !fixedView
        if (filterToCamera) {
            camera.getViewMatrix()
            camera.getProjectionMatrix()
            Frustum.GetPlanesToRef(camera.getTransformationMatrix(), grassFrustum)
        }
        // Leave room for sub-tile camera motion between terrain refreshes.
        const travelPadding = Settings.isPhoneOrTablet() ? 0.75 : 0.35
        const reach = grass.interactionRadius
        const exclusions = grassOverrides?.noGrassTiles
        const hasExclusions = !!exclusions?.size
        const forced = grassOverrides?.forcedGrassTiles.size ? grassOverrides.forcedGrassTiles : undefined
        const depth = currentMap?.[0]?.length ?? 0
        const collect = (placed: GrassTile) => {
            const couldBend = reach > 0 && placed.minimum.x <= grassCenterX + reach && placed.maximum.x >= grassCenterX - reach
                && placed.minimum.z <= grassCenterZ + reach && placed.maximum.z >= grassCenterZ - reach
            if (!filterToCamera || grassTileInView(placed, grassFrustum, travelPadding + (couldBend ? GRASS_MAX_BEND : 0))) {
                grassTufts.push(...placed.tufts)
            }
        }
        for (const [key, {grass: placed}] of visibleTiles) {
            const level = forced?.get(key)
            if ((!placed && !level) || (hasExclusions && exclusions!.has(key))) continue
            const x = placed?.x ?? Math.floor(key / depth), z = placed?.z ?? key % depth
            if (Math.abs(x - grassCenterX) > GRASS_TILE_RANGE || Math.abs(z - grassCenterZ) > GRASS_TILE_RANGE) continue
            if (level && currentMap && exclusions) {
                if (!forcedGrassCache.has(key)) {
                    let tile: GrassTile | undefined
                    for (const tuft of createForcedGrassTufts(currentMap, x, z, level, exclusions, previousSnow)) {
                        const position = tuft.matrix.m
                        const surface = sampleSurface(position[12], position[14])
                        if (currentSeaLevel !== null && (currentMap[x][z].height < currentSeaLevel
                            || (surface ?? position[13]) < currentSeaLevel)) continue
                        if (surface !== undefined) tuft.matrix.setTranslationFromFloats(position[12], surface, position[14])
                        tile = addGrassTuft(tile, x, z, tuft, grass.footprintRadius, grass.bladeHeight)
                    }
                    forcedGrassCache.set(key, tile)
                }
                const tile = forcedGrassCache.get(key)
                if (tile) collect(tile)
            } else if (placed) collect(placed)
        }
        grass.setTufts(grassTufts)
        grass.render(grassCenterX, grassCenterZ, grassDetail, 1, camera)
    }
    const flushBatches = (list: Iterable<OutdoorInstanceBatch>, upper: Vector3) => {
        for (const batch of list) {
            batch.flush()
            const mesh = batch.mesh
            if (mesh.thinInstanceCount) mesh.getBoundingInfo().reConstruct(minimum, upper, mesh.getWorldMatrix())
        }
    }
    const prepareFrame = () => {
        if (!terrain.isEnabled()) return
        if (preparePaving) {
            const update = preparePaving
            preparePaving = undefined
            if (update()) return
        }
        const foliageJob = foliageJobs.shift()
        if (foliageJob) {
            foliageJob()
            flushBatches(foliageBatches.values(), maximumFoliage)
            refreshGrass()
        } else {
            prepareNextRegion?.()
        }
    }
    const observer = fixedView ? terrain.getScene().onBeforeRenderObservable.add(prepareFrame) : undefined
    terrain.onDisposeObservable.addOnce(() => {
        if (observer) terrain.getScene().onBeforeRenderObservable.remove(observer)
        grass?.dispose()
    })
    const regions = new Map<number, Region>()
    let currentMap: MapBlock[][] | undefined
    let currentCompiled: TerrainRenderData | undefined
    let currentBlockTerrain = false
    let generation = 0
    let previousSnow = new Set<number>()
    let snowRevision = 0
    let previousBuildings = ''
    let buildingRevision = 0
    let prepareNextRegion: (() => boolean) | undefined
    let preparePaving: (() => boolean) | undefined
    let refreshPreparedRegions: (() => void) | undefined

    return {
        grass,
        prepareFrame,
        trackViewDraws() {
            const scene = terrain.getScene()
            const engine = scene.getEngine()
            const grassMeshes = new Set<AbstractMesh>(grass?.meshes)
            const observed = new Map<Mesh, {observer: Observer<Mesh>, frame: number}>()
            return {
                isReady() {
                    if (!ViewportManager.viewPortInitialized || foliageJobs.length || preparePaving || refreshPreparedRegions) return false
                    const active = scene.getActiveMeshes()
                    const frame = scene.getFrameId()
                    let ready = true
                    for (let i = 0; i < active.length; i++) {
                        const mesh = active.data[i] as Mesh
                        if (!mesh.thinInstanceCount || (!batches.has(mesh) && !foliageBatches.has(mesh) && !grassMeshes.has(mesh))) continue
                        let draw = observed.get(mesh)
                        if (!draw) {
                            const tracked = {frame: -1, observer: mesh.onBeforeDrawObservable.add(() => {
                                // Shadow maps and depth-only passes can draw before the camera's material is ready.
                                if (engine.currentRenderPassId === scene.activeCamera?.renderPassId && engine.getColorWrite()) {
                                    tracked.frame = scene.getFrameId()
                                }
                            })}
                            observed.set(mesh, tracked)
                            draw = tracked
                        }
                        if (draw.frame !== frame) ready = false
                    }
                    return ready
                },
                dispose() {
                    for (const [mesh, {observer}] of observed) mesh.onBeforeDrawObservable.remove(observer)
                },
            }
        },
        queueNearbyShaders(queue: IdlePreparation) {
            for (const mesh of nearbySurfaces) queue.addInstances(mesh)
        },
        async prepareVisibleFoliage(onProgress?: (completed: number, total: number) => void) {
            const total = foliageJobs.length
            while (foliageJobs.length) {
                foliageJobs.shift()!()
                onProgress?.(total - foliageJobs.length, total)
                if (foliageJobs.length % 6 === 0) await new Promise(resolve => setTimeout(resolve, 0))
            }
            flushBatches(foliageBatches.values(), maximumFoliage)
            refreshGrass()
        },
        flushPreparedRegions() {
            if (!refreshPreparedRegions || !terrain.isEnabled()) return false
            refreshPreparedRegions()
            return true
        },
        updateTreeSnow(footprints: readonly TreeSnowFootprint[], region: TreeSnowRegion | undefined, treeRevision: number) {
            if (currentMap) treeGround.update(currentMap, footprints, terrainRevision, previousSnow, region, treeRevision, !currentBlockTerrain)
        },
        isSurfaceMesh(mesh: AbstractMesh) { return batches.has(mesh as Mesh) },
        getSurfaceRegion,
        sampleSurface,
        get surfaceRevision() { return surfaceRevision },
        setEnabled(enabled: boolean) { terrain.setEnabled(enabled) },
        refreshGrassOverrides(overrides: GrassOverrides, tile: number) {
            grassOverrides = overrides
            const depth = currentMap?.[0]?.length ?? 0
            // Level five can spill into one of the four side neighbors.
            forcedGrassCache.delete(tile)
            forcedGrassCache.delete(tile - depth)
            forcedGrassCache.delete(tile + depth)
            if (tile % depth > 0) forcedGrassCache.delete(tile - 1)
            if (tile % depth < depth - 1) forcedGrassCache.delete(tile + 1)
            if (terrain.isEnabled()) refreshGrass()
        },
        render(blockMap: MapBlock[][], center: {x: number, y: number, z: number}, snowCoverMask: ReadonlySet<number>,
            revision?: number, compiled?: TerrainRenderData, originalBlocks?: WeakSet<MapBlock>, overrides?: WorldData,
            deferSnowRebuild = false, blockTerrain = false, seaLevel: number | null = null): void {
            refreshPreparedRegions = undefined
            if (grassOverrides !== overrides || terrainRevision !== revision) forcedGrassCache.clear()
            grassOverrides = overrides
            terrainRevision = revision
            if (currentMap !== blockMap || currentCompiled !== compiled) {
                nearbySurfaces.clear()
                currentMap = blockMap
                currentCompiled = compiled
                regions.clear()
                slopeCache.clear()
                staticFootprintRevision = -1
                forcedGrassCache.clear()
                paving.resetSurface()
            }
            if (currentBlockTerrain !== blockTerrain || currentSeaLevel !== seaLevel) {
                currentBlockTerrain = blockTerrain
                currentSeaLevel = seaLevel
                regions.clear()
                forcedGrassCache.clear()
                surfaceRevision++
            }
            if (!sameSnowMask(previousSnow, snowCoverMask)) {
                previousSnow = new Set(snowCoverMask)
                snowRevision++
                forcedGrassCache.clear()
            }
            terrain.setEnabled(true)
            grassCenterX = center.x
            grassCenterZ = center.z
            foliageJobs.length = 0
            generation++
            const depth = blockMap[0]?.length ?? 0
            const minX = fixedView?.minX ?? Math.max(0, center.x + ViewportManager.minX)
            const minZ = fixedView?.minZ ?? Math.max(0, center.z + ViewportManager.minZ)
            const maxX = fixedView?.maxX ?? Math.min(blockMap.length - 1, center.x + ViewportManager.maxX)
            const maxZ = fixedView?.maxZ ?? Math.min(depth - 1, center.z + ViewportManager.maxZ)
            const firstX = Math.floor(minX / REGION_SIZE) * REGION_SIZE
            const firstZ = Math.floor(minZ / REGION_SIZE) * REGION_SIZE
            let maxHeight = 0
            let patchPadding = 1
            const isVisible = (x: number, z: number) =>
                !!fixedView || ViewportManager.isPointInVisibleMatrix(x, z, 2, blockMap[x][z].totalHeight, 0, center)
            const containsSnow = (x: number, z: number, block: MapBlock) =>
                block.snowed && snowCoverMask.has(x * blockMap.length + z)
            const buildings = Array.from(BuildingManager.buildings.values(), building => ({
                minX: building.data.x, minZ: building.data.z,
                maxX: building.data.x + building.getWidth(), maxZ: building.data.z + building.getDepth(),
            }))
            const buildingsKey = JSON.stringify(buildings)
            if (previousBuildings !== buildingsKey) {
                previousBuildings = buildingsKey
                buildingRevision++
            }
            const treeRevision = TreeManager.collisionGrid.revision
            const staticRevision = StaticsManager.collisionGrid.revision
            const objectsRevision = StaticsManager.objectsRevision.value
            if (!blockTerrain && objectsRevision !== staticFootprintRevision) {
                staticFootprintRevision = objectsRevision
                staticFootprints.clear()
                for (const object of StaticsManager.allStatics) {
                    const {x, z} = object.position
                    const sizeX = object.getSizeX(), sizeZ = object.getSizeZ()
                    for (let dx = 0; dx < sizeX; dx++) for (let dz = 0; dz < sizeZ; dz++) {
                        if (x + dx >= 0 && x + dx < blockMap.length && z + dz >= 0 && z + dz < depth) {
                            staticFootprints.add((x + dx) * depth + z + dz)
                        }
                    }
                }
            }
            const occupancyRevision = `${objectsRevision};${TreeManager.collisionGrid.revision};${buildingRevision};${overrides?.terrainSceneryRevision ?? 0}`
            const staleRegions: {x: number, z: number}[] = []

            const prepareRegion = (x: number, z: number, defer = false) => {
                const key = x * depth + z
                const previous = regions.get(key)
                if (previous && revision !== undefined && previous.revision === revision && previous.snowRevision === snowRevision
                    && previous.occupancyRevision === occupancyRevision) {
                    previous.used = generation
                    return previous
                }
                const left = Math.max(0, x - TERRAIN_SLOPE_BORDER), top = Math.max(0, z - TERRAIN_SLOPE_BORDER)
                const right = Math.min(blockMap.length, x + REGION_SIZE + TERRAIN_SLOPE_BORDER)
                const bottom = Math.min(depth, z + REGION_SIZE + TERRAIN_SLOPE_BORDER)
                const slopeBounds = {left, top, right, bottom}
                const regionDepth = bottom - top
                const bakedSlopes = compiled?.slopes
                const nearbyBuildings = buildings.filter(bounds => bounds.maxX > left && bounds.maxZ > top
                    && bounds.minX < right && bounds.minZ < bottom)
                const cachedSlope = blockTerrain ? undefined : slopeCache.get(key)
                const slopeMap = blockTerrain ? undefined : blockMap.slice(left, right).map(row => row.slice(top, bottom))
                const heightAt = (tx: number, tz: number) => outdoorSurfaceHeight(slopeMap?.[tx]?.[tz])
                let fitted = cachedSlope
                if (slopeMap && hasTerrainSlopeSteps(slopeMap)) {
                    const inputs: SlopeInputs = {terrain: new Uint32Array((right - left) * regionDepth),
                        occupied: new Uint8Array(Math.ceil((right - left) * regionDepth / 8))}
                    let matchesBake = !!bakedSlopes
                    for (let tx = left; tx < right; tx++) for (let tz = top; tz < bottom; tz++) {
                        const block = blockMap[tx][tz]
                        const index = (tx - left) * regionDepth + tz - top
                        const kind = block.type <= 0 ? 0 : block.type < WATER_BLOCK_TYPE ? 1 : block.type === WATER_BLOCK_TYPE ? 2 : 3
                        inputs.terrain[index] = (block.height << 2) | kind
                        const tileKey = tx * depth + tz
                        const original = !!bakedSlopes && isSlopeOccupied(bakedSlopes.occupied, tileKey)
                        const knownScenery = overrides?.terrainSceneryTiles?.has(tileKey) ?? original
                        const occupied = !!TreeManager.getTreeAt(tx, tz) || staticFootprints.has(tileKey)
                            || nearbyBuildings.some(bounds => tx >= bounds.minX && tz >= bounds.minZ
                                && tx < bounds.maxX && tz < bounds.maxZ)
                            || knownScenery && !overrides?.hasTerrainSceneryAt(tx, tz)
                        if (occupied) setSlopeOccupied(inputs.occupied, index)
                        if (matchesBake && (occupied !== original || !originalBlocks?.has(block))) matchesBake = false
                    }
                    if (!cachedSlope || cachedSlope.baked !== matchesBake || !sameInputs(cachedSlope.inputs, inputs)) {
                        if (matchesBake) fitted = {inputs, baked: true}
                        else {
                            const field = prepareTerrainSlopeField(slopeMap, heightAt, {
                                wide: true,
                                protect: (tx, tz) => isTerrainSlopeBank(slopeMap, tx, tz),
                                occupied: (tx, tz) => isSlopeOccupied(inputs.occupied, tx * regionDepth + tz),
                            }, left, top)
                            fitted = {inputs, baked: false, data: packTerrainSlopeWindow(field, inputs.occupied, heightAt)}
                        }
                        slopeCache.set(key, fitted)
                    }
                } else if (cachedSlope) {
                    fitted = undefined
                    slopeCache.delete(key)
                }
                const slopeChanged = fitted !== cachedSlope
                if (previous) {
                    let dirty = slopeChanged
                    let index = 0
                    let hiddenCount = 0
                    scan: for (let tx = left; tx < right; tx++) {
                        const row = blockMap[tx]
                        for (let tz = top; tz < bottom; tz++, index++) {
                            const block = row[tz]
                            if (previous.blocks[index] !== block
                                || (containsSnow(tx, tz, block) && previous.hiddenSnow[hiddenCount++] !== index)) {
                                dirty = true
                                break scan
                            }
                        }
                    }
                    if (!dirty && previous.hiddenSnow.length === hiddenCount) {
                        previous.used = generation
                        previous.revision = revision
                        previous.snowRevision = snowRevision
                        previous.occupancyRevision = occupancyRevision
                        return previous
                    }
                    // The release map stays in place when entity chunks stream
                    // in. Keep drawing the previous region while its snow cover
                    // is rebuilt one region at a time.
                    if (defer && !slopeChanged && revision !== undefined && previous.revision === revision) {
                        staleRegions.push({x, z})
                        previous.used = generation
                        return previous
                    }
                }
                const region: Region = {blocks: [], hiddenSnow: [], faces: [], patches: [], used: generation, map: [], left, top, visible: [],
                    revision, snowRevision, hasPaving: false, occupancyRevision}
                const exposed = new Map<MapBlock, MapBlock>()
                const rock = (tile: MapBlock) => tile.type === TerrainEnum1.TERRAIN_ROCK.index
                    && !tile.stonePath && !tile.beigeStonePath
                let reuseSlopes = !slopeChanged && !!previous?.slopes
                let hasRock = false
                let useBakedTerrain = !!compiled && compiled.width === blockMap.length && compiled.depth === depth
                const map = region.map = blockMap.slice(left, right).map((row, dx) => row.slice(top, bottom).map((block, dz) => {
                    const index = region.blocks.push(block) - 1
                    if (useBakedTerrain && !originalBlocks?.has(block)) useBakedTerrain = false
                    if ((block.stonePath || block.beigeStonePath) && left + dx >= x && left + dx < x + REGION_SIZE
                        && top + dz >= z && top + dz < z + REGION_SIZE) region.hasPaving = true
                    const hidden = containsSnow(left + dx, top + dz, block)
                    // A change in the exposed rock can leave the baked slope profile unchanged.
                    if (slopeMap && !lowDetail) {
                        const stone = rock(block)
                        if (stone) hasRock = true
                        if (reuseSlopes && previous) {
                            const old = previous.map[dx][dz]
                            if (stone !== rock(old) || (stone && (block.height !== old.height
                                || (block.snowed && !hidden) !== old.snowed))) reuseSlopes = false
                        }
                    }
                    if (!hidden) return block
                    region.hiddenSnow.push(index)
                    let bare = exposed.get(block)
                    if (!bare) {
                        bare = terrainWithoutSnow(block)
                        exposed.set(block, bare)
                    }
                    return bare
                }))
                const baked = useBakedTerrain && !region.hiddenSnow.length ? compiled : undefined
                let slopes = reuseSlopes ? previous?.slopes : undefined
                if (!slopes && slopeMap && (hasRock || fitted)) {
                    const field = !fitted ? undefined : fitted.baked
                        ? bakedSlopes!.readField(slopeBounds, heightAt)
                        : fitted.data.readField({left: 0, top: 0, right: right - left, bottom: regionDepth}, heightAt)
                    if (field || hasRock) {
                        const detail = highDetail ? 4 : lowDetail ? 2 : 3
                        slopes = createTerrainPreviewSlopes(slopeMap, heightAt, {detail, wide: true, protect: () => false}, left, top,
                            field ?? slopeMap.map(row => Array(row.length)),
                            hasRock ? (tx, tz) => rock(map[tx][tz]) && (!map[tx][tz].snowed || !!field?.[tx][tz]) : undefined)
                    }
                }
                region.slopes = slopes
                if (previous?.slopes !== slopes) surfaceRevision++
                const transitions = renderer.render(map, {
                    includeTile: (tx, tz) => tx + left >= x && tx + left < x + REGION_SIZE
                        && tz + top >= z && tz + top < z + REGION_SIZE,
                    slopes,
                    blockTerrain,
                    originX: left,
                    originZ: top,
                    compiled: baked,
                    compiledRegion: !blockTerrain && baked && (!fitted || fitted.baked) ? {x, z} : undefined,
                    submit(mesh, source, attributes) {
                        const batch = batches.get(mesh) ?? registerSurface(mesh)
                        nearbySurfaces.add(mesh)
                        const normals: number[] = []
                        attributes.push({kind: TERRAIN_SLOPE_NORMALS, stride: 3, values: normals})
                        for (const {kind, stride, values} of attributes) {
                            if (kind !== 'terrainSurface' && kind !== 'terrainWetTile') continue
                            for (let i = 0; i < values.length; i += stride) {
                                values[i] += left
                                values[i + 1] += top
                            }
                        }
                        source.forEachInstance((tile, matrix, uv, sourceIndex, span) => {
                            const localX = Math.floor(tile / regionDepth)
                            const localZ = tile % regionDepth
                            source.appendSlopeNormals(sourceIndex, normals)
                            const index = (localX + left - x) * REGION_SIZE + localZ + top - z
                            const translation = matrix.getTranslation()
                            matrix.setTranslationFromFloats(translation.x + left, translation.y, translation.z + top)
                            let faces: OutdoorInstance[]
                            if (span > 1) {
                                let patch = region.patches[index]
                                if (!patch) {
                                    // Use negative keys for patches in the shared visibility map.
                                    patch = {key: -1 - ((localX + left) * depth + localZ + top), span, faces: []}
                                    for (let dx = 0; dx < span; dx++) {
                                        for (let dz = 0; dz < span; dz++) region.patches[index + dx * REGION_SIZE + dz] = patch
                                    }
                                }
                                faces = patch.faces
                            } else {
                                faces = region.faces[index] ??= []
                            }
                            faces.push({batch, matrix, uv, attributes, index: sourceIndex, slot: -1})
                        })
                    },
                })
                const bounds = {minX: x, minZ: z, maxX: Math.min(x + REGION_SIZE, blockMap.length) - 1,
                    maxZ: Math.min(z + REGION_SIZE, depth) - 1}
                // Paving and loose stones use the same signed snow contour, including at junctions.
                if (transitions) for (let tx = x; tx <= bounds.maxX; tx++) for (let tz = z; tz <= bounds.maxZ; tz++) {
                    const pair = transitions[tx - left]?.[tz - top]
                    if (!pair || pair.snowmeltOnly) continue
                    const snow = pair.coverType === TERRAIN_SNOW_SURFACE ? pair : pair.secondary
                    if (snow?.coverType === TERRAIN_SNOW_SURFACE) {
                        region.snowEdges ??= new Map()
                        region.snowEdges.set(tx * depth + tz, snow.field)
                    }
                }
                if (region.hasPaving) {
                    if (region.snowEdges || previous?.snowEdges) paving.resetSurface()
                    const surfaceAt = slopes && ((tx: number, tz: number) => slopes.sample(tx - left, tz - top)
                        ?? outdoorSurfaceHeight(blockMap[Math.round(tx)]?.[Math.round(tz)]))
                    const createInstance = paving.createRegionInstanceFactory(surfaceAt)
                    const addStone = (stone: PavingStone, tx: number, tz: number) => {
                        if (tx < bounds.minX || tx > bounds.maxX || tz < bounds.minZ || tz > bounds.maxZ) return
                        const tile = (tx - x) * REGION_SIZE + tz - z
                        const faces = region.faces[tile] ??= []
                        faces.push(createInstance(stone))
                    }
                    if (!blockTerrain && useBakedTerrain && compiled && (!fitted || fitted.baked)) visitBakedPaving(compiled, bounds, addStone)
                    else {
                        const tileAt = (tx: number, tz: number) => blockMap[tx]?.[tz]
                        visitPavingStones(tileAt, (tx, tz) => outdoorSurfaceHeight(tileAt(tx, tz)), stone =>
                            addStone(stone, Math.round((stone.left + stone.right) / 2), Math.round((stone.front + stone.back) / 2)), bounds,
                        slopes && ((tx, tz, dx, dz) => slopes.smooths(tx - left, tz - top, dx, dz)))
                    }
                }
                regions.set(key, region)
                return region
            }

            const prepareFoliage = (region: Region, x: number, z: number) => {
                region.visible.length = 0
                if (region.foliage && region.buildingRevision === buildingRevision
                    && region.stumpRevision === TreeManager.stumpRevision
                    && region.treeRevision === treeRevision && region.staticRevision === staticRevision) return
                const {left, top, map} = region
                const nearby = buildings.filter(bounds => bounds.maxX >= left && bounds.maxZ >= top
                    && bounds.minX < left + map.length && bounds.minZ < top + map[0].length)
                const grassSources = getGrassSources(x - 0.5, z - 0.5, x + REGION_SIZE - 0.5, z + REGION_SIZE - 0.5)
                const foliageKey = JSON.stringify([nearby, grassSources])
                region.buildingRevision = buildingRevision
                region.treeRevision = treeRevision
                region.stumpRevision = TreeManager.stumpRevision
                region.staticRevision = staticRevision
                if (region.foliage && region.foliageKey === foliageKey) return
                // Keep scattering out of the movement update. A new region is prepared in one frame.
                region.foliage = undefined
                region.litterBeds = undefined
                region.grass = undefined
                foliageJobs.push(() => {
                    const placed: Region['foliage'] = []
                    const placedGrass: NonNullable<Region['grass']> = []
                    const foliageMap = map.map(row => row.map(block => {
                        if (!block.heightOffset || block.type === WATER_BLOCK_TYPE) return block
                        return Object.assign(new MapBlock(block.height, block.type), block,
                            {heightOffset: 0, totalHeight: block.height})
                    }))
                    const options = {
                        originX: left, originZ: top,
                        grassSources,
                        surfaceHeightAt: region.slopes?.sample,
                        placeGrass: grass ? tuft => {
                            const m = tuft.matrix.m
                            if (seaLevel !== null && m[13] < seaLevel) return
                            const tileX = Math.round(m[12]), tileZ = Math.round(m[14])
                            const index = (tileX - x) * REGION_SIZE + tileZ - z
                            placedGrass[index] = addGrassTuft(placedGrass[index], tileX, tileZ, tuft, grass.footprintRadius, grass.bladeHeight)
                        } : undefined,
                        transitionWeight(tx, tz) {
                            const tileX = Math.round(tx), tileZ = Math.round(tz)
                            const block = map[tileX][tileZ]
                            if (block.snowed) return 0
                            for (let radius = 1; radius <= 2; radius++) {
                                for (let dx = -radius; dx <= radius; dx++) {
                                    const dz = radius - Math.abs(dx)
                                    const first = map[tileX + dx]?.[tileZ + dz]
                                    const second = map[tileX + dx]?.[tileZ - dz]
                                    if ([first, second].some(neighbor => neighbor?.height === block.height
                                        && neighbor.type > 0 && (neighbor.type !== block.type || neighbor.snowed))) return 1 / radius
                                }
                            }
                            return 0
                        },
                        visible(tx, tz) {
                            return tx + left >= x && tx + left < x + REGION_SIZE && tz + top >= z && tz + top < z + REGION_SIZE
                        },
                        canDecorate(tx, tz) {
                            if (seaLevel !== null && map[tx][tz].height < seaLevel) return false
                            const worldX = tx + left, worldZ = tz + top
                            return !BuildingManager.hasFloorAtTile(worldX, worldZ) && !nearby.some(bounds =>
                                worldX >= bounds.minX && worldX < bounds.maxX && worldZ >= bounds.minZ && worldZ < bounds.maxZ)
                        },
                        submit(mesh, matrices, uv, attributes?: TerrainInstanceAttribute[]) {
                            const batch = foliageBatches.get(mesh)!
                            for (let i = 0; i < matrices.length; i++) {
                                const matrix = matrices[i]
                                const {x: tx, y, z: tz} = matrix.getTranslation()
                                if (seaLevel !== null && y < seaLevel) continue
                                const index = (Math.round(tx) + left - x) * REGION_SIZE + Math.round(tz) + top - z
                                matrix.setTranslationFromFloats(tx + left, y, tz + top)
                                const instances = placed[index] ??= []
                                instances.push({batch, matrix, uv: uv[i], slot: -1, attributes, index: i})
                            }
                        },
                    } satisfies Parameters<typeof foliage.render>[1]
                    foliage.render(foliageMap, options)
                    forest.scatter(foliageMap, {
                        ...options,
                        recordBed(x, z, radius) {
                            region.litterBeds ??= []
                            region.litterBeds.push({x, z, radiusSquared: radius * radius})
                        },
                    }, region.slopes)
                    region.foliage = placed
                    region.grass = placedGrass
                    region.foliageKey = foliageKey
                    for (const index of region.visible) {
                        const key = (x + Math.floor(index / REGION_SIZE)) * depth + z + index % REGION_SIZE
                        const visible = visibleTiles.get(key)!
                        replaceInstances(visible.foliage, placed[index])
                        visible.foliage = placed[index]
                        visible.grass = placedGrass[index]
                    }
                })
            }

            for (let x = firstX; x <= maxX; x += REGION_SIZE) {
                for (let z = firstZ; z <= maxZ; z += REGION_SIZE) {
                    let region: Region | undefined
                    const endX = Math.min(maxX + 1, x + REGION_SIZE)
                    const endZ = Math.min(maxZ + 1, z + REGION_SIZE)
                    for (let tx = Math.max(minX, x); tx < endX; tx++) {
                        for (let tz = Math.max(minZ, z); tz < endZ; tz++) {
                            if (!isVisible(tx, tz)) continue
                            maxHeight = Math.max(maxHeight, blockMap[tx][tz].totalHeight)
                            if (!region) {
                                region = prepareRegion(x, z, deferSnowRebuild)
                                if (region.snowRevision === snowRevision) prepareFoliage(region, x, z)
                                else region.visible.length = 0
                            }
                            const tile = (tx - x) * REGION_SIZE + tz - z
                            region.visible.push(tile)
                            const key = tx * depth + tz
                            let visible = visibleTiles.get(key)
                            if (!visible) {
                                visible = {seen: generation}
                                visibleTiles.set(key, visible)
                            }
                            const faces = region.faces[tile]
                            const foliage = region.foliage?.[tile]
                            replaceInstances(visible.faces, faces)
                            replaceInstances(visible.foliage, foliage)
                            visible.seen = generation
                            visible.faces = faces
                            visible.foliage = foliage
                            visible.grass = region.grass?.[tile]
                            const patch = region.patches[tile]
                            if (patch) {
                                patchPadding = Math.max(patchPadding, patch.span)
                                const visiblePatch = visibleTiles.get(patch.key)
                                if (visiblePatch?.seen !== generation) {
                                    replaceInstances(visiblePatch?.faces, patch.faces)
                                    if (visiblePatch) {
                                        visiblePatch.faces = patch.faces
                                        visiblePatch.seen = generation
                                    } else {
                                        visibleTiles.set(patch.key, {seen: generation, faces: patch.faces})
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if (regions.size > TERRAIN_CACHE_REGIONS) {
                const oldRegions = [...regions].filter(([, region]) => region.used !== generation)
                    .sort((a, b) => a[1].used - b[1].used)
                for (const [key] of oldRegions) {
                    regions.delete(key)
                    if (regions.size <= TERRAIN_CACHE_REGIONS) break
                }
            }
            if (!fixedView) {
                const upcoming: {x: number, z: number, distance: number}[] = []
                const left = Math.max(0, firstX - TERRAIN_WARM_MARGIN), top = Math.max(0, firstZ - TERRAIN_WARM_MARGIN)
                const right = Math.min(blockMap.length - 1, maxX + TERRAIN_WARM_MARGIN)
                const bottom = Math.min(depth - 1, maxZ + TERRAIN_WARM_MARGIN)
                for (let x = left; x <= right; x += REGION_SIZE) {
                    for (let z = top; z <= bottom; z += REGION_SIZE) {
                        if (regions.has(x * depth + z)) continue
                        upcoming.push({x, z, distance: (x + REGION_SIZE / 2 - center.x) ** 2 + (z + REGION_SIZE / 2 - center.z) ** 2})
                    }
                }
                upcoming.sort((a, b) => b.distance - a.distance)
                // Prepare one nearby terrain region in frames with no new visible foliage to scatter.
                prepareNextRegion = upcoming.length || staleRegions.length ? () => {
                    const stale = staleRegions.pop()
                    const next = stale ?? upcoming.pop()
                    if (!next) return false
                    prepareRegion(next.x, next.z)
                    if (stale && !staleRegions.length) {
                        refreshPreparedRegions = () => this.render(blockMap, center, snowCoverMask, revision, compiled,
                            originalBlocks, overrides, deferSnowRebuild, blockTerrain, seaLevel)
                    }
                    if (!upcoming.length && !staleRegions.length) prepareNextRegion = undefined
                    return true
                } : undefined
            }
            for (const [key, visible] of visibleTiles) {
                if (visible.seen === generation) continue
                replaceInstances(visible.faces)
                replaceInstances(visible.foliage)
                visibleTiles.delete(key)
            }
            // A visible tile can keep the rest of its flat patch in the batch.
            minimum.set(minX - patchPadding, -2, minZ - patchPadding)
            maximum.set(maxX + patchPadding, maxHeight + 1, maxZ + patchPadding)
            maximumFoliage.copyFrom(maximum).y += 1
            flushBatches(foliageBatches.values(), maximumFoliage)
            refreshGrass()
            flushBatches(batches.values(), maximum)
            if (forcedGrassCache.size && previousOccupancyRevision !== occupancyRevision) forcedGrassCache.clear()
            previousOccupancyRevision = occupancyRevision
            const updatePaving = () => paving.updateSurface(blockMap, minX, minZ, maxX, maxZ, snowCoverMask, snowRevision,
                (x, z) => getSurfaceRegion(x, z)?.snowEdges?.get(x * depth + z), revision)
            preparePaving = deferSnowRebuild ? updatePaving : undefined
            if (!deferSnowRebuild) updatePaving()
        },
    }
}
