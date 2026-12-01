import {
    AbstractMesh,
    DirectionalLight,
    RenderTargetTexture,
    ShadowGenerator,
    SpotLight,
    Vector3,
} from '@babylonjs/core'
import { Materials } from '@/babylon/materials'
import { GameShadowGenerator } from '@/babylon/scene/lighting/gameShadowGenerator'
import { MyPlayer } from '@/data/myPlayer'
import { getBrightnessIntensityFactor, Settings } from '@/settings/settings'
import {
    ACTOR_STATIC_LIGHT_LIMIT,
    ACTOR_STATIC_SHADOW_CASTER_UPDATE_SECONDS,
    LARGE_CAMPFIRE_SHADOW_MAP_SIZE,
    LARGE_CAMPFIRE_SHADOW_SLOT_COUNT,
    OUTDOOR_ACTOR_STATIC_LIGHT_LIMIT,
    OUTDOOR_STATIC_LIGHT_INTENSITY_FACTOR,
    OUTDOOR_STATIC_LIGHT_LIMITS,
    OUTDOOR_STATIC_LIGHT_RANGE_FACTOR,
    STATIC_SHADOW_MAP_SIZE,
    STATIC_LIGHT_DEFAULT_BRIGHTNESS_FACTOR,
    STATIC_LIGHT_FADE_SECONDS,
    STATIC_LIGHT_ASSIGNMENT_UPDATE_SECONDS,
    STATIC_LIGHT_LIMITS,
    STATIC_LIGHT_PULSE_AMPLITUDE,
    STATIC_LIGHT_PULSE_PERIOD_SECONDS,
    STATIC_SHADOW_LIGHT_LIMITS,
    intermittentShadowRefreshRate,
} from '@/babylon/scene/lighting/lightConfig'
import type {
    StaticLightProfile,
    StaticLightSlot,
    StaticLightSource,
} from '@/babylon/scene/lighting/lightTypes'

export interface StaticLightingHost {
    sunLight: DirectionalLight
    personalLight: SpotLight
    staticShadowGenerators: ShadowGenerator[]
    staticLights: Map<string, StaticLightSource>
    staticLightSlots: StaticLightSlot[]
    staticLightFlickerTime: number
    actorStaticShadowCasterUpdateTime: number
    staticLightAssignmentUpdateTime: number
    staticLightAssignmentsDirty: boolean
    localLightFactor: number
    indoor: boolean
    updateDayNightLighting(): void
    updateSharedLightMeshes(): void
    updateActorLightMeshes(): void
    updateActorStaticShadowCasters(): void
}

const DEFAULT_STATIC_LIGHT_DIRECTION = new Vector3(0, -1, 0)
const DEFAULT_STATIC_LIGHT_ANGLE = Math.PI * 0.96
const DEFAULT_STATIC_LIGHT_PRIORITY = 1

export function resetStaticLighting(host: StaticLightingHost) {
    host.staticLights.clear()
    host.staticLightSlots = []
    host.staticShadowGenerators = []
    host.staticLightFlickerTime = 0
    host.actorStaticShadowCasterUpdateTime = ACTOR_STATIC_SHADOW_CASTER_UPDATE_SECONDS
    host.staticLightAssignmentUpdateTime = STATIC_LIGHT_ASSIGNMENT_UPDATE_SECONDS
    host.staticLightAssignmentsDirty = true
}

export function configureStaticLightMaterials(host: StaticLightingHost) {
    const staticLightLimit = STATIC_LIGHT_LIMITS[Settings.detailLevel.level - 1]
    const useStaticShadows = STATIC_SHADOW_LIGHT_LIMITS[Settings.detailLevel.level - 1] > 0
        && Settings.isShadowsEnabled()
    const useLargeStaticShadowMaps = Settings.isDetalLevelHigh() && !Settings.isPhoneOrTablet()
    // This is a material capacity, not the number of lights in the current
    // day/night phase. Keep it stable to avoid mismatched light UBO layouts.
    const maxLights = staticLightLimit + 2
    Materials.blockMat1!.maxSimultaneousLights = maxLights

    for (let i = 0; i < staticLightLimit; i++) {
        const light = new SpotLight(
            `staticLightSlot_${i}`,
            new Vector3(0, -1000, 0),
            new Vector3(0, -1, 0),
            Math.PI * 0.96,
            1,
            host.sunLight.getScene(),
        )
        light.intensity = 0
        light.range = 1
        light.renderPriority = 1
        // Keep enabled shadow-capable slots detached from ordinary scene meshes;
        // explicit shared/actor light lists are the only assignment source.
        light.excludeWithLayerMask = 0xffffffff
        // Keep every potential shadow slot compiled up front; runtime assignment
        // enables only the configured shadow budget without changing shaders.
        light.shadowEnabled = useStaticShadows
        light.setEnabled(true)

        let shadow: ShadowGenerator | null = null
        let standardShadow: ShadowGenerator | null = null
        let largeCampfireShadow: ShadowGenerator | null = null
        if (useStaticShadows) {
            standardShadow = createStaticShadowGenerator(host, light, STATIC_SHADOW_MAP_SIZE)
            if (useLargeStaticShadowMaps && i < LARGE_CAMPFIRE_SHADOW_SLOT_COUNT) {
                largeCampfireShadow = createStaticShadowGenerator(host, light, LARGE_CAMPFIRE_SHADOW_MAP_SIZE)
            }
            shadow = standardShadow
            light.getShadowGenerators()?.set(null, shadow)
            light.shadowMinZ = 0.05
            light.shadowMaxZ = 12
        }

        host.staticLightSlots.push({
            light,
            shadow,
            standardShadow,
            largeCampfireShadow,
            source: null,
            active: false,
            shadowActive: false,
            targetIntensity: 0,
            currentIntensity: 0,
            flickerOffset: new Vector3(),
            actorShadowCasters: new Set<AbstractMesh>(),
            staticShadowCasters: new Set<AbstractMesh>(),
        })
    }
}

function sameStaticLightProfile(a: StaticLightProfile, b: StaticLightProfile) {
    return a.color.equals(b.color) && a.height === b.height && a.intensity === b.intensity && a.range === b.range
        && a.flicker === b.flicker && a.flickerPosition === b.flickerPosition && a.pulse === b.pulse
        && a.castsShadows === b.castsShadows && a.castsActorShadows === b.castsActorShadows
        && (a.direction === b.direction || (a.direction != null && b.direction != null && a.direction.equals(b.direction)))
        && a.angle === b.angle && a.priority === b.priority && a.outdoorRangeFactor === b.outdoorRangeFactor
        && a.shadowMapSize === b.shadowMapSize
}

export function registerStaticLight(host: StaticLightingHost, id: string, position: Vector3, profile: StaticLightProfile) {
    let source = host.staticLights.get(id)
    if (source?.visible && source.registeredPosition.equals(position)
        && sameStaticLightProfile(source.registeredProfile, profile)) {
        source.position = position
        source.profile = profile
        return
    }

    const actorShadowModeChanged = source != null
        && source.registeredProfile.castsActorShadows !== profile.castsActorShadows
    // Static objects reuse mutable position and direction vectors when registering.
    const registeredProfile = {...profile, direction: profile.direction?.clone(), color: profile.color.clone()}
    if (source == null) {
        source = {
            id,
            position,
            profile,
            registeredPosition: position.clone(),
            registeredProfile,
            visible: true,
            flickerPhase: getStaticLightFlickerPhase(id),
        }
        host.staticLights.set(id, source)
    } else {
        source.position = position
        source.profile = profile
        source.registeredPosition.copyFrom(position)
        source.registeredProfile = registeredProfile
        source.visible = true
        host.staticLightSlots.forEach(slot => {
            if (slot.source === source) {
                invalidateStaticShadowSlot(slot)
            }
        })
    }
    if (actorShadowModeChanged) {
        host.updateActorStaticShadowCasters()
    }
    host.staticLightAssignmentsDirty = true
}

export function unregisterStaticLight(host: StaticLightingHost, id: string) {
    const source = host.staticLights.get(id)
    if (source?.visible) {
        source.visible = false
        host.staticLightAssignmentsDirty = true
    }
}

export function clearStaticLights(host: StaticLightingHost) {
    host.staticLights.clear()
    host.staticLightSlots.forEach(slot => {
        slot.source = null
        slot.active = false
        slot.shadowActive = false
        slot.currentIntensity = 0
        slot.targetIntensity = 0
        slot.light.intensity = 0
        if (slot.shadow != null) setStaticShadowGeneratorActive(slot.shadow, false)
    })
    host.updateActorStaticShadowCasters()
    host.updateSharedLightMeshes()
    host.staticLightAssignmentUpdateTime = 0
    host.staticLightAssignmentsDirty = false
}

export function onLightsFrame(host: StaticLightingHost, timeRate: number) {
    // Vite HMR can preserve a Lights singleton created before these fields
    // existed. Recover the scheduling state instead of letting NaN disable
    // all later assignment refreshes.
    if (!Number.isFinite(host.staticLightAssignmentUpdateTime)) {
        host.staticLightAssignmentUpdateTime = STATIC_LIGHT_ASSIGNMENT_UPDATE_SECONDS
        host.staticLightAssignmentsDirty = true
    }
    host.staticLightFlickerTime += timeRate
    host.updateDayNightLighting()
    // The cadence also refreshes the personal light's distance-filtered casters.
    host.actorStaticShadowCasterUpdateTime += timeRate
    const shadowCastersDue = host.actorStaticShadowCasterUpdateTime >= ACTOR_STATIC_SHADOW_CASTER_UPDATE_SECONDS
    if (shadowCastersDue) host.actorStaticShadowCasterUpdateTime %= ACTOR_STATIC_SHADOW_CASTER_UPDATE_SECONDS
    if (host.staticLights.size === 0) {
        if (shadowCastersDue) host.updateActorStaticShadowCasters()
        return
    }

    host.staticLightAssignmentUpdateTime += timeRate
    const assignmentsDue = host.staticLightAssignmentsDirty
        || host.staticLightAssignmentUpdateTime >= STATIC_LIGHT_ASSIGNMENT_UPDATE_SECONDS
    if (assignmentsDue) {
        host.staticLightAssignmentUpdateTime %= STATIC_LIGHT_ASSIGNMENT_UPDATE_SECONDS
        updateStaticLightAssignments(host)
    }

    host.staticLightSlots.forEach(slot => {
        const active = slot.active
        updateStaticSlotShadowState(host, slot, active || slot.currentIntensity > 0.001)
        const animatedIntensity = active
            ? getStaticLightAnimatedIntensity(host, slot.source!)
            : 1
        slot.targetIntensity = active
            ? getStaticLightIntensity(host, slot.source!) * getStaticLightBrightnessFactor() * getLocalLightFactor(host) * animatedIntensity
            : 0

        if (slot.source != null) {
            const flickerPosition = slot.flickerOffset
            // A moving light changes its shadow projection and forces a full
            // shadow-map redraw. Shadow-casting static lights therefore keep a
            // fixed position; their intensity can still flicker normally.
            if (shouldFlicker(slot.source)
                && slot.source.profile.flickerPosition !== false
                && slot.source.profile.castsShadows === false) {
                updateStaticLightFlickerPosition(host, slot.source, flickerPosition)
            } else {
                flickerPosition.set(0, 0, 0)
            }
            slot.light.position.set(
                slot.source.position.x + flickerPosition.x,
                slot.source.position.y + slot.source.profile.height + flickerPosition.y,
                slot.source.position.z + flickerPosition.z,
            )
            slot.light.direction.copyFrom(slot.source.profile.direction ?? DEFAULT_STATIC_LIGHT_DIRECTION)
            const angle = slot.source.profile.angle ?? DEFAULT_STATIC_LIGHT_ANGLE
            if (slot.light.angle !== angle) slot.light.angle = angle
            slot.light.range = getStaticLightRange(host, slot.source)
            if (slot.shadow != null && slot.light.shadowMaxZ !== slot.light.range) {
                slot.light.shadowMaxZ = slot.light.range
            }
        }

        slot.currentIntensity = moveTowards(slot.currentIntensity, slot.targetIntensity, timeRate / STATIC_LIGHT_FADE_SECONDS)
        slot.light.intensity = slot.currentIntensity

        if (!active && slot.currentIntensity === 0 && slot.targetIntensity === 0) {
            slot.source = null
            slot.active = false
        }
    })

    if (shadowCastersDue) host.updateActorStaticShadowCasters()

    host.staticLights.forEach((source, id) => {
        if (!source.visible && !host.staticLightSlots.some(slot => slot.source === source)) {
            host.staticLights.delete(id)
        }
    })

    // Actor meshes select a subset of the stable static-light slots based on
    // their own position. Keep this per-frame so entering a fireplace/torch
    // range always changes lighting in the same frame as before.
    host.updateActorLightMeshes()
}

function updateStaticLightAssignments(host: StaticLightingHost) {
    const playerPosition = MyPlayer.myChar?.pos
    const staticLightLimit = getStaticLightLimit(host)
    const usableSlots = host.staticLightSlots.slice(0, staticLightLimit)
    const candidates = Array.from(host.staticLights.values())
        .filter(source => source.visible)
        .sort((a, b) => {
            const priorityDifference = (b.profile.priority ?? DEFAULT_STATIC_LIGHT_PRIORITY)
                - (a.profile.priority ?? DEFAULT_STATIC_LIGHT_PRIORITY)
            if (priorityDifference !== 0) return priorityDifference
            if (playerPosition == null) return 0
            return Vector3.DistanceSquared(a.position, playerPosition) - Vector3.DistanceSquared(b.position, playerPosition)
        })
    const activeCandidates = candidates.slice(0, staticLightLimit)
    const activeSources = new Set(activeCandidates)

    for (let index = 0; index < host.staticLightSlots.length; index++) {
        const slot = host.staticLightSlots[index]
        slot.active = index < staticLightLimit && slot.source != null && activeSources.has(slot.source)
    }

    assignUnslottedStaticLightSources(host, usableSlots, activeCandidates, LARGE_CAMPFIRE_SHADOW_MAP_SIZE)
    assignUnslottedStaticLightSources(host, usableSlots, activeCandidates, STATIC_SHADOW_MAP_SIZE)

    for (let index = 0; index < host.staticLightSlots.length; index++) {
        const slot = host.staticLightSlots[index]
        slot.active = index < staticLightLimit && slot.source != null && activeSources.has(slot.source)
    }
    const shadowSources = new Set(activeCandidates
        .filter(source => source.profile.castsShadows !== false)
        .slice(0, getStaticShadowLightLimit()))
    host.staticLightSlots.forEach(slot => {
        slot.shadowActive = slot.active && slot.source != null && shadowSources.has(slot.source)
    })
    host.staticLightAssignmentsDirty = false
}

export function getStaticLightLimit(host: Pick<StaticLightingHost, 'indoor'>): number {
    const limits = host.indoor ? STATIC_LIGHT_LIMITS : OUTDOOR_STATIC_LIGHT_LIMITS
    return limits[Settings.detailLevel.level - 1]
}

export function getActorStaticLightLimit(host: Pick<StaticLightingHost, 'indoor'>): number {
    return host.indoor ? ACTOR_STATIC_LIGHT_LIMIT : OUTDOOR_ACTOR_STATIC_LIGHT_LIMIT
}

function getStaticShadowLightLimit(): number {
    return STATIC_SHADOW_LIGHT_LIMITS[Settings.detailLevel.level - 1]
}

export function warmUpStaticShadowMaps(host: StaticLightingHost) {
    const originalShadows = host.staticLightSlots.map(slot => slot.shadow)
    let hasAlternateShadow = false

    host.staticLightSlots.forEach(slot => {
        if (slot.largeCampfireShadow != null) {
            selectStaticShadowGenerator(slot, slot.largeCampfireShadow)
            hasAlternateShadow = true
        }
    })

    try {
        if (hasAlternateShadow) host.sunLight.getScene().render()
    } finally {
        host.staticLightSlots.forEach((slot, index) => selectStaticShadowGenerator(slot, originalShadows[index]))
        updateStaticLightShadowMode(host)
    }
}

export function updateStaticLightShadowMode(host: StaticLightingHost) {
    host.staticLightSlots.forEach(slot => {
        updateStaticSlotShadowState(host, slot, slot.source != null)
    })
}

export function invalidateStaticShadowMaps(host: StaticLightingHost) {
    host.staticLightSlots.forEach(slot => {
        invalidateStaticShadowSlot(slot)
    })
}

function updateStaticSlotShadowState(host: StaticLightingHost, slot: StaticLightSlot, sourceActive: boolean) {
    if (slot.shadow == null) {
        return
    }

    // Keep Babylon's shadow shader shape stable for the lifetime of the slot.
    // Toggling light.shadowEnabled when a slot changes source marks affected
    // materials dirty and causes a visible shader-compilation hitch. Darkness
    // and the caster lists are enough to make an unused map inert.
    const outdoorLightVisible = host.indoor || host.localLightFactor > 0.05
    const shadowVisible = slot.shadowActive
        && sourceActive
        && slot.source?.profile.castsShadows !== false
        && outdoorLightVisible
    setStaticShadowGeneratorActive(slot.shadow, shadowVisible, slot.actorShadowCasters.size > 0)
}

function assignStaticLightSlot(host: StaticLightingHost, slot: StaticLightSlot, source: StaticLightSource) {
    selectStaticShadowGenerator(slot, getStaticLightShadowMapSize(source) === LARGE_CAMPFIRE_SHADOW_MAP_SIZE
        ? slot.largeCampfireShadow ?? slot.standardShadow
        : slot.standardShadow)
    slot.source = source
    slot.currentIntensity = 0
    slot.targetIntensity = 0
    slot.light.position.set(source.position.x, source.position.y + source.profile.height, source.position.z)
    slot.light.direction.copyFrom(source.profile.direction ?? DEFAULT_STATIC_LIGHT_DIRECTION)
    slot.light.angle = source.profile.angle ?? DEFAULT_STATIC_LIGHT_ANGLE
    slot.light.range = getStaticLightRange(host, source)
    if (slot.shadow != null) {
        slot.light.shadowMaxZ = slot.light.range
    }
    slot.light.diffuse = source.profile.color
    slot.light.specular = source.profile.color
    invalidateStaticShadowSlot(slot)
}

function assignUnslottedStaticLightSources(host: StaticLightingHost, usableSlots: StaticLightSlot[], sources: StaticLightSource[], shadowMapSize: number) {
    const resolutionSpecificSlots = usableSlots.length > 0 && usableSlots[0].standardShadow != null
    for (const source of sources) {
        const requiredShadowMapSize = resolutionSpecificSlots
            ? getStaticLightShadowMapSize(source)
            : STATIC_SHADOW_MAP_SIZE
        if (requiredShadowMapSize !== shadowMapSize || usableSlots.some(slot => slot.source === source)) {
            continue
        }
        let emptySlot = findAvailableStaticLightSlot(usableSlots, shadowMapSize)
        if (emptySlot == null && shadowMapSize === LARGE_CAMPFIRE_SHADOW_MAP_SIZE) {
            emptySlot = moveStandardSourceOutOfLargeCampfireSlot(host, usableSlots)
        }
        // A high-resolution shadow map is optional; the light itself is not.
        // Fall back to any standard slot after all 2048-capable slots are busy.
        if (emptySlot == null && shadowMapSize === LARGE_CAMPFIRE_SHADOW_MAP_SIZE) {
            emptySlot = findAvailableStaticLightSlot(usableSlots, STATIC_SHADOW_MAP_SIZE)
        }
        if (emptySlot != null) {
            assignStaticLightSlot(host, emptySlot, source)
        }
    }
}

function findAvailableStaticLightSlot(slots: StaticLightSlot[], shadowMapSize: number): StaticLightSlot | null {
    if (shadowMapSize === LARGE_CAMPFIRE_SHADOW_MAP_SIZE) {
        return slots.find(slot => slot.source == null && slot.currentIntensity === 0 && slot.largeCampfireShadow != null) ?? null
    }

    return slots.find(slot => slot.source == null && slot.currentIntensity === 0 && slot.largeCampfireShadow == null)
        ?? slots.find(slot => slot.source == null && slot.currentIntensity === 0)
        ?? null
}

function moveStandardSourceOutOfLargeCampfireSlot(host: StaticLightingHost, slots: StaticLightSlot[]): StaticLightSlot | null {
    const targetSlot = slots.find(slot => slot.source == null
        && slot.currentIntensity === 0
        && slot.largeCampfireShadow == null)
    const sourceSlot = slots.find(slot => slot.largeCampfireShadow != null
        && slot.source != null
        && getStaticLightShadowMapSize(slot.source) === STATIC_SHADOW_MAP_SIZE)
    if (targetSlot == null || sourceSlot?.source == null) {
        return null
    }

    const currentIntensity = sourceSlot.currentIntensity
    const targetIntensity = sourceSlot.targetIntensity
    assignStaticLightSlot(host, targetSlot, sourceSlot.source)
    targetSlot.currentIntensity = currentIntensity
    targetSlot.targetIntensity = targetIntensity
    targetSlot.light.intensity = currentIntensity

    sourceSlot.source = null
    sourceSlot.currentIntensity = 0
    sourceSlot.targetIntensity = 0
    sourceSlot.light.intensity = 0
    return sourceSlot
}

function getStaticLightShadowMapSize(source: StaticLightSource): number {
    return source.profile.castsShadows === false
        ? STATIC_SHADOW_MAP_SIZE
        : source.profile.shadowMapSize ?? STATIC_SHADOW_MAP_SIZE
}

function selectStaticShadowGenerator(slot: StaticLightSlot, shadow: ShadowGenerator | null) {
    if (slot.shadow === shadow) {
        return
    }
    if (slot.shadow != null) {
        setStaticShadowGeneratorActive(slot.shadow, false)
    }
    slot.shadow = shadow
    if (shadow != null) {
        slot.light.getShadowGenerators()?.set(null, shadow)
    }
}

function createStaticShadowGenerator(host: StaticLightingHost, light: SpotLight, mapSize: number): ShadowGenerator {
    const shadow = new GameShadowGenerator(mapSize, light, false)
    shadow.bias = 0.005
    shadow.setDarkness(1)
    shadow.usePoissonSampling = true
    shadow.forceBackFacesOnly = true
    shadow.frustumEdgeFalloff = 0.3
    const shadowMap = shadow.getShadowMap()
    if (shadowMap != null) {
        shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE
    }
    host.staticShadowGenerators.push(shadow)
    return shadow
}

function setStaticShadowGeneratorActive(shadow: ShadowGenerator, active: boolean, hasDynamicCasters = false) {
    const darkness = active ? 0 : 1
    const previousDarkness = shadow.getDarkness()
    if (previousDarkness !== darkness) {
        shadow.setDarkness(darkness)
    }
    const shadowMap = shadow.getShadowMap()
    const refreshRate = active && hasDynamicCasters
        ? intermittentShadowRefreshRate(shadow.getLight().getScene().getEngine().getFps(), shadowMap?.refreshRate ?? 0)
        : RenderTargetTexture.REFRESHRATE_RENDER_ONCE
    if (shadowMap && shadowMap.refreshRate !== refreshRate) {
        shadowMap.refreshRate = refreshRate
    } else if (active && previousDarkness === 1) {
        shadowMap?.resetRefreshCounter()
    }
}

export function invalidateStaticShadowSlot(slot: StaticLightSlot) {
    const shadow = slot.shadow
    if (shadow && shadow.getDarkness() < 1) shadow.getShadowMap()?.resetRefreshCounter()
}

function moveTowards(current: number, target: number, amount: number): number {
    if (current < target) return Math.min(current + amount * target, target)
    if (current > target) return Math.max(current - amount, target)
    return current
}

function getStaticLightBrightnessFactor(): number {
    return STATIC_LIGHT_DEFAULT_BRIGHTNESS_FACTOR * getBrightnessIntensityFactor(Settings.brightness)
}

function getStaticLightIntensity(host: StaticLightingHost, source: StaticLightSource): number {
    return source.profile.intensity * (host.indoor ? 1 : OUTDOOR_STATIC_LIGHT_INTENSITY_FACTOR)
}

function getStaticLightRange(host: StaticLightingHost, source: StaticLightSource): number {
    return source.profile.range * (host.indoor ? 1 : source.profile.outdoorRangeFactor ?? OUTDOOR_STATIC_LIGHT_RANGE_FACTOR)
}

function shouldFlicker(source: StaticLightSource): boolean {
    return Settings.isDetalLevelHigh() && source.profile.flicker === true
}

function getStaticLightAnimatedIntensity(host: StaticLightingHost, source: StaticLightSource): number {
    if (source.profile.pulse === true) {
        const pulsePhase = (host.staticLightFlickerTime / STATIC_LIGHT_PULSE_PERIOD_SECONDS) * Math.PI * 2
        return 1 + (Math.sin(pulsePhase + source.flickerPhase) * STATIC_LIGHT_PULSE_AMPLITUDE)
    }
    return shouldFlicker(source) ? getStaticLightFlickerIntensity(host, source) : 1
}

function getStaticLightFlickerPhase(id: string): number {
    let hash = 0
    for (let i = 0; i < id.length; i++) {
        hash = ((hash * 31) + id.charCodeAt(i)) | 0
    }
    return Math.abs(hash) * 0.017
}

function getStaticLightFlickerIntensity(host: StaticLightingHost, source: StaticLightSource): number {
    const time = host.staticLightFlickerTime
    const phase = source.flickerPhase
    return 1
        + (Math.sin((time * 5.3) + phase) * 0.055)
        + (Math.sin((time * 9.1) + (phase * 1.7)) * 0.035)
}

function updateStaticLightFlickerPosition(host: StaticLightingHost, source: StaticLightSource, position: Vector3) {
    const time = host.staticLightFlickerTime
    const phase = source.flickerPhase
    position.set(
        (Math.sin((time * 3.7) + phase) * 0.007) + (Math.sin((time * 6.1) + (phase * 1.4)) * 0.003),
        Math.sin((time * 4.3) + (phase * 0.8)) * 0.004,
        (Math.cos((time * 4.1) + phase) * 0.007) + (Math.cos((time * 6.7) + (phase * 1.6)) * 0.003),
    )
}

function getLocalLightFactor(host: StaticLightingHost): number {
    return host.indoor ? 1 : host.localLightFactor
}
