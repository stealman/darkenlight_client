import {staticContainers} from '@game/world/statics/staticContainers'
import {WOODEN_PIER_STATIC_ID} from '@game/world/statics/woodenPier'
import {CAVERN_CRYSTAL_STATIC_ID} from '@game/world/statics/cavernCrystal'
import {shrubProps} from '@game/world/statics/shrubs'
import {STONE_OBSTACLE_COLLISION_TOLERANCE, STONE_OBSTACLE_STATIC_ID} from '@game/world/statics/stoneObstacle'
import {CAVERN_ARCHWAY_STATIC_ID} from '@game/world/statics/cavernArchway'
import {SPIDER_NEST_STATIC_ID} from '@game/world/statics/spiderNest'
import {TRASH_PILE_STATIC_ID} from '@game/world/statics/trashPile'
import {TIMBER_BEAM_STATIC_ID} from '@game/world/statics/timberBeam'

import {Ruin, ruinProps} from '@game/world/statics/ruins'
import {primitiveCampProps} from '@game/world/statics/primitiveCamp'
import {humanRemains} from '@game/world/statics/humanRemains'
import {EXTINGUISHED_CAMPFIRE_STATIC_ID} from '@game/world/statics/staticObjectsCb'

export class StaticObjectInfo {
    type: number
    name: string
    blocking: boolean = false
    size: number = 1
    sizeX: number = 1
    sizeZ: number = 1
    collisionTolerance: number = 0
    soundDistance: number = 0
    soundKey: string | null = null
    walkable: boolean = false

    constructor(type: number, name: string, blocking: boolean, size: number, collisionTolerance: number, soundDistance: number, soundKey: string | null, sizeZ: number = size, walkable: boolean = false) {
        this.type = type
        this.name = name
        this.blocking = blocking
        this.size = size
        this.sizeX = size
        this.sizeZ = sizeZ
        this.collisionTolerance = collisionTolerance
        this.soundDistance = soundDistance
        this.soundKey = soundKey
        this.walkable = walkable
    }
}

export const DEFAULT_STONE_WALL_PRECISION = 5
export const DEFAULT_STONE_WALL_WIDTH = 0.5

export const StaticObjectsCodebook: Map<number, StaticObjectInfo> = new Map([
    ...ruinProps.map(({id, name, width, depth}): [number, StaticObjectInfo] =>
        [id, new StaticObjectInfo(id, name, id !== Ruin.rubble, width, 0.12, 0, null, depth)]),
    ...primitiveCampProps.map(({id, name, solid, width, depth}): [number, StaticObjectInfo] =>
        [id, new StaticObjectInfo(id, name, solid, width, 0.12, 0, null, depth)]),
    ...Array.from(humanRemains, ([id, {name}]): [number, StaticObjectInfo] =>
        [id, new StaticObjectInfo(id, name, false, 1, 0, 0, null)]),
    [151, new StaticObjectInfo(151, 'TerrainDebris1', false, 1, 0, 0, null)],
    [152, new StaticObjectInfo(152, 'TerrainDebris2', false, 1, 0, 0, null)],
    [153, new StaticObjectInfo(153, 'TerrainDebris4', false, 1, 0, 0, null)],
    [154, new StaticObjectInfo(154, 'TerrainDebris3', false, 1, 0, 0, null)],
    [155, new StaticObjectInfo(155, 'TerrainDebris5', false, 1, 0, 0, null)],

    [404, new StaticObjectInfo(404, 'WoodenSignpost', true, 1, 0.4, 0, null)],
    [403, new StaticObjectInfo(403, 'StandingBanner', true, 1, 0.3, 0, null)],
    [405, new StaticObjectInfo(405, 'Cobweb', false, 1, 0, 0, null)],

    ...shrubProps.map(({id, name, size, blocking, tolerance}): [number, StaticObjectInfo] =>
        [id, new StaticObjectInfo(id, name, blocking, size, tolerance, 0, null)]),

    [201, new StaticObjectInfo(201, 'Wall2_GRAY', true, 1, 0, 0, null)],
    [202, new StaticObjectInfo(202, 'Wall2_RED', true, 1, 0, 0, null)],
    [203, new StaticObjectInfo(203, 'PalisadeWall2', true, 1, 0.375, 0, null)],
    [204, new StaticObjectInfo(204, 'PalisadeSmall', true, 1, 0.41, 0, null)],
    [205, new StaticObjectInfo(205, 'PalisadeSpiked', true, 1, 0, 0, null)],
    [206, new StaticObjectInfo(206, 'WalkableBlock', false, 1, 0, 0, null, 1, true)],
    [WOODEN_PIER_STATIC_ID, new StaticObjectInfo(WOODEN_PIER_STATIC_ID, 'Wooden Pier', false, 1, 0, 0, null, 1, true)],
    [207, new StaticObjectInfo(207, 'CampFence', true, 1, 0.39, 0, null)],
    [208, new StaticObjectInfo(208, 'CemeteryIronFence', true, 1, 0.44, 0, null)],
    [210, new StaticObjectInfo(210, 'StoneWall', true, 1, 0.25, 0, null)],

    [221, new StaticObjectInfo(221, 'Wall3_GRAY', true, 1, 0, 0, null)],
    [222, new StaticObjectInfo(222, 'Wall3_RED', true, 1, 0, 0, null)],

    [241, new StaticObjectInfo(241, 'FireplaceSmall', false, 1, 0, 4, 'CAMPFIRE')],
    [242, new StaticObjectInfo(242, 'FireplaceLarge', true, 2, 0.65, 6, 'CAMPFIRE')],
    [EXTINGUISHED_CAMPFIRE_STATIC_ID, new StaticObjectInfo(EXTINGUISHED_CAMPFIRE_STATIC_ID, 'ExtinguishedCampfire', false, 1, 0, 0, null)],

    [261, new StaticObjectInfo(261, 'WallTorch', false, 1, 0, 2, 'CAMPFIRE')],
    [262, new StaticObjectInfo(262, 'TorchStand', true, 1, 0.3, 2, 'CAMPFIRE')],
    [263, new StaticObjectInfo(263, 'LanternStand', true, 1, 0.3, 2, 'CAMPFIRE')],
    [CAVERN_CRYSTAL_STATIC_ID, new StaticObjectInfo(CAVERN_CRYSTAL_STATIC_ID, 'Crystal Rosette', false, 1, 0, 0, null)],
    [281, new StaticObjectInfo(281, 'StoneEntrance', true, 4, 0, 0, null, 2)],

    [301, new StaticObjectInfo(301, 'CampBench', false, 2, 0, 0, null, 1)],
    [302, new StaticObjectInfo(302, 'PlankPile', false, 1, 0, 0, null)],
    [TIMBER_BEAM_STATIC_ID, new StaticObjectInfo(TIMBER_BEAM_STATIC_ID, 'TimberBeam', false, 1, 0, 0, null)],
    [303, new StaticObjectInfo(303, 'LogPile', true, 1, 0.12, 0, null)],
    [304, new StaticObjectInfo(304, 'SupplyCrate', true, 1, 0.12, 0, null)],
    ...Array.from(staticContainers, ([id, {name}]): [number, StaticObjectInfo] =>
        [id, new StaticObjectInfo(id, name, true, 1, 0.12, 0, null)]),
    [306, new StaticObjectInfo(306, 'HayStack', true, 1, 0.2, 0, null)],
    [307, new StaticObjectInfo(307, 'StumpWithAxe', true, 1, 0.2, 0, null)],
    [311, new StaticObjectInfo(311, 'Stump', true, 1, 0.29, 0, null)],
    [308, new StaticObjectInfo(308, 'WaterTrough1x1', false, 1, 0, 0, null, 1, true)],
    [309, new StaticObjectInfo(309, 'WaterTrough2x1', false, 2, 0, 0, null, 1, true)],
    [310, new StaticObjectInfo(310, 'StoneWell', true, 1, 0.1, 0, null)],

    [321, new StaticObjectInfo(321, 'CemeteryHeadstone', true, 1, 0.33, 0, null)],
    [322, new StaticObjectInfo(322, 'CemeteryCross', true, 1, 0.34, 0, null)],
    [323, new StaticObjectInfo(323, 'StoneTomb', true, 1, 0.18, 0, null, 2)],
    [324, new StaticObjectInfo(324, 'CemeteryObelisk', true, 1, 0.28, 0, null)],
    [329, new StaticObjectInfo(329, 'StoneFrameGrave', false, 1, 0, 0, null, 2, true)],
    [333, new StaticObjectInfo(333, 'CemeteryPedestal', true, 1, 0.14, 0, null)],
    [334, new StaticObjectInfo(334, 'CemeteryCrossPedestal', false, 1, 0, 0, null)],
    [335, new StaticObjectInfo(335, 'FallenCemeteryCross', false, 1, 0, 0, null)],
    [336, new StaticObjectInfo(336, 'FallenCemeteryHeadstone', false, 1, 0, 0, null)],
    [337, new StaticObjectInfo(337, 'CemeteryEmberBowl', true, 1, 0.3, 2, 'CAMPFIRE')],
    [338, new StaticObjectInfo(338, 'GreyveinThorn', true, 1, 0, 0, null)],
    [STONE_OBSTACLE_STATIC_ID, new StaticObjectInfo(STONE_OBSTACLE_STATIC_ID, 'StoneObstacle', true, 1,
        STONE_OBSTACLE_COLLISION_TOLERANCE, 0, null)],
    [CAVERN_ARCHWAY_STATIC_ID, new StaticObjectInfo(CAVERN_ARCHWAY_STATIC_ID, 'CavernArchway', true, 1, 0, 0, null)],
    [SPIDER_NEST_STATIC_ID, new StaticObjectInfo(SPIDER_NEST_STATIC_ID, 'SpiderNest', false, 1, 0, 0, null)],
    [TRASH_PILE_STATIC_ID, new StaticObjectInfo(TRASH_PILE_STATIC_ID, 'TrashPile', false, 1, 0, 0, null)],
])
