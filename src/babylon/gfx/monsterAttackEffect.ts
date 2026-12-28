import { Vector3, type Observer, type Scene } from '@babylonjs/core'
import type { MeshAnimation } from '@/babylon/animations/animation'
import { BatLightningEffect } from './batLightningEffect'
import { FireBreathEffect } from './fireBreathEffect'
import { FrostBiteEffect } from './frostBiteEffect'
import { VenomSpitEffect } from './venomSpitEffect'
import { MONSTER_ATTACK_IMPACT_PROGRESS } from '@game/game/mechanics/constants'
import type { GroundHeight } from './lightningGroundSparks'

export interface MonsterAttackParticles {
    charge?(origin: Vector3, progress: number, direction: Vector3): void
    launch(origin: Vector3, target: Vector3, duration: number, direction: Vector3): void
    emit?(progress: number, origin: Vector3, target: Vector3, direction: Vector3): void
    finish(target: Vector3, elapsedSinceLaunch?: number): void
    updateTail?(elapsedSinceLaunch: number): boolean
    dispose(): void
}

type MonsterAttackEffectProfile = {
    release: number
    tailDuration: number
    mouthForward: number
    mouthHeight: number
    previewTarget: Vector3
    previewCameraAlpha: number
    previewCameraRadius: number
    create: (scene: Scene, groundHeight?: GroundHeight) => MonsterAttackParticles
}

export const MonsterAttackEffects = {
    venomSpit: {
        // Start the longer flight earlier so the splash still lands at the combat impact.
        release: MONSTER_ATTACK_IMPACT_PROGRESS - (MONSTER_ATTACK_IMPACT_PROGRESS - 0.5) / 0.7,
        tailDuration: 500, mouthForward: 0.14, mouthHeight: -0.035,
        previewTarget: new Vector3(0, 0.22, 1.9), previewCameraAlpha: -Math.PI / 5, previewCameraRadius: 6.1,
        create: scene => new VenomSpitEffect(scene),
    },
    fireBreath: {
        release: 0.31, tailDuration: 730, mouthForward: 0.18, mouthHeight: -0.01,
        previewTarget: new Vector3(1.12, 0.27, 0), previewCameraAlpha: -Math.PI / 2.4, previewCameraRadius: 3.8,
        create: scene => new FireBreathEffect(scene),
    },
    frostBite: {
        release: 0.49, tailDuration: 880, mouthForward: .15, mouthHeight: -.035,
        previewTarget: new Vector3(0, .43, .86), previewCameraAlpha: -Math.PI / 5, previewCameraRadius: 5.2,
        create: (scene, groundHeight) => new FrostBiteEffect(scene, groundHeight),
    },
    batLightning: {
        release: 0.425, tailDuration: 1250, mouthForward: 0, mouthHeight: 0,
        previewTarget: new Vector3(1.18, 0.51, 0), previewCameraAlpha: -Math.PI * 0.29, previewCameraRadius: 4.2,
        create: (scene, groundHeight) => new BatLightningEffect(scene, groundHeight),
    },
} satisfies Record<string, MonsterAttackEffectProfile>

export type MonsterAttackEffectKind = keyof typeof MonsterAttackEffects

type AttackEffectPositions = {
    target: (position: Vector3) => void
    mouth: (target: Vector3, position: Vector3, direction: Vector3) => void
    onLaunch?: (origin: Vector3) => void
    onImpact?: (target: Vector3) => void
    visible?: () => boolean
    groundHeight?: GroundHeight
}

const activeEffects = new WeakMap<Scene, Set<MonsterAttackEffect>>()

export function clearMonsterAttackEffects(scene: Scene) {
    activeEffects.get(scene)?.forEach(effect => effect.dispose())
}

export function getMonsterAttackAnimationSpeed(clip: MeshAnimation, duration: number, endFrame = clip.toFrame) {
    if (clip.meleeImpactOffset !== undefined) {
        return clip.meleeImpactOffset / (duration * MONSTER_ATTACK_IMPACT_PROGRESS * 0.06)
    }
    return (endFrame - clip.fromFrame) / (duration * 0.06)
}

export class MonsterAttackEffect {
    private readonly profile: MonsterAttackEffectProfile
    private readonly start: number
    private readonly impactTime: number
    private readonly releaseTime: number
    private readonly active: Set<MonsterAttackEffect>
    private readonly observer: Observer<Scene>
    private readonly origin = Vector3.Zero()
    private readonly target = Vector3.Zero()
    private readonly direction = Vector3.Zero()
    private particles?: MonsterAttackParticles
    private launchedAt: number | undefined
    private finished = false

    constructor(private readonly scene: Scene, kind: MonsterAttackEffectKind, duration: number,
                private readonly positions: AttackEffectPositions, elapsed = 0) {
        this.profile = MonsterAttackEffects[kind]
        this.impactTime = duration * MONSTER_ATTACK_IMPACT_PROGRESS
        this.releaseTime = duration * this.profile.release
        this.start = performance.now() - elapsed
        this.active = activeEffects.get(scene) ?? new Set()
        this.active.add(this)
        activeEffects.set(scene, this.active)
        this.observer = scene.onBeforeRenderObservable.add(() => this.update(performance.now() - this.start))
    }

    private update(elapsed: number) {
        if (elapsed >= this.impactTime + this.profile.tailDuration) {
            this.dispose()
            return
        }
        if (this.finished) {
            if (this.launchedAt !== undefined && this.particles?.updateTail?.(elapsed - this.launchedAt) === false) {
                this.dispose()
            }
            return
        }
        if (this.launchedAt === undefined) {
            const visible = this.positions.visible?.() ?? true
            if (elapsed >= this.impactTime || (!visible && elapsed >= this.releaseTime)) {
                this.dispose()
                return
            }
            if (!visible) return

            const particles = this.particles ??= this.profile.create(this.scene, this.positions.groundHeight)
            if (elapsed < this.releaseTime && !particles.charge) return
            this.positions.target(this.target)
            this.positions.mouth(this.target, this.origin, this.direction)
            if (elapsed < this.releaseTime) {
                particles.charge?.(this.origin, elapsed / this.releaseTime, this.direction)
            } else {
                this.launchedAt = elapsed
                particles.launch(this.origin, this.target, this.impactTime - elapsed, this.direction)
                this.positions.onLaunch?.(this.origin)
            }
            return
        }
        if (elapsed >= this.impactTime) {
            if (this.particles?.emit) this.positions.target(this.target)
            this.finish(elapsed - this.launchedAt)
            this.positions.onImpact?.(this.target)
        } else if (this.particles?.emit) {
            this.positions.target(this.target)
            this.positions.mouth(this.target, this.origin, this.direction)
            const progress = (elapsed - this.launchedAt) / (this.impactTime - this.launchedAt)
            this.particles.emit(progress, this.origin, this.target, this.direction)
        }
    }

    interrupt() {
        if (this.launchedAt === undefined) this.dispose()
        else if (this.particles?.emit) this.finish()
    }

    private finish(elapsedSinceLaunch?: number) {
        if (this.finished) return
        this.finished = true
        this.particles?.finish(this.target, elapsedSinceLaunch)
    }

    dispose() {
        if (!this.active.delete(this)) return
        this.scene.onBeforeRenderObservable.remove(this.observer)
        this.particles?.dispose()
    }
}
