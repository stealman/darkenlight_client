import { Connector } from '@/network/connector'
import { GMEquipmentDecorationChange, GMStaticObjectChange } from '@/network/messages'
import { WorldAreaPreview } from '@/gm/worldAreaPreview'
import { GMSceneManager } from '@/babylon/gm/GmSceneManager'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { defaultTreeFoliage, isTreeSize, treeFoliageOptions } from '@game/world/treeAppearance'
import { GMSpawns } from '@/gm/GmSpawns'
import { NpcManager } from '@/babylon/npc/npcManager'
import { TargetingManager } from '@/gui/targettingManager'
import { TreeManager } from '@/babylon/world/treeManager'
import { GMFoggyAreas } from '@/gm/GmFoggyAreas'
import { EquipmentDecorationsManager } from '@/babylon/world/equipmentDecorationsManager'
import { GMManager, GmTabs } from './GM'
import { handToolById } from '@game/world/handTools'
import { paleWeaponDecorations } from '@game/world/equipmentDecorations'

export const gmTabTools = {
    openTab(tab: string) {
        if (tab !== GMManager.tab) WorldAreaPreview.clear()
        // Close current tab
        switch (GMManager.tab) {
            case GmTabs.TERRAIN_EDIT:
                this.closeTabTerrainEdit()
                break
            case GmTabs.BIOME_EDIT:
                this.closeTabBiomeEdit()
                break
            case GmTabs.WALLS_AND_FENCES_EDIT:
                this.closeTabWallsAndFencesEdit()
                break
            case GmTabs.STATICS_EDIT:
                this.closeTabStaticsEdit()
                break
            case GmTabs.EQUIPMENT_DECORATIONS_EDIT:
                this.closeTabEquipmentDecorationsEdit()
                break
            case GmTabs.BUILDINGS_EDIT:
                this.closeTabBuildingsEdit()
                break
            case GmTabs.SPAWNS_EDIT:
                this.closeTabSpawnsEdit()
                break
            case GmTabs.NPCS_EDIT:
                this.closeTabNpcsEdit()
                break
            case GmTabs.BOTS_EDIT:
                this.closeTabBotsEdit()
                break
            case GmTabs.FOG_EDIT:
                this.closeTabFogEdit()
                break

        }

        // Open new tab
        switch (tab) {
            case GmTabs.OVERVIEW:
                this.openTabOverview()
                break
            case GmTabs.WORLDS:
                this.openTabWorlds()
                break
            case GmTabs.TERRAIN_EDIT:
                this.openTabTerrainEdit()
                break
            case GmTabs.BIOME_EDIT:
                this.openTabBiomeEdit()
                break
            case GmTabs.WALLS_AND_FENCES_EDIT:
                this.openTabWallsAndFencesEdit()
                break
            case GmTabs.STATICS_EDIT:
                this.openTabStaticsEdit()
                break
            case GmTabs.EQUIPMENT_DECORATIONS_EDIT:
                this.openTabEquipmentDecorationsEdit()
                break
            case GmTabs.BUILDINGS_EDIT:
                this.openTabBuildingsEdit()
                break
            case GmTabs.SPAWNS_EDIT:
                this.openTabSpawnsEdit()
                break
            case GmTabs.NPCS_EDIT:
                this.openTabNpcsEdit()
                break
            case GmTabs.BOTS_EDIT:
                this.openTabBotsEdit()
                break
            case GmTabs.FOG_EDIT:
                this.openTabFogEdit()
                break
        }
    },

    openTabOverview() {
        GMManager.tab = GmTabs.OVERVIEW
    },

    openTabWorlds() {
        GMManager.tab = GmTabs.WORLDS
    },

    openTabTerrainEdit() {
        GMManager.tab = GmTabs.TERRAIN_EDIT
        GMManager.consumePointerMoveEvents = true
        GMManager.consumeLeftClickEvents = true
        GMManager.selectedTerrain.value = 0
        GMManager.terrainEditMode.value = 'terrain'
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
    },

    saveTreeLevel() {
        const tree = GMManager.editingTree.value
        if (!tree) return
        Connector.sendMessage(new GMStaticObjectChange('UPDATE_TREE_LEVEL', [{...tree, level: GMManager.treeLevel.value}]))
    },

    getTreeAppearance(type: number) {
        const size = GMManager.treeSize.value
        const foliage = GMManager.treeFoliage.value
        return {
            size: isTreeSize(size) ? size : undefined,
            foliage: foliage && treeFoliageOptions(type).includes(foliage) ? foliage : defaultTreeFoliage(type),
        }
    },

    saveTreeAppearance() {
        const position = GMManager.editingTree.value
        if (!position) return
        const tree = TreeManager.getTreeAt(position.x, position.z)
        if (!tree || (GMManager.treeSize.value !== '' && !isTreeSize(GMManager.treeSize.value))) return
        Connector.sendMessage(new GMStaticObjectChange('UPDATE_TREE_APPEARANCE', [{...position, ...this.getTreeAppearance(tree.type)}]))
    },

    openTabBiomeEdit() {
        GMManager.tab = GmTabs.BIOME_EDIT
        GMManager.consumePointerMoveEvents = true
        GMManager.consumeLeftClickEvents = true
        GMManager.selectedTree.value = 0
        GMManager.treeSize.value = ''
        GMManager.treeFoliage.value = null
        GMManager.selectedShrub.value = 0
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
        WorldRenderer.refreshGroundCoverMarkers()
    },

    openTabWallsAndFencesEdit() {
        GMManager.tab = GmTabs.WALLS_AND_FENCES_EDIT
        GMManager.consumePointerMoveEvents = true
        GMManager.consumeLeftClickEvents = true
        GMManager.selectedWallFence.value = 0
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    openTabSpawnsEdit() {
        GMSpawns.rangeMarkersEnabled = true
        GMManager.tab = GmTabs.SPAWNS_EDIT
        GMManager.consumePointerMoveEvents = true
        GMManager.consumeLeftClickEvents = true
        // Load all spawns
        GMSpawns.checkAndLoadSpawns()
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
        GMSpawns.renderSpawnMarkers()
    },

    openTabStaticsEdit() {
        GMManager.tab = GmTabs.STATICS_EDIT
        GMManager.consumePointerMoveEvents = true
        GMManager.consumeLeftClickEvents = true
        GMManager.selectedStatic.value = 0
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    openTabEquipmentDecorationsEdit() {
        GMManager.tab = GmTabs.EQUIPMENT_DECORATIONS_EDIT
        GMManager.consumePointerMoveEvents = true
        GMManager.consumeLeftClickEvents = true
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
        GMManager.loadItemCodebook()
    },

    beginEquipmentDecorationDraft(x: number, z: number) {
        this.cancelEquipmentDecorationDraft()
        GMManager.equipmentDecorationDraftTile.value = {x, z}
        this.refreshEquipmentDecorationPreview()
    },

    beginEquipmentDecorationEdit(x: number, z: number) {
        this.cancelEquipmentDecorationDraft()
        const decoration = EquipmentDecorationsManager.getFirstOnTile(x, z)
        if (!decoration) return

        GMManager.equipmentDecorationEditing.value = decoration
        EquipmentDecorationsManager.remove(decoration.id)
        GMManager.equipmentDecorationCategory.value = decoration.category
        GMManager.equipmentDecorationCodebookId.value = decoration.codebookId
        GMManager.equipmentDecorationOffset.value = {...decoration.offset}
        GMManager.equipmentDecorationRotation.value = {...decoration.rotation}
        GMManager.equipmentDecorationDraftTile.value = {x, z}
        this.refreshEquipmentDecorationPreview()
    },

    getEquipmentDecorationDraftData() {
        const tile = GMManager.equipmentDecorationDraftTile.value
        const category = GMManager.equipmentDecorationCategory.value
        const codebookId = GMManager.equipmentDecorationCodebookId.value
        const item = category === 'TOOL' ? handToolById.get(codebookId)
            : category === 'PALE_WEAPON' ? paleWeaponDecorations.find(candidate => candidate.id === codebookId)
            : GMManager.itemCodebook.value.find((candidate) =>
                candidate.type === category
                && candidate.id === codebookId
                && candidate.modelId !== undefined
                && candidate.materialId !== undefined,
            )
        if (!tile || !item) return null
        return {
            category,
            codebookId: item.id,
            modelId: item.modelId!,
            materialId: item.materialId!,
            x: tile.x,
            z: tile.z,
            offset: {...GMManager.equipmentDecorationOffset.value},
            rotation: {...GMManager.equipmentDecorationRotation.value},
        }
    },

    refreshEquipmentDecorationPreview() {
        const data = this.getEquipmentDecorationDraftData()
        if (!data) {
            EquipmentDecorationsManager.clearPreview()
            return
        }
        EquipmentDecorationsManager.setPreview(data)
    },

    saveEquipmentDecorationDraft() {
        const data = this.getEquipmentDecorationDraftData()
        if (!data) return
        const editing = GMManager.equipmentDecorationEditing.value
        EquipmentDecorationsManager.clearPreview()
        GMManager.equipmentDecorationDraftTile.value = null
        GMManager.equipmentDecorationEditing.value = null
        Connector.sendMessage(new GMEquipmentDecorationChange(editing ? 'UPDATE' : 'ADD', {
            ...data,
            id: editing?.id,
        }))
    },

    cancelEquipmentDecorationDraft() {
        EquipmentDecorationsManager.clearPreview()
        if (GMManager.equipmentDecorationEditing.value) {
            EquipmentDecorationsManager.add(GMManager.equipmentDecorationEditing.value)
        }
        GMManager.equipmentDecorationEditing.value = null
        GMManager.equipmentDecorationDraftTile.value = null
    },

    openTabBuildingsEdit() {
        GMManager.tab = GmTabs.BUILDINGS_EDIT
        GMManager.consumePointerMoveEvents = true
        GMManager.consumeLeftClickEvents = true
        GMManager.cancelBuildingEdit()
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
    },

    openTabNpcsEdit() {
        GMManager.tab = GmTabs.NPCS_EDIT
        GMManager.consumePointerMoveEvents = true
        GMManager.consumeLeftClickEvents = true
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
        const selectedTarget = TargetingManager.selectedTarget
        if (selectedTarget?.getObjectType() === 'N' || (selectedTarget?.getObjectType() === 'M' && NpcManager.guards.has(selectedTarget.id))) {
            const npc = selectedTarget.getObjectType() === 'N'
                ? NpcManager.npcs.get(selectedTarget.id)
                : NpcManager.guards.get(selectedTarget.id)
            if (npc) {
                GMManager.selectNpcForEditing(npc)
            }
        }
    },

    openTabBotsEdit() {
        GMManager.tab = GmTabs.BOTS_EDIT
        GMManager.consumePointerMoveEvents = true
        GMManager.consumeLeftClickEvents = true
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
    },

    openTabFogEdit() {
        GMManager.tab = GmTabs.FOG_EDIT
        GMManager.consumePointerMoveEvents = true
        GMManager.consumeLeftClickEvents = true
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(true)
        GMFoggyAreas.renderMarkers()
    },

    closeTabTerrainEdit() {
        GMManager.consumePointerMoveEvents = false
        GMManager.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    closeTabBiomeEdit() {
        GMManager.clearStaticSelection()
        GMManager.editingTree.value = null
        GMManager.groundCoverTool.value = null
        WorldRenderer.hideGroundCoverMarkers()
        GMManager.consumePointerMoveEvents = false
        GMManager.consumeLeftClickEvents = false
        GMSceneManager.setHoverBlockMarkerSize(1)
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    closeTabWallsAndFencesEdit() {
        GMManager.staticHoverActive = false
        GMManager.consumePointerMoveEvents = false
        GMManager.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
        GMManager.clearStaticSelection()
    },

    closeTabStaticsEdit() {
        GMManager.staticHoverActive = false
        GMManager.consumePointerMoveEvents = false
        GMManager.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
        GMManager.clearStaticSelection()
    },

    closeTabEquipmentDecorationsEdit() {
        this.cancelEquipmentDecorationDraft()
        GMManager.consumePointerMoveEvents = false
        GMManager.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    closeTabBuildingsEdit() {
        GMManager.consumePointerMoveEvents = false
        GMManager.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
        GMManager.cancelBuildingEdit()
    },

    closeTabSpawnsEdit() {
        GMManager.consumePointerMoveEvents = false
        GMManager.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
        GMSpawns.removeAllMarkers()
    },

    closeTabNpcsEdit() {
        GMManager.consumePointerMoveEvents = false
        GMManager.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    closeTabBotsEdit() {
        GMManager.consumePointerMoveEvents = false
        GMManager.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
    },

    closeTabFogEdit() {
        GMManager.consumePointerMoveEvents = false
        GMManager.consumeLeftClickEvents = false
        GMSceneManager.hoverBlockMarker?.setEnabled(false)
        GMFoggyAreas.cancel()
        GMFoggyAreas.removeMarkers()
    },
}
