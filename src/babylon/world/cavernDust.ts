import { Color4, DynamicTexture, ParticleSystem, Texture, Vector3 } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import { Settings } from '@/settings/settings'

const dustTextures = new WeakMap<Scene, DynamicTexture>()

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

export function createCavernDustBurst(scene: Scene, x: number, y: number, z: number) {
    const count = Settings.isDetalLevelLow() ? 18 : 34
    const dust = new ParticleSystem('cavernDustBurst', count, scene)
    dust.renderingGroupId = 1
    scene.setRenderingAutoClearDepthStencil(dust.renderingGroupId, false)
    dust.particleTexture = getCavernDustTexture(scene)
    dust.emitter = new Vector3(x, y, z)
    dust.minEmitBox.set(-0.49, 0.06, -0.49)
    dust.maxEmitBox.set(0.49, 0.25, 0.49)
    dust.direction1.set(-0.86, 0.16, -0.86)
    dust.direction2.set(0.86, 0.65, 0.86)
    dust.minEmitPower = 0.7
    dust.maxEmitPower = 1.3
    dust.minLifeTime = 0.65
    dust.maxLifeTime = 1.45
    dust.minInitialRotation = -Math.PI
    dust.maxInitialRotation = Math.PI
    dust.minAngularSpeed = -0.7
    dust.maxAngularSpeed = 0.7
    dust.blendMode = ParticleSystem.BLENDMODE_STANDARD
    dust.addSizeGradient(0, 0.21, 0.42)
    dust.addSizeGradient(0.36, 0.64, 1.05)
    dust.addSizeGradient(1, 0.96, 1.4)
    dust.addColorGradient(0, new Color4(0.66, 0.55, 0.43, 0.36))
    dust.addColorGradient(0.16, new Color4(0.69, 0.59, 0.47, 0.48))
    dust.addColorGradient(0.55, new Color4(0.63, 0.55, 0.44, 0.18))
    dust.addColorGradient(1, new Color4(0.63, 0.55, 0.44, 0))
    dust.addVelocityGradient(0, 1)
    dust.addVelocityGradient(1, 0.18)
    dust.updateSpeed = 1 / 60
    dust.manualEmitCount = count
    dust.disposeOnStop = true
    dust.onAnimationEnd = () => { dust.particleTexture = null }
    dust.start()
    return dust
}

// Simultaneous falls share one system per surface. Babylon emits on the next
// render, so keep each origin until its particles have actually spawned.
export class BodyImpactDust {
    private readonly particles: ParticleSystem
    private readonly pending: {x: number, y: number, z: number, radius: number, count: number}[] = []

    constructor(scene: Scene, snow: boolean) {
        const dust = this.particles = new ParticleSystem(snow ? 'bodySnow' : 'bodyDust', 192, scene)
        dust.renderingGroupId = 1
        scene.setRenderingAutoClearDepthStencil(1, false)
        dust.particleTexture = getCavernDustTexture(scene)
        dust.emitter = Vector3.Zero()
        dust.emitRate = dust.manualEmitCount = 0
        dust.updateSpeed = 1 / 60
        dust.blendMode = ParticleSystem.BLENDMODE_STANDARD
        dust.minLifeTime = snow ? 0.52 : 0.8
        dust.maxLifeTime = snow ? 0.95 : 1.45
        dust.minScaleY = 0.58
        dust.maxScaleY = 0.82
        dust.minInitialRotation = -0.5
        dust.maxInitialRotation = 0.5
        dust.minAngularSpeed = -0.75
        dust.maxAngularSpeed = 0.75
        dust.minEmitPower = 0.65
        dust.maxEmitPower = 1.35
        dust.addVelocityGradient(0, 1)
        dust.addVelocityGradient(0.35, 0.42)
        dust.addVelocityGradient(1, 0.08)
        dust.addSizeGradient(0, 0.22, 0.4)
        dust.addSizeGradient(0.25, 0.68, 0.98)
        dust.addSizeGradient(1, 1.16, 1.68)
        const tint = (alpha: number) => snow ? new Color4(0.86, 0.92, 1, alpha) : new Color4(0.74, 0.64, 0.5, alpha)
        dust.addColorGradient(0, tint(0.04))
        dust.addColorGradient(0.09, tint(0.26))
        dust.addColorGradient(0.4, tint(0.105))
        dust.addColorGradient(1, tint(0))
        if (snow) dust.gravity.y = -1.6
        dust.startPositionFunction = (_matrix, position) => {
            const burst = this.pending[this.pending.length - 1]
            const angle = Math.random() * Math.PI * 2
            const radius = burst.radius * (0.25 + 0.75 * Math.random())
            position.set(burst.x + Math.cos(angle) * radius, burst.y + 0.12, burst.z + Math.sin(angle) * radius)
        }
        dust.startDirectionFunction = (_matrix, direction, particle) => {
            const burst = this.pending[this.pending.length - 1]
            direction.set(particle.position.x - burst.x, 0, particle.position.z - burst.z).normalize()
            direction.y = (snow ? 0.48 : 0.22) + Math.random() * 0.44
            if (--burst.count === 0) this.pending.pop()
        }
        dust.start()
    }

    emit(x: number, y: number, z: number, size: number, amount: number) {
        const dust = this.particles
        const radius = Math.max(0.2, Math.min(0.56, size * 0.28))
        const count = Math.min(Math.round((8 + radius * 20) * amount * (Settings.isDetalLevelLow() ? 0.55 : 1)),
            dust.getCapacity() - dust.getActiveCount() - dust.manualEmitCount)
        if (count <= 0) return
        this.pending.push({x, y, z, radius, count})
        dust.manualEmitCount += count
    }

    clear() {
        this.pending.length = 0
        this.particles.manualEmitCount = 0
        this.particles.reset()
    }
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
        dust.minLifeTime = 8.4
        dust.maxLifeTime = 12.4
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
