import { Color3, Color4, Matrix, Mesh, ParticleSystem, Texture, Vector2, Vector3 } from '@babylonjs/core'
import { Lights } from '@/babylon/scene/lights'
import { getStaticLightIntensityLevelFactor, getStaticLightLevel, getStaticLightRangeLevelFactor, type StaticLightMetadata, OUTDOOR_STATIC_LIGHT_RANGE_FACTOR, STATIC_FIRE_SMOKE_PARTICLE_FACTORS, STATIC_SHADOW_MAP_SIZE } from '@/babylon/scene/lighting/lightConfig'
import { Settings } from '@/settings/settings'
import { Renderer } from '@/babylon/scene/renderer'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { BaseStaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import { StaticFireBatches } from '../staticFireBatches'
import { normalizeWallTorchTransform, wallTorchNormal, WALL_TORCH_SURFACE_OFFSET,
    type WallTorchTransform } from '@game/world/statics/wallTorch'

export type WallTorchFacing = '-X' | '+X' | '-Z' | '+Z'

export interface WallTorchMetadata extends StaticLightMetadata, WallTorchTransform {
    facing?: WallTorchFacing
    mountHeight?: number
}

const TORCH_LIGHT_COLOR = new Color3(1, 0.5, 0.18)
const TORCH_BODY_HEIGHT = 0.65
const LIGHT_ABOVE_TIP = 0.5 - TORCH_BODY_HEIGHT / 2

export class WallTorch extends BaseStaticObject {
    private readonly wallNormal: ReturnType<typeof wallTorchNormal>
    private readonly mountHeight: number
    readonly mountedX: number
    readonly mountedZ: number
    private readonly body: Matrix
    private readonly lightIntensity: number
    private readonly lightRange: number
    private readonly lightPosition = new Vector3()
    private flameStart = 0
    private smokeParticles: ParticleSystem | null = null
    private particleEmitter: Mesh | null = null

    constructor(type: number, position: Vector3, material: Vector2, metadata?: WallTorchMetadata) {
        super(type, position, 0, material, StaticFireBatches.torchBodies)
        const facing = metadata?.facing === '-X' || metadata?.facing === '+X' || metadata?.facing === '-Z' || metadata?.facing === '+Z'
            ? metadata.facing
            : '-Z'
        this.wallNormal = wallTorchNormal(facing)
        const {x, z} = this.wallNormal
        const transform = normalizeWallTorchTransform(metadata)
        this.mountedX = position.x + x * WALL_TORCH_SURFACE_OFFSET + transform.offsetX
        this.mountedZ = position.z + z * WALL_TORCH_SURFACE_OFFSET + transform.offsetZ
        const radians = Math.PI / 180
        this.body = Matrix.Scaling(x === 0 ? 0.126 : 0.084, TORCH_BODY_HEIGHT, z === 0 ? 0.126 : 0.084)
            .multiply(Matrix.RotationYawPitchRoll(transform.rotationY * radians,
                transform.rotationX * radians, transform.rotationZ * radians))
        this.mountHeight = Number.isFinite(metadata?.mountHeight) ? metadata!.mountHeight! : 2
        this.lightIntensity = getStaticLightLevel(metadata?.lightIntensity)
        this.lightRange = getStaticLightLevel(metadata?.lightRange)
        this.status = {facing, mountHeight: this.mountHeight, ...transform,
            lightIntensity: this.lightIntensity, lightRange: this.lightRange}
    }

    private updateLightPosition() {
        this.lightPosition.set(
            this.torchTipX + this.wallNormal.x * 0.15,
            this.torchTipY + LIGHT_ABOVE_TIP,
            this.torchTipZ + this.wallNormal.z * 0.15,
        )
    }

    private getLightId(): string {
        return `wall_torch_${this.position.x}_${this.position.z}`
    }

    get mountedY() { return this.renderPosition.y + this.mountHeight - 0.5 }

    private get torchTipX() { return this.mountedX + this.body.m[4] * 0.5 }
    private get torchTipY() { return this.mountedY + this.body.m[5] * 0.5 }
    private get torchTipZ() { return this.mountedZ + this.body.m[6] * 0.5 }

    private registerLight() {
        this.updateLightPosition()
        Lights.registerStaticLight(this.getLightId(), this.lightPosition, {
            color: TORCH_LIGHT_COLOR,
            height: 0,
            intensity: 2.2 * getStaticLightIntensityLevelFactor(this.lightIntensity),
            range: 10 * getStaticLightRangeLevelFactor(this.lightRange),
            flicker: true,
            shadowMapSize: STATIC_SHADOW_MAP_SIZE,
        })
    }

    setLightVisible(visible: boolean) {
        if (visible) this.registerLight()
        else Lights.unregisterStaticLight(this.getLightId())
    }

    getLightVisibilityRadius(): number {
        return 10 * getStaticLightRangeLevelFactor(this.lightRange) * OUTDOOR_STATIC_LIGHT_RANGE_FACTOR
    }

    private updateParticleEmitterPosition() {
        if (this.registerSharedParticles()) {
            return
        }

        if (this.particleEmitter == null) {
            return
        }

        this.particleEmitter.position.set(this.torchTipX, this.torchTipY, this.torchTipZ)
    }

    private registerSharedParticles(): boolean {
        if (Renderer.scene == null) {
            return false
        }

        const normal = this.wallNormal
        const width = normal.x === 0 ? 0.18 : 0.12
        const depth = normal.z === 0 ? 0.18 : 0.12
        return StaticFireParticleManager.register(Renderer.scene, this.getLightId(), {
            profile: 'wallTorch',
            x: this.torchTipX,
            y: this.torchTipY,
            z: this.torchTipZ,
            smokeHalfWidth: width,
            smokeHalfDepth: depth,
            smokeMinY: 0.2,
            smokeMaxY: 0.25,
        })
    }

    private createParticles() {
        if (Renderer.scene == null) {
            return
        }

        if (this.registerSharedParticles()) {
            this.smokeParticles?.dispose()
            this.particleEmitter?.dispose()
            this.smokeParticles = null
            this.particleEmitter = null
            return
        }

        if (this.smokeParticles != null) {
            return
        }

        this.particleEmitter = new Mesh(`wallTorchEmitter_${this.position.x}_${this.position.z}`, Renderer.scene)
        this.particleEmitter.isPickable = false
        this.particleEmitter.parent = WorldRenderer.worldParentNode
        this.updateParticleEmitterPosition()

        const normal = this.wallNormal
        const width = normal.x === 0 ? 0.18 : 0.12
        const depth = normal.z === 0 ? 0.18 : 0.12
        const smokeFactor = STATIC_FIRE_SMOKE_PARTICLE_FACTORS[Settings.detailLevel.level - 1]
        const smokeParticles = new ParticleSystem(`wallTorchSmoke_${this.position.x}_${this.position.z}`, Math.round(50 * smokeFactor), Renderer.scene)
        smokeParticles.particleTexture = new Texture('images/gfx/dust.png', Renderer.scene)
        smokeParticles.emitter = this.particleEmitter
        smokeParticles.minEmitBox = new Vector3(-width, 0.2, -depth)
        smokeParticles.maxEmitBox = new Vector3(width, 0.25, depth)
        smokeParticles.minLifeTime = 3.5
        smokeParticles.maxLifeTime = 5
        smokeParticles.emitRate = 12 * smokeFactor
        smokeParticles.blendMode = ParticleSystem.BLENDMODE_STANDARD
        smokeParticles.direction1 = new Vector3(-0.8, 0.35, -0.8)
        smokeParticles.direction2 = new Vector3(0.8, 0.55, 0.8)
        smokeParticles.minEmitPower = 0.12
        smokeParticles.maxEmitPower = 0.22
        smokeParticles.minSize = 0.35
        smokeParticles.maxSize = 0.5
        smokeParticles.minAngularSpeed = -0.3
        smokeParticles.maxAngularSpeed = 0.3
        smokeParticles.gravity = new Vector3(0, 0.15, 0)
        smokeParticles.updateSpeed = 0.01
        smokeParticles.addColorGradient(0, new Color4(0.6, 0.6, 0.6, 0))
        smokeParticles.addColorGradient(0.3, new Color4(0.7, 0.7, 0.7, 0.08))
        smokeParticles.addColorGradient(0.7, new Color4(0.65, 0.65, 0.65, 0.03))
        smokeParticles.addColorGradient(1, new Color4(0.5, 0.5, 0.5, 0))
        smokeParticles.start()
        this.smokeParticles = smokeParticles
    }

    onVisible() {
        this.createParticles()
        this.registerLight()
    }

    onHidden() {
        this.dispose()
    }

    dispose() {
        Lights.unregisterStaticLight(this.getLightId())
        StaticFireParticleManager.unregister(this.getLightId())
        this.smokeParticles?.dispose()
        this.particleEmitter?.dispose()
        this.smokeParticles = null
        this.particleEmitter = null
    }

    render() {
        this.body.setTranslationFromFloats(this.mountedX, this.mountedY, this.mountedZ)
        StaticFireBatches.addTorch(this.body, this.material)
        this.flameStart = StaticFireBatches.flame!.matrices.length
        StaticFireBatches.addTorchFlame(this.body)
        this.updateParticleEmitterPosition()
        this.registerLight()
    }

    protected captureAdditionalRenderMatrices() {
        this.captureMatrixHeights(StaticFireBatches.flame, this.flameStart)
    }
}
