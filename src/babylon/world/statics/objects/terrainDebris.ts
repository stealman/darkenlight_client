import { Matrix, Vector3 } from '@babylonjs/core'
import { cavernTerrainForType, isCavernGap } from '@game/world/cavernTerrain'
import { BaseStaticObject } from './baseStaticObject'
import { MaterialEnum1, TerrainEnum1 } from '@/babylon/materials'
import { WorldDataManager } from '@/data/worldDataManager'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { TerrainManager } from '../../terrainManager'
import type { CavernWorldRenderer } from '../../cavernWorldRenderer'
import { BuildingManager } from '../../buildings/buildingManager'
import type { TerrainPreviewSlopes } from '@/adminUtils/terrainPreviewSlopes'
import type { ContactShadowFootprint } from '../../terrainContactShadow'
import { MyPlayer } from '@/data/myPlayer'
import { Settings } from '@/settings/settings'
import { Lights } from '@/babylon/scene/lights'
import { Fieldstone, StoneBatch, FIELDSTONE_PROPORTIONS, STONE_SHAPE_COUNT } from '../../stoneBatch'
import { createStaticVariationSequence } from '../staticVariation'
import type { StoneObstacleBatches } from './stoneObstacle'

type Fragment = {matrix: Matrix, offsetX: number, offsetZ: number, shape: number}

// Sample just inside the four ends of the rotated footprint, all within the owning tile.
// Opposite heights give the rise along each matrix axis. Their midpoint also detects
// a sharp ridge where the average slope alone would appear level.
function seatStone(matrix: Matrix, slopes: TerrainPreviewSlopes | undefined, x: number, z: number, baseY: number) {
    const m = matrix.m
    const center = slopes?.sample(x, z)
    let riseX = 0, riseZ = 0
    if (slopes && center !== undefined) {
        const left = slopes.sample(x - .45 * m[0], z - .45 * m[2]) ?? center
        const right = slopes.sample(x + .45 * m[0], z + .45 * m[2]) ?? center
        const back = slopes.sample(x - .45 * m[8], z - .45 * m[10]) ?? center
        const front = slopes.sample(x + .45 * m[8], z + .45 * m[10]) ?? center
        riseX = (right - left) / .9
        riseZ = (front - back) / .9
        const gradeSquared = riseX ** 2 / (m[0] ** 2 + m[2] ** 2) + riseZ ** 2 / (m[8] ** 2 + m[10] ** 2)
        if (gradeSquared > .60 ** 2 || Math.max(Math.abs((left + right) * .5 - center),
            Math.abs((back + front) * .5 - center)) > m[5] * .16) return undefined
    }
    matrix.setRowFromFloats(0, m[0], riseX, m[2], 0)
    matrix.setRowFromFloats(2, m[8], riseZ, m[10], 0)
    return center ?? baseY
}

// Preserve the editor's pile sizes when no procedural count is supplied.
function fieldstones(variant: number, random: () => number, scatterCount?: number): Fragment[] {
    const count = scatterCount ?? [1, 3, 6, 4, 8][variant]
    const width = [.34, .48, .59, .53, .65][variant] * (.68 + .48 * random())
    const pieces: Fragment[] = []
    const radii: number[] = []
    for (let i = 0; i < count; i++) {
        const shape = Math.floor(random() * FIELDSTONE_PROPORTIONS.length)
        const {depth, height} = FIELDSTONE_PROPORTIONS[shape]
        const aspect = depth[0] + (depth[1] - depth[0]) * random()
        const w = Math.min(.96 / Math.hypot(1, aspect), i === 0 ? width : width * (.34 + .45 * random()) / Math.sqrt(i))
        const d = w * aspect
        const h = w * (height[0] + (height[1] - height[0]) * random())
        const yaw = random() * Math.PI * 2
        const matrix = Matrix.Scaling(w, h, d).multiply(Matrix.RotationY(yaw))
        // Use the rotated bounds to leave room for jitter without crossing onto a path or excluded tile.
        const m = matrix.m
        const limitX = .49 - .5 * (Math.abs(m[0]) + Math.abs(m[8]))
        const limitZ = .49 - .5 * (Math.abs(m[2]) + Math.abs(m[10]))
        const radius = .5 * w
        let offsetX = 0, offsetZ = 0, bestGap = -Infinity
        // Prefer breathing room between companions. Dense authored piles use the best available gap.
        const spacing = .06 + .2 * random()
        for (let attempt = 0; attempt < 8; attempt++) {
            const x = (random() * 2 - 1) * limitX, z = (random() * 2 - 1) * limitZ
            let gap = Infinity
            for (let j = 0; j < pieces.length; j++) {
                gap = Math.min(gap, Math.hypot(x - pieces[j].offsetX, z - pieces[j].offsetZ) - radii[j] - radius)
            }
            if (gap > bestGap) {
                offsetX = x
                offsetZ = z
                bestGap = gap
            }
            if (gap >= spacing) break
        }
        if (scatterCount !== undefined && bestGap < .03) continue
        pieces.push({matrix, offsetX, offsetZ, shape})
        radii.push(radius)
    }
    return pieces
}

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
    private readonly pieces: Fragment[]
    private placement?: {slopes?: TerrainPreviewSlopes, x: number, y: number, z: number, snowHeight?: number,
        floor: boolean, supported: number}
    private cavernPlacement?: {terrain: CavernWorldRenderer, revision: number, y: number}

    constructor(type: number, position: Vector3, scatterCount?: number) {
        super(type, position, 0, MaterialEnum1.TERRAIN_ROCK.uv, StoneBatch.prefab)
        const variant = type - 151
        const lowDetail = Settings.isDetalLevelLow()
        const random = createStaticVariationSequence(MyPlayer.worldId, position, type)
        if (!Lights.indoor) {
            this.pieces = fieldstones(variant, random, scatterCount)
            return
        }
        // Persisted type 153 retains the original large pile (now UI variant 4).
        const scale = [0.55, 0.8, 1.1, 0.95, 1.35][variant] * (lowDetail ? 1.2 : 1)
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

    private outdoorCount() {
        return Settings.isDetalLevelLow() ? Math.ceil(this.pieces.length / 2) : this.pieces.length
    }

    appendContactShadowFootprints(footprints: ContactShadowFootprint[], height: number) {
        const {supported} = this.placeOutdoor()
        const count = this.outdoorCount()
        for (let i = 0; i < count; i++) {
            if (!(supported & (1 << i))) continue
            const {offsetX, offsetZ, matrix: {m}} = this.pieces[i]
            const x = this.renderPosition.x + offsetX, z = this.renderPosition.z + offsetZ
            const width = Math.hypot(m[0], m[2])
            if (width < .13) continue
            const dx = .22 * Math.hypot(m[0], m[8]), dz = .22 * Math.hypot(m[2], m[10])
            footprints.push({minX: x - dx, maxX: x + dx, minZ: z - dz, maxZ: z + dz, height, reach: .06 + .34 * width})
        }
    }

    renderCavern(terrain: CavernWorldRenderer, batches: StoneObstacleBatches) {
        this.clearRenderMatrixCapture()
        const block = WorldDataManager.getBlockMap()[this.position.x]?.[this.position.z]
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

    private placeOutdoor(region = TerrainManager.outdoorTerrain?.getSurfaceRegion(this.renderPosition.x, this.renderPosition.z)) {
        const {x, y: baseY, z} = this.renderPosition
        const snowHeight = WorldRenderer.getSnowSurfaceHeight(x, z)
        const y = snowHeight === undefined ? baseY : Math.max(baseY, snowHeight)
        const floor = BuildingManager.hasFloorAtTile(this.position.x, this.position.z)
        const slopes = floor ? undefined : region?.slopes
        const placement = this.placement
        if (placement && placement.slopes === slopes && placement.x === x && placement.y === y && placement.z === z
            && placement.snowHeight === snowHeight && placement.floor === floor) return placement
        const localX = x - (region?.left ?? 0), localZ = z - (region?.top ?? 0)
        // Share the same subset of the pile between contact shadows and the stone batch.
        let supported = 0
        for (let i = 0; i < this.pieces.length; i++) {
            const {matrix, offsetX, offsetZ} = this.pieces[i]
            const surfaceY = seatStone(matrix, slopes, localX + offsetX, localZ + offsetZ, y)
            if (surfaceY === undefined) continue
            supported |= 1 << i
            const buried = matrix.m[5] * (snowHeight === undefined ? .17 : .25)
            matrix.setTranslationFromFloats(x + offsetX, surfaceY - buried, z + offsetZ)
        }
        return this.placement = {slopes, x, y, z, snowHeight, floor, supported}
    }

    render() {
        this.cavernPlacement = undefined
        const map = WorldDataManager.getBlockMap()
        const block = map[this.position.x]?.[this.position.z]
        if (!block || block.type <= 0) return
        const {x, z} = this.renderPosition
        const region = TerrainManager.outdoorTerrain?.getSurfaceRegion(x, z)
        const {snowHeight, floor, supported} = this.placeOutdoor(region)
        if (!supported) return
        const edge = !floor && !block.stonePath && !block.beigeStonePath && (!block.snowed || snowHeight !== undefined)
            ? region?.snowEdges?.get(x * map[0].length + z) : undefined
        const moss = block.snowed || block.type === TerrainEnum1.TERRAIN_MUDDY_DIRT.index || block.type === TerrainEnum1.TERRAIN_GRASS.index
            || block.type === TerrainEnum1.TERRAIN_GRASS_WINTER.index
        const finish = snowHeight !== undefined || edge ? Fieldstone.snow : moss ? Fieldstone.moss : Fieldstone.bare
        const count = this.outdoorCount()
        for (let i = 0; i < count; i++) {
            if (!(supported & (1 << i))) continue
            const piece = this.pieces[i]
            // Interpolate at each stone's foot. A single group can straddle the snow line.
            const u = piece.offsetX + .5, v = piece.offsetZ + .5
            const distance = edge ? (edge[0] * (1 - u) + edge[1] * u) * (1 - v) + (edge[2] * (1 - u) + edge[3] * u) * v : 2
            let surface = finish
            if (surface === Fieldstone.snow && region?.litterBeds) {
                for (const bed of region.litterBeds) {
                    if ((x + piece.offsetX - bed.x) ** 2 + (z + piece.offsetZ - bed.z) ** 2 < bed.radiusSquared) {
                        surface = Fieldstone.moss
                        break
                    }
                }
            }
            StoneBatch.addFieldstone(piece.matrix, piece.shape, surface, distance)
        }
    }
}
