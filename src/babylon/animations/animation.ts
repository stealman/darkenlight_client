import { AnimationGroup } from '@babylonjs/core'
import { Renderer } from '@/babylon/scene/renderer'

const FADE_WEIGHT_PER_FRAME = 0.075

export class MeshAnimation {
    animation: AnimationGroup
    fromFrame: number
    toFrame: number
    actualFrame: number = 0
    loop: boolean = false
    speed: number = 1
    running: boolean = false

    weight: number = 1
    weightChange: number = 0

    constructor(animGroup: AnimationGroup, fromFrame: number, toFrame: number) {
        this.animation = animGroup
        this.animation.setWeightForAllAnimatables(0)
        this.fromFrame = fromFrame
        this.toFrame = toFrame
    }

    onAnimFrame() {
        if (this.running) {
            const range = this.toFrame - this.fromFrame
            const local = this.loop
                ? (this.actualFrame % range)
                : Math.min(this.actualFrame, range)

            this.animation.goToFrame(this.fromFrame + local)
            this.actualFrame += Renderer.animationSpeedRatio * this.speed

            if (!this.loop && this.actualFrame >= range) {
                this.stop()
            }

            const frameWeightChange = Renderer.animationSpeedRatio * this.weightChange
            if (frameWeightChange !== 0) {
                this.weight = Math.max(0, Math.min(1, this.weight + frameWeightChange))

                this.animation.setWeightForAllAnimatables(this.weight)
                if (this.weight === 0 && frameWeightChange < 0) {
                    this.stop()
                }
                if (this.weight === 1 && frameWeightChange > 0) {
                    this.weightChange = 0
                }
            }
        }
    }

    start(fadeIn: boolean, speed: number = 1, loop: boolean = false) {
        this.speed = speed
        this.loop = loop
        this.actualFrame = 0

        // Keep unused monster clips out of Scene.activeAnimatables. The group
        // only needs live, paused animatables while goToFrame drives it.
        if (!this.animation.isStarted) {
            this.animation.start(true)
            this.animation.pause()
        }
        this.running = true
        if (fadeIn) {
            this.weight = 0
            // A newly started Babylon group has full control until we set
            // its weight. Let onAnimFrame sample the first weighted pose.
            this.fadeIn()
        } else {
            this.animation.goToFrame(this.fromFrame)
            this.weight = 1
            this.weightChange = 0
        }
        this.animation.setWeightForAllAnimatables(this.weight)
    }

    stop() {
        this.running = false
        this.actualFrame = 0
        this.weightChange = 0
        this.animation.setWeightForAllAnimatables(0)
        this.animation.stop(true)
    }

    fadeIn() {
        this.weightChange = this.weight < 1 ? FADE_WEIGHT_PER_FRAME : 0
    }

    fadeOut() {
        this.weightChange = -FADE_WEIGHT_PER_FRAME
    }
}

export class AnimTransition {
    duration: number
    fromAnimation?: AnimationGroup
    toAnimation: AnimationGroup
    loop: boolean
    speed: number

    fromWeight: number
    toWeight: number
    ended: boolean
    private elapsed = 0
    private smoothPoseReturn: boolean

    constructor(duration: number, fromAnimation: AnimationGroup | undefined, toAnimation: AnimationGroup, loop = false, speed = 1.0, smoothPoseReturn = false) {
        this.duration = duration
        this.fromAnimation = fromAnimation
        this.toAnimation = toAnimation
        this.loop = loop
        this.speed = speed
        this.ended = false
        this.smoothPoseReturn = smoothPoseReturn

        this.fromWeight = 1
        this.toWeight = 0

        if (smoothPoseReturn && fromAnimation) {
            // Keep the outgoing pose contributing throughout the blend. A non-looping
            // clip otherwise removes its animatables when it ends, causing a snap.
            if (!fromAnimation.isStarted) {
                fromAnimation.start(true, 1, fromAnimation.to, fromAnimation.to)
            }
            // Keep evaluating weights while holding the frame; pause() would also
            // stop the outgoing pose from contributing to Babylon's weighted blend.
            fromAnimation.speedRatio = 0
        }

        // Start target animation but set its weight to 0 initially.
        this.toAnimation.start(loop, speed, this.toAnimation.from, this.toAnimation.to)
        this.toAnimation.setWeightForAllAnimatables(0)
        this.fromAnimation?.setWeightForAllAnimatables(1)
    }

    onFrame(timeRate: number) {
        const weightChange = timeRate / this.duration

        if (this.smoothPoseReturn) {
            this.elapsed += timeRate
            const progress = Math.min(1, this.elapsed / this.duration)
            this.toWeight = progress * progress * (3 - 2 * progress)
            this.fromWeight = 1 - this.toWeight
        } else {
            this.fromWeight = Math.max(0, this.fromWeight - weightChange)
            this.toWeight = Math.min(1, this.toWeight + weightChange)
        }

        this.fromAnimation?.setWeightForAllAnimatables(this.fromWeight)
        this.toAnimation.setWeightForAllAnimatables(this.toWeight)

        if (this.fromWeight === 0 && this.toWeight === 1) {
            this.fromAnimation?.stop()
            this.ended = true
        }
    }

    forceEnd() {
        this.fromAnimation?.stop()
        this.toAnimation.setWeightForAllAnimatables(1)
    }
}
