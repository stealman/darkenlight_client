import '@babylonjs/core/Shaders/pbr.vertex.js'
import '@babylonjs/core/Shaders/pbr.fragment.js'
import { WorldAreaManager } from '@/data/worldAreaManager'
import {
    Engine,
    Ray,
    Scene,
    Vector3,
    FreeCamera,
    Color3, Color4, SceneInstrumentation,
    Material,
} from '@babylonjs/core'
import '@babylonjs/inspector'
import { Controller } from '@/controlls/controller'
import { StoryManager } from '@/data/storyManager'
import {MyPlayer} from "@/data/myPlayer"
import screenFull from 'screenfull'
import {getBrightnessIntensityFactor, Settings} from "@/settings/settings";
import {WorldRenderer} from "@/babylon/world/worldRenderer";
import { MiniMap } from '@/utils/minimap'
import { Materials } from '@/babylon/materials'
import { AudioManager } from '@/babylon/audio/audioManager'
import { ViewportManager } from '@/utils/viewport'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { updateFoliageInteractions } from '@/babylon/world/foliageInteractions'
import { NpcManager } from '@/babylon/npc/npcManager'
import { Connector } from '@/network/connector'
import { EquipManager } from '@/babylon/item/equipManager'
import { WeatherManager } from '@/babylon/world/weather/weatherManager'
import { GMManager} from '@/gm/GM'
import { OverlayManager } from '@/gui/overlay/overlayManager'
import { TargetingManager } from '@/gui/targettingManager'
import { StepMarksRenderer } from '@/babylon/world/stepMarksRenderer'
import { getCavernDustTexture } from '@/babylon/world/cavernDust'
import { FOG_ENABLED, Lights } from '@/babylon/scene/lights'
import { FightSplatsRenderer } from '@/babylon/world/fightSplatsRenderer'
import { OnScreenMessageManager } from '@/gui/onScreenMessageManager'
import { CharacterManager } from '@/babylon/character/characterManager'
import { SelectedTargetPanel } from '@/gui/selectedTargetPanel'
import type { Monster } from '@/babylon/monsters/monster'
import { ArrowsManager } from '@/babylon/world/arrowsManager'
import { MyStatusPanel } from '@/gui/myStatusPanel'
import { Inspector } from '@babylonjs/inspector'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import { GuiButtonsManager } from '@/gui/guiButtonsManager'
import { GroundItemsManager } from '@/babylon/world/groundItemsManager'
import { GoldManager } from '@/gui/goldManager'
import { GfxManager } from '@/babylon/gfx/gfxManager'
import { configureSpellGlowLayer } from '@/babylon/gfx/spellGlowLayer'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { TreeManager } from '@/babylon/world/treeManager'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { environmentIntensityAt } from '@/babylon/scene/lighting/lightConfig'
import { initializePartyLighting, updateBurningLighting, updatePartyLighting } from '@/babylon/scene/lighting/partyLighting'
import { PartyManager } from '@/data/partyManager'
import { invoke } from '@tauri-apps/api/core'
import { FoggyAreaManager } from '@/babylon/world/foggyAreaManager'
import { ActiveMeshFreezer } from '@/babylon/scene/activeMeshFreezer'
import { flushActorVisualPreparation, startActorVisualPreparation } from '@/babylon/scene/actorVisualPreparation'
import { setSceneModelLod } from '@/babylon/modelAssetUrl'
import { getEnvironmentTexture, setSceneEnvironmentMap } from './environmentMaps'
import { isCavernEnvironmentMapId, type EnvironmentMapId } from '@game/world/environmentMaps'
import { ActorContactShadows } from '@/babylon/world/actorContactShadows'
import { IdlePreparation } from './idlePreparation'
import { TerrainManager } from '@/babylon/world/terrainManager'

const GAME_FRAME_INTERVAL_MS = 1000 / 90
const nameRay = Ray.Zero()

function limitGameFrameRate(engine: Engine) {
    let nextFrameAt = performance.now() + GAME_FRAME_INTERVAL_MS
    let pendingFrame = 0
    let renderFrame: FrameRequestCallback

    const onAnimationFrame = (timestamp: number) => {
        if (!Settings.limitFps90) {
            nextFrameAt = 0
            renderFrame(timestamp)
            return
        }

        if (timestamp + 0.5 < nextFrameAt) {
            pendingFrame = window.requestAnimationFrame(onAnimationFrame)
            return
        }

        // Keep the cadence across display refreshes and restart it after a missed interval.
        nextFrameAt += GAME_FRAME_INTERVAL_MS
        if (nextFrameAt <= timestamp) nextFrameAt = timestamp + GAME_FRAME_INTERVAL_MS
        renderFrame(timestamp)
    }

    engine.customAnimationFrameRequester = {
        requestAnimationFrame: (render: FrameRequestCallback) => {
            renderFrame = render
            pendingFrame = window.requestAnimationFrame(onAnimationFrame)
            return pendingFrame
        },
        cancelAnimationFrame: () => window.cancelAnimationFrame(pendingFrame),
    }
}

function isTauriDesktop(): boolean {
    return '__TAURI_INTERNALS__' in window
}

/**
 * Main Renderer
 */
// Keyboard Lock keeps a short Escape press available to the game in browser fullscreen.
// Browsers retain their long-press escape hatch and may require user permission.
let fullscreenKeyboardListenerInstalled = false
const installFullscreenKeyboardLock = () => {
    if (fullscreenKeyboardListenerInstalled) return
    const keyboard = (navigator as Navigator & {
        keyboard?: {lock(keys: string[]): Promise<void>, unlock(): void}
    }).keyboard
    if (!keyboard?.lock) return
    fullscreenKeyboardListenerInstalled = true
    screenFull.on('change', () => {
        if (screenFull.isFullscreen) {
            void keyboard.lock(['Escape']).catch(() => {
                // Fullscreen remains usable when permission is denied.
            })
        } else {
            keyboard.unlock()
        }
    })
}

function collectIdlePreparation(queue: IdlePreparation) {
    if (!Lights.indoor) {
        TerrainManager.outdoorTerrain?.queueNearbyShaders(queue)
        TreeManager.warmUpShaders(queue)
    }
    MonsterManager.queueNearbyModels(queue)
    // Drivers without parallel compilation can block on each optional model.
    if (Lights.supportsParallelShaderCompilation()) CharacterManager.queueAppearance(Renderer.scene, queue)
}

export const Renderer = {
    isPointOccluded(position: Vector3, heightOffset = 0) {
        const camera = this.camera
        if (!camera) return false
        nameRay.origin.copyFrom(camera.globalPosition)
        nameRay.direction.set(position.x, position.y + heightOffset, position.z)
        nameRay.direction.subtractInPlace(nameRay.origin)
        const distance = nameRay.direction.length()
        if (distance <= camera.minZ) return false
        nameRay.direction.scaleInPlace(1 / distance)
        nameRay.length = distance - .025
        return TreeManager.occludesView(nameRay) || BuildingManager.occludesView(nameRay)
            || !!TerrainManager.currentCavern?.occludesView(nameRay)
    },

    aggroReveals: [] as Monster[],
    idlePreparation: new IdlePreparation(),
    canvas: null as HTMLCanvasElement | null,
    scene: null as Scene,
    instrumentation: null as SceneInstrumentation | null,
    engine: null as Engine | null,
    camera: null as FreeCamera | null,
    actorContactShadows: null as ActorContactShadows | null,

    menuPreviewSceneUsed: false,

    fps: 0 as number,
    frame: 0 as number,
    animationSpeedRatio: 1 as number,
    environmentType: 'outdoor' as 'outdoor' | 'indoor',
    worldEnvironmentMap: 'outdoor' as EnvironmentMapId,

    inspectorDisplayed: false,

    async initialize(canvas: HTMLCanvasElement) {
        this.canvas = canvas
        this.frame = 0
        this.idlePreparation = new IdlePreparation()
        this.engine = new Engine(canvas, Settings.detailLevel.antialias)
        this.engine.setHardwareScalingLevel(1)
        this.createScene(this.engine)
        setSceneModelLod(this.scene, Settings.detailLevel.modelLod)
        this.updateSpellGlow()
        this.menuPreviewSceneUsed = false

        // Initialize game objects and managers
        this.instrumentation = new SceneInstrumentation(this.scene);
        this.instrumentation.captureFrameTime = true;
        this.instrumentation.captureActiveMeshesEvaluationTime = true

        Lights.initialize(this.scene, {terrainSunShadows: true, environmentLighting: WorldAreaManager})
        const scene = this.scene
        initializePartyLighting(scene)
        scene.onBeforeRenderObservable.add(() => {
            const strength = MyPlayer.worldTransitionPending ? 0 : Lights.personalLightFactor
            updatePartyLighting(scene, strength, MyPlayer.myChar?.id, MyPlayer.worldId,
                PartyManager.state.value?.members, CharacterManager.characters)
            updateBurningLighting(scene, MyPlayer.worldTransitionPending ? undefined : GfxManager.burningMonsters, MyPlayer.myChar?.pos)
        })
        this.actorContactShadows = Settings.isDetalLevelLow() ? new ActorContactShadows(this.scene) : null
        AudioManager.initialize(this.scene)
        MiniMap.initialize()
        CharacterManager.initialize()
        await NpcManager.initialize()
        await EquipManager.initialize(this.scene)
        await MonsterManager.initialize()
        GfxManager.initialize(this.scene)

        Controller.initializeController(this.scene)
        Materials.initialize(this.scene)
        Lights.configureStaticLightMaterials()
        await CharacterManager.preloadModels(this.scene)
        StepMarksRenderer.initialize(this.scene)
        await WorldRenderer.initialize(this.scene)
        WeatherManager.initialize()
        FightSplatsRenderer.initialize()
        await GroundItemsManager.initialize(this.scene)
        ArrowsManager.initialize()
        SelectedTargetPanel.initialize()
        OnScreenMessageManager.initialize()
        MyStatusPanel.initialize()
        GoldManager.initialize()
        ActionButtonsManager.initialize()
        GuiButtonsManager.initialize()
        ActiveMeshFreezer.initialize(this.scene)

        await OverlayManager.initialize()
        await TargetingManager.initialize()
    },

    prepareGameView() {
        if (this.camera == null) this.createCamera()
        if (!ViewportManager.viewPortInitialized) ViewportManager.calculateViewport(this.camera!)
    },

    async gameStarted(onWarmupProgress?: (phase: 'terrain' | 'characters' | 'monsters' | 'lighting',
        completed: number, total: number) => void) {
        Lights.sunLight.parent = MyPlayer.myModel!.node
        Lights.attachPersonalLight(MyPlayer.myModel!.node)
        MyStatusPanel.panel!.style.display = 'flex'
        const { WorldDataManager } = await import('@/data/worldDataManager')
        await WorldDataManager.terrainRenderLoad?.ready

        // The first scene uses the player and the nearby entities from the login frame.
        this.prepareGameView()
        const {x, z} = MyPlayer.myChar.pos
        WorldAreaManager.updateLocation(MyPlayer.worldId, x, z)
        this.setAreaEnvironmentMap(WorldAreaManager.environmentMap)
        WorldRenderer.renderWorld()
        GroundItemsManager.updateVisibleItems()
        GroundItemsManager.renderItems()
        onWarmupProgress?.('characters', 0, 1)
        if (EquipManager.pendingModels.size > 0) {
            await Promise.all(EquipManager.pendingModels.values())
            WorldRenderer.renderWorld()
            GroundItemsManager.renderItems()
        }
        WorldDataManager.fetchWorldDataIfNeeded()
        WorldRenderer.lastPos = MyPlayer.myChar.getPositionRounded()
        Lights.onFrame(0, MyPlayer.myModel?.model?.rotation.y)

        onWarmupProgress?.('terrain', 0, 1)
        await TerrainManager.outdoorTerrain?.prepareVisibleFoliage((completed, total) => onWarmupProgress?.('terrain', completed, total))
        onWarmupProgress?.('monsters', 0, 1)
        await Promise.all(Array.from(MonsterManager.monsters.values(), mob => mob.model.preparingFirstView))
        EquipManager.onFrame()
        WeatherManager.prepare()
        // Use the GPU wait to upload one nearby terrain chunk per poll. The
        // normal render loop takes over immediately once the shaders are ready.
        await Lights.warmUpDayNightCycle(
            (completed, total) => onWarmupProgress?.('lighting', completed, total),
            () => WorldRenderer.flushMovementRendering(),
        )

        ActiveMeshFreezer.start()
        startActorVisualPreparation(this.scene)

        const engine = this.engine!
        await new Promise<void>(resolve => {
            // Babylon queues the first frame itself and uses the custom requester after it.
            engine.onBeginFrameObservable.addOnce(() => limitGameFrameRate(engine))
            const firstTerrainFrame = engine.onEndFrameObservable.add(() => {
                if (!WorldRenderer.isTerrainReadyAtPlayer()) return
                engine.onEndFrameObservable.remove(firstTerrainFrame)
                resolve()
            })
            engine.runRenderLoop(() => this.onFrame(this.scene))
        })
    },

    async gameStopped() {
        this.engine!.stopRenderLoop()
        StoryManager.reset()
        ArrowsManager.clear()
        MonsterManager.clearWorld()
        this.aggroReveals.length = 0
        GfxManager.clear()
        this.scene.dispose()
        this.camera?.dispose()
        this.camera = null
        this.engine?.dispose()
        AudioManager.stopAmbientSound()
        await this.initialize(this.canvas!)
    },

    /**
     * Main game loop
     */
    onFrame(scene: Scene) {
        const frameStartedAt = performance.now()
        this.frame++
        const actualTime = Date.now()
        let timeRate = this.engine!.getDeltaTime() / 1000
        this.fps = Math.round(this.engine!.getFps())

        if (timeRate > 0.1) {
            console.log("Low frame rate detected: " + this.fps + " FPS, timeRate: " + timeRate)
            timeRate = 0.1
        }

        if (this.camera == null) {
            this.createCamera()

            // Schovam debug labely na mobilu
            if (Settings.isPhoneOrTablet()) {
            }
        }

        if (this.frame > 1) {
            // Animation speeds are calculated to 60 FPS base
            this.animationSpeedRatio = timeRate * 60

            if (StoryManager.blocked.value) MyPlayer.myModel?.onFrame(timeRate)
            else MyPlayer.onFrame(timeRate, actualTime)
            if (MyPlayer.myChar) {
                WorldAreaManager.updateLocation(MyPlayer.worldId, MyPlayer.myChar.pos.x, MyPlayer.myChar.pos.z, actualTime)
                this.setAreaEnvironmentMap(WorldAreaManager.environmentMap)
            }
            if (!WorldRenderer.checkRenderWorld()) WorldRenderer.flushMovementRendering()
            StaticsManager.onFrame(timeRate, actualTime)
            MonsterManager.collectAggroReveals(this.aggroReveals)
            BuildingManager.onFrame(timeRate, this.camera, this.aggroReveals)
            Lights.onFrame(timeRate, MyPlayer.myModel?.model?.rotation.y)
            StepMarksRenderer.field?.onFrame(actualTime, Lights.indoor ? 1 : Lights.localLightFactor)
            FoggyAreaManager.onFrame()
            CharacterManager.onFrame(timeRate, actualTime, this.frame)
            NpcManager.onFrame(timeRate, actualTime, this.frame)
            MonsterManager.onFrame(timeRate, actualTime, this.frame)
            updateFoliageInteractions(actualTime)
            GroundItemsManager.onFrame(timeRate, actualTime)
            Controller.updateHoverNames(scene, actualTime)

            GfxManager.onFrame(actualTime)
            ArrowsManager.onFrame(timeRate, actualTime)
            TargetingManager.onFrame(timeRate, actualTime)
            TreeManager.onFrame(this.aggroReveals)
            OverlayManager.updateTargetMarkers(actualTime, GMManager.pictureMode.value || !Settings.hud.markers ? 0 : Settings.targetMarkerOpacity)
            OnScreenMessageManager.onFrame(actualTime)
            if (!Settings.isDetalLevelLow()) {
                OverlayManager.onFrame(timeRate, actualTime, Settings.hud.overlay)
            }
            if (GMManager.gmPanelVisible.value) GMManager.onFrame(timeRate, actualTime)
        }

        if (this.frame % 2 === 0) {
            if (Settings.isDetalLevelLow()) {
                OverlayManager.onFrame(timeRate, actualTime, Settings.hud.overlay)
            }

            if (Settings.hud.target) SelectedTargetPanel.onFrame(actualTime)
            MyStatusPanel.onFrame(actualTime)
            ActionButtonsManager.onFrame(actualTime)
            GuiButtonsManager.onFrame(actualTime, Settings.hud.opportunities)
            if (Settings.hud.player) GoldManager.onFrame(actualTime)
        }

        if (this.frame % 10 === 2) {
            StepMarksRenderer.update(actualTime)
            FightSplatsRenderer.update(actualTime)
        }

        if (this.frame % 10 === 7) {
            StaticsManager.resolveSounds()
        }

        if (this.frame % 10 === 5) {
            // Reveal as the player moves, with a regular refresh for moving markers.
            MiniMap.updateMiniMap(this.frame % 60 !== 15)
        }

        if (this.frame % 60 === 45) {
            AudioManager.processOneFrame()
        }

        if (this.frame % 600 === 0) {
            StepMarksRenderer.updateInLocalStorage()
        }

        Connector.processMessages(actualTime)
        this.actorContactShadows?.update()
        if (this.camera && Lights.indoor && TerrainManager.cavernTerrain) {
            const player = MyPlayer.myChar
            const feet = player && !MyPlayer.worldTransitionPending ? MyPlayer.myModel?.node.getAbsolutePosition() ?? player.pos : null
            const target = TargetingManager.selectedTarget
            TerrainManager.cavernTerrain.updateView(this.camera, feet, player?.getModelHeight() ?? 0, timeRate,
                target === player ? null : target, this.aggroReveals)
        }
        if (MyPlayer.myChar) ActiveMeshFreezer.updateViewPosition(MyPlayer.myChar.pos)
        const camera = this.camera!
        StoryManager.beforeRender(timeRate, camera)
        scene.render()
        StoryManager.afterRender(scene, camera)
        flushActorVisualPreparation(scene, frameStartedAt)
        this.idlePreparation.update(frameStartedAt, MyPlayer.worldTransitionPending ||
            MyPlayer.myChar?.getMoveAngle() != null || !!MyPlayer.myChar?.autoAttackTarget, collectIdlePreparation)

        if (this.frame % 10 === 0) {
            this.actualizeDebug(scene)
        }

        if (!ViewportManager.viewPortInitialized) ViewportManager.calculateViewport(this.camera)
    },

    setCullingFrequency(scene: Scene, everyNFrames: number) {
        // Unfreeze world matrix pro rodice vseho u ceho budeme delat instancedMeshe
        // ShotMgr.pulseLaserMesh.unfreezeWorldMatrix();

        let frameCount = 0;
        scene.onBeforeRenderObservable.add(() => {
            frameCount++
            if (frameCount % everyNFrames === 0) {

                // Manuální update world matric jen pro root mesh vsech instanci
                // ShotMgr.pulseLaserMesh.computeWorldMatrix(true)
            }
        });
    },

    updateSpellGlow() {
        if (this.scene) configureSpellGlowLayer(this.scene, Settings.isGlowLayerEnabled())
    },

    createScene(engine: Engine) {
        // Lights.initialize starts each scene outdoors. Match it so the next world packet reapplies indoor mode.
        this.environmentType = 'outdoor'
        this.worldEnvironmentMap = 'outdoor'
        this.scene = new Scene(engine)
        // Upload equipment after Babylon has evaluated this frame's bone animation.
        this.scene.onBeforeRenderObservable.add(() => EquipManager.onFrame())
        this.scene.clearColor = new Color4(0, 0, 0, 1)
        this.scene.imageProcessingConfiguration.exposure = 1.2
        // Controller resolves gameplay and editor hits explicitly from the pointer coordinates.
        this.scene.skipPointerDownPicking = true
        this.scene.skipPointerUpPicking = true
        this.scene.skipPointerMovePicking = true
        this.scene.autoClear = false
        this.scene.autoClearDepthAndStencil = false

        this.scene.fogMode = Scene.FOGMODE_LINEAR
        this.scene.fogStart = 20
        this.scene.fogEnd = 50
        this.scene.fogColor = new Color3(0.2, 0.22, 0.24)
        this.scene.fogEnabled = FOG_ENABLED

        this.setAreaEnvironmentMap()
        this.brightnessChanged()
    },

    createEnvironmentTexture(scene: Scene) {
        return getEnvironmentTexture(scene, 'outdoor')
    },

    setAreaEnvironmentMap(id?: EnvironmentMapId) {
        setSceneEnvironmentMap(this.scene, id ?? this.worldEnvironmentMap)
    },

    brightnessChanged() {
        if (!this.scene) {
            return
        }
        this.scene.environmentIntensity = getBrightnessIntensityFactor(Settings.brightness)
            * environmentIntensityAt(this.environmentType === 'indoor', Lights.daylightFactor, WorldAreaManager)
        this.scene.fogEnabled = FOG_ENABLED && this.environmentType !== 'indoor'

        this.scene.markAllMaterialsAsDirty(Material.AllDirtyFlag)
    },

    setWorldEnvironmentType(environmentType: string | null | undefined, category?: string) {
        this.idlePreparation = new IdlePreparation()
        this.environmentType = environmentType === 'indoor' ? 'indoor' : 'outdoor'
        this.worldEnvironmentMap = this.environmentType === 'outdoor' ? 'outdoor'
            : isCavernEnvironmentMapId(category) ? category : 'rocky-cavern'
        this.setAreaEnvironmentMap()
        AudioManager.setAmbientSoundForEnvironment(this.environmentType)
        this.brightnessChanged()
        Lights.setIndoor(this.environmentType === 'indoor')
        // Rasterize the shared dust gradients during loading, before the first footfall.
        if (this.environmentType === 'indoor') getCavernDustTexture(this.scene)
        ViewportManager.viewPortInitialized = false
        WorldRenderer.lastPos = null
    },

    getCameraSetup() {
        let cameraPosition = new Vector3(-12, 12, -12)
        if (Settings.touchEnabled) {
            cameraPosition = new Vector3(-10, 12, -10)
        }
        let cameraViewY = -2
        if (Settings.closeView) {
            cameraPosition.x = -5
            cameraPosition.y = 5
            cameraPosition.z = -5
            cameraViewY = 0
        }

        cameraPosition.scaleInPlace(Settings.cameraDistance / 100)

        return { cameraPosition, cameraViewY }
    },

    updateCamera() {
        if (!this.camera) {
            return
        }

        const { cameraPosition, cameraViewY } = this.getCameraSetup()
        this.camera.position.copyFrom(cameraPosition)
        this.camera.setTarget(new Vector3(0, cameraViewY, 0))
        ViewportManager.viewPortInitialized = false
        WorldRenderer.lastPos = null
    },

    createCamera() {
        const { cameraPosition, cameraViewY } = this.getCameraSetup()

        this.camera = new FreeCamera('camera1', cameraPosition, this.scene)
        this.camera.setTarget(new Vector3(0, cameraViewY, 0))
        this.camera.parent = MyPlayer.myModel!.node
    },

    toggleDebug() {
        if (!this.inspectorDisplayed) {
            Inspector.Show(this.scene, {})
            this.inspectorDisplayed = true
        } else {
            Inspector.Hide()
            this.inspectorDisplayed = false
        }
    },

    actualizeDebug(scene: Scene) {
        const instrumentation = this.instrumentation!
        const frameTime = instrumentation.frameTimeCounter.lastSecAverage
        const theoreticalFps = frameTime > 0 ? (1000 / frameTime).toFixed(0) : '–'
        const activeMeshesMs = instrumentation.activeMeshesEvaluationTimeCounter.lastSecAverage
        MiniMap.setDebugInfo(
            this.fps, theoreticalFps, activeMeshesMs,
            MyPlayer.myChar?.getPositionRounded().toString() ?? '-',
            instrumentation.drawCallsCounter.current, scene.getActiveIndices() / 3, ActiveMeshFreezer.unfreezeCount
        )
    },

    async requestFullscreen() {
        if (isTauriDesktop()) {
            await invoke('set_fullscreen', { fullscreen: true })
            return
        }
        if (screenFull.request) {
            installFullscreenKeyboardLock()
            await screenFull.request()
        }
    },

    async toggleFullscreen() {
        if (isTauriDesktop()) {
            await invoke('toggle_fullscreen')
            return
        }
        if (screenFull.toggle) {
            installFullscreenKeyboardLock()
            await screenFull.toggle()
        }
    },

    async exitFullscreen() {
        if (isTauriDesktop()) {
            await invoke('set_fullscreen', { fullscreen: false })
            return
        }
        if (screenFull.isFullscreen && screenFull.exit) {
            screenFull.exit()
        }
    },
}
