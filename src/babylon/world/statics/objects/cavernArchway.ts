import {Vector2} from '@babylonjs/core'
import type {Vector3} from '@babylonjs/core'
import {cavernTerrainForType, isCavernGap, isCavernWall, type CavernBiome} from '@game/world/cavernTerrain'
import {CAVERN_ARCHWAY_STATIC_ID, cavernArchwaySize, intersectsCavernArchwaySupport,
    normalizeCavernArchway, type CavernArchwayOptions} from '@game/world/statics/cavernArchway'
import type {MapBlock} from '@/data/worldDataManager'
import {buildCavernArchwayWall} from '../../cavernArchwayWall'
import {CAVERN_FACE_RANGE_SIZE} from '../../cavernChunks'
import type {CavernArchwayBank} from '../../cavernArchwayBanks'
import type {CavernWorldRenderer} from '../../cavernWorldRenderer'
import {BaseStaticObject} from './baseStaticObject'

export type CavernArchwayMetadata = CavernArchwayOptions
type ArchwayWallMesh = ReturnType<typeof buildCavernArchwayWall>
type WallBatch = {dispose: () => void; walls: ArchwayWallMesh[]}

export class CavernArchwayBatches {
    private readonly batches = new Map<CavernBiome, WallBatch>()

    render(terrain: CavernWorldRenderer | null, walls: readonly ArchwayWallMesh[]) {
        for (const biome of [0, 1, 2, 3] as const) {
            const parts = walls.filter(wall => wall.biome === biome)
            const batch = this.batches.get(biome)
            if (!terrain || !parts.length) {
                if (batch) {
                    batch.dispose()
                    this.batches.delete(biome)
                }
                continue
            }
            if (batch && parts.length === batch.walls.length && parts.every((wall, i) => wall === batch.walls[i])) continue
            batch?.dispose()

            const length = parts.reduce((sum, wall) => sum + wall.positions.length, 0)
            const positions = new Float32Array(length), normals = new Float32Array(length), surface = new Float32Array(length / 3 * 4)
            const IndexArray = length / 3 > 65536 ? Uint32Array : Uint16Array
            const indices = new IndexArray(parts.reduce((sum, wall) => sum + wall.indices.length, 0))
            const ranges = new Float32Array(parts.length * CAVERN_FACE_RANGE_SIZE)
            let start = 0, index = 0, range = 0
            for (const wall of parts) {
                positions.set(wall.positions, start * 3)
                normals.set(wall.normals, start * 3)
                surface.set(wall.surface, start * 4)
                ranges.set([index, wall.indices.length, ...wall.bounds], range)
                for (const vertex of wall.indices) indices[index++] = vertex + start
                range += CAVERN_FACE_RANGE_SIZE
                start += wall.positions.length / 3
            }
            const dispose = terrain.createArchwayWall(biome, {positions, normals, surface, indices, ranges})
            this.batches.set(biome, {dispose, walls: parts})
        }
    }
}

export class CavernArchway extends BaseStaticObject {
    declare status: ReturnType<typeof normalizeCavernArchway>
    private wall?: {terrain: CavernWorldRenderer; map: MapBlock[][]; revision: number; geometry?: ArchwayWallMesh}

    constructor(position: Vector3, metadata?: CavernArchwayMetadata) {
        super(CAVERN_ARCHWAY_STATIC_ID, position, 0, Vector2.Zero(), null)
        this.status = normalizeCavernArchway(metadata)
        this.renderPosition.x = position.x + (this.getSizeX() - 1) * 0.5
        this.renderPosition.z = position.z + (this.getSizeZ() - 1) * 0.5
    }

    getSizeX() { return cavernArchwaySize(this.status, 'X') }
    getSizeZ() { return cavernArchwaySize(this.status, 'Z') }

    isObjectInCollision(x: number, z: number, size: number) {
        return intersectsCavernArchwaySupport(x, z, size, this.position.x, this.position.z, this.status)
    }

    render() {} // CavernArchwayBatches submits the visible walls together.

    private openingFloor(map: MapBlock[][], terrain?: CavernWorldRenderer) {
        const {length, orientation} = this.status
        const alongX = orientation === 'X'
        const {x, z} = this.renderPosition
        let floor = -Infinity
        for (let lane = 1; lane <= length; lane++) {
            const px = alongX ? this.position.x + lane : x
            const pz = alongX ? z : this.position.z + lane
            const tile = map[px]?.[pz]
            if (!tile || isCavernGap(tile.type)) continue
            floor = Math.max(floor, terrain?.sampleWalkSurface(px, pz) ?? tile.height)
        }
        return floor
    }

    wallBank(map: MapBlock[][]): CavernArchwayBank | undefined {
        const floor = this.openingFloor(map)
        if (!Number.isFinite(floor)) return undefined
        const {x, z} = this.renderPosition
        return {x, z, floor, span: this.status.length, alongX: this.status.orientation === 'X'}
    }

    wallGeometry(terrain: CavernWorldRenderer, map: MapBlock[][]) {
        if (this.wall?.terrain === terrain && this.wall.map === map && this.wall.revision === terrain.surfaceRevision) return this.wall.geometry
        const {x, z} = this.renderPosition
        const {length, orientation, precision} = this.status
        const floor = this.openingFloor(map, terrain)
        const biome = cavernTerrainForType(map[Math.round(x)]?.[Math.round(z)]?.type ?? 0)?.biome ?? 0
        const geometry = Number.isFinite(floor) ? buildCavernArchwayWall({x, z, floor, span: length, precision, alongX: orientation === 'X', biome,
            wallAt: (wx, wz) => isCavernWall(map[Math.round(wx)]?.[Math.round(wz)]?.type ?? -1),
            surfaceAt: (wx, wz) => terrain.sampleSurface(wx, wz),
        }) : undefined
        this.wall = {terrain, map, revision: terrain.surfaceRevision, geometry}
        return geometry
    }
}
