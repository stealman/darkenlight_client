import { Matrix, Vector3, Vector4 } from '@babylonjs/core'
import type { Camera, Ray } from '@babylonjs/core'
import { segmentIntersectsAabb } from '@/babylon/geometryUtils'
import { ScreenRevealQuery } from '../screenRevealQuery'
import type { getHouseVisibility } from './houseVisibility'

type Visibility = ReturnType<typeof getHouseVisibility>

export class HouseCutoutQuery {
    readonly reveals = new ScreenRevealQuery()
    readonly bounds = {min: Vector3.Zero(), max: Vector3.Zero()}
    private readonly previousRooms = Vector4.Zero()
    private roofHidden = false

    invalidate() { this.reveals.invalidate() }

    intersects(ray?: Ray) {
        return ray ? segmentIntersectsAabb(ray.origin, ray.direction, ray.length, this.bounds.min, this.bounds.max)
            : this.reveals.intersects(this.bounds)
    }

    update(camera: Camera, {player, target, mobs, interior, nearWalls, view}: Visibility) {
        if (!this.reveals.update(camera, player, target, mobs)
            && this.previousRooms.equalsToFloats(interior.x, interior.y, nearWalls.x, nearWalls.y)
            && this.roofHidden === (view.x > 0.5)) return false
        this.previousRooms.set(interior.x, interior.y, nearWalls.x, nearWalls.y)
        this.roofHidden = view.x > 0.5
        return true
    }

    setPartBounds(matrix: Matrix, topSlope = 0) {
        const m = matrix.m
        const x = m[12], y = m[13] - 0.5, z = m[14]
        const dx = (Math.abs(m[0]) + Math.abs(m[4]) + Math.abs(m[8])) * 0.5 + 0.09
        const dy = (Math.abs(m[1]) + Math.abs(m[5]) + Math.abs(m[9])) * 0.5 + 0.09
        const dz = (Math.abs(m[2]) + Math.abs(m[6]) + Math.abs(m[10])) * 0.5 + 0.09
        this.bounds.min.set(x - dx, y - dy, z - dz)
        // Gable panels raise one top corner in the vertex shader.
        this.bounds.max.set(x + dx, y + dy + Math.abs(topSlope * m[5]) * 0.5, z + dz)
    }
}
