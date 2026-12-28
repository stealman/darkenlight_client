import {staticContainers} from '@game/world/statics/staticContainers'
import {WOODEN_PIER_STATIC_ID} from '@game/world/statics/woodenPier'
import {STONE_OBSTACLE_STATIC_ID} from '@game/world/statics/stoneObstacle'
import {ruinInfo} from '@game/world/statics/ruins'
import {primitiveCampInfo} from '@game/world/statics/primitiveCamp'
import {humanRemains} from '@game/world/statics/humanRemains'
import {TIMBER_BEAM_STATIC_ID} from '@game/world/statics/timberBeam'
import {TRASH_PILE_STATIC_ID} from '@game/world/statics/trashPile'
import {CAVERN_CRYSTAL_STATIC_ID} from '@game/world/statics/cavernCrystal'

export const VOID_TERRAIN_SELECTION = 102
export const STONE_PATH_TERRAIN_SELECTION = 103
export const BEIGE_STONE_PATH_TERRAIN_SELECTION = 104
export const WALL_TORCH_STATIC_ID = 261
export const TORCH_STAND_STATIC_ID = 262
export const LANTERN_STAND_STATIC_ID = 263
export const STONE_ENTRANCE_STATIC_ID = 281
export const FIREPLACE_SMALL_STATIC_ID = 241
export const FIREPLACE_LARGE_STATIC_ID = 242
export const CEMETERY_EMBER_BOWL_STATIC_ID = 337
export const PALISADE_WALL_2_STATIC_ID = 203
export const PALISADE_SMALL_STATIC_ID = 204
export const PALISADE_SPIKED_STATIC_ID = 205
export const WALKABLE_BLOCK_STATIC_ID = 206
export const CAMP_FENCE_STATIC_ID = 207
export const CEMETERY_IRON_FENCE_STATIC_ID = 208
export const STONE_WALL_STATIC_ID = 210
export const CAMP_BENCH_STATIC_ID = 301
export const PLANK_PILE_STATIC_ID = 302
export const LOG_PILE_STATIC_ID = 303
export const SUPPLY_CRATE_STATIC_ID = 304
export const STUMP_WITH_AXE_STATIC_ID = 307
export const WATER_TROUGH_1X1_STATIC_ID = 308
export const WATER_TROUGH_2X1_STATIC_ID = 309
export const STONE_WELL_STATIC_ID = 310
export const COBWEB_STATIC_ID = 405
export const STONE_FRAME_GRAVE_STATIC_ID = 329
export const CEMETERY_STATIC_IDS = new Set([321, 322, 323, 324, STONE_FRAME_GRAVE_STATIC_ID, 333, 334, 338])

export const WALL_FENCE_STATIC_IDS = new Set([201, 202, 203, 204, 205, 206, 207, 208, 209, 210, WOODEN_PIER_STATIC_ID, 221, 222])
export const GENERAL_STATIC_IDS = new Set([...ruinInfo.keys(), ...primitiveCampInfo.keys(), TRASH_PILE_STATIC_ID, 404, 405, 241, 242, 261, 262, 263, 281, 301,
    302, 303, 304, ...staticContainers.keys(), 306, 307, WATER_TROUGH_1X1_STATIC_ID, 309, STONE_WELL_STATIC_ID, TIMBER_BEAM_STATIC_ID, ...CEMETERY_STATIC_IDS,
    335, 336, 337, STONE_OBSTACLE_STATIC_ID, CAVERN_CRYSTAL_STATIC_ID, ...humanRemains.keys()])
export const LIGHT_SOURCE_STATIC_IDS = new Set([FIREPLACE_SMALL_STATIC_ID, FIREPLACE_LARGE_STATIC_ID, WALL_TORCH_STATIC_ID, TORCH_STAND_STATIC_ID, LANTERN_STAND_STATIC_ID, STONE_ENTRANCE_STATIC_ID, CEMETERY_EMBER_BOWL_STATIC_ID])
