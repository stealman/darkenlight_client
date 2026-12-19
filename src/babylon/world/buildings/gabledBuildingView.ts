import { Vector3 } from '@babylonjs/core'
import { WorldDataManager } from '@/data/worldDataManager'
import { ViewportManager } from '@/utils/viewport'
import { AudioManager } from '@/babylon/audio/audioManager'
import { type BuildingData, type BuildingFacing, HOUSE_DEPTH, HUMAN_HOUSE_TYPE, STONE_MAUSOLEUM_TYPE, MAUSOLEUM_PILLAR_SIZE, FLOOR_HEIGHT, DOOR_COLLISION_WIDTH, DOOR_HEIGHT, DOOR_ANIMATION_DURATION, type BuildingFloor } from './buildingGeometry'

export abstract class GabledBuildingView {
    readonly facing: BuildingFacing
    readonly position = Vector3.Zero()
    readonly rotation = Vector3.Zero()
    visible = false
    doorProgress: number
    playCloseSoundWhenClosed = false
    private previewYOffset = 0

    constructor(readonly data: BuildingData, readonly floor: BuildingFloor,
        private readonly localWidth: number, private readonly doorCenterX: number, private readonly wallThickness: number, private readonly localDepth = HOUSE_DEPTH,
        private readonly entranceWidth = DOOR_COLLISION_WIDTH) {
        this.facing = data.facing === '+X' || data.facing === '-X' || data.facing === '-Z' ? data.facing : '+Z'
        const origin = this.localTileToWorld(0, 0)
        this.position.set(origin.x, 0, origin.z)
        this.rotation.y = this.facing === '+X' ? Math.PI / 2 : this.facing === '-X' ? -Math.PI / 2 : this.facing === '-Z' ? Math.PI : 0
        this.doorProgress = Number(data.doorOpen === true)
    }

    recountYPosition() {
        const block = WorldDataManager.getBlockMap()[this.data.x]?.[this.data.z]
        this.position.y = (block?.totalHeight ?? 0) + this.previewYOffset
    }

    setPreviewYOffset(offset: number) {
        if (this.previewYOffset === offset) return false
        this.previewYOffset = offset
        this.recountYPosition()
        return true
    }

    isVisible() {
        return this.getOccupiedTiles().some((tile) => ViewportManager.isPointInVisibleMatrix(tile.x, tile.z, 1, this.position.y))
    }

    getWidth() {
        return this.facing === '+X' || this.facing === '-X' ? this.localDepth : this.localWidth
    }

    getDepth() {
        return this.facing === '+X' || this.facing === '-X' ? this.localWidth : this.localDepth
    }

    localTileToWorld(localX: number, localZ: number) {
        if (this.facing === '+X') return {x: this.data.x + localZ, z: this.data.z + this.localWidth - 1 - localX}
        if (this.facing === '-Z') return {x: this.data.x + this.localWidth - 1 - localX, z: this.data.z + this.localDepth - 1 - localZ}
        if (this.facing === '-X') return {x: this.data.x + this.localDepth - 1 - localZ, z: this.data.z + localX}
        return {x: this.data.x + localX, z: this.data.z + localZ}
    }

    worldPointToLocal(worldX: number, worldZ: number) {
        const dx = worldX - this.data.x
        const dz = worldZ - this.data.z
        if (this.facing === '+X') return {x: this.localWidth - 1 - dz, z: dx}
        if (this.facing === '-Z') return {x: this.localWidth - 1 - dx, z: this.localDepth - 1 - dz}
        if (this.facing === '-X') return {x: dz, z: this.localDepth - 1 - dx}
        return {x: dx, z: dz}
    }

    getOccupiedTiles() {
        const tiles: {x: number, z: number}[] = []
        for (let dx = 0; dx < this.localWidth; dx++) {
            for (let dz = 0; dz < this.localDepth; dz++) {
                tiles.push(this.localTileToWorld(dx, dz))
            }
        }
        return tiles
    }

    getFloorTiles() {
        if (this.data.tp !== HUMAN_HOUSE_TYPE) return this.getOccupiedTiles()
        return [
            ...this.getOccupiedTiles(),
            ...[this.doorCenterX - 1, this.doorCenterX, this.doorCenterX + 1]
                .map((localX) => this.localTileToWorld(localX, this.localDepth)),
        ]
    }

    hasFloor() {
        return true
    }

    affectsInteriorLighting() {
        return true
    }

    getCollisionIndexTiles() {
        const tiles = this.getOccupiedTiles().filter((tile) => {
            const local = this.worldPointToLocal(tile.x, tile.z)
            const dx = local.x
            const dz = local.z
            return dx === 0 || dx === this.localWidth - 1 || dz === 0 || dz === this.localDepth - 1
        })
        for (let dx = -1; dx <= this.getWidth(); dx++) {
            tiles.push({x: this.data.x + dx, z: this.data.z - 1})
            tiles.push({x: this.data.x + dx, z: this.data.z + this.getDepth()})
        }
        for (let dz = 0; dz < this.getDepth(); dz++) {
            tiles.push({x: this.data.x - 1, z: this.data.z + dz})
            tiles.push({x: this.data.x + this.getWidth(), z: this.data.z + dz})
        }
        return tiles
    }

    isPointInCollision(x: number, z: number, size: number) {
        const local = this.worldPointToLocal(x, z)
        const half = size / 2
        const moverMinX = local.x - half
        const moverMaxX = local.x + half
        const moverMinZ = local.z - half
        const moverMaxZ = local.z + half
        const minX = -0.5
        const maxX = this.localWidth - 0.5
        const minZ = -0.5
        const maxZ = this.localDepth - 0.5
        const intersects = (wallMinX: number, wallMaxX: number, wallMinZ: number, wallMaxZ: number) => {
            return moverMinX < wallMaxX && moverMaxX > wallMinX
                && moverMinZ < wallMaxZ && moverMaxZ > wallMinZ
        }
        const halfPillar = (this.data.tp === STONE_MAUSOLEUM_TYPE ? MAUSOLEUM_PILLAR_SIZE : this.wallThickness) / 2
        const doorMinX = this.doorCenterX - this.entranceWidth / 2
        const doorMaxX = doorMinX + this.entranceWidth
        const hitsPillar = [minX, maxX].some((pillarX) => [minZ, maxZ].some((pillarZ) => {
            return intersects(
                pillarX - halfPillar,
                pillarX + halfPillar,
                pillarZ - halfPillar,
                pillarZ + halfPillar,
            )
        }))

        return hitsPillar
            || intersects(minX + halfPillar, maxX - halfPillar, minZ - this.wallThickness / 2, minZ + this.wallThickness / 2)
            || (!this.data.doorOpen && intersects(minX + halfPillar, maxX - halfPillar, maxZ - this.wallThickness / 2, maxZ + this.wallThickness / 2))
            || (this.data.doorOpen && intersects(minX + halfPillar, doorMinX, maxZ - this.wallThickness / 2, maxZ + this.wallThickness / 2))
            || (this.data.doorOpen && intersects(doorMaxX, maxX - halfPillar, maxZ - this.wallThickness / 2, maxZ + this.wallThickness / 2))
            || intersects(minX - this.wallThickness / 2, minX + this.wallThickness / 2, minZ + halfPillar, maxZ - halfPillar)
            || intersects(maxX - this.wallThickness / 2, maxX + this.wallThickness / 2, minZ + halfPillar, maxZ - halfPillar)
    }

    containsInteriorPoint(x: number, z: number) {
        const local = this.worldPointToLocal(x, z)
        if (this.data.tp === STONE_MAUSOLEUM_TYPE) {
            return local.x > -0.35 && local.x < 3.35 && local.z > -0.35 && local.z < 3.65
        }
        return local.x > -0.4 && local.x < this.localWidth - 0.6
            && local.z > -0.4 && local.z < this.localDepth - 0.6
    }

    getDoorPosition() {
        return this.localTileToWorld(this.doorCenterX, this.localDepth - 0.5)
    }

    getCollisionCenter() {
        return this.localTileToWorld(this.doorCenterX, (this.localDepth - 1) / 2)
    }

    setDoorOpen(open: boolean) {
        if (this.data.doorOpen === open) return
        this.data.doorOpen = open
        if (open) {
            this.playCloseSoundWhenClosed = false
            AudioManager.playDoorOpenSound(this.getDoorSoundPosition())
        } else {
            this.playCloseSoundWhenClosed = true
        }
    }

    getDoorSoundPosition() {
        const door = this.getDoorPosition()
        return new Vector3(door.x, this.position.y + FLOOR_HEIGHT + DOOR_HEIGHT / 2, door.z)
    }

    protected advanceDoor(timeRate: number) {
        const target = Number(this.data.doorOpen === true)
        const previous = this.doorProgress
        if (previous !== target) {
            const step = timeRate / DOOR_ANIMATION_DURATION
            this.doorProgress = previous < target ? Math.min(previous + step, target) : Math.max(previous - step, target)
        }
        this.finishDoorCloseSound(target)
        return previous !== this.doorProgress
    }

    private finishDoorCloseSound(target: number) {
        if (target === 0 && this.doorProgress === 0 && this.playCloseSoundWhenClosed) {
            this.playCloseSoundWhenClosed = false
            AudioManager.playDoorCloseSound(this.getDoorSoundPosition())
        }
    }

}
