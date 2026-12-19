import { Matrix, Vector2, Vector3 } from '@babylonjs/core'
import { fittedBlockUV, FrostmereCampWood } from '@/babylon/materials'
import { MyPlayer } from '@/data/myPlayer'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { BaseStaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { normalizeWalkableBlockWidth } from '@game/world/statics/walkableBlock'
import { createStaticVariation, placeStaticPart } from '../staticVariation'
import { createHorizontalWoodMatrix } from '../staticWoodShape'

export type WalkableBlockMaterial = 'WOOD' | 'STONE_GRAY' | 'STONE_RED'

export interface WalkableBlockMetadata {
    surfaceHeight?: number
    width?: number
    widthX?: number
    widthZ?: number
    material?: WalkableBlockMaterial
}

export class WalkableBlock extends BaseStaticObject {
    private readonly parts: {matrix: Matrix, uv: Vector2}[] = []
    private readonly surfaceHeight: number
    readonly widthX: number
    readonly widthZ: number

    constructor(type: number, position: Vector3, material: Vector2, metadata?: WalkableBlockMetadata) {
        super(type, position, 0, fittedBlockUV(material), null)
        this.surfaceHeight = metadata?.surfaceHeight === 0.5 ? 0.5 : 1
        this.widthX = normalizeWalkableBlockWidth(metadata?.widthX ?? metadata?.width)
        this.widthZ = normalizeWalkableBlockWidth(metadata?.widthZ ?? metadata?.width)
        this.status = {
            surfaceHeight: this.surfaceHeight,
            widthX: this.widthX,
            widthZ: this.widthZ,
            material: metadata?.material ?? 'WOOD',
        }
        if (this.status.material === 'WOOD') this.buildPlatform()
        else this.parts.push({
            matrix: Matrix.Scaling(this.widthX, this.surfaceHeight, this.widthZ)
                .setTranslationFromFloats(0, 0.5 + this.surfaceHeight / 2, 0),
            uv: this.material,
        })
    }

    private buildPlatform() {
        const variation = createStaticVariation(MyPlayer.worldId, this.position, this.type)
        const pale = fittedBlockUV(FrostmereCampWood.pale)
        const width = Math.min(this.widthX, this.widthZ)
        const length = Math.max(this.widthX, this.widthZ)
        const frame = Matrix.RotationY(this.widthX > this.widthZ ? Math.PI / 2 : 0)
        const add = (part: Matrix, x: number, y: number, z: number, uv = this.material) => {
            const matrix = part.setTranslationFromFloats(x, y + 0.5, z).multiply(frame)
            this.parts.push({matrix, uv})
        }

        const deck = this.surfaceHeight - 0.105
        const beam = this.surfaceHeight === 1 ? 0.32 : 0.14
        const postHeight = deck - beam
        const postX = width / 2 - 0.12
        const postZ = length / 2 - 0.12
        for (const side of [-1, 1]) {
            for (const end of [-1, 1]) {
                add(Matrix.Scaling(0.16, postHeight, 0.16), side * postX, postHeight / 2, end * postZ)
            }
            add(createHorizontalWoodMatrix(length - 0.06, 0.17, beam, false, 0), side * postX, deck - beam / 2, 0)
            add(createHorizontalWoodMatrix(width - 0.12, 0.09, 0.12, true, 0), 0, postHeight - 0.07, side * (postZ + 0.05))
            if (this.surfaceHeight === 1) {
                const rise = 0.54
                const brace = createHorizontalWoodMatrix(Math.hypot(postZ * 2, rise), 0.05, 0.105, false, 0)
                    .multiply(Matrix.RotationX(side * Math.atan2(rise, postZ * 2)))
                add(brace, side * (postX + 0.09), 0.37, 0)
            }
        }

        // Keep the walking surface level while varying the cuts and the seams.
        const count = Math.round(length / 0.235)
        let edge = -length / 2
        for (let i = 0; i < count; i++) {
            const next = i === count - 1 ? length / 2
                : length * ((i + 1) / count - 0.5) + variation.signed(i) * 0.017
            const span = width - 0.018 * variation.unit(i, 1)
            add(createHorizontalWoodMatrix(span, next - edge - 0.012, 0.105, true, 0),
                0, deck + 0.0525, (edge + next) / 2, variation.unit(i, 2) < 0.3 ? pale : this.material)
            edge = next
        }
    }

    render() {
        for (const {matrix, uv} of this.parts) {
            WorldRenderer.addTerrainContactBlock(placeStaticPart(matrix, this.renderPosition), uv, true,
                undefined, 'walkableEdges', undefined, undefined, this.renderPosition)
        }
    }

    getContactShadowSize() {
        return {width: this.widthX, depth: this.widthZ}
    }

    getWalkableHeight(): number {
        return this.surfaceHeight
    }
}
