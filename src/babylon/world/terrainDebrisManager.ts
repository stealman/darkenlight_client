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

    prepare(map: MapBlock[][], view: ContactShadowView, revision: number, sea: number | null, exclusions: ReadonlySet<number>) {
        // Share the contact shadow window so turning the camera never re-rolls stones or rebuilds the mask.
        const key = [MyPlayer.worldId, view.minX, view.minZ, view.maxX, view.maxZ, revision, sea,
            Settings.detailLevel.level, StaticsManager.objectsRevision.value, TreeManager.collisionGrid.revision,
            BuildingManager.floorTilesRevision].join('/')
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
                if (pick >= .19 * density || !treeGroundType(block) || block.deposit || (sea !== null && block.height < sea)
                    || exclusions.has(key) || occupied.has(key) || BuildingManager.hasFloorAtTile(x, z) || TreeManager.getTreeAt(x, z)) continue
                // Broken rock gathers at the foot of ledges and around roots, with quieter gaps on open ground.
                const ledge = NEIGHBORS.some(([dx, dz]) => {
                    const neighbor = map[x + dx]?.[z + dz]
                    return neighbor && neighbor.type > 0 && neighbor.type < WATER_BLOCK_TYPE && neighbor.height > block.height
                })
                const rocky = ledge || block.type === TerrainEnum1.TERRAIN_ROCK.index
                const roots = !rocky && NEIGHBORS.some(([dx, dz]) => TreeManager.getTreeAt(x + dx, z + dz))
                const patch = FoliageManager.patchDensity(x + 37, z - 53)
                const chance = (rocky ? .105 : roots ? .083 : .041) * patch
                if (pick >= chance * density) continue
                const size = FoliageManager.roll(x, z, 402)
                const type = size < .40 ? 151 : size < .72 ? 152 : size < .90 ? 154 : size < .98 ? 153 : 155
                const pile = this.piles.get(key) ?? new TerrainDebris(type, new Vector3(x, block.totalHeight, z))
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
