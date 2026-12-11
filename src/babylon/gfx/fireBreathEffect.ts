import { Color4, ParticleSystem, Texture, Vector3, type Scene } from '@babylonjs/core'
import type { MonsterAttackParticles } from './monsterAttackEffect'

const textures = new WeakMap<Scene, {flames: Texture, smoke: Texture, embers: Texture}>()
const BREATH_REACH_SCALE = 0.85
const IMPACT_TRAVEL_MS = 110
const IMPACT_FLAMES = 42
const IMPACT_EMBERS = 34

function getFireTextures(scene: Scene) {
    let cached = textures.get(scene)
    if (!cached) {
        cached = {
            flames: new Texture('images/gfx/flames_sprite.png', scene),
            smoke: new Texture('images/gfx/dust.png', scene),
            embers: new Texture('images/gfx/flare-star.png', scene),
        }
        textures.set(scene, cached)
    }
    return cached
}

function createFlameParticles(scene: Scene, name: string, capacity: number) {
    const particles = new ParticleSystem(name, capacity, scene, null, true)
    particles.particleTexture = getFireTextures(scene).flames
    particles.spriteCellWidth = 128
    particles.spriteCellHeight = 256
    particles.endSpriteCellID = 31
    particles.spriteRandomStartCell = true
    particles.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED
    particles.blendMode = ParticleSystem.BLENDMODE_ADD
    particles.updateSpeed = 1 / 60
    return particles
}

function createEmbers(scene: Scene, name: string, capacity: number) {
    const particles = new ParticleSystem(name, capacity, scene)
    particles.particleTexture = getFireTextures(scene).embers
    particles.blendMode = ParticleSystem.BLENDMODE_ADD
    particles.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED
    particles.updateSpeed = 1 / 60
    particles.minInitialRotation = -Math.PI
    particles.maxInitialRotation = Math.PI
    particles.addColorGradient(0, new Color4(1, 0.93, 0.67, 1))
    particles.addColorGradient(0.35, new Color4(1, 0.65, 0.26, 0.86))
    particles.addColorGradient(0.78, new Color4(1, 0.34, 0.08, 0.46))
    particles.addColorGradient(1, new Color4(0.85, 0.18, 0.05, 0))
    return particles
}

export class FireBreathEffect implements MonsterAttackParticles {
    private readonly fire: ParticleSystem
    private readonly smoke: ParticleSystem
    private readonly embers: ParticleSystem
    private readonly emitter = Vector3.Zero()
    private readonly forward = Vector3.Zero()
    private readonly side = Vector3.Zero()
    private readonly up = Vector3.Zero()
    private impactFlames?: ParticleSystem
    private impactEmbers?: ParticleSystem
    private impactProgress = 0
    private reach = 0

    constructor(private readonly scene: Scene) {
        const fire = this.fire = createFlameParticles(scene, 'monsterBreathFire', 110)
        fire.emitter = this.emitter
        fire.minEmitBox.set(-0.075, -0.045, -0.06)
        fire.maxEmitBox.set(0.075, 0.055, 0.06)
        fire.direction1.set(-0.4, 0.28, -0.4)
        fire.direction2.set(0.4, 0.85, 0.4)
        fire.minLifeTime = 0.09
        fire.maxLifeTime = 0.16
        fire.minSize = 0.21
        fire.maxSize = 0.34
        fire.addColorGradient(0, new Color4(1, 0.83, 0.53, 0.78))
        fire.addColorGradient(0.28, new Color4(1, 0.64, 0.32, 0.66))
        fire.addColorGradient(0.67, new Color4(1, 0.41, 0.17, 0.39))
        fire.addColorGradient(1, new Color4(0.69, 0.28, 0.08, 0))

        const smoke = this.smoke = new ParticleSystem('monsterBreathSmoke', 64, scene)
        smoke.particleTexture = getFireTextures(scene).smoke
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

        const embers = this.embers = createEmbers(scene, 'monsterBreathEmbers', 48)
        embers.emitter = this.emitter
        embers.minEmitBox.set(-0.085, -0.035, -0.085)
        embers.maxEmitBox.set(0.085, 0.07, 0.085)
        embers.direction1.set(-0.62, 0.48, -0.62)
        embers.direction2.set(0.62, 1.24, 0.62)
        embers.minEmitPower = 0.55
        embers.maxEmitPower = 1.12
        embers.minLifeTime = 0.14
        embers.maxLifeTime = 0.27
        embers.minSize = 0.13
        embers.maxSize = 0.25
        embers.gravity.y = -0.7
    }

    charge(origin: Vector3, progress = 1) {
        this.emitter.copyFrom(origin)
        this.fire.emitRate = 112 + 80 * progress
        this.embers.emitRate = 40 + 84 * progress
        if (this.fire.isStarted()) return
        this.fire.start()
        this.smoke.start()
        this.embers.start()
    }

    launch(origin: Vector3, target: Vector3, duration: number, direction: Vector3) {
        this.charge(origin)
        this.impactProgress = Math.min(0.38, IMPACT_TRAVEL_MS / duration)
        this.fire.minSize = 0.20
        this.fire.maxSize = 0.34
        this.fire.minScaleY = 1.25
        this.fire.maxScaleY = 1.85
        this.fire.startDirectionFunction = (_matrix, direction, particle) => {
            const speed = this.reach * BREATH_REACH_SCALE * (0.48 + Math.random() * 0.87) / particle.lifeTime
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
        this.embers.startDirectionFunction = (_matrix, direction) => {
            this.emitDirection(direction, 1.2 + Math.random() * 1.2, 0.58, 0.9)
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
        this.embers.emitRate = 108 * fade
        const smokeFade = Math.max(0, Math.min(1, (0.79 - progress) / 0.60))
        this.smoke.emitRate = 72 * smokeFade

        if (!this.impactFlames && progress >= this.impactProgress) this.splash(target)
    }

    private splash(target: Vector3) {
        const particles = this.impactFlames = createFlameParticles(this.scene, 'monsterBreathImpact', IMPACT_FLAMES)
        const burstOrigin = target.clone()
        particles.emitter = burstOrigin
        particles.minEmitBox.set(-0.075, -0.035, -0.075)
        particles.maxEmitBox.set(0.075, 0.06, 0.075)
        particles.minLifeTime = 0.17
        particles.maxLifeTime = 0.35
        particles.minScaleY = 1.1
        particles.maxScaleY = 1.65
        particles.gravity.y = 0.7
        particles.startDirectionFunction = (_matrix, direction) => {
            const angle = Math.random() * Math.PI * 2
            const speed = 0.9 + Math.random() * 1.4
            direction.set(Math.cos(angle) * speed, 0.2 + Math.random() * 1.15, Math.sin(angle) * speed)
        }
        particles.addDragGradient(0, 0)
        particles.addDragGradient(1, 0.08)
        particles.addSizeGradient(0, 0.16, 0.26)
        particles.addSizeGradient(0.25, 0.25, 0.38)
        particles.addSizeGradient(1, 0.16, 0.24)
        particles.addColorGradient(0, new Color4(1, 0.85, 0.53, 0.9))
        particles.addColorGradient(0.34, new Color4(1, 0.59, 0.27, 0.76))
        particles.addColorGradient(1, new Color4(0.75, 0.23, 0.07, 0))
        particles.emitRate = 0
        particles.manualEmitCount = IMPACT_FLAMES
        particles.start()

        const embers = this.impactEmbers = createEmbers(this.scene, 'monsterBreathImpactEmbers', IMPACT_EMBERS)
        embers.emitter = burstOrigin
        embers.minEmitBox.set(-0.105, -0.06, -0.105)
        embers.maxEmitBox.set(0.105, 0.085, 0.105)
        embers.minLifeTime = 0.24
        embers.maxLifeTime = 0.49
        embers.gravity.y = -4.8
        embers.startDirectionFunction = (_matrix, direction) => {
            const angle = Math.random() * Math.PI * 2
            const speed = 1.3 + Math.random() * 2.45
            direction.set(Math.cos(angle) * speed, 0.25 + Math.random() * 2.2, Math.sin(angle) * speed)
        }
        embers.addSizeGradient(0, 0.16, 0.31)
        embers.addSizeGradient(1, 0.035, 0.075)
        embers.emitRate = 0
        embers.manualEmitCount = IMPACT_EMBERS
        embers.start()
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
        this.embers.stop()
    }

    dispose() {
        this.fire.dispose(false)
        this.smoke.dispose(false)
        this.embers.dispose(false)
        this.impactFlames?.dispose(false)
        this.impactEmbers?.dispose(false)
    }
}
