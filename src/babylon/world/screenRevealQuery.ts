import { Matrix, Vector4 } from '@babylonjs/core'
import type { Camera } from '@babylonjs/core'
import type { MobReveals } from './screenReveal'
import { overlapsTreeReveal, TreeRevealFrustum, type TreeBounds } from './trees/treeRevealBounds'

// Keep the projected circles and culling planes together for trees and buildings.
export class ScreenRevealQuery {
    readonly projection = Matrix.Identity()
    private readonly previousProjection = Matrix.Identity()
    private readonly previousPlayer = Vector4.Zero()
    private readonly previousTarget = Vector4.Zero()
    private readonly viewport = Vector4.Zero()
    private readonly scratch = Vector4.Zero()
    private readonly circles: Vector4[] = []
    private readonly frustums: TreeRevealFrustum[] = []
    private previousRevision = -1
    private reverse = false
    private count = 0

    invalidate() { this.previousRevision = -1 }

    update(camera: Camera, player: Vector4, target: Vector4, mobs: MobReveals) {
        const engine = camera.getEngine()
        const {x, y, width, height} = camera.viewport
        const renderWidth = engine.getRenderWidth(), renderHeight = engine.getRenderHeight()
        const sx = 2 / (width * renderWidth), sy = 2 / (height * renderHeight)
        const ox = x * renderWidth, oy = y * renderHeight
        camera.getViewMatrix().multiplyToRef(camera.getProjectionMatrix(), this.projection)
        if (this.previousRevision === mobs.revision && this.previousProjection.equals(this.projection)
            && this.previousPlayer.equals(player) && this.previousTarget.equals(target)
            && this.viewport.equalsToFloats(sx, sy, ox, oy) && this.reverse === engine.useReverseDepthBuffer) return false
        this.previousProjection.copyFrom(this.projection)
        this.previousPlayer.copyFrom(player)
        this.previousTarget.copyFrom(target)
        this.previousRevision = mobs.revision
        this.viewport.set(sx, sy, ox, oy)
        this.reverse = engine.useReverseDepthBuffer
        this.count = 0
        for (let i = -2; i < mobs.count; i++) {
            const reveal = i === -2 ? player : i === -1 ? target : mobs.readCircle(i, this.scratch)
            if (!reveal.z) continue
            const depth = Math.abs(reveal.w)
            const ndc = this.circles[this.count++] ??= Vector4.Zero()
            ndc.set((reveal.x - ox) * sx - 1, (reveal.y - oy) * sy - 1, 1 / Math.sqrt(reveal.z),
                engine.isNDCHalfZRange ? depth : 2 * depth - 1)
        }
        this.transform(this.projection)
        return true
    }

    transform(matrix: Matrix) {
        for (let i = 0; i < this.count; i++) {
            const frustum = this.frustums[i] ??= new TreeRevealFrustum()
            frustum.update(matrix, this.circles[i], this.viewport.x, this.viewport.y, this.reverse)
        }
    }

    intersects(bounds: TreeBounds) {
        for (let i = 0; i < this.count; i++) if (this.frustums[i].intersects(bounds)) return true
        return false
    }

    overlapsProjected(bounds: TreeBounds) {
        for (let i = 0; i < this.count; i++) {
            if (overlapsTreeReveal(bounds, this.circles[i], this.viewport.x, this.viewport.y, this.reverse)) return true
        }
        return false
    }
}
