import { Camera, Vector3 } from '@babylonjs/core'
import type { WorldData } from '@/data/worldDataManager'
import { Lights } from '@/babylon/scene/lights'
import { hitsTeepeeWall, isInsideTeepee, primitiveDwellings, PRIMITIVE_ENTRANCE_WIDTH, PRIMITIVE_TEEPEE,
    TEEPEE_ENTRANCE_WIDTH, TEEPEE_RADIUS, type PrimitiveDwellingType } from '@game/world/buildings/primitiveDwelling'
import { campSurfaceWeather, primitiveCampWoodSides } from '../statics/objects/primitiveCamp'
import { buildingLanternPosition, registerMountedLantern, unregisterMountedLantern, type PrimitiveCampBatches } from '../statics/primitiveCampBatches'
import { campMapGroundContact } from '../statics/primitiveCampGround'
import { houseWallMask } from './houseVisibility'
import { GabledBuildingView } from './gabledBuildingView'
import type { BuildingData, BuildingFloor } from './buildingGeometry'

const floor: BuildingFloor = {paving: [], colors: [], shadows: []}

// The cutout IDs share the house shader but sit above its compact render slots.
export const primitiveDwellingSlot = (id: number) => 16384 + id

export class PrimitiveCampBuildingView extends GabledBuildingView {
    private readonly center = Vector3.Zero()
    private readonly lanternId: string
    private readonly shape: typeof primitiveDwellings[PrimitiveDwellingType]

    constructor(data: BuildingData, private readonly type: PrimitiveDwellingType) {
        const shape = primitiveDwellings[type]
        super({...data, doorOpen: true}, floor, shape.width, (shape.width - 1) / 2, .20, shape.depth,
            type === PRIMITIVE_TEEPEE ? TEEPEE_ENTRANCE_WIDTH : PRIMITIVE_ENTRANCE_WIDTH)
        this.shape = shape
        this.lanternId = `dwellingLantern_${data.id}`
        this.recountYPosition()
    }

    override getFloorTiles() { return this.getOccupiedTiles() }

    override getCollisionCenter() {
        return this.localTileToWorld((this.shape.width - 1) / 2, (this.shape.depth - 1) / 2)
    }

    override isPointInCollision(x: number, z: number, size: number) {
        if (this.type !== PRIMITIVE_TEEPEE) return super.isPointInCollision(x, z, size)
        const local = this.worldPointToLocal(x, z)
        return hitsTeepeeWall(local.x - (TEEPEE_RADIUS - .5), local.z - (TEEPEE_RADIUS - .5), size)
    }

    override containsInteriorPoint(x: number, z: number) {
        if (this.type !== PRIMITIVE_TEEPEE) return super.containsInteriorPoint(x, z)
        const local = this.worldPointToLocal(x, z)
        return isInsideTeepee(local.x - (TEEPEE_RADIUS - .5), local.z - (TEEPEE_RADIUS - .5))
    }

    override recountYPosition() {
        super.recountYPosition()
        const {x, z} = this.getCollisionCenter()
        this.center.set(x, this.position.y, z)
    }

    get roofTopY() { return this.position.y + this.shape.ridge + .74 }
    get renderSlot() { return this.visible ? primitiveDwellingSlot(this.data.id) : -2 }

    nearWalls(camera: Camera) {
        const eye = camera.globalPosition, yaw = this.rotation.y
        const dx = eye.x - this.center.x, dz = eye.z - this.center.z
        const sin = Math.sin(yaw), cos = Math.cos(yaw)
        return houseWallMask(dx * cos - dz * sin, dx * sin + dz * cos, this.shape.width / 2, this.shape.depth / 2)
    }

    appendBatchedDwelling(batches: PrimitiveCampBatches, map: WorldData['blockMap']) {
        const lantern = this.data.appearance?.lantern === true
        const {x, z} = this.data
        const [roofSnow, baseSnow] = campSurfaceWeather(map, x, z, this.getWidth(), this.getDepth(), this.data.appearance?.roofSnow)
        const ground = Lights.indoor ? undefined : campMapGroundContact(map, this.center, 'mud')
        batches.addDwelling(this.type, this.center, this.rotation.y, primitiveCampWoodSides(), lantern,
            [roofSnow, baseSnow, ground], this.renderSlot)
        if (!lantern) return
        const anchor = buildingLanternPosition(this.center, this.shape.depth, this.rotation.y, this.type)
        batches.addBuildingLantern(anchor, this.rotation.y)
        registerMountedLantern(batches.scene, this.lanternId, anchor)
    }

    setVisible(visible: boolean) {
        if (!visible && this.visible && this.data.appearance?.lantern) unregisterMountedLantern(this.lanternId)
        this.visible = visible
    }

    dispose() { this.setVisible(false) }
}
