import { Color4, DynamicTexture, ParticleSystem, Texture, Vector3 } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import { Settings } from '@/settings/settings'

const dustTextures = new WeakMap<Scene, DynamicTexture>()
export const CAVERN_DUST_LIFETIME = {min: 8.4, max: 12.4} as const

export function getCavernDustTexture(scene: Scene) {
    const shared = dustTextures.get(scene)
    if (shared) return shared
    const texture = new DynamicTexture('cavernDustCloud', 64, scene, false, Texture.BILINEAR_SAMPLINGMODE)
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE
    const ctx = texture.getContext()
    // Overlapping wisps give the puff a soft, uneven silhouette at every rotation.
    for (const [x, y, radius, opacity] of [
        [29, 34, 26, 0.79], [42, 33, 19, 0.65], [24, 23, 18, 0.56],
        [17, 40, 14, 0.46], [34, 45, 16, 0.42], [39, 20, 13, 0.35],
    ]) {
        const wisp = ctx.createRadialGradient(x, y, 0, x, y, radius)
        wisp.addColorStop(0, `rgba(255,255,255,${opacity})`)
        wisp.addColorStop(0.55, `rgba(255,255,255,${opacity * 0.42})`)
        wisp.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.fillStyle = wisp
        ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
    texture.update()
    dustTextures.set(scene, texture)
    return texture
}

const STONE_DUST_CAPACITY = 384

export class StoneSlideDust {
    private readonly particles: ParticleSystem
    private readonly positions = new Float32Array(STONE_DUST_CAPACITY * 3)
    private readPosition = 0

    constructor(scene: Scene) {
        const dust = this.particles = new ParticleSystem('stoneSlideDust', STONE_DUST_CAPACITY, scene)
        dust.renderingGroupId = 1
        scene.setRenderingAutoClearDepthStencil(dust.renderingGroupId, false)
        dust.particleTexture = getCavernDustTexture(scene)
        dust.emitter = Vector3.Zero()
        dust.emitRate = 0
        dust.manualEmitCount = 0
        dust.updateSpeed = 1 / 60
        dust.minLifeTime = CAVERN_DUST_LIFETIME.min
        dust.maxLifeTime = CAVERN_DUST_LIFETIME.max
        dust.minEmitPower = 0.72
        dust.maxEmitPower = 1.15
        dust.direction1.set(-0.65, 0.32, -0.65)
        dust.direction2.set(0.65, 0.92, 0.65)
        dust.minInitialRotation = -Math.PI
        dust.maxInitialRotation = Math.PI
        dust.minAngularSpeed = -0.45
        dust.maxAngularSpeed = 0.45
        dust.addColorGradient(0, new Color4(0.66, 0.60, 0.52, 0.04))
        dust.addColorGradient(0.025, new Color4(0.70, 0.64, 0.55, 0.36))
        dust.addColorGradient(0.14, new Color4(0.66, 0.60, 0.52, 0.08))
        dust.addColorGradient(0.43, new Color4(0.64, 0.58, 0.50, 0.025))
        dust.addColorGradient(0.80, new Color4(0.62, 0.56, 0.50, 0.008))
        dust.addColorGradient(1, new Color4(0.60, 0.55, 0.49, 0))
        dust.addSizeGradient(0, 0.16, 0.26)
        dust.addSizeGradient(0.025, 0.44, 0.66)
        dust.addSizeGradient(0.08, 0.72, 0.98)
        dust.addVelocityGradient(0, 1)
        dust.addVelocityGradient(0.10, 0.20)
        dust.addVelocityGradient(0.43, 0.045)
        dust.addVelocityGradient(1, 0.02)
        dust.blendMode = ParticleSystem.BLENDMODE_STANDARD
        dust.startPositionFunction = (_matrix, position) => {
            const offset = this.readPosition++ * 3
            position.set(this.positions[offset], this.positions[offset + 1], this.positions[offset + 2])
        }
        dust.start()
    }

    emit(x: number, y: number, z: number, stepX: number, stepZ: number, width: number) {
        const dust = this.particles
        const pending = dust.manualEmitCount
        if (pending === 0) this.readPosition = 0
        const detail = Settings.isDetalLevelLow() ? 0.55 : 1
        const count = Math.min(Math.round((5 + width * 2) * detail), STONE_DUST_CAPACITY - dust.getActiveCount() - pending)
        for (let i = 0; i < count; i++) {
            const across = (Math.random() - 0.5) * width * 0.86
            const along = (Math.random() - 0.5) * 0.24
            const offset = (pending + i) * 3
            this.positions[offset] = x + stepZ * across + stepX * along
            this.positions[offset + 1] = y + 0.07 + Math.random() * 0.06
            this.positions[offset + 2] = z + stepX * across + stepZ * along
        }
        dust.manualEmitCount += count
    }

    clear() {
        this.particles.manualEmitCount = 0
        this.particles.reset()
    }
}
