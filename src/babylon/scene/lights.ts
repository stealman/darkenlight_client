import {
    AbstractMesh,
    Color3,
    DirectionalLight,
    Material,
    Mesh,
    Scalar,
    Scene,
    ShadowGenerator,
    SpotLight,
    TransformNode,
    Vector3,
} from '@babylonjs/core'
import { getBrightnessIntensityFactor, Settings } from '@/settings/settings'
import { GameShadowGenerator } from '@/babylon/scene/lighting/gameShadowGenerator'
import type { DayNightCycleSync } from '@/network/messageIfs'
import type { StaticLightProfile, StaticLightSlot, StaticLightSource } from '@/babylon/scene/lighting/lightTypes'
import {
    BUILDING_PERSONAL_LIGHT_HEIGHT,
    BUILDING_PERSONAL_LIGHT_TRANSITION_SECONDS,
    DAY_SUN_COLOR,
    DEFAULT_DAY_NIGHT_CYCLE_DURATION_MS,
    DEFAULT_ENVIRONMENT_INTENSITY,
    getPersonalLightRange,
    INDOOR_PERSONAL_LIGHT_HEIGHT,
    INITIAL_DAY_NIGHT_PHASE,
    OUTDOOR_PERSONAL_LIGHT_HEIGHT,
    PERSONAL_LIGHT_COLOR,
    PERSONAL_LIGHT_DIRECTION,
    PERSONAL_LIGHT_INTENSITY_FACTOR,
    PERSONAL_LIGHT_POSITION,
    PERSONAL_LIGHT_X_OFFSET,
    PERSONAL_LIGHT_Z_OFFSET,
    PLAYER_LIGHT_DIRECTION,
    PLAYER_LIGHT_TURN_SPEED,
} from '@/babylon/scene/lighting/lightConfig'
import {
    FOG_ENABLED,
    getDayNightPhase,
    getGameTimeInfo,
    resetDayNightLighting,
    synchronizeDayNightCycle,
    updateDayNightLighting,
} from '@/babylon/scene/lighting/dayNightLighting'
import {
    clearStaticLights,
    configureStaticLightMaterials,
    getActorStaticLightLimit,
    getStaticLightLimit,
    invalidateStaticShadowMaps,
    onLightsFrame,
    registerStaticLight,
    resetStaticLighting,
    unregisterStaticLight,
    updateStaticLightShadowMode,
    warmUpStaticShadowMaps,
} from '@/babylon/scene/lighting/staticLighting'
import {
    ActorStaticShadowRangeTest,
    addShadowCaster as addMeshShadowCaster,
    compileActorLightVariants,
    pruneDisposedMeshReferences,
    registerActorLightMesh,
    registerSharedLightMesh,
    removeShadowCaster as removeMeshShadowCaster,
    resetMeshLighting,
    supportsParallelShaderCompilation,
    unregisterActorLightMesh,
    unregisterSharedLightMesh,
    updateActorLightMesh,
    updateActorLightMeshes,
    updateActorStaticShadowCasters,
    updateSharedLightMesh,
    updateSharedLightMeshes,
    warmActorMaterial,
    warmLocalPlayerLightMaterial,
    warmUpPooledActorShaders,
    warmUpShadowCasterShaders,
} from '@/babylon/scene/lighting/meshLighting'

export { FOG_ENABLED }
export type { StaticLightProfile }

export const Lights = {
    shadow: {} as ShadowGenerator,
    sunShadowDarkness: 0,
    sunLight: {} as DirectionalLight,
    personalLight: {} as SpotLight,
    personalShadow: {} as ShadowGenerator,
    staticShadowGenerators: [] as ShadowGenerator[],
    staticLights: new Map<string, StaticLightSource>(),
    shaderLights: [] as StaticLightSource[],
    staticLightSlots: [] as StaticLightSlot[],
    sharedLightMeshes: new Map<AbstractMesh, number | undefined>(),
    actorLightMeshes: new Set<AbstractMesh>(),
    actorStaticShadowCasters: new Set<AbstractMesh>(),
    unfilteredActorStaticShadowCasters: new Set<AbstractMesh>(),
    actorStaticShadowRangeTests: new WeakMap<AbstractMesh, ActorStaticShadowRangeTest>(),
    filteredStaticShadowCasters: new Set<AbstractMesh>(),
    filteredPersonalShadowCasters: new Set<AbstractMesh>(),
    activePersonalShadowCasters: new Set<AbstractMesh>(),
    shadowCasterRangeTests: new WeakMap<AbstractMesh, ActorStaticShadowRangeTest>(),
    actorMaterialWarmups: new WeakMap<Material, Promise<void>>(),
    localPlayerLightWarmups: new WeakMap<Material, Promise<void>>(),
    localPlayerLightWarmingMeshes: new Set<AbstractMesh>(),
    dayNightShadersWarmed: false,
    destinationShadersPending: false,
    staticLightFlickerTime: 0,
    actorStaticShadowCasterUpdateTime: 0,
    staticLightAssignmentUpdateTime: 0,
    staticLightAssignmentsDirty: true,
    dayNightDayAtSync: 1,
    dayNightPhaseAtSync: INITIAL_DAY_NIGHT_PHASE,
    dayNightCycleDurationMs: DEFAULT_DAY_NIGHT_CYCLE_DURATION_MS,
    dayNightSynchronizedAt: 0,
    dayNightPaused: false,
    daylightFactor: 1,
    localLightFactor: 0,
    personalLightFactor: 0,
    indoor: false,
    insideBuilding: false,
    buildingInteriorBlend: 0,
    personalLightYaw: undefined as number | undefined,
    personalShadowLightPosition: new Vector3(Number.NaN, Number.NaN, Number.NaN),
    personalShadowLightDirection: Vector3.Zero(),

    initialize(scene: Scene, {terrainSunShadows = false} = {}) {
        resetStaticLighting(this)
        resetMeshLighting(this)
        this.dayNightShadersWarmed = false
        this.destinationShadersPending = false
        this.indoor = false
        this.insideBuilding = false
        this.buildingInteriorBlend = 0
        this.personalLightYaw = undefined
        this.personalShadowLightPosition.set(Number.NaN, Number.NaN, Number.NaN)
        resetDayNightLighting(this)
        this.sunLight = new DirectionalLight("sunLight", new Vector3(-0.75, -0.75, 0.3), scene)
        this.sunLight.position = new Vector3(30, 30, 30);
        // Keep the sun shadow projection stable and player-centered. Babylon's
        // automatic caster fitting can produce a very different projection as
        // thin-instance render lists change between distant map areas.
        this.sunLight.shadowFrustumSize = 96
        this.sunLight.shadowMinZ = 0.1
        this.sunLight.shadowMaxZ = 128
        this.sunLight.diffuse.copyFrom(DAY_SUN_COLOR)

        this.personalLight = new SpotLight(
            "personalIndoorLight",
            PERSONAL_LIGHT_POSITION.clone(),
            PERSONAL_LIGHT_DIRECTION.clone(),
            Math.PI * 0.96,
            3, // Fade the angular falloff close to zero before the cone cutoff.
            scene,
        )
        this.personalLight.diffuse.copyFrom(PERSONAL_LIGHT_COLOR)
        this.personalLight.specular.copyFrom(this.personalLight.diffuse)
        this.personalLight.intensity = 3.5 * PERSONAL_LIGHT_INTENSITY_FACTOR
        this.personalLight.range = getPersonalLightRange(Settings.deviceType)

        if (Settings.isShadowsEnabled()) {
            const shadow = this.shadow = new GameShadowGenerator(Settings.detailLevel.shadowQuality == 2 ? 4096 : 2048, this.sunLight, false)
            shadow.trackRenderedTransform = true
            shadow.usePoissonSampling = true
            shadow.forceBackFacesOnly = true
            const personalShadow = this.personalShadow = new GameShadowGenerator(Settings.detailLevel.shadowQuality == 2 ? 2048 : 1024, this.personalLight, false)
            personalShadow.trackRenderedTransform = true
            personalShadow.bias = 0.005
            personalShadow.usePoissonSampling = true
            personalShadow.filteringQuality = Settings.detailLevel.shadowQuality === 2
                ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_MEDIUM
            personalShadow.frustumEdgeFalloff = 0.3
            this.personalLight.shadowMinZ = 0.05
            this.personalLight.shadowMaxZ = this.personalLight.range
            this.personalLight.shadowEnabled = true
        }
        this.setTerrainSunShadows(terrainSunShadows)

        this.sunLight.setEnabled(true)
        this.personalLight.setEnabled(false)
        this.brightnessChanged()
    },

    setTerrainSunShadows(enabled: boolean) {
        this.sunShadowDarkness = enabled ? 0.10 : 0
        if (!Settings.isShadowsEnabled()) return
        // A small negative bias keeps back-face shadows attached at the foot of the terrain.
        this.shadow.bias = enabled ? -0.00065 : 0.001
        this.shadow.blurScale = enabled ? 2.3 : 2
    },

    configureStaticLightMaterials() {
        configureStaticLightMaterials(this)
        // Equipment source meshes register before static slots are created.
        // Refresh them once now so their stable shared layout includes those
        // slots; afterwards it never needs a per-frame rebuild.
        updateSharedLightMeshes(this)
        updateActorStaticShadowCasters(this)
    },

    registerStaticLight(id: string, position: Vector3, profile: StaticLightProfile) {
        registerStaticLight(this, id, position, profile)
    },

    unregisterStaticLight(id: string) {
        unregisterStaticLight(this, id)
    },

    clearStaticLights() {
        clearStaticLights(this)
    },

    invalidateStaticShadowMaps() {
        invalidateStaticShadowMaps(this)
    },

    enableTransparentShadowCasters() {
        const generators = [this.shadow, this.personalShadow, ...this.staticShadowGenerators]
        generators.forEach(generator => {
            if (generator?.getShadowMap != null) {
                generator.transparencyShadow = true
                generator.enableSoftTransparentShadow = false
            }
        })
    },

    onFrame(timeRate: number, playerYaw?: number) {
        if (playerYaw != null && playerYaw !== this.personalLightYaw) {
            const currentYaw = this.personalLightYaw ?? playerYaw
            const turn = Scalar.NormalizeRadians(playerYaw - currentYaw)
            const maxTurn = PLAYER_LIGHT_TURN_SPEED * timeRate
            const yaw = Math.abs(turn) <= maxTurn ? playerYaw : currentYaw + Math.sign(turn) * maxTurn
            this.personalLightYaw = yaw
            // The character model faces +X at zero yaw.
            this.personalLight.direction.set(
                PLAYER_LIGHT_DIRECTION.x * Math.cos(yaw),
                PLAYER_LIGHT_DIRECTION.y,
                -PLAYER_LIGHT_DIRECTION.x * Math.sin(yaw),
            )
        }
        const targetBlend = this.insideBuilding ? 1 : 0
        if (this.buildingInteriorBlend !== targetBlend) {
            const step = timeRate / BUILDING_PERSONAL_LIGHT_TRANSITION_SECONDS
            this.buildingInteriorBlend = this.buildingInteriorBlend < targetBlend
                ? Math.min(this.buildingInteriorBlend + step, targetBlend)
                : Math.max(this.buildingInteriorBlend - step, targetBlend)
            this.updatePersonalLightPosition()
        }
        onLightsFrame(this, timeRate)
    },

    registerDynamicLightMesh(mesh: AbstractMesh, _positionResolver?: () => Vector3 | null) {
        this.registerSharedLightMesh(mesh)
    },

    unregisterDynamicLightMesh(mesh: AbstractMesh) {
        this.unregisterSharedLightMesh(mesh)
    },

    registerSharedLightMesh(mesh: AbstractMesh, staticLightLimit?: number) {
        registerSharedLightMesh(this, mesh, staticLightLimit)
    },

    unregisterSharedLightMesh(mesh: AbstractMesh) {
        unregisterSharedLightMesh(this, mesh)
    },

    updateSharedLightMeshes() {
        updateSharedLightMeshes(this)
    },

    updateSharedLightMesh(mesh: AbstractMesh) {
        updateSharedLightMesh(this, mesh)
    },

    registerActorLightMesh(mesh: AbstractMesh) {
        registerActorLightMesh(this, mesh)
    },

    unregisterActorLightMesh(mesh: AbstractMesh) {
        unregisterActorLightMesh(this, mesh)
    },

    supportsParallelShaderCompilation(): boolean {
        return supportsParallelShaderCompilation(this)
    },

    warmActorMaterial(mesh: AbstractMesh): Promise<void> {
        return warmActorMaterial(this, mesh)
    },

    updateActorLightMeshes() {
        updateActorLightMeshes(this)
    },

    updateActorLightMesh(mesh: AbstractMesh) {
        updateActorLightMesh(this, mesh)
    },

    updateActorStaticShadowCasters() {
        updateActorStaticShadowCasters(this)
    },

    warmLocalPlayerLightMaterial(mesh: AbstractMesh): Promise<void> {
        return warmLocalPlayerLightMaterial(this, mesh)
    },

    async compileActorLightVariants(mesh: AbstractMesh, material: Material) {
        await compileActorLightVariants(this, mesh, material)
    },

    getEnvironmentIntensity(): number {
        return DEFAULT_ENVIRONMENT_INTENSITY * getBrightnessIntensityFactor(Settings.brightness)
    },

    async warmUpDayNightCycle(onProgress?: (completed: number, total: number) => void) {
        if (this.dayNightShadersWarmed) {
            onProgress?.(1, 1)
            return
        }

        const scene = this.sunLight.getScene()
        onProgress?.(0, 1)
        try {
            this.onFrame(0)
            scene.markAllMaterialsAsDirty(Material.LightDirtyFlag)
            await scene.whenReadyAsync()
            if (Settings.isShadowsEnabled()) {
                await warmUpShadowCasterShaders(this)
                warmUpStaticShadowMaps(this)
            }
            scene.render()

            onProgress?.(1, 1)
            this.dayNightShadersWarmed = true
        } catch (error) {
            console.warn('Day/night shader warm-up failed', error)
        } finally {
            this.updateDayNightLighting()
        }
    },

    async warmUpDestinationShaders() {
        this.destinationShadersPending = false
        const pending = [warmUpPooledActorShaders(this)]
        if (Settings.isShadowsEnabled()) pending.push(warmUpShadowCasterShaders(this))
        await Promise.all(pending)
    },

    attachPersonalLight(parent: TransformNode) {
        this.personalLight.parent = parent
        this.personalLightYaw = undefined
        this.updatePersonalLightPosition()
        this.personalLight.direction.copyFrom(PERSONAL_LIGHT_DIRECTION)
    },

    updatePersonalLightPosition() {
        const normalHeight = this.indoor ? INDOOR_PERSONAL_LIGHT_HEIGHT : OUTDOOR_PERSONAL_LIGHT_HEIGHT
        this.personalLight.position.set(
            PERSONAL_LIGHT_X_OFFSET,
            normalHeight
                + ((BUILDING_PERSONAL_LIGHT_HEIGHT - normalHeight) * this.buildingInteriorBlend),
            PERSONAL_LIGHT_Z_OFFSET,
        )
    },

    addShadowCaster(mesh: Mesh | AbstractMesh, castPersonalShadow: boolean = true, castStaticShadow: boolean = false, castOutdoorStaticShadow: boolean = false, filterActorStaticShadowByDistance: boolean = true, actorStaticShadowRangeTest?: ActorStaticShadowRangeTest, filterPersonalShadowByDistance: boolean = castOutdoorStaticShadow, castSunShadow: boolean = true) {
        addMeshShadowCaster(this, mesh, castPersonalShadow, castStaticShadow, castOutdoorStaticShadow, filterActorStaticShadowByDistance, actorStaticShadowRangeTest, filterPersonalShadowByDistance, castSunShadow)
    },

    removeShadowCaster(mesh: Mesh | AbstractMesh, castPersonalShadow: boolean = true, castStaticShadow: boolean = false, castOutdoorStaticShadow: boolean = false) {
        removeMeshShadowCaster(this, mesh, castPersonalShadow, castStaticShadow, castOutdoorStaticShadow)
    },

    pruneDisposedMeshReferences() {
        pruneDisposedMeshReferences(this)
    },

    brightnessChanged() {
        this.updateDayNightLighting()
    },

    setIndoor(indoor: boolean) {
        if (indoor !== this.indoor) {
            this.actorMaterialWarmups = new WeakMap()
            this.localPlayerLightWarmups = new WeakMap()
            this.destinationShadersPending = this.dayNightShadersWarmed
        }
        if (indoor !== this.indoor && Settings.isShadowsEnabled()) {
            const shadow = this.personalShadow
            shadow.filter = indoor ? ShadowGenerator.FILTER_PCF : ShadowGenerator.FILTER_POISSONSAMPLING
            // PCF compares projected hardware depth; keep the offset small at floor level.
            shadow.bias = shadow.usePercentageCloserFiltering ? 0.00075 : 0.005
            this.personalLight.shadowMinZ = shadow.usePercentageCloserFiltering ? 0.25 : 0.05
            shadow.getShadowMap()?.resetRefreshCounter()
        }
        this.indoor = indoor
        this.staticLightAssignmentsDirty = true
        this.updatePersonalLightPosition()
        updateActorStaticShadowCasters(this)
        updateStaticLightShadowMode(this)
        this.brightnessChanged()
        this.updateSharedLightMeshes()
        this.updateActorLightMeshes()
    },

    setInsideBuilding(insideBuilding: boolean) {
        if (this.insideBuilding === insideBuilding) {
            return
        }
        this.insideBuilding = insideBuilding
    },

    synchronizeDayNightCycle(sync: DayNightCycleSync | null | undefined) {
        synchronizeDayNightCycle(this, sync)
    },

    getDayNightPhase(): number {
        return getDayNightPhase(this)
    },

    getGameTimeInfo() {
        return getGameTimeInfo(this)
    },

    updateDayNightLighting() {
        updateDayNightLighting(this)
    },

    getStaticLightLimit(): number {
        return getStaticLightLimit(this)
    },

    getActorStaticLightLimit(): number {
        return getActorStaticLightLimit(this)
    },

}
