import { AnimationGroup, Matrix, Observer, Quaternion, Scene, Skeleton, TransformNode, Vector3 } from '@babylonjs/core'
import type { CharacterModel } from './characterModel'

const END_MS = 440

type Stance = Pick<CharacterModel, 'actualAnim' | 'idleAnim' | 'combatIdleAnim' | 'combatIdleTwoHandedAnim'>

// Cubic Hermite with zero velocity at each change of direction.
function ease(t: number) {
    return t * t * (3 - 2 * t)
}

class Pulse {
    private start = 0
    private peak = 0
    value = 0

    constructor(private rise: number, private release: number, private rebound = 0) {}

    aim(peak: number) {
        this.start = this.value
        this.peak = peak
    }

    sample(ms: number) {
        if (ms < this.rise) {
            this.value = this.start + (this.peak - this.start) * ease(ms / this.rise)
        } else if (ms < this.release) {
            this.value = this.peak * (1 - (1 + this.rebound) * ease((ms - this.rise) / (this.release - this.rise)))
        } else {
            this.value = -this.peak * this.rebound * (1 - ease((ms - this.release) / (END_MS - this.release)))
        }
        return this.value
    }
}

class Joint {
    readonly rotation = Quaternion.Identity()
    readonly position = Vector3.Zero()

    constructor(readonly node: TransformNode) {}

    save() {
        this.rotation.copyFrom(this.node.rotationQuaternion!)
        this.position.copyFrom(this.node.position)
    }

    restore() {
        this.node.rotationQuaternion!.copyFrom(this.rotation)
        this.node.position.copyFrom(this.position)
    }
}

export class HumanHitReaction {
    private readonly joints: Joint[] = []
    private readonly body: Joint
    private readonly head: Joint
    private readonly sides: {arm: Joint, elbow: Joint, hip: Joint, knee: Joint, foot: Joint, sign: number}[]
    private readonly offset = Quaternion.Identity()
    private readonly inverse = Quaternion.Identity()
    private readonly shift = Vector3.Zero()
    private readonly temp = Vector3.Zero()
    private readonly pitch = new Pulse(80, 275, 0.21)
    private readonly roll = new Pulse(80, 275, 0.21)
    private readonly twist = new Pulse(105, 320, 0.09)
    private readonly tuck = new Pulse(145, 365, 0.08)
    private readonly shoulders = new Pulse(65, 265)
    private readonly arms = new Pulse(125, 345, 0.12)
    private readonly elbows = new Pulse(155, 390)
    private readonly knees = new Pulse(145, 405)
    private readonly pulses = [this.pitch, this.roll, this.twist, this.tuck, this.shoulders, this.arms, this.elbows, this.knees]
    private started = 0
    private applied = false
    private before?: Observer<Scene>
    private after?: Observer<Scene>

    constructor(skeleton: Skeleton, private readonly model: Stance) {
        const joint = (name: string) => {
            const j = new Joint(skeleton.bones.find(b => b.name === name)!.getTransformNode()!)
            this.joints.push(j)
            return j
        }
        this.body = joint('Body')
        this.head = joint('Head')
        this.sides = ['L', 'R'].map(side => ({
            arm: joint('Arm.' + side), elbow: joint('Arml.' + side), hip: joint('UpperLeg.' + side),
            knee: joint('LowerLeg.' + side), foot: joint('Foot.' + side), sign: side === 'L' ? 1 : -1,
        }))
    }

    private weight(clip?: AnimationGroup) {
        if (!clip) return 0
        const weight = clip.animatables[0]?.weight
        // Babylon uses -1 for unweighted playback. Held poses can have no animatables.
        return weight >= 0 ? weight : Number(clip === this.model.actualAnim)
    }

    play(source?: Vector3) {
        this.started = performance.now()
        const direction = this.temp.set(0, 0, 1)
        if (source) {
            const world = this.body.node.computeWorldMatrix(true)
            source.subtractToRef(this.body.node.getAbsolutePosition(), direction)
            direction.y = 0
            Vector3.TransformNormalToRef(direction, Matrix.Invert(world), direction)
            direction.y = 0
            if (direction.lengthSquared() < 0.0001) direction.set(0, 0, 1)
            direction.normalize()
        }
        const {x, z} = direction
        const {actualAnim, idleAnim, combatIdleAnim, combatIdleTwoHandedAnim} = this.model
        const standing = actualAnim && (actualAnim === idleAnim || actualAnim === combatIdleAnim
            || actualAnim === combatIdleTwoHandedAnim)
        const strength = standing ? 1 : 0.72
        const side = x < -0.15 ? -1 : 1
        // An off-centre hit leads with one shoulder even on a frontal strike.
        this.pitch.aim(-z * 0.265 * strength)
        this.roll.aim((x * 0.265 + side * Math.abs(z) * 0.155) * strength)
        this.twist.aim(side * 0.29 * strength)
        this.tuck.aim(0.35 * strength)
        this.shoulders.aim(0.105 * strength)
        this.arms.aim(0.15 * z * strength)
        this.elbows.aim(0.86 * strength)
        this.knees.aim(strength)
        if (this.before) return
        const scene = this.body.node.getScene()
        this.before = scene.onAfterAnimationsObservable.add(() => this.apply())
        this.after = scene.onAfterRenderObservable.add(() => this.restore())
    }

    private apply() {
        const ms = performance.now() - this.started
        if (ms >= END_MS) return this.stop()
        for (const joint of this.joints) joint.save()
        this.applied = true

        const pitch = this.pitch.sample(ms), roll = this.roll.sample(ms), twist = this.twist.sample(ms)
        Quaternion.RotationYawPitchRollToRef(twist, pitch, roll, this.offset)
        this.body.rotation.multiplyToRef(this.offset, this.body.node.rotationQuaternion!)
        this.offset.conjugateToRef(this.inverse)
        Quaternion.RotationYawPitchRollToRef(-twist * 0.55, this.tuck.sample(ms) - pitch * 0.5, -roll * 0.65, this.offset)
        this.offset.multiplyToRef(this.head.rotation, this.head.node.rotationQuaternion!)

        const idle = this.weight(this.model.idleAnim)
        const guard = this.weight(this.model.combatIdleAnim) + this.weight(this.model.combatIdleTwoHandedAnim)
        const lift = this.shoulders.sample(ms), swing = this.arms.sample(ms)
        const flex = this.elbows.sample(ms) * idle
        const bend = this.knees.sample(ms) * (0.39 * idle + 0.17 * guard)
        // The shoulder sockets have slightly different heights and depths.
        // Rotate the right socket around the left so both hands follow the same grip.
        const left = this.sides[0].arm, right = this.sides[1].arm
        Quaternion.RotationYawPitchRollToRef(0, swing, 0, this.offset)
        right.position.subtractToRef(left.position, this.temp)
        this.temp.rotateByQuaternionToRef(this.offset, right.node.position)
        right.node.position.addInPlace(left.position)

        this.shift.setAll(0)
        for (const {arm, elbow, hip, knee, foot, sign} of this.sides) {
            Quaternion.RotationYawPitchRollToRef(0, swing - flex * 0.12, sign * flex * 0.26, this.offset)
            this.offset.multiplyToRef(arm.rotation, arm.node.rotationQuaternion!)
            arm.node.position.y += lift
            if (flex) {
                Quaternion.RotationYawPitchRollToRef(0, 0, flex * (1 + sign * 0.16), this.offset)
                elbow.rotation.multiplyToRef(this.offset, elbow.node.rotationQuaternion!)
            }

            if (bend) this.bendLeg(hip, knee, foot, bend)
            hip.node.position.subtractToRef(hip.position, this.temp)
            this.shift.addInPlace(this.temp)
        }
        // The torso is the root of this rig. Lower it by the mean hip displacement
        // and undo the torso lean at each hip, preserving the underlying stride.
        this.shift.scaleInPlace(0.5)
        this.shift.rotateByQuaternionToRef(this.body.rotation, this.temp)
        this.body.node.position.addInPlace(this.temp)
        for (const {hip} of this.sides) {
            hip.node.position.subtractInPlace(this.shift).rotateByQuaternionToRef(this.inverse, hip.node.position)
            this.inverse.multiplyToRef(hip.node.rotationQuaternion!, hip.node.rotationQuaternion!)
        }
    }

    private bendLeg(hip: Joint, knee: Joint, foot: Joint, bend: number) {
        // Flex thigh and shin in opposite directions around local Z. Work back
        // from the animated ankle to find the new hip without sliding the boot.
        Quaternion.RotationYawPitchRollToRef(0, 0, bend, this.offset)
        hip.rotation.multiplyToRef(this.offset, hip.node.rotationQuaternion!)
        this.offset.conjugateInPlace().multiplyToRef(knee.rotation, knee.node.rotationQuaternion!)
        Quaternion.RotationYawPitchRollToRef(0, 0, -bend * 0.62, this.offset)
        knee.node.rotationQuaternion!.multiplyInPlace(this.offset)
        this.offset.conjugateInPlace().multiplyToRef(foot.rotation, foot.node.rotationQuaternion!)
        this.ankleOffset(hip, knee, foot, true)
        hip.node.position.addInPlace(this.temp)
        this.ankleOffset(hip, knee, foot, false)
        hip.node.position.subtractInPlace(this.temp)
    }

    private ankleOffset(hip: Joint, knee: Joint, foot: Joint, original: boolean) {
        foot.position.multiplyToRef(knee.node.scaling, this.temp)
        this.temp.rotateByQuaternionToRef(original ? knee.rotation : knee.node.rotationQuaternion!, this.temp)
        this.temp.addInPlace(knee.position).multiplyInPlace(hip.node.scaling)
        this.temp.rotateByQuaternionToRef(original ? hip.rotation : hip.node.rotationQuaternion!, this.temp)
    }

    private restore() {
        if (!this.applied) return
        for (const joint of this.joints) joint.restore()
        this.applied = false
    }

    stop() {
        this.restore()
        this.before?.remove()
        this.after?.remove()
        this.before = this.after = undefined
        for (const pulse of this.pulses) pulse.value = 0
    }
}
