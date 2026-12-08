import { Color4, ParticleSystem, Texture, Vector3, type Scene } from '@babylonjs/core'
import type { MonsterAttackParticles } from './monsterAttackEffect'

const textures = new WeakMap<Scene, {flames: Texture, smoke: Texture}>()

function getFireTextures(scene: Scene) {
    let cached = textures.get(scene)
    if (!cached) {
        cached = {
            flames: new Texture('images/gfx/flames_sprite.png', scene),
            smoke: new Texture('images/gfx/dust.png', scene),
        }
        textures.set(scene, cached)
    }
    return cached
}

export class FireBreathEffect implements MonsterAttackParticles {
    private readonly fire: ParticleSystem
    private readonly smoke: ParticleSystem
    private readonly emitter = Vector3.Zero()
    private readonly forward = Vector3.Zero()
    private readonly side = Vector3.Zero()
    private readonly up = Vector3.Zero()
    private reach = 0

    constructor(scene: Scene) {
        const {flames, smoke: dust} = getFireTextures(scene)
        const fire = this.fire = new ParticleSystem('monsterBreathFire', 110, scene, null, true)
        fire.particleTexture = flames
        fire.spriteCellWidth = 128
        fire.spriteCellHeight = 256
        fire.endSpriteCellID = 31
        fire.spriteRandomStartCell = true
        fire.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED
        fire.emitter = this.emitter
        fire.blendMode = ParticleSystem.BLENDMODE_ADD
        fire.minEmitBox.set(-0.075, -0.045, -0.06)
        fire.maxEmitBox.set(0.075, 0.055, 0.06)
        fire.direction1.set(-0.4, 0.28, -0.4)
        fire.direction2.set(0.4, 0.85, 0.4)
        fire.emitRate = 98
        fire.minLifeTime = 0.09
        fire.maxLifeTime = 0.16
        fire.minSize = 0.18
        fire.maxSize = 0.28
        fire.updateSpeed = 1 / 60
        fire.addColorGradient(0, new Color4(1, 0.83, 0.53, 0.78))
        fire.addColorGradient(0.28, new Color4(1, 0.64, 0.32, 0.66))
        fire.addColorGradient(0.67, new Color4(1, 0.41, 0.17, 0.39))
        fire.addColorGradient(1, new Color4(0.69, 0.28, 0.08, 0))

        const smoke = this.smoke = new ParticleSystem('monsterBreathSmoke', 64, scene)
        smoke.particleTexture = dust
        smoke.emitter = this.emitter
        smoke.blendMode = ParticleSystem.BLENDMODE_STANDARD
        smoke.minEmitBox.set(-0.045, 0, -0.045)
        smoke.maxEmitBox.set(0.045, 0.05, 0.045)
        smoke.direction1.set(-0.24, 0.22, -0.24)
        smoke.direction2.set(0.24, 0.58, 0.24)
        smoke.emitRate = 22
        smoke.minLifeTime = 0.38
        smoke.maxLifeTime = 0.65
        smoke.gravity.y = 0.55
        smoke.addDragGradient(0, 0)
        smoke.addDragGradient(1, 0.6)
        smoke.addSizeGradient(0, 0.19, 0.28)
        smoke.addSizeGradient(1, 0.36, 0.50)
        smoke.minInitialRotation = -Math.PI
        smoke.maxInitialRotation = Math.PI
        smoke.minAngularSpeed = -1.2
        smoke.maxAngularSpeed = 1.2
        smoke.updateSpeed = 1 / 60
        smoke.addColorGradient(0, new Color4(0.45, 0.38, 0.33, 0))
        smoke.addColorGradient(0.2, new Color4(0.46, 0.43, 0.4, 0.44))
        smoke.addColorGradient(0.7, new Color4(0.36, 0.35, 0.35, 0.20))
        smoke.addColorGradient(1, new Color4(0.36, 0.35, 0.35, 0))
    }

    charge(origin: Vector3) {
        this.emitter.copyFrom(origin)
        if (this.fire.isStarted()) return
        this.fire.start()
        this.smoke.start()
    }

    launch(origin: Vector3, target: Vector3, _duration: number, direction: Vector3) {
        this.charge(origin)
        this.fire.minSize = 0.18
        this.fire.maxSize = 0.32
        this.fire.minScaleY = 1.25
        this.fire.maxScaleY = 1.85
        this.fire.startDirectionFunction = (_matrix, direction, particle) => {
            const speed = this.reach * (0.48 + Math.random() * 0.87) / particle.lifeTime
            this.emitDirection(direction, speed, 0.26, 0.16)
        }
        this.smoke.startDirectionFunction = (_matrix, direction) => {
            const drift = this.reach * (0.24 + Math.random() * 0.38)
            const sideways = (Math.random() - 0.5) * 0.24
            direction.set(
                this.forward.x * drift + this.side.x * sideways,
                0.28 + Math.random() * 0.36,
                this.forward.z * drift + this.side.z * sideways,
            )
        }
        this.emit(0, origin, target, direction)
    }

    emit(progress: number, origin: Vector3, target: Vector3, direction: Vector3) {
        this.emitter.copyFrom(origin)
        target.subtractToRef(origin, this.forward)
        const distance = this.forward.length()
        this.reach = Math.min(1.25, Math.max(0.38, distance))
        this.forward.normalizeFromLength(distance)
        // Follow the lifted snout while keeping the fan aimed toward the target.
        Vector3.LerpToRef(this.forward, direction, 0.6, this.forward).normalize()
        Vector3.CrossToRef(Vector3.UpReadOnly, this.forward, this.side).normalize()
        Vector3.CrossToRef(this.forward, this.side, this.up)

        const fade = Math.max(0, Math.min(1, (0.67 - progress) / 0.48))
        this.fire.emitRate = 285 * fade
        const smokeFade = Math.max(0, Math.min(1, (0.79 - progress) / 0.60))
        this.smoke.emitRate = 72 * smokeFade
    }

    private emitDirection(direction: Vector3, speed: number, spread: number, lift: number) {
        const angle = Math.random() * Math.PI * 2
        const radius = Math.sqrt(Math.random()) * spread
        const sideways = Math.cos(angle) * radius
        const upward = Math.sin(angle) * radius * 0.72
        direction.set(
            (this.forward.x + this.side.x * sideways + this.up.x * upward) * speed,
            (this.forward.y + this.side.y * sideways + this.up.y * upward) * speed + Math.random() * lift,
            (this.forward.z + this.side.z * sideways + this.up.z * upward) * speed,
        )
    }

    finish() {
        this.fire.stop()
        this.smoke.stop()
    }

    dispose() {
        this.fire.dispose(false)
        this.smoke.dispose(false)
    }
}
