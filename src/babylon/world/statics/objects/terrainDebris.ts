import { Matrix, Vector3 } from '@babylonjs/core'
import { cavernTerrainForType, isCavernGap } from '@game/world/cavernTerrain'
import { BaseStaticObject } from './baseStaticObject'
import { MaterialEnum1, TerrainEnum1 } from '@/babylon/materials'
import { MapBlock, WorldDataManager } from '@/data/worldDataManager'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { TerrainManager } from '../../terrainManager'
import type { CavernWorldRenderer } from '../../cavernWorldRenderer'
import { BuildingManager } from '../../buildings/buildingManager'
import type { TerrainPreviewSlopes } from '@/adminUtils/terrainPreviewSlopes'
import { MyPlayer } from '@/data/myPlayer'
import { Settings } from '@/settings/settings'
import { StoneBatch, STONE_SHAPE_COUNT } from '../../stoneBatch'
import { createStaticVariationSequence } from '../staticVariation'
import type { StoneObstacleBatches } from './stoneObstacle'

const debrisMaterials = new Map([
    [TerrainEnum1.TERRAIN_DIRT.index, MaterialEnum1.TERRAIN_DIRT.uv],
    [TerrainEnum1.TERRAIN_GRASS.index, MaterialEnum1.TERRAIN_GRASS.uv],
    [TerrainEnum1.TERRAIN_ROCK.index, MaterialEnum1.TERRAIN_ROCK.uv],
    [TerrainEnum1.TERRAIN_MUDDY_DIRT.index, MaterialEnum1.TERRAIN_MUD.uv],
    [TerrainEnum1.TERRAIN_GRASS_WINTER.index, MaterialEnum1.TERRAIN_WINTER_GRASS.uv],
])

// Pile variation is seeded by world, tile and variant.
const PIECES = [
    [-0.21, -0.16, 0.30, 0.18, 0.22],
    [0.23, -0.13, 0.22, 0.12, 0.18],
    [-0.04, 0.24, 0.18, 0.10, 0.15],
    [0.18, 0.19, 0.25, 0.16, 0.20],
    [-0.25, 0.17, 0.14, 0.09, 0.12],
    [0.03, -0.04, 0.38, 0.25, 0.27],
    [-0.03, -0.29, 0.12, 0.08, 0.10],
    [0.30, 0.05, 0.10, 0.07, 0.09],
    [-0.30, -0.02, 0.16, 0.11, 0.13],
    [0.12, 0.31, 0.13, 0.09, 0.11],
]

export class TerrainDebris extends BaseStaticObject {
    private readonly pieces: {matrix: Matrix, offsetX: number, offsetZ: number, shape: number, snowHeight?: number}[]
    private placement?: {slopes?: TerrainPreviewSlopes, x: number, y: number, z: number, snowHeight?: number}
    private cavernPlacement?: {terrain: CavernWorldRenderer, revision: number, y: number}

    constructor(type: number, position: Vector3) {
        super(type, position, 0, MaterialEnum1.TERRAIN_ROCK.uv, StoneBatch.prefab)
        const variant = type - 151
        const lowDetail = Settings.isDetalLevelLow()
        // Persisted type 153 retains the original large pile (now UI variant 4).
        const scale = [0.55, 0.8, 1.1, 0.95, 1.35][variant] * (lowDetail ? 1.2 : 1)
        const random = createStaticVariationSequence(MyPlayer.worldId, position, type)
        const count = variant === 0 ? 2 + Math.floor(random() * 3) : [3, 5, 8, 6, 10][variant]
        const visibleCount = lowDetail ? Math.ceil(count / 2) : count
        const orientation = random()
        const angle = orientation * Math.PI * 2
        const firstShape = Math.floor(orientation * STONE_SHAPE_COUNT)
        const cos = Math.cos(angle), sin = Math.sin(angle)
        this.pieces = PIECES.slice(0, visibleCount).map(([x, z, width, height, depth], index) => {
            const yaw = random() * Math.PI * 2
            // Keep the rotated fragment inside its tile even after position jitter.
            const halfX = (Math.abs(Math.cos(yaw)) * width + Math.abs(Math.sin(yaw)) * depth) * scale / 2
            const halfZ = (Math.abs(Math.sin(yaw)) * width + Math.abs(Math.cos(yaw)) * depth) * scale / 2
            const jitteredX = x * cos - z * sin + (random() - 0.5) * 0.14
            const jitteredZ = x * sin + z * cos + (random() - 0.5) * 0.14
            const offsetX = Math.max(-0.48 + halfX, Math.min(0.48 - halfX, jitteredX))
            const offsetZ = Math.max(-0.48 + halfZ, Math.min(0.48 - halfZ, jitteredZ))
            const matrix = Matrix.Scaling(width * scale, height * scale, depth * scale).multiply(Matrix.RotationY(yaw))
            return {matrix, offsetX, offsetZ, shape: (firstShape + index) % STONE_SHAPE_COUNT}
        })
    }

    private getTerrain(): MapBlock | undefined {
        return WorldDataManager.getBlockMap()[this.position.x]?.[this.position.z]
    }

    private isSnowSuppressed(block: MapBlock): boolean {
        const mapSize = WorldDataManager.getBlockMap().length
        return block.snowed && WorldRenderer.snowCoverMask.has(this.position.x * mapSize + this.position.z)
    }

    renderCavern(terrain: CavernWorldRenderer, batches: StoneObstacleBatches) {
        this.clearRenderMatrixCapture()
        const block = this.getTerrain()
        if (!block || isCavernGap(block.type)) return

        const {x, y, z} = this.renderPosition
        const revision = terrain.surfaceRevision
        const placement = this.cavernPlacement
        if (placement?.terrain !== terrain || placement.revision !== revision || placement.y !== y) {
            for (const piece of this.pieces) {
                const px = x + piece.offsetX, pz = z + piece.offsetZ
                const groundY = terrain.sampleSurface(px, pz) ?? y
                piece.matrix.setTranslationFromFloats(px, groundY, pz)
            }
            this.cavernPlacement = {terrain, revision, y}
            this.placement = undefined
        }

        const batch = batches.get(terrain, cavernTerrainForType(block.type)?.biome ?? 0)
        const start = batch.matrices.length
        for (const {matrix} of this.pieces) batch.matrices.push(matrix)
        this.captureMatrixHeights(batch, start)
    }

    render() {
        this.cavernPlacement = undefined
        const block = this.getTerrain()
        if (!block || block.type <= 0) return
        const hideSnow = this.isSnowSuppressed(block)
        const snowHeight = block.snowed ? WorldRenderer.getSnowSurfaceHeight(this.position.x, this.position.z) : undefined
        const type = hideSnow && (block.type === 2 || block.type === 5) ? TerrainEnum1.TERRAIN_DIRT.index : block.type
        const uv = debrisMaterials.get(type) ?? MaterialEnum1.TERRAIN_DIRT.uv
        const {x, y: baseY, z} = this.renderPosition
        const y = snowHeight === undefined ? baseY : Math.max(baseY, snowHeight)
        const region = TerrainManager.outdoorTerrain?.getSurfaceRegion(x, z)
        const slopes = region?.slopes && !BuildingManager.hasFloorAtTile(this.position.x, this.position.z) ? region.slopes : undefined
        const placement = this.placement
        if (!placement || placement.slopes !== slopes || placement.x !== x || placement.y !== y || placement.z !== z
            || placement.snowHeight !== snowHeight) {
            // Every fragment stays within the pile's tile and shares its cached terrain profile.
            const localX = x - (region?.left ?? 0), localZ = z - (region?.top ?? 0)
            for (const piece of this.pieces) {
                const surfaceY = slopes?.sample(localX + piece.offsetX, localZ + piece.offsetZ)
                piece.matrix.setTranslationFromFloats(x + piece.offsetX, surfaceY ?? y, z + piece.offsetZ)
                piece.snowHeight = snowHeight === undefined ? undefined : surfaceY ?? snowHeight
            }
            this.placement = {slopes, x, y, z, snowHeight}
        }
        for (const piece of this.pieces) {
            StoneBatch.add(piece.matrix, piece.shape, uv, piece.snowHeight)
        }
    }
}
