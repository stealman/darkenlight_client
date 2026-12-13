import { Vector3, type Scene } from '@babylonjs/core'
import { LightningChargeArcs, LightningRibbons, lightningNoise as noise, lightningTransverseAxes } from './lightningRibbons'
import type { GroundHeight } from './lightningGroundSparks'
import { LightningImpact } from './lightningImpact'
import type { MonsterAttackParticles } from './monsterAttackEffect'

const IMPACT = 0.19
const DISCHARGE_END = 0.27
const CHARGE_SPREAD = 1.5
const DISCHARGE_BOLTS = 3
const DISCHARGE_STEPS = 7
const IMPACT_SPARKS = 42
const IMPACT_SPARK_DURATION = 270
const CAPACITY = DISCHARGE_BOLTS * DISCHARGE_STEPS + IMPACT_SPARKS
const clamp = (value: number) => Math.min(1, Math.max(0, value))

const BOLT_START = {joinEnd: true}
const BOLT_MIDDLE = {joinStart: true, joinEnd: true}
const BOLT_END = {joinStart: true}
const IMPACT_SPARK = {warm: true}

export class BatLightningEffect implements MonsterAttackParticles {
    private readonly ribbons: LightningRibbons
    private readonly start = Vector3.Zero()
    private readonly end = Vector3.Zero()
    private readonly previous = Vector3.Zero()
    private readonly next = Vector3.Zero()
    private readonly up = Vector3.Zero()
    private readonly side = Vector3.Zero()
    private readonly forward = Vector3.Zero()
    private readonly contact = Vector3.Zero()
    private impact?: LightningImpact
    private impactAt = 0
    private readonly seed = Math.floor(Math.random() * 4096)
    private readonly chargeArcs = new LightningChargeArcs(this.seed, CHARGE_SPREAD)
    private dischargeDuration = 0

    constructor(private readonly scene: Scene, private readonly groundHeight?: GroundHeight) {
        this.ribbons = new LightningRibbons(scene, 'batLightning', CAPACITY)
    }

    charge(origin: Vector3, progress: number, direction: Vector3) {
        this.ribbons.clear()
        const charge = 0.18 + 0.82 * progress ** 1.65
        const backReach = 0.2 * CHARGE_SPREAD
        this.start.copyFrom(origin).addInPlaceFromFloats(-backReach * direction.x, -backReach * direction.y, -backReach * direction.z)
        const reach = (0.28 + charge * 0.28) * CHARGE_SPREAD
        this.end.copyFrom(origin).addInPlaceFromFloats(reach * direction.x, reach * direction.y, reach * direction.z)
        this.chargeArcs.render(this.ribbons, this.start, this.end, progress * 350, 1, charge)
        this.ribbons.upload()
    }

    launch(origin: Vector3, target: Vector3, duration: number) {
        this.dischargeDuration = duration
        this.emit(0, origin, target)
    }

    emit(progress: number, origin: Vector3, target: Vector3) {
        this.ribbons.clear()
        const elapsed = progress * this.dischargeDuration
        if (progress >= IMPACT && !this.impact) this.startImpact(target, elapsed)
        const fade = 1 - clamp((progress - .11) / (DISCHARGE_END - .11))
        const destination = this.impact ? this.contact : target
        if (fade > 0) {
            destination.subtractToRef(origin, this.forward)
            if (this.forward.lengthSquared() < .0001) this.forward.set(1, 0, 0)
            this.forward.normalize()
            lightningTransverseAxes(this.forward, this.side, this.up)
            this.discharge(origin, destination, progress, fade)
        }
        if (this.impact) {
            const age = elapsed - this.impactAt
            this.impact.update(age)
            this.renderImpactSparks(age)
        }
        this.ribbons.upload()
    }

    private startImpact(target: Vector3, elapsed: number) {
        const center = target.clone()
        center.y = this.groundHeight?.(target.x, target.z) ?? target.y
        const facing = Math.atan2(this.forward.z, this.forward.x)
        this.contact.copyFrom(target).addInPlaceFromFloats(-0.42 * Math.cos(facing), 0, -0.42 * Math.sin(facing))
        this.impactAt = elapsed
        this.impact = new LightningImpact(this.scene, this.contact, center, 1, this.groundHeight)
    }

    private discharge(origin: Vector3, target: Vector3, progress: number, fade: number) {
        const flash = Math.floor(progress * 21)
        for (let bolt = 0; bolt < DISCHARGE_BOLTS; bolt++) {
            const seed = this.seed + flash * 193 + bolt * 67
            const outer = bolt - 1
            const width = outer === 0 ? .057 : .039
            const opacity = fade * (outer === 0 ? .86 : .52 + noise(seed) * .17)
            this.start.copyFrom(origin).addInPlaceFromFloats(
                this.side.x * outer * .18, outer * .073, this.side.z * outer * .18,
            )
            this.previous.copyFrom(this.start)
            for (let i = 1; i <= DISCHARGE_STEPS; i++) {
                const t = i / DISCHARGE_STEPS
                const envelope = i === DISCHARGE_STEPS ? 0 : Math.sin(t * Math.PI)
                const offshoot = outer * envelope * .057
                const lateral = envelope * (noise(seed + i) - .5) * .21 + offshoot
                const lift = envelope * (noise(seed + 29 + i) - .5) * .13
                Vector3.LerpToRef(this.start, target, t, this.next)
                this.next.addInPlaceFromFloats(this.side.x * lateral + this.up.x * lift,
                    this.side.y * lateral + this.up.y * lift, this.side.z * lateral + this.up.z * lift)
                const style = i === 1 ? BOLT_START : i === DISCHARGE_STEPS ? BOLT_END : BOLT_MIDDLE
                this.ribbons.segment(this.previous, this.next, width * (1 - .16 * t), opacity, style)
                this.previous.copyFrom(this.next)
            }
        }
    }

    private renderImpactSparks(age: number) {
        const progress = age / IMPACT_SPARK_DURATION
        for (let i = 0; i < IMPACT_SPARKS; i++) {
            const seed = this.seed + i * 19
            const life = .61 + noise(seed + 11) * .39
            if (progress >= life) continue
            const angle = i * 2.4 + noise(seed + 12) * .56
            const height = noise(seed + 4) * 1.05 - .22
            const speed = .66 + noise(seed + 7) * .94
            const dx = Math.cos(angle) * speed, dz = Math.sin(angle) * speed
            const front = .065 + noise(seed + 2) * .085 + progress
            const back = Math.max(0, front - .16 - noise(seed + 9) * .20)
            this.start.set(this.contact.x + dx * back, this.contact.y + height * back - .34 * back * back, this.contact.z + dz * back)
            this.end.set(this.contact.x + dx * front, this.contact.y + height * front - .34 * front * front, this.contact.z + dz * front)
            this.ribbons.segment(this.start, this.end, .058 + noise(seed + 6) * .050,
                .94 * (1 - progress / life) ** 1.33, IMPACT_SPARK)
        }
    }

    finish(target: Vector3, elapsedSinceLaunch?: number) {
        if (elapsedSinceLaunch !== undefined) {
            if (!this.impact) this.startImpact(target, elapsedSinceLaunch)
            this.updateTail(elapsedSinceLaunch)
        }
        if (!this.impact) this.ribbons.hide()
    }

    updateTail(elapsedSinceLaunch: number) {
        if (!this.impact) return false
        const age = elapsedSinceLaunch - this.impactAt
        if (age < IMPACT_SPARK_DURATION) {
            this.ribbons.clear()
            this.renderImpactSparks(age)
            this.ribbons.upload()
        } else {
            this.ribbons.hide()
        }
        if (this.impact.isFinished(age)) return age < IMPACT_SPARK_DURATION
        this.impact.update(age)
        return true
    }

    dispose() {
        this.ribbons.dispose()
        this.impact?.dispose()
    }
}
