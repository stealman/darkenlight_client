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
    // Some gestures begin early in a clip that plays faster at long range.
    blendInFrames?: number
    // Local contact frame for attacks with recovery beyond the simulation's attack window.
    meleeImpactOffset?: number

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
        this.weightChange = this.weight < 1 ? this.blendStep(this.speed) : 0
    }

    fadeOut(next?: MeshAnimation, speed = 1) {
        this.weightChange = -(next?.blendStep(speed) ?? FADE_WEIGHT_PER_FRAME)
    }

    private blendStep(speed: number) {
        return this.blendInFrames && speed > 0 ? speed / this.blendInFrames : FADE_WEIGHT_PER_FRAME
    }
}

export class AnimTransition {
    ended = false
    private toWeight = 0
    private elapsed = 0
    readonly outgoing: { animation: AnimationGroup, weight: number, temporary?: boolean }[] = []

    constructor(
        private readonly duration: number,
        readonly fromAnimation: AnimationGroup | undefined,
        readonly toAnimation: AnimationGroup,
        loop = false,
        speed = 1,
        private readonly smoothPose: boolean | 'overlap' = false,
        previous?: AnimTransition,
    ) {
        if (previous) {
            // Continue from the visible blend when the next attack arrives mid-transition.
            const remainingWeight = 1 - previous.toWeight
            for (const source of previous.outgoing) {
                this.outgoing.push({ ...source, weight: source.weight * remainingWeight })
            }
            if (previous.toWeight > 0) {
                this.outgoing.push({ animation: previous.toAnimation, weight: previous.toWeight })
            } else {
                previous.toAnimation.stop(true)
            }
        } else if (fromAnimation) {
            this.outgoing.push({ animation: fromAnimation, weight: 1 })
        }

        for (const source of this.outgoing) {
            const animation = source.animation
            if (animation === toAnimation) {
                // A repeated swing needs two independent playheads on the same tracks.
                const frame = animation.isStarted ? Math.max(animation.from, animation.getCurrentFrame()) : animation.to
                source.animation = animation.clone(animation.name + ' outgoing')
                if (smoothPose === 'overlap' && frame < animation.to) {
                    source.animation.start(false, animation.speedRatio, frame, animation.to)
                } else {
                    source.animation.start(true, 0, frame, frame)
                }
                source.temporary = true
                animation.stop(true)
            } else if (smoothPose === true) {
                // Keep evaluating the held pose at its current weight through the blend.
                if (!animation.isStarted) animation.start(true, 0, animation.to, animation.to)
                else if (!animation.isPlaying) animation.restart()
                animation.speedRatio = 0
            }
            source.animation.setWeightForAllAnimatables(source.weight)
        }
        toAnimation.start(loop, speed, toAnimation.from, toAnimation.to)
        toAnimation.setWeightForAllAnimatables(0)
    }

    onFrame(timeRate: number) {
        this.elapsed += timeRate
        const progress = Math.min(1, this.elapsed / this.duration)
        this.toWeight = this.smoothPose ? progress * progress * (3 - 2 * progress) : progress
        for (const source of this.outgoing) {
            source.animation.setWeightForAllAnimatables(source.weight * (1 - this.toWeight))
        }
        this.toAnimation.setWeightForAllAnimatables(this.toWeight)
        if (progress === 1) this.forceEnd()
    }

    forceEnd() {
        for (const source of this.outgoing) {
            if (source.temporary) source.animation.dispose()
            else source.animation.stop()
        }
        this.outgoing.length = 0
        this.toAnimation.setWeightForAllAnimatables(1)
        this.ended = true
    }
}
