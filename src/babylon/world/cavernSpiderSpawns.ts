import type {CavernSpiderSpawn} from './rockyCavernSurface'

export interface CavernWorldSpawn {
    x: number
    z: number
    grp?: number
    mobs?: {type: number, count: number}[]
    mtp?: number
    spr?: number
    ct?: number
}

const SPIDER_GROUP_IDS = new Set([60, 64])
const SPIDER_TYPE_IDS = new Set([80, 81, 82, 83, 84, 85, 86])

export function extractCavernSpiderSpawns(spawns: readonly CavernWorldSpawn[] | undefined): CavernSpiderSpawn[] {
    return (spawns ?? []).filter(spawn => spawn.grp !== undefined && SPIDER_GROUP_IDS.has(spawn.grp)
        || spawn.mtp !== undefined && SPIDER_TYPE_IDS.has(spawn.mtp))
        .map(spawn => ({x: spawn.x, z: spawn.z, range: spawn.spr ?? 0, count: spawn.ct ?? 1}))
}
