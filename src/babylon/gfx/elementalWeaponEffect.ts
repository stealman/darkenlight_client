import {Color4, ParticleSystem, Texture, Vector3, type Scene} from '@babylonjs/core'
import type {DamageElement, WeaponElementalDamage} from '@game/game/mechanics/constants'
import type {CharacterEffect, EffectTarget} from './characterEffect'

// 20% is a maximum innate roll. Leave room for stacked bonuses above it.
const INNATE_ELEMENTAL_MAX = 20
const MAX_VISUAL_PERCENT = 45

const palettes: Record<DamageElement, {core: Color4, spark: Color4, tail: Color4, texture: string}> = {
    fire: {
        core: new Color4(1, 0.71, 0.29, 0.98), spark: new Color4(1, 0.32, 0.07, 0.86),
        tail: new Color4(0.75, 0.08, 0.02, 0), texture: 'flare-star.png',
    },
    ice: {
        core: new Color4(0.88, 0.99, 1, 1), spark: new Color4(0.24, 0.76, 1, 0.88),
        tail: new Color4(0.12, 0.35, 0.85, 0), texture: 'flare-rect.png',
    },
    lightning: {
        core: new Color4(1, 0.99, 0.71, 1), spark: new Color4(1, 0.76, 0.12, 0.9),
        tail: new Color4(0.95, 0.47, 0.06, 0), texture: 'flare-rect.png',
    },
    poison: {
        core: new Color4(0.72, 1, 0.35, 0.94), spark: new Color4(0.29, 0.92, 0.14, 0.83),
        tail: new Color4(0.08, 0.6, 0.19, 0), texture: 'flare.png',
    },
}

function createParticles(scene: Scene, emitter: Vector3, element: DamageElement, name: string, capacity: number): ParticleSystem {
    const palette = palettes[element]
    const particles = new ParticleSystem(name, capacity, scene)
    particles.particleTexture = new Texture(`images/gfx/${palette.texture}`, scene)
    particles.emitter = emitter
    particles.blendMode = ParticleSystem.BLENDMODE_ADD
    particles.updateSpeed = 1 / 60
    particles.disposeOnStop = true
    particles.addColorGradient(0, palette.core)
    particles.addColorGradient(0.28, palette.spark)
    particles.addColorGradient(1, palette.tail)
    return particles
}

export function createElementalWeaponTrail(scene: Scene, emitter: Vector3, enchant: WeaponElementalDamage, projectile = false): ParticleSystem {
    const intensity = Math.min(enchant.percent, MAX_VISUAL_PERCENT) / INNATE_ELEMENTAL_MAX
    const particles = createParticles(scene, emitter, enchant.element, 'elementalWeaponTrail', 100)
    const spread = 0.025 + 0.025 * intensity
    particles.minEmitBox.set(-spread, -spread, -spread)
    particles.maxEmitBox.set(spread, spread, spread)
    particles.direction1.set(-0.3, -0.15, -0.3)
    particles.direction2.set(0.3, 0.4, 0.3)
    particles.minEmitPower = 0.2
    particles.maxEmitPower = 0.55 + 0.2 * intensity
    particles.minLifeTime = 0.1
    particles.maxLifeTime = 0.17 + 0.08 * intensity
    particles.minSize = 0.06 + 0.03 * intensity
    particles.maxSize = 0.13 + 0.07 * intensity
    particles.emitRate = (24 + 65 * intensity) * (projectile ? 1.15 : 1)
    particles.gravity.y = enchant.element === 'fire' || enchant.element === 'poison' ? 0.4 : -0.6
    particles.start()
    return particles
}

export class ElementalWeaponImpactEffect implements CharacterEffect {
    readonly positionOffset = Vector3.Zero()
    private readonly position: Vector3
    private particles: ParticleSystem | null = null
    private endTime = 0

    constructor(private readonly scene: Scene, readonly target: EffectTarget, attackerPosition: Vector3,
                private readonly enchant: WeaponElementalDamage) {
        this.position = target.pos.clone()
        this.position.y += target.getModelHeight() * 0.47
        const dx = attackerPosition.x - this.position.x
        const dz = attackerPosition.z - this.position.z
        const distance = Math.hypot(dx, dz)
        if (distance > 0.01) {
            const offset = Math.min(distance, target.getBoxSize() * 0.36)
            this.position.x += dx / distance * offset
            this.position.z += dz / distance * offset
        }
    }

    onStart(time: number) {
        this.endTime = time + 900
        if (!this.target.isEffectVisible(true)) return

        const intensity = Math.min(this.enchant.percent, MAX_VISUAL_PERCENT) / INNATE_ELEMENTAL_MAX
        const count = Math.round(10 + 25 * intensity)
        const particles = createParticles(this.scene, this.position, this.enchant.element, 'elementalWeaponImpact', count)
        particles.minEmitBox.set(-0.09, -0.13, -0.09)
        particles.maxEmitBox.set(0.09, 0.13, 0.09)
        particles.direction1.set(-1, -0.48, -1)
        particles.direction2.set(1, 1.15, 1)
        particles.minEmitPower = 1.15 + 0.5 * intensity
        particles.maxEmitPower = 2.4 + 1.4 * intensity
        particles.minLifeTime = 0.19
        particles.maxLifeTime = 0.3 + 0.12 * intensity
        particles.minSize = 0.065 + 0.03 * intensity
        particles.maxSize = 0.14 + 0.09 * intensity
        particles.gravity.y = -4
        particles.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED
        particles.minScaleY = 1.3
        particles.maxScaleY = 2.1
        particles.manualEmitCount = count
        particles.onDisposeObservable.addOnce(() => { this.particles = null })
        this.particles = particles
        particles.start()
    }

    onUpdate() {}

    onEnd() {
        this.particles?.dispose()
    }

    isFinished(time: number) {
        return !this.particles || time >= this.endTime
    }
}
