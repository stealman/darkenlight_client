import {Vector3, type ParticleSystem, type Scene} from '@babylonjs/core'
import type {WeaponElementalDamage} from '@game/game/mechanics/constants'
import { createImpactFlash } from '@/babylon/scene/lighting/impactLighting'
import type {CharacterEffect, EffectTarget} from './characterEffect'
import { LightningImpact } from './lightningImpact'
import { elementalEffectStrength } from './enchantmentEffectStrength'
import { createElementalBurst, elementalFlashTints } from './elementalWeaponParticles'
import { createElementalGroundImpact } from './elementalGroundImpact'
import type { GroundHeight } from './lightningGroundSparks'

const flashStrength = {fire: .83, ice: .64, poison: .24}

export class ElementalWeaponImpactEffect implements CharacterEffect {
    readonly positionOffset = Vector3.Zero()
    private readonly position: Vector3
    private readonly origin: Vector3
    private readonly outward = Vector3.Zero()
    private particles?: ParticleSystem[]
    private groundImpact?: ReturnType<typeof createElementalGroundImpact>
    private light?: ReturnType<typeof createImpactFlash>
    private lightning: LightningImpact | null = null
    private startTime = 0
    private endTime = 0

    constructor(private readonly scene: Scene, readonly target: EffectTarget, attackerPosition: Vector3,
                private readonly enchant: WeaponElementalDamage, strikeOrigin?: Vector3, private readonly groundHeight?: GroundHeight) {
        this.position = target.pos.clone()
        this.position.y += target.getModelHeight() * 0.47
        const lightning = enchant.element === 'lightning'
        let dx = attackerPosition.x - this.position.x
        let dz = attackerPosition.z - this.position.z
        let distance = Math.hypot(dx, dz)
        if (lightning && distance <= 0.01) {
            const camera = scene.activeCamera?.globalPosition
            dx = (camera?.x ?? this.position.x + 1) - this.position.x
            dz = (camera?.z ?? this.position.z) - this.position.z
            distance = Math.hypot(dx, dz)
            if (distance <= 0.01) {
                dx = distance = 1
                dz = 0
            }
        }
        if (distance > 0.01) {
            const size = target.getBoxSize()
            const offset = lightning ? size * 0.5 + 0.12 : Math.min(distance, size * 0.5 + .04)
            this.position.x += dx / distance * offset
            this.position.z += dz / distance * offset
            this.outward.set(-dx / distance, 0, -dz / distance)
        }
        this.origin = strikeOrigin?.clone() ?? this.position.clone().addInPlaceFromFloats(
            distance > 0.01 ? dx / distance * 0.72 : 0, 0.1, distance > 0.01 ? dz / distance * 0.72 : 0)
    }

    onStart(time: number) {
        this.startTime = time
        const intensity = elementalEffectStrength(this.enchant.percent)
        if (!intensity || !this.target.isEffectVisible(true)) return
        const {element} = this.enchant
        if (element === 'lightning') {
            this.lightning = new LightningImpact(this.scene, this.position, this.target.pos, intensity, this.groundHeight, this.origin)
            return
        }

        this.light = createImpactFlash(this.scene, this.position, intensity * flashStrength[element], elementalFlashTints[element])
        this.particles = createElementalBurst(this.scene, element, this.position, this.outward, intensity)
        if (this.groundHeight) {
            this.groundImpact = createElementalGroundImpact(this.scene, element, this.target.pos, this.target.getBoxSize(), intensity, this.groundHeight)
        }
        this.endTime = time + Math.max(860, this.groundImpact?.duration ?? 0)
    }

    onUpdate(time: number) {
        const age = Math.max(0, time - this.startTime)
        this.lightning?.update(age)
        this.light?.update(age)
        this.groundImpact?.update(age)
    }

    onEnd() {
        this.particles?.forEach(particles => particles.dispose())
        this.particles = undefined
        this.light?.dispose()
        this.light = undefined
        this.groundImpact?.dispose()
        this.groundImpact = undefined
        this.lightning?.dispose()
        this.lightning = null
    }

    isFinished(time: number) {
        return this.lightning ? this.lightning.isFinished(time - this.startTime) : !this.particles || time >= this.endTime
    }
}
