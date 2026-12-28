import { BoundingBox, Matrix, Vector2, Vector3 } from '@babylonjs/core'

// Local weapon coordinates before the equipment transforms are baked into the mesh.
export function bounds(minimum: [number, number, number], maximum: [number, number, number], rotationZ = 0) {
    return new BoundingBox(new Vector3(...minimum), new Vector3(...maximum), Matrix.RotationZ(rotationZ))
}

export const bowGripBounds = bounds([-0.1955, -0.221, -0.0935], [0.1955, 0.221, 0.0935])

export class EquipCbItem {
    id: number
    name: string
    model: string
    pos: Vector3
    rot: Vector3
    scale: Vector3
    matCols: number = 1
    matRows: number = 1
    /** Maps the zero-based server material index to an atlas tile index. */
    materialAtlasIndices: Map<number, number> | null = null
    materialAtlasFallbackIndex: number = 0
    weaponTipPosition: Vector3 | null = null
    weaponBounds?: BoundingBox

    constructor(id: number, model: string, pos: Vector3, scale: Vector3, weaponTipPosition: Vector3 | null, matSize: Vector2 | null,
                materialAtlasIndices: Map<number, number> | null = null, materialAtlasFallbackIndex: number = 0) {
        this.id = id
        this.model = model
        this.name = id + "_" + model
        this.pos = pos
        this.scale = scale
        if (matSize) {
            // Override material rows and cols if material set is specified
            this.matCols = matSize.x
            this.matRows = matSize.y
        }

        this.materialAtlasIndices = materialAtlasIndices
        this.materialAtlasFallbackIndex = materialAtlasFallbackIndex
        this.weaponTipPosition = weaponTipPosition
    }

    resolveMaterialAtlasIndex(materialIndex: number): number {
        return this.materialAtlasIndices
            ? (this.materialAtlasIndices.get(materialIndex) ?? this.materialAtlasFallbackIndex)
            : materialIndex
    }
}
