import { WorldDataManager } from '@/data/worldDataManager'
import type { MapBlock } from '@/data/worldDataManager'
import { Color4, Matrix, ParticleSystem, Scene } from '@babylonjs/core'
import { MaterialEnum1 } from '@/babylon/materials'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { Settings } from '@/settings/settings'
import { ViewportManager } from '@/utils/viewport'
import { MyPlayer } from '@/data/myPlayer'
import { Lights } from '@/babylon/scene/lights'
import { SNOW_BLOCK_HEIGHT } from '@/babylon/world/beveledTerrainBlock'
import type { createOutdoorTerrain, createIndoorWaterFloor } from './outdoorTerrain'
import { CaveTerrain } from './caveTerrain'
import { BuildingManager } from './buildings/buildingManager'
import { contactShadowView, TerrainContactShadow } from './terrainContactShadow'
import { StaticsManager } from './statics/staticsManager'
import { StepMarksRenderer } from './stepMarksRenderer'
import { TerrainWaterSurface } from './terrainWaterSurface'
import { SeaWaterSurface } from './seaWaterSurface'
import { outdoorSurfaceHeight, WATER_BLOCK_TYPE } from './terrainRoofShape'

export { WATER_BLOCK_TYPE } from './terrainRoofShape'

export function getTerrainHeightOffset(block: MapBlock, hideSnow: boolean): number {
    if (hideSnow) return block.type === WATER_BLOCK_TYPE ? -0.1 : 0
    if (block.snowed && block.type > 0 && block.type < WATER_BLOCK_TYPE
        && !block.stonePath && !block.beigeStonePath) return SNOW_BLOCK_HEIGHT
    return block.heightOffset
}

export const TerrainManager = {
    caveTerrain: null as CaveTerrain | null,
    terrainWater: null as TerrainWaterSurface | null,
    seaWater: null as SeaWaterSurface | null,
    seaWaterLevel: null as number | null,

    outdoorTerrain: null as ReturnType<typeof createOutdoorTerrain> | null,
    renderers: null as typeof import('./outdoorTerrain') | null,
    waterFloor: null as ReturnType<typeof createIndoorWaterFloor> | null,
    contactShadow: null as TerrainContactShadow | null,

    async initialize(scene: Scene) {
        this.renderers ??= await import('./outdoorTerrain')
        const parent = WorldRenderer.worldParentNode!
        this.outdoorTerrain = null
        this.waterFloor = null
        this.caveTerrain = null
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
            this.outdoorTerrain ??= this.renderers!.createOutdoorTerrain(WorldRenderer.worldParentNode!, undefined,
                this.contactShadow ?? undefined, StepMarksRenderer.field ?? undefined)
            const load = WorldDataManager.terrainRenderLoad
            this.outdoorTerrain.render(map, center, snowCoverMask, world.renderRevision,
                load?.worldId === MyPlayer.worldId ? load.data : undefined, world.originalBlocks, world, deferContactShadow, blockTerrain)
        } else {
            this.outdoorTerrain?.setEnabled(false)
        }
        StaticsManager.resolveStackedStaticPositions(outdoor ? this.outdoorTerrain : null)
        this.renderTerrainArea(map, center, outdoor, world.renderRevision)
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

    renderTerrainArea(
        blockMap: MapBlock[][],
        viewportCenter?: {x: number, y: number, z: number},
        outdoor = false,
        terrainRevision?: number,
    ) {
        const waterTiles: {x: number, z: number, height: number}[] = []
        const waterFloors = outdoor ? undefined : new Map<number, number>()
        const caveTiles: [number, number][] = []
        const maxIndex = blockMap.length - 1
        const minX = viewportCenter ? Math.max(0, viewportCenter.x + ViewportManager.minX) : 0
        const minZ = viewportCenter ? Math.max(0, viewportCenter.z + ViewportManager.minZ) : 0
        const maxX = viewportCenter ? Math.min(maxIndex, viewportCenter.x + ViewportManager.maxX) : maxIndex
        const maxZ = viewportCenter ? Math.min(maxIndex, viewportCenter.z + ViewportManager.maxZ) : maxIndex
        const renderPaving = !outdoor && Settings.detailLevel.paving === 'detailed'
        for (let x = minX; x <= maxX; x++) {
            for (let z = minZ; z <= maxZ; z++) {
                const block = blockMap[x][z]
                // The outdoor batches already evaluated visibility for solid surfaces.
                if (block.type <= 0 || (outdoor && block.type !== WATER_BLOCK_TYPE)) continue

                // Check if block is in visible matrix
                if (viewportCenter && !ViewportManager.isPointInVisibleMatrix(x, z, 2, block.totalHeight + (outdoor ? 0 : 1.15), 0, viewportCenter)) {
                    continue
                }

                if (renderPaving && block.type > 0 && (block.stonePath || block.beigeStonePath)) {
                    const pathMatrix = Matrix.Scaling(1, 0.12, 1)
                    pathMatrix.setTranslationFromFloats(x, block.height + 0.56, z)
                    WorldRenderer.block1!.matrices.push(pathMatrix)
                    WorldRenderer.block1!.uvData.push(block.beigeStonePath ? MaterialEnum1.ROCK1_BEIGE.uv : MaterialEnum1.ROCK1.uv)
                }
                if (block.type === WATER_BLOCK_TYPE) {
                    waterFloors?.set(x * blockMap[0].length + z, outdoorSurfaceHeight(block)!)
                    if (this.seaWaterLevel === null || block.height > this.seaWaterLevel) {
                        waterTiles.push({x, z, height: block.height})
                    }
                    continue
                }

                caveTiles.push([x, z])
            }
        }

        if (outdoor) this.caveTerrain?.hide()
        else {
            this.caveTerrain ??= new CaveTerrain(WorldRenderer.worldParentNode!)
            this.caveTerrain.render(blockMap, caveTiles)
        }
        this.terrainWater!.render(waterTiles, blockMap, terrainRevision)
        if (waterFloors?.size) {
            this.waterFloor ??= this.renderers!.createIndoorWaterFloor(this.caveTerrain!.rock)
            this.waterFloor.render(blockMap, waterFloors)
        } else this.waterFloor?.mesh.setEnabled(false)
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
