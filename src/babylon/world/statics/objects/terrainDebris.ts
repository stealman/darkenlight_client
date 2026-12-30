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
import { Fieldstone, StoneBatch, STONE_SHAPE_COUNT } from '../../stoneBatch'
import { createStaticVariationSequence } from '../staticVariation'
import type { StoneObstacleBatches } from './stoneObstacle'

type Fragment = {matrix: Matrix, offsetX: number, offsetZ: number, shape: number}

// A tilted slab and successively smaller chips share a fracture direction.
// Keep their footprints in the owning tile so they cannot spill onto paving.
function fieldstones(variant: number, random: () => number): Fragment[] {
    const angle = random() * Math.PI * 2
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const width = [.34, .48, .59, .53, .65][variant] * (.81 + .31 * random())
    const count = [1, 3, 6, 4, 8][variant]
    const pieces: Fragment[] = []
    for (let i = 0; i < count; i++) {
        const w = i === 0 ? width : width * (.55 + random() * .32) / Math.sqrt(i + .48)
        const h = w * (.36 + .28 * random()), d = w * (.46 + .36 * random())
        const yaw = -angle + (random() - .5) * (i ? 1.65 : .55)
        const along = i === 0 ? (count === 1 ? random() * .42 - .21 : -.17)
            : i === 1 ? .23 + .17 * random() : .44 * random() - .05
        const across = i === 0 ? (random() - .5) * .25 : (i % 2 ? 1 : -1) * (.07 + random() * .36)
        const limit = .49 - Math.hypot(w, d) * .5
        const clamp = (n: number) => Math.max(-limit, Math.min(limit, n))
        const matrix = Matrix.Scaling(w, h, d).multiply(Matrix.RotationY(yaw))
        pieces.push({matrix, offsetX: clamp(along*cos - across*sin), offsetZ: clamp(along*sin + across*cos),
            shape: Math.floor(random() * STONE_SHAPE_COUNT)})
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
    private placement?: {slopes?: TerrainPreviewSlopes, x: number, y: number, z: number, snowHeight?: number}
    private cavernPlacement?: {terrain: CavernWorldRenderer, revision: number, y: number}

    constructor(type: number, position: Vector3) {
        super(type, position, 0, MaterialEnum1.TERRAIN_ROCK.uv, StoneBatch.prefab)
        const variant = type - 151
        const lowDetail = Settings.isDetalLevelLow()
        const random = createStaticVariationSequence(MyPlayer.worldId, position, type)
        if (!Lights.indoor) {
            this.pieces = fieldstones(variant, random)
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
        const count = this.outdoorCount()
        for (let i = 0; i < count; i++) {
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

    render() {
        this.cavernPlacement = undefined
        const map = WorldDataManager.getBlockMap()
        const block = map[this.position.x]?.[this.position.z]
        if (!block || block.type <= 0) return
        const {x, y: baseY, z} = this.renderPosition
        const snowHeight = WorldRenderer.getSnowSurfaceHeight(x, z)
        const y = snowHeight === undefined ? baseY : Math.max(baseY, snowHeight)
        const region = TerrainManager.outdoorTerrain?.getSurfaceRegion(x, z)
        const floor = BuildingManager.hasFloorAtTile(this.position.x, this.position.z)
        const slopes = floor ? undefined : region?.slopes
        const edge = !floor && !block.stonePath && !block.beigeStonePath && (!block.snowed || snowHeight !== undefined)
            ? region?.snowEdges?.get(x * map[0].length + z) : undefined
        const moss = block.snowed || block.type === TerrainEnum1.TERRAIN_MUDDY_DIRT.index || block.type === TerrainEnum1.TERRAIN_GRASS.index
            || block.type === TerrainEnum1.TERRAIN_GRASS_WINTER.index
        const finish = snowHeight !== undefined || edge ? Fieldstone.snow : moss ? Fieldstone.moss : Fieldstone.bare
        const placement = this.placement
        if (!placement || placement.slopes !== slopes || placement.x !== x || placement.y !== y || placement.z !== z
            || placement.snowHeight !== snowHeight) {
            // Every fragment stays within the pile's tile and shares its cached terrain profile.
            const localX = x - (region?.left ?? 0), localZ = z - (region?.top ?? 0)
            for (const piece of this.pieces) {
                const px = localX + piece.offsetX, pz = localZ + piece.offsetZ
                const surfaceY = slopes?.sample(px, pz)
                const m = piece.matrix.m
                const grade = (dx: number, dz: number) => surfaceY === undefined ? 0
                    : ((slopes!.sample(px + dx, pz + dz) ?? surfaceY) - (slopes!.sample(px - dx, pz - dz) ?? surfaceY)) / .24
                const gx = grade(.12, 0), gz = grade(0, .12)
                const tilt = Math.max(1, Math.hypot(gx, gz))
                piece.matrix.setRowFromFloats(0, m[0], (gx*m[0] + gz*m[2]) / tilt, m[2], 0)
                piece.matrix.setRowFromFloats(2, m[8], (gx*m[8] + gz*m[10]) / tilt, m[10], 0)
                const buried = m[5] * (snowHeight === undefined ? .17 : .25)
                piece.matrix.setTranslationFromFloats(x + piece.offsetX, (surfaceY ?? y) - buried, z + piece.offsetZ)
            }
            this.placement = {slopes, x, y, z, snowHeight}
        }
        const count = this.outdoorCount()
        for (let i = 0; i < count; i++) {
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
