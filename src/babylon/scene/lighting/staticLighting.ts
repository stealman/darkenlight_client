import {
    AbstractMesh,
    DirectionalLight,
    RenderTargetTexture,
    ShadowGenerator,
    SpotLight,
    Vector3,
} from '@babylonjs/core'
import { initializeStaticShaderLighting } from './staticShaderLighting'
import { Materials } from '@/babylon/materials'
import { GameSpotLight } from '@/babylon/scene/lighting/gameSpotLight'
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
    STATIC_SHADER_LIGHT_LIMITS,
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
    shaderLights: StaticLightSource[]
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
    host.shaderLights = []
    host.staticShadowGenerators = []
    host.staticLightFlickerTime = 0
    host.actorStaticShadowCasterUpdateTime = ACTOR_STATIC_SHADOW_CASTER_UPDATE_SECONDS
    host.staticLightAssignmentUpdateTime = STATIC_LIGHT_ASSIGNMENT_UPDATE_SECONDS
    host.staticLightAssignmentsDirty = true
}

export function configureStaticLightMaterials(host: StaticLightingHost) {
    initializeStaticShaderLighting(host.sunLight.getScene(), host)
    const staticLightLimit = STATIC_LIGHT_LIMITS[Settings.detailLevel.level - 1]
    const useStaticShadows = STATIC_SHADOW_LIGHT_LIMITS[Settings.detailLevel.level - 1] > 0
        && Settings.isShadowsEnabled()
    const useLargeStaticShadowMaps = Settings.isDetalLevelHigh() && !Settings.isPhoneOrTablet()
    // This is a material capacity, not the number of lights in the current
    // day/night phase. Keep it stable to avoid mismatched light UBO layouts.
    const maxLights = staticLightLimit + 2
    Materials.blockMat1!.maxSimultaneousLights = maxLights

    for (let i = 0; i < staticLightLimit; i++) {
        const light = new GameSpotLight(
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
            weight: 0,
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
        && a.shadowMapSize === b.shadowMapSize && a.shadowMotionInterval === b.shadowMotionInterval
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
            shaderWanted: false,
            shaderWeight: 0,
            shaderIntensity: 0,
            shaderRange: 0,
            shaderDirection: Vector3.Zero(),
            shaderCutoff: 0,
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
    host.shaderLights.length = 0
    host.staticLightSlots.forEach(slot => {
        slot.source = null
        slot.active = false
        slot.shadowActive = false
        slot.weight = 0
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

    const step = timeRate / STATIC_LIGHT_FADE_SECONDS
    const brightness = getStaticLightBrightnessFactor() * getLocalLightFactor(host)
    host.staticLightSlots.forEach(slot => {
        const source = slot.source
        if (source != null) {
            // Keep the outgoing spot until its shader slot is available.
            const waiting = source.shaderWanted && !host.shaderLights.includes(source)
            if (slot.active) slot.weight = Math.min(1, slot.weight + step)
            else if (!waiting) slot.weight = Math.max(0, slot.weight - step)
            slot.light.intensity = animatedIntensity(host, source, brightness) * slot.weight
            const flickerPosition = slot.flickerOffset
            // A moving light changes its shadow projection and forces a full
            // shadow-map redraw. Shadow-casting static lights therefore keep a
            // fixed position; their intensity can still flicker normally.
            if (shouldFlicker(source)
                && source.profile.flickerPosition !== false
                && source.profile.castsShadows === false) {
                updateStaticLightFlickerPosition(host, source, flickerPosition)
            } else {
                flickerPosition.set(0, 0, 0)
            }
            slot.light.position.set(
                source.position.x + flickerPosition.x,
                source.position.y + source.profile.height + flickerPosition.y,
                source.position.z + flickerPosition.z,
            )
            slot.light.direction.copyFrom(source.profile.direction ?? DEFAULT_STATIC_LIGHT_DIRECTION)
            const angle = source.profile.angle ?? DEFAULT_STATIC_LIGHT_ANGLE
            if (slot.light.angle !== angle) slot.light.angle = angle
            slot.light.range = getStaticLightRange(host, source)
            if (slot.shadow != null && slot.light.shadowMaxZ !== slot.light.range) {
                slot.light.shadowMaxZ = slot.light.range
            }
            if (!slot.active && slot.weight === 0) {
                slot.source = null
                slot.shadowActive = false
                host.staticLightAssignmentsDirty = true
            }
        }
    })

    for (let i = host.shaderLights.length - 1; i >= 0; i--) {
        const source = host.shaderLights[i]
        let spotWeight = 0
        for (const slot of host.staticLightSlots) {
            if (slot.source === source) spotWeight = slot.weight
        }
        source.shaderWeight = source.shaderWanted
            ? Math.min(1 - spotWeight, source.shaderWeight + step)
            : Math.min(1 - spotWeight, Math.max(0, source.shaderWeight - step))
        if (!source.shaderWanted && source.shaderWeight === 0) {
            source.shaderIntensity = 0
            host.shaderLights.splice(i, 1)
            host.staticLightAssignmentsDirty = true
            continue
        }
        source.shaderIntensity = animatedIntensity(host, source, brightness) * source.shaderWeight
        source.shaderRange = getStaticLightRange(host, source)
        source.shaderDirection.copyFrom(source.profile.direction ?? DEFAULT_STATIC_LIGHT_DIRECTION).normalize()
        source.shaderCutoff = Math.cos((source.profile.angle ?? DEFAULT_STATIC_LIGHT_ANGLE) / 2)
    }

    if (shadowCastersDue) host.updateActorStaticShadowCasters()

    // Apply arrivals and departures before Babylon collects this frame's shadow maps.
    for (const slot of host.staticLightSlots) {
        updateStaticSlotShadowState(host, slot, slot.source != null && slot.weight > 0)
    }

    host.staticLights.forEach((source, id) => {
        if (!source.visible && !host.shaderLights.includes(source) && !host.staticLightSlots.some(slot => slot.source === source)) {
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
    const incumbents = new Set(usableSlots.filter(slot => slot.active).map(slot => slot.source))
    const candidates = Array.from(host.staticLights.values())
        .filter(source => source.visible)
        .sort((a, b) => {
            const priorityDifference = (b.profile.priority ?? DEFAULT_STATIC_LIGHT_PRIORITY)
                - (a.profile.priority ?? DEFAULT_STATIC_LIGHT_PRIORITY)
            if (priorityDifference !== 0) return priorityDifference
            if (playerPosition == null) return 0
            // A small distance advantage keeps near-ties from repeatedly swapping.
            const da = Vector3.DistanceSquared(a.position, playerPosition)
            const db = Vector3.DistanceSquared(b.position, playerPosition)
            return da * (incumbents.has(a) ? 0.9 : 1) - db * (incumbents.has(b) ? 0.9 : 1)
        })
    const activeCandidates = candidates.slice(0, staticLightLimit)
    const activeSources = new Set(activeCandidates)

    assignUnslottedStaticLightSources(host, usableSlots, activeCandidates, LARGE_CAMPFIRE_SHADOW_MAP_SIZE)
    assignUnslottedStaticLightSources(host, usableSlots, activeCandidates, STATIC_SHADOW_MAP_SIZE)

    for (let index = 0; index < host.staticLightSlots.length; index++) {
        const slot = host.staticLightSlots[index]
        slot.active = index < staticLightLimit && slot.source != null && activeSources.has(slot.source)
    }
    updateShaderLightAssignments(host, candidates, usableSlots)
    const shadowSources = new Set(activeCandidates
        .filter(source => source.profile.castsShadows !== false)
        .slice(0, getStaticShadowLightLimit()))
    host.staticLightSlots.forEach(slot => {
        // Keep shadows on a departing spot until its contribution reaches zero.
        if (slot.active) slot.shadowActive = slot.source != null && shadowSources.has(slot.source)
    })
    host.staticLightAssignmentsDirty = false
}

function updateShaderLightAssignments(host: StaticLightingHost, candidates: StaticLightSource[], usableSlots: StaticLightSlot[]) {
    const shaderLimit = STATIC_SHADER_LIGHT_LIMITS[Settings.detailLevel.level - 1]
    const fallback = candidates.slice(0, usableSlots.length + shaderLimit)
        .filter(source => !usableSlots.some(slot => slot.active && slot.source === source))
    // At saturation reserve space for the outgoing spot and its replacement.
    const outgoing = fallback.findIndex(source => usableSlots.some(slot => slot.source === source))
    if (outgoing >= shaderLimit) fallback.splice(1, 0, ...fallback.splice(outgoing, 1))
    for (const source of host.staticLights.values()) source.shaderWanted = false
    for (const source of fallback.slice(0, shaderLimit)) {
        source.shaderWanted = true
        if (host.shaderLights.length < shaderLimit && !host.shaderLights.includes(source)) {
            host.shaderLights.push(source)
        }
    }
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
    const interval = slot.source?.profile.shadowMotionInterval
    const hasActors = slot.actorShadowCasters.size > 0
    if (interval && !hasActors) {
        setStaticShadowGeneratorActive(slot.shadow, false)
        // Consume any pending one-shot from a slot change or the last actor leaving.
        // Setting darkness alone hides the result but still renders the map.
        slot.shadow.getShadowMap()?._shouldRender()
        return
    }
    const outdoorLightVisible = host.indoor || host.localLightFactor > 0.05
    const shadowVisible = slot.shadowActive
        && sourceActive
        && slot.source?.profile.castsShadows !== false
        && outdoorLightVisible
    setStaticShadowGeneratorActive(slot.shadow, shadowVisible, hasActors && !interval)
    if (shadowVisible && interval) refreshMovingShadows(slot, slot.shadow, interval)
}

// Keep the cached map through idle skeletal animation. Only the bodies already
// selected by the light's range filter can move its shadow. Caster membership
// and scenery edits still invalidate the map immediately, independently of motion.
function refreshMovingShadows(slot: StaticLightSlot, shadow: ShadowGenerator, minFrames: number) {
    const scene = shadow.getLight().getScene()
    const frame = scene.getFrameId()
    const motion = slot.shadowMotion ??= {poses: new WeakMap(), nextFrame: 0, interval: 0}
    if (frame < motion.nextFrame) return
    let moved = false
    for (const mesh of slot.actorShadowCasters) {
        const world = mesh.getWorldMatrix()
        const last = motion.poses.get(mesh)
        if (last && last.equalsWithEpsilon(world, .0001)) continue
        if (last) last.copyFrom(world)
        else motion.poses.set(mesh, world.clone())
        moved = true
    }
    if (!moved) return
    motion.interval = Math.max(minFrames, intermittentShadowRefreshRate(scene.getEngine().getFps(), motion.interval))
    motion.nextFrame = frame + motion.interval
    shadow.getShadowMap()?.resetRefreshCounter()
}

function assignStaticLightSlot(host: StaticLightingHost, slot: StaticLightSlot, source: StaticLightSource) {
    selectStaticShadowGenerator(slot, getStaticLightShadowMapSize(source) === LARGE_CAMPFIRE_SHADOW_MAP_SIZE
        ? slot.largeCampfireShadow ?? slot.standardShadow
        : slot.standardShadow)
    slot.source = source
    slot.weight = 0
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
        return slots.find(slot => slot.source == null && slot.largeCampfireShadow != null) ?? null
    }

    return slots.find(slot => slot.source == null && slot.largeCampfireShadow == null)
        ?? slots.find(slot => slot.source == null)
        ?? null
}

function moveStandardSourceOutOfLargeCampfireSlot(host: StaticLightingHost, slots: StaticLightSlot[]): StaticLightSlot | null {
    const targetSlot = slots.find(slot => slot.source == null
        && slot.largeCampfireShadow == null)
    const sourceSlot = slots.find(slot => slot.largeCampfireShadow != null
        && slot.source != null
        && getStaticLightShadowMapSize(slot.source) === STATIC_SHADOW_MAP_SIZE)
    if (targetSlot == null || sourceSlot?.source == null) {
        return null
    }

    assignStaticLightSlot(host, targetSlot, sourceSlot.source)
    targetSlot.weight = sourceSlot.weight
    targetSlot.light.intensity = sourceSlot.light.intensity

    sourceSlot.source = null
    sourceSlot.weight = 0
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

function animatedIntensity(host: StaticLightingHost, source: StaticLightSource, brightness: number) {
    return getStaticLightIntensity(host, source) * brightness * getStaticLightAnimatedIntensity(host, source)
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
    const pulse = source.profile.pulse
    if (pulse && pulse !== true) {
        return 1 + pulse.amplitude * Math.sin(host.staticLightFlickerTime * pulse.speed + pulse.phase)
    }
    if (pulse === true) {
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
