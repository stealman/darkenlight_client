import { Vector3, type ParticleSystem, type Scene } from '@babylonjs/core'
import { createImpactFlash } from '@/babylon/scene/lighting/impactLighting'
import { createElementalBurst, elementalFlashTints, ElementalWeaponAura } from './elementalWeaponParticles'
import { createElementalGroundImpact } from './elementalGroundImpact'
import type { GroundHeight } from './lightningGroundSparks'
import type { MonsterAttackParticles } from './monsterAttackEffect'

export class FrostBiteEffect implements MonsterAttackParticles {
    private aura?: ElementalWeaponAura
    private readonly tip = Vector3.Zero()
    private readonly outward = Vector3.Zero()
    private burst?: ParticleSystem[]
    private flash?: ReturnType<typeof createImpactFlash>
    private ice?: ReturnType<typeof createElementalGroundImpact>
    private impactAt = 0

    constructor(private readonly scene: Scene, private readonly groundHeight?: GroundHeight) {
        this.aura = new ElementalWeaponAura(scene, 'water')
    }

    charge(origin: Vector3, progress: number, direction: Vector3) {
        const reach = .12 + .22 * progress
        this.tip.copyFrom(origin).addInPlaceFromFloats(direction.x * reach, direction.y * reach, direction.z * reach)
        this.aura?.update(origin, this.tip, .85, progress * progress)
    }

    launch(origin: Vector3, target: Vector3) {
        this.emit(0, origin, target)
    }

    emit(progress: number, origin: Vector3, target: Vector3) {
        target.subtractToRef(origin, this.outward).normalize()
        Vector3.LerpToRef(origin, target, .22 + .78 * progress, this.tip)
        this.tip.y += .14 * Math.sin(Math.PI * progress)
        this.aura?.update(origin, this.tip, 1, 1)
    }

    finish(target: Vector3, elapsedSinceLaunch?: number) {
        this.aura?.stop()
        this.aura = undefined
        if (elapsedSinceLaunch === undefined) return // Interrupted before contact.
        this.impactAt = elapsedSinceLaunch
        this.flash = createImpactFlash(this.scene, target, .64, elementalFlashTints.water)
        this.burst = createElementalBurst(this.scene, 'water', target, this.outward, 1)
        const floor = this.groundHeight?.(target.x, target.z)
        if (this.groundHeight && floor !== undefined) {
            const center = new Vector3(target.x, floor, target.z)
            this.ice = createElementalGroundImpact(this.scene, 'water', center, .7, 1, this.groundHeight)
        }
    }

    updateTail(elapsedSinceLaunch: number) {
        const age = elapsedSinceLaunch - this.impactAt
        this.flash?.update(age)
        this.ice?.update(age)
        return !!this.burst && age < 860
    }

    dispose() {
        this.aura?.dispose()
        this.flash?.dispose()
        this.ice?.dispose()
        this.burst?.forEach(layer => layer.dispose())
    }
}
