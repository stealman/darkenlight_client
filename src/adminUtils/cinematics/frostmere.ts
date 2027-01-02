import '@/babylon/installModelAssetUrls'
import '@babylonjs/loaders/glTF'
import { Color3, Engine, FreeCamera, Scene, TransformNode, Vector3 } from '@babylonjs/core'
import { isTreeFoliage } from '@game/world/treeAppearance'
import { loadWorldPreview, localWorldMaps } from '@/local/worldBundle'
import { createPreviewCharacter } from '../previewCharacter'
import type { Settings as ShotSettings } from './shots'

// The passage is between the two north palisades at x=953 and x=956.
const gateX = 954.5,
    gateZ = 984
const nearby = (x: number, z: number) => Math.abs(x - gateX) < 32 && Math.abs(z - gateZ) < 32

export async function frostmere(engine: Engine, scene: Scene, camera: FreeCamera) {
    // Bootstrap the same module graph as the offline model viewer. No login, worker or HUD.
    const { Renderer } = await import('@/babylon/scene/renderer')
    const { Lights } = await import('@/babylon/scene/lights')
    const { Materials } = await import('@/babylon/materials')
    const { Settings, DetailLevels } = await import('@/settings/settings')
    const { MyPlayer } = await import('@/data/myPlayer')
    const { WorldDataManager } = await import('@/data/worldDataManager')
    const { WorldAreaManager } = await import('@/data/worldAreaManager')
    const { ViewportManager } = await import('@/utils/viewport')
    const { WorldRenderer } = await import('@/babylon/world/worldRenderer')
    const { StaticsManager } = await import('@/babylon/world/statics/staticsManager')
    const { BuildingManager } = await import('@/babylon/world/buildings/buildingManager')
    const { TreeManager } = await import('@/babylon/world/treeManager')
    const { TerrainManager } = await import('@/babylon/world/terrainManager')
    const { StepMarksRenderer } = await import('@/babylon/world/stepMarksRenderer')
    const { initializePartyLighting } = await import('@/babylon/scene/lighting/partyLighting')
    const { world, map } = await loadWorldPreview(document.baseURI, 1)
    localWorldMaps.set(world.id, map)
    Renderer.scene = scene
    Renderer.engine = engine
    Settings.detailLevel = DetailLevels.HIGH
    MyPlayer.worldId = world.id
    WorldDataManager.replaceWorldData(world.id, world.size)
    const data = WorldDataManager.worldDataMap.get(world.id)!
    data.noGrassTiles = new Set(world.noGrassTiles)
    data.noStoneTiles = new Set(world.noStoneTiles)
    data.forcedGrassTiles = new Map(world.forcedGrassTiles)

    // Anchor visibility and torch selection at the gate without creating a character model.
    const origin = new Vector3(gateX, data.blockMap[Math.floor(gateX)][gateZ].totalHeight, gateZ)
    const center = new Vector3(Math.round(gateX), Math.round(origin.y), gateZ)
    const observer = createPreviewCharacter()
    observer.pos.copyFrom(center)
    observer.getPositionRounded = () => center.clone()
    MyPlayer.myChar = observer
    WorldAreaManager.setWorld(world.id, world.areas ?? [], world.areasRevision, world.name, world.environment)
    WorldAreaManager.updateLocation(world.id, gateX, gateZ)
    Renderer.setAreaEnvironmentMap(WorldAreaManager.environmentMap)
    Lights.initialize(scene, { terrainSunShadows: true, environmentLighting: WorldAreaManager })
    const anchor = new TransformNode('Greyvein', scene)
    anchor.position.copyFrom(origin)
    Lights.sunLight.parent = anchor
    initializePartyLighting(scene)
    Materials.initialize(scene)
    Lights.configureStaticLightMaterials()
    StepMarksRenderer.initialize(scene)
    await WorldRenderer.initialize(scene)
    TerrainManager.setSeaWaterLevel(world.seaWaterLevel ?? null)

    // Cover the full route once so the isometric game's tile and tree filters don't pop during the flight.
    const overview = new FreeCamera('shotBounds', center.add(new Vector3(0, 40, -0.01)), scene)
    overview.mode = FreeCamera.ORTHOGRAPHIC_CAMERA
    overview.orthoLeft = overview.orthoBottom = -23
    overview.orthoRight = overview.orthoTop = 23
    overview.setTarget(center)
    ViewportManager.calculateViewport(overview)
    Renderer.camera = overview
    for (const entry of world.trees) {
        const [x, z, type, size, level, foliage] = entry.split(';')
        if (!nearby(+x, +z)) continue
        TreeManager.addTree({
            x: +x, z: +z, type: +type, size: +size, level: level ? +level : 1,
            foliage: isTreeFoliage(foliage) ? foliage : undefined,
        })
    }
    for (const entry of world.staticObjects) {
        const [x, z, tp, ...meta] = entry.split(';')
        if (!nearby(+x, +z)) continue
        StaticsManager.addObject({ x: +x, z: +z, tp: +tp, meta: meta.length ? JSON.parse(meta.join(';')) : undefined }, false)
    }
    for (const building of world.buildings ?? []) {
        if (nearby(building.x, building.z)) BuildingManager.addBuilding({ ...building, tp: building.type })
    }
    WorldRenderer.renderWorld()
    Renderer.camera = camera
    overview.dispose()
    await TerrainManager.outdoorTerrain?.prepareVisibleFoliage()
    scene.fogMode = Scene.FOGMODE_EXP2
    const light = ({ hour, light, fov, fog }: ShotSettings) => {
        Lights.synchronizeDayNightCycle({ phase: hour / 24, day: 1, cycleDurationMs: Lights.dayNightCycleDurationMs, paused: true })
        Lights.onFrame(1)
        camera.fov = (fov * Math.PI) / 180
        scene.fogDensity = fog / 1000
        scene.imageProcessingConfiguration.exposure = (1.2 * light) / 100
    }
    const night = new Color3(0.064, 0.102, 0.164),
        day = new Color3(0.65, 0.74, 0.83)
    scene.onBeforeRenderObservable.add(() => {
        const dt = Math.min(0.1, engine.getDeltaTime() / 1000)
        WorldRenderer.flushMovementRendering()
        StaticsManager.onFrame(dt, Date.now())
        Lights.onFrame(dt)
        // The shot has no player lamp. Use the existing blue night direction for a little fill on the road.
        Lights.personalLight.intensity = 0
        Lights.sunLight.intensity += 0.19 * (1 - Lights.daylightFactor)
        Color3.LerpToRef(night, day, Lights.daylightFactor, scene.fogColor)
        scene.clearColor.set(scene.fogColor.r, scene.fogColor.g, scene.fogColor.b, 1)
    })
    return { origin, light }
}
