import { WorldDataManager } from '@/data/worldDataManager'
import type { MapBlock } from '@/data/worldDataManager'
import { Color4, ParticleSystem, Scene } from '@babylonjs/core'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { Settings } from '@/settings/settings'
import { ViewportManager } from '@/utils/viewport'
import { MyPlayer } from '@/data/myPlayer'
import { GMSpawns } from '@/gm/GmSpawns'
import { Lights } from '@/babylon/scene/lights'
import { SNOW_BLOCK_HEIGHT } from '@/babylon/world/beveledTerrainBlock'
import type { createOutdoorTerrain } from './outdoorTerrain'
import { CavernWorldRenderer } from './cavernWorldRenderer'
import { BuildingManager } from './buildings/buildingManager'
import { contactShadowView, TerrainContactShadow } from './terrainContactShadow'
import { StaticsManager } from './statics/staticsManager'
import { StepMarksRenderer } from './stepMarksRenderer'
import { TerrainWaterSurface } from './terrainWaterSurface'
import { SeaWaterSurface } from './seaWaterSurface'
import { WATER_BLOCK_TYPE } from './terrainRoofShape'

export { WATER_BLOCK_TYPE } from './terrainRoofShape'

export function getTerrainHeightOffset(block: MapBlock, hideSnow: boolean): number {
    if (hideSnow) return block.type === WATER_BLOCK_TYPE ? -0.1 : 0
    if (block.snowed && block.type > 0 && block.type < WATER_BLOCK_TYPE
        && !block.stonePath && !block.beigeStonePath) return SNOW_BLOCK_HEIGHT
    return block.heightOffset
}

export const TerrainManager = {
    cavernTerrain: null as CavernWorldRenderer | null,
    terrainWater: null as TerrainWaterSurface | null,
    seaWater: null as SeaWaterSurface | null,
    seaWaterLevel: null as number | null,

    outdoorTerrain: null as ReturnType<typeof createOutdoorTerrain> | null,
    renderers: null as typeof import('./outdoorTerrain') | null,
    contactShadow: null as TerrainContactShadow | null,

    async initialize(scene: Scene) {
        this.renderers ??= await import('./outdoorTerrain')
        const parent = WorldRenderer.worldParentNode!
        this.outdoorTerrain = null
        this.cavernTerrain = null
        this.pendingContactShadow = undefined
        const terrainSteps = StepMarksRenderer.field
        const contactShadow = new TerrainContactShadow(scene, terrainSteps ?? undefined)
        this.contactShadow = contactShadow
        this.terrainWater = new TerrainWaterSurface(scene, parent)
        this.terrainWater.mesh.receiveShadows = Settings.isShadowsEnabled()
        this.seaWater = new SeaWaterSurface(scene, parent)
    },

    setSeaWaterLevel(seaWaterLevel: number | null) {
        this.seaWaterLevel = Number.isFinite(seaWaterLevel) ? seaWaterLevel : null
        this.seaWater?.reset()
    },

    usesOutdoorTerrain() {
        return !Lights.indoor
    },

    refreshGrassOverrides(tile: number) {
        const world = WorldDataManager.worldDataMap.get(MyPlayer.worldId)
        if (world && this.usesOutdoorTerrain()) this.outdoorTerrain?.refreshGrassOverrides(world, tile)
    },

    pendingContactShadow: undefined as (() => void) | undefined,

    flushContactShadow() {
        const update = this.pendingContactShadow
        this.pendingContactShadow = undefined
        if (!update) return false
        update()
        return true
    },

    renderTerrain(snowCoverMask: Set<number> = new Set(), deferContactShadow = false,
        center = MyPlayer.myChar.getPositionRounded(), blockTerrain = false) {
        const world = WorldDataManager.worldDataMap.get(MyPlayer.worldId)!
        const map = world.blockMap
        const outdoor = this.usesOutdoorTerrain()
        if (outdoor) {
            this.cavernTerrain?.hide()
            this.outdoorTerrain ??= this.renderers!.createOutdoorTerrain(WorldRenderer.worldParentNode!, undefined,
                this.contactShadow ?? undefined, StepMarksRenderer.field ?? undefined)
            const load = WorldDataManager.terrainRenderLoad
            this.outdoorTerrain.render(map, center, snowCoverMask, world.renderRevision,
                load?.worldId === MyPlayer.worldId ? load.data : undefined, world.originalBlocks, world, deferContactShadow, blockTerrain)
        } else {
            this.outdoorTerrain?.setEnabled(false)
            GMSpawns.ensureCavernSpawns(world)
            this.cavernTerrain ??= new CavernWorldRenderer(WorldRenderer.worldParentNode!)
            this.cavernTerrain.setEntrances(map, StaticsManager.dungeonEntrances)
            this.cavernTerrain.setArchwayBanks(MyPlayer.worldId, map, world.renderRevision, StaticsManager.getCavernArchwayBanks(map))
            this.cavernTerrain.render(MyPlayer.worldId, map, world.renderRevision, center, blockTerrain, !!world.originalBlocks,
                world.cavernSpiderSpawns)
        }
        StaticsManager.resolveStackedStaticPositions(outdoor ? this.outdoorTerrain : this.cavernTerrain)
        if (outdoor) this.renderWaterArea(map, center, world.renderRevision)
        else this.terrainWater!.render([], map, world.renderRevision)
        if (this.seaWaterLevel !== null) {
            this.seaWater?.render(map, this.seaWaterLevel, world.renderRevision, {
                minX: center.x + ViewportManager.minX, minZ: center.z + ViewportManager.minZ,
                maxX: center.x + ViewportManager.maxX, maxZ: center.z + ViewportManager.maxZ,
            })
        }
        const shadow = this.contactShadow
        if (shadow) {
            const view = contactShadowView(center, ViewportManager)
            this.pendingContactShadow = () => shadow.update(map, world.renderRevision, Lights.indoor ? [] : [
                ...BuildingManager.getBuildingFloorShadowFootprints(view),
                ...StaticsManager.getContactShadowFootprints(map, view),
            ])
            if (!deferContactShadow) this.flushContactShadow()
        }
        return outdoor
    },

    sampleIndoorSurface(x: number, z: number) {
        if (Lights.indoor && this.cavernTerrain?.isCurrent(MyPlayer.worldId)) {
            return this.cavernTerrain.sampleSurface(x, z)
        }
    },

    getIndoorEntranceFloor(x: number, z: number) {
        if (this.cavernTerrain?.isCurrent(MyPlayer.worldId)) return this.cavernTerrain.getEntranceFloor(x, z)
    },

    renderWaterArea(blockMap: MapBlock[][], center: {x: number, y: number, z: number}, revision: number) {
        const waterTiles: {x: number, z: number, height: number}[] = []
        const minX = Math.max(0, center.x + ViewportManager.minX)
        const minZ = Math.max(0, center.z + ViewportManager.minZ)
        const maxX = Math.min(blockMap.length - 1, center.x + ViewportManager.maxX)
        const maxZ = Math.min(blockMap[0].length - 1, center.z + ViewportManager.maxZ)
        for (let x = minX; x <= maxX; x++) {
            for (let z = minZ; z <= maxZ; z++) {
                const block = blockMap[x][z]
                if (block.type !== WATER_BLOCK_TYPE || (this.seaWaterLevel !== null && block.height <= this.seaWaterLevel)) continue
                if (ViewportManager.isPointInVisibleMatrix(x, z, 2, block.totalHeight, 0, center)) {
                    waterTiles.push({x, z, height: block.height})
                }
            }
        }
        this.terrainWater!.render(waterTiles, blockMap, revision)
    },

    setParticleSplashColorByTerrainType(ps: ParticleSystem, block: MapBlock) {
        if (block.snowed) {
            ps.color1 = new Color4(0.9, 0.85, 0.9, 1)
            ps.color2 = new Color4(0.8, 0.85, 0.9, 1)
            ps.colorDead = new Color4(0.6, 0.6, 0.7, 0.3)
        } else if (block.type === 3) {
            // ROCK
            ps.color1 = new Color4(0.35, 0.32, 0.35, 1)
            ps.color2 = new Color4(0.3, 0.33, 0.38, 1)
            ps.colorDead = new Color4(0.2, 0.2, 0.2, 0.3)
        } else if (block.type === 4) {
            // MUDDY DIRT
            ps.color1 = new Color4(0.45, 0.35, 0.25, 1)
            ps.color2 = new Color4(0.35, 0.25, 0.15, 1)
            ps.colorDead = new Color4(0.2, 0.2, 0.2, 0.3)
        } else if (block.type === 50) {
            // WATER
            ps.color1 = new Color4(0.2, 0.7, 1, 1)
            ps.color2 = new Color4(0.1, 0.6, 0.8, 1)
            ps.colorDead = new Color4(0.1, 0.2, 0.4, 0.3)
        } else {
            // DEFAULT DIRT OR GRASS
            ps.color1 = new Color4(0.6, 0.5, 0.4, 1)
            ps.color2 = new Color4(0.5, 0.4, 0.3, 1)
            ps.colorDead = new Color4(0.3, 0.3, 0.3, 0.3)
        }
    }
}
