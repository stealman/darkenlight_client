import { Color4, DynamicTexture, ParticleSystem, Scene, Vector3 } from '@babylonjs/core'
import type { MonsterAttackParticles } from './monsterAttackEffect'

const SPRAY_PARTICLES = 68
const SPLASH_PARTICLES = 56
const GRAVITY = -5.5

const textures = new WeakMap<Scene, DynamicTexture>()

function getSprayTexture(scene: Scene) {
    const existing = textures.get(scene)
    if (existing) return existing

    const texture = new DynamicTexture('venomDroplet', 32, scene, false)
    const context = texture.getContext()
    const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 16)
    gradient.addColorStop(0, '#fff')
    gradient.addColorStop(0.22, 'rgba(255,255,255,0.96)')
    gradient.addColorStop(0.49, 'rgba(255,255,255,0.62)')
    gradient.addColorStop(0.72, 'rgba(255,255,255,0.17)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 32, 32)
    texture.hasAlpha = true
    texture.update()
    textures.set(scene, texture)
    return texture
}

export class VenomSpitEffect implements MonsterAttackParticles {
    private particles?: ParticleSystem

    constructor(private readonly scene: Scene) {}

    launch(origin: Vector3, impact: Vector3, flightDuration: number) {
        const flight = Math.max(75, flightDuration) / 1000
        const travel = impact.subtract(origin)
        const speed = travel.scale(1 / flight)
        const side = new Vector3(travel.z, 0, -travel.x).normalize()
        if (side.lengthSquared() === 0) side.x = 1
        const up = Vector3.Cross(travel, side).normalize()
        const spread = Math.min(0.34, 0.11 + travel.length() * 0.075) / flight

        const particles = new ParticleSystem('venomSpray', SPRAY_PARTICLES + SPLASH_PARTICLES, this.scene)
        this.particles = particles
        particles.particleTexture = getSprayTexture(this.scene)
        particles.emitter = origin
        particles.startPositionFunction = (matrix, position) => {
            matrix.getTranslationToRef(position)
            position.addInPlaceFromFloats(
                (Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.055, (Math.random() - 0.5) * 0.06,
            )
        }
        particles.startDirectionFunction = (_matrix, direction) => {
            // Slower droplets form the narrow tail while the leading droplets fan out.
            const forward = 0.4 + Math.sqrt(Math.random()) * 0.67
            const angle = Math.random() * Math.PI * 2
            const radius = spread * forward * Math.sqrt(Math.random())
            const sideways = radius * Math.cos(angle)
            const vertical = radius * Math.sin(angle) * 0.78
            speed.scaleToRef(forward, direction)
            direction.addInPlaceFromFloats(
                side.x * sideways + up.x * vertical,
                up.y * vertical - GRAVITY * flight * 0.5,
                side.z * sideways + up.z * vertical,
            )
        }
        particles.gravity.y = GRAVITY
        particles.updateSpeed = 1 / 60
        particles.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED
        particles.blendMode = ParticleSystem.BLENDMODE_STANDARD
        particles.minSize = 0.033
        particles.maxSize = 0.075
        particles.minScaleX = 0.65
        particles.maxScaleX = 0.9
        particles.minScaleY = 1.25
        particles.maxScaleY = 2.05
        particles.minLifeTime = flight * 0.84
        particles.maxLifeTime = flight * 1.13
        particles.addColorGradient(0, new Color4(0.92, 0.86, 0.38, 0.95), new Color4(0.71, 0.7, 0.24, 0.63))
        particles.addColorGradient(0.58, new Color4(0.82, 0.78, 0.28, 0.82), new Color4(0.64, 0.64, 0.19, 0.5))
        particles.addColorGradient(1, new Color4(0.54, 0.53, 0.16, 0))
        particles.manualEmitCount = SPRAY_PARTICLES
        particles.start()
    }

    finish(position: Vector3) {
        const particles = this.particles!
        particles.emitter = position
        particles.startDirectionFunction = (_matrix, direction) => {
            const angle = Math.random() * Math.PI * 2
            const speed = 0.65 + Math.random() * 1.85
            direction.set(Math.cos(angle) * speed, 0.38 + Math.random() * 1.62, Math.sin(angle) * speed)
        }
        particles.minLifeTime = 0.16
        particles.maxLifeTime = 0.31
        particles.minSize = 0.044
        particles.maxSize = 0.092
        particles.minScaleY = 1
        particles.maxScaleY = 1.7
        particles.manualEmitCount = SPLASH_PARTICLES
    }

    dispose() {
        this.particles?.dispose(false)
    }
}
