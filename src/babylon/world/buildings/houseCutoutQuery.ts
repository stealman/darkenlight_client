import { Matrix, Vector3, Vector4 } from '@babylonjs/core'
import type { Camera } from '@babylonjs/core'
import { TreeRevealFrustum as ScreenRevealFrustum } from '../trees/treeRevealBounds'
import type { getHouseVisibility } from './houseVisibility'

type Visibility = ReturnType<typeof getHouseVisibility>

export class HouseCutoutQuery {
    readonly player = new ScreenRevealFrustum()
    readonly target = new ScreenRevealFrustum()
    readonly bounds = {min: Vector3.Zero(), max: Vector3.Zero()}
    private readonly projection = Matrix.Identity()
    private readonly previousProjection = Matrix.Identity()
    private readonly previousPlayer = Vector4.Zero()
    private readonly previousTarget = Vector4.Zero()
    private readonly previousRooms = Vector4.Zero()
    private readonly previousViewport = Vector4.Zero()
    private readonly ndc = Vector4.Zero()
    private valid = false
    private roofHidden = false

    invalidate() { this.valid = false }

    update(camera: Camera, visibility: Visibility) {
        const engine = camera.getEngine()
        const {x, y, width, height} = camera.viewport
        const renderWidth = engine.getRenderWidth(), renderHeight = engine.getRenderHeight()
        const sx = 2 / (width * renderWidth), sy = 2 / (height * renderHeight)
        const ox = x * renderWidth, oy = y * renderHeight
        const {player, target, interior, nearWalls, view} = visibility
        camera.getViewMatrix().multiplyToRef(camera.getProjectionMatrix(), this.projection)
        if (this.valid && this.previousProjection.equals(this.projection)
            && this.previousPlayer.equals(player) && this.previousTarget.equals(target)
            && this.previousRooms.equalsToFloats(interior.x, interior.y, nearWalls.x, nearWalls.y)
            && this.previousViewport.equalsToFloats(sx, sy, ox, oy) && this.roofHidden === (view.x > 0.5)) return false
        this.valid = true
        this.previousProjection.copyFrom(this.projection)
        this.previousPlayer.copyFrom(player)
        this.previousTarget.copyFrom(target)
        this.previousRooms.set(interior.x, interior.y, nearWalls.x, nearWalls.y)
        this.previousViewport.set(sx, sy, ox, oy)
        this.roofHidden = view.x > 0.5
        const halfZ = engine.isNDCHalfZRange
        const rear = engine.useReverseDepthBuffer
        for (const [reveal, frustum] of [[player, this.player], [target, this.target]] as const) {
            const active = reveal.z > 0
            const radius = active ? 1 / Math.sqrt(reveal.z) : 0
            const depth = Math.abs(reveal.w)
            this.ndc.set((reveal.x - ox) * sx - 1, (reveal.y - oy) * sy - 1, Number(active), halfZ ? depth : 2 * depth - 1)
            frustum.update(this.projection, this.ndc, sx * radius, sy * radius, rear)
        }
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
