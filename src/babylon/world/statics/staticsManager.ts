import {CONTAINER_USE_RANGE, staticContainers} from '@game/world/statics/staticContainers'
import { WOODEN_PIER_STATIC_ID, type WoodenPierMetadata } from '@game/world/statics/woodenPier'
import { WoodenPier } from './objects/woodenPier'
import { createStaticVariation } from './staticVariation'
import { WoodenSignpost, SignpostMetadata } from './objects/woodenSignpost'
import { StandingBanner, BannerMetadata, SpecimenPrefabs } from './objects/specimens'
import { Scene, Vector3, type ParticleSystem } from '@babylonjs/core'
import { ref } from 'vue'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { fittedBlockUV, FrostmereCampWood, MaterialEnum1, MaterialEnumTrans, TerrainEnum1 } from '@/babylon/materials'
import { MapBlock, WorldDataManager } from '@/data/worldDataManager'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { staticShapeBatches } from '@/babylon/world/staticPrismBatch'
import { resolveCemeteryFenceCorners, type CemeteryFenceMetadata } from '@game/world/statics/cemeteryFence'
import { WALKABLE_BLOCK_MAX_OVERHANG, walkableBlockMarginDepth } from '@game/world/statics/walkableBlock'
import { ViewportManager } from '@/utils/viewport'
import { Settings } from '@/settings/settings'
import { Lights } from '@/babylon/scene/lights'
import { isShadowCasterBoundsInRange } from '@/babylon/scene/lighting/meshLighting'
import { StaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { ExtinguishedCampfire, FireplaceLarge, FireplaceMetadata, FireplaceSmall } from '@/babylon/world/statics/objects/fireplace'
import { EXTINGUISHED_CAMPFIRE_STATIC_ID } from '@game/world/statics/staticObjectsCb'
import { shrubsById } from '@game/world/statics/shrubs'
import { Shrub } from '@/babylon/world/statics/objects/shrubs'
import { SHRUB_VARIANT_COUNT } from '@/babylon/world/statics/objects/shrubVariants'
import { pressShrub } from '@/babylon/world/foliageMotion'
import { PalisadeMetadata, PalisadeWall2, StoneEntrance, StoneEntranceMetadata, Wall2, Wall3 } from '@/babylon/world/statics/objects/walls'
import { SpikedPalisade, SpikedPalisadeMetadata } from '@/babylon/world/statics/objects/spikedPalisade'
import { TorchStand, TorchStandMetadata } from '@/babylon/world/statics/objects/torchStand'
import { WallTorch, WallTorchMetadata } from '@/babylon/world/statics/objects/wallTorch'
import { LanternStand, LanternStandMetadata } from '@/babylon/world/statics/objects/lanternStand'
import { CemeteryEmberBowl, CemeteryEmberBowlMetadata } from '@/babylon/world/statics/objects/cemeteryEmberBowl'
import { StaticObjectsCodebook } from '@/babylon/world/statics/staticsCodebook'
import { MyPlayer } from '@/data/myPlayer'
import { StoryManager } from '@/data/storyManager'
import { AudioManager } from '@/babylon/audio/audioManager'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import { Ruin, ruinInfo } from '@game/world/statics/ruins'
import { RuinObject, type RuinMetadata } from './objects/ruins'
import { primitiveCampInfo, type PrimitiveCampMetadata } from '@game/world/statics/primitiveCamp'
import { FROSTMERE_CAMP } from '@game/world/statics/frostmereCamp'
import { PrimitiveCampObject } from './objects/primitiveCamp'
import { humanRemains } from '@game/world/statics/humanRemains'
import { HumanRemains, RemainsBatches } from './objects/humanRemains'
import { PrimitiveCampBatches } from './primitiveCampBatches'
import { StaticFireBatches } from '@/babylon/world/statics/staticFireBatches'
import { WalkableBlock, WalkableBlockMetadata } from '@/babylon/world/statics/objects/walkableBlock'
import { CollisionGrid } from '@/babylon/world/collisionGrid'
import {
    StaticContainer,
    CampBench,
    CampFence,
    CampFenceMetadata,
    CampObjectMetadata,
    HayStack,
    LogPile,
    PlankPile,
    Stump,
    StumpWithAxe,
    StoneWell,
    SupplyCrate,
    WaterTrough,
} from '@/babylon/world/statics/objects/campObjects'
import { StaticEquipPartsRenderer } from '@/babylon/world/statics/staticEquipPartsRenderer'
import {
    CemeteryCross,
    CemeteryCrossPedestal,
    CemeteryHeadstone,
    CemeteryIronFence,
    CemeteryObjectMetadata,
    CemeteryObelisk,
    CemeteryMourner,
    GreyveinThorn,
    CemeteryPedestal,
    StoneFrameGrave,
    StoneFrameGraveMetadata,
    StoneTomb,
} from '@/babylon/world/statics/objects/cemeteryObjects'
import { TerrainDebris } from './objects/terrainDebris'
import { CavernArchway, CavernArchwayBatches, type CavernArchwayMetadata } from './objects/cavernArchway'
import { CAVERN_ARCHWAY_STATIC_ID } from '@game/world/statics/cavernArchway'
import { StoneWall } from '@/babylon/world/statics/objects/stoneWall'
import type { StoneWallMetadata } from './objects/stoneWall'
import { StoneBatch } from '../stoneBatch'
import type { ContactShadowFootprint, ContactShadowView } from '../terrainContactShadow'
import { taperedBlockBatches } from '../taperedBlockBatch'
import { masonryBatches } from '@/babylon/world/masonryBatch'
import { StaticSunShadowBoxes } from '../sunShadowProxyBatch'
import {TerrainManager} from '../terrainManager'
import {StoneObstacle, StoneObstacleBatches} from './objects/stoneObstacle'
import {STONE_OBSTACLE_STATIC_ID, type StoneObstacleMetadata, type StoneObstacleMove} from '@game/world/statics/stoneObstacle'
import { Cobweb, type CobwebMetadata } from './objects/cobweb'
import { TimberBeam } from './objects/timberBeam'
import { TIMBER_BEAM_STATIC_ID, type TimberBeamTransform } from '@game/world/statics/timberBeam'
import { SPIDER_NEST_STATIC_ID, type SpiderNestMetadata } from '@game/world/statics/spiderNest'
import { cavernTerrainForType, isCavernWall } from '@game/world/cavernTerrain'
import { SpiderNestBatches, type SpiderNestPlacement } from '../spiderNestBatches'
import { SpiderNest } from './objects/spiderNest'
import { CAVERN_CRYSTAL_STATIC_ID, type CavernCrystalMetadata } from '@game/world/statics/cavernCrystal'
import { CavernCrystal } from './objects/cavernCrystal'
import { CavernCrystalBatch } from '../cavernCrystalBatch'
import { TRASH_PILE_STATIC_ID, type TrashPileMetadata } from '@game/world/statics/trashPile'
import { TrashPileBatches, type TrashPilePlacement } from '../trashPileBatches'
import type { CavernDetail } from '../rockyCavernSurface'
import { TrashPile } from './objects/trashPile'
import { WATER_BLOCK_TYPE } from '../terrainRoofShape'
import { createCavernDustBurst } from '../cavernDust'
import type { MineNestTarget } from '@game/game/story/mineCleanupNests'

type StaticObjectData = {
    tp: number; x: number; z: number; tmp?: boolean
    meta?: WallTorchMetadata | TorchStandMetadata | LanternStandMetadata | FireplaceMetadata | CemeteryEmberBowlMetadata
        | RuinMetadata | PrimitiveCampMetadata | StoneEntranceMetadata | PalisadeMetadata | WalkableBlockMetadata | WoodenPierMetadata | CampObjectMetadata | CampFenceMetadata
        | CemeteryObjectMetadata | StoneWallMetadata | StoneObstacleMetadata | CavernArchwayMetadata
        | CobwebMetadata | TimberBeamTransform | SpiderNestMetadata | TrashPileMetadata | CavernCrystalMetadata
}

type StaticTerrainSurface = {
    surfaceRevision: number
    sampleSurface(x: number, z: number): number | undefined
    getEntrance?(x: number, z: number): {y: number} | undefined
}

export const StaticsManager = {
    allStatics : [] as StaticObject[],
    staticsByType: new Map<number, Set<StaticObject>>(),
    fireplaces: new Set<StaticObject>(),
    collisionGrid: new CollisionGrid<StaticObject>(),
    visibleStatics : [] as StaticObject[],
    visibleShrubs: [] as Shrub[],
    shrubs: new Set<Shrub>(),
    shrubSnowRevision: 0,
    staticsByTile: new Map<string, Set<StaticObject>>(),
    dirtyStaticTiles: new Set<string>(),
    staticPositions: null as {map: MapBlock[][], terrainRevision: number, floorRevision: number,
        surface: StaticTerrainSurface | null, surfaceRevision?: number} | null,
    cornerConnectionsDirty: true,
    dungeonEntrances: new Set<StoneEntrance>(),
    walkableObjectsByTile: new Map<string, StaticObject>(),
    benchesByTile: new Map<string, StaticObject[]>(),
    containers: new Set<StaticContainer>(),
    activeContainer: null as StaticContainer | null,
    animatingContainers: new Set<StaticContainer>(),
    deletePreviewObjects: new Set<StaticObject>(),
    objectsRevision: ref(0),
    previewTile: null as {x: number, z: number, revision: number, types?: Set<number>, selected: StaticObject | null} | null,
    deletePreviewStartTime: 0,
    stoneObstacles: null as StoneObstacleBatches | null,
    cavernArchways: null as CavernArchwayBatches | null,
    spiderNests: null as SpiderNestBatches | null,
    crystals: null as CavernCrystalBatch | null,
    trashPiles: null as TrashPileBatches | null,
    mineNestDust: new Set<ParticleSystem>(),

    primitiveCamp: null as PrimitiveCampBatches | null,
    remains: null as RemainsBatches | null,

    initialize(scene: Scene) {
        this.remains = new RemainsBatches(WorldRenderer.worldParentNode!)
        this.primitiveCamp = new PrimitiveCampBatches(scene, WorldRenderer.worldParentNode!,
            (mesh, castsShadows) => {
                if (mesh.layerMask !== 0) Lights.registerSharedLightMesh(mesh)
                if (!castsShadows) return
                // Thin instances are placed in world space while the source mesh stays at the origin.
                Lights.addShadowCaster(mesh, true, true, false, true,
                    (position, rangeSquared) => isShadowCasterBoundsInRange(mesh, position, rangeSquared))
            }, mesh => {
                Lights.registerSharedLightMesh(mesh)
                mesh.onDisposeObservable.addOnce(() => Lights.unregisterSharedLightMesh(mesh))
            }, {enabled: Settings.isShadowsEnabled(), mergeWithWorld: true})
        this.stoneObstacles = new StoneObstacleBatches(WorldRenderer.worldParentNode!)
        this.cavernArchways = new CavernArchwayBatches()
        this.spiderNests = new SpiderNestBatches(WorldRenderer.worldParentNode!)
        this.crystals = new CavernCrystalBatch(WorldRenderer.worldParentNode!)
        this.trashPiles = new TrashPileBatches(WorldRenderer.worldParentNode!)
        this.staticPositions = null
        this.cornerConnectionsDirty = true
        StaticEquipPartsRenderer.initialize(WorldRenderer.worldParentNode!)
        StaticFireBatches.initialize(scene, WorldRenderer.worldParentNode!)
    },

    consumeObjects(data: StaticObjectData[], finalize = true) {
        data.forEach(obj => {
            this.addObject(obj, false)
        })
        if (finalize && data.length > 0) this.resolveStackedStaticPositions()
    },

    chooseShrubVariant(type: number, x: number, z: number, preferred: number) {
        let nearby = 0, adjacent = 0
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
            const stack = this.staticsByTile.get(`${x + dx};${z + dz}`)
            if (!stack) continue
            for (const object of stack) {
                if (object.type !== type || !(object instanceof Shrub)) continue
                const bit = 1 << object.variantIndex
                nearby |= bit
                if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) adjacent |= bit
            }
        }
        // Prefer a shape absent within two tiles, then keep the closest neighbors distinct.
        const all = (1 << SHRUB_VARIANT_COUNT) - 1
        const available = (all & ~nearby) || (all & ~adjacent) || all
        let selected = preferred
        while (!(available & (1 << selected))) selected = (selected + 1) % SHRUB_VARIANT_COUNT
        return selected
    },

    addObject(obj: StaticObjectData, resolveStacking = true) {
        // Record the ground revision before placing the first object.
        if (this.allStatics.length === 0) this.resolveStackedStaticPositions()
        const y = this.getBaseHeight(obj.x, obj.z, obj.tp, this.staticPositions?.surface)
        const pos = new Vector3(obj.x, y, obj.z)
        const variation = createStaticVariation(MyPlayer.worldId, pos, obj.tp)
        const rotation = obj.tp === 241 || obj.tp === 242
            ? variation.unit(0) * Math.PI * 2
            : Math.floor(variation.unit(0) * 4) * Math.PI / 2
        const previousCount = this.allStatics.length
        const campFinish = MyPlayer.worldId === FROSTMERE_CAMP.worldId
            && obj.x >= FROSTMERE_CAMP.x - 13 && obj.x <= FROSTMERE_CAMP.x + 11
            && obj.z >= FROSTMERE_CAMP.z - 10 && obj.z <= FROSTMERE_CAMP.z + 7

        if (shrubsById.has(obj.tp)) {
            const preferred = Math.floor(variation.unit(0, 1) * SHRUB_VARIANT_COUNT)
            const variant = this.chooseShrubVariant(obj.tp, obj.x, obj.z, preferred)
            const shrub = new Shrub(obj.tp, pos, rotation, variant, variation)
            this.shrubs.add(shrub)
            this.shrubSnowRevision++
            this.allStatics.push(shrub)
        } else switch (obj.tp) {
            case 151:
            case 152:
            case 153:
            case 154:
            case 155: this.allStatics.push(new TerrainDebris(obj.tp, pos)); break;
            case 405: this.allStatics.push(new Cobweb(obj.tp, pos, obj.meta as CobwebMetadata)); break
            case CAVERN_ARCHWAY_STATIC_ID:
                this.allStatics.push(new CavernArchway(pos, obj.meta as CavernArchwayMetadata))
                break
            case SPIDER_NEST_STATIC_ID:
                this.allStatics.push(new SpiderNest(pos, obj.meta as SpiderNestMetadata))
                break
            case TRASH_PILE_STATIC_ID:
                this.allStatics.push(new TrashPile(pos, obj.meta as TrashPileMetadata))
                break
            case STONE_OBSTACLE_STATIC_ID:
                this.allStatics.push(new StoneObstacle(pos, obj.meta as StoneObstacleMetadata))
                break
            case 404: this.allStatics.push(new WoodenSignpost(obj.tp, pos, obj.meta as SignpostMetadata)); break
            case 403: this.allStatics.push(new StandingBanner(obj.tp, pos, obj.meta as BannerMetadata)); break

            case 201: this.allStatics.push(new Wall2(obj.tp, pos, rotation, MaterialEnum1.BRICK_GRAY.uv)); break
            case 202: this.allStatics.push(new Wall2(obj.tp, pos, rotation, MaterialEnum1.BRICK_RED.uv)); break
            case 203:
            case 204: this.allStatics.push(new PalisadeWall2(
                obj.tp,
                pos,
                fittedBlockUV(FrostmereCampWood.dark),
                fittedBlockUV(FrostmereCampWood.pale),
                obj.meta as PalisadeMetadata,
            )); break
            case 205: this.allStatics.push(new SpikedPalisade(
                obj.tp,
                pos,
                fittedBlockUV(FrostmereCampWood.dark),
                obj.meta as SpikedPalisadeMetadata,
            )); break
            case WOODEN_PIER_STATIC_ID:
                this.allStatics.push(new WoodenPier(obj.tp, pos, obj.meta as WoodenPierMetadata))
                break
            case 206: {
                const metadata = obj.meta as WalkableBlockMetadata
                const material = metadata?.material === 'STONE_GRAY'
                    ? MaterialEnum1.BRICK_GRAY.uv
                    : metadata?.material === 'STONE_RED'
                        ? MaterialEnum1.BRICK_RED.uv
                        : FrostmereCampWood.dark
                this.allStatics.push(new WalkableBlock(obj.tp, pos, material, metadata))
                break
            }
            case 207: this.allStatics.push(new CampFence(
                obj.tp,
                pos,
                MaterialEnum1.WOOD_3.uv,
                MaterialEnum1.WOOD_1.uv,
                obj.meta as CampFenceMetadata,
            )); break
            case 208: this.allStatics.push(new CemeteryIronFence(obj.tp, pos, MaterialEnum1.STEEL_1.uv, obj.meta as CemeteryFenceMetadata)); break
            case 210: this.allStatics.push(new StoneWall(obj.tp, pos, obj.meta as StoneWallMetadata)); break

            case 221: this.allStatics.push(new Wall3(obj.tp, pos, rotation, MaterialEnum1.BRICK_GRAY.uv)); break
            case 222: this.allStatics.push(new Wall3(obj.tp, pos, rotation, MaterialEnum1.BRICK_RED.uv)); break

            case 241: this.allStatics.push(new FireplaceSmall(obj.tp, pos, rotation, MaterialEnum1.WOOD_1.uv, obj.tmp !== true, obj.meta as FireplaceMetadata)); break
            case 242: this.allStatics.push(new FireplaceLarge(obj.tp, pos, rotation,
                campFinish ? FrostmereCampWood.pale : MaterialEnum1.WOOD_1.uv, obj.tmp !== true, obj.meta as FireplaceMetadata)); break
            case EXTINGUISHED_CAMPFIRE_STATIC_ID:
                this.allStatics.push(new ExtinguishedCampfire(obj.tp, pos, rotation, MaterialEnum1.WOOD_1.uv))
                break
            case 261: this.allStatics.push(new WallTorch(obj.tp, pos, MaterialEnum1.WOOD_1.uv, obj.meta as WallTorchMetadata)); break
            case CAVERN_CRYSTAL_STATIC_ID:
                this.allStatics.push(new CavernCrystal(pos, obj.meta as CavernCrystalMetadata))
                break
            case 262: this.allStatics.push(new TorchStand(
                obj.tp,
                pos,
                MaterialEnum1.STEEL_1.uv,
                MaterialEnum1.WOOD_1.uv,
                obj.meta as TorchStandMetadata,
            )); break
            case 263: this.allStatics.push(new LanternStand(
                obj.tp,
                pos,
                MaterialEnum1.STEEL_1.uv,
                obj.meta as LanternStandMetadata,
            )); break
            case 281: {
                const entrance = new StoneEntrance(obj.tp, pos, obj.meta as StoneEntranceMetadata)
                this.allStatics.push(entrance)
                this.dungeonEntrances.add(entrance)
                break
            }
            case 301: this.allStatics.push(new CampBench(obj.tp, pos,
                campFinish ? FrostmereCampWood.pale : MaterialEnum1.WOOD_1.uv,
                campFinish ? FrostmereCampWood.dark : MaterialEnum1.WOOD_3.uv,
                obj.meta as CampObjectMetadata)); break
            case 302: this.allStatics.push(new PlankPile(obj.tp, pos,
                fittedBlockUV(FrostmereCampWood.pale), fittedBlockUV(FrostmereCampWood.dark), obj.meta as CampObjectMetadata)); break
            case 303: this.allStatics.push(new LogPile(obj.tp, pos,
                fittedBlockUV(FrostmereCampWood.dark), fittedBlockUV(FrostmereCampWood.pale), obj.meta as CampObjectMetadata)); break
            case 304: this.allStatics.push(new SupplyCrate(obj.tp, pos, MaterialEnum1.WOOD_2.uv, MaterialEnum1.WOOD_3.uv, obj.meta as CampObjectMetadata)); break
            case 306: this.allStatics.push(new HayStack(obj.tp, pos, MaterialEnum1.HAY.uv)); break
            case 307: this.allStatics.push(new StumpWithAxe(obj.tp, pos, obj.meta as CampObjectMetadata)); break
            case 311: this.allStatics.push(new Stump(obj.tp, pos)); break
            case TIMBER_BEAM_STATIC_ID: this.allStatics.push(
                new TimberBeam(obj.tp, pos, MaterialEnum1.WOOD_3.uv, obj.meta as TimberBeamTransform)); break
            case 308: this.allStatics.push(new WaterTrough(obj.tp, pos, FrostmereCampWood.dark, MaterialEnumTrans.WATER.uv)); break
            case 309: this.allStatics.push(new WaterTrough(obj.tp, pos, FrostmereCampWood.dark, MaterialEnumTrans.WATER.uv, obj.meta as CampObjectMetadata)); break
            case 310: this.allStatics.push(new StoneWell(
                obj.tp,
                pos,
                MaterialEnum1.WOOD_3.uv,
                MaterialEnum1.WOOD_PLANKS_DARK.uv,
                MaterialEnum1.STEEL_1.uv,
            )); break
            case 321:
            case 336: this.allStatics.push(new CemeteryHeadstone(obj.tp, pos, MaterialEnum1.BRICK_DARK_GRAY.uv, obj.meta as CemeteryObjectMetadata)); break
            case 322:
            case 335: this.allStatics.push(new CemeteryCross(obj.tp, pos, obj.meta as CemeteryObjectMetadata)); break
            case 323: this.allStatics.push(new StoneTomb(obj.tp, pos, obj.meta as CemeteryObjectMetadata)); break
            case 324: {
                const meta = obj.meta as CemeteryObjectMetadata | undefined
                this.allStatics.push(meta?.monument === 'mourner'
                    ? new CemeteryMourner(obj.tp, pos, meta) : new CemeteryObelisk(obj.tp, pos, meta))
                break
            }
            case 329: this.allStatics.push(new StoneFrameGrave(obj.tp, pos, MaterialEnum1.WOOD_1.uv, obj.meta as StoneFrameGraveMetadata)); break
            case 333: this.allStatics.push(new CemeteryPedestal(obj.tp, pos, obj.meta as CemeteryObjectMetadata)); break
            case 334: this.allStatics.push(new CemeteryCrossPedestal(obj.tp, pos, obj.meta as CemeteryObjectMetadata)); break
            case 338: this.allStatics.push(new GreyveinThorn(obj.tp, pos, obj.meta as CemeteryObjectMetadata)); break
            case 337: this.allStatics.push(new CemeteryEmberBowl(
                obj.tp,
                pos,
                MaterialEnum1.BRICK_DARK_GRAY.uv,
                MaterialEnum1.EMBERS.uv,
                obj.meta as CemeteryEmberBowlMetadata,
            )); break
            default: {
                if (staticContainers.has(obj.tp)) {
                    this.allStatics.push(new StaticContainer(obj.tp, pos, obj.meta as CampObjectMetadata))
                    break
                }
                const ruin = ruinInfo.get(obj.tp)
                if (ruin) this.allStatics.push(new RuinObject(ruin.id, pos, obj.meta as RuinMetadata))
                const camp = primitiveCampInfo.get(obj.tp)
                if (camp) this.allStatics.push(new PrimitiveCampObject(camp.id, pos, obj.meta as PrimitiveCampMetadata))
                if (humanRemains.has(obj.tp)) this.allStatics.push(new HumanRemains(obj.tp, pos, (obj.meta as CampObjectMetadata)?.facing))
                break
            }
        }

        if (this.allStatics.length > previousCount) {
            this.objectsRevision.value++
            const added = this.allStatics[this.allStatics.length - 1]
            if (added.type === 241 || added.type === 242) this.fireplaces.add(added)
            if (added instanceof StaticContainer) this.containers.add(added)
            this.indexStaticPosition(added)
            if (added.type !== STONE_OBSTACLE_STATIC_ID) this.cornerConnectionsDirty = true
            let objects = this.staticsByType.get(added.type)
            if (!objects) {
                objects = new Set()
                this.staticsByType.set(added.type, objects)
            }
            objects.add(added)
            if (added.type === 301) {
                for (let x = 0; x < added.getSizeX(); x++) {
                    for (let z = 0; z < added.getSizeZ(); z++) {
                        const key = `${obj.x + x};${obj.z + z}`
                        const benches = this.benchesByTile.get(key)
                        if (benches) benches.push(added)
                        else this.benchesByTile.set(key, [added])
                    }
                }
            }
            if (added.getWalkableHeight() !== null) {
                for (let offsetX = 0; offsetX < added.getSizeX(); offsetX++) {
                    for (let offsetZ = 0; offsetZ < added.getSizeZ(); offsetZ++) {
                        this.walkableObjectsByTile.set(`${obj.x + offsetX};${obj.z + offsetZ}`, added)
                    }
                }
            }
            if (resolveStacking) this.resolveStackedStaticPositions()
            return added
        }
    },

    indexStaticPosition(obj: StaticObject) {
        const {x, z} = obj.position
        const tile = `${x};${z}`
        let stack = this.staticsByTile.get(tile)
        if (!stack) this.staticsByTile.set(tile, stack = new Set())
        stack.add(obj)
        this.dirtyStaticTiles.add(tile)
        // Full footprint also covers thin fences, connected corners and entrance pillars.
        const padding = Math.max(0, -obj.getCollisionTolerance())
        this.collisionGrid.add(obj, x - 0.5 - padding, z - 0.5 - padding,
            x + obj.getSizeX() - 0.5 + padding, z + obj.getSizeZ() - 0.5 + padding)
    },

    unindexStaticTile(obj: StaticObject) {
        const tile = `${obj.position.x};${obj.position.z}`
        const stack = this.staticsByTile.get(tile)
        if (!stack) return
        stack.delete(obj)
        if (stack.size) this.dirtyStaticTiles.add(tile)
        else {
            this.staticsByTile.delete(tile)
            this.dirtyStaticTiles.delete(tile)
        }
    },

    getBaseHeight(x: number, z: number, type: number, surface?: StaticTerrainSurface | null) {
        if (shrubsById.get(type)?.size === 3) {
            x++
            z++
        }
        if (type === 281 && Lights.indoor) {
            const entrance = surface?.getEntrance?.(x, z)
            if (entrance) return entrance.y
        }
        const tileX = Math.floor(x)
        const tileZ = Math.floor(z)
        const block = WorldDataManager.getBlockMap()[tileX][tileZ]
        const floor = BuildingManager.getFloorHeightAtTile(tileX, tileZ)
        const ground = floor ? undefined : surface?.sampleSurface(x, z)
        return (ground ?? block.totalHeight) + floor - (type === 281 && block.snowed ? 0.1 : 0)
    },

    resolveStackedStaticPositions(surface?: StaticTerrainSurface | null) {
        const world = WorldDataManager.worldDataMap.get(MyPlayer.worldId)
        const floorRevision = BuildingManager.floorTilesRevision
        const previous = this.staticPositions
        if (surface === undefined) surface = previous?.surface ?? null
        const groundChanged = !!world && (previous?.map !== world.blockMap || previous.terrainRevision !== world.renderRevision
            || previous.floorRevision !== floorRevision || previous.surface !== surface
            || previous.surfaceRevision !== surface?.surfaceRevision)
        if (groundChanged) {
            for (const [tile, stack] of this.staticsByTile) {
                for (const obj of stack) {
                    const y = obj instanceof WoodenPier ? obj.baseHeight()
                        : this.getBaseHeight(obj.position.x, obj.position.z, obj.type, surface)
                    if (obj.position.y !== y) {
                        obj.position.y = y
                        this.dirtyStaticTiles.add(tile)
                    }
                }
            }
            this.staticPositions = {map: world.blockMap, terrainRevision: world.renderRevision, floorRevision,
                surface, surfaceRevision: surface?.surfaceRevision}
        }

        for (const tile of this.dirtyStaticTiles) {
            const stack = this.staticsByTile.get(tile)
            if (!stack) continue
            let surfaceHeight = 0
            let support: StaticObject | undefined
            let hasEmberBowl = false
            for (const obj of stack) {
                hasEmberBowl ||= obj instanceof CemeteryEmberBowl
                const height = obj.getPlacementSurfaceHeight()
                if (height != null && height > surfaceHeight && !obj.shouldPlaceOnStatic()) {
                    surfaceHeight = height
                    support = obj
                }
            }
            for (const obj of stack) {
                obj.renderPosition.y = obj.position.y + (obj.shouldPlaceOnStatic() ? surfaceHeight : 0)
                if (obj instanceof CemeteryPedestal) obj.hasEmberBowl = obj === support && hasEmberBowl
            }
        }
        this.dirtyStaticTiles.clear()
    },

    removeObjects(data: Array<{ x: number, z: number, tp?: number }>, finalize = true) {
        let changed = false
        data.forEach(obj => {
            changed = this.removeObjectAt(obj.x, obj.z, obj.tp, false) || changed
        })
        // Chunk removal can contain many objects. Recompute the surviving
        // stack positions and fire systems once, after the complete batch.
        if (changed && finalize) {
            this.resolveStackedStaticPositions()
            StaticFireParticleManager.flush()
        }
    },

    removeObjectAt(x: number, z: number, type?: number, finalize = true): boolean {
        for (let i = 0; i < this.allStatics.length; i++) {
            if (this.allStatics[i].position.x === x && this.allStatics[i].position.z === z
                && (type === undefined || this.allStatics[i].type === type)) {
                const obj = this.allStatics[i]
                this.collisionGrid.remove(obj)
                this.fireplaces.delete(obj)
                const objects = this.staticsByType.get(obj.type)
                objects?.delete(obj)
                if (objects?.size === 0) this.staticsByType.delete(obj.type)
                if (obj.type === 301) {
                    for (let x = 0; x < obj.getSizeX(); x++) {
                        for (let z = 0; z < obj.getSizeZ(); z++) {
                            const key = `${obj.position.x + x};${obj.position.z + z}`
                            const benches = this.benchesByTile.get(key)
                            if (!benches) continue
                            const index = benches.indexOf(obj)
                            if (index !== -1) benches.splice(index, 1)
                            if (benches.length === 0) this.benchesByTile.delete(key)
                        }
                    }
                }
                this.deletePreviewObjects.delete(obj)
                if (obj instanceof Shrub && this.shrubs.delete(obj)) this.shrubSnowRevision++
                if (obj instanceof StaticContainer) {
                    obj.clearRenderMatrices()
                    this.containers.delete(obj)
                    this.animatingContainers.delete(obj)
                    if (this.activeContainer === obj) this.activeContainer = null
                }
                if (obj instanceof StoneEntrance) this.dungeonEntrances.delete(obj)
                for (const [tile, walkable] of this.walkableObjectsByTile) {
                    if (walkable === obj) this.walkableObjectsByTile.delete(tile)
                }
                obj.dispose()
                this.allStatics.splice(i, 1)
                this.objectsRevision.value++
                this.unindexStaticTile(obj)
                if (obj.type !== STONE_OBSTACLE_STATIC_ID) this.cornerConnectionsDirty = true
                if (finalize) {
                    this.resolveStackedStaticPositions()
                    StaticFireParticleManager.flush()
                }
                return true
            }
        }
        return false
    },

    moveStoneObstacle({from, to}: StoneObstacleMove) {
        const batches = this.stoneObstacles
        if (!batches) return
        const source = from && this.staticsByTile.get(`${from.x};${from.z}`)
        const stone = source && Array.from(source).find(obj => obj instanceof StoneObstacle)
        if (stone && to) {
            this.unindexStaticTile(stone)
            const y = this.getBaseHeight(to.x, to.z, stone.type, this.staticPositions?.surface)
            stone.moveTo(to.x, y, to.z, batches.visible.has(stone))
            this.indexStaticPosition(stone)
            this.objectsRevision.value++
        } else if (to) {
            this.addObject({x: to.x, z: to.z, tp: STONE_OBSTACLE_STATIC_ID, meta: to.meta}, false)
        } else if (stone && from) {
            this.removeObjectAt(from.x, from.z, STONE_OBSTACLE_STATIC_ID, false)
        } else return

        this.rebuildStoneBatches(batches)
        if (!stone?.isSliding || !batches.visible.has(stone)) Lights.invalidateStaticShadowMaps()
    },

    rebuildStoneBatches(batches: StoneObstacleBatches) {
        batches.clear()
        this.visibleStatics = this.visibleStatics.filter(obj => obj.type !== STONE_OBSTACLE_STATIC_ID)
        for (const obj of this.staticsByType.get(STONE_OBSTACLE_STATIC_ID) ?? []) {
            if (obj instanceof StoneObstacle && this.isStaticVisible(obj)) {
                this.visibleStatics.push(obj)
                this.renderStoneObstacle(obj)
            }
        }
        const cavern = Lights.indoor ? TerrainManager.cavernTerrain : null
        if (cavern) {
            for (const obj of this.visibleStatics) {
                if (obj instanceof TerrainDebris) obj.renderCavern(cavern, batches)
            }
        }
        batches.flush()
    },

    clearWorld() {
        WorldRenderer.towerCutouts?.reset()
        this.stoneObstacles?.clearDust()
        for (const dust of this.mineNestDust) dust.dispose(false)
        Lights.clearStaticLights()
        StaticFireBatches.clear()
        StaticFireBatches.flush()
        StoneBatch.clear()
        StoneBatch.flush()
        for (const {batch} of [...taperedBlockBatches, ...masonryBatches, ...staticShapeBatches]) {
            batch.clear()
            batch.flush()
        }
        StaticSunShadowBoxes.walls.length = 0
        StaticSunShadowBoxes.flush()
        this.allStatics.forEach((obj) => obj.dispose())
        this.allStatics = []
        this.staticsByTile.clear()
        this.dirtyStaticTiles.clear()
        this.staticPositions = null
        this.cornerConnectionsDirty = false
        this.staticsByType.clear()
        this.fireplaces.clear()
        this.collisionGrid.clear()
        this.visibleStatics = []
        this.visibleShrubs.length = 0
        if (this.shrubs.size) {
            this.shrubs.clear()
            this.shrubSnowRevision++
        }
        this.dungeonEntrances.clear()
        this.walkableObjectsByTile.clear()
        this.benchesByTile.clear()
        this.activeContainer = null
        this.containers.clear()
        this.animatingContainers.clear()
        this.deletePreviewObjects.clear()
        this.previewTile = null
        this.objectsRevision.value++
        this.renderObjects()
    },

    onFrame(timeRate: number, time: number) {
        this.stoneObstacles?.onFrame(time)
        const activeContainer = MyPlayer.myChar ? this.closestContainer(MyPlayer.myChar.pos) : null
        if (activeContainer !== this.activeContainer) {
            if (this.activeContainer) {
                this.activeContainer.setBounce(false, time)
                this.animatingContainers.add(this.activeContainer)
            }
            this.activeContainer = activeContainer
            if (this.activeContainer) {
                this.activeContainer.setBounce(true, time)
                this.animatingContainers.add(this.activeContainer)
            }
        }

        for (const container of this.animatingContainers) {
            if (container.onFrame(timeRate, time)) container.secondaryPrefab!.mesh.thinInstanceBufferUpdated('matrix')
            if (!container.isAnimating()) this.animatingContainers.delete(container)
        }
    },

    updateSelectionPreview(active: boolean, x: number, z: number, time: number, types?: Set<number>, selected: StaticObject | null = null) {
        const previous = this.previewTile
        const revision = this.objectsRevision.value
        if (active ? !previous || previous.x !== x || previous.z !== z || previous.revision !== revision
            || previous.types !== types || previous.selected !== selected : previous !== null) {
            const targets = active ? this.getObjectsOnTile(x, z, types) : []
            if (types && targets.length > 1) {
                if (selected && targets.includes(selected)) targets[0] = selected
                targets.length = 1
            }
            this.previewTile = active ? {x, z, revision, types, selected} : null
            if (targets.length !== this.deletePreviewObjects.size || targets.some(obj => !this.deletePreviewObjects.has(obj))) {
                const changedMeshes = new Set(Array.from(this.deletePreviewObjects)
                    .flatMap((obj) => obj.applyDeleteBounceOffset(0)))
                changedMeshes.forEach((mesh) => mesh.thinInstanceBufferUpdated('matrix'))
                this.deletePreviewObjects = new Set(targets)
                this.deletePreviewStartTime = time
            }
        }
        if (this.deletePreviewObjects.size === 0) return

        const elapsed = time - this.deletePreviewStartTime
        const offset = ((Math.sin((elapsed * 0.008) - (Math.PI / 2)) + 1) * 0.5) * 0.175
        const changedMeshes = new Set(Array.from(this.deletePreviewObjects)
            .flatMap((obj) => obj.applyDeleteBounceOffset(offset)))
        changedMeshes.forEach((mesh) => mesh.thinInstanceBufferUpdated('matrix'))
    },

    getBenchAtPosition(x: number, z: number): StaticObject | null {
        return this.benchesByTile.get(`${Math.round(x)};${Math.round(z)}`)?.[0] ?? null
    },

    getBenchFireYaw(bench: StaticObject): number | undefined {
        const x = bench.position.x + (bench.getSizeX() - 1) / 2
        const z = bench.position.z + (bench.getSizeZ() - 1) / 2
        const alongX = bench.getSizeX() >= bench.getSizeZ()
        let nearestDistanceSquared = 4 ** 2
        let yaw: number | undefined
        for (const fire of this.fireplaces) {
            const dx = fire.position.x + (fire.getSizeX() - 1) / 2 - x
            const dz = fire.position.z + (fire.getSizeZ() - 1) / 2 - z
            const side = alongX ? dz : dx
            const distanceSquared = dx * dx + dz * dz
            if (side === 0 || distanceSquared > nearestDistanceSquared) continue
            nearestDistanceSquared = distanceSquared
            // The seated rig faces +X at zero yaw. Turn across the bench toward the fire.
            yaw = alongX ? (side < 0 ? Math.PI / 2 : -Math.PI / 2) : (side < 0 ? Math.PI : 0)
        }
        return yaw
    },

    getStoneWallAt(x: number, z: number): StoneWall | undefined {
        for (const object of this.staticsByTile.get(`${x};${z}`) ?? []) {
            if (object instanceof StoneWall) return object
        }
    },

    getObjectsOnTile(x: number, z: number, allowedTypes?: Set<number>): StaticObject[] {
        let targets = this.allStatics.filter((obj) => (!allowedTypes || allowedTypes.has(obj.type))
            && x >= obj.position.x && x < obj.position.x + obj.getSizeX()
            && z >= obj.position.z && z < obj.position.z + obj.getSizeZ())
        if (targets.length === 0 && (!allowedTypes || allowedTypes.has(261))) {
            targets = this.allStatics.filter(obj => obj instanceof WallTorch
                && Math.round(obj.mountedX) === x && Math.round(obj.mountedZ) === z)
        }
        if (!targets.length && (!allowedTypes || allowedTypes.has(CAVERN_CRYSTAL_STATIC_ID))) {
            for (const crystal of this.staticsByType.get(CAVERN_CRYSTAL_STATIC_ID) ?? []) {
                if (Math.round(crystal.renderPosition.x) === x && Math.round(crystal.renderPosition.z) === z) targets.push(crystal)
            }
        }
        return targets
    },

    getSpiderNestAt(x: number, z: number) {
        const nests = this.staticsByType.get(SPIDER_NEST_STATIC_ID)
        if (!nests) return
        let anchored: StaticObject | undefined
        for (const nest of nests) {
            if (Math.round(nest.renderPosition.x) === x && Math.round(nest.renderPosition.z) === z) return nest
            if (nest.position.x === x && nest.position.z === z) anchored = nest
        }
        return anchored
    },

    renderObjects(visibilityReady = false) {
        this.stoneObstacles?.clear()
        StaticFireBatches.clear()
        StaticEquipPartsRenderer.clear()
        SpecimenPrefabs.clear()
        this.remains?.clear()

        for (const container of this.containers) container.clearRenderMatrices()
        this.resolveConnectingCorners()
        if (!visibilityReady) this.prepareRender()
        const fenceGroundHeight = (x: number, z: number) => this.getBaseHeight(x, z, 208, this.staticPositions?.surface)
        const cavern = Lights.indoor ? TerrainManager.cavernTerrain : null
        for (const element of this.visibleStatics) {
            if (element instanceof Shrub || element instanceof CavernArchway || element instanceof SpiderNest
                || element instanceof CavernCrystal || element instanceof TrashPile) continue
            if (element instanceof StumpWithAxe) element.prepareAxe()
            if (element instanceof HumanRemains && !element.prepare(this.remains!)) continue
            if (element instanceof CemeteryIronFence) element.prepareFenceLayout(fenceGroundHeight)
            if (element instanceof StoneObstacle) {
                this.renderStoneObstacle(element)
                continue
            }
            if (element instanceof TerrainDebris && Lights.indoor) {
                if (cavern) element.renderCavern(cavern, this.stoneObstacles!)
                continue
            }
            const blockStart = WorldRenderer.block1!.matrices.length
            const prefabStart = element.prefab?.matrices.length ?? 0
            const translucentStart = WorldRenderer.translucentPlane!.matrices.length
            const secondaryStart = element.secondaryPrefab?.matrices.length ?? 0
            element.render()
            if (element.type === Ruin.tower) WorldRenderer.towerCutouts?.add(element.renderPosition, prefabStart)
            WorldRenderer.prepareStaticBlockDamage(blockStart)
            element.captureRenderMatrices(blockStart, prefabStart, translucentStart, secondaryStart)
        }
        StaticFireParticleManager.flush()
        StaticFireBatches.flush()

        StaticEquipPartsRenderer.flush()
        SpecimenPrefabs.flush()
        this.remains?.flush()
        this.stoneObstacles?.flush()
        this.refreshCavernArchways()
        this.refreshCrystals()
        this.refreshSpiderNests()
        this.refreshTrashPiles()
    },

    hasCavernArchways() {
        return !!this.staticsByType.get(CAVERN_ARCHWAY_STATIC_ID)?.size
    },

    refreshCavernSurfaceScenery() {
        const archways = this.hasCavernArchways()
        const batches = this.stoneObstacles
        const stones = !!this.staticsByType.get(STONE_OBSTACLE_STATIC_ID)?.size
        const nests = !!this.staticsByType.get(SPIDER_NEST_STATIC_ID)?.size
        const trash = !!this.staticsByType.get(TRASH_PILE_STATIC_ID)?.size
        if (archways) this.refreshCavernArchways()
        if (this.staticsByType.has(CAVERN_CRYSTAL_STATIC_ID)) this.refreshCrystals()
        if (nests) this.refreshSpiderNests()
        if (trash) this.refreshTrashPiles()
        // Stones may have been submitted at map height before the cavern surface arrived.
        if (batches && stones) this.rebuildStoneBatches(batches)
        if (archways || stones || nests || trash) Lights.invalidateStaticShadowMaps()
        if (this.visibleStatics.some(object => (object instanceof TimberBeam || object instanceof HumanRemains
            || object instanceof PrimitiveCampObject) && object.needsCavernGroundRefresh())) {
            WorldRenderer.pendingStreamingRender = true
        }
    },

    refreshCrystals() {
        const batch = this.crystals
        if (!batch) return
        const terrain = TerrainManager.currentCavern
        if (!this.staticsByType.has(CAVERN_CRYSTAL_STATIC_ID)) {
            batch.flush(terrain)
            return
        }
        for (const object of this.visibleStatics) {
            if (!(object instanceof CavernCrystal)) continue
            if (terrain) object.submit(batch, terrain)
            else object.dispose()
        }
        batch.flush(terrain)
    },

    refreshSpiderNests() {
        const batch = this.spiderNests
        if (!batch) return
        const terrain = TerrainManager.currentCavern
        if (!terrain || !this.staticsByType.get(SPIDER_NEST_STATIC_ID)?.size) {
            batch.dispose()
            return
        }
        const map = WorldDataManager.getBlockMap()
        const nests: SpiderNestPlacement[] = []
        for (const object of this.visibleStatics) {
            if (!(object instanceof SpiderNest)) continue
            const {x, z} = object.position
            const destroyed = object.status.nestSize === 5 && StoryManager.isMineNestDestroyed(object.type, x, z)
            nests.push({x, z, metadata: object.status, destroyed})
        }
        batch.render(nests, (x, z) => terrain.sampleWalkSurface(x, z),
            (x, z) => terrain.sampleSurface(x, z), (x, z) => isCavernWall(map[x]?.[z]?.type ?? -1),
            (x, z) => cavernTerrainForType(map[Math.round(x)]?.[Math.round(z)]?.type ?? -1)?.biome)
    },

    refreshTrashPiles() {
        const batch = this.trashPiles
        if (!batch) return
        const cavern = TerrainManager.currentCavern
        const outdoors = TerrainManager.usesOutdoorTerrain() ? TerrainManager.outdoorTerrain : undefined
        if ((!cavern && !outdoors) || !this.staticsByType.get(TRASH_PILE_STATIC_ID)?.size) {
            batch.dispose()
            return
        }
        const map = WorldDataManager.getBlockMap()
        const tileAt = (x: number, z: number) => map[Math.round(x)]?.[Math.round(z)]
        const piles: TrashPilePlacement[] = []
        for (const object of this.visibleStatics) {
            if (!(object instanceof TrashPile)) continue
            const {x, z} = object.position
            const destroyed = object.status.trashSize === 5 && StoryManager.isMineNestDestroyed(object.type, x, z)
            piles.push({x, z, metadata: destroyed ? {...object.status, trashSize: 2} : object.status})
        }
        const detail = Settings.detailLevel.name as CavernDetail
        if (cavern) {
            const cavernTileAt = (x: number, z: number) => cavernTerrainForType(tileAt(x, z)?.type ?? -1)
            batch.render(piles, (x, z) => cavern.sampleWalkSurface(x, z)
                ?? (cavernTileAt(x, z)?.kind === 'floor' ? cavern.sampleSurface(x, z) : undefined), (x, z) => cavernTileAt(x, z)?.biome, detail)
        } else if (outdoors) {
            batch.render(piles, (x, z) => {
                const tile = tileAt(x, z)
                if (!tile || tile.type <= 0 || tile.type >= WATER_BLOCK_TYPE) return
                return outdoors.sampleSurface(x, z) ?? tile.totalHeight
            }, undefined, detail, (x, z) => {
                const tile = tileAt(x, z)
                return tile?.type === TerrainEnum1.TERRAIN_MUDDY_DIRT.index
                    && !tile.snowed && !tile.stonePath && !tile.beigeStonePath
            })
        }
    },

    showMineNestDestruction({centerX, centerZ, offsetY, x, z}: MineNestTarget) {
        const scene = WorldRenderer.worldParentNode?.getScene()
        const terrain = TerrainManager.currentCavern
        const height = terrain?.sampleWalkSurface(centerX, centerZ) ?? terrain?.sampleWalkSurface(x, z)
            ?? terrain?.sampleSurface(centerX, centerZ)
        if (!scene || height === undefined) return
        const dust = createCavernDustBurst(scene, centerX, height + offsetY, centerZ)
        this.mineNestDust.add(dust)
        dust.onDisposeObservable.addOnce(() => this.mineNestDust.delete(dust))
    },

    getCavernArchwayBanks(map: MapBlock[][]) {
        const banks = []
        for (const object of this.staticsByType.get(CAVERN_ARCHWAY_STATIC_ID) ?? []) {
            if (!(object instanceof CavernArchway)) continue
            const bank = object.wallBank(map)
            if (bank) banks.push(bank)
        }
        return banks
    },

    refreshCavernArchways() {
        const batches = this.cavernArchways
        if (!batches) return
        const terrain = Lights.indoor ? TerrainManager.cavernTerrain : null
        if (!terrain || !this.hasCavernArchways()) {
            batches.render(null, [])
            return
        }
        const map = WorldDataManager.getBlockMap()
        const walls = []
        for (const arch of this.visibleStatics) {
            if (!(arch instanceof CavernArchway)) continue
            const wall = arch.wallGeometry(terrain, map)
            if (wall) walls.push(wall)
        }
        batches.render(terrain, walls)
    },

    renderStoneObstacle(stone: StoneObstacle) {
        const terrain = Lights.indoor ? TerrainManager.cavernTerrain : null
        stone.prepare(this.stoneObstacles!, terrain ?? undefined, WorldDataManager.getBlockMap())
        stone.render()
    },

    resolveConnectingCorners() {
        if (!this.cornerConnectionsDirty) return
        const palisades = this.allStatics.filter((obj): obj is PalisadeWall2 => obj instanceof PalisadeWall2)
        const fences = this.allStatics.filter((obj): obj is CampFence => obj instanceof CampFence)
        const cemeteryFences = this.allStatics.filter((obj): obj is CemeteryIronFence => obj instanceof CemeteryIronFence)
        const stoneWalls = this.allStatics.filter((obj): obj is StoneWall => obj instanceof StoneWall)

        this.resolveCorners(palisades)
        this.resolveCorners(fences)
        this.resolveCorners(cemeteryFences.filter(fence => fence.legacy))
        this.resolveCemeteryFenceJoins(cemeteryFences)
        const stoneWallsByTile = this.resolveCorners(stoneWalls)
        for (const wall of stoneWalls) wall.updateSegmentLayout(stoneWallsByTile)
        this.cornerConnectionsDirty = false
    },

    resolveCemeteryFenceJoins(fences: CemeteryIronFence[]) {
        const key = (x: number, z: number, dx: number, dz: number) => `${x};${z};${dx};${dz}`
        const placements = fences.map(fence => ({fence, x: fence.position.x, z: fence.position.z,
            metadata: fence.status, legacyCorner: fence.hasLegacyCorner}))
        for (const [{fence}, corner] of resolveCemeteryFenceCorners(placements)) fence.setResolvedFenceCorner(corner)

        const entries = fences.map(fence => ({fence, ends: fence.getFenceEnds()}))
        const byEnd = new Map<string, CemeteryIronFence>()
        for (const {fence, ends} of entries) {
            for (const {x, z, direction} of ends) {
                byEnd.set(key(x, z, direction.x, direction.z), fence)
            }
        }
        for (const {fence, ends} of entries) {
            const [start, end] = ends.map(({x, z, direction: {x: dx, z: dz}}) =>
                byEnd.get(key(x + dx, z + dz, -dx, -dz)))
            fence.setFenceJoins(start, end)
        }
    },

    resolveCorners<T extends PalisadeWall2 | CampFence | CemeteryIronFence | StoneWall>(objects: T[]) {
        const objectsByTile = new Map(objects.map((obj) => [`${obj.position.x};${obj.position.z}`, obj]))

        for (const object of objects) {
            object.setCornerDirections(null)
            const axisDirections = object.getOrientation() === 'X'
                ? [{x: -1, z: 0}, {x: 1, z: 0}]
                : [{x: 0, z: -1}, {x: 0, z: 1}]
            const perpendicularDirections = object.getOrientation() === 'X'
                ? [{x: 0, z: -1}, {x: 0, z: 1}]
                : [{x: -1, z: 0}, {x: 1, z: 0}]
            const continuations = axisDirections.filter((direction) => {
                const neighbor = objectsByTile.get(`${object.position.x + direction.x};${object.position.z + direction.z}`)
                return neighbor?.getOrientation() === object.getOrientation()
            })
            const turns = perpendicularDirections.filter((direction) => {
                const neighbor = objectsByTile.get(`${object.position.x + direction.x};${object.position.z + direction.z}`)
                return neighbor && neighbor.getOrientation() !== object.getOrientation()
            })

            if (continuations.length === 1 && turns.length === 1) {
                object.setCornerDirections([continuations[0], turns[0]])
            }
        }
        return objectsByTile
    },

    prepareRender() {
        this.resolveStackedStaticPositions()
        this.visibleStatics.forEach(object => object.clearRenderMatrixCapture())
        this.updateVisibleObjects()
    },

    getContactShadowFootprints(map: MapBlock[][], view?: ContactShadowView): ContactShadowFootprint[] {
        this.resolveConnectingCorners()
        const footprints: ContactShadowFootprint[] = []
        for (const object of view ? this.allStatics : this.visibleStatics) {
            const {x, y, z} = object.renderPosition
            if (view && (x > view.maxX || z > view.maxZ
                || x + object.getSizeX() < view.minX || z + object.getSizeZ() < view.minZ)) continue
            const size = object.getContactShadowSize?.()
            if (!size && !object.appendContactShadowFootprints) continue
            const tile = map[object.position.x]?.[object.position.z]
            if (!tile) continue
            const ground = this.staticPositions?.surface?.sampleSurface(object.position.x, object.position.z) ?? tile.totalHeight
            if (Math.abs(y - ground) > 0.15) continue
            if (size) footprints.push({
                minX: x - size.width / 2, maxX: x + size.width / 2,
                minZ: z - size.depth / 2, maxZ: z + size.depth / 2,
                height: tile.height, reach: 0.4,
            })
            object.appendContactShadowFootprints?.(footprints, tile.height)
        }
        return footprints
    },

    isStaticVisible(obj: StaticObject) {
        if (obj instanceof CavernCrystal) {
            return ViewportManager.isPointNearVisibleBounds(obj.position.x, obj.position.z, obj.range + 1)
        }
        if (obj instanceof GreyveinThorn) {
            return ViewportManager.isPointNearVisibleBounds(obj.renderPosition.x, obj.renderPosition.z, 10)
        }
        if (obj instanceof WoodenPier) {
            for (let i = 0; i < obj.status.length; i++) {
                const x = obj.position.x + (obj.status.orientation === 'X' ? i : 0)
                const z = obj.position.z + (obj.status.orientation === 'Z' ? i : 0)
                if (ViewportManager.isPointInVisibleMatrix(x, z, 2, obj.position.y)) return true
            }
            return false
        }
        if (obj instanceof StoneObstacle) {
            if (obj.isSliding) return true
            const {x, z} = obj.rubbleOrigin
            if ((x !== obj.position.x || z !== obj.position.z) && ViewportManager.isPointNearVisibleBounds(x, z, 3)) return true
        }
        if (obj instanceof CavernArchway || obj instanceof SpiderNest || obj instanceof TrashPile) {
            return ViewportManager.isPointNearVisibleBounds(obj.renderPosition.x, obj.renderPosition.z, 3)
        }
        if (obj instanceof WallTorch) {
            return ViewportManager.isPointInVisibleMatrix(Math.round(obj.mountedX), Math.round(obj.mountedZ), 2, obj.mountedY)
        }
        const x = Math.floor(obj.position.x)
        const z = Math.floor(obj.position.z)
        const y = obj instanceof StoneObstacle
            ? TerrainManager.currentCavern?.sampleSurface(x, z) ?? obj.position.y
            : obj.position.y
        return (obj instanceof StoneEntrance && Lights.indoor
            ? ViewportManager.isPointNearVisibleBounds(obj.renderPosition.x, obj.renderPosition.z, 3)
            : ViewportManager.isPointInVisibleMatrix(x, z, 2, y))
            || ((obj instanceof CemeteryIronFence || obj instanceof StoneObstacle || obj instanceof RuinObject || obj instanceof PrimitiveCampObject) && obj.getSize() > 1
                && ViewportManager.isPointInVisibleMatrix(x + obj.getSizeX() - 1, z + obj.getSizeZ() - 1, 2, y))
    },

    updateVisibleObjects() {
        const previousVisible = new Set(this.visibleStatics)
        const nextVisible: StaticObject[] = []
        this.visibleShrubs.length = 0

        for (const obj of this.allStatics) {
            if (this.isStaticVisible(obj)) {
                nextVisible.push(obj)
                if (obj instanceof Shrub) this.visibleShrubs.push(obj)
                if (!previousVisible.has(obj)) {
                    obj.onVisible()
                }
            } else if (previousVisible.has(obj)) {
                obj.onHidden()
            }

            if (obj instanceof FireplaceSmall || obj instanceof FireplaceLarge || obj instanceof WallTorch
                || obj instanceof TorchStand || obj instanceof LanternStand
                || obj instanceof StoneEntrance) {
                obj.setLightVisible(ViewportManager.isPointNearVisibleBounds(
                    obj instanceof WallTorch ? obj.mountedX : obj.renderPosition.x,
                    obj instanceof WallTorch ? obj.mountedZ : obj.renderPosition.z,
                    obj.getLightVisibilityRadius(),
                ))
            } else if (obj instanceof CemeteryEmberBowl) {
                obj.setTerrainGlowVisible(ViewportManager.isPointNearVisibleBounds(
                    obj.renderPosition.x, obj.renderPosition.z, obj.glowRadius,
                ))
            }
        }

        this.visibleStatics = nextVisible
        StaticFireParticleManager.flush()
        return this.visibleStatics
    },

    resolveSounds() {
        if (!MyPlayer.myChar) {
            return
        }

        const playerPosition = MyPlayer.myChar.pos
        const soundVolumes = new Map<string, number>()
        for (const [type, objects] of this.staticsByType) {
            const staticInfo = StaticObjectsCodebook.get(type)
            if (!staticInfo?.soundKey || staticInfo.soundDistance <= 0) continue
            for (const obj of objects) {
                const distance = this.getDistanceToStaticFootprint(playerPosition, obj.position, staticInfo.size)
                if (distance >= staticInfo.soundDistance) continue
                const volumeRatio = 1 - ((distance - 1) / staticInfo.soundDistance)
                if (volumeRatio > (soundVolumes.get(staticInfo.soundKey) ?? 0)) {
                    soundVolumes.set(staticInfo.soundKey, volumeRatio)
                }
            }
        }

        for (const soundKey of AudioManager.staticObjectSounds.keys()) {
            const volumeRatio = soundVolumes.get(soundKey) || 0
            if (volumeRatio > 0) {
                AudioManager.playStaticObjectSound(soundKey, volumeRatio)
            } else {
                AudioManager.stopPlayingStaticObjectSound(soundKey)
            }
        }
    },

    getDistanceToStaticFootprint(playerPos: Vector3, objPos: Vector3, size: number): number {
        const minX = objPos.x
        const minZ = objPos.z
        const maxX = objPos.x + size - 1
        const maxZ = objPos.z + size - 1

        const nearestX = Math.max(minX, Math.min(playerPos.x, maxX))
        const nearestZ = Math.max(minZ, Math.min(playerPos.z, maxZ))
        const dx = playerPos.x - nearestX
        const dz = playerPos.z - nearestZ
        return Math.sqrt(dx * dx + dz * dz)
    },

    closestContainer(position: Vector3): StaticContainer | null {
        let closest: StaticContainer | null = null
        let range = CONTAINER_USE_RANGE
        for (const object of this.containers) {
            if (typeof object.status?.containerId !== 'string') continue
            const distance = this.getDistanceToStaticFootprint(position, object.position, object.getSize())
            if (distance <= range) {
                closest = object
                range = distance
            }
        }
        return closest
    },

    getClosestStaticInDistance(type: number, position: Vector3, maxDistance: number, accept?: (object: StaticObject) => boolean): StaticObject | null {
        let closest: StaticObject | null = null
        let closestDistance = maxDistance
        const objects = this.staticsByType.get(type)
        if (!objects) return null
        for (const obj of objects) {
            const distance = this.getDistanceToStaticFootprint(position, obj.position, obj.getSize())
            if (distance <= closestDistance && (!accept || accept(obj))) {
                closest = obj
                closestDistance = distance
            }
        }
        return closest
    },

    getPointInStatic(x: number, z: number, size: number, origin?: Vector3, impactAt?: number): { x: number, z: number } | null {
        const obj = this.collisionGrid.findFirst(x, z, size, candidate => candidate.isObjectInCollision(x, z, size))
        if (impactAt !== undefined && origin && obj instanceof Shrub && obj.isBlocking()) {
            const center = obj.renderPosition
            if ((x - origin.x) * (center.x - origin.x) + (z - origin.z) * (center.z - origin.z) > 0) {
                pressShrub(center.x, center.y, center.z, origin.x, origin.z, impactAt)
            }
        }
        return obj ? {x: obj.renderPosition.x, z: obj.renderPosition.z} : null
    },

    getWalkableHeightAtTile(x: number, z: number, dx = 0, dz = 0, tileReach = 0.5): number {
        const object = this.walkableObjectsByTile.get(`${x};${z}`)
        if (!object || this.getWalkableMarginDepth(object, dx, dz, tileReach) <= 0) return 0
        return this.getPlatformHeight(object, x, z)
    },

    getPlatformHeight(object: StaticObject, x: number, z: number) {
        if (object instanceof WoodenPier) {
            const tile = WorldDataManager.getBlockMap()[x]?.[z]
            return tile ? object.position.y + object.getWalkableHeight() - tile.totalHeight : 0
        }
        return object.getWalkableHeight() ?? 0
    },

    getWalkableMarginDepth(object: StaticObject, dx: number, dz: number, tileReach: number): number {
        return object instanceof WalkableBlock ? walkableBlockMarginDepth(object.widthX, object.widthZ, dx, dz, tileReach)
            : tileReach - Math.max(Math.abs(dx), Math.abs(dz))
    },

    getWalkableHeightAtPoint(x: number, z: number): number {
        const reach = 0.5 + WALKABLE_BLOCK_MAX_OVERHANG
        let height = 0
        for (let tx = Math.ceil(x - reach); tx <= x + reach; tx++) {
            for (let tz = Math.ceil(z - reach); tz <= z + reach; tz++) {
                height = Math.max(height, this.getWalkableHeightAtTile(tx, tz, tx - x, tz - z))
            }
        }
        return height
    }
}
