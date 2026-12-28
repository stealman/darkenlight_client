import {staticContainers} from '@game/world/statics/staticContainers'
import { WOODEN_PIER_STATIC_ID, normalizeWoodenPier } from '@game/world/statics/woodenPier'
import { type StoneWallBounds, type StoneWallAttribute } from './gmStoneWallAttributes'
import { computed } from 'vue'
import { Connector } from '@/network/connector'
import { GMBuildingChange, GMStaticDeleteInfoRequest, GMStaticObjectChange } from '@/network/messages'
import { GMStaticDeleteInfoData } from '@/network/messageIfs'
import { DEFAULT_CEMETERY_FENCE_CORNER, isCemeteryFenceCorner } from '@game/world/statics/cemeteryFence'
import { normalizeWalkableBlockWidth } from '@game/world/statics/walkableBlock'
import { ruinInfo } from '@game/world/statics/ruins'
import { humanRemains } from '@game/world/statics/humanRemains'
import { normalizePrimitiveCamp, primitiveCampInfo, type PrimitiveCampMetadata } from '@game/world/statics/primitiveCamp'
import { normalizeTimberBeamTransform, TIMBER_BEAM_STATIC_ID } from '@game/world/statics/timberBeam'
import { normalizeStoneObstacle, normalizeStoneObstacleRequirements, STONE_OBSTACLE_STATIC_ID } from '@game/world/statics/stoneObstacle'
import { CAVERN_ARCHWAY_STATIC_ID } from '@game/world/statics/cavernArchway'
import { normalizeSpiderNestOffset, SPIDER_NEST_STATIC_ID } from '@game/world/statics/spiderNest'
import type { SpiderNest } from '@/babylon/world/statics/objects/spiderNest'
import { TRASH_PILE_STATIC_ID } from '@game/world/statics/trashPile'
import { CAVERN_CRYSTAL_STATIC_ID, normalizeCavernCrystal } from '@game/world/statics/cavernCrystal'
import type { TrashPile } from '@/babylon/world/statics/objects/trashPile'
import { Renderer } from '@/babylon/scene/renderer'
import { MyPlayer } from '@/data/myPlayer'
import { DEFAULT_STONE_WALL_PRECISION, DEFAULT_STONE_WALL_WIDTH } from '@/babylon/world/statics/staticsCodebook'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import type { StaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import type { CavernArchway } from '@/babylon/world/statics/objects/cavernArchway'
import { WALL_TORCH_STATIC_ID, TORCH_STAND_STATIC_ID, LANTERN_STAND_STATIC_ID, STONE_ENTRANCE_STATIC_ID, FIREPLACE_SMALL_STATIC_ID, FIREPLACE_LARGE_STATIC_ID, CEMETERY_EMBER_BOWL_STATIC_ID, PALISADE_WALL_2_STATIC_ID, PALISADE_SMALL_STATIC_ID, PALISADE_SPIKED_STATIC_ID, WALKABLE_BLOCK_STATIC_ID, CAMP_FENCE_STATIC_ID, CEMETERY_IRON_FENCE_STATIC_ID, STONE_WALL_STATIC_ID, CAMP_BENCH_STATIC_ID, PLANK_PILE_STATIC_ID, LOG_PILE_STATIC_ID, SUPPLY_CRATE_STATIC_ID, STUMP_WITH_AXE_STATIC_ID, WATER_TROUGH_2X1_STATIC_ID, STONE_FRAME_GRAVE_STATIC_ID, COBWEB_STATIC_ID, CEMETERY_STATIC_IDS, LIGHT_SOURCE_STATIC_IDS } from './gmObjectTypes'
import { stoneWallAttributes, stoneWallAttributeValues, validStoneWallBounds } from './gmStoneWallAttributes'
import { GmTabs, GMManager } from './GM'

export const gmStaticTools = {
    moveSelectedStatic(toX: number, toZ: number) {
        const object = GMManager.editingStatic.value
        if (!object || GMManager.pendingDelete) return
        const {x, z} = object.position
        if (x === toX && z === toZ) return
        const crystalPlacement = GMManager.crystalMovePlacement.value
        Connector.sendMessage(new GMStaticObjectChange('MOVE_OBJECT', [{x, z, type: object.type, toX, toZ,
            ...(crystalPlacement ? {crystalPlacement} : {})}]))
        this.clearStaticSelection()
        if (crystalPlacement) {
            GMManager.selectedStatic.value = object.type
            GMManager.pendingWallObject = {worldId: MyPlayer.worldId, x: toX, z: toZ, type: object.type}
        }
    },

    deleteSelectedStatic() {
        const object = GMManager.editingStatic.value
        if (!object || GMManager.selectedStoneWallTiles.value.length > 1) return false
        this.requestStaticDelete(object.position.x, object.position.z, object.type)
        return true
    },

    deleteSelectedStaticFromKeyboard() {
        if (!GMManager.gmPanelVisible.value || GMManager.pendingDelete || GMManager.deleteConfirmationVisible.value) return false
        const object = GMManager.editingStatic.value
        return !!object && GMManager.activeStaticTypes?.has(object.type) === true && this.deleteSelectedStatic()
    },

    requestStaticDelete(x: number, z: number, staticType?: number) {
        const isContainer = staticType === undefined
            ? StaticsManager.getObjectsOnTile(x, z).some((obj) => staticContainers.has(obj.type))
            : staticContainers.has(staticType)
        if (!isContainer) {
            this.removeStatic(x, z, staticType)
            this.closeDeleteConfirmation()
            return
        }
        GMManager.deleteConfirmationVisible.value = false
        GMManager.pendingDelete = {type: 'STATIC', x, z, staticType}
        Connector.sendMessage(new GMStaticDeleteInfoRequest(x, z, staticType))
    },

    consumeStaticDeleteInfo(data: GMStaticDeleteInfoData) {
        if (GMManager.pendingDelete?.type !== 'STATIC'
            || GMManager.pendingDelete.x !== data.x || GMManager.pendingDelete.z !== data.z
            || GMManager.pendingDelete.staticType !== data.staticType) return
        if (data.barrelCount === 0) {
            if (data.staticType === undefined) this.removeStatic(data.x, data.z)
            this.closeDeleteConfirmation()
            return
        }
        const itemLabel = data.itemCount === 1 ? 'item' : data.itemCount >= 2 && data.itemCount <= 4 ? 'itemy' : 'itemů'
        GMManager.deleteConfirmationTitle.value = data.barrelCount === 1 ? 'Smazat úložiště' : 'Smazat všechna úložiště'
        GMManager.deleteConfirmationMessage.value = data.barrelCount === 1
            ? `Opravdu chcete smazat úložiště? Obsahuje ${data.itemCount} ${itemLabel}.`
            : `Opravdu chcete smazat ${data.barrelCount} úložišť? Celkem obsahují ${data.itemCount} ${itemLabel}.`
        GMManager.deleteConfirmationVisible.value = true
    },

    confirmDelete() {
        if (!GMManager.pendingDelete) return
        if (GMManager.pendingDelete.type === 'BUILDING') {
            Connector.sendMessage(new GMBuildingChange('REMOVE', {id: GMManager.pendingDelete.id}))
            if (GMManager.editingBuilding.value?.id === GMManager.pendingDelete.id) GMManager.cancelBuildingEdit()
        } else {
            const {x, z, staticType} = GMManager.pendingDelete
            this.removeStatic(x, z, staticType)
        }
        this.closeDeleteConfirmation()
    },

    removeStatic(x: number, z: number, staticType?: number) {
        Connector.sendMessage(new GMStaticObjectChange('REMOVE_ON_TILE', [{x, z, type: staticType}]))
        const selected = GMManager.editingStatic.value
        if (selected && selected.type === staticType && selected.position.x === x && selected.position.z === z) {
            this.clearStaticSelection()
        }
    },

    closeDeleteConfirmation() {
        GMManager.deleteConfirmationVisible.value = false
        GMManager.pendingDelete = null
    },

    createWallFenceData(x: number, z: number, type: number) {
        const data: {x: number, z: number, type: number, meta?: Record<string, number | string | boolean>} = {x, z, type}
        if (type === PALISADE_WALL_2_STATIC_ID || type === PALISADE_SMALL_STATIC_ID || type === CAMP_FENCE_STATIC_ID
            || type === CEMETERY_IRON_FENCE_STATIC_ID
            || type === STONE_WALL_STATIC_ID) {
            data.meta = {orientation: GMManager.palisadeOrientation.value}
            if (type === CAMP_FENCE_STATIC_ID) data.meta.damaged = GMManager.campFenceDamaged.value
            if (type === CEMETERY_IRON_FENCE_STATIC_ID) {
                data.meta.corner = GMManager.cemeteryFenceIsCorner.value ? DEFAULT_CEMETERY_FENCE_CORNER : ''
            }
            if (type === STONE_WALL_STATIC_ID) {
                data.meta.precision = GMManager.stoneWallPrecision.value
                data.meta.damage = GMManager.stoneWallDamage.value
                data.meta.height = GMManager.stoneWallHeight.value
                data.meta.width = GMManager.stoneWallWidth.value
            }
        } else if (type === PALISADE_SPIKED_STATIC_ID) {
            data.meta = {facing: GMManager.spikedPalisadeFacing.value}
        } else if (type === WOODEN_PIER_STATIC_ID) {
            data.meta = normalizeWoodenPier({length: GMManager.pierLength.value, orientation: GMManager.pierOrientation.value})
        } else if (type === WALKABLE_BLOCK_STATIC_ID) {
            data.meta = {
                surfaceHeight: GMManager.walkableBlockHeight.value,
                widthX: GMManager.walkableBlockWidthX.value,
                widthZ: GMManager.walkableBlockWidthZ.value,
                material: GMManager.walkableBlockMaterial.value,
            }
        }
        return data
    },

    createStaticData(x: number, z: number, type: number) {
        const data: {x: number, z: number, type: number, meta?: Record<string, number | string | boolean>} = {x, z, type}
        if (type === CAVERN_CRYSTAL_STATIC_ID) {
            data.meta = {...GMManager.crystal}
            return data
        }
        if (type === CAVERN_ARCHWAY_STATIC_ID) {
            data.meta = {precision: GMManager.cavernArchwayPrecision.value}
            return data
        }
        if (type === SPIDER_NEST_STATIC_ID) {
            data.meta = {nestSize: GMManager.spiderNestSize.value, nestColor: GMManager.spiderNestColor.value,
                nestTheme: GMManager.spiderNestTheme.value,
                ...normalizeSpiderNestOffset(GMManager.spiderNestOffset)}
            return data
        }
        if (type === TRASH_PILE_STATIC_ID) {
            data.meta = {trashSize: GMManager.trashPileSize.value}
            return data
        }
        if (type === 404) {
            data.meta = {signCount: GMManager.signCount.value}
            GMManager.signDirections.value.forEach((direction, index) => { data.meta![`sign${index + 1}`] = direction })
            GMManager.signTexts.value.forEach((text, index) => { data.meta![`sign${index + 1}Text`] = text })
            return data
        }
        if (type === STONE_OBSTACLE_STATIC_ID) {
            data.meta = {
                length: GMManager.stoneObstacleLength.value,
                orientation: GMManager.stoneObstacleOrientation.value,
                ...normalizeStoneObstacleRequirements(GMManager.stoneObstacleRequirements),
            }
            return data
        }
        const lightMetadata = {lightIntensity: GMManager.lightIntensity.value, lightRange: GMManager.lightRange.value}
        if (type === FIREPLACE_SMALL_STATIC_ID || type === FIREPLACE_LARGE_STATIC_ID) {
            data.meta = {...lightMetadata, allowWaiting: GMManager.allowWaiting.value}
        } else if (type === CEMETERY_EMBER_BOWL_STATIC_ID) {
            data.meta = lightMetadata
        } else if (type === WALL_TORCH_STATIC_ID) {
            const offset = GMManager.torchOffset.value
            const rotation = GMManager.torchRotation.value
            data.meta = {facing: GMManager.torchFacing.value, mountHeight: GMManager.torchMountHeight.value,
                offsetX: offset.x, offsetZ: offset.z, rotationX: rotation.x, rotationY: rotation.y, rotationZ: rotation.z,
                ...lightMetadata}
        } else if (type === TORCH_STAND_STATIC_ID || type === LANTERN_STAND_STATIC_ID) {
            data.meta = {facing: GMManager.torchFacing.value, ...lightMetadata}
        } else if (type === TIMBER_BEAM_STATIC_ID) {
            data.meta = normalizeTimberBeamTransform(GMManager.timberBeamTransform)
        } else if (ruinInfo.has(type)) {
            data.meta = {facing: GMManager.campObjectFacing.value, stoneTone: GMManager.stoneTone.value,
                overgrown: GMManager.overgrown.value, compactRuin: GMManager.compactRuin.value}
        } else if (primitiveCampInfo.has(type)) {
            data.meta = {...normalizePrimitiveCamp(type, {
                facing: GMManager.campObjectFacing.value as PrimitiveCampMetadata['facing'],
                lantern: GMManager.primitiveCampLantern.value,
                roofSnow: GMManager.primitiveCampRoofSnow.value,
                campScale: GMManager.primitiveCampSize.value,
                diagonal: GMManager.primitiveCampDiagonal.value,
                fenceStyle: GMManager.primitiveCampFenceStyle.value,
            }), woodland: GMManager.woodland.value}
        } else if (type === LOG_PILE_STATIC_ID) {
            data.meta = {facing: GMManager.campObjectFacing.value, length: GMManager.logPileLength.value}
        } else if (type === CAMP_BENCH_STATIC_ID || type === PLANK_PILE_STATIC_ID
            || type === SUPPLY_CRATE_STATIC_ID || staticContainers.has(type)
            || type === STUMP_WITH_AXE_STATIC_ID || type === WATER_TROUGH_2X1_STATIC_ID
            || CEMETERY_STATIC_IDS.has(type)) {
            data.meta = {facing: GMManager.campObjectFacing.value}
            if (type === CAMP_BENCH_STATIC_ID) data.meta.fur = GMManager.benchFur.value
            if (type === STONE_FRAME_GRAVE_STATIC_ID) data.meta.displaced = GMManager.graveSlabDisplaced.value
            if (type === 324 && GMManager.cemeteryMourner.value) data.meta.monument = 'mourner'
        } else if (type === COBWEB_STATIC_ID || humanRemains.has(type)) {
            data.meta = {facing: GMManager.campObjectFacing.value}
        } else if (type === STONE_ENTRANCE_STATIC_ID) {
            const indoor = Renderer.environmentType === 'indoor'
            const crypt = !indoor && GMManager.crypt.value
            data.meta = {
                facing: GMManager.entranceFacing.value,
                passage: indoor ? GMManager.passage.value : '',
                crypt,
                ...(crypt && {stoneTone: GMManager.stoneTone.value, overgrown: GMManager.overgrown.value,
                    compactRuin: GMManager.compactRuin.value}),
                destinationWorldId: GMManager.entranceDestinationWorld.value,
                destinationX: GMManager.entranceDestinationX.value,
                destinationZ: GMManager.entranceDestinationZ.value,
                ...lightMetadata,
            }
        }
        return data
    },

    applyStoneWallBounds(bounds: StoneWallBounds, mode: 'randomize' | 'keepRatio') {
        const walls = selectedStoneWalls.value
        const current = selectedStoneWallAttributes.value
        if (GMManager.tab !== GmTabs.WALLS_AND_FENCES_EDIT || !current || !validStoneWallBounds(bounds)) return

        const data = walls.map(wall => {
            const {x, z} = wall.position
            const meta: Record<string, number | string> = {}
            for (const attribute of stoneWallAttributes) {
                const values = stoneWallAttributeValues[attribute]
                const min = values.indexOf(bounds.ranges[attribute].min)
                const max = values.indexOf(bounds.ranges[attribute].max)
                const original = current.ranges[attribute]
                const originalIndex = values.indexOf(wall[attribute])
                let index: number
                if (mode === 'randomize') {
                    index = min + Math.floor(Math.random() * (max - min + 1))
                } else if (original.min === original.max) {
                    index = Math.max(min, Math.min(max, originalIndex))
                } else {
                    const originalMin = values.indexOf(original.min)
                    const originalMax = values.indexOf(original.max)
                    index = min + Math.round((originalIndex - originalMin) * (max - min) / (originalMax - originalMin))
                }
                meta[attribute] = values[index]
            }
            if (bounds.orientation !== '–') meta.orientation = bounds.orientation
            return {x, z, type: STONE_WALL_STATIC_ID, meta}
        })
        Connector.sendMessage(new GMStaticObjectChange('UPDATE_OBJECT', data))
    },

    toggleStoneWallSelection(wall: StaticObject) {
        const {x, z} = wall.position
        const tiles = GMManager.selectedStoneWallTiles.value
        if (tiles.length === 0) {
            this.beginStaticEdit(wall)
            return
        }
        const remaining = tiles.filter(tile => tile.x !== x || tile.z !== z)
        if (remaining.length === tiles.length) {
            GMManager.selectedStoneWallTiles.value = [...tiles, {x, z}]
        } else if (remaining.length > 1) {
            GMManager.selectedStoneWallTiles.value = remaining
        } else {
            this.clearStaticSelection()
            const tile = remaining[0]
            const selected = tile && StaticsManager.getStoneWallAt(tile.x, tile.z)
            if (selected) this.beginStaticEdit(selected)
        }
    },

    consumePlacedWallObject(object: StaticObject) {
        const pending = GMManager.pendingWallObject
        if (!pending || object.type !== pending.type || MyPlayer.worldId !== pending.worldId
            || object.position.x !== pending.x || object.position.z !== pending.z) return
        GMManager.pendingWallObject = null
        if (GMManager.gmPanelVisible.value && GMManager.tab === GmTabs.STATICS_EDIT
            && GMManager.selectedStatic.value === pending.type) this.beginStaticEdit(object)
    },

    beginStaticEdit(object: StaticObject, tile: {x: number, z: number} = object.position) {
        const selected = GMManager.editingStatic.value
        if (GMManager.selectedStoneWallTiles.value.length <= 1 && selected && selected.type === object.type
            && selected.position.x === object.position.x && selected.position.z === object.position.z) {
            GMManager.staticPickTile.value = tile
            return
        }
        this.clearStaticSelection()

        GMManager.staticPickTile.value = tile
        GMManager.editingStatic.value = object
        if (object.type === CAVERN_ARCHWAY_STATIC_ID) {
            GMManager.cavernArchwayPrecision.value = (object as CavernArchway).status.precision
            return
        }
        if (object.type === SPIDER_NEST_STATIC_ID) {
            const {nestSize, nestColor, nestTheme} = (object as SpiderNest).status
            GMManager.spiderNestSize.value = nestSize
            GMManager.spiderNestColor.value = nestColor ?? ''
            GMManager.spiderNestTheme.value = nestTheme
            Object.assign(GMManager.spiderNestOffset, normalizeSpiderNestOffset((object as SpiderNest).status))
            return
        }
        if (object.type === TRASH_PILE_STATIC_ID) {
            if (GMManager.tab === GmTabs.STATICS_EDIT) GMManager.selectedStatic.value = object.type
            GMManager.trashPileSize.value = (object as TrashPile).status.trashSize
            return
        }
        if (GMManager.tab === GmTabs.WALLS_AND_FENCES_EDIT) GMManager.selectedWallFence.value = object.type
        else GMManager.selectedStatic.value = object.type

        if (object.type === STONE_WALL_STATIC_ID) {
            const {x, z} = object.position
            GMManager.selectedStoneWallTiles.value = [{x, z}]
        }
        const status = object.status ?? {}
        if (object.type === CAVERN_CRYSTAL_STATIC_ID) {
            Object.assign(GMManager.crystal, normalizeCavernCrystal(status))
            return
        }
        if (ruinInfo.has(object.type) || object.type === STONE_ENTRANCE_STATIC_ID) {
            GMManager.stoneTone.value = status.stoneTone ?? 'grey'
            GMManager.compactRuin.value = status.compactRuin === true
            GMManager.overgrown.value = status.overgrown === true
        }
        if (object.type === 404) {
            GMManager.signCount.value = status.signCount ?? 4
            GMManager.signTexts.value = [status.sign1Text ?? '', status.sign2Text ?? '', status.sign3Text ?? '', status.sign4Text ?? '']
            GMManager.signDirections.value = [status.sign1 ?? '+X', status.sign2 ?? '-X', status.sign3 ?? '+Z', status.sign4 ?? '-Z']
        }
        if (LIGHT_SOURCE_STATIC_IDS.has(object.type)) {
            GMManager.lightIntensity.value = status.lightIntensity ?? 5
            GMManager.lightRange.value = status.lightRange ?? 5
        }
        if (object.type === FIREPLACE_SMALL_STATIC_ID || object.type === FIREPLACE_LARGE_STATIC_ID) {
            GMManager.allowWaiting.value = status.allowWaiting === true
        }
        if (object.type === PALISADE_WALL_2_STATIC_ID || object.type === PALISADE_SMALL_STATIC_ID || object.type === CAMP_FENCE_STATIC_ID
            || object.type === CEMETERY_IRON_FENCE_STATIC_ID
            || object.type === STONE_WALL_STATIC_ID) {
            GMManager.palisadeOrientation.value = status.orientation === 'X' ? 'X' : 'Z'
            if (object.type === CAMP_FENCE_STATIC_ID) GMManager.campFenceDamaged.value = status.damaged === true
            if (object.type === CEMETERY_IRON_FENCE_STATIC_ID) {
                GMManager.cemeteryFenceIsCorner.value = isCemeteryFenceCorner(status.corner)
            }
            if (object.type === STONE_WALL_STATIC_ID) {
                GMManager.stoneWallPrecision.value = status.precision ?? DEFAULT_STONE_WALL_PRECISION
                GMManager.stoneWallDamage.value = status.damage ?? 1
                GMManager.stoneWallHeight.value = status.height ?? 1
                GMManager.stoneWallWidth.value = status.width ?? DEFAULT_STONE_WALL_WIDTH
            }
        } else if (object.type === PALISADE_SPIKED_STATIC_ID) {
            GMManager.spikedPalisadeFacing.value = status.facing ?? '+Z'
        } else if (object.type === WOODEN_PIER_STATIC_ID) {
            const pier = normalizeWoodenPier(status)
            GMManager.pierLength.value = pier.length
            GMManager.pierOrientation.value = pier.orientation
        } else if (object.type === WALKABLE_BLOCK_STATIC_ID) {
            GMManager.walkableBlockHeight.value = status.surfaceHeight === 0.5 ? 0.5 : 1
            GMManager.walkableBlockWidthX.value = normalizeWalkableBlockWidth(status.widthX ?? status.width)
            GMManager.walkableBlockWidthZ.value = normalizeWalkableBlockWidth(status.widthZ ?? status.width)
            GMManager.walkableBlockMaterial.value = status.material ?? 'WOOD'
        } else if (object.type === WALL_TORCH_STATIC_ID) {
            GMManager.torchFacing.value = status.facing ?? '-Z'
            GMManager.torchMountHeight.value = status.mountHeight ?? 2
            GMManager.torchOffset.value = {x: status.offsetX ?? 0, z: status.offsetZ ?? 0}
            GMManager.torchRotation.value = {x: status.rotationX ?? 0, y: status.rotationY ?? 0, z: status.rotationZ ?? 0}
        } else if (object.type === TORCH_STAND_STATIC_ID || object.type === LANTERN_STAND_STATIC_ID) {
            GMManager.torchFacing.value = status.facing ?? '+Z'
        } else if (object.type === TIMBER_BEAM_STATIC_ID) {
            Object.assign(GMManager.timberBeamTransform, normalizeTimberBeamTransform(status))
        } else if (ruinInfo.has(object.type)) {
            GMManager.campObjectFacing.value = status.facing ?? '+Z'
        } else if (primitiveCampInfo.has(object.type)) {
            GMManager.woodland.value = status.woodland === true
            const camp = normalizePrimitiveCamp(object.type, status)
            GMManager.campObjectFacing.value = camp.facing ?? '+Z'
            GMManager.primitiveCampLantern.value = camp.lantern ?? false
            GMManager.primitiveCampRoofSnow.value = camp.roofSnow ?? 'auto'
            GMManager.primitiveCampSize.value = camp.campScale ?? 1
            GMManager.primitiveCampDiagonal.value = camp.diagonal ?? 0
            GMManager.primitiveCampFenceStyle.value = camp.fenceStyle ?? 'stakes'
        } else if (object.type === LOG_PILE_STATIC_ID) {
            GMManager.campObjectFacing.value = status.facing ?? '+Z'
            GMManager.logPileLength.value = status.length === 2 || status.length === 3 ? status.length : 1
        } else if (object.type === STONE_OBSTACLE_STATIC_ID) {
            const {length, orientation, ...requirements} = normalizeStoneObstacle(status)
            GMManager.stoneObstacleLength.value = length
            GMManager.stoneObstacleOrientation.value = orientation
            Object.assign(GMManager.stoneObstacleRequirements, requirements)
        } else if (object.type === CAMP_BENCH_STATIC_ID || object.type === PLANK_PILE_STATIC_ID
            || object.type === SUPPLY_CRATE_STATIC_ID || staticContainers.has(object.type)
            || object.type === STUMP_WITH_AXE_STATIC_ID || object.type === WATER_TROUGH_2X1_STATIC_ID
            || CEMETERY_STATIC_IDS.has(object.type)) {
            GMManager.campObjectFacing.value = status.facing ?? '+Z'
            if (object.type === CAMP_BENCH_STATIC_ID) GMManager.benchFur.value = status.fur === true
            if (object.type === STONE_FRAME_GRAVE_STATIC_ID) GMManager.graveSlabDisplaced.value = status.displaced === true
            if (object.type === 324) GMManager.cemeteryMourner.value = status.monument === 'mourner'
        } else if (object.type === COBWEB_STATIC_ID || humanRemains.has(object.type)) {
            GMManager.campObjectFacing.value = status.facing ?? '+Z'
        } else if (object.type === STONE_ENTRANCE_STATIC_ID) {
            GMManager.passage.value = status.passage ?? ''
            GMManager.crypt.value = status.crypt === true
            GMManager.entranceFacing.value = status.facing ?? '+Z'
            GMManager.entranceDestinationWorld.value = status.destinationWorldId ?? MyPlayer.worldId
            GMManager.entranceDestinationX.value = status.destinationX ?? 0
            GMManager.entranceDestinationZ.value = status.destinationZ ?? 0
        }
    },

    clearStaticSelection() {
        GMManager.pendingWallObject = null
        const object = GMManager.editingStatic.value
        if (!object) return
        GMManager.editingStatic.value = null
        GMManager.staticPickTile.value = null
        GMManager.movingStatic.value = false
        if (GMManager.selectedStoneWallTiles.value.length) GMManager.selectedStoneWallTiles.value = []
        this.closeDeleteConfirmation()
        if (object.type === CAMP_FENCE_STATIC_ID) GMManager.campFenceDamaged.value = false
        if (object.type === CEMETERY_IRON_FENCE_STATIC_ID) GMManager.cemeteryFenceIsCorner.value = false
        if (object.type === STONE_FRAME_GRAVE_STATIC_ID) GMManager.graveSlabDisplaced.value = false
        if (object.type === 324) GMManager.cemeteryMourner.value = false
        if (object.type === CAMP_BENCH_STATIC_ID) GMManager.benchFur.value = false
        if (object.type === FIREPLACE_SMALL_STATIC_ID || object.type === FIREPLACE_LARGE_STATIC_ID) GMManager.allowWaiting.value = false
        if (object.type === STONE_WALL_STATIC_ID) {
            GMManager.stoneWallPrecision.value = DEFAULT_STONE_WALL_PRECISION
            GMManager.stoneWallDamage.value = 1
            GMManager.stoneWallHeight.value = 1
            GMManager.stoneWallWidth.value = DEFAULT_STONE_WALL_WIDTH
        }
        if (GMManager.tab === GmTabs.WALLS_AND_FENCES_EDIT) GMManager.selectedWallFence.value = 0
        if (GMManager.tab === GmTabs.STATICS_EDIT) GMManager.selectedStatic.value = 0
    },
}

const selectedStoneWalls = computed(() => {
    const tiles = GMManager.selectedStoneWallTiles.value
    if (tiles.length < 2) return []
    // Network updates can replace a wall instance at the same tile.
    StaticsManager.objectsRevision.value
    return tiles.flatMap(({x, z}) => {
        const wall = StaticsManager.getStoneWallAt(x, z)
        return wall ? [wall] : []
    })
})

export const selectedStoneWallAttributes = computed<StoneWallBounds | null>(() => {
    const walls = selectedStoneWalls.value
    if (walls.length < 2) return null
    const orientation = walls[0].getOrientation()
    const range = (attribute: StoneWallAttribute) => {
        const values = walls.map(wall => wall[attribute])
        return {min: Math.min(...values), max: Math.max(...values)}
    }
    return {
        orientation: walls.every(wall => wall.getOrientation() === orientation) ? orientation : '–',
        ranges: {precision: range('precision'), damage: range('damage'), height: range('height'), width: range('width')},
    }
})
