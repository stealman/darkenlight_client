import { Connector } from '@/network/connector'
import { GMBuildingChange } from '@/network/messages'
import { GMSceneManager } from '@/babylon/gm/GmSceneManager'
import { WorldDataManager } from '@/data/worldDataManager'
import { Vector3 } from '@babylonjs/core'
import type { Ray } from '@babylonjs/core'
import { BUILDING_WEAR_DEFAULTS, normalizeBuildingAppearance, SHELTER_SHAPE_DEFAULTS } from '@game/world/buildings/buildingAppearance'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import type { BuildingData } from '@/babylon/world/buildings/buildingManager'
import { GMManager, GmTabs } from './GM'

export const gmBuildingTools = {
    onBuildingClick(ray: Ray, foundTile: boolean) {
        if (GMManager.pendingTerrainNavigation.value || GMManager.deleteConfirmationVisible.value) return
        const {x, z} = GMSceneManager.hoverBlockMarker!.position
        const editing = GMManager.editingBuilding.value
        if (GMManager.movingBuilding.value && editing) {
            if (foundTile) {
                Connector.sendMessage(new GMBuildingChange('MOVE', {id: editing.id, x, z}))
                this.cancelBuildingEdit()
            }
            return
        }

        const building = BuildingManager.getBuildingOnRay(ray) ?? (foundTile ? BuildingManager.getBuildingOnTile(x, z) : null)
        if (building) {
            if (building.id !== editing?.id) this.beginBuildingEdit(building)
        } else if (foundTile && !editing && this.canApplyBuildingChanges()) {
            Connector.sendMessage(new GMBuildingChange('ADD', {x, z, ...this.buildingChanges()}))
        }
    },

    selectBuildingType(type: number) {
        this.cancelBuildingEdit()
        GMManager.selectedBuildingType.value = type
        GMManager.buildingFacing.value = '+Z'
        GMManager.buildingWidth.value = 2
        GMManager.buildingDepth.value = 2
        GMManager.shedHighSide.value = '+Z'
        GMManager.shedSideFills.value = { '+X': '', '-X': '', '+Z': '', '-Z': '' }
        GMManager.buildingAppearance.value = {
            ...BUILDING_WEAR_DEFAULTS, roofSnow: 'auto', roofTone: 'terracotta',
            ...(type === 1 ? {chimney: true, porch: false} : type === 2 ? SHELTER_SHAPE_DEFAULTS : {}),
        }
    },

    beginBuildingEdit(building: BuildingData) {
        this.selectBuildingType(building.tp)
        GMManager.editingBuilding.value = building
        GMManager.buildingFacing.value = building.facing ?? '+Z'
        GMManager.buildingWidth.value = building.width ?? 2
        GMManager.buildingDepth.value = building.depth ?? 2
        GMManager.shedHighSide.value = building.shedHighSide ?? '+Z'
        GMManager.shedSideFills.value = { '+X': '', '-X': '', '+Z': '', '-Z': '', ...building.shedSideFills }
        GMManager.buildingAppearance.value = {...GMManager.buildingAppearance.value, ...building.appearance}
    },

    buildingChanges() {
        const type = GMManager.selectedBuildingType.value
        return {
            type, facing: GMManager.buildingFacing.value,
            width: GMManager.buildingWidth.value, depth: GMManager.buildingDepth.value,
            shedHighSide: GMManager.shedHighSide.value, shedSideFills: {...GMManager.shedSideFills.value},
            appearance: normalizeBuildingAppearance(type, GMManager.buildingAppearance.value),
        }
    },

    canApplyBuildingChanges() {
        const type = GMManager.selectedBuildingType.value
        return type > 0 && (type !== 2 || [GMManager.buildingWidth.value, GMManager.buildingDepth.value]
            .every(value => Number.isInteger(value) && value >= 2))
    },

    saveBuildingEdit() {
        const building = GMManager.editingBuilding.value
        if (!building || !this.canApplyBuildingChanges()) return
        Connector.sendMessage(new GMBuildingChange('UPDATE', {id: building.id, ...this.buildingChanges()}))
        GMManager.movingBuilding.value = false
    },

    deleteSelectedBuilding() {
        const building = GMManager.editingBuilding.value
        if (!GMManager.gmPanelVisible.value || GMManager.tab !== GmTabs.BUILDINGS_EDIT || !building) return false
        GMManager.movingBuilding.value = false
        GMManager.pendingDelete = {type: 'BUILDING', id: building.id}
        GMManager.deleteConfirmationTitle.value = 'Smazat budovu'
        GMManager.deleteConfirmationMessage.value = `Opravdu chcete smazat budovu na X ${building.x}, Z ${building.z}?`
        GMManager.deleteConfirmationVisible.value = true
        return true
    },

    cancelBuildingEdit() {
        GMManager.editingBuilding.value = null
        GMManager.selectedBuildingType.value = 0
        GMManager.movingBuilding.value = false
    },

    getLowestAffectedBlockHeight(centerPos: Vector3, size: number): number {
        let lowestHeight = Number.MAX_SAFE_INTEGER
        const halfSize = Math.floor(size / 2)
        for (let offsetX = -halfSize; offsetX <= halfSize; offsetX++) {
            for (let offsetZ = -halfSize; offsetZ <= halfSize; offsetZ++) {
                const block = WorldDataManager.getBlockMap()[centerPos.x + offsetX]?.[centerPos.z + offsetZ]
                if (block && block.height < lowestHeight) {
                    lowestHeight = block.height
                }
            }
        }
        return lowestHeight
    },

    getHighestAffectedBlockHeight(centerPos: Vector3, size: number): number {
        let highestHeight = Number.MIN_SAFE_INTEGER
        const halfSize = Math.floor(size / 2)
        for (let offsetX = -halfSize; offsetX <= halfSize; offsetX++) {
            for (let offsetZ = -halfSize; offsetZ <= halfSize; offsetZ++) {
                const block = WorldDataManager.getBlockMap()[centerPos.x + offsetX]?.[centerPos.z + offsetZ]
                if (block && block.height > highestHeight) {
                    highestHeight = block.height
                }
            }
        }
        return highestHeight
    },
}
