import { Matrix, Quaternion, Vector2, Vector3, type Observer, type Scene } from '@babylonjs/core'
import { BaseStaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { MaterialEnum1 } from '@/babylon/materials'
import { MasonryBatch } from '@/babylon/world/masonryBatch'
import { StaticPrisms } from '@/babylon/world/staticPrismBatch'
import { addMasonryPedestal } from '@/babylon/world/statics/masonryPedestal'
import { createStaticVariation, placeStaticPart } from '@/babylon/world/statics/staticVariation'
import { MyPlayer } from '@/data/myPlayer'
import { Lights } from '@/babylon/scene/lights'
import {
    getStaticLightIntensityLevelFactor,
    getStaticLightLevel,
    getStaticLightRangeLevelFactor,
    OUTDOOR_STATIC_LIGHT_RANGE_FACTOR,
    STATIC_SHADOW_MAP_SIZE,
    type StaticLightMetadata,
} from '@/babylon/scene/lighting/lightConfig'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import { Renderer } from '@/babylon/scene/renderer'
import { Settings } from '@/settings/settings'
import { WIND_FULL_RADIUS_SQUARED, WIND_RADIUS_SQUARED, windGust } from '../../foliageMotion'
import { LANTERN_FIRE_DROP, LANTERN_LIGHT_COLOR, registerLanternFlame, visitLanternFrame } from '../lanternFrame'

export type LanternStandFacing = '-X' | '+X' | '-Z' | '+Z'

export interface LanternStandMetadata extends StaticLightMetadata {
    facing?: LanternStandFacing
}

const BASE_SIZE = 0.4
const BASE_HEIGHT = 0.12
const POLE_WIDTH = 0.14
const POLE_HEIGHT = 2.5
const ARM_LENGTH = 0.85
const ARM_WIDTH = 0.11
const BRACE_VERTICAL_SPAN = 0.38
const BRACE_WIDTH = 0.075
const LIGHT_INTENSITY = 2.2
const LIGHT_RANGE = 10
const LIGHT_HEIGHT_OFFSET = 0.5
const LIGHT_FORWARD_OFFSET = 0.5

// All stands share the same rigid frame in coordinates relative to the chain's top link.
const frameParts: Matrix[] = []
visitLanternFrame((w, h, d, x, y, z) => frameParts.push(Matrix.Scaling(w, h, d).setTranslationFromFloats(x, y, z)))
const swingAxis = new Vector3(.35, 0, .68).normalize()
const swingTransform = Matrix.Identity()
const movingFrame = new Float32Array(frameParts.length * 16)

export class LanternStand extends BaseStaticObject {
    private readonly wood: readonly [Matrix, Matrix, Matrix]
    private readonly forward: Vector3
    private readonly chainAnchor: Vector3
    private readonly lightIntensity: number
    private readonly lightRange: number
    private readonly mountedAnchor = new Vector3()
    private readonly lightPosition = new Vector3()
    private readonly swingPhase: number
    private swingObserver?: Observer<Scene>
    private firstLink?: Matrix
    private frameStart = 0
    private deleteOffset = 0
    private swinging = false

    constructor(
        type: number,
        position: Vector3,
        metalMaterial: Vector2,
        metadata?: LanternStandMetadata,
    ) {
        super(type, position, 0, metalMaterial, MasonryBatch.prefab)
        this.secondaryPrefab = StaticPrisms.prefab ?? undefined
        const facing = metadata?.facing === '-X' || metadata?.facing === '+X'
            || metadata?.facing === '-Z' || metadata?.facing === '+Z'
            ? metadata.facing
            : '+Z'
        this.lightIntensity = getStaticLightLevel(metadata?.lightIntensity)
        this.lightRange = getStaticLightLevel(metadata?.lightRange)
        this.status = {facing, lightIntensity: this.lightIntensity, lightRange: this.lightRange}

        const variation = createStaticVariation(MyPlayer.worldId, position, type)
        this.swingPhase = variation.unit(3) * Math.PI * 2
        const heading = facing === '+X' ? Math.PI / 2 : facing === '-X' ? -Math.PI / 2 : facing === '-Z' ? Math.PI : 0
        const yaw = heading + variation.signed(1, 1) * 0.12
        this.forward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw))
        const foot = new Vector3(0, BASE_HEIGHT - 0.035, 0)
        const top = new Vector3(variation.signed(0, 1) * 0.13, POLE_HEIGHT + variation.signed(0, 2) * 0.18,
            variation.signed(0, 3) * 0.13)
        const armThickness = ARM_WIDTH * (1 + variation.signed(1, 2) * 0.18)
        const armRoot = top.add(new Vector3(0, -armThickness * 0.47, 0))
        const armStart = armRoot.subtract(this.forward.scale(0.085))
        const armEnd = armRoot.add(this.forward.scale(ARM_LENGTH + variation.signed(1, 3) * 0.13))
        armEnd.y += variation.signed(1, 4) * 0.095
        this.chainAnchor = Vector3.Lerp(armRoot, armEnd, 0.94)
        this.chainAnchor.y -= armThickness * 0.34
        const braceStart = Vector3.Lerp(top, foot, (BRACE_VERTICAL_SPAN + variation.signed(2, 1) * 0.08) / (top.y - foot.y))
        const braceEnd = Vector3.Lerp(armRoot, armEnd, 0.55 + variation.signed(2, 2) * 0.09)
        braceEnd.y -= armThickness * 0.26

        const beam = (start: Vector3, end: Vector3, thickness: number, part: number) => {
            const direction = end.subtract(start)
            const length = direction.length()
            const rotation = Quaternion.FromUnitVectorsToRef(Vector3.Up(), direction.scale(1 / length), new Quaternion())
            const center = Vector3.Center(start, end)
            return Matrix.Scaling(thickness, length, thickness * (1 + variation.signed(part, 5) * 0.18))
                .multiply(Matrix.RotationY(variation.signed(part, 6) * 0.20))
                .multiply(Matrix.FromQuaternionToRef(rotation, Matrix.Identity()))
                .setTranslationFromFloats(center.x, center.y + 0.5, center.z)
        }
        this.wood = [
            beam(foot, top, POLE_WIDTH * (1 + variation.signed(0, 7) * 0.17), 0),
            beam(armStart, armEnd, armThickness, 1),
            beam(braceStart, braceEnd, BRACE_WIDTH * (1 + variation.signed(2, 7) * 0.18), 2),
        ]
    }

    shouldPlaceOnStatic() {
        return true
    }

    render() {
        const origin = this.renderPosition
        addMasonryPedestal(this, [BASE_SIZE, BASE_HEIGHT, BASE_SIZE])
        for (const matrix of this.wood) StaticPrisms.addWeatheredWood(placeStaticPart(matrix, origin), MaterialEnum1.WOOD_3.uv)
        this.registerFire()
        const {x, y, z} = this.mountedAnchor
        const prefab = StaticPrisms.prefab
        this.frameStart = prefab?.matrices.length ?? 0
        for (const part of frameParts) StaticPrisms.add(part.clone().addTranslationFromFloats(x, y + .5, z), this.material)
        this.firstLink = prefab?.matrices[this.frameStart]
        this.swinging = false
        this.deleteOffset = 0
        if (prefab && Settings.isDetalLevelHigh()) {
            this.swingObserver ??= prefab.mesh.getScene().onBeforeRenderObservable.add(() => this.swing())
        } else {
            this.stopSwing()
        }
    }

    onVisible() {
        this.registerFire()
    }

    onHidden() {
        this.dispose()
    }

    dispose() {
        this.stopSwing()
        Lights.unregisterStaticLight(this.getLightId())
        StaticFireParticleManager.unregister(this.getLightId())
    }

    setLightVisible(visible: boolean) {
        if (visible) {
            this.updateFirePosition()
            this.registerLight()
        } else {
            Lights.unregisterStaticLight(this.getLightId())
        }
    }

    getLightVisibilityRadius(): number {
        return LIGHT_RANGE * getStaticLightRangeLevelFactor(this.lightRange) * OUTDOOR_STATIC_LIGHT_RANGE_FACTOR
    }

    protected override onDeleteBounceOffset(offset: number) {
        this.deleteOffset = offset
    }

    private stopSwing() {
        this.swingObserver?.remove()
        this.swingObserver = undefined
        this.firstLink = undefined
    }

    private swing() {
        const prefab = StaticPrisms.prefab
        // A viewport rebuild can give these instance slots to a different object.
        if (!prefab || !this.firstLink || prefab.matrices[this.frameStart] !== this.firstLink) return
        const anchor = this.mountedAnchor
        const player = MyPlayer.myChar?.pos
        const distance2 = player ? (anchor.x - player.x) ** 2 + (anchor.z - player.z) ** 2 : 0
        const active = !Lights.indoor && distance2 < WIND_RADIUS_SQUARED
        if (!active && !this.swinging) return
        this.swinging = active
        if (active) {
            const fade = Math.max(0, (distance2 - WIND_FULL_RADIUS_SQUARED) / (WIND_RADIUS_SQUARED - WIND_FULL_RADIUS_SQUARED))
            const t = performance.now() * .001
            const phase = t * 1.34 - anchor.x * .76 + anchor.z * .36
            // Limit travel to ~3.9 cm at the flame. Keep the shared particle emitter and
            // shadow-casting light stationary so a swing never invalidates a shadow map.
            const angle = .08 * windGust(t) * (1 - fade * fade * (3 - 2 * fade))
                * (.65 * Math.sin(phase - .45) + .35 * Math.sin(t * 4.65 + this.swingPhase))
            Matrix.RotationAxisToRef(swingAxis, angle, swingTransform)
            swingTransform.setTranslationFromFloats(anchor.x, anchor.y + .5 + this.deleteOffset, anchor.z)
            for (let i = 0; i < frameParts.length; i++) frameParts[i].multiplyToArray(swingTransform, movingFrame, i * 16)
        } else {
            for (let i = 0; i < frameParts.length; i++) {
                prefab.matrices[this.frameStart + i].copyToArray(movingFrame, i * 16)
                movingFrame[i * 16 + 13] += this.deleteOffset
            }
        }
        const start = this.frameStart * 16
        prefab.matrixBuffer.set(movingFrame, start)
        prefab.mesh.thinInstancePartialBufferUpdate('matrix', movingFrame, start)
    }

    private registerFire() {
        this.updateFirePosition()
        if (!Renderer.scene) return
        this.registerLight()
        registerLanternFlame(Renderer.scene, this.getLightId(), this.mountedAnchor)
    }

    private registerLight() {
        this.lightPosition.set(
            this.mountedAnchor.x + this.forward.x * LIGHT_FORWARD_OFFSET,
            this.mountedAnchor.y - LANTERN_FIRE_DROP + LIGHT_HEIGHT_OFFSET,
            this.mountedAnchor.z + this.forward.z * LIGHT_FORWARD_OFFSET,
        )
        Lights.registerStaticLight(this.getLightId(), this.lightPosition, {
            color: LANTERN_LIGHT_COLOR,
            height: 0,
            intensity: LIGHT_INTENSITY * getStaticLightIntensityLevelFactor(this.lightIntensity),
            range: LIGHT_RANGE * getStaticLightRangeLevelFactor(this.lightRange),
            flicker: true,
            flickerPosition: false,
            shadowMapSize: STATIC_SHADOW_MAP_SIZE,
            minShadowRefreshFrames: 4,
        })
    }

    private updateFirePosition() {
        const origin = this.renderPosition
        this.mountedAnchor.set(
            origin.x + this.chainAnchor.x,
            origin.y + this.chainAnchor.y,
            origin.z + this.chainAnchor.z,
        )
    }

    private getLightId(): string {
        return `lantern_stand_${this.position.x}_${this.position.z}`
    }
}
