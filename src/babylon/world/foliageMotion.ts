import { Vector2, Vector4 } from '@babylonjs/core'

export const FOLIAGE_BEND_IN_SECONDS = .079
export const FOLIAGE_TRAIL_SECONDS = .324
export const SHRUB_CONTACT_LIMIT = 2
export const SHRUB_MAX_BEND = .22
export const SHRUB_TRAIL_SECONDS = .72

export const WIND_RADIUS_SQUARED = 15 ** 2
export const WIND_FULL_RADIUS_SQUARED = WIND_RADIUS_SQUARED / 4

export function windGust(seconds: number) {
    return .73 + .27 * Math.sin(seconds * .63)
}

export function updateTreeWind(wind: Vector4, center: {x: number, z: number} | null) {
    if (!center) {
        wind.w = 0
        return
    }
    const seconds = performance.now() * .001
    wind.set(center.x, center.z, seconds, windGust(seconds))
}

export const shrubMotion = {
    clock: Vector2.Zero(),
    impact: Vector4.Zero(),
    impactDirection: Vector2.Zero(),
    contacts: Array.from({length: SHRUB_CONTACT_LIMIT}, () => ({
        start: new Vector4(), middle: new Vector4(), end: new Vector4(0, 0, 0, -1),
    })),
}

let lastShrubHit = 0
let lastPressureUpdate = 0

export function pressShrub(x: number, y: number, z: number, fromX: number, fromZ: number, now: number) {
    const {impact, impactDirection} = shrubMotion
    const sameShrub = lastShrubHit !== 0 && impact.x === x && impact.y === y && impact.z === z
    if (sameShrub && now - lastShrubHit <= 90) {
        lastShrubHit = now
        return
    }
    const dx = x - fromX, dz = z - fromZ
    const distance = Math.hypot(dx, dz)
    if (distance < .001) return
    const directionX = dx / distance, directionZ = dz / distance
    const sameSide = sameShrub && impactDirection.x * directionX + impactDirection.y * directionZ > .85
    impact.set(x, y, z, sameSide ? impact.w : 0)
    impactDirection.set(directionX, directionZ)
    lastPressureUpdate = lastShrubHit = now
}

export function updateShrubPressure(now: number) {
    if (!lastShrubHit) return
    const elapsed = Math.max(0, now - lastPressureUpdate)
    lastPressureUpdate = now
    const held = now - lastShrubHit <= 70
    const target = held ? 1 : 0
    const {impact} = shrubMotion
    impact.w = target + (impact.w - target) * Math.exp(-elapsed / (held ? 85 : 145))
    if (!held && impact.w < .005) clearShrubPressure()
}

export function clearShrubPressure() {
    lastShrubHit = 0
    shrubMotion.impact.w = 0
}
