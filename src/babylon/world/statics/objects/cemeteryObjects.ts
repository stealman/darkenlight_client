import { Matrix, Vector2, Vector3 } from '@babylonjs/core'
import { BaseStaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { ArchedMasonryBatch, ArchedMasonryWithoutSun, MasonryBatch, MasonryWithoutSun,
    PyramidalMasonryBatch, WheelCrossBatch, FenceMasonry, SarcophagusBatch, MournerBatch } from '@/babylon/world/masonryBatch'
import { TaperedBlocksWithoutSun } from '@/babylon/world/taperedBlockBatch'
import { appendBoxContactShadow } from '@/babylon/world/terrainContactShadow'
import type { ContactShadowFootprint } from '@/babylon/world/terrainContactShadow'
import { addMasonryPedestal } from '@/babylon/world/statics/masonryPedestal'
import { OrientedWall } from '@/babylon/world/statics/objects/orientedWall'
import type { WallDirection } from '@/babylon/world/statics/objects/orientedWall'
import { FenceSpears } from '@/babylon/world/staticPrismBatch'
import { GreyveinThornBatch } from '@/babylon/world/trees/greyveinThorn'
import { stoneAtlasRow } from '@/babylon/world/stoneAtlas'
import { cemeteryFenceArms, cemeteryFenceSize, intersectsCemeteryFenceCorner, isCemeteryFenceCorner,
    isLegacyCemeteryFence, type CemeteryFenceCorner, type CemeteryFenceMetadata } from '@game/world/statics/cemeteryFence'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { createStaticVariation, placeStaticPart } from '@/babylon/world/statics/staticVariation'
import { MyPlayer } from '@/data/myPlayer'
import { Settings } from '@/settings/settings'

export type CemeteryFacing = '-X' | '+X' | '-Z' | '+Z'

function layStoneOnGround(frame: Matrix, stone: Matrix, x: number, z: number) {
    const {m} = stone.multiply(frame)
    const halfHeight = (Math.abs(m[1]) + Math.abs(m[5]) + Math.abs(m[9])) / 2
    frame.setTranslationFromFloats(x - m[12], 0.49 + halfHeight - m[13], z - m[14])
}

export interface CemeteryObjectMetadata {
    monument?: 'mourner'
    facing?: CemeteryFacing
}

export interface StoneFrameGraveMetadata extends CemeteryObjectMetadata {
    displaced?: boolean
}

abstract class CemeteryObject extends BaseStaticObject {
    protected readonly wear: number = 1
    protected readonly facing: CemeteryFacing
    protected readonly accentMaterial: Vector2

    constructor(type: number, position: Vector3, material: Vector2, accentMaterial: Vector2, metadata?: CemeteryObjectMetadata) {
        super(type, position, 0, material, null)
        this.facing = metadata?.facing === '-X' || metadata?.facing === '+X'
            || metadata?.facing === '-Z' || metadata?.facing === '+Z'
            ? metadata.facing
            : '+Z'
        this.accentMaterial = accentMaterial
        this.status = {facing: this.facing}
        this.renderPosition.set(
            position.x - 0.5 + this.getSizeX() / 2,
            position.y,
            position.z - 0.5 + this.getSizeZ() / 2,
        )
    }

    protected get yaw(): number {
        if (this.facing === '+X') return Math.PI / 2
        if (this.facing === '-Z') return Math.PI
        if (this.facing === '-X') return -Math.PI / 2
        return 0
    }
}

export class GreyveinThorn extends CemeteryObject {
    // Keep the fade across viewport rebuilds even when instance order changes.
    opacity = 1

    constructor(type: number, position: Vector3, metadata?: CemeteryObjectMetadata) {
        super(type, position, Vector2.Zero(), Vector2.Zero(), metadata)
        this.prefab = GreyveinThornBatch.prefab
    }

    render() {
        const {x, y, z} = this.renderPosition
        GreyveinThornBatch.add(Matrix.RotationY(this.yaw).setTranslationFromFloats(x, y, z), this)
    }

    getContactShadowSize() {
        return {width: 1.75, depth: 1.65}
    }
}

abstract class MasonryCemeteryObject extends CemeteryObject {
    private groundBoxIndex = -1
    private groundBoxY = 0

    constructor(type: number, position: Vector3, material: Vector2, accentMaterial: Vector2, metadata?: CemeteryObjectMetadata) {
        super(type, position, material, accentMaterial, metadata)
        this.prefab = MasonryBatch.prefab
    }

    protected addGroundBox(matrix: Matrix, material: Vector2) {
        this.groundBoxIndex = TaperedBlocksWithoutSun.prefab!.matrices.length
        this.groundBoxY = matrix.m[13]
        TaperedBlocksWithoutSun.addWeatheredBox(matrix, material, this.position, this.wear)
    }

    override clearRenderMatrixCapture() {
        super.clearRenderMatrixCapture()
        this.groundBoxIndex = -1
    }

    override applyDeleteBounceOffset(offset: number) {
        const meshes = super.applyDeleteBounceOffset(offset)
        const batch = TaperedBlocksWithoutSun.prefab
        if (this.groundBoxIndex >= 0 && batch?.matrixBuffer.length) {
            batch.matrixBuffer[this.groundBoxIndex * 16 + 13] = this.groundBoxY + offset
            meshes.push(batch.mesh)
        }
        return meshes
    }
}

export class CemeteryHeadstone extends MasonryCemeteryObject {
    private readonly fallen: boolean
    private readonly arched: boolean
    private readonly baseSize: readonly [number, number, number]
    private readonly heading: number
    private readonly slab: Matrix
    private readonly seed: number
    private readonly roughness: number
    private readonly inscription?: Matrix
    private readonly cross: Matrix[] = []
    private archedIndex = -1
    private archedBaseY = 0

    constructor(type: number, position: Vector3, accentMaterial: Vector2, metadata?: CemeteryObjectMetadata) {
        super(type, position, Vector2.Zero(), accentMaterial, metadata)
        const variation = createStaticVariation(MyPlayer.worldId, position, type)
        this.fallen = type === 336
        if (this.fallen) this.prefab = MasonryWithoutSun.prefab
        const low = variation.unit(18) < 0.33
        this.baseSize = low ? [0.78, 0.14, 0.46] : [0.82, 0.16, 0.48]
        this.arched = variation.unit(0) < 0.5
        this.seed = variation.unit(16)
        this.roughness = 0.18 + variation.unit(17) * 0.16
        this.heading = this.fallen ? variation.unit(1) * Math.PI * 2 : this.yaw + variation.signed(1) * 0.19
        const pitch = (this.fallen ? -Math.PI / 2 : 0) + variation.signed(2) * 0.055
        const frame = Matrix.RotationYawPitchRoll(this.heading, pitch, variation.signed(3) * 0.075)
        const x = variation.signed(4) * 0.026, z = -0.02 + variation.signed(5) * 0.025
        const width = (low ? 0.56 : 0.62) + variation.signed(6) * 0.065
        const height = (low ? 0.64 : 0.93) + variation.signed(7) * 0.105
        const depth = 0.2 + variation.signed(8) * 0.035
        const slabShape = Matrix.FromValues(
            width, variation.signed(9) * 0.047, 0, 0,
            variation.signed(10) * 0.068, height, 0, 0,
            0, 0, depth, 0,
            0, height / 2 - 0.05, 0, 1,
        )
        if (this.fallen) layStoneOnGround(frame, slabShape, x, z)
        else frame.setTranslationFromFloats(x, 0.5 + this.baseSize[1], z)
        this.slab = slabShape.multiply(frame)

        const decorate = (part: Matrix, x: number, y: number, z: number) => {
            const point = Vector3.TransformCoordinates(new Vector3(x, y, z), slabShape)
            return part.setTranslationFromFloats(point.x, point.y, point.z).multiply(frame)
        }
        if (!low || variation.unit(11) < 0.45) {
            this.inscription = decorate(Matrix.Scaling(width * (0.43 + variation.unit(12) * 0.12), 0.035, 0.028)
                .multiply(Matrix.RotationZ(variation.signed(13) * 0.05)), 0, 0.1, 0.49)
        }
        if (variation.unit(14) < (low ? 0.62 : 0.18)) {
            const crossHeight = 0.32 + variation.unit(15) * 0.12
            const crossWidth = crossHeight * 0.8
            const crossBase = 0.5 - 0.025 / height
            this.cross.push(
                decorate(Matrix.Scaling(0.08, crossHeight, 0.09), 0, crossBase + crossHeight / (2 * height), 0),
                decorate(Matrix.Scaling(crossWidth, 0.072, 0.09), 0, crossBase + crossHeight * 0.64 / height, 0),
            )
        }
    }

    render() {
        if (!this.fallen) addMasonryPedestal(this, this.baseSize, this.heading)
        const slab = placeStaticPart(this.slab, this.renderPosition)
        const rectangular = this.fallen ? MasonryWithoutSun : MasonryBatch
        const arched = this.fallen ? ArchedMasonryWithoutSun : ArchedMasonryBatch
        const batch = this.arched ? arched : rectangular
        const index = batch.add(slab, this.position, this.seed, false, this.roughness, true, false, 'headstone')
        if (this.arched) {
            this.archedIndex = index
            this.archedBaseY = slab.m[13]
        }
        for (const part of this.cross) {
            rectangular.add(placeStaticPart(part, this.renderPosition), this.position, this.seed, false, this.roughness, true, false, 'headstone')
        }
        if (this.inscription) {
            const matrix = placeStaticPart(this.inscription, this.renderPosition)
            if (this.fallen) this.addGroundBox(matrix, this.accentMaterial)
            else WorldRenderer.addWeatheredBlock(matrix, this.accentMaterial, this.position, this.wear)
        }
    }

    appendContactShadowFootprints(footprints: ContactShadowFootprint[], height: number) {
        if (this.fallen) appendBoxContactShadow(footprints, this.slab, this.renderPosition, height, 0.28)
    }

    clearRenderMatrixCapture() {
        super.clearRenderMatrixCapture()
        this.archedIndex = -1
    }

    applyDeleteBounceOffset(offset: number) {
        const meshes = super.applyDeleteBounceOffset(offset)
        const batch = (this.fallen ? ArchedMasonryWithoutSun : ArchedMasonryBatch).prefab
        if (this.archedIndex >= 0 && batch?.matrixBuffer.length) {
            batch.matrixBuffer[this.archedIndex * 16 + 13] = this.archedBaseY + offset
            meshes.push(batch.mesh)
        }
        return meshes
    }
}

const CROSS_BASE = [0.72, 0.18, 0.58] as const
const CROSS_UPPER_BASE = [0.42, 0.27, 0.38] as const
const CEMETERY_CROSS_TYPE = 322

export class CemeteryCross extends MasonryCemeteryObject {
    private readonly fallen: boolean
    private readonly heading: number
    private readonly scale: number
    private readonly stones: {matrix: Matrix, seed: number, roughness: number}[] = []

    constructor(type: number, position: Vector3, metadata?: CemeteryObjectMetadata) {
        super(type, position, Vector2.Zero(), Vector2.Zero(), metadata)
        const variation = createStaticVariation(MyPlayer.worldId, position, CEMETERY_CROSS_TYPE)
        this.fallen = type === 335
        if (this.fallen) this.prefab = MasonryWithoutSun.prefab
        this.scale = 0.75 + variation.unit(0, 14) * 0.35
        this.heading = this.fallen ? variation.unit(0) * Math.PI * 2 : this.yaw + variation.signed(0) * 0.18
        const pitch = (this.fallen ? -Math.PI / 2 : 0) + variation.signed(0, 1) * 0.045
        const frame = Matrix.Scaling(this.scale, this.scale, this.scale)
            .multiply(Matrix.RotationYawPitchRoll(this.heading, pitch, variation.signed(0, 2) * 0.065))
        const x = variation.signed(0, 3) * 0.027, z = variation.signed(0, 4) * 0.027
        const height = 1.45 + variation.signed(1, 5) * 0.10
        const width = 0.20 + variation.signed(1, 6) * 0.022
        const depth = 0.20 + variation.signed(1, 7) * 0.025
        const shaft = Matrix.Scaling(width, height, depth).setTranslationFromFloats(0, height / 2 - 0.05, 0)
        if (this.fallen) layStoneOnGround(frame, shaft, x, z)
        else frame.setTranslationFromFloats(x, 0.5 + (CROSS_BASE[1] + CROSS_UPPER_BASE[1]) * this.scale, z)

        if (!this.fallen && variation.unit(0, 21) < 0.42) {
            this.secondaryPrefab = WheelCrossBatch.prefab!
            const h = height + 0.11
            const matrix = Matrix.Scaling(0.94, h, depth).setTranslationFromFloats(0, h / 2 - 0.025, 0)
            this.stones.push({matrix: matrix.multiply(frame), seed: variation.unit(0, 12), roughness: 0.045})
            return
        }

        const armWidth = 0.82 + variation.signed(2, 5) * 0.09
        const arm = Matrix.Scaling(armWidth, width * (0.86 + variation.unit(2, 6) * 0.24), depth * 0.92)
            .multiply(Matrix.RotationYawPitchRoll(variation.signed(2, 7) * 0.055, variation.signed(2, 8) * 0.045,
                variation.signed(2, 9) * 0.08))
            .setTranslationFromFloats(variation.signed(2, 10) * 0.035, height * 0.63 + variation.signed(2, 11) * 0.04, 0)
        for (const [part, matrix] of [shaft, arm].entries()) {
            this.stones.push({matrix: matrix.multiply(frame), seed: variation.unit(part, 12),
                roughness: 0.18 + variation.unit(part, 13) * 0.20})
        }
    }

    render() {
        if (!this.fallen) {
            const scale = this.scale
            addMasonryPedestal(this,
                [CROSS_BASE[0] * scale, CROSS_BASE[1] * scale, CROSS_BASE[2] * scale], this.heading,
                [CROSS_UPPER_BASE[0] * scale, CROSS_UPPER_BASE[1] * scale, CROSS_UPPER_BASE[2] * scale])
        }
        const batch = this.fallen ? MasonryWithoutSun : this.secondaryPrefab ? WheelCrossBatch : MasonryBatch
        for (const {matrix, seed, roughness} of this.stones) {
            batch.add(placeStaticPart(matrix, this.renderPosition), this.position, seed, false, roughness, true, false, 'headstone')
        }
    }

    appendContactShadowFootprints(footprints: ContactShadowFootprint[], height: number) {
        if (!this.fallen) return
        for (const {matrix} of this.stones) appendBoxContactShadow(footprints, matrix, this.renderPosition, height, 0.26)
    }
}

export class CemeteryCrossPedestal extends MasonryCemeteryObject {
    constructor(type: number, position: Vector3, metadata?: CemeteryObjectMetadata) {
        super(type, position, Vector2.Zero(), Vector2.Zero(), metadata)
    }

    render() {
        addMasonryPedestal(this, CROSS_BASE, this.yaw, CROSS_UPPER_BASE)
    }

    getPlacementSurfaceHeight() {
        return CROSS_BASE[1] + CROSS_UPPER_BASE[1]
    }
}

export class StoneTomb extends MasonryCemeteryObject {
    private readonly body: Matrix
    private readonly relief: Matrix[]
    private readonly seed: number

    constructor(type: number, position: Vector3, metadata?: CemeteryObjectMetadata) {
        super(type, position, Vector2.Zero(), Vector2.Zero(), metadata)
        this.prefab = SarcophagusBatch.prefab
        this.secondaryPrefab = MasonryWithoutSun.prefab!
        const variation = createStaticVariation(MyPlayer.worldId, position, type)
        this.seed = variation.unit(0)
        const frame = Matrix.RotationY(this.yaw)
        this.body = Matrix.Scaling(0.92, 0.769, 1.82).setTranslationFromFloats(0, 0.8845, 0).multiply(frame)
        const width = 0.115 + variation.unit(1) * 0.03
        const part = (w: number, d: number, x: number, z: number) =>
            Matrix.Scaling(w, 0.055, d).setTranslationFromFloats(x, 1.29, z).multiply(frame)
        this.relief = [part(width, 1.09, 0, 0)]
        for (const side of [-1, 1]) this.relief.push(part(0.20, width, side * (0.10 + width / 2), -0.21))
    }

    render() {
        SarcophagusBatch.add(placeStaticPart(this.body, this.renderPosition), this.position, this.seed,
            false, 0, true, false, 'graveCover')
        for (const matrix of this.relief) {
            MasonryWithoutSun.add(placeStaticPart(matrix, this.renderPosition), this.position, this.seed, false, 0, true, false, 'polished')
        }
    }

    appendContactShadowFootprints(footprints: ContactShadowFootprint[], height: number) {
        appendBoxContactShadow(footprints, this.body, this.renderPosition, height, 0.44)
    }
}

export class CemeteryMourner extends MasonryCemeteryObject {
    private readonly figure: Matrix
    private readonly seed: number

    constructor(type: number, position: Vector3, metadata: CemeteryObjectMetadata) {
        super(type, position, Vector2.Zero(), Vector2.Zero(), metadata)
        this.status.monument = 'mourner'
        this.secondaryPrefab = MournerBatch.prefab!
        this.seed = createStaticVariation(MyPlayer.worldId, position, type).unit(0)
        this.figure = Matrix.Scaling(0.9, 1.83, 0.95).multiply(Matrix.RotationY(this.yaw))
            .setTranslationFromFloats(0, 0.5 + 0.45 + 1.83 / 2, 0)
    }

    render() {
        addMasonryPedestal(this, [0.98, 0.18, 0.98], this.yaw, [0.87, 0.28, 0.87])
        MournerBatch.add(placeStaticPart(this.figure, this.renderPosition), this.position, this.seed, false, 0, true, false, 'headstone')
    }
}

export class CemeteryObelisk extends MasonryCemeteryObject {
    private readonly base: readonly [number, number, number]
    private readonly upperBase: readonly [number, number, number]
    private readonly heading: number
    private readonly stones: {matrix: Matrix, seed: number, roughness: number}[] = []
    private readonly cap: Matrix

    constructor(type: number, position: Vector3, metadata?: CemeteryObjectMetadata) {
        super(type, position, Vector2.Zero(), Vector2.Zero(), metadata)
        this.secondaryPrefab = PyramidalMasonryBatch.prefab!
        const variation = createStaticVariation(MyPlayer.worldId, position, type)
        this.heading = this.yaw + variation.signed(0, 5) * 0.14
        const rotation = Matrix.RotationY(this.heading)
        const baseSize = 0.86 + variation.signed(0, 6) * 0.056
        const upperSize = 0.66 + variation.signed(1, 6) * 0.042
        this.base = [baseSize, 0.19 + variation.signed(0, 7) * 0.025, baseSize]
        this.upperBase = [upperSize, 0.25 + variation.signed(1, 7) * 0.03, upperSize]
        const pedestalTop = this.base[1] + this.upperBase[1]
        const courseCount = variation.unit(2, 1) < 0.55 ? 5 : 4
        const shaftHeight = 1.6 + variation.signed(2, 2) * 0.13
        const shaftWidth = upperSize * (0.81 + variation.unit(2, 3) * 0.08)
        const topWidth = shaftWidth * (0.61 + variation.unit(2, 4) * 0.09)
        const depthRatio = 0.91 + variation.unit(2, 5) * 0.12
        const splitPhase = variation.unit(2, 6) < 0.5 ? 0 : 1
        const courseFrame = (level: number) => Matrix.RotationY(variation.signed(level, 11) * 0.062)
            .setTranslationFromFloats(variation.signed(level, 12) * 0.013, 0, variation.signed(level, 13) * 0.013)
            .multiply(rotation)

        let foot = pedestalTop
        for (let level = 0; level < courseCount; level++) {
            const fraction = level / (courseCount - 1)
            const width = shaftWidth + (topWidth - shaftWidth) * fraction
            const depth = width * depthRatio
            const lastCourse = level === courseCount - 1
            const top = pedestalTop + shaftHeight * (level + 1) / courseCount
                + (lastCourse ? 0 : variation.signed(level, 14) * 0.044)
            const frame = courseFrame(level)
            const addStone = (w: number, d: number, x: number, z: number) => {
                const part = this.stones.length + 3
                const matrix = Matrix.Scaling(w, top - foot + 0.008, d)
                    .setTranslationFromFloats(x, 0.5 + (foot + top) / 2, z).multiply(frame)
                this.stones.push({matrix, seed: variation.unit(part), roughness: 0.14 + variation.unit(part, 15) * 0.19})
            }
            if (lastCourse || (level === courseCount - 2 && variation.unit(level, 16) < 0.55)) {
                addStone(width, depth, 0, 0)
            } else {
                // Swap the joint direction on each course and stagger the split.
                const alongX = (level + splitPhase) % 2 === 0
                const span = alongX ? width : depth
                const joint = variation.signed(level, 17) * span * 0.18
                for (const [start, end] of [[-span / 2, joint], [joint, span / 2]]) {
                    const length = end - start - 0.004
                    const center = (start + end) / 2
                    if (alongX) addStone(length, depth, center, 0)
                    else addStone(width, length, 0, center)
                }
            }
            foot = top
        }
        const capHeight = 0.19 + variation.unit(2, 8) * 0.085
        this.cap = Matrix.Scaling(topWidth * 0.97, capHeight, topWidth * depthRatio * 0.97)
            .setTranslationFromFloats(0, 0.5 + foot + capHeight / 2 - 0.008, 0)
            .multiply(courseFrame(courseCount - 1))
    }

    render() {
        addMasonryPedestal(this, this.base, this.heading, this.upperBase)
        for (const {matrix, seed, roughness} of this.stones) {
            MasonryBatch.add(placeStaticPart(matrix, this.renderPosition), this.position, seed, false, roughness,
                true, false, 'headstone')
        }
        const {seed} = this.stones[this.stones.length - 1]
        PyramidalMasonryBatch.add(placeStaticPart(this.cap, this.renderPosition), this.position, seed, false, 0.10,
            false, false, 'headstone')
    }
}

const TALL_PEDESTAL_BASE = [0.92, 0.18, 0.92] as const
const TALL_PEDESTAL_HEIGHT = 1.12
const TALL_PEDESTAL_UPPER = [0.86, TALL_PEDESTAL_HEIGHT - TALL_PEDESTAL_BASE[1], 0.86] as const

export class CemeteryPedestal extends MasonryCemeteryObject {
    hasEmberBowl = false

    constructor(type: number, position: Vector3, metadata?: CemeteryObjectMetadata) {
        super(type, position, Vector2.Zero(), Vector2.Zero(), metadata)
    }

    render() {
        addMasonryPedestal(this, TALL_PEDESTAL_BASE, this.yaw, TALL_PEDESTAL_UPPER, this.hasEmberBowl)
    }

    getPlacementSurfaceHeight(): number {
        return TALL_PEDESTAL_HEIGHT
    }
}

export class StoneFrameGrave extends MasonryCemeteryObject {
    private readonly stones: {matrix: Matrix, seed: number, roughness: number}[] = []

    constructor(type: number, position: Vector3, cavityMaterial: Vector2, metadata?: StoneFrameGraveMetadata) {
        super(type, position, cavityMaterial, Vector2.Zero(), metadata)
        this.prefab = MasonryWithoutSun.prefab
        const displaced = metadata?.displaced === true
        this.status = {facing: this.facing, displaced}
        const variation = createStaticVariation(MyPlayer.worldId, position, type)
        const frame = Matrix.RotationY(this.yaw)
        const addStone = (width: number, height: number, depth: number, x: number, y: number, z: number,
            yaw: number, tilt: number) => {
            const part = this.stones.length
            const matrix = Matrix.Scaling(width, height, depth)
                .multiply(Matrix.RotationYawPitchRoll(yaw, variation.signed(part, 1) * tilt, variation.signed(part, 2) * tilt))
                .setTranslationFromFloats(x, 0.5 + y, z)
                .multiply(frame)
            this.stones.push({matrix, seed: variation.unit(part), roughness: 0.24 + variation.unit(part, 3) * 0.24})
        }
        for (const side of [-1, 1]) {
            const joints = [-0.74, variation.signed(side, 4) * 0.15, 0.74]
            for (let i = 1; i < joints.length; i++) {
                const part = this.stones.length
                const height = 0.17 + variation.signed(part, 6) * 0.026
                addStone(0.13 + variation.signed(part, 7) * 0.017, height, joints[i] - joints[i - 1] - 0.009,
                    side * (0.384 + variation.signed(part, 8) * 0.013), height / 2, (joints[i] + joints[i - 1]) / 2,
                    variation.signed(part, 9) * 0.055, 0.042)
            }
        }
        for (const side of [-1, 1]) {
            const part = this.stones.length
            const height = 0.17 + variation.signed(part, 6) * 0.026
            addStone(0.89, height, 0.135 + variation.signed(part, 7) * 0.016,
                0, height / 2, side * (0.793 + variation.signed(part, 8) * 0.012),
                variation.signed(part, 9) * 0.045, 0.035)
        }
        const shiftSide = variation.signed(0, 11) < 0 ? -1 : 1
        const slabHeight = 0.12 + variation.signed(0, 12) * 0.024
        addStone(0.73 + variation.signed(0, 13) * 0.045, slabHeight, 1.49 + variation.signed(0, 14) * 0.065,
            displaced ? shiftSide * (0.15 + variation.unit(0, 15) * 0.07) : variation.signed(0, 15) * 0.025,
            0.31 - slabHeight / 2, variation.signed(0, 16) * (displaced ? 0.10 : 0.035),
            displaced ? shiftSide * (0.11 + variation.unit(0, 17) * 0.08) : variation.signed(0, 17) * 0.045,
            displaced ? 0.052 : 0.018)
    }

    render() {
        this.addGroundBox(Matrix.Scaling(0.68, 0.05, 1.42).multiply(Matrix.RotationY(this.yaw))
            .setTranslationFromFloats(this.renderPosition.x, this.renderPosition.y + 0.535, this.renderPosition.z), this.material)
        for (const [index, {matrix, seed, roughness}] of this.stones.entries()) {
            const cover = index === this.stones.length - 1
            MasonryWithoutSun.add(placeStaticPart(matrix, this.renderPosition), this.position, seed, false, roughness,
                true, false, cover ? 'graveCover' : 'graveFrame')
        }
    }

    appendContactShadowFootprints(footprints: ContactShadowFootprint[], height: number) {
        for (const {matrix} of this.stones) appendBoxContactShadow(footprints, matrix, this.renderPosition, height, 0.24)
    }

    getWalkableHeight(): number {
        return 0.3
    }
}

// Bar count for a two-tile span. Keep the stone sill at 0.44 at every detail level.
const fenceProfiles = {
    HIGH: {tops: [0.215, 0.44], bars: 5},
    MEDIUM: {tops: [0.44], bars: 4},
    LOW: {tops: [0.44], bars: 3},
} as const

export class CemeteryIronFence extends OrientedWall {
    readonly legacy: boolean
    private resolvedCorner?: CemeteryFenceCorner
    private layout?: ReturnType<CemeteryIronFence['buildLayout']>
    private spanRise = 0
    private joins: [CemeteryIronFence | undefined, CemeteryIronFence | undefined] = [undefined, undefined]
    private joinRises: [number, number] = [0, 0]

    constructor(type: number, position: Vector3, steel: Vector2, metadata?: CemeteryFenceMetadata) {
        super(type, position, steel, FenceMasonry.prefab, metadata)
        this.secondaryPrefab = FenceSpears.prefab!
        this.legacy = isLegacyCemeteryFence(metadata)
        if (isCemeteryFenceCorner(metadata?.corner)) {
            this.status.corner = metadata.corner
            this.setResolvedFenceCorner(metadata.corner)
        } else if (!this.legacy) {
            this.status.length = 2
        }
        this.renderPosition.x = position.x + (this.getSizeX() - 1) / 2
        this.renderPosition.z = position.z + (this.getSizeZ() - 1) / 2
    }

    override getSizeX() { return cemeteryFenceSize(this.status, 'X') }
    override getSizeZ() { return cemeteryFenceSize(this.status, 'Z') }

    get hasLegacyCorner() { return this.legacy && !!this.cornerDirections }

    setResolvedFenceCorner(corner: CemeteryFenceCorner) {
        if (this.resolvedCorner === corner) return
        this.resolvedCorner = corner
        this.setCornerDirections([...cemeteryFenceArms(corner)])
    }

    override setCornerDirections(directions: [WallDirection, WallDirection] | null) {
        super.setCornerDirections(directions)
        this.layout = undefined
    }

    getFenceEnds() {
        const {x, z} = this.position
        const dx = Number(this.orientation === 'X'), dz = 1 - dx
        const [start, end] = this.cornerDirections ?? [{x: -dx, z: -dz}, {x: dx, z: dz}]
        return [{x, z, direction: start}, {
            x: x + this.getSizeX() - 1, z: z + this.getSizeZ() - 1, direction: end,
        }] as const
    }

    setFenceJoins(start?: CemeteryIronFence, end?: CemeteryIronFence) {
        if (this.joins[0] === start && this.joins[1] === end) return
        this.joins = [start, end]
        this.layout = undefined
    }

    prepareFenceLayout(groundHeight: (x: number, z: number) => number) {
        const [start, end] = this.getFenceEnds()
        const y = this.renderPosition.y
        const groundRise = (x: number, z: number) => {
            const delta = groundHeight(x, z) - y
            return Math.abs(delta) > 0.045 ? delta : 0
        }
        const rise = this.getSize() === 2 ? groundRise(end.x, end.z) : 0
        const joinRise = (index: 0 | 1, {x, z, direction}: typeof start) => {
            const neighbor = this.joins[index]
            if (!neighbor) return 0
            if (this.cornerDirections) {
                // A corner owns the connector to a straight. Two corners use the positive arm.
                if (neighbor.cornerDirections && direction.x + direction.z < 0) return 0
            } else if (index === 1 || neighbor.cornerDirections) {
                return 0
            }
            return groundRise(x + direction.x, z + direction.z)
        }
        const startRise = joinRise(0, start), endRise = joinRise(1, end)
        if (rise === this.spanRise && startRise === this.joinRises[0] && endRise === this.joinRises[1]) return
        this.spanRise = rise
        this.joinRises = [startRise, endRise]
        this.layout = undefined
    }

    override isObjectInCollision(x: number, z: number, size: number) {
        return this.resolvedCorner ? intersectsCemeteryFenceCorner(this.resolvedCorner, x - this.position.x, z - this.position.z,
            size / 2, 0.5 - this.getCollisionTolerance()) : super.isObjectInCollision(x, z, size)
    }

    private buildLayout(detail: keyof typeof fenceProfiles) {
        const variation = createStaticVariation(MyPlayer.worldId, this.position, this.type)
        const stones: {matrix: Matrix, seed: number, top: boolean, dressed?: {row: number, glowTop: false}}[] = []
        const rails: Matrix[] = [], spears: Matrix[] = []
        const baseWidth = 0.42
        const stone = (length: number, height: number, depth: number, x: number, y: number, z: number,
            yaw: number, top: boolean) => {
            const part = stones.length
            const matrix = Matrix.Scaling(length, height, depth)
                .multiply(Matrix.RotationYawPitchRoll(yaw + variation.signed(part, 1) * 0.055,
                    variation.signed(part, 2) * 0.032, variation.signed(part, 3) * 0.032))
                .setTranslationFromFloats(x, y + 0.5, z)
            stones.push({matrix, seed: variation.unit(part), top})
        }
        const post = (x: number, z: number, yaw: number, y = 0, extraHeight = 0) => {
            const part = stones.length
            const top = 2.13 + extraHeight
            const joint = 1.27 + extraHeight / 2 + variation.signed(part, 4) * 0.07
            const rotation = Matrix.RotationY(yaw + variation.signed(part, 1) * 0.055)
            const seed = variation.unit(part)
            const dressed = {row: stoneAtlasRow(false, seed), glowTop: false} as const
            const course = (width: number, bottom: number, top: number, exposed: boolean) => {
                const matrix = Matrix.Scaling(width, top - bottom, width).multiply(rotation)
                    .setTranslationFromFloats(x, y + (bottom + top) / 2 + 0.5, z)
                stones.push({matrix, seed, top: exposed, dressed})
            }
            if (detail !== 'HIGH') {
                course(0.26, 0.41, top, true)
                return
            }
            // Aligned faces and a small inset keep the upper course from overhanging the joint.
            course(0.265, 0.41, joint, false)
            course(0.251, joint - 0.008, top, true)
        }
        const grille = ({x: dx, z: dz}: WallDirection, start: number, end: number, bars: number, offsetY = 0,
            startGap = 1, endGap = 1) => {
            const yaw = dx !== 0 ? 0 : Math.PI / 2
            const part = (length: number, height: number, depth: number, along: number, y: number, rotation = yaw) =>
                Matrix.Scaling(length, height, depth).multiply(Matrix.RotationY(rotation))
                    .setTranslationFromFloats(dx * along, y + offsetY + 0.5, dz * along)
            for (const y of [0.73, 1.5]) rails.push(part(end - start, 0.065, 0.075, (start + end) / 2, y))
            const spacing = (end - start) / (bars - 1 + startGap + endGap)
            for (let i = 0; i < bars; i++) {
                const along = start + spacing * (i + startGap)
                spears.push(part(0.12, 1.65, 0.12, along, 1.245))
            }
        }
        const steppedGrilleJoin = (x: number, z: number, yaw: number, rise: number) => {
            spears.push(Matrix.Scaling(0.12, 1.65 + Math.abs(rise), 0.12).multiply(Matrix.RotationY(yaw))
                .setTranslationFromFloats(x, 1.745 + rise / 2, z))
        }
        const axis = this.orientation === 'X' ? {x: 1, z: 0} : {x: 0, z: 1}
        const yaw = axis.x ? 0 : Math.PI / 2
        const span = this.getSize()
        const {tops: courses, bars} = fenceProfiles[detail]
        const halfBars = Math.floor(bars / 2)
        for (const [row, top] of courses.entries()) {
            const foot = courses[row - 1] ?? -0.024
            const y = (foot + top) / 2
            const exposed = row === courses.length - 1
            if (this.cornerDirections) {
                const centerWidth = baseWidth + (row % 2 === 0 ? 0.045 : -0.015)
                stone(centerWidth, top - foot + 0.012, centerWidth, 0, y, 0, 0, exposed)
                for (const {x, z} of this.cornerDirections) {
                    const start = centerWidth / 2 - 0.015
                    const along = (0.5 + start) / 2
                    stone(0.5 - start + 0.006, top - foot + 0.012, baseWidth,
                        x * along, y, z * along, x ? 0 : Math.PI / 2, exposed)
                }
            } else {
                const course = (from: number, to: number, count: number, offsetY: number) => {
                    let start = from
                    for (let i = 1; i <= count; i++) {
                        const part = stones.length
                        const end = i === count ? to : from + (to - from) * i / count + variation.signed(part, 4) * 0.044
                        const along = (start + end) / 2
                        const offset = variation.signed(part, 5) * 0.008
                        stone(end - start + 0.004, top - foot + 0.012, baseWidth + variation.signed(part, 6) * 0.027,
                            axis.x * along + axis.z * offset, y + offsetY, axis.z * along + axis.x * offset, yaw, exposed)
                        start = end
                    }
                }
                if (this.spanRise) {
                    course(-1, 0, 1 + row % 2, 0)
                    course(0, 1, detail === 'HIGH' ? 1 + (row + 1) % 2 : 1, this.spanRise)
                } else {
                    course(-span / 2, span / 2, detail === 'LOW' ? 1 : span + row % 2, 0)
                }
            }
        }
        if (this.cornerDirections) {
            post(0, 0, yaw)
            for (const [index, direction] of this.cornerDirections.entries()) {
                const joined = this.joins[index]
                grille(direction, 0, joined ? 0.5 : 0.52, 1)
                const rise = this.joinRises[index]
                if (rise) steppedGrilleJoin(direction.x * 0.5, direction.z * 0.5, direction.x ? 0 : Math.PI / 2, rise)
            }
        } else {
            const [startJoin, endJoin] = this.joins
            const start = -span / 2 + (startJoin ? 0 : 0.115)
            const end = span / 2 - (endJoin ? 0 : 0.115)
            // At a straight-to-straight seam, the section on the positive side owns the shared post.
            if (!startJoin?.cornerDirections) {
                const rise = this.joinRises[0]
                post(axis.x * start, axis.z * start, yaw, Math.min(0, rise), Math.abs(rise))
            }
            if (!endJoin) post(axis.x * end, axis.z * end, yaw, this.spanRise)
            const startGap = startJoin?.cornerDirections ? 0.5 : 1
            const endGap = endJoin?.cornerDirections ? 0.5 : 1
            if (this.spanRise) {
                grille(axis, start, 0, halfBars, 0, startGap)
                grille(axis, 0, end, halfBars, this.spanRise, 1, endGap)
                steppedGrilleJoin(0, 0, yaw, this.spanRise)
            } else {
                grille(axis, start, end, span === 2 ? bars : halfBars, 0, startGap, endGap)
            }
        }
        return {detail, stones, rails, spears}
    }

    render() {
        const detail = Settings.isDetalLevelLow() ? 'LOW' : Settings.isDetailLevelMedium() ? 'MEDIUM' : 'HIGH'
        if (this.layout?.detail !== detail) this.layout = this.buildLayout(detail)
        const {stones, rails, spears} = this.layout
        const origin = this.renderPosition
        const alongX = this.orientation === 'X'
        const endAnchor = this.spanRise ? new Vector3(this.position.x + Number(alongX), origin.y + this.spanRise,
            this.position.z + Number(!alongX)) : this.position
        for (const {matrix, seed, top, dressed} of stones) {
            const anchor = matrix.m[alongX ? 12 : 14] > 0 ? endAnchor : this.position
            FenceMasonry.add(placeStaticPart(matrix, origin), anchor, seed, false, dressed ? 0 : 0.27, top, false, dressed ?? 'wellBase')
        }
        for (const matrix of rails) {
            WorldRenderer.block1!.matrices.push(placeStaticPart(matrix, origin))
            WorldRenderer.block1!.uvData.push(this.material)
        }
        for (const matrix of spears) FenceSpears.add(placeStaticPart(matrix, origin), this.material)
    }
}
