import { Color4, DynamicTexture, ParticleSystem, type Scene } from '@babylonjs/core'
import { AnchoredEffect, type EffectTarget } from './characterEffect'
import { Renderer } from '@/babylon/scene/renderer'

const selfTextures = new WeakMap<Scene, DynamicTexture>()
const allyTextures = new WeakMap<Scene, DynamicTexture>()
const lifetimeMs = 900

function crossTexture(scene: Scene, self: boolean) {
    const cache = self ? selfTextures : allyTextures
    const existing = cache.get(scene)
    if (existing) return existing

    const texture = new DynamicTexture(self ? 'bandageSelf' : 'bandageAlly', 128, scene, false)
    const ctx = texture.getContext()
    // Bake the halo, dark edge and lit face together so the cross also reads against bright terrain.
    ctx.beginPath()
    ctx.moveTo(54, 32)
    ctx.lineTo(74, 32)
    ctx.lineTo(74, 54)
    ctx.lineTo(96, 54)
    ctx.lineTo(96, 74)
    ctx.lineTo(74, 74)
    ctx.lineTo(74, 96)
    ctx.lineTo(54, 96)
    ctx.lineTo(54, 74)
    ctx.lineTo(32, 74)
    ctx.lineTo(32, 54)
    ctx.lineTo(54, 54)
    ctx.closePath()
    ctx.lineJoin = 'round'
    ctx.shadowColor = self ? '#ed3020b8' : '#2ae978b8'
    ctx.shadowBlur = 20
    ctx.strokeStyle = self ? '#781924' : '#115437'
    ctx.lineWidth = 9
    ctx.stroke()
    const face = ctx.createLinearGradient(54, 32, 74, 96)
    face.addColorStop(0, self ? '#f69e87' : '#9fe5a9')
    face.addColorStop(.28, self ? '#ed6354' : '#68d887')
    face.addColorStop(.52, self ? '#e53933' : '#38cd6c')
    face.addColorStop(1, self ? '#bf142c' : '#10985b')
    ctx.fillStyle = face
    ctx.fill()
    texture.hasAlpha = true
    texture.update()
    cache.set(scene, texture)
    return texture
}

export class BandageEffect extends AnchoredEffect {
    private crosses?: ParticleSystem
    private emitUntil = 0

    constructor(target: EffectTarget, private readonly self: boolean, private readonly duration: number,
                private readonly active: () => boolean) {
        super(target)
    }

    onStart(time: number) {
        this.emitUntil = time + this.duration
        super.onStart(time)
    }

    isFinished(time: number) {
        return time >= this.emitUntil + lifetimeMs
    }

    protected ensureEffect(time: number) {
        const scene = Renderer.scene
        if (this.crosses || !scene || time >= this.emitUntil || !this.target.isEffectVisible()) return

        const crosses = this.crosses = new ParticleSystem('bandageCrosses', 8, scene)
        crosses.emitter = this.target.pos
        crosses.isLocal = true
        crosses.particleTexture = crossTexture(scene, this.self)
        crosses.blendMode = ParticleSystem.BLENDMODE_STANDARD
        const radius = Math.max(.56, this.target.getBoxSize() * .65)
        const height = this.target.getModelHeight()
        let angle = Math.random() * 2 * Math.PI
        crosses.startPositionFunction = (_, pos) => {
            // Golden angle keeps consecutive crosses apart even during a long run of bandages.
            angle += 2.4
            const r = radius * (.86 + Math.random() * .34)
            pos.set(Math.cos(angle) * r, .09, Math.sin(angle) * r)
        }
        crosses.startDirectionFunction = (_, dir) => {
            dir.set(-Math.sin(angle) * .25, height * (1 + Math.random() * .18), Math.cos(angle) * .25)
        }
        crosses.gravity.y = -height * .68
        crosses.minLifeTime = .72
        crosses.maxLifeTime = lifetimeMs / 1000
        crosses.addSizeGradient(0, .11).addSizeGradient(.22, .34, .51)
            .addSizeGradient(.59, .33, .46).addSizeGradient(1, .07)
        crosses.addColorGradient(0, new Color4(1, 1, 1, 0))
            .addColorGradient(.22, new Color4(1, 1, 1, .75))
            .addColorGradient(.55, new Color4(1, 1, 1, .7))
            .addColorGradient(1, new Color4(1, 1, 1, 0))
        crosses.updateSpeed = 1 / 60
        crosses.emitRate = 5
        crosses.preWarmCycles = 1
        crosses.preWarmStepOffset = 1 / (crosses.emitRate * crosses.updateSpeed)
        crosses.start()
    }

    protected afterEffectUpdate(time: number) {
        if (time < this.emitUntil && !this.active()) this.emitUntil = time
        if (time >= this.emitUntil) this.stopParticleSystems()
    }

    protected stopParticleSystems() {
        this.crosses?.stop()
    }

    protected disposeParticleSystems() {
        this.crosses?.dispose(false)
        this.crosses = undefined
    }
}
