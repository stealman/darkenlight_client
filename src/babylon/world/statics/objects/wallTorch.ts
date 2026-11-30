import { Color3, Color4, Matrix, Mesh, ParticleSystem, Texture, Vector2, Vector3 } from '@babylonjs/core'
import { Lights } from '@/babylon/scene/lights'
import { getStaticLightIntensityLevelFactor, getStaticLightLevel, getStaticLightRangeLevelFactor, type StaticLightMetadata, OUTDOOR_STATIC_LIGHT_RANGE_FACTOR, STATIC_FIRE_SMOKE_PARTICLE_FACTORS, STATIC_SHADOW_MAP_SIZE } from '@/babylon/scene/lighting/lightConfig'
import { Settings } from '@/settings/settings'
import { Renderer } from '@/babylon/scene/renderer'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { BaseStaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import { StaticFireBatches } from '../staticFireBatches'

export type WallTorchFacing = '-X' | '+X' | '-Z' | '+Z'

export interface WallTorchMetadata extends StaticLightMetadata {
    facing?: WallTorchFacing
    mountHeight?: number
}

const TORCH_LIGHT_COLOR = new Color3(1, 0.5, 0.18)
const WALL_SURFACE_OFFSET = 0.65
const TORCH_BODY_HEIGHT = 0.65

export class WallTorch extends BaseStaticObject {
    private readonly facing: WallTorchFacing
    private readonly mountHeight: number
    private readonly lightIntensity: number
    private readonly lightRange: number
    private readonly lightPosition = new Vector3()
    private flameStart = 0
    private smokeParticles: ParticleSystem | null = null
    private particleEmitter: Mesh | null = null

    constructor(type: number, position: Vector3, material: Vector2, metadata?: WallTorchMetadata) {
        super(type, position, 0, material, StaticFireBatches.torchBodies)
        this.facing = metadata?.facing === '-X' || metadata?.facing === '+X' || metadata?.facing === '-Z' || metadata?.facing === '+Z'
            ? metadata.facing
            : '-Z'
        this.mountHeight = Number.isFinite(metadata?.mountHeight) ? metadata!.mountHeight! : 2
        this.lightIntensity = getStaticLightLevel(metadata?.lightIntensity)
        this.lightRange = getStaticLightLevel(metadata?.lightRange)
        this.status = {facing: this.facing, mountHeight: this.mountHeight, lightIntensity: this.lightIntensity, lightRange: this.lightRange}
    }

    private getWallNormal(): Vector3 {
        switch (this.facing) {
            case '-X': return new Vector3(-1, 0, 0)
            case '+X': return new Vector3(1, 0, 0)
            case '+Z': return new Vector3(0, 0, 1)
            default: return new Vector3(0, 0, -1)
        }
    }

    private updateLightPosition() {
        const normal = this.getWallNormal()
        this.lightPosition.set(
            this.renderPosition.x + (normal.x * (WALL_SURFACE_OFFSET + 0.15)),
            this.renderPosition.y + this.mountHeight,
            this.renderPosition.z + (normal.z * (WALL_SURFACE_OFFSET + 0.15)),
        )
    }

    private getLightId(): string {
        return `wall_torch_${this.position.x}_${this.position.z}`
    }

    private getTorchTopY(): number {
        return this.renderPosition.y
            + this.mountHeight
            + TORCH_BODY_HEIGHT / 2 - 0.5
    }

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

        const normal = this.getWallNormal()
        this.particleEmitter.position.set(
            this.renderPosition.x + (normal.x * WALL_SURFACE_OFFSET),
            this.getTorchTopY(),
            this.renderPosition.z + (normal.z * WALL_SURFACE_OFFSET),
        )
    }

    private registerSharedParticles(): boolean {
        if (Renderer.scene == null) {
            return false
        }

        const normal = this.getWallNormal()
        const width = normal.x === 0 ? 0.18 : 0.12
        const depth = normal.z === 0 ? 0.18 : 0.12
        return StaticFireParticleManager.register(Renderer.scene, this.getLightId(), {
            profile: 'wallTorch',
            x: this.renderPosition.x + (normal.x * WALL_SURFACE_OFFSET),
            y: this.getTorchTopY(),
            z: this.renderPosition.z + (normal.z * WALL_SURFACE_OFFSET),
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

        const normal = this.getWallNormal()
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
        const normal = this.getWallNormal()
        const width = normal.x === 0 ? 0.126 : 0.084
        const depth = normal.z === 0 ? 0.126 : 0.084
        const position = new Vector3(
            this.renderPosition.x + (normal.x * WALL_SURFACE_OFFSET),
            this.renderPosition.y + this.mountHeight - 0.5,
            this.renderPosition.z + (normal.z * WALL_SURFACE_OFFSET),
        )
        const matrix = Matrix.Scaling(width, TORCH_BODY_HEIGHT, depth).setTranslation(position)
        StaticFireBatches.addTorch(matrix, this.material)
        this.flameStart = StaticFireBatches.flame!.matrices.length
        StaticFireBatches.addTorchFlame(matrix)
        this.updateParticleEmitterPosition()
        this.registerLight()
    }

    protected captureAdditionalRenderMatrices() {
        this.captureMatrixHeights(StaticFireBatches.flame, this.flameStart)
    }
}
