import { Matrix, Quaternion, Vector2, Vector3 } from '@babylonjs/core'
import { getCharacterWeaponScale } from '@/babylon/character/characterEquipmentFitting'
import { getArmorEquipScale } from '@/babylon/item/codebook/armorEquipScales'
import { EquipItemType, EquipManager, EquipThinInstance } from '@/babylon/item/equipManager'
import { WorldDataManager } from '@/data/worldDataManager'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { ViewportManager } from '@/utils/viewport'
import { TerrainManager } from '@/babylon/world/terrainManager'
import type { EquipmentDecorationData } from '@game/world/equipmentDecorations'
import { lanternTool } from '@game/world/handTools'

export type { EquipmentDecorationData }

class EquipmentDecorationInstance implements EquipThinInstance {
    type: EquipItemType
    matVector: Vector2
    position = Vector3.Zero()
    quaternion: Quaternion
    scaleMatrix = Matrix.Identity()
    frostContact?: Vector2
    private fitted = false
    private groundOffset = 0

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
        // Grip-based models lie flat, except for the lantern which stands upright.
        if (data.category === 'PALE_WEAPON' || (data.category === 'TOOL' && data.modelId !== lanternTool.modelId)) {
            this.quaternion.multiplyInPlace(Quaternion.RotationAxis(Vector3.Right(), Math.PI / 2))
        }
        this.recountPosition()
    }

    show() {
        EquipManager.addThinInstance(this)
        if (this.fitted) return
        if (this.type.mesh) {
            this.fitModel()
        } else {
            void EquipManager.requestModel(this.type)?.then(() => this.fitModel())
        }
    }

    private fitModel() {
        const mesh = this.type.mesh
        if (this.fitted || !mesh || mesh.isDisposed()) return
        this.fitted = true

        const {category, modelId} = this.data
        if (category === 'TOOL' || category === 'PALE_WEAPON') {
            // Rest the lowest rotated vertex on the placement surface.
            const vertices = mesh.getVerticesData('position')!
            const rotation = Matrix.Identity()
            Matrix.FromQuaternionToRef(this.quaternion, rotation)
            const m = rotation.m
            let bottom = Infinity
            for (let i = 0; i < vertices.length; i += 3) {
                bottom = Math.min(bottom, vertices[i] * m[1] + vertices[i + 1] * m[5] + vertices[i + 2] * m[9])
            }
            this.groundOffset = -bottom
            this.position.y += this.groundOffset
            if (this.frostContact) {
                this.frostContact.y += this.groundOffset
                EquipManager.dirtyItemTypes.add(this.type)
            }
            return
        }
        const scale = category === 'ARMOR'
            ? getArmorEquipScale(modelId)
            : getCharacterWeaponScale(mesh.getScene(), modelId)
        if (scale) Matrix.ScalingToRef(scale.x, scale.y, scale.z, this.scaleMatrix)
    }

    get alignToTerrain() {
        return this.data.category === 'PALE_WEAPON' || this.data.alignToTerrain
    }

    recountPosition() {
        const {x, z, offset} = this.data
        const worldX = x + offset.x
        const worldZ = z + offset.z
        const block = WorldDataManager.getBlockMap()[x]?.[z]
        const surface = this.alignToTerrain ? TerrainManager.sampleIndoorSurface(worldX, worldZ) : undefined
        const surfaceY = (surface ?? block?.totalHeight ?? 0) + BuildingManager.getFloorHeightAtTile(x, z)
        this.position.set(worldX, surfaceY + offset.y + this.groundOffset, worldZ)
        const strength = block ? TerrainManager.decorationFrostAt(worldX, worldZ) : 0
        const gap = offset.y + this.groundOffset
        if ((this.frostContact?.x ?? 0) !== strength || (strength && this.frostContact?.y !== gap)) {
            this.frostContact = strength ? new Vector2(strength, gap) : undefined
            if (EquipManager.equippedItems.get(this.type)?.has(this)) EquipManager.dirtyItemTypes.add(this.type)
        }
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
            if (decoration.alignToTerrain) decoration.recountPosition()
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
