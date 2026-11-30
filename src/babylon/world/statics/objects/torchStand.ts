import { Color3, Matrix, Vector2, Vector3 } from '@babylonjs/core'
import { BaseStaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { MasonryBatch } from '@/babylon/world/masonryBatch'
import { StaticPrisms } from '@/babylon/world/staticPrismBatch'
import { addMasonryPedestal } from '@/babylon/world/statics/masonryPedestal'
import { Lights } from '@/babylon/scene/lights'
import { getStaticLightIntensityLevelFactor, getStaticLightLevel, getStaticLightRangeLevelFactor, LARGE_CAMPFIRE_SHADOW_MAP_SIZE, type StaticLightMetadata, OUTDOOR_STATIC_LIGHT_RANGE_FACTOR } from '@/babylon/scene/lighting/lightConfig'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import { Renderer } from '@/babylon/scene/renderer'
import { StaticFireBatches } from '../staticFireBatches'

export type TorchStandFacing = '-X' | '+X' | '-Z' | '+Z'

export interface TorchStandMetadata extends StaticLightMetadata {
    facing?: TorchStandFacing
}

const LIGHT_COLOR = new Color3(1, 0.5, 0.18)
const BASE_SIZE = 0.4
const BASE_HEIGHT = 0.12
const POLE_WIDTH = 0.09
const POLE_HEIGHT = 2
const TORCH_WIDTH = 0.084
const TORCH_LENGTH = 0.65
const TORCH_ANGLE = Math.PI / 4
const TORCH_ATTACH_HEIGHT = 1.72
const LIGHT_HEIGHT = 4
const LIGHT_FORWARD_OFFSET = 1
const LIGHT_INTENSITY = 2.5
const LIGHT_RANGE = 12

export class TorchStand extends BaseStaticObject {
    private readonly facing: TorchStandFacing
    private readonly poleMaterial: Vector2
    private readonly firePosition = new Vector3()
    private readonly lightPosition = new Vector3()
    private readonly lightIntensity: number
    private readonly lightRange: number
    private torchStart = 0
    private flameStart = 0

    constructor(
        type: number,
        position: Vector3,
        poleMaterial: Vector2,
        torchMaterial: Vector2,
        metadata?: TorchStandMetadata,
    ) {
        super(type, position, 0, torchMaterial, MasonryBatch.prefab)
        this.secondaryPrefab = StaticPrisms.prefab ?? undefined
        this.poleMaterial = poleMaterial
        this.facing = metadata?.facing === '-X' || metadata?.facing === '+X'
            || metadata?.facing === '-Z' || metadata?.facing === '+Z'
            ? metadata.facing
            : '+Z'
        this.lightIntensity = getStaticLightLevel(metadata?.lightIntensity)
        this.lightRange = getStaticLightLevel(metadata?.lightRange)
        this.status = {facing: this.facing, lightIntensity: this.lightIntensity, lightRange: this.lightRange}
    }

    render() {
        addMasonryPedestal(this, [BASE_SIZE, BASE_HEIGHT, BASE_SIZE])
        WorldRenderer.addTerrainContactBlock(
            Matrix.Scaling(POLE_WIDTH, POLE_HEIGHT, POLE_WIDTH)
                .setTranslationFromFloats(this.renderPosition.x, this.renderPosition.y + POLE_HEIGHT / 2 + 0.5, this.renderPosition.z),
            this.poleMaterial,
            false, undefined, undefined, undefined, StaticPrisms,
        )
        this.registerFire()
        this.renderTorch()
    }

    onVisible() {
        this.registerFire()
    }

    onHidden() {
        this.dispose()
    }

    dispose() {
        Lights.unregisterStaticLight(this.getLightId())
        StaticFireParticleManager.unregister(this.getLightId())
    }

    private renderTorch() {
        const normal = this.getFacingNormal()
        const axis = this.getTiltAxis()
        const angle = this.getTiltSign() * TORCH_ANGLE
        const verticalSpan = Math.cos(TORCH_ANGLE) * TORCH_LENGTH
        const horizontalSpan = Math.sin(TORCH_ANGLE) * TORCH_LENGTH
        const centerX = this.renderPosition.x + normal.x * horizontalSpan / 2
        const centerZ = this.renderPosition.z + normal.z * horizontalSpan / 2
        const centerY = this.renderPosition.y + TORCH_ATTACH_HEIGHT + verticalSpan / 2
        const body = Matrix.Scaling(TORCH_WIDTH, TORCH_LENGTH, TORCH_WIDTH)
            .multiply(Matrix.RotationAxis(axis, angle))
            .setTranslationFromFloats(centerX, centerY, centerZ)

        this.torchStart = StaticFireBatches.torchBodies!.matrices.length
        StaticFireBatches.addTorch(body, this.material)
        this.flameStart = StaticFireBatches.flame!.matrices.length
        StaticFireBatches.addTorchFlame(body)
    }

    private registerFire() {
        this.registerLight()
        if (!Renderer.scene) return
        StaticFireParticleManager.register(Renderer.scene, this.getLightId(), {
            profile: 'wallTorch',
            x: this.firePosition.x,
            y: this.firePosition.y,
            z: this.firePosition.z,
            smokeHalfWidth: 0.15,
            smokeHalfDepth: 0.15,
            smokeMinY: 0.2,
            smokeMaxY: 0.25,
        })
    }

    private registerLight() {
        this.updateFirePosition()
        const normal = this.getFacingNormal()
        this.lightPosition.set(
            this.firePosition.x + normal.x * LIGHT_FORWARD_OFFSET,
            this.renderPosition.y + LIGHT_HEIGHT,
            this.firePosition.z + normal.z * LIGHT_FORWARD_OFFSET,
        )
        Lights.registerStaticLight(this.getLightId(), this.lightPosition, {
            color: LIGHT_COLOR,
            height: 0,
            intensity: LIGHT_INTENSITY * getStaticLightIntensityLevelFactor(this.lightIntensity),
            range: LIGHT_RANGE * getStaticLightRangeLevelFactor(this.lightRange),
            flicker: true,
            flickerPosition: false,
            shadowMapSize: LARGE_CAMPFIRE_SHADOW_MAP_SIZE,
        })
    }

    setLightVisible(visible: boolean) {
        if (visible) this.registerLight()
        else Lights.unregisterStaticLight(this.getLightId())
    }

    protected captureAdditionalRenderMatrices() {
        this.captureMatrixHeights(StaticFireBatches.torchBodies, this.torchStart)
        this.captureMatrixHeights(StaticFireBatches.flame, this.flameStart)
    }

    getLightVisibilityRadius(): number {
        return LIGHT_RANGE * getStaticLightRangeLevelFactor(this.lightRange) * OUTDOOR_STATIC_LIGHT_RANGE_FACTOR
    }

    private updateFirePosition() {
        const normal = this.getFacingNormal()
        const verticalSpan = Math.cos(TORCH_ANGLE) * TORCH_LENGTH
        const horizontalSpan = Math.sin(TORCH_ANGLE) * TORCH_LENGTH
        this.firePosition.set(
            this.renderPosition.x + normal.x * horizontalSpan,
            this.renderPosition.y + TORCH_ATTACH_HEIGHT + verticalSpan,
            this.renderPosition.z + normal.z * horizontalSpan,
        )
    }

    private getLightId(): string {
        return `torch_stand_${this.position.x}_${this.position.z}`
    }

    private getFacingNormal(): Vector3 {
        switch (this.facing) {
            case '-X': return new Vector3(-1, 0, 0)
            case '+X': return new Vector3(1, 0, 0)
            case '-Z': return new Vector3(0, 0, -1)
            default: return new Vector3(0, 0, 1)
        }
    }

    private getTiltAxis(): Vector3 {
        return this.facing === '-Z' || this.facing === '+Z'
            ? new Vector3(1, 0, 0)
            : new Vector3(0, 0, 1)
    }

    private getTiltSign(): number {
        return this.facing === '+Z' || this.facing === '-X' ? 1 : -1
    }
}
