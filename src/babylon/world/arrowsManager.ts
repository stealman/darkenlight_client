import {
    Color4,
    Mesh,
    MeshBuilder,
    InstancedMesh,
    ParticleSystem,
    StandardMaterial,
    Color3,
    Texture,
    Vector3,
    TransformNode,
    Quaternion,
} from '@babylonjs/core'
import { WeaponSwingTrail } from '@/babylon/gfx/weaponSwingTrail'
import { trackSpellGlowMesh, untrackSpellGlowMesh } from '@/babylon/gfx/spellGlowLayer'
import { Renderer } from '@/babylon/scene/renderer'
import type { Attackable } from '@/GameManager'
import { Materials } from '@/babylon/materials'
import { Settings } from '@/settings/settings'
import { ElementalWeaponAura } from '@/babylon/gfx/elementalWeaponParticles'
import { WeaponAura } from '@/babylon/gfx/weaponAura'
import { enchantmentStrength, elementalEffectStrength } from '@/babylon/gfx/enchantmentEffectStrength'
import { BOW_LIGHTNING_NOCK_PROGRESS, BOW_LIGHTNING_RELEASE_PROGRESS, WeaponLightningAura, weaponElementalCharge } from '@/babylon/gfx/weaponLightningEffect'
import type { WeaponEffect } from '@/data/items/weaponEffect'

type ArrowSource = Pick<Attackable, 'pos'>
type ArrowTarget = Pick<Attackable, 'pos' | 'getModelHeight'>

type ParticleGradient = {
    step: number,
    color: Color4,
}

type ArrowParticleConfig = {
    name: string,
    capacity: number,
    texturePath: string,
    blendMode: number,
    minEmitBox: Vector3,
    maxEmitBox: Vector3,
    minLifeTime: number,
    maxLifeTime: number,
    emitRate: number,
    direction1: Vector3,
    direction2: Vector3,
    minEmitPower: number,
    maxEmitPower: number,
    minSize: number,
    maxSize: number,
    gravity: Vector3,
    updateSpeed: number,
    gradients: ParticleGradient[],
    minAngularSpeed?: number,
    maxAngularSpeed?: number,
}

type ArrowEffectConfig = {
    main: ArrowParticleConfig,
    smoke?: ArrowParticleConfig,
}

function scaleArrowParticleConfig(config: ArrowParticleConfig, powerMultiplier: number): ArrowParticleConfig {
    return {
        ...config,
        emitRate: config.emitRate * powerMultiplier,
        minSize: config.minSize * powerMultiplier,
        maxSize: config.maxSize * powerMultiplier,
    }
}

function createArrowEffectConfig(baseConfig: ArrowEffectConfig, power: number): ArrowEffectConfig {
    const powerMultiplier = 1 + (power * 0.1)

    return {
        main: scaleArrowParticleConfig(baseConfig.main, powerMultiplier),
        smoke: baseConfig.smoke ? scaleArrowParticleConfig(baseConfig.smoke, powerMultiplier) : undefined,
    }
}

const defaultFireArrowEffect: ArrowEffectConfig = {
    main: {
        name: 'arrowFire',
        capacity: 100,
        texturePath: 'images/gfx/flare.png',
        blendMode: ParticleSystem.BLENDMODE_ONEONE,
        minEmitBox: new Vector3(-0.1, -0.25, -0.1),
        maxEmitBox: new Vector3(0.1, 0.25, 0.1),
        minLifeTime: 0.05,
        maxLifeTime: 0.1,
        emitRate: 500,
        direction1: new Vector3(-0.03, 0.9, -0.03),
        direction2: new Vector3(0.03, 1.3, 0.03),
        minEmitPower: 0.2,
        maxEmitPower: 0.35,
        minSize: 0.15,
        maxSize: 0.2,
        gravity: new Vector3(0, 0.8, 0),
        updateSpeed: 0.012,
        gradients: [
            { step: 0, color: new Color4(1, 0.85, 0.55, 0.9) },
            { step: 0.4, color: new Color4(1, 0.45, 0.1, 0.75) },
            { step: 0.85, color: new Color4(0.15, 0.05, 0.01, 0.15) },
            { step: 1, color: new Color4(0.15, 0.05, 0.01, 0) },
        ],
    },
    smoke: {
        name: 'arrowSmoke',
        capacity: 60,
        texturePath: 'images/gfx/dust.png',
        blendMode: ParticleSystem.BLENDMODE_STANDARD,
        minEmitBox: new Vector3(-0.03, -0.12, -0.03),
        maxEmitBox: new Vector3(0.03, 0.12, 0.03),
        minLifeTime: 2,
        maxLifeTime: 3,
        emitRate: 55,
        direction1: new Vector3(-0.35, -0.08, -0.35),
        direction2: new Vector3(0.35, 0.28, 0.35),
        minEmitPower: 2,
        maxEmitPower: 3,
        minSize: 0.6,
        maxSize: 0.8,
        gravity: new Vector3(0, 0.04, 0),
        updateSpeed: 0.01,
        minAngularSpeed: -0.3,
        maxAngularSpeed: 0.3,
        gradients: [
            { step: 0, color: new Color4(0.55, 0.55, 0.55, 0) },
            { step: 0.1, color: new Color4(0.68, 0.68, 0.68, 0.18) },
            { step: 0.65, color: new Color4(0.62, 0.62, 0.62, 0.12) },
            { step: 1, color: new Color4(0.5, 0.5, 0.5, 0) },
        ],
    },
}

const defaultFrostArrowEffect: ArrowEffectConfig = {
    main: {
        name: 'arrowFrost',
        capacity: 100,
        texturePath: 'images/gfx/flare.png',
        blendMode: ParticleSystem.BLENDMODE_ONEONE,
        minEmitBox: new Vector3(-0.025, -0.22, -0.025),
        maxEmitBox: new Vector3(0.025, 0.22, 0.025),
        minLifeTime: 0.06,
        maxLifeTime: 0.12,
        emitRate: 420,
        direction1: new Vector3(-0.025, 0.75, -0.025),
        direction2: new Vector3(0.025, 1.1, 0.025),
        minEmitPower: 0.16,
        maxEmitPower: 0.3,
        minSize: 0.15,
        maxSize: 0.2,
        gravity: new Vector3(0, 0.45, 0),
        updateSpeed: 0.012,
        gradients: [
            { step: 0, color: new Color4(0.75, 1, 1, 0.95) },
            { step: 0.35, color: new Color4(0.3, 0.95, 1, 0.8) },
            { step: 0.75, color: new Color4(0.08, 0.45, 0.7, 0.2) },
            { step: 1, color: new Color4(0.05, 0.18, 0.28, 0) },
        ],
    },
    smoke: {
        name: 'arrowFrostSmoke',
        capacity: 60,
        texturePath: 'images/gfx/dust.png',
        blendMode: ParticleSystem.BLENDMODE_STANDARD,
        minEmitBox: new Vector3(-0.03, -0.12, -0.03),
        maxEmitBox: new Vector3(0.03, 0.12, 0.03),
        minLifeTime: 2,
        maxLifeTime: 3,
        emitRate: 45,
        direction1: new Vector3(-0.3, -0.06, -0.3),
        direction2: new Vector3(0.3, 0.24, 0.3),
        minEmitPower: 0.4,
        maxEmitPower: 0.5,
        minSize: 0.55,
        maxSize: 0.75,
        gravity: new Vector3(0, 0.03, 0),
        updateSpeed: 0.02,
        minAngularSpeed: -0.25,
        maxAngularSpeed: 0.25,
        gradients: [
            { step: 0, color: new Color4(0.7, 0.82, 0.9, 0) },
            { step: 0.12, color: new Color4(0.78, 0.9, 1, 0.16) },
            { step: 0.65, color: new Color4(0.62, 0.74, 0.86, 0.1) },
            { step: 1, color: new Color4(0.52, 0.62, 0.72, 0) },
        ],
    },
}

function resolveArrowEffectConfig(effect: string | null | undefined): ArrowEffectConfig | null {
    if (!effect) {
        return null
    }

    const pwr = parseInt(effect.split(':')[1]) || 1
    if (effect.startsWith('FRA')) {
        return createArrowEffectConfig(defaultFrostArrowEffect, pwr)
    }

    return createArrowEffectConfig(defaultFireArrowEffect, pwr)
}

export const ArrowsManager = {
    arrows: new Array<Arrow>(),
    mesh: null as Mesh | null,
    preciseShotTip: null as Mesh | null,
    preciseShotSparks: new Set<ParticleSystem>(),

    initialize () {
        this.clear()
        this.mesh = MeshBuilder.CreateBox("box", { width: 0.1, height: 1.5, depth: 0.1 }, Renderer.scene)
        this.mesh.isVisible = false
        this.mesh.rotationQuaternion = Quaternion.Identity()

        const mat = new StandardMaterial("arrowMat", Renderer.scene)
        mat.diffuseColor = new Color3(0.4, 0.29, 0.13)
        mat.emissiveColor = new Color3(0.1, 0.1, 0.1)
        mat.alpha = 0.5

        this.mesh.material = mat

        const tip = MeshBuilder.CreateCylinder('preciseShotTip', {
            height: 0.62, diameterTop: 0, diameterBottom: 0.38, tessellation: 4,
        }, Renderer.scene)
        const tipMaterial = new StandardMaterial('preciseShotTipMat', Renderer.scene)
        tipMaterial.disableLighting = true
        tipMaterial.emissiveColor = new Color3(1, 0.87, 0.59)
        tipMaterial.specularColor = Color3.Black()
        tip.material = tipMaterial
        tip.isPickable = false
        tip.setEnabled(false)
        this.preciseShotTip = tip
    },

    addArrow(attacker: Attackable, target: Attackable, flyStartTime: number, effect: string | null | undefined,
             preciseShot = false, impactTime?: number, weaponEffect?: WeaponEffect): Arrow {
        const arrow = new Arrow(attacker, target, flyStartTime, effect, preciseShot, impactTime, weaponEffect)
        this.arrows.push(arrow)
        return arrow
    },

    clear() {
        for (const arrow of this.arrows) arrow.dispose()
        this.arrows.length = 0
        for (const sparks of this.preciseShotSparks) sparks.dispose()
    },

    onFrame(timeRate: number, time: number) {
        let activeCount = 0
        for (const arrow of this.arrows) {
            arrow.onFrame(time, timeRate)
            if (!arrow.disposed) this.arrows[activeCount++] = arrow
        }
        this.arrows.length = activeCount
    },
}

export class Arrow {
    static readonly SPEED = 22
    static readonly FIRE_EFFECT_LEAD_TIME_MS = 100
    static readonly PRECISE_SHOT_SPEED_MULTIPLIER = 1.25
    static readonly PRECISE_SHOT_ARC_HEIGHT_MULTIPLIER = 0.5

    attacker: ArrowSource
    target: ArrowTarget
    creationTime: number
    flyStartTime: number
    handNode: TransformNode
    private useWorldHandScale = false

    meshInstance: InstancedMesh | null = null
    trail: WeaponSwingTrail | null = null
    private readonly trailTail = Vector3.Zero()
    effectTip: TransformNode | null = null
    fireParticles: ParticleSystem | null = null
    smokeParticles: ParticleSystem | null = null
    private aura?: WeaponAura
    private elementalAura?: ElementalWeaponAura
    private elementalEmitter?: Vector3
    private elementalBase?: Vector3
    private lightning?: WeaponLightningAura
    private preciseShotTip: Mesh | null = null
    fireEffectStarted = false
    pendingEffectSystems = 0
    disposed = false
    effectConfig: ArrowEffectConfig | null = null

    // flight state
    startedFlying = false
    startPos = Vector3.Zero()
    currentPos = Vector3.Zero()

    heightOffset = Vector3.Zero()

    arcHeight = 1
    flightTime = 0
    flightDuration = 0
    startPosFixed = Vector3.Zero()
    endPosFixed = Vector3.Zero()
    lastPos = Vector3.Zero()
    private readonly flightDirection = Vector3.Zero()
    hasEffect = false
    preciseShot: boolean

    constructor(attacker: ArrowSource, target: ArrowTarget, flyStartTime: number, effect: string | null | undefined,
                preciseShot: boolean, private readonly impactTime?: number, private readonly weaponEffect?: WeaponEffect) {
        this.attacker = attacker
        this.target = target
        this.preciseShot = preciseShot
        this.creationTime = Date.now()
        this.flyStartTime = flyStartTime
        this.effectConfig = resolveArrowEffectConfig(effect)
        this.hasEffect = this.effectConfig != null
        this.heightOffset.y = (0.3 + Math.random() * 0.4) * target.getModelHeight()

        if (ArrowsManager.mesh) {
            this.meshInstance = ArrowsManager.mesh.createInstance("arrowInstance")
            this.meshInstance!.isVisible = true
            this.meshInstance!.position = Vector3.Zero()

            if (this.hasEffect) {
                this.createArrowEffect()
            }
        }

        // Arc height by distance
        const dist = Vector3.Distance(this.attacker.pos, this.target.pos)
        this.arcHeight = Math.min(2, Math.max(0.2, dist / 12))
    }

    assignHandNode(handNode: TransformNode, scale = 1, scaleSpace: 'local' | 'world' = 'local', nockedLengthScale?: number) {
        this.handNode = handNode
        this.useWorldHandScale = scaleSpace === 'world'
        if (!this.meshInstance) return
        if (this.useWorldHandScale) {
            this.meshInstance.parent = null
            this.meshInstance.scaling.set(scale, nockedLengthScale ?? scale, scale)
            this.nockOffset = nockedLengthScale ? 0.75 * nockedLengthScale : 0
            this.updateWorldHandPose()
        } else {
            this.meshInstance.parent = handNode
            this.meshInstance.scaling.scaleInPlace(scale)
        }
    }

    private nockOffset = 0

    private updateWorldHandPose() {
        if (!this.useWorldHandScale || !this.meshInstance) return
        // Follow the hand without inheriting the animated rig's scale.
        const rotation = this.meshInstance.rotationQuaternion!
        this.handNode.computeWorldMatrix(true).decompose(undefined, rotation, this.meshInstance.position)
        rotation.normalize()
        // The shaft is centered on its origin. Keep its tail at the drawing fingers.
        if (this.nockOffset) {
            this.flightDirection.set(0, this.nockOffset, 0).rotateByQuaternionToRef(rotation, this.flightDirection)
            this.meshInstance.position.addInPlace(this.flightDirection)
        }
    }

    startFlying() {
        if (!this.meshInstance) return

        // Sample the hand before detaching the arrow.
        this.updateWorldHandPose()
        this.meshInstance.computeWorldMatrix(true)
        this.startPos = this.meshInstance.getAbsolutePosition().clone()
        this.currentPos = this.startPos.clone()

        // A mirrored hand can leave the shaft pointing backwards after detaching.
        this.meshInstance.setParent(null, true)
        this.meshInstance.scaling.y = Math.abs(this.meshInstance.scaling.y)
        this.currentPos.copyFrom(this.meshInstance.position)
        this.startedFlying = true

        const end = this.target?.pos.add(this.heightOffset)
        if (end) {
            this.startPosFixed = this.currentPos.clone()
            this.endPosFixed = end.clone()

            const dist = Vector3.Distance(this.startPosFixed, this.endPosFixed)
            const flightSpeed = this.preciseShot ? Arrow.SPEED * Arrow.PRECISE_SHOT_SPEED_MULTIPLIER : Arrow.SPEED
            this.flightDuration = Math.max(0.001, this.impactTime === undefined
                ? dist / flightSpeed : (this.impactTime - this.flyStartTime) / 1000)
            this.flightTime = 0

            this.lastPos.copyFrom(this.currentPos)

            // Initial tangent of the same parabola used by onFrame, at t = 0.
            this.endPosFixed.subtractToRef(this.startPosFixed, this.flightDirection)
            const arcHeightMultiplier = this.preciseShot ? Arrow.PRECISE_SHOT_ARC_HEIGHT_MULTIPLIER : 1
            this.flightDirection.y += 4 * this.arcHeight * arcHeightMultiplier
            if (this.flightDirection.lengthSquared() > 0.0000001) {
                this.flightDirection.normalize()
                Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, this.flightDirection, this.meshInstance.rotationQuaternion!)
            }
        }

        // Match the original 60 Hz trail lengths independently of frame rate.
        const trailDuration = (this.preciseShot ? 22 : 75) * 1000 / 60
        this.trail = new WeaponSwingTrail(Renderer.scene, 24, trailDuration, 'arrowTrail')
        this.trail.material = this.preciseShot ? Materials.preciseShotArrowTrailMaterial : Materials.arrowTrailMaterial
        this.trail.setEnabled(true)
        this.sampleTrail()
        this.startArrowEffect()
        if (this.preciseShot) {
            trackSpellGlowMesh(this.trail)
            this.startPreciseShotEffect()
        }
    }

    private sampleTrail() {
        const world = this.meshInstance!.computeWorldMatrix(true)
        Vector3.TransformCoordinatesFromFloatsToRef(0, this.preciseShot ? -0.55 : -0.75, 0, world, this.trailTail)
        this.trail!.sampleProjectile(this.flightTime * 1000, this.trailTail, this.flightDirection, this.preciseShot ? 0.32 : 0.24)
    }

    onFrame(time: number, timeRate: number) {
        if (!this.meshInstance || this.disposed) return

        if (!this.startedFlying && time >= this.flyStartTime - Arrow.FIRE_EFFECT_LEAD_TIME_MS) {
            this.startArrowEffect()
        }

        if (!this.startedFlying && time >= this.flyStartTime) {
            this.startFlying()
        } else if (!this.startedFlying) {
            this.updateWorldHandPose()
        }

        if (this.startedFlying) {
            if (!this.target) {
                this.dispose()
                return
            }

            this.flightTime = this.impactTime === undefined
                ? this.flightTime + timeRate : (time - this.flyStartTime) / 1000
            const t = Math.max(0, Math.min(1, this.flightTime / this.flightDuration))

            Vector3.LerpToRef(this.startPosFixed, this.endPosFixed, t, this.currentPos)
            const arc = 4 * t * (1 - t) // max 1 při t=0.5
            const arcHeightMultiplier = this.preciseShot ? Arrow.PRECISE_SHOT_ARC_HEIGHT_MULTIPLIER : 1
            this.currentPos.y += this.arcHeight * arc * arcHeightMultiplier

            this.meshInstance.position.copyFrom(this.currentPos)

            const dir = this.flightDirection
            this.currentPos.subtractToRef(this.lastPos, dir)
            const moved = dir.lengthSquared() > 0.0000001
            if (moved) {
                dir.normalize()
                Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, dir, this.meshInstance.rotationQuaternion!)
            }

            this.lastPos.copyFrom(this.currentPos)

            if (t >= 1) {
                this.dispose()
                return
            }
            if (moved) this.sampleTrail()
        }

        if (this.weaponEffect && Renderer.scene && time >= this.flyStartTime - Arrow.FIRE_EFFECT_LEAD_TIME_MS) {
            const tip = this.elementalEmitter ??= Vector3.Zero()
            const base = this.elementalBase ??= Vector3.Zero()
            const world = this.startedFlying ? this.meshInstance.getWorldMatrix() : this.meshInstance.computeWorldMatrix(true)
            Vector3.TransformCoordinatesFromFloatsToRef(0, 0.7, 0, world, tip)
            Vector3.TransformCoordinatesFromFloatsToRef(0, 0.09, 0, world, base)
            const progress = this.startedFlying
                ? BOW_LIGHTNING_RELEASE_PROGRESS + (1 - BOW_LIGHTNING_RELEASE_PROGRESS) * this.flightTime / this.flightDuration
                : BOW_LIGHTNING_NOCK_PROGRESS + (BOW_LIGHTNING_RELEASE_PROGRESS - BOW_LIGHTNING_NOCK_PROGRESS)
                    * (1 - (this.flyStartTime - time) / Arrow.FIRE_EFFECT_LEAD_TIME_MS)
            const charge = weaponElementalCharge(progress)
            if ('kind' in this.weaponEffect) {
                const aura = this.aura ??= new WeaponAura(Renderer.scene, this.weaponEffect.kind, true)
                aura.update(base, tip, time, enchantmentStrength(this.weaponEffect.ratio), charge)
            } else {
                const {element, percent} = this.weaponEffect
                if (element === 'air') {
                    const lightning = this.lightning ??= new WeaponLightningAura(Renderer.scene, 'arrowLightningCharge')
                    lightning.update(base, tip, time, percent, charge)
                } else {
                    const aura = this.elementalAura ??= new ElementalWeaponAura(Renderer.scene, element, true)
                    aura.update(base, tip, elementalEffectStrength(percent), charge)
                }
            }
        }

        if (this.creationTime < time - 1500) {
            this.dispose()
        }
    }

    dispose() {
        if (this.disposed) return
        this.disposed = true

        this.aura?.dispose()
        this.aura = undefined
        this.elementalAura?.stop()
        this.elementalAura = undefined
        this.lightning?.dispose()
        this.lightning = undefined
        this.releaseArrowEffect()
        if (this.preciseShotTip) {
            untrackSpellGlowMesh(this.preciseShotTip)
            this.preciseShotTip.dispose()
            this.preciseShotTip = null
        }

        if (this.trail) {
            if (this.preciseShot) untrackSpellGlowMesh(this.trail)
            this.trail.dispose()
            this.trail = null
        }

        if (this.meshInstance) {
            this.meshInstance.dispose()
            this.meshInstance = null
        }
    }

    getLightningOrigin() {
        return this.weaponEffect?.element === 'air' ? this.elementalEmitter : undefined
    }

    private createArrowEffect() {
        if (!this.meshInstance || !Renderer.scene || !this.effectConfig || this.fireParticles || this.smokeParticles) return

        this.effectTip = new TransformNode('arrowEffectTip', Renderer.scene)
        this.effectTip.parent = this.meshInstance
        this.effectTip.position.y = 0.7

        this.fireParticles = this.createParticleSystem(this.effectConfig.main)

        if (this.effectConfig.smoke && Settings.isDetalLevelHigh()) {
            this.smokeParticles = this.createParticleSystem(this.effectConfig.smoke)
        }
    }

    private startPreciseShotEffect() {
        const tip = ArrowsManager.preciseShotTip!.clone('preciseShotArrowhead', this.meshInstance)
        tip.position.y = 0.60
        tip.setEnabled(true)
        trackSpellGlowMesh(tip)
        this.preciseShotTip = tip

        const count = Settings.isDetalLevelLow() ? 6 : 12
        const sparks = new ParticleSystem('preciseShotLaunch', count, Renderer.scene)
        sparks.particleTexture = new Texture('images/gfx/flare-rect.png', Renderer.scene)
        sparks.emitter = this.trailTail.clone()
        sparks.minEmitBox.set(-0.06, -0.06, -0.06)
        sparks.maxEmitBox.set(0.06, 0.06, 0.06)
        const recoil = this.flightDirection.scale(-1)
        sparks.direction1.set(recoil.x - 0.55, recoil.y - 0.25, recoil.z - 0.55)
        sparks.direction2.set(recoil.x + 0.55, recoil.y + 0.65, recoil.z + 0.55)
        sparks.minEmitPower = 1.4
        sparks.maxEmitPower = 3
        sparks.minLifeTime = 0.12
        sparks.maxLifeTime = 0.28
        sparks.gravity.y = -4
        sparks.updateSpeed = 0.016
        sparks.blendMode = ParticleSystem.BLENDMODE_ADD
        sparks.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED
        sparks.minScaleY = 1.6
        sparks.maxScaleY = 2.6
        sparks.addSizeGradient(0, 0.08, 0.17)
        sparks.addSizeGradient(1, 0.02)
        sparks.addColorGradient(0, new Color4(1, 0.95, 0.70, 0.95))
        sparks.addColorGradient(0.45, new Color4(1, 0.52, 0.20, 0.60))
        sparks.addColorGradient(1, new Color4(0.65, 0.20, 0.05, 0))
        sparks.manualEmitCount = count
        sparks.disposeOnStop = true
        ArrowsManager.preciseShotSparks.add(sparks)
        sparks.onDisposeObservable.addOnce(() => ArrowsManager.preciseShotSparks.delete(sparks))
        sparks.start()
    }

    private startArrowEffect() {
        if (this.fireEffectStarted) return

        this.fireParticles?.start()
        this.smokeParticles?.start()
        this.fireEffectStarted = true
    }

    private releaseArrowEffect() {
        const detachedEffectTip = this.effectTip
        if (detachedEffectTip) {
            detachedEffectTip.setParent(null, true)
            if (this.fireParticles) {
                this.fireParticles.emitter = detachedEffectTip
            }
            if (this.smokeParticles) {
                this.smokeParticles.emitter = detachedEffectTip
            }
            this.effectTip = null
        }

        const systems = [this.fireParticles, this.smokeParticles].filter((system): system is ParticleSystem => system !== null)
        this.pendingEffectSystems = systems.length
        if (systems.length === 0) detachedEffectTip?.dispose()

        for (const particleSystem of systems) {
            particleSystem.disposeOnStop = true
            particleSystem.onDisposeObservable.addOnce(() => {
                this.pendingEffectSystems -= 1
                if (this.pendingEffectSystems <= 0 && detachedEffectTip && !detachedEffectTip.isDisposed()) {
                    detachedEffectTip.dispose()
                }
            })
            if (particleSystem.isStarted()) {
                particleSystem.stop()
            } else {
                particleSystem.dispose()
            }
        }

        this.fireParticles = null
        this.smokeParticles = null
        this.fireEffectStarted = false
    }

    private createParticleSystem(config: ArrowParticleConfig): ParticleSystem {
        const particleSystem = new ParticleSystem(`${config.name}_${this.creationTime}`, config.capacity, Renderer.scene)
        particleSystem.particleTexture = new Texture(config.texturePath, Renderer.scene)
        particleSystem.emitter = this.effectTip
        particleSystem.minEmitBox = config.minEmitBox
        particleSystem.maxEmitBox = config.maxEmitBox
        particleSystem.minLifeTime = config.minLifeTime
        particleSystem.maxLifeTime = config.maxLifeTime
        particleSystem.emitRate = config.emitRate
        particleSystem.blendMode = config.blendMode
        particleSystem.direction1 = config.direction1
        particleSystem.direction2 = config.direction2
        particleSystem.minEmitPower = config.minEmitPower
        particleSystem.maxEmitPower = config.maxEmitPower
        particleSystem.minSize = config.minSize
        particleSystem.maxSize = config.maxSize
        particleSystem.gravity = config.gravity
        particleSystem.updateSpeed = config.updateSpeed

        if (config.minAngularSpeed != null) {
            particleSystem.minAngularSpeed = config.minAngularSpeed
        }
        if (config.maxAngularSpeed != null) {
            particleSystem.maxAngularSpeed = config.maxAngularSpeed
        }

        for (const gradient of config.gradients) {
            particleSystem.addColorGradient(gradient.step, gradient.color)
        }

        return particleSystem
    }
}
