import { Color3, Constants, Mesh, MeshBuilder, ParticleSystem, Scene, StandardMaterial, Texture, Vector3 } from '@babylonjs/core'
import { AnchoredEffect, type EffectTarget } from '@/babylon/gfx/characterEffect'
import { createElementalLayer } from '@/babylon/gfx/elementalWeaponParticles'
import type { FireEffectDetail } from '@/babylon/gfx/burningFlamesCharge'
import { Renderer } from '@/babylon/scene/renderer'
import { createImpactFlash } from '@/babylon/scene/lighting/impactLighting'
import { Settings } from '@/settings/settings'

const TAU = Math.PI * 2
const embersTint = new Color3(1, .31, .06)
const ignitionTint = new Color3(1, .49, .15)

export class BurningEffect extends AnchoredEffect {
    lightIntensity = 0
    private readonly center = Vector3.Zero()
    private flames?: ParticleSystem
    private embers?: ParticleSystem
    private smoke?: ParticleSystem
    private contact?: Mesh
    private contactMaterial?: StandardMaterial
    private flash?: ReturnType<typeof createImpactFlash>
    private startedAt = 0
    private radius = .32
    private height = 1.6
    private phase = 0

    constructor(target: EffectTarget, private readonly scene = Renderer.scene,
                private readonly detail: FireEffectDetail = Settings.isDetalLevelLow() ? 'LOW' : Settings.isDetalLevelHigh() ? 'HIGH' : 'MEDIUM',
                private readonly speed = 1) {
        super(target)
    }

    isFinished(): boolean {
        return false
    }

    dispose() {
        this.disposeEffect()
    }

    protected ensureEffect(time: number) {
        if (this.flames || !this.scene || !this.target.isEffectVisible()) return
        this.center.copyFrom(this.target.pos)
        this.radius = Math.max(.22, this.target.getBoxSize() * .49)
        this.height = this.target.getModelHeight()
        this.startedAt = time
        this.flash = createImpactFlash(this.scene, this.center.add(new Vector3(0, this.height * .44, 0)), .76, ignitionTint)
        const size = Math.min(1.7, Math.max(.75, Math.sqrt(this.height / 1.6)))
        this.flames = createElementalLayer(this.scene, 'statusBurningFlames', 'flame', this.center, this.detail === 'LOW' ? 45 : 96)
        this.flames.minLifeTime = .26
        this.flames.maxLifeTime = .52
        this.flames.minSize = .26 * size
        this.flames.maxSize = .54 * size
        this.flames.minScaleY = 1.55
        this.flames.maxScaleY = 2.45
        this.flames.minEmitPower = .67
        this.flames.maxEmitPower = 1.14
        this.flames.gravity.y = .84
        this.placeAroundTarget(this.flames, .05, .49, .85, .19, 1.04)

        this.embers = createElementalLayer(this.scene, 'statusBurningEmbers', 'ember', this.center, this.detail === 'LOW' ? 32 : 82)
        this.embers.minLifeTime = .37
        this.embers.maxLifeTime = .76
        this.embers.minSize = .045 * size
        this.embers.maxSize = .14 * size
        this.embers.gravity.y = -.60
        this.placeAroundTarget(this.embers, .09, .66, .90, .60, 1.72)

        if (this.detail !== 'LOW') {
            this.smoke = createElementalLayer(this.scene, 'statusBurningSmoke', 'smoke', this.center, this.detail === 'HIGH' ? 32 : 18)
            this.smoke.minLifeTime = .68
            this.smoke.maxLifeTime = 1.12
            this.smoke.minSize = .37 * size
            this.smoke.maxSize = .69 * size
            this.smoke.minEmitPower = .38
            this.smoke.maxEmitPower = .82
            this.placeAroundTarget(this.smoke, .48, .77, .60, .46, .75)
            this.createContactGlow(this.scene)
        }

        for (const layer of [this.flames, this.embers, this.smoke]) {
            if (!layer) continue
            layer.updateSpeed *= this.speed
            layer.start()
        }
        this.afterEffectUpdate(time)
    }

    protected afterEffectUpdate(time: number) {
        if (!this.flames || !this.embers) return
        this.center.copyFrom(this.target.pos)
        const age = Math.max(0, time - this.startedAt) * this.speed / 1000
        this.flash?.update(age * 1000)
        if (this.flash && age > .15) {
            this.flash.dispose()
            this.flash = undefined
        }
        const ignition = Math.max(0, 1 - age / .48) ** 2
        const flicker = .93 + .14 * Math.sin(age * 20) + .075 * Math.sin(age * 47 + .4)
        this.lightIntensity = .5 + .5 * flicker
        const quality = this.detail === 'LOW' ? .61 : this.detail === 'HIGH' ? 1 : .85
        const body = Math.min(1.7, .82 + this.radius * .46)
        this.phase = age * 3.2
        this.flames.emitRate = (68 * flicker + 130 * ignition) * quality * body
        this.embers.emitRate = (31 + 95 * ignition) * quality * body
        if (this.smoke) this.smoke.emitRate = (this.detail === 'HIGH' ? 17 : 10) * body
        this.contact?.position.copyFrom(this.center).addInPlaceFromFloats(0, .04, 0)
        if (this.contactMaterial) this.contactMaterial.alpha = .19 * flicker + .24 * ignition
    }

    private placeAroundTarget(particles: ParticleSystem, low: number, high: number, spread: number, drift: number, lift: number) {
        particles.startPositionFunction = (_emitter, position) => {
            const column = Math.floor(Math.random() * 5)
            const angle = this.phase + TAU * column / 5 + (Math.random() - .5) * .75
            const height = low + (high - low) * Math.random() ** 1.8
            const radius = this.radius * spread * (.62 + .4 * Math.random())
            position.copyFrom(this.center).addInPlaceFromFloats(Math.cos(angle) * radius, height * this.height, Math.sin(angle) * radius)
        }
        particles.startDirectionFunction = (_emitter, direction, particle) => {
            const x = (particle.position.x - this.center.x) / this.radius
            const z = (particle.position.z - this.center.z) / this.radius
            direction.set((x - z * .7 + Math.random() - .5) * drift,
                (.48 + Math.random() * .52) * lift, (z + x * .7 + Math.random() - .5) * drift)
        }
    }

    private createContactGlow(scene: Scene) {
        this.contact = MeshBuilder.CreateGround('statusBurningContact', {width: this.radius * 5, height: this.radius * 5}, scene)
        this.contact.isPickable = false
        this.contactMaterial = new StandardMaterial('statusBurningContact', scene)
        this.contactMaterial.disableLighting = true
        this.contactMaterial.disableDepthWrite = true
        this.contactMaterial.alphaMode = Constants.ALPHA_ADD
        this.contactMaterial.diffuseTexture = new Texture('/images/gfx/flare.png', scene)
        this.contactMaterial.diffuseTexture.hasAlpha = true
        this.contactMaterial.useAlphaFromDiffuseTexture = true
        this.contactMaterial.emissiveColor = embersTint
        this.contact.material = this.contactMaterial
    }

    protected disposeParticleSystems() {
        this.lightIntensity = 0
        this.flames?.dispose()
        this.embers?.dispose()
        this.smoke?.dispose()
        this.contact?.dispose()
        this.contactMaterial?.dispose(false, true)
        this.flash?.dispose()
        this.flash = undefined
        this.flames = this.embers = this.smoke = undefined
        this.contact = this.contactMaterial = undefined
    }

    protected stopParticleSystems() {
        this.lightIntensity = 0
        this.flames?.stop()
        this.embers?.stop()
        this.smoke?.stop()
        this.contact?.setEnabled(false)
        this.flash?.dispose()
        this.flash = undefined
    }

    protected getParticleFadeOutMs(): number {
        return 1250 / this.speed
    }
}
