import { Matrix, Vector2, Vector3 } from '@babylonjs/core'
import { normalizeWoodenPier, PIER_HEIGHT, pierBaseHeight, type WoodenPierMetadata } from '@game/world/statics/woodenPier'
import { fittedBlockUV, FrostmereCampWood, MaterialEnum1 } from '@/babylon/materials'
import { MyPlayer } from '@/data/myPlayer'
import { WorldDataManager } from '@/data/worldDataManager'
import { WorldRenderer } from '../../worldRenderer'
import { outdoorSurfaceHeight } from '../../terrainRoofShape'
import { StaticPrisms } from '../../staticPrismBatch'
import { createStaticVariation, placeStaticPart } from '../staticVariation'
import { createHorizontalWoodMatrix } from '../staticWoodShape'
import { BaseStaticObject } from './baseStaticObject'

export class WoodenPier extends BaseStaticObject {
    declare status: ReturnType<typeof normalizeWoodenPier>
    private readonly parts: {matrix: Matrix, uv: Vector2, round: boolean}[] = []

    constructor(type: number, position: Vector3, metadata?: WoodenPierMetadata) {
        super(type, position, 0, fittedBlockUV(FrostmereCampWood.dark), StaticPrisms.prefab)
        this.status = normalizeWoodenPier(metadata)
        this.position.y = this.baseHeight()
        this.renderPosition.set(position.x + (this.getSizeX() - 1) / 2, position.y, position.z + (this.getSizeZ() - 1) / 2)
        this.build()
    }

    getSizeX() { return this.status?.orientation === 'X' ? this.status.length : 1 }
    getSizeZ() { return this.status?.orientation === 'Z' ? this.status.length : 1 }
    getWalkableHeight() { return PIER_HEIGHT }
    baseHeight() {
        return pierBaseHeight(WorldDataManager.getBlockMap(), this.position.x, this.position.z, this.status)
    }

    private build() {
        const {length, orientation} = this.status
        const map = WorldDataManager.getBlockMap()
        const turn = Matrix.RotationY(orientation === 'X' ? Math.PI / 2 : 0)
        const random = createStaticVariation(MyPlayer.worldId, this.position, this.type)
        const pale = fittedBlockUV(FrostmereCampWood.pale)
        const iron = MaterialEnum1.STEEL_1.uv
        const add = (shape: Matrix, x: number, y: number, z: number, uv = this.material, round = false) => {
            const matrix = shape.setTranslationFromFloats(x, y + 0.5 + PIER_HEIGHT, z).multiply(turn)
            this.parts.push({matrix, uv, round})
        }
        // Keep the tops flush. Vary saw cuts, grain, plank widths and the line of the outer edge.
        let edge = -length / 2
        const count = length * 5
        for (let i = 0; i < count; i++) {
            const next = (i + 1) / 5 - length / 2 + (i + 1 === count ? 0 : random.signed(i) * 0.023)
            const center = (edge + next) / 2
            const width = 1.094 + random.signed(i, 1) * 0.036
            add(createHorizontalWoodMatrix(width, next - edge - 0.01, 0.095, true, 0),
                random.signed(i, 2) * 0.015, -0.0475, center, random.unit(i, 3) < 0.37 ? pale : this.material)
            for (const sign of [-1, 1]) {
                add(Matrix.Scaling(0.026, 0.012, 0.026), sign * 0.375 + random.signed(i, 4 + sign) * 0.014,
                    0, center, iron)
            }
            edge = next
        }
        const bays = Math.ceil((length - 0.4) / 2)
        const step = (length - 0.4) / bays
        for (const sign of [-1, 1]) {
            add(createHorizontalWoodMatrix(length - 0.04, 0.15, 0.19, false, 0), sign * 0.375, -0.19, 0)
        }
        for (let i = 0; i <= bays; i++) {
            const z = step * (i - bays / 2)
            add(createHorizontalWoodMatrix(1.38, 0.14, 0.15, true, 0), 0, -0.35, z, pale)
            for (const sign of [-1, 1]) {
                const x = sign * 0.646
                const top = (i === 0 || i === bays ? 0.36 : 0.14) + random.signed(i, 7 + sign) * 0.043
                // Extend past the lake bed even at a sudden drop in depth.
                const px = this.renderPosition.x + (orientation === 'X' ? z : x)
                const pz = this.renderPosition.z + (orientation === 'X' ? -x : z)
                const bed = outdoorSurfaceHeight(map[Math.round(px)]?.[Math.round(pz)]) ?? this.position.y - 1
                const bottom = Math.min(-1.25, bed - this.position.y - PIER_HEIGHT - 0.35)
                add(Matrix.Scaling(0.192, top - bottom, 0.192), x, (top + bottom) / 2, z, this.material, true)
                add(Matrix.Scaling(0.207, 0.043, 0.207), x, top - 0.072, z, iron, true)
                if (i < bays && step > 1) {
                    const brace = createHorizontalWoodMatrix(Math.hypot(step, 0.72), 0.085, 0.12, false, 0)
                        .multiply(Matrix.RotationX(sign * Math.atan2(0.72, step)))
                    add(brace, sign * 0.535, -0.68, z + step / 2)
                }
            }
        }
    }

    render() {
        for (const {matrix, uv, round} of this.parts) {
            const world = placeStaticPart(matrix, this.renderPosition)
            if (round) StaticPrisms.add(world, uv)
            else WorldRenderer.addTerrainContactBlock(world, uv, true, undefined, 'walkableEdges')
        }
    }
}
