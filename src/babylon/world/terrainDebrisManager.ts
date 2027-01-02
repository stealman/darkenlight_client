import { Vector3 } from '@babylonjs/core'
import type { MapBlock } from '@/data/worldDataManager'
import { MyPlayer } from '@/data/myPlayer'
import { ViewportManager } from '@/utils/viewport'
import { BuildingManager } from './buildings/buildingManager'
import { StaticsManager } from './statics/staticsManager'
import { TerrainDebris } from './statics/objects/terrainDebris'
import { Settings } from '@/settings/settings'
import { FoliageManager } from './foliageManager'
import type { ContactShadowFootprint, ContactShadowView } from './terrainContactShadow'
import { WATER_BLOCK_TYPE } from './terrainRoofShape'
import { TreeManager } from './treeManager'
import { treeGroundType } from './trees/treeGroundSurface'
import { TerrainEnum1 } from '@/babylon/materials'

const NEIGHBORS = [[-1, 0], [1, 0], [0, -1], [0, 1]]

// A lower diagonal matters at a projecting corner even if both adjoining sides are level.
// The first tile below a cliff may still be part of the ramp, so let rubble spill one tile farther.
function ledgeDistance(map: MapBlock[][], x: number, z: number, height: number) {
    let distance = 0
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        if (!dx && !dz) continue
        const near = map[x + dx]?.[z + dz]
        if (!near || near.type <= 0 || near.type >= WATER_BLOCK_TYPE) continue
        if (near.height < height) return -1
        if (near.height > height) distance = 1
        else if (!distance && (!dx || !dz)) {
            const far = map[x + dx * 2]?.[z + dz * 2]
            if (far && far.type > 0 && far.type < WATER_BLOCK_TYPE && far.height > height) distance = 2
        }
    }
    return distance
}

export const TerrainDebrisManager = {
    piles: new Map<number, TerrainDebris>(),
    footprints: [] as ContactShadowFootprint[],
    map: undefined as MapBlock[][] | undefined,
    exclusions: undefined as ReadonlySet<number> | undefined,
    key: '',

    clear() {
        this.piles.clear()
        this.footprints.length = 0
        this.map = undefined
        this.exclusions = undefined
    },

    prepare(map: MapBlock[][], view: ContactShadowView, revision: number, sea: number | null, exclusions: ReadonlySet<number>,
        surfaceRevision = 0) {
        // Share the contact shadow window so turning the camera never re-rolls stones or rebuilds the mask.
        const key = [MyPlayer.worldId, view.minX, view.minZ, view.maxX, view.maxZ, revision, sea,
            Settings.detailLevel.level, StaticsManager.objectsRevision.value, TreeManager.collisionGrid.revision,
            BuildingManager.floorTilesRevision, surfaceRevision].join('/')
        if (this.map === map && this.key === key && this.exclusions === exclusions) return
        if (this.map !== map) this.clear()
        this.map = map
        this.exclusions = exclusions
        this.key = key
        this.footprints.length = 0
        const depth = map[0].length
        const density = Settings.isDetalLevelLow() ? .48 : Settings.isDetalLevelHigh() ? 1 : .76
        const occupied = new Set<number>()
        for (const object of StaticsManager.allStatics) {
            for (let dx = 0; dx < object.getSizeX(); dx++) {
                for (let dz = 0; dz < object.getSizeZ(); dz++) {
                    occupied.add((object.position.x + dx) * depth + object.position.z + dz)
                }
            }
        }
        const next = new Map<number, TerrainDebris>()
        for (let x = Math.max(0, Math.ceil(view.minX)); x <= Math.min(map.length - 1, view.maxX); x++) {
            for (let z = Math.max(0, Math.ceil(view.minZ)); z <= Math.min(depth - 1, view.maxZ); z++) {
                const block = map[x][z]
                const key = x * depth + z
                const pick = FoliageManager.roll(x, z, 401)
                if (pick >= .43 * density || !treeGroundType(block) || block.deposit || (sea !== null && block.height < sea)
                    || exclusions.has(key) || occupied.has(key)) continue
                const ledge = ledgeDistance(map, x, z, block.height)
                if (ledge < 0 || (!ledge && pick >= .19 * density)) continue
                if (BuildingManager.hasFloorAtTile(x, z) || TreeManager.getTreeAt(x, z)) continue
                const rocky = block.type === TerrainEnum1.TERRAIN_ROCK.index
                const roots = !ledge && !rocky && NEIGHBORS.some(([dx, dz]) => TreeManager.getTreeAt(x + dx, z + dz))
                const patch = FoliageManager.patchDensity(x + 37, z - 53)
                const chance = (ledge === 1 ? .23 : ledge === 2 ? .18 : rocky ? .105 : roots ? .083 : .041) * patch
                if (pick >= chance * density) continue
                const size = FoliageManager.roll(x, z, 402)
                const type = size < .40 ? 151 : size < .72 ? 152 : size < .90 ? 154 : size < .98 ? 153 : 155
                // A large boulder can stand alone. Keep loose groups rarer than pairs.
                const scatter = FoliageManager.roll(x, z, 403)
                const count = scatter < .69 ? 1 : scatter < .92 ? 2 : scatter < .98 ? 3 : 4
                const pile = this.piles.get(key) ?? new TerrainDebris(type, new Vector3(x, block.totalHeight, z), count)
                pile.position.y = pile.renderPosition.y = block.totalHeight
                next.set(key, pile)
                pile.appendContactShadowFootprints(this.footprints, block.height)
            }
        }
        this.piles = next
    },

    render() {
        for (const pile of this.piles.values()) {
            const {x, y, z} = pile.position
            if (ViewportManager.isPointInVisibleMatrix(x, z, 2, y)) pile.render()
        }
    },
}
