import { TerrainEnum1 } from '@/babylon/materials'
import type { WorldData } from '@/data/worldDataManager'
import { PrimitiveCamp } from '@game/world/statics/primitiveCamp'
import { isSnowRoof } from '../terrainRoofShape'

const PATCH_WIDTH = 8
const PATCH_OFFSET = 3
const TILES_PER_CHANNEL = 16
export type CampGroundContact = readonly [number, number, number, number]
export const NO_CAMP_GROUND_CONTACT: CampGroundContact = [0, 0, 0, 0]

const boneTypes = new Set<number>([
    PrimitiveCamp.animalSkull, PrimitiveCamp.ribs, PrimitiveCamp.longBone, PrimitiveCamp.jawbone, PrimitiveCamp.boneFragments,
])
export const isPrimitiveCampBone = (type: number) => boneTypes.has(type)

export function isCampBoneSoil(type: number) {
    return type === TerrainEnum1.TERRAIN_DIRT.index || type === TerrainEnum1.TERRAIN_MUDDY_DIRT.index
        || type === TerrainEnum1.TERRAIN_GRASS_WINTER.index
}

export function packCampBoneGround(center: {x: number, z: number},
    sample: (x: number, z: number) => 'snow' | 'soil' | undefined): CampGroundContact {
    let snow = 0, soil = 0
    // The bones only reach the neighboring tiles, so both masks fit in the existing instance buffer.
    const minX = Math.floor(center.x) - 1, minZ = Math.floor(center.z) - 1
    for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) {
        const surface = sample(minX + x, minZ + z)
        const bit = 1 << (z * 3 + x)
        if (surface === 'snow') snow |= bit
        else if (surface === 'soil') soil |= bit
    }
    return [snow, soil, 0, 0]
}

export function campMapBoneGround(map: WorldData['blockMap'], center: {x: number, y: number, z: number}) {
    return packCampBoneGround(center, (x, z) => {
        const tile = map[x]?.[z]
        if (!tile || tile.stonePath || tile.beigeStonePath || Math.abs(tile.totalHeight - center.y) > .15) return
        return isSnowRoof(tile) ? 'snow' : !tile.snowed && isCampBoneSoil(tile.type) ? 'soil' : undefined
    })
}

export function packCampGroundContact(center: {x: number, z: number}, touches: (x: number, z: number) => boolean): CampGroundContact {
    const masks: [number, number, number, number] = [0, 0, 0, 0]
    const minX = Math.floor(center.x) - PATCH_OFFSET, minZ = Math.floor(center.z) - PATCH_OFFSET
    // Two rows per float retain the tile flags while vertices are interpolated.
    for (let z = 0; z < PATCH_WIDTH; z++) for (let x = 0; x < PATCH_WIDTH; x++) {
        if (!touches(minX + x, minZ + z)) continue
        const index = z * PATCH_WIDTH + x
        masks[Math.floor(index / TILES_PER_CHANNEL)] |= 1 << (index % TILES_PER_CHANNEL)
    }
    return masks
}

export function campMapGroundContact(map: WorldData['blockMap'], center: {x: number, y: number, z: number}, surface: 'snow' | 'mud') {
    return packCampGroundContact(center, (x, z) => {
        const tile = map[x]?.[z]
        if (!tile || tile.stonePath || tile.beigeStonePath || Math.abs(tile.totalHeight - center.y) > .15) return false
        return surface === 'snow' ? isSnowRoof(tile) : !tile.snowed && tile.type === TerrainEnum1.TERRAIN_MUDDY_DIRT.index
    })
}

export const campGroundContactShader = `
    bool campGroundBit(float mask, float bit) {
        return mod(floor(floor(mask + .5) / exp2(bit)), 2.0) > .5;
    }
    vec2 campBoneGround(vec2 localXZ, vec2 masks) {
        vec2 tile = floor(localXZ + 0.5) + 1.0;
        if (min(tile.x, tile.y) < 0.0 || max(tile.x, tile.y) >= 3.0) return vec2(0.0);
        float bit = tile.y * 3.0 + tile.x;
        return vec2(campGroundBit(masks.x, bit) ? 1.0 : 0.0, campGroundBit(masks.y, bit) ? 1.0 : 0.0);
    }
    bool campTouchesGround(vec2 localXZ, vec4 masks) {
        vec2 tile = floor(localXZ + 0.5) + ${PATCH_OFFSET}.0;
        if (min(tile.x, tile.y) < 0.0 || max(tile.x, tile.y) >= ${PATCH_WIDTH}.0) return false;
        float index = tile.y * ${PATCH_WIDTH}.0 + tile.x;
        float row = floor(index / ${TILES_PER_CHANNEL}.0);
        float mask = row < 2.0 ? (row < 1.0 ? masks.x : masks.y) : (row < 3.0 ? masks.z : masks.w);
        return campGroundBit(mask, mod(index, ${TILES_PER_CHANNEL}.0));
    }
`
