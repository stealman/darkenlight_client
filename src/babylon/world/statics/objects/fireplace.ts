import { Color3, Color4, Matrix, Mesh, ParticleSystem, Texture, Vector2, Vector3 } from '@babylonjs/core'
import { MaterialEnum1, TerrainEnum1 } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import {
    LARGE_CAMPFIRE_SHADOW_MAP_SIZE,
    OUTDOOR_STATIC_LIGHT_RANGE_FACTOR,
    getStaticLightIntensityLevelFactor,
    getStaticLightLevel,
    getStaticLightRangeLevelFactor,
    type StaticLightMetadata,
    STATIC_FIRE_SMOKE_PARTICLE_FACTORS,
    STATIC_SHADOW_MAP_SIZE,
} from '@/babylon/scene/lighting/lightConfig'
import { Settings } from '@/settings/settings'
import { Renderer } from '@/babylon/scene/renderer'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { BaseStaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import { createSineStaticVariation, placeStaticPart } from '@/babylon/world/statics/staticVariation'
import { StaticFireBatches } from '../staticFireBatches'
import { StoneBatch, STONE_SHAPE_COUNT } from '../../stoneBatch'
import { TerrainManager } from '../../terrainManager'
import { WorldDataManager } from '@/data/worldDataManager'

const FULL_CIRCLE = Math.PI * 2
const FIREPLACE_LOG_COUNT = 7
const FIREPLACE_LIGHT_COLOR = new Color3(1, 0.5, 0.18)
const DRY_TERRAIN_MATERIAL = new Map<number, Vector2>([
    [TerrainEnum1.TERRAIN_GRASS.index, MaterialEnum1.TERRAIN_GRASS.uv],
    [TerrainEnum1.TERRAIN_ROCK.index, MaterialEnum1.TERRAIN_ROCK.uv],
    [TerrainEnum1.TERRAIN_MUDDY_DIRT.index, MaterialEnum1.TERRAIN_MUD.uv],
    [TerrainEnum1.TERRAIN_GRASS_WINTER.index, MaterialEnum1.TERRAIN_WINTER_GRASS.uv],
])

export type FireplaceMetadata = StaticLightMetadata

abstract class BaseFireplace extends BaseStaticObject {
    fireplaceScale: number
    fireplaceScaleReduced: number
    private readonly logs: readonly Matrix[]
    private readonly stones: readonly Matrix[]
    private coalStart = 0
    private flameStart = 0
    private sparksStart = 0
    private stonesStart = 0
    smokeParticles: ParticleSystem | null
    particleEmitter: Mesh | null
    castsShadows: boolean
    shadowMapSize: number
    lightIntensity: number
    lightRange: number

    protected constructor(type: number, position: Vector3, rotation: number, material: Vector2, fireplaceScale: number, logLength: number, logInnerOffset: number, logTilt: number, castsShadows: boolean, shadowMapSize: number, metadata?: FireplaceMetadata) {
        super(type, position, rotation, material, StaticFireBatches.logs)
        this.fireplaceScale = fireplaceScale
        this.fireplaceScaleReduced = 1 + ((fireplaceScale - 1) * 0.5)
        this.logs = this.createLogs(logLength, logInnerOffset, logTilt)
        this.stones = this.createStoneRing()
        this.smokeParticles = null
        this.particleEmitter = null
        this.castsShadows = castsShadows
        this.shadowMapSize = shadowMapSize
        this.lightIntensity = getStaticLightLevel(metadata?.lightIntensity)
        this.lightRange = getStaticLightLevel(metadata?.lightRange)
        this.status = {lightIntensity: this.lightIntensity, lightRange: this.lightRange}
    }

    private updateParticleEmitterPosition() {
        if (!this.registerSharedParticles()) this.placeSmokeEmitter()
    }

    private placeSmokeEmitter() {
        const {x, z} = this.renderPosition
        this.particleEmitter?.position.set(x, this.getGroundY() + (0.12 * this.fireplaceScaleReduced), z)
    }

    private getLightId(): string {
        return `fireplace_${this.type}_${this.position.x}_${this.position.z}`
    }

    private registerSharedParticles(): boolean {
        if (Renderer.scene == null) {
            return false
        }

        return StaticFireParticleManager.register(Renderer.scene, this.getLightId(), {
            profile: this.fireplaceScale > 1 ? 'fireplaceLarge' : 'fireplaceSmall',
            x: this.renderPosition.x,
            y: this.getGroundY() + (0.12 * this.fireplaceScaleReduced),
            z: this.renderPosition.z,
            smokeHalfWidth: 0.15 * this.fireplaceScale,
            smokeHalfDepth: 0.15 * this.fireplaceScale,
            smokeMinY: 0.45 * this.fireplaceScaleReduced,
            smokeMaxY: 0.75 * this.fireplaceScaleReduced,
        })
    }

    private registerLight() {
        Lights.registerStaticLight(this.getLightId(), this.renderPosition, {
            color: FIREPLACE_LIGHT_COLOR,
            height: this.fireplaceScale > 1 ? 3.5 : 2.25 + (this.fireplaceScaleReduced * 0.5),
            intensity: 3 * this.fireplaceScaleReduced * getStaticLightIntensityLevelFactor(this.lightIntensity),
            range: this.getLightRange(),
            flicker: true,
            castsShadows: this.castsShadows,
            castsActorShadows: this.castsShadows,
            shadowMapSize: this.shadowMapSize,
        })
    }

    protected getLightRange(): number {
        const range = this.fireplaceScale > 1
            ? 12
            : 5 + 2 * this.fireplaceScaleReduced
        return range * getStaticLightRangeLevelFactor(this.lightRange)
    }

    setLightVisible(visible: boolean) {
        if (visible) {
            this.registerLight()
        } else {
            Lights.unregisterStaticLight(this.getLightId())
        }
    }

    getLightVisibilityRadius(): number {
        return this.getLightRange() * OUTDOOR_STATIC_LIGHT_RANGE_FACTOR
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

        this.particleEmitter = new Mesh(`fireplaceEmitter_${this.position.x}_${this.position.z}`, Renderer.scene)
        this.particleEmitter.isPickable = false
        this.particleEmitter.parent = WorldRenderer.worldParentNode
        this.placeSmokeEmitter()

        const smokeFactor = STATIC_FIRE_SMOKE_PARTICLE_FACTORS[Settings.detailLevel.level - 1]
        const smokeParticles = new ParticleSystem(`fireplaceSmoke_${this.position.x}_${this.position.z}`, Math.round(80 * this.fireplaceScale * smokeFactor), Renderer.scene)
        smokeParticles.particleTexture = new Texture('images/gfx/dust.png', Renderer.scene)
        smokeParticles.emitter = this.particleEmitter
        smokeParticles.minEmitBox = new Vector3(-0.15 * this.fireplaceScale, 0.45 * this.fireplaceScaleReduced, -0.15 * this.fireplaceScale)
        smokeParticles.maxEmitBox = new Vector3(0.15 * this.fireplaceScale, 0.75 * this.fireplaceScaleReduced, 0.15 * this.fireplaceScale)
        smokeParticles.minLifeTime = 3.5
        smokeParticles.maxLifeTime = 5
        smokeParticles.emitRate = 20 * this.fireplaceScale * smokeFactor
        smokeParticles.blendMode = ParticleSystem.BLENDMODE_STANDARD
        smokeParticles.direction1 = new Vector3(-1 * this.fireplaceScale, 0.45 * this.fireplaceScaleReduced, -1 * this.fireplaceScale)
        smokeParticles.direction2 = new Vector3(1 * this.fireplaceScale, 0.7 * this.fireplaceScaleReduced, 1 * this.fireplaceScale)
        smokeParticles.minEmitPower = 0.15 * this.fireplaceScaleReduced
        smokeParticles.maxEmitPower = 0.3 * this.fireplaceScaleReduced
        smokeParticles.minSize = 0.75 * this.fireplaceScaleReduced
        smokeParticles.maxSize = 1 * this.fireplaceScaleReduced
        smokeParticles.minAngularSpeed = -0.3
        smokeParticles.maxAngularSpeed = 0.3
        smokeParticles.gravity = new Vector3(0, 0.22 * this.fireplaceScaleReduced, 0)
        smokeParticles.updateSpeed = 0.01
        smokeParticles.addColorGradient(0, new Color4(0.6, 0.6, 0.6, 0))
        smokeParticles.addColorGradient(0.3, new Color4(0.7, 0.7, 0.7, 0.05))
        smokeParticles.addColorGradient(0.7, new Color4(0.65, 0.65, 0.65, 0.015))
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

    private getGroundY() {
        const {x, y, z} = this.renderPosition
        return Lights.indoor ? (TerrainManager.sampleIndoorSurface(x, z) ?? y) : y
    }

    private createLogs(logLength: number, logInnerOffset: number, logTilt: number) {
        const variation = createSineStaticVariation(
            this.type * 97.13 + this.position.x * 53.71 + this.position.z * 31.37, 19.19, 7.73, 43758.5453123,
        )
        return Array.from({length: FIREPLACE_LOG_COUNT}, (_, i) => {
            const angle = this.rotation + i * FULL_CIRCLE / FIREPLACE_LOG_COUNT + variation.signed(i, 1) * 0.21
            const diameter = this.fireplaceScale * (0.087 + variation.unit(i, 2) * 0.039)
            const length = logLength * (0.85 + variation.unit(i, 3) * 0.28)
            const tilt = logTilt * (0.58 + variation.unit(i, 4) * 0.60)
            const center = logInnerOffset + length * 0.38
            return Matrix.Scaling(diameter, length, diameter)
                .multiply(Matrix.RotationY(variation.signed(i, 5) * 1.9))
                .multiply(Matrix.RotationX(-Math.PI / 2 + tilt))
                .multiply(Matrix.RotationY(Math.PI / 2 - angle))
                .setTranslationFromFloats(Math.cos(angle) * center, diameter * 0.38 + Math.sin(tilt) * length / 2,
                    Math.sin(angle) * center)
        })
    }

    private createStoneRing() {
        const variation = createSineStaticVariation(this.position.x * 57.2 + this.position.z * 84.5, 8.17, 4.61, 43758.5453)
        const count = this.fireplaceScale > 1 ? 13 : 10
        const stoneScale = this.fireplaceScale * 0.86
        return Array.from({length: count}, (_, i) => {
            const angle = this.rotation + (i + variation.signed(i, 0) * 0.23) * FULL_CIRCLE / count
            const radius = this.fireplaceScale * (0.38 + variation.signed(i, 1) * 0.035)
            return Matrix.Scaling(stoneScale * (0.22 + variation.signed(i, 2) * 0.05),
                stoneScale * (0.145 + variation.signed(i, 3) * 0.045),
                stoneScale * (0.26 + variation.signed(i, 4) * 0.05))
                .multiply(Matrix.RotationY(Math.PI / 2 - angle + variation.signed(i, 5) * 0.47))
                .setTranslationFromFloats(Math.cos(angle) * radius, -0.028, Math.sin(angle) * radius)
        })
    }

    render() {
        this.updateParticleEmitterPosition()
        const {x, z} = this.renderPosition
        const y = this.getGroundY()
        const origin = {x, y, z}
        this.coalStart = StaticFireBatches.coal!.matrices.length
        this.flameStart = StaticFireBatches.flame!.matrices.length
        this.sparksStart = StaticFireBatches.sparks!.matrices.length
        this.stonesStart = StoneBatch.prefab!.matrices.length
        StaticFireBatches.addFire(x, y, z, this.fireplaceScale, this.rotation)
        for (const matrix of this.logs) StaticFireBatches.addLog(placeStaticPart(matrix, origin), this.material)
        const map = WorldDataManager.getBlockMap()
        for (const [i, matrix] of this.stones.entries()) {
            const placed = placeStaticPart(matrix, origin)
            let groundUv = MaterialEnum1.TERRAIN_ROCK.uv
            if (Lights.indoor) {
                const m = placed.m
                placed.setTranslationFromFloats(m[12], (TerrainManager.sampleIndoorSurface(m[12], m[14]) ?? this.renderPosition.y) + matrix.m[13], m[14])
            } else {
                const tile = map[Math.round(x + matrix.m[12] * 1.22)]?.[Math.round(z + matrix.m[14] * 1.22)]
                groundUv = tile?.stonePath ? MaterialEnum1.ROCK1.uv : tile?.beigeStonePath ? MaterialEnum1.ROCK1_BEIGE.uv
                    : DRY_TERRAIN_MATERIAL.get(tile?.type ?? 0) ?? MaterialEnum1.TERRAIN_DIRT.uv
            }
            StoneBatch.addCampfireStone(placed, i % STONE_SHAPE_COUNT, groundUv)
        }
    }

    protected captureAdditionalRenderMatrices() {
        this.captureMatrixHeights(StaticFireBatches.coal, this.coalStart)
        this.captureMatrixHeights(StaticFireBatches.flame, this.flameStart)
        this.captureMatrixHeights(StaticFireBatches.sparks, this.sparksStart)
        this.captureMatrixHeights(StoneBatch.prefab, this.stonesStart)
    }
}

export class FireplaceSmall extends BaseFireplace {
    constructor(type: number, position: Vector3, rotation: number, material: Vector2, castsShadows: boolean, metadata?: FireplaceMetadata) {
        super(type, position, rotation, material, 1, 0.45, 0.01, 0.5, castsShadows, STATIC_SHADOW_MAP_SIZE, metadata)
    }
}

export class FireplaceLarge extends BaseFireplace {
    constructor(type: number, position: Vector3, rotation: number, material: Vector2, castsShadows: boolean, metadata?: FireplaceMetadata) {
        super(type, position, rotation, material, 2, 0.9, 0.02, 0.5, castsShadows, LARGE_CAMPFIRE_SHADOW_MAP_SIZE, metadata)
    }

}
