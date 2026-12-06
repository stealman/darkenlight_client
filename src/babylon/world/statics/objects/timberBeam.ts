import { Matrix, Vector2, Vector3 } from '@babylonjs/core'
import { BaseStaticObject } from './baseStaticObject'
import { createStaticVariation } from '../staticVariation'
import { createWoodShape } from '../staticWoodShape'
import { TaperedBlockBatch } from '../../taperedBlockBatch'
import { TerrainManager } from '../../terrainManager'
import { appendBoxContactShadow, type ContactShadowFootprint } from '../../terrainContactShadow'
import { MyPlayer } from '@/data/myPlayer'
import { normalizeTimberBeamTransform, type TimberBeamTransform } from '@game/world/statics/timberBeam'

export class TimberBeam extends BaseStaticObject {
    private readonly matrix: Matrix
    private readonly shape: ReturnType<typeof createWoodShape>
    private readonly foot = Vector3.Zero()
    private readonly heightAboveGround: number
    private readonly verticalRadius: number
    private renderedGround?: number

    constructor(type: number, position: Vector3, material: Vector2, metadata?: TimberBeamTransform) {
        super(type, position, 0, material, null)
        const transform = normalizeTimberBeamTransform(metadata)
        this.status = transform
        const {offsetX, offsetY, offsetZ, rotationX, rotationY, rotationZ, scaleX, scaleY, scaleZ} = transform
        const radians = Math.PI / 180
        this.matrix = Matrix.Scaling(0.24 * scaleX, 2 * scaleY, 0.24 * scaleZ)
            .multiply(Matrix.RotationYawPitchRoll(rotationY * radians, rotationX * radians, rotationZ * radians))
        this.renderPosition.x += offsetX
        this.renderPosition.z += offsetZ
        this.heightAboveGround = offsetY
        const m = this.matrix.m
        this.verticalRadius = (Math.abs(m[1]) + Math.abs(m[5]) + Math.abs(m[9])) / 2
        // Sample below the lower end of steep beams and below the middle of beams laid on the ground.
        const end = Math.abs(m[5]) > scaleY ? Math.sign(m[5]) / 2 : 0
        this.foot.set(this.renderPosition.x - m[4] * end, 0, this.renderPosition.z - m[6] * end)
        this.shape = createWoodShape(createStaticVariation(MyPlayer.worldId, position, type), 0)
        this.prefab = this.shape ? TaperedBlockBatch.prefab : null
    }

    private getCavernGround() {
        return TerrainManager.sampleIndoorSurface(this.foot.x, this.foot.z)
    }

    needsCavernGroundRefresh() {
        const ground = this.getCavernGround()
        return ground !== undefined && ground !== this.renderedGround
    }

    render() {
        this.renderedGround = this.getCavernGround()
        const ground = this.renderedGround ?? this.renderPosition.y
        this.foot.y = ground + this.heightAboveGround
        const placed = this.matrix.clone().setTranslationFromFloats(this.renderPosition.x,
            this.foot.y + this.verticalRadius + 0.5, this.renderPosition.z)
        TaperedBlockBatch.add(placed, this.material, this.shape, {
            damp: 'mossyWood',
            patina: true,
            suppressDamage: true,
            contactPoint: this.foot,
            baseContact: TerrainManager.currentCavern ? {height: ground, snowHeight: undefined} : undefined,
        })
    }

    appendContactShadowFootprints(footprints: ContactShadowFootprint[], height: number) {
        if (this.heightAboveGround < 0.25) appendBoxContactShadow(footprints, this.matrix, this.renderPosition, height, 0.25)
    }
}
