import { Matrix, Vector3 } from '@babylonjs/core'
import { BaseStaticObject } from './baseStaticObject'
import { StaticSurfaceAtlas, StaticSurfacePlanes } from '../staticSurfacePlanes'

type Facing = '-X' | '+X' | '-Z' | '+Z'
export interface CobwebMetadata { facing?: Facing }

export class Cobweb extends BaseStaticObject {
    private readonly facing: Facing

    constructor(type: number, position: Vector3, metadata?: CobwebMetadata) {
        super(type, position, 0, StaticSurfaceAtlas.cobweb, StaticSurfacePlanes.getPrefab(true))
        this.facing = ['-X', '+X', '-Z', '+Z'].includes(metadata?.facing ?? '') ? metadata!.facing! : '+Z'
        this.status = {facing: this.facing}
    }

    render() {
        const yaw = this.facing === '+X' ? Math.PI / 2 : this.facing === '-X' ? -Math.PI / 2
            : this.facing === '-Z' ? Math.PI : 0
        this.prefab!.matrices.push(Matrix.Scaling(1.55, 1.55, 1)
            .multiply(Matrix.RotationY(yaw))
            .multiply(Matrix.Translation(this.renderPosition.x, this.renderPosition.y + 0.82, this.renderPosition.z)))
        this.prefab!.uvData.push(StaticSurfaceAtlas.cobweb)
    }
}
