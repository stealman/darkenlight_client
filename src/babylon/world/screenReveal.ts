import { Camera, Vector3 } from '@babylonjs/core'
import type { Vector4 } from '@babylonjs/core'

// gl_FragCoord uses the render target's lower-left origin, including tiled camera viewports.
// Return the projected padding in depth-buffer units for a soft transition behind the target.
export function projectScreenReveal(camera: Camera, center: Vector3, radius: number, reveal: Vector4, point: Vector3, depthPadding = 0) {
    reveal.z = 0
    if (radius <= 0) return
    const projection = camera.getProjectionMatrix()
    Vector3.TransformCoordinatesToRef(center, camera.getViewMatrix(), point)
    const scene = camera.getScene()
    const depthSign = scene.useRightHandedSystem ? -1 : 1
    const depth = point.z * depthSign
    if (depth <= camera.minZ || depth >= camera.maxZ) return
    Vector3.TransformCoordinatesToRef(point, projection, point)
    const engine = scene.getEngine()
    const {x, y, width, height} = camera.viewport
    const viewportX = x * engine.getRenderWidth(), viewportY = y * engine.getRenderHeight()
    const viewportWidth = width * engine.getRenderWidth(), viewportHeight = height * engine.getRenderHeight()
    const pixelRadius = radius * Math.abs(projection.m[5]) * viewportHeight / 2
        / (camera.mode === Camera.PERSPECTIVE_CAMERA ? depth : 1)
    if (pixelRadius < 1) return
    const pixelX = (point.x + 1) * viewportWidth * 0.5, pixelY = (point.y + 1) * viewportHeight * 0.5
    if (pixelX + pixelRadius < 0 || pixelX - pixelRadius > viewportWidth
        || pixelY + pixelRadius < 0 || pixelY - pixelRadius > viewportHeight) return
    const centerZ = point.z
    if (depthPadding > 0) {
        Vector3.TransformCoordinatesFromFloatsToRef(0, 0, depthSign * Math.min(depth + depthPadding, camera.maxZ), projection, point)
    }
    const depthBuffer = engine.isNDCHalfZRange ? point.z : (point.z + 1) * 0.5
    reveal.set(viewportX + pixelX, viewportY + pixelY, 1 / (pixelRadius * pixelRadius),
        engine.useReverseDepthBuffer ? -depthBuffer : depthBuffer)
    return Math.abs(point.z - centerZ) * (engine.isNDCHalfZRange ? 1 : .5)
}
