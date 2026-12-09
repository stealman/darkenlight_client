import { Vector3 } from '@babylonjs/core'
import { MaterialEnum1, TerrainEnum1 } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { Renderer } from '@/babylon/scene/renderer'
import { WorldDataManager, type WorldData } from '@/data/worldDataManager'
import { Settings } from '@/settings/settings'
import type { RoofSnow } from '@game/world/buildings/buildingAppearance'
import { hasPrimitiveCampRoof, PrimitiveCamp, normalizePrimitiveCamp, type PrimitiveCampId, type PrimitiveCampMetadata } from '@game/world/statics/primitiveCamp'
import { BaseStaticObject } from './baseStaticObject'
import { StaticsManager } from '../staticsManager'
import { campYaw, registerMountedLantern, unregisterMountedLantern, workshopLanternPosition } from '../primitiveCampBatches'
import { campMapBoneGround, campMapGroundContact, isPrimitiveCampBone } from '../primitiveCampGround'

export function campSurfaceWeather(map: WorldData['blockMap'], x: number, z: number, width: number, depth: number,
    roofSnow?: RoofSnow): readonly [number, number] {
    const fixedSnow = typeof roofSnow === 'number' ? roofSnow : undefined
    if (Lights.indoor) return [fixedSnow ?? 0, 0]
    const tiles = [map[x]?.[z], map[x + width - 1]?.[z + depth - 1], map[x - 1]?.[z],
        map[x + width]?.[z], map[x]?.[z - 1], map[x]?.[z + depth]]
    const snowy = tiles.some(tile => tile?.snowed)
    const winter = snowy || tiles.some(tile => tile?.type === TerrainEnum1.TERRAIN_GRASS_WINTER.index)
    return [fixedSnow ?? (winter ? .83 : 0), tiles[0]?.snowed ? 1 : snowy ? .29 : 0]
}

export function primitiveCampWoodSides() {
    return Settings.isDetalLevelLow() ? 4 : Settings.isDetalLevelHigh() ? 9 : 6
}

export class PrimitiveCampObject extends BaseStaticObject {
    declare readonly type: PrimitiveCampId
    declare status: PrimitiveCampMetadata
    private readonly lightId: string

    constructor(type: PrimitiveCampId, position: Vector3, metadata?: PrimitiveCampMetadata) {
        super(type, position, 0, MaterialEnum1.WOOD_3.uv, null)
        this.status = normalizePrimitiveCamp(type, metadata)
        this.renderPosition.set(position.x + (this.getCollisionSize('x') - 1) / 2, position.y,
            position.z + (this.getCollisionSize('z') - 1) / 2)
        this.lightId = `primitiveCamp_${type}_${position.x}_${position.z}`
    }

    getSizeX() { return Math.ceil(this.getCollisionSize('x')) }
    getSizeZ() { return Math.ceil(this.getCollisionSize('z')) }

    protected override getCollisionSize(axis: 'x' | 'z') {
        return (axis === 'x' ? super.getSizeX() : super.getSizeZ()) * (this.status?.campScale ?? 1)
    }

    render() {
        const {x, z} = this.position
        const batch = StaticsManager.primitiveCamp
        if (!batch) return
        const map = WorldDataManager.getBlockMap()
        const [roofSnow, baseSnow] = campSurfaceWeather(map, x, z, this.getSizeX(), this.getSizeZ(), this.status.roofSnow)
        const contact = Lights.indoor ? undefined : this.type === PrimitiveCamp.rack ? 'snow'
            : hasPrimitiveCampRoof(this.type) ? 'mud' : undefined
        const ground = contact ? campMapGroundContact(map, this.renderPosition, contact)
            : !Lights.indoor && isPrimitiveCampBone(this.type) ? campMapBoneGround(map, this.renderPosition) : undefined
        batch.add(this.type, this.renderPosition, this.status, this.position, primitiveCampWoodSides(), [roofSnow, baseSnow, ground])
        if (this.status.lantern) {
            const yaw = campYaw(this.status.facing)
            const scale = this.status.campScale ?? 1
            const anchor = workshopLanternPosition(this.renderPosition, yaw, scale)
            batch.addBuildingLantern(anchor, yaw, scale)
            if (Renderer.scene) registerMountedLantern(Renderer.scene, this.lightId, anchor, scale)
        }
    }

    getContactShadowSize() {
        const supplies = this.type === PrimitiveCamp.sacksAndCrock || this.type === PrimitiveCamp.barrelPair
        if ((!this.isBlocking() && !supplies) || this.type === PrimitiveCamp.fence || this.type === PrimitiveCamp.rack) return
        return {width: this.getCollisionSize('x') * 0.88, depth: this.getCollisionSize('z') * 0.84}
    }

    override onHidden() {
        if (this.status.lantern) unregisterMountedLantern(this.lightId)
    }

    override dispose() { this.onHidden() }
}
