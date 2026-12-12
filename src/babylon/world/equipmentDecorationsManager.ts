import { Matrix, Quaternion, Vector2, Vector3 } from '@babylonjs/core'
import { getCharacterWeaponScale } from '@/babylon/character/characterEquipmentFitting'
import { getCharacterModelEquipModifier } from '@/babylon/character/characterModelEquipModifiers'
import { getArmorEquipScale } from '@/babylon/item/codebook/armorEquipScales'
import { EquipItemType, EquipManager, EquipThinInstance } from '@/babylon/item/equipManager'
import { WorldDataManager } from '@/data/worldDataManager'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { ViewportManager } from '@/utils/viewport'
import { TerrainManager } from '@/babylon/world/terrainManager'

export interface EquipmentDecorationData {
    id: number
    category: 'WEAPON' | 'ARMOR'
    codebookId: number
    modelId: number
    materialId: number
    x: number
    z: number
    alignToTerrain?: boolean
    offset: {x: number, y: number, z: number}
    rotation: {x: number, y: number, z: number}
}

class EquipmentDecorationInstance implements EquipThinInstance {
    type: EquipItemType
    matVector: Vector2
    position = Vector3.Zero()
    quaternion: Quaternion
    scaleMatrix = Matrix.Identity()
    private scaleSet = false

    constructor(public data: EquipmentDecorationData) {
        const materialIndex = Math.max(0, data.materialId - 1)
        this.type = EquipManager.getItemType(data.modelId, materialIndex)!
        const tileX = materialIndex % this.type.cbData.matCols
        const tileY = Math.floor(materialIndex / this.type.cbData.matCols)
        this.matVector = new Vector2(tileX, this.type.cbData.matRows - tileY - 1)
        const radians = Math.PI / 180
        this.quaternion = Quaternion.FromEulerAngles(
            data.rotation.x * radians,
            data.rotation.y * radians,
            data.rotation.z * radians,
        )
        this.recountPosition()
    }

    show() {
        EquipManager.addThinInstance(this)
        if (this.scaleSet) return
        if (this.type.mesh) {
            this.setModelScale()
        } else {
            void EquipManager.requestModel(this.type)?.then(() => this.setModelScale())
        }
    }

    private setModelScale() {
        const mesh = this.type.mesh
        if (this.scaleSet || !mesh || mesh.isDisposed()) return
        this.scaleSet = true

        const {category, modelId} = this.data
        const scale = category === 'ARMOR'
            ? getArmorEquipScale(modelId)
            : getCharacterWeaponScale(mesh.getScene(), modelId) ?? getCharacterModelEquipModifier(modelId)?.scale
        if (scale) Matrix.ScalingToRef(scale.x, scale.y, scale.z, this.scaleMatrix)
    }

    recountPosition() {
        const {x, z, offset, alignToTerrain} = this.data
        const worldX = x + offset.x
        const worldZ = z + offset.z
        const block = WorldDataManager.getBlockMap()[x]?.[z]
        const surface = alignToTerrain ? TerrainManager.sampleIndoorSurface(worldX, worldZ) : undefined
        const surfaceY = (surface ?? block?.totalHeight ?? 0) + BuildingManager.getFloorHeightAtTile(x, z)
        this.position.set(worldX, surfaceY + offset.y, worldZ)
    }
}

export const EquipmentDecorationsManager = {
    decorations: new Map<number, EquipmentDecorationInstance>(),
    visibleDecorationIds: new Set<number>(),
    previewId: -1,

    add(data: EquipmentDecorationData) {
        this.remove(data.id)
        if (!EquipManager.itemTypes.has(data.modelId)) {
            console.warn(`Equipment decoration ${data.id} uses unknown model ${data.modelId}`)
            return
        }
        const decoration = new EquipmentDecorationInstance(data)
        this.decorations.set(data.id, decoration)
        if (this.isVisible(decoration)) {
            decoration.show()
            this.visibleDecorationIds.add(data.id)
        }
    },

    consume(items: EquipmentDecorationData[]) {
        items.forEach((item) => this.add(item))
    },

    remove(id: number) {
        const decoration = this.decorations.get(id)
        if (!decoration) return
        if (this.visibleDecorationIds.delete(id)) {
            EquipManager.removeThinInstance(decoration)
        }
        this.decorations.delete(id)
    },

    removeMany(ids: number[]) {
        ids.forEach((id) => this.remove(id))
    },

    getFirstOnTile(x: number, z: number): EquipmentDecorationData | null {
        for (const decoration of this.decorations.values()) {
            if (decoration.data.id !== this.previewId && decoration.data.x === x && decoration.data.z === z) {
                return decoration.data
            }
        }
        return null
    },

    setPreview(data: Omit<EquipmentDecorationData, 'id'>) {
        this.add({id: this.previewId, ...data})
    },

    clearPreview() {
        this.remove(this.previewId)
    },

    recountYPositions() {
        this.decorations.forEach((decoration) => decoration.recountPosition())
    },

    refreshTerrainHeights() {
        this.decorations.forEach((decoration) => {
            if (decoration.data.alignToTerrain) decoration.recountPosition()
        })
    },

    refreshVisibility() {
        this.decorations.forEach((decoration, id) => {
            const visible = this.isVisible(decoration)
            const wasVisible = this.visibleDecorationIds.has(id)
            if (visible === wasVisible) return

            if (visible) {
                decoration.show()
                this.visibleDecorationIds.add(id)
            } else {
                EquipManager.removeThinInstance(decoration)
                this.visibleDecorationIds.delete(id)
            }
        })
    },

    isVisible(decoration: EquipmentDecorationInstance) {
        return decoration.data.id === this.previewId || ViewportManager.isPointInVisibleMatrix(
            Math.floor(decoration.data.x),
            Math.floor(decoration.data.z),
            1,
            decoration.position.y,
        )
    },

    clearWorld() {
        Array.from(this.decorations.keys()).forEach((id) => this.remove(id))
        this.visibleDecorationIds.clear()
    },
}
