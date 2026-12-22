import { Vector3 } from '@babylonjs/core'

/**
 * Tests a finite normalized-direction segment against an axis-aligned box.
 * Unlike Babylon's ray/box helper, intersections beyond maxDistance are rejected.
 */
export function segmentIntersectsAabb(
    origin: Vector3,
    direction: Vector3,
    maxDistance: number,
    minimum: Vector3,
    maximum: Vector3,
): boolean {
    return Number.isFinite(segmentAabbHitDistance(origin, direction, maxDistance, minimum, maximum))
}

export function segmentAabbHitDistance(
    origin: Vector3, direction: Vector3, maxDistance: number, minimum: Vector3, maximum: Vector3,
): number {
    let near = 0
    let far = maxDistance
    for (let axis = 0; axis < 3; axis++) {
        const key = axis === 0 ? 'x' : axis === 1 ? 'y' : 'z'
        if (Math.abs(direction[key]) < 0.000001) {
            if (origin[key] < minimum[key] || origin[key] > maximum[key]) {
                return Infinity
            }
            continue
        }

        const inverseDirection = 1 / direction[key]
        let axisNear = (minimum[key] - origin[key]) * inverseDirection
        let axisFar = (maximum[key] - origin[key]) * inverseDirection
        if (axisNear > axisFar) {
            const swap = axisNear
            axisNear = axisFar
            axisFar = swap
        }
        near = Math.max(near, axisNear)
        far = Math.min(far, axisFar)
        if (near > far) {
            return Infinity
        }
    }
    return near
}
