import { Color3, Color4, Constants, Mesh, MeshBuilder, ParticleSystem, Scene, StandardMaterial, Texture, TransformNode, Vector3 } from '@babylonjs/core'
import { CharacterEffect, EffectTarget, MonsterEffect } from '@/babylon/gfx/characterEffect'
import { trackSpellGlowMesh, untrackSpellGlowMesh } from '@/babylon/gfx/spellGlowLayer'
import { Renderer } from '@/babylon/scene/renderer'

const POWER_STRIKE_FLASH_MS = 190
const powerStrikeFlashMaterials = new WeakMap<Scene, StandardMaterial>()

function createPowerStrikeFlash(scene: Scene, position: Vector3) {
    let material = powerStrikeFlashMaterials.get(scene)
    if (!material) {
        material = new StandardMaterial('powerStrikeFlash', scene)
        material.disableLighting = true
        material.disableDepthWrite = true
        material.backFaceCulling = false
        material.diffuseColor = Color3.Black()
        material.specularColor = Color3.Black()
        material.emissiveColor.set(1, 0.79, 0.46)
        material.alphaMode = Constants.ALPHA_ADD
        material.opacityTexture = new Texture('images/gfx/flare.png', scene)
        material.opacityTexture.getAlphaFromRGB = true
        powerStrikeFlashMaterials.set(scene, material)
    }
    const flash = MeshBuilder.CreatePlane('powerStrikeImpactFlash', {width: 2.6, height: 1.8}, scene)
    flash.position.copyFrom(position)
    flash.billboardMode = Mesh.BILLBOARDMODE_ALL
    flash.isPickable = false
    flash.material = material
    flash.scaling.setAll(0.62)
    trackSpellGlowMesh(flash)
    return flash
}

export class HitSparkEffect implements CharacterEffect, MonsterEffect {
    target: EffectTarget
    positionOffset: Vector3 = Vector3.Zero()

    private readonly direction: Vector3
    private startTime: number = 0
    private particleSystem: ParticleSystem | null = null
    private flash: Mesh | null = null

    constructor(target: EffectTarget, attackerPosition: Vector3, private readonly style: 'sparks' | 'silverSmoke' = 'sparks',
                private readonly powerStrike: boolean = false) {
        this.target = target
        this.direction = target.pos.subtract(attackerPosition)
        this.direction.y = 0
        if (this.direction.lengthSquared() < 0.001) {
            this.direction.set(1, 0, 0)
        } else {
            this.direction.normalize()
        }
    }

    onStart(actualTime: number): void {
        this.startTime = actualTime
        if (!this.target.isEffectVisible(true) || !Renderer.scene) {
            return
        }

        const impactPosition = this.target.pos.clone()
        impactPosition.y += this.target.getModelHeight() * 0.45

        const smoke = this.style === 'silverSmoke'
        const count = smoke ? (this.powerStrike ? 21 : 16) : (this.powerStrike ? 38 : 24)
        const particles = new ParticleSystem(`hitSparks_${this.target.id}_${actualTime}`, count, Renderer.scene)
        particles.manualEmitCount = count
        particles.particleTexture = new Texture(smoke ? 'images/gfx/dust.png' : 'images/gfx/flare.png', Renderer.scene)
        particles.emitter = impactPosition
        particles.minEmitBox = new Vector3(-0.12, -0.18, -0.12)
        particles.maxEmitBox = new Vector3(0.12, 0.18, 0.12)
        particles.updateSpeed = 0.02
        if (smoke) {
            const smokeSpeedMultiplier = this.powerStrike ? 1.3 : 1
            particles.direction1 = new Vector3(this.direction.x - 0.65, -0.3, this.direction.z - 0.65)
            particles.direction2 = new Vector3(this.direction.x + 0.65, 0.25, this.direction.z + 0.65)
            particles.minEmitPower = 1.4 * smokeSpeedMultiplier
            particles.maxEmitPower = 2.1 * smokeSpeedMultiplier
            particles.minLifeTime = 0.5
            particles.maxLifeTime = 0.8125
            particles.minSize = 0.528
            particles.maxSize = 0.858
            particles.blendMode = ParticleSystem.BLENDMODE_STANDARD
            particles.addVelocityGradient(0, 1)
            particles.addVelocityGradient(0.5, 0.55)
            particles.addVelocityGradient(1, 0.15)
            particles.minInitialRotation = 0
            particles.maxInitialRotation = Math.PI * 2
            particles.minAngularSpeed = -2
            particles.maxAngularSpeed = 2
            particles.addColorGradient(0, new Color4(0.3775, 0.3675, 0.4125, 0.4))
            particles.addColorGradient(0.35, new Color4(0.4775, 0.4675, 0.5175, 0.3))
            particles.addColorGradient(0.75, new Color4(0.6125, 0.6025, 0.6575, 0.16))
            particles.addColorGradient(1, new Color4(0.6725, 0.6625, 0.7175, 0))
        } else {
            // Start on the struck side so the model doesn't hide the initial burst.
            this.direction.scaleAndAddToRef(-Math.max(0.38, this.target.getBoxSize() * 0.5), impactPosition)
            particles.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED
            particles.blendMode = ParticleSystem.BLENDMODE_ADD
            particles.gravity.y = this.powerStrike ? -5 : -8
            particles.minEmitPower = 2.8
            particles.maxEmitPower = this.powerStrike ? 5.2 : 4.5
            particles.minLifeTime = 0.24
            particles.maxLifeTime = this.powerStrike ? 0.46 : 0.4
            particles.minScaleY = this.powerStrike ? 1.8 : 1.3
            particles.maxScaleY = this.powerStrike ? 3.3 : 2.8
            if (this.powerStrike) {
                this.flash = createPowerStrikeFlash(Renderer.scene, impactPosition)
                particles.direction1.set(-1, -0.55, -1)
                particles.direction2.set(1, 1.3, 1)
                particles.addSizeGradient(0, 0.09, 0.22)
                particles.addColorGradient(0, new Color4(1, 0.95, 0.65, 0.9))
                particles.addColorGradient(0.45, new Color4(1, 0.45, 0.1, 0.6))
            } else {
                const x = -this.direction.x * 0.35
                const z = -this.direction.z * 0.35
                particles.direction1.set(x - 0.85, -0.55, z - 0.85)
                particles.direction2.set(x + 0.85, 1.1, z + 0.85)
                particles.addSizeGradient(0, 0.1, 0.19)
                particles.addSizeGradient(0.5, 0.07, 0.13)
                particles.addColorGradient(0, new Color4(1, 1, 0.85, 1))
                particles.addColorGradient(0.3, new Color4(1, 0.76, 0.26, 0.95))
                particles.addColorGradient(0.7, new Color4(1, 0.32, 0.04, 0.65))
            }
            particles.addSizeGradient(1, 0.02)
            particles.addColorGradient(1, new Color4(0.35, 0.05, 0.01, 0))
        }
        particles.disposeOnStop = true
        particles.onDisposeObservable.addOnce(() => {
            if (this.particleSystem === particles) {
                this.particleSystem = null
            }
        })
        particles.start()

        this.particleSystem = particles
    }

    onUpdate(actualTime: number): void {
        if (!this.flash) return
        const progress = Math.min(1, (actualTime - this.startTime) / POWER_STRIKE_FLASH_MS)
        if (progress >= 1) {
            this.disposeFlash()
            return
        }
        this.flash.scaling.setAll(0.62 + 0.7 * progress)
        this.flash.visibility = (1 - progress) ** 2
    }

    private disposeFlash() {
        if (!this.flash) return
        untrackSpellGlowMesh(this.flash)
        this.flash.dispose()
        this.flash = null
    }

    onEnd(): void {
        this.disposeFlash()
        if (this.powerStrike && this.style === 'sparks') {
            this.particleSystem?.dispose()
            return
        }
        this.particleSystem?.stop()
    }

    isFinished(actualTime: number): boolean {
        return this.startTime > 0 && actualTime - this.startTime >= (this.style === 'silverSmoke' ? 950 : this.powerStrike ? 550 : 450)
    }
}

export class PreciseShotSparkFountainEffect implements CharacterEffect, MonsterEffect {
    target: EffectTarget
    positionOffset: Vector3 = Vector3.Zero()

    private startTime: number = 0
    private particleSystem: ParticleSystem | null = null
    private emitter: TransformNode | null = null

    constructor(target: EffectTarget) {
        this.target = target
    }

    onStart(actualTime: number): void {
        this.startTime = actualTime
        if (!this.target.isEffectVisible(true) || !Renderer.scene) {
            return
        }

        const emitter = new TransformNode(`preciseShotSparkFountainEmitter_${this.target.id}_${actualTime}`, Renderer.scene)
        emitter.position.copyFrom(this.target.pos)
        emitter.position.y += this.target.getModelHeight() * 0.45

        const particles = new ParticleSystem(`preciseShotSparkFountain_${this.target.id}_${actualTime}`, 32, Renderer.scene)
        particles.particleTexture = new Texture('images/gfx/flare-star.png', Renderer.scene)
        particles.emitter = emitter
        particles.minEmitBox = new Vector3(-0.08, -0.08, -0.08)
        particles.maxEmitBox = new Vector3(0.08, 0.08, 0.08)
        particles.direction1 = new Vector3(-0.55, 1, -0.55)
        particles.direction2 = new Vector3(0.55, 1.35, 0.55)
        particles.minEmitPower = 2.8
        particles.maxEmitPower = 4.2
        particles.minLifeTime = 0.75
        particles.maxLifeTime = 1.15
        particles.minSize = 0.075
        particles.maxSize = 0.16
        particles.gravity = new Vector3(0, -8, 0)
        particles.updateSpeed = 0.02
        particles.blendMode = ParticleSystem.BLENDMODE_ONEONE
        particles.addColorGradient(0, new Color4(1, 1, 0.78, 1))
        particles.addColorGradient(0.45, new Color4(1, 0.58, 0.12, 0.8))
        particles.addColorGradient(0.8, new Color4(0.9, 0.2, 0.03, 0.45))
        particles.addColorGradient(1, new Color4(0.25, 0.02, 0.01, 0))
        particles.manualEmitCount = 28
        particles.disposeOnStop = true
        particles.onDisposeObservable.addOnce(() => {
            emitter.dispose()
            if (this.particleSystem === particles) {
                this.particleSystem = null
                this.emitter = null
            }
        })
        particles.start()

        this.emitter = emitter
        this.particleSystem = particles
    }

    onUpdate(): void {
    }

    onEnd(): void {
        this.particleSystem?.stop()
        if (!this.particleSystem) {
            this.emitter?.dispose()
            this.emitter = null
        }
    }

    isFinished(actualTime: number): boolean {
        return this.startTime > 0 && actualTime - this.startTime >= 1250
    }
}
