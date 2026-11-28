import { Vector2, Vector4 } from '@babylonjs/core'

export const FOLIAGE_BEND_IN_SECONDS = .079
export const FOLIAGE_TRAIL_SECONDS = .324
export const SHRUB_CONTACT_LIMIT = 2
export const SHRUB_MAX_BEND = .22
export const SHRUB_TRAIL_SECONDS = .72

export const shrubMotion = {
    clock: Vector2.Zero(),
    contacts: Array.from({length: SHRUB_CONTACT_LIMIT}, () => ({
        start: new Vector4(), middle: new Vector4(), end: new Vector4(0, 0, 0, -1),
    })),
}
