import { cavernTerrainForType } from '@game/world/cavernTerrain'
import { TerrainEnum1 } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { cavernBiomes } from '@/babylon/world/cavernBiomes'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { TerrainManager } from '@/babylon/world/terrainManager'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { WorldDataManager } from '@/data/worldDataManager'
import { outdoorSurfaceHeight } from '@/babylon/world/terrainRoofShape'

// Channel order is also used by the shared character material.
const dry = [0, 0, 0, 0, 0]
const snowy = [1, 0, 0, 0, 0]
const muddy = [0, 0.82, 0.92, 0, 0]
const damp = [0, 0, 0.70, 0, 0]
const cavernContact = cavernBiomes.map(({footDust}, biome) => [0, 0, 0, footDust * 0.78, biome === 2 ? 0.86 : 0])
const buildupSeconds = [20, 12, 8, 14, 18]

function contactAt(x: number, y: number, z: number, worldId: number) {
    const tileX = Math.round(x), tileZ = Math.round(z)
    const tile = WorldDataManager.getBlockMap()[tileX]?.[tileZ]
    if (!tile || BuildingManager.hasFloorAtTile(tileX, tileZ) || StaticsManager.getWalkableHeightAtPoint(x, z) > 0) return dry
    if (Lights.indoor) {
        const terrain = TerrainManager.cavernTerrain
        const height = terrain?.isCurrent(worldId) ? terrain.sampleWalkSurface(x, z) : undefined
        if (height === undefined || Math.abs(height - y) > 0.32) return dry
        return cavernContact[cavernTerrainForType(tile.type)?.biome ?? 0]
    }
    if (tile.stonePath || tile.beigeStonePath || tile.shallowWater || tile.deepWater) return dry
    const height = outdoorSurfaceHeight(tile)
    if (height === undefined || Math.abs(height - y) > 0.52) return dry
    if (WorldRenderer.getSnowSurfaceHeight(tileX, tileZ) !== undefined) return snowy
    if (tile.type === TerrainEnum1.TERRAIN_MUDDY_DIRT.index) return muddy
    return tile.type === TerrainEnum1.TERRAIN_GRASS_WINTER.index ? damp : dry
}

export class BootWeather {
    readonly values = new Float32Array(5)
    private target = dry
    private nextContact = 0
    private worldId = -1

    update(dt: number, x: number, y: number, z: number, worldId: number) {
        this.nextContact -= dt
        if (this.nextContact <= 0 || this.worldId !== worldId) {
            this.worldId = worldId
            this.target = contactAt(x, y, z, worldId)
            this.nextContact = 0.18
        }
        for (let i = 0; i < this.values.length; i++) {
            const current = this.values[i]
            const target = this.target[i]
            this.values[i] = current < target ? Math.min(target, current + dt / buildupSeconds[i])
                : Math.max(target, current - dt / 20)
        }
    }
}
