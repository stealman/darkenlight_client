import { Color3, Vector3 } from '@babylonjs/core'
import type { EnvironmentLighting } from '@game/world/environmentMaps'

export const STATIC_LIGHT_FADE_SECONDS = 0.25
export const STATIC_LIGHT_DEFAULT_BRIGHTNESS_FACTOR = 0.25 + (4 / 9)
export const STATIC_LIGHT_LIMITS = [3, 4, 5]
export const STATIC_SHADER_LIGHT_LIMITS = [2, 3, 5]
export const OUTDOOR_STATIC_LIGHT_LIMITS = STATIC_LIGHT_LIMITS
export const TREE_STATIC_LIGHT_LIMITS = [1, 2, 3] as const
export const STATIC_SHADOW_LIGHT_LIMITS = [0, 0, STATIC_LIGHT_LIMITS[2]]
export const ACTOR_STATIC_LIGHT_LIMIT = 4
export const OUTDOOR_ACTOR_STATIC_LIGHT_LIMIT = ACTOR_STATIC_LIGHT_LIMIT
export const ACTOR_STATIC_SHADOW_RANGE_FACTOR = 0.75
export const STATIC_SHADOW_MAP_SIZE = 1024
export const LARGE_CAMPFIRE_SHADOW_MAP_SIZE = 2048
export const LARGE_CAMPFIRE_SHADOW_SLOT_COUNT = 4
export const FILTER_ACTOR_STATIC_SHADOW_CASTERS_BY_DISTANCE = true
export const ACTOR_STATIC_SHADOW_CASTER_UPDATE_SECONDS = 0.1
export const STATIC_LIGHT_ASSIGNMENT_UPDATE_SECONDS = 0.1

// Keep intermittent updates near 30–40 Hz on high-refresh displays. Small
// changes around a boundary must not reset the render target's counter.
export function intermittentShadowRefreshRate(fps: number, currentRate: number) {
    if (!Number.isFinite(fps)) return 2
    const rate = Math.max(2, Math.floor(fps / 30))
    if (currentRate >= 2 && Math.abs(currentRate - rate) === 1
        && Math.abs(fps - Math.max(currentRate, rate) * 30) < 5) return currentRate
    return rate
}

export const STATIC_FIRE_SMOKE_PARTICLE_FACTORS = [0.4, 0.65, 1]
// A/B switch: false restores the original per-object CPU particle systems.
export const USE_SHARED_GPU_STATIC_FIRE_PARTICLES = true
// A/B switch inside the shared GPU path: false restores the procedural flare flames.
export const USE_ANIMATED_STATIC_FIRE_SPRITES = false
export const STATIC_LIGHT_PULSE_PERIOD_SECONDS = 2.4
export const STATIC_LIGHT_PULSE_AMPLITUDE = 0.3

export const PERSONAL_LIGHT_X_OFFSET = -0.35
export const PERSONAL_LIGHT_Z_OFFSET = -0.35
// Keep the normal cadence even at a run with low FPS. Only a jump
// of roughly a body width should force an early map refresh.
export const PERSONAL_SHADOW_MAX_TRAVEL = 0.4
export const PERSONAL_LIGHT_INTENSITY_FACTOR = 0.88
export const PERSONAL_LIGHT_COLOR = new Color3(1, 0.75, 0.50)
export const BUILDING_PERSONAL_LIGHT_POSITION = new Vector3(-0.2, 2, -0.2)
export const BUILDING_PERSONAL_LIGHT_INTENSITY_FACTOR = 3
export const BUILDING_PERSONAL_LIGHT_RANGE = 5.5
export const BUILDING_PERSONAL_LIGHT_EXPONENT = 1
export const PERSONAL_LIGHT_EXPONENT = 3
export const BUILDING_PERSONAL_LIGHT_TRANSITION_SECONDS = 0.3
export const INDOOR_PERSONAL_LIGHT_HEIGHT = 3.5
export const OUTDOOR_PERSONAL_LIGHT_HEIGHT = 3.5
export const INDOOR_PERSONAL_SHADOW_DARKNESS = 0.1
export const OUTDOOR_PERSONAL_SHADOW_DARKNESS = 0.1
export const PERSONAL_LIGHT_POSITION = new Vector3(PERSONAL_LIGHT_X_OFFSET, OUTDOOR_PERSONAL_LIGHT_HEIGHT, PERSONAL_LIGHT_Z_OFFSET)
export const PERSONAL_LIGHT_DIRECTION = new Vector3(0.25, -2.5, 0.25).normalize()
export const PLAYER_LIGHT_DIRECTION = new Vector3(1, -2, 0).normalize()
export const PLAYER_LIGHT_TURN_SPEED = Math.PI // Radians per second.

export function getPersonalLightRange(deviceType: string) {
    return deviceType === 'PHONE' ? 12 : deviceType === 'TABLET' ? 13 : 15
}

export const INITIAL_DAY_NIGHT_PHASE = 1 / 3
export const DEFAULT_DAY_NIGHT_CYCLE_DURATION_MS = 60 * 60 * 1000
export const DAY_SUN_COLOR = new Color3(1, 0.91, 0.78)
export const DAY_ENVIRONMENT_INTENSITY = 0.3
export const NIGHT_ENVIRONMENT_INTENSITY = 0.01875
export const INDOOR_ENVIRONMENT_INTENSITY = 0.12
export const OUTDOOR_STATIC_LIGHT_INTENSITY_FACTOR = 1.4
export const OUTDOOR_STATIC_LIGHT_RANGE_FACTOR = 1.2

export function environmentIntensityAt(indoor: boolean, daylight: number, lighting?: EnvironmentLighting) {
    if (indoor) return lighting?.environmentIntensity ?? INDOOR_ENVIRONMENT_INTENSITY
    const day = lighting?.environmentIntensity ?? DAY_ENVIRONMENT_INTENSITY
    const night = lighting?.nightEnvironmentIntensity ?? NIGHT_ENVIRONMENT_INTENSITY
    return night + (day - night) * daylight
}

export interface StaticLightMetadata {
    lightIntensity?: number
    lightRange?: number
}

export const STATIC_LIGHT_LEVEL_DEFAULT = 5

export const getStaticLightLevel = (value: number | undefined): number => {
    return Number.isInteger(value) && value != null && value >= 1 && value <= 10 ? value : STATIC_LIGHT_LEVEL_DEFAULT
}

export const getStaticLightIntensityLevelFactor = (level: number): number => getStaticLightLevel(level) / 5

export const getStaticLightRangeLevelFactor = (level: number): number => 0.5 + ((getStaticLightLevel(level) - 1) * 0.125)
