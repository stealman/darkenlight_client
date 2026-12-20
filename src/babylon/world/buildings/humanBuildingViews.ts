import { Camera, Vector3 } from '@babylonjs/core'
import { WorldData, WorldDataManager } from '@/data/worldDataManager'
import { ViewportManager } from '@/utils/viewport'
import { Lights } from '@/babylon/scene/lights'
import { MyPlayer } from '@/data/myPlayer'
import { HumanHouseBatch, houseSnowAmount, isDampGround } from './humanHouseBatch'
import type { HumanBuildingInstance, HumanHouseInstance, DoorBuildingLayout, HumanShelterLayout } from './humanHouseBatch'
import { createMausoleum } from './mausoleumLayout'
import { createHumanHouse, HUMAN_HOUSE_WIDTH } from './humanHouseLayout'
import { createHumanShelter, SHELTER_FENCE_THICKNESS, SHELTER_POST_SIZE } from './humanShelterLayout'
import { houseWallMask } from './houseVisibility'
import { createStaticVariation } from '../statics/staticVariation'
import { type BuildingData, type BuildingFacing, HOUSE_DEPTH, STONE_MAUSOLEUM_TYPE, MAUSOLEUM_SIZE, MAUSOLEUM_ENTRANCE_CENTER_X, MAUSOLEUM_ENTRANCE_COLLISION_WIDTH, MAUSOLEUM_WALL_THICKNESS, DOOR_COLLISION_WIDTH, CABIN_TYPE, CABIN_WIDTH, CABIN_WALL_THICKNESS, SHED_TYPE, WALL_THICKNESS, DOOR_CENTER_X, SHED_MIN_SIZE, type BuildingFloor } from './buildingGeometry'
import { registerMountedLantern, unregisterMountedLantern, buildingLanternPosition } from '../statics/primitiveCampBatches'
import { StaticsManager } from '../statics/staticsManager'
import { GabledBuildingView } from './gabledBuildingView'

export class HumanHouseView extends GabledBuildingView {
    private readonly lanternId: string
    private readonly hasLantern: boolean
    readonly layout: DoorBuildingLayout
    instance?: HumanHouseInstance
    private readonly center = Vector3.Zero()

    constructor(data: BuildingData, floor: BuildingFloor, private readonly batch: HumanHouseBatch) {
        const cabin = data.tp === CABIN_TYPE
        const mausoleum = data.tp === STONE_MAUSOLEUM_TYPE
        super(data, floor, mausoleum ? MAUSOLEUM_SIZE : cabin ? CABIN_WIDTH : HUMAN_HOUSE_WIDTH,
            mausoleum ? MAUSOLEUM_ENTRANCE_CENTER_X : cabin ? (CABIN_WIDTH - 1) / 2 : DOOR_CENTER_X,
            mausoleum ? MAUSOLEUM_WALL_THICKNESS : cabin ? CABIN_WALL_THICKNESS : WALL_THICKNESS,
            mausoleum ? MAUSOLEUM_SIZE : HOUSE_DEPTH, mausoleum ? MAUSOLEUM_ENTRANCE_COLLISION_WIDTH : DOOR_COLLISION_WIDTH)
        this.lanternId = `houseLantern_${data.id}`
        this.hasLantern = data.appearance?.lantern === true
        const seed = createStaticVariation(MyPlayer.worldId, data, data.tp).unit(0) * 0x100000000
        // The optional lean-to is visual and extends outside the collision footprint.
        this.layout = mausoleum ? createMausoleum(this.facing, seed, batch.detail) : createHumanHouse({
            facing: this.facing, seed, porch: false, logWalls: cabin,
            width: cabin ? CABIN_WIDTH : HUMAN_HOUSE_WIDTH, roofTone: cabin ? 'slateGray' : undefined,
            ...data.appearance,
        }, batch.detail)
        const center = this.getCollisionCenter()
        this.center.set(center.x, 0, center.z)
        this.recountYPosition()
    }

    override recountYPosition() {
        super.recountYPosition()
        this.center.y = this.position.y
        if (this.instance && this.instance.origin.y !== this.position.y) {
            this.batch.moveUp(this.instance, this.position.y)
            Lights.invalidateStaticShadowMaps()
        }
    }

    get renderSlot() { return this.visible ? this.batch.getSlot(this.instance) : -2 }

    nearWalls(camera: Camera) {
        const eye = camera.globalPosition
        return houseWallMask(eye.x - this.center.x, eye.z - this.center.z, this.layout.halfExtentX, this.layout.halfExtentZ)
    }

    setVisible(visible: boolean) {
        this.visible = visible
        if (!visible && this.hasLantern) unregisterMountedLantern(this.lanternId)
    }
    get roofTopY() { return this.center.y + this.layout.ridgeY + ('chimney' in this.layout ? this.layout.chimney?.height ?? 0 : 0) + 0.10 }

    updateDoorAnimation(timeRate: number) {
        if (this.advanceDoor(timeRate) && this.renderSlot >= 0) {
            this.batch.animateDoor(this.instance!, this.doorProgress)
            Lights.invalidateStaticShadowMaps()
        }
    }

    appendBatchedHouse(map: WorldData['blockMap']) {
        let snow = this.layout.roofSnow === 'auto' ? 0 : this.layout.roofSnow
        if (this.layout.roofSnow === 'auto' && !Lights.indoor) {
            for (let x = 0; x < this.layout.width; x++) {
                for (const z of [-1, 0, this.layout.depth - 1, this.layout.depth]) {
                    const edge = this.localTileToWorld(x, z)
                    snow = Math.max(snow, houseSnowAmount(map[edge.x]?.[edge.z]))
                }
            }
        }
        this.instance = this.batch.add(this.layout, this.center, snow, this.doorProgress,
            !Lights.indoor && isDampGround(map[this.data.x]?.[this.data.z]))
        if (this.hasLantern && StaticsManager.primitiveCamp) {
            const mount = buildingLanternPosition(this.center, this.layout.depth, this.layout.yaw)
            const batch = StaticsManager.primitiveCamp
            batch.addBuildingLantern(mount, this.layout.yaw)
            registerMountedLantern(batch.scene, this.lanternId, mount)
        }
    }

    dispose() {
        this.setVisible(false)
        this.instance = undefined
    }
}

export class ShedView {
    readonly layout: HumanShelterLayout
    private readonly center = Vector3.Zero()
    private instance?: HumanBuildingInstance<HumanShelterLayout>
    private previewYOffset = 0
    visible = false

    constructor(readonly data: BuildingData, private readonly batch: HumanHouseBatch) {
        const seed = createStaticVariation(MyPlayer.worldId, data, SHED_TYPE).unit(0) * 0x100000000
        this.layout = createHumanShelter({width: this.getWidth(), depth: this.getDepth(),
            facing: data.shedHighSide, sideFills: data.shedSideFills, seed, ...data.appearance}, batch.detail)
        const center = this.getCollisionCenter()
        this.center.set(center.x, 0, center.z)
        this.recountYPosition()
    }

    get renderSlot() { return this.visible ? this.batch.getSlot(this.instance) : -2 }

    nearWalls(camera: Camera) {
        const eye = camera.globalPosition
        return houseWallMask(eye.x - this.center.x, eye.z - this.center.z, this.layout.halfExtentX, this.layout.halfExtentZ)
    }

    setVisible(visible: boolean) { this.visible = visible }
    get groundY() { return this.center.y }
    get roofTopY() { return this.center.y + this.layout.ridgeY + 0.10 }

    appendBatchedHouse(map: WorldData['blockMap']) {
        let snow = this.layout.roofSnow === 'auto' ? 0 : this.layout.roofSnow
        if (this.layout.roofSnow === 'auto' && !Lights.indoor) {
            for (const x of [this.data.x, this.data.x + this.getWidth() - 1]) {
                for (const z of [this.data.z, this.data.z + this.getDepth() - 1]) {
                    snow = Math.max(snow, houseSnowAmount(map[x]?.[z]))
                }
            }
        }
        this.instance = this.batch.add(this.layout, this.center, snow, 0,
            !Lights.indoor && isDampGround(map[this.data.x]?.[this.data.z]))
    }

    getWidth() {
        return Number.isInteger(this.data.width) ? Math.max(SHED_MIN_SIZE, this.data.width!) : SHED_MIN_SIZE
    }

    getDepth() {
        return Number.isInteger(this.data.depth) ? Math.max(SHED_MIN_SIZE, this.data.depth!) : SHED_MIN_SIZE
    }

    getOccupiedTiles() {
        const tiles: {x: number, z: number}[] = []
        for (let x = 0; x < this.getWidth(); x++) {
            for (let z = 0; z < this.getDepth(); z++) {
                tiles.push({x: this.data.x + x, z: this.data.z + z})
            }
        }
        return tiles
    }

    getFloorTiles() {
        return []
    }

    getCollisionIndexTiles() {
        const tiles = new Map<string, {x: number, z: number}>()
        const addNearby = (x: number, z: number) => {
            for (let tileX = x - 1; tileX <= x + 1; tileX++) {
                for (let tileZ = z - 1; tileZ <= z + 1; tileZ++) {
                    tiles.set(`${tileX};${tileZ}`, {x: tileX, z: tileZ})
                }
            }
        }
        for (const x of [this.data.x, this.data.x + this.getWidth() - 1]) {
            for (const z of [this.data.z, this.data.z + this.getDepth() - 1]) addNearby(x, z)
        }
        for (const side of ['-X', '+X', '-Z', '+Z'] as BuildingFacing[]) {
            if (!this.hasShedSideFill(side)) continue
            const length = side === '-Z' || side === '+Z' ? this.getWidth() : this.getDepth()
            for (let offset = 0; offset < length; offset++) {
                addNearby(
                    this.data.x + (side === '-X' ? 0 : side === '+X' ? this.getWidth() - 1 : offset),
                    this.data.z + (side === '-Z' ? 0 : side === '+Z' ? this.getDepth() - 1 : offset),
                )
            }
        }
        return Array.from(tiles.values())
    }

    hasFloor() {
        return false
    }

    affectsInteriorLighting() {
        return false
    }

    isVisible() {
        return this.getOccupiedTiles().some((tile) => ViewportManager.isPointInVisibleMatrix(tile.x, tile.z, 1, this.center.y))
    }

    recountYPosition() {
        const block = WorldDataManager.getBlockMap()[this.data.x]?.[this.data.z]
        this.center.y = (block?.totalHeight ?? 0) + this.previewYOffset
        if (this.instance && this.instance.origin.y !== this.center.y) {
            this.batch.moveUp(this.instance, this.center.y)
            Lights.invalidateStaticShadowMaps()
        }
    }

    setPreviewYOffset(offset: number) {
        if (this.previewYOffset === offset) return false
        this.previewYOffset = offset
        this.recountYPosition()
        return true
    }

    isPointInCollision(x: number, z: number, size: number) {
        const halfMover = size / 2
        const halfPost = SHELTER_POST_SIZE / 2
        const hitsPost = [this.data.x - 0.5, this.data.x + this.getWidth() - 0.5].some((postX) => {
            return [this.data.z - 0.5, this.data.z + this.getDepth() - 0.5].some((postZ) => {
                return x - halfMover < postX + halfPost && x + halfMover > postX - halfPost
                    && z - halfMover < postZ + halfPost && z + halfMover > postZ - halfPost
            })
        })
        if (hitsPost) return true
        const minX = this.data.x - 0.5
        const maxX = this.data.x + this.getWidth() - 0.5
        const minZ = this.data.z - 0.5
        const maxZ = this.data.z + this.getDepth() - 0.5
        const halfFence = SHELTER_FENCE_THICKNESS / 2
        const intersects = (wallMinX: number, wallMaxX: number, wallMinZ: number, wallMaxZ: number) => {
            return x - halfMover < wallMaxX && x + halfMover > wallMinX
                && z - halfMover < wallMaxZ && z + halfMover > wallMinZ
        }
        return (this.hasShedSideFill('-X') && intersects(minX - halfFence, minX + halfFence, minZ, maxZ))
            || (this.hasShedSideFill('+X') && intersects(maxX - halfFence, maxX + halfFence, minZ, maxZ))
            || (this.hasShedSideFill('-Z') && intersects(minX, maxX, minZ - halfFence, minZ + halfFence))
            || (this.hasShedSideFill('+Z') && intersects(minX, maxX, maxZ - halfFence, maxZ + halfFence))
    }

    containsInteriorPoint(x: number, z: number) {
        return x > this.data.x - 0.4 && x < this.data.x + this.getWidth() - 0.6
            && z > this.data.z - 0.4 && z < this.data.z + this.getDepth() - 0.6
    }

    getDoorPosition() {
        return null
    }

    getCollisionCenter() {
        return {
            x: this.data.x + (this.getWidth() - 1) / 2,
            z: this.data.z + (this.getDepth() - 1) / 2,
        }
    }

    setDoorOpen(_open: boolean) {}

    updateDoorAnimation(_timeRate: number) {
        return false
    }

    dispose() {
        this.visible = false
        this.instance = undefined
    }

    private hasShedSideFill(side: BuildingFacing) {
        return this.data.shedSideFills?.[side] === 'CAMP_FENCE'
    }
}
