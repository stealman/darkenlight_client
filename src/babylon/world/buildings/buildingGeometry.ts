import { Matrix, VertexBuffer } from '@babylonjs/core'
import type { BuildingDetail } from './buildingWear'
import type { BuildingAppearance } from '@game/world/buildings/buildingAppearance'
import { HUMAN_HOUSE_DEPTH, HUMAN_HOUSE_FLOOR_Y } from './humanHouseLayout'
import { CONTACT_SHADOW_STRENGTH, contactShadowFalloff } from '../terrainContactShadow'
import type { ContactShadowFootprint } from '../terrainContactShadow'
import { pavingStoneMatrix } from '../stonePathRenderer'
import { visitBuildingFloorStones } from '../stonePathLayout'
import type { PavingStone } from '../stonePathLayout'

export interface BuildingData {
    id: number
    tp: number
    x: number
    z: number
    facing?: BuildingFacing
    width?: number
    depth?: number
    shedHighSide?: BuildingFacing
    shedSideFills?: Partial<Record<BuildingFacing, 'CAMP_FENCE'>>
    appearance?: BuildingAppearance
    doorOpen?: boolean
}

export type BuildingFacing = '+X' | '-X' | '+Z' | '-Z'

export const HOUSE_DEPTH = HUMAN_HOUSE_DEPTH
export const HUMAN_HOUSE_TYPE = 1
export const SHED_TYPE = 2
export const STONE_MAUSOLEUM_TYPE = 3
export const CABIN_TYPE = 4
export const CABIN_WIDTH = 4
export const CABIN_WALL_THICKNESS = 0.3
export const MAUSOLEUM_SIZE = 4
export const MAUSOLEUM_ENTRANCE_CENTER_X = 1.5
export const MAUSOLEUM_ENTRANCE_COLLISION_WIDTH = 1.5
export const MAUSOLEUM_PILLAR_SIZE = 0.56
export const MAUSOLEUM_WALL_THICKNESS = 0.24
export const FLOOR_HEIGHT = HUMAN_HOUSE_FLOOR_Y
const FLOOR_OVERHANG = 0.4
const FLOOR_PAVING_ORIGIN = FLOOR_HEIGHT - 0.026
export const WALL_THICKNESS = 0.2
export const PILLAR_SIZE = 0.4
function floorShadowFootprints(width: number, depth: number, wallThickness: number, pillarSize = 0) {
    const footprints: Omit<ContactShadowFootprint, 'height'>[] = []
    const left = -0.5, right = width - 0.5
    const back = -0.5, front = depth - 0.5
    const wall = wallThickness / 2, pillar = pillarSize / 2
    const add = (minX: number, minZ: number, maxX: number, maxZ: number) =>
        footprints.push({minX, minZ, maxX, maxZ, reach: 0.60})
    for (const side of [left, right]) {
        add(side - wall, back, side + wall, front)
        if (pillar > 0) for (const z of [back, front]) add(side - pillar, z - pillar, side + pillar, z + pillar)
    }
    for (const side of [back, front]) add(left, side - wall, right, side + wall)
    return footprints
}

export const DOOR_CENTER_X = 2
export const DOOR_COLLISION_WIDTH = 1.3
export const DOOR_HEIGHT = 1.8
export const DOOR_ANIMATION_DURATION = 0.4 / 1.25
export const SHED_MIN_SIZE = 2
export interface BuildingFloor {
    paving: {stone: PavingStone, matrix: Matrix}[]
    colors: {kind: string, stride: number, values: number[]}[]
    shadows: ReturnType<typeof floorShadowFootprints>
}

// The timber floor belongs to the shell. Only its contact shadow is shared with the paving system.
export function createHumanHouseFloor(width: number, depth: number, wall: number, pillar: number): BuildingFloor {
    return {paving: [], colors: [], shadows: floorShadowFootprints(width, depth, wall, pillar)}
}

export function createBuildingFloor(width: number, depth: number, wall: number, pillar: number, detail: BuildingDetail): BuildingFloor {
    const shadows = floorShadowFootprints(width, depth, wall, pillar)
    const paving: BuildingFloor['paving'] = []
    const colors: number[] = []
    visitBuildingFloorStones({left: -0.5, right: width - 0.5, front: -0.5, back: depth - 0.5},
        FLOOR_OVERHANG, FLOOR_PAVING_ORIGIN, stone => {
            const matrix = pavingStoneMatrix(stone, true)
            paving.push({stone, matrix})
            if (detail !== 'low') return
            // Bake the wall contact shadow into Babylon's instance color once per prefab.
            const x = matrix.m[12], z = matrix.m[14]
            let shade = 0
            for (const footprint of shadows) {
                const dx = Math.max(footprint.minX - x, 0, x - footprint.maxX)
                const dz = Math.max(footprint.minZ - z, 0, z - footprint.maxZ)
                shade = Math.max(shade, contactShadowFalloff(Math.hypot(dx, dz), footprint.reach))
            }
            const light = 1 - shade * CONTACT_SHADOW_STRENGTH
            colors.push(light, light, light, 1)
        }, detail === 'low' ? 3 : detail === 'medium' ? 1.65 : 1)
    return {paving, colors: [{kind: VertexBuffer.ColorInstanceKind, stride: 4, values: colors}], shadows}
}
