import { Matrix, Vector2, Vector3 } from '@babylonjs/core'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { BaseStaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { normalizeWalkableBlockWidth } from '@game/world/statics/walkableBlock'

export type WalkableBlockMaterial = 'WOOD' | 'STONE_GRAY' | 'STONE_RED'

export interface WalkableBlockMetadata {
    surfaceHeight?: number
    width?: number
    widthX?: number
    widthZ?: number
    material?: WalkableBlockMaterial
}

export class WalkableBlock extends BaseStaticObject {
    private readonly surfaceHeight: number
    readonly widthX: number
    readonly widthZ: number

    constructor(type: number, position: Vector3, material: Vector2, metadata?: WalkableBlockMetadata) {
        super(type, position, 0, material, null)
        this.surfaceHeight = metadata?.surfaceHeight === 0.5 ? 0.5 : 1
        this.widthX = normalizeWalkableBlockWidth(metadata?.widthX ?? metadata?.width)
        this.widthZ = normalizeWalkableBlockWidth(metadata?.widthZ ?? metadata?.width)
        this.status = {
            surfaceHeight: this.surfaceHeight,
            widthX: this.widthX,
            widthZ: this.widthZ,
            material: metadata?.material ?? 'WOOD',
        }
    }

    render() {
        WorldRenderer.addTerrainContactBlock(
            Matrix.Scaling(this.widthX, this.surfaceHeight, this.widthZ).multiply(Matrix.Translation(
                this.renderPosition.x,
                this.renderPosition.y + 0.5 + this.surfaceHeight / 2,
                this.renderPosition.z,
            )),
            this.material,
            true,
            undefined,
            'walkableEdges',
        )
    }

    getContactShadowSize() {
        return {width: this.widthX, depth: this.widthZ}
    }

    getWalkableHeight(): number {
        return this.surfaceHeight
    }
}
