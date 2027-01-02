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
import { Settings } from '@/settings/settings'
import type { EnvironmentLighting } from '@game/world/environmentMaps'
import { GameSpotLight } from '@/babylon/scene/lighting/gameSpotLight'
import { GameShadowGenerator } from '@/babylon/scene/lighting/gameShadowGenerator'
import type { DayNightCycleSync } from '@/network/messageIfs'
import type { StaticLightProfile, StaticLightSlot, StaticLightSource } from '@/babylon/scene/lighting/lightTypes'
import {
    BUILDING_PERSONAL_LIGHT_EXPONENT,
    BUILDING_PERSONAL_LIGHT_POSITION,
    BUILDING_PERSONAL_LIGHT_RANGE,
    BUILDING_PERSONAL_LIGHT_TRANSITION_SECONDS,
    DAY_SUN_COLOR,
    DEFAULT_DAY_NIGHT_CYCLE_DURATION_MS,
    getPersonalLightRange,
    INDOOR_PERSONAL_LIGHT_HEIGHT,
    INITIAL_DAY_NIGHT_PHASE,
    OUTDOOR_PERSONAL_LIGHT_HEIGHT,
    PERSONAL_LIGHT_COLOR,
    PERSONAL_LIGHT_DIRECTION,
    PERSONAL_LIGHT_EXPONENT,
    PERSONAL_LIGHT_INTENSITY_FACTOR,
    PERSONAL_LIGHT_POSITION,
    PERSONAL_LIGHT_X_OFFSET,
    PERSONAL_LIGHT_Z_OFFSET,
    PERSONAL_SHADOW_MAX_TRAVEL,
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
    warmUpVisibleShaders,
    warmUpShadowCasterShaders,
} from '@/babylon/scene/lighting/meshLighting'

export { FOG_ENABLED }
export type { StaticLightProfile }

export const Lights = {
    shadow: {} as ShadowGenerator,
    sunLight: {} as DirectionalLight,
    personalLight: {} as SpotLight,
    personalShadow: {} as GameShadowGenerator,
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
    environmentLighting: undefined as EnvironmentLighting | undefined,
    localLightFactor: 0,
    personalLightFactor: 0,
    indoor: false,
    insideBuilding: false,
    buildingInteriorProgress: 0,
    get buildingInteriorBlend(): number {
        return Scalar.SmoothStep(0, 1, this.buildingInteriorProgress)
    },
    personalLightYaw: undefined as number | undefined,

    initialize(scene: Scene, {terrainSunShadows = false, environmentLighting}: {
        terrainSunShadows?: boolean, environmentLighting?: EnvironmentLighting
    } = {}) {
        this.environmentLighting = environmentLighting
        resetStaticLighting(this)
        resetMeshLighting(this)
        this.dayNightShadersWarmed = false
        this.destinationShadersPending = false
        this.indoor = false
        this.insideBuilding = false
        this.buildingInteriorProgress = 0
        this.personalLightYaw = undefined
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

        this.personalLight = new GameSpotLight(
            "personalIndoorLight",
            PERSONAL_LIGHT_POSITION.clone(),
            PERSONAL_LIGHT_DIRECTION.clone(),
            Math.PI * 0.96,
            PERSONAL_LIGHT_EXPONENT,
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
            personalShadow.backFaceCasters = new WeakSet<AbstractMesh>()
            personalShadow.maxParentTravel = PERSONAL_SHADOW_MAX_TRAVEL
            // A 156-degree projection spreads the PCF kernel over a wider patch of
            // ground while keeping the dim outer edge of the light out of the map.
            this.personalLight.shadowAngleScale = (156 * Math.PI / 180) / this.personalLight.angle
            personalShadow.frustumEdgeFalloff = .22
            personalShadow.usePercentageCloserFiltering = true
            personalShadow.filteringQuality = Settings.detailLevel.shadowQuality === 2
                ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_MEDIUM
            // Babylon falls back to Poisson on devices without comparison samplers.
            const pcf = personalShadow.usePercentageCloserFiltering
            personalShadow.bias = pcf ? .00075 : .002
            this.personalLight.shadowMinZ = pcf ? .25 : .05
            this.personalLight.shadowMaxZ = this.personalLight.range
            this.personalLight.shadowEnabled = true
        }
        this.setTerrainSunShadows(terrainSunShadows)

        this.sunLight.setEnabled(true)
        this.personalLight.setEnabled(false)
        this.brightnessChanged()
    },

    setTerrainSunShadows(enabled: boolean) {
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
        const previousYaw = this.personalLightYaw
        if (playerYaw != null && playerYaw !== previousYaw) {
            const currentYaw = previousYaw ?? playerYaw
            const turn = Scalar.NormalizeRadians(playerYaw - currentYaw)
            const maxTurn = PLAYER_LIGHT_TURN_SPEED * timeRate
            this.personalLightYaw = Math.abs(turn) <= maxTurn ? playerYaw : currentYaw + Math.sign(turn) * maxTurn
        }
        // Reverse along the same curve if the player turns back in the doorway.
        if (this.buildingInteriorProgress !== (this.insideBuilding ? 1 : 0)) {
            const step = timeRate / BUILDING_PERSONAL_LIGHT_TRANSITION_SECONDS
            this.buildingInteriorProgress = Scalar.Clamp(this.buildingInteriorProgress + (this.insideBuilding ? step : -step))
            this.updatePersonalLight()
        } else if (previousYaw !== this.personalLightYaw && !this.insideBuilding) {
            this.updatePersonalLightDirection()
        }
        onLightsFrame(this, timeRate)
        if (Settings.isShadowsEnabled()) this.personalShadow.refreshAfterMovement()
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

    async warmUpDayNightCycle(onProgress?: (completed: number, total: number) => void, whileWaiting?: () => void) {
        if (this.dayNightShadersWarmed) {
            onProgress?.(1, 1)
            return
        }

        const scene = this.sunLight.getScene()
        onProgress?.(0, 1)
        try {
            this.onFrame(0)
            scene.markAllMaterialsAsDirty(Material.LightDirtyFlag)
            scene.render()
            await warmUpVisibleShaders(scene, onProgress, whileWaiting)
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
        const pending = [warmUpVisibleShaders(this.sunLight.getScene())]
        if (Settings.isShadowsEnabled()) pending.push(warmUpShadowCasterShaders(this))
        await Promise.all(pending)
    },

    attachPersonalLight(parent: TransformNode) {
        this.personalLight.parent = parent
        this.personalLightYaw = undefined
        this.updatePersonalLight()
    },

    updatePersonalLightDirection() {
        const {direction} = this.personalLight
        const yaw = this.personalLightYaw
        if (yaw == null || this.buildingInteriorBlend === 1) {
            direction.copyFrom(PERSONAL_LIGHT_DIRECTION)
            return
        }
        // The character model faces +X at zero yaw. In a room, aim back towards the player's feet.
        direction.set(PLAYER_LIGHT_DIRECTION.x * Math.cos(yaw), PLAYER_LIGHT_DIRECTION.y,
            -PLAYER_LIGHT_DIRECTION.x * Math.sin(yaw))
        if (this.buildingInteriorBlend > 0) {
            Vector3.LerpToRef(direction, PERSONAL_LIGHT_DIRECTION, this.buildingInteriorBlend, direction)
            direction.normalize()
        }
    },

    updatePersonalLight() {
        const blend = this.buildingInteriorBlend
        const normalHeight = this.indoor ? INDOOR_PERSONAL_LIGHT_HEIGHT : OUTDOOR_PERSONAL_LIGHT_HEIGHT
        const position = this.personalLight.position
        position.set(PERSONAL_LIGHT_X_OFFSET, normalHeight, PERSONAL_LIGHT_Z_OFFSET)
        Vector3.LerpToRef(position, BUILDING_PERSONAL_LIGHT_POSITION, blend, position)
        this.personalLight.exponent = Scalar.Lerp(PERSONAL_LIGHT_EXPONENT, BUILDING_PERSONAL_LIGHT_EXPONENT, blend)
        this.personalLight.range = Scalar.Lerp(getPersonalLightRange(Settings.deviceType), BUILDING_PERSONAL_LIGHT_RANGE, blend)
        this.updatePersonalLightDirection()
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
            if (Settings.isShadowsEnabled()) this.personalShadow.getShadowMap()?.resetRefreshCounter()
        }
        this.indoor = indoor
        this.staticLightAssignmentsDirty = true
        this.updatePersonalLight()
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
