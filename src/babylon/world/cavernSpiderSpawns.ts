import type {CavernSpiderSpawn} from './rockyCavernSurface'

export interface CavernWorldSpawn {
    x: number
    z: number
    grp?: number
    mtp?: number
    spr?: number
    ct?: number
}

const GREAT_SPIDER_GROUP_ID = 60
const GREAT_SPIDER_TYPE_IDS = new Set([80, 81, 82, 83])

export function extractCavernSpiderSpawns(spawns: readonly CavernWorldSpawn[] | undefined): CavernSpiderSpawn[] {
    return (spawns ?? []).filter(spawn => spawn.grp === GREAT_SPIDER_GROUP_ID
        || spawn.mtp !== undefined && GREAT_SPIDER_TYPE_IDS.has(spawn.mtp))
        .map(spawn => ({x: spawn.x, z: spawn.z, range: spawn.spr ?? 0, count: spawn.ct ?? 1}))
}
