import { Vector3, type ParticleSystem } from '@babylonjs/core'
import { AnchoredEffect, type EffectTarget } from './characterEffect'
import { createElementalLayer } from './elementalWeaponParticles'
import { Renderer } from '@/babylon/scene/renderer'
import { Settings } from '@/settings/settings'

export class PoisonEffect extends AnchoredEffect {
    private readonly center = Vector3.Zero()
    private bubbles?: ParticleSystem
    private mist?: ParticleSystem
    private drops?: ParticleSystem
    private startedAt = 0
    private phase = 0

    constructor(target: EffectTarget, private readonly scene = Renderer.scene,
                private readonly low = Settings.isDetalLevelLow()) {
        super(target)
    }

    isFinished() { return false }

    protected ensureEffect(time: number) {
        if (this.bubbles || !this.scene || !this.target.isEffectVisible()) return
        this.startedAt = time
        this.center.copyFrom(this.target.pos)
        const height = this.target.getModelHeight()
        const radius = Math.max(.22, this.target.getBoxSize() * .52)
        const size = Math.min(1.6, Math.max(.72, Math.sqrt(height / 1.6)))

        // Two moving streams rise around the silhouette, leaving the face and nameplate clear.
        const bubbles = this.bubbles = createElementalLayer(this.scene, 'poisonBubbles', 'bubble', this.center, 30)
        bubbles.minLifeTime = .52
        bubbles.maxLifeTime = .92
        bubbles.minInitialRotation = -.5
        bubbles.maxInitialRotation = .5
        bubbles.addSizeGradient(0, .035 * size).addSizeGradient(.28, .075 * size, .16 * size)
            .addSizeGradient(.82, .09 * size, .18 * size).addSizeGradient(1, .01 * size)
        bubbles.startPositionFunction = (_, pos) => {
            const angle = this.phase + (Math.random() < .5 ? 0 : Math.PI) + (Math.random() - .5) * 1.45
            const r = radius * (.8 + Math.random() * .36)
            pos.copyFrom(this.center).addInPlaceFromFloats(Math.cos(angle) * r, height * (.08 + .52 * Math.random()), Math.sin(angle) * r)
        }
        bubbles.startDirectionFunction = (_, dir, particle) => {
            const dx = particle.position.x - this.center.x
            const dz = particle.position.z - this.center.z
            dir.set(-dz * .72, height * (.19 + Math.random() * .24), dx * .72)
        }
        bubbles.start()

        const mist = this.mist = createElementalLayer(this.scene, 'poisonMist', 'fume', this.center, 20)
        mist.minLifeTime = .5
        mist.maxLifeTime = .88
        mist.addSizeGradient(0, .42 * size).addSizeGradient(1, 1 * size, 1.5 * size)
        mist.startPositionFunction = bubbles.startPositionFunction
        mist.startDirectionFunction = bubbles.startDirectionFunction
        mist.start()

        if (!this.low) {
            const drops = this.drops = createElementalLayer(this.scene, 'poisonDrops', 'venom', this.center, 18)
            drops.minLifeTime = .32
            drops.maxLifeTime = .58
            drops.minSize = .08 * size
            drops.maxSize = .14 * size
            drops.startPositionFunction = bubbles.startPositionFunction
            drops.startDirectionFunction = (_, dir, particle) => {
                dir.set((particle.position.x - this.center.x) * .95, .18 + Math.random() * .62,
                    (particle.position.z - this.center.z) * .95)
            }
            drops.start()
        }
        this.afterEffectUpdate(time)
    }

    protected afterEffectUpdate(time: number) {
        if (!this.bubbles || !this.mist) return
        this.center.copyFrom(this.target.pos)
        const age = Math.max(0, time - this.startedAt) / 1000
        this.phase = age * 3.2
        const pulse = Math.max(0, 1 - (age % 1) * 3.6) ** 2
        this.bubbles.emitRate = (this.low ? 9 : 18) * (1 + pulse * 1.7)
        this.mist.emitRate = (this.low ? 6 : 12) * (1 + pulse)
        if (this.drops) this.drops.emitRate = 5 + pulse * 54
    }

    protected stopParticleSystems() {
        this.bubbles?.stop()
        this.mist?.stop()
        this.drops?.stop()
    }

    protected disposeParticleSystems() {
        this.bubbles?.dispose()
        this.mist?.dispose()
        this.drops?.dispose()
        this.bubbles = this.mist = this.drops = undefined
    }

    protected getParticleFadeOutMs() { return 950 }
}
