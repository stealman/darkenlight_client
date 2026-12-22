import { Camera, Constants, RawTexture, Texture, Vector3 } from '@babylonjs/core'
import type { Effect, Scene, Vector4 } from '@babylonjs/core'
import type { PBRCustomMaterial } from '@babylonjs/materials'

// Two texels per mob: projected circle, then depth feather, room metadata or clipping plane.
// Grow on demand so the shader and the CPU culling pass always cover the same set of mobs.
export class MobReveals {
    private pixels = new Float32Array(8)
    private texture?: RawTexture
    private uploaded = -1
    private length = 0
    revision = 0

    get count() { return this.length }

    readCircle(index: number, out: Vector4) {
        return out.fromArray(this.pixels, index * 8)
    }

    setCount(count: number) {
        if (this.length === count) return
        this.length = count
        this.revision++
        if (count * 8 <= this.pixels.length) return
        const pixels = new Float32Array(8 * 2 ** Math.ceil(Math.log2(count)))
        pixels.set(this.pixels)
        this.pixels = pixels
        this.texture?.dispose()
        this.texture = undefined
    }

    set(index: number, screen: Vector4, x = 0, y = 0, z = 0, w = 0) {
        const data = this.pixels, i = index * 8
        if (data[i] === Math.fround(screen.x) && data[i + 1] === Math.fround(screen.y)
            && data[i + 2] === Math.fround(screen.z) && data[i + 3] === Math.fround(screen.w)
            && data[i + 4] === Math.fround(x) && data[i + 5] === Math.fround(y)
            && data[i + 6] === Math.fround(z) && data[i + 7] === Math.fround(w)) return
        screen.toArray(data, i)
        data[i + 4] = x
        data[i + 5] = y
        data[i + 6] = z
        data[i + 7] = w
        this.revision++
    }

    // RawTexture uploads borrow a texture unit and unbind it afterwards. Do this
    // before drawing, while no material depends on its foliage or bark samplers.
    upload(scene: Scene) {
        if (this.uploaded === this.revision || (!this.length && this.texture)) return
        if (!this.texture) {
            this.texture = RawTexture.CreateRGBATexture(this.pixels, 2, this.pixels.length / 8, scene, false, false,
                Texture.NEAREST_SAMPLINGMODE, Constants.TEXTURETYPE_FLOAT)
        } else this.texture.update(this.pixels)
        this.uploaded = this.revision
    }

    bind(effect: Effect) {
        effect.setFloat2('mobRevealSize', this.length, 8 / this.pixels.length)
        // Even a zero-iteration loop has an active sampler. Never inherit a
        // comparison texture from a shadow pass on the same texture unit.
        effect.setTexture('mobReveals', this.texture ?? null)
    }
}

export function configureMobReveals(material: PBRCustomMaterial, reveals?: MobReveals) {
    reveals?.upload(material.getScene())
    material.AddUniform('mobRevealSize', 'vec2', null)
    material.AddUniform('mobReveals', 'sampler2D', null)
    if (reveals) material.onBindObservable.add(() => {
        const effect = material.getEffect()
        if (effect) reveals.bind(effect)
    })
}

export function forEachMobReveal(body: string) {
    return `
        #ifdef WEBGL2
        for (float mobIndex = 0.; mobIndex < mobRevealSize.x; mobIndex += 1.) {
        #else
        // GLSL ES 1.00 requires a constant loop bound.
        for (float mobIndex = 0.; mobIndex < 2048.; mobIndex += 1.) {
            if (mobIndex >= mobRevealSize.x) break;
        #endif
            float row = (mobIndex + .5) * mobRevealSize.y;
            vec4 mobCircle = texture2D(mobReveals, vec2(.25, row));
            vec4 mobInfo = texture2D(mobReveals, vec2(.75, row));
            ${body}
        }
    `
}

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
