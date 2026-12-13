import { Matrix, Vector3, type AnimationGroup, type BoundingBox, type Scene } from '@babylonjs/core'
import { LightningChargeArcs, LightningRibbons, lightningNoise as noise } from './lightningRibbons'
import { elementalEffectStrength } from './enchantmentEffectStrength'

const joined = {joinStart: true, joinEnd: true}
const hotSpark = {warm: true}
const clamp = (value: number) => Math.min(1, Math.max(0, value))
const smooth = (value: number) => {
    const t = clamp(value)
    return t * t * (3 - 2 * t)
}
const longestAxis = ({x, y, z}: Vector3) => x > y && x > z ? 'x' : y > z ? 'y' : 'z'
const thinnestAxis = ({x, y, z}: Vector3) => x <= y && x <= z ? 'x' : y <= z ? 'y' : 'z'

export const BOW_LIGHTNING_NOCK_PROGRESS = 0.60
export const BOW_LIGHTNING_RELEASE_PROGRESS = 0.72

export function weaponAttackPhase(clip: AnimationGroup) {
    const length = clip.to - clip.from
    return clip.isPlaying && length > 0 ? clamp((clip.getCurrentFrame() - clip.from) / length) : 1
}

export function weaponElementalCharge(progress = 0) {
    return 0.12 + 0.88 * clamp(progress) ** 1.25
}

export class WeaponLightningAura {
    private readonly ribbons: LightningRibbons
    private readonly previous = Vector3.Zero()
    private readonly next = Vector3.Zero()
    private readonly bladeBase = Vector3.Zero()
    private readonly bladeEnd = Vector3.Zero()
    private readonly faceNormal = Vector3.Zero()
    private readonly sparkOrigin = Vector3.Zero()
    private readonly idleCenter = Vector3.Zero()
    private readonly idleTravel = Vector3.Zero()
    private readonly seed = Math.floor(Math.random() * 4096)
    private readonly chargeArcs = new LightningChargeArcs(this.seed)
    private readonly recentTips = Array.from({length: 4}, () => ({ point: Vector3.Zero(), time: -Infinity }))
    private nextTip = 0

    constructor(scene: Scene, name = 'weaponLightningCharge') {
        this.ribbons = new LightningRibbons(scene, name, 40)
    }

    updateIdle(bounds: BoundingBox, boundsWorld: Matrix, time: number, percent: number) {
        this.ribbons.clear()
        const power = elementalEffectStrength(percent)
        const lo = bounds.minimum, hi = bounds.maximum
        const sizeX = hi.x - lo.x, sizeY = hi.y - lo.y, sizeZ = hi.z - lo.z
        const thinAxis = thinnestAxis(bounds.extendSize)
        const longAxis = longestAxis(bounds.extendSize)
        for (let arc = 0; arc < 2; arc++) {
            const cycle = time / 184 + arc * 0.56
            const age = cycle % 1
            const fade = smooth(age / 0.13) * (1 - smooth((age - 0.35) / 0.53))
            if (fade <= 0) continue
            const seed = this.seed + Math.floor(cycle) * 137 + arc * 211
            this.idleCenter.set(0.13 + noise(seed) * 0.74, 0.13 + noise(seed + 1) * 0.74, 0.13 + noise(seed + 2) * 0.74)
            this.idleTravel.set((noise(seed + 3) - 0.5) * 0.58, (noise(seed + 4) - 0.5) * 0.58, (noise(seed + 5) - 0.5) * 0.58)
            // Some flashes start near a broad face so they can be seen over the metal.
            if (arc === 0) this.idleCenter[thinAxis] = noise(seed + 6) < 0.5 ? 0.08 : 0.92
            this.idleTravel[thinAxis] *= 0.3
            const alongBlade = this.idleTravel[longAxis]
            this.idleTravel[longAxis] = (alongBlade < 0 ? -1 : 1) * (0.36 + 1.30 * Math.abs(alongBlade))
            for (let i = 0; i <= 4; i++) {
                const t = i / 4 - 0.5
                const jitter = seed + i * 19
                const x = clamp(this.idleCenter.x + this.idleTravel.x * t + (noise(jitter + 7) - 0.5) * 0.2)
                const y = clamp(this.idleCenter.y + this.idleTravel.y * t + (noise(jitter + 8) - 0.5) * 0.2)
                const z = clamp(this.idleCenter.z + this.idleTravel.z * t + (noise(jitter + 9) - 0.5) * 0.2)
                Vector3.TransformCoordinatesFromFloatsToRef(lo.x + x * sizeX, lo.y + y * sizeY, lo.z + z * sizeZ, boundsWorld, this.next)
                if (i > 0) this.ribbons.segment(this.previous, this.next, 0.037, fade * power * (arc === 0 ? 0.56 : 0.39), joined)
                this.previous.copyFrom(this.next)
            }
        }
        this.ribbons.upload()
    }

    update(base: Vector3, point: Vector3, time: number, percent: number, charge: number, bounds?: BoundingBox, boundsWorld?: Matrix) {
        this.ribbons.clear()
        const power = elementalEffectStrength(percent)
        const reachScale = 0.65 + 0.35 * power
        const longAxis = bounds ? longestAxis(bounds.extendSize) : 'x'
        const thinAxis = bounds ? thinnestAxis(bounds.extendSize) : 'z'
        if (bounds && boundsWorld) {
            this.bladeBase.copyFrom(bounds.center)
            this.bladeEnd.copyFrom(bounds.center)
            this.bladeBase[longAxis] = bounds.minimum[longAxis]
            this.bladeEnd[longAxis] = bounds.maximum[longAxis]
            Vector3.TransformCoordinatesToRef(this.bladeBase, boundsWorld, this.bladeBase)
            Vector3.TransformCoordinatesToRef(this.bladeEnd, boundsWorld, this.bladeEnd)
            Vector3.TransformNormalFromFloatsToRef(Number(thinAxis === 'x'), Number(thinAxis === 'y'), Number(thinAxis === 'z'),
                boundsWorld, this.faceNormal).normalize()
            this.chargeArcs.render(this.ribbons, this.bladeBase, this.bladeEnd, time, power, charge, true)
        } else {
            this.chargeArcs.render(this.ribbons, base, point, time, power, charge)
        }

        // Sparse flecks break off the forks; the hotter ones are visible only near release.
        const seconds = time / 1000
        for (let i = 0; i < 12; i++) {
            const cycle = seconds * (1.4 + charge * 3.8) + i * 0.618
            const age = (cycle % 1) / (0.24 + charge * 0.54)
            if (age >= 1) continue
            const seed = this.seed + i * 23 + Math.floor(cycle) * 37
            const angle = noise(seed + 2) * 2 * Math.PI
            let lift = noise(seed + 3) * 1.2 - 0.45
            const radial = Math.sqrt(1 - lift * lift)
            let x = Math.cos(angle) * radial, z = Math.sin(angle) * radial
            if (bounds && boundsWorld) {
                const face = noise(seed + 5) < 0.5 ? -1 : 1
                this.sparkOrigin.set(noise(seed + 6), noise(seed + 7), noise(seed + 8))
                // Use four bands along the blade and let every fleck break away from one broad face.
                this.sparkOrigin[longAxis] = (i % 4 + 0.1 + 0.8 * noise(seed)) / 4
                this.sparkOrigin[thinAxis] = face > 0 ? 1 : 0
                const lo = bounds.minimum, hi = bounds.maximum
                Vector3.TransformCoordinatesFromFloatsToRef(
                    lo.x + (hi.x - lo.x) * this.sparkOrigin.x,
                    lo.y + (hi.y - lo.y) * this.sparkOrigin.y,
                    lo.z + (hi.z - lo.z) * this.sparkOrigin.z,
                    boundsWorld, this.previous,
                )
                const normal = this.faceNormal
                const reflection = Math.min(0, (x * normal.x + lift * normal.y + z * normal.z) * face) * 2 * face
                x -= reflection * normal.x
                lift -= reflection * normal.y
                z -= reflection * normal.z
            } else {
                Vector3.LerpToRef(base, point, 0.26 + 0.72 * noise(seed), this.previous)
            }
            const speed = (0.13 + charge * 0.85) * reachScale * (0.6 + noise(seed + 4) * 0.55)
            const front = 0.045 + age * speed
            const back = Math.max(0, front - (0.045 + charge * 0.15) * (1 - 0.4 * age))
            this.next.copyFrom(this.previous).addInPlaceFromFloats(x * front, lift * front - 0.20 * front * front, z * front)
            this.previous.addInPlaceFromFloats(x * back, lift * back - 0.20 * back * back, z * back)
            this.ribbons.segment(this.previous, this.next, 0.014 + charge * 0.022 * reachScale,
                Math.sin(age * Math.PI) * (0.14 + charge * 0.48) * power, i % 4 === 0 ? hotSpark : undefined)
        }

        // The moving tip leaves a few short-lived filaments along its actual path.
        this.previous.copyFrom(point)
        for (let i = 1; i <= this.recentTips.length && charge > 0.25; i++) {
            const sample = this.recentTips[(this.nextTip - i + this.recentTips.length) % this.recentTips.length]
            const age = time - sample.time
            const distance = Vector3.DistanceSquared(this.previous, sample.point)
            if (age >= 95 || distance > 1.21) break
            if (distance < 0.0016) continue
            this.ribbons.segment(this.previous, sample.point, 0.024 + power * charge * 0.036,
                (1 - age / 95) ** 1.6 * charge * 0.69 * power, joined)
            this.previous.copyFrom(sample.point)
        }
        const last = this.recentTips[(this.nextTip + this.recentTips.length - 1) % this.recentTips.length]
        if (time - last.time >= 22) {
            const sample = this.recentTips[this.nextTip]
            sample.point.copyFrom(point)
            sample.time = time
            this.nextTip = (this.nextTip + 1) % this.recentTips.length
        }
        this.ribbons.upload()
    }

    dispose() {
        this.ribbons.dispose()
    }
}
