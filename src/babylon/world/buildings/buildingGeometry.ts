import { Matrix, Mesh, Vector2, VertexBuffer } from '@babylonjs/core'
import { Lights } from '@/babylon/scene/lights'
import type { BuildingAppearance } from '@game/world/buildings/buildingAppearance'
import { StaticSunShadowBoxes } from '../sunShadowProxyBatch'
import { HOUSE_DOOR_OPEN_ANGLE, HUMAN_HOUSE_DEPTH, HUMAN_HOUSE_FLOOR_Y } from './humanHouseLayout'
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
export type CabinWall = 'wallMinX' | 'wallMaxX' | 'wallMinZ' | 'wallMaxZ'
export type OpaquePartGroup = CabinWall | 'roof' | 'door'
export const cabinWallGroups: CabinWall[] = ['wallMinX', 'wallMaxX', 'wallMinZ', 'wallMaxZ']
export const cabinFrontWalls: Record<BuildingFacing, CabinWall[]> = {
    '+Z': ['wallMinX', 'wallMinZ'],
    '-Z': ['wallMaxX', 'wallMaxZ'],
    '+X': ['wallMaxX', 'wallMinZ'],
    '-X': ['wallMinX', 'wallMaxZ'],
}

export interface BuildingBlockPart {
    matrix: Matrix
    material: Vector2
}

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
export const MAUSOLEUM_WALL_HEIGHT = 2
export const MAUSOLEUM_PILLAR_SIZE = 0.56
export const MAUSOLEUM_WALL_THICKNESS = 0.24
export const MAUSOLEUM_GATE_WIDTH = 1.5
export const MAUSOLEUM_GATE_HEIGHT = 1.55
export const MAUSOLEUM_GATE_BAR_SIZE = 0.05
export const MAUSOLEUM_GATE_DEPTH = 0.07
export const FLOOR_HEIGHT = HUMAN_HOUSE_FLOOR_Y
const FLOOR_OVERHANG = 0.4
const FLOOR_PAVING_ORIGIN = FLOOR_HEIGHT - 0.026
export const WALL_HEIGHT = 1
export const WALL_THICKNESS = 0.2
export const PILLAR_SIZE = 0.4
export const BUILDING_WALL_TOP = FLOOR_HEIGHT + WALL_HEIGHT * 2
export const MAUSOLEUM_SHADOW_HEIGHT = 3.1

export function addBuildingShadowCaster(mesh: Mesh) {
    const castsDetailedSunShadow = StaticSunShadowBoxes.batch?.scene !== mesh.getScene()
    Lights.addShadowCaster(mesh, true, true, false, true, undefined, false, castsDetailedSunShadow)
}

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
export const DOOR_OPENING_WIDTH = 1
export const DOOR_WIDTH = DOOR_OPENING_WIDTH - 0.1
export const DOOR_COLLISION_WIDTH = 1.3
export const DOOR_HEIGHT = 1.8
export const DOOR_THICKNESS = 0.12
export const DOOR_BRACE_HEIGHT = 0.1
export const DOOR_BRACE_DEPTH = 0.08
export const WINDOW_WIDTH = 0.8
export const WINDOW_HEIGHT = 0.5
export const WINDOW_BOTTOM = FLOOR_HEIGHT + 1.1
export const ROOF_ANGLE = Math.PI / 6
export const ROOF_EAVE_OVERHANG = 0.3
export const ROOF_THICKNESS = 0.2
export const ROOF_END_OVERHANG = 0.5
const ROOF_RUN = HOUSE_DEPTH / 2 + ROOF_EAVE_OVERHANG
export const ROOF_RISE = Math.tan(ROOF_ANGLE) * ROOF_RUN
export const ROOF_SLOPE_LENGTH = ROOF_RUN / Math.cos(ROOF_ANGLE)
export const FADED_ALPHA = 0.35
// Cabin logs overlap in two layers: 1 - (1 - alpha)^2 should equal FADED_ALPHA.
export const CABIN_FADED_WALL_ALPHA = 1 - Math.sqrt(1 - FADED_ALPHA)
export const FADE_DURATION = 0.3
export const DOOR_ANIMATION_DURATION = 0.4 / 1.25
export const DOOR_OPEN_ANGLE = HOUSE_DOOR_OPEN_ANGLE
// Babylon skips meshes with exactly zero visibility before rendering shadow
// maps. A tiny non-zero value keeps the roof visually absent while the shared
// full-strength transparent-shadow mode continues to cast an opaque shadow.
export const HIDDEN_ROOF_VISIBILITY = 0.0001
export const SHED_MIN_SIZE = 2
export const CABIN_ROOF_THICKNESS = 0.12


export interface BuildingPrefabs {
    frontWalls: Record<BuildingFacing, Mesh>
    roof: Mesh
    door: Mesh
    blocks: Record<OpaquePartGroup, BuildingBlockPart[]>
    glassPanes: Matrix[]
    floor: BuildingFloor
}

export interface BuildingFloor {
    paving: {stone: PavingStone, matrix: Matrix}[]
    colors: {kind: string, stride: number, values: number[]}[]
    shadows: ReturnType<typeof floorShadowFootprints>
}

// The timber floor belongs to the shell. Only its contact shadow is shared with the paving system.
export function createHumanHouseFloor(width: number, depth: number, wall: number, pillar: number): BuildingFloor {
    return {paving: [], colors: [], shadows: floorShadowFootprints(width, depth, wall, pillar)}
}

export function createBuildingFloor(width: number, depth: number, wall: number, pillar: number, detailed: boolean): BuildingFloor {
    const shadows = floorShadowFootprints(width, depth, wall, pillar)
    const paving: BuildingFloor['paving'] = []
    const colors: number[] = []
    visitBuildingFloorStones({left: -0.5, right: width - 0.5, front: -0.5, back: depth - 0.5},
        FLOOR_OVERHANG, FLOOR_PAVING_ORIGIN, stone => {
            const matrix = pavingStoneMatrix(stone, true)
            paving.push({stone, matrix})
            if (detailed) return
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
        })
    return {paving, colors: [{kind: VertexBuffer.ColorInstanceKind, stride: 4, values: colors}], shadows}
}
