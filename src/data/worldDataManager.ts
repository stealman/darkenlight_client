import { Connector } from '@/network/connector'
import { FetchWorldDataMsg } from '@/network/messages'
import { Vector3 } from '@babylonjs/core'
import { TreeManager } from '@/babylon/world/treeManager'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { MyPlayer } from '@/data/myPlayer'
import {loadLocalTerrainRenderData, localWorldMaps} from '@/local/worldBundle'
import type {TerrainRenderData} from '@/babylon/world/terrainRenderData'
import type {CavernSpiderSpawn} from '@/babylon/world/rockyCavernSurface'
import {TileFlags, type CompiledMap, type CompiledTile} from '@game/runtime/compiledMap'
import {CAVERN_DEFAULT_HEIGHT} from '@game/world/cavernTerrain'
import type {CavernRandomization} from '@game/world/cavernRandomization'
import {cavernRandomizationConfig, type CavernRandomizationConfig} from '@/babylon/world/cavernRandomization'
import type {WorldArea} from './worldAreas'
import type {MapBlockDataChange} from '@game/world/mapData'

type TerrainRenderLoad = {worldId: number, ready: Promise<void>, data?: TerrainRenderData}

export const WorldDataManager = {
    MAP_CHUNK_SIZE: 128 as number,
    worldDataMap: new Map<number, WorldData>(),
    terrainRenderLoad: undefined as TerrainRenderLoad | undefined,

    reset() {
        this.worldDataMap.clear()
        this.terrainRenderLoad = undefined
    },

    replaceWorldData(worldId: number, size: number, indoor = false) {
        this.worldDataMap.set(worldId, new WorldData(size, localWorldMaps.get(worldId), indoor))
    },

    prepareTerrainRenderData(worldId: number, outdoor: boolean) {
        this.terrainRenderLoad = undefined
        const map = localWorldMaps.get(worldId)
        if (!outdoor || !map) return
        const loading: TerrainRenderLoad = {worldId, ready: Promise.resolve()}
        this.terrainRenderLoad = loading
        loading.ready = loadLocalTerrainRenderData(document.baseURI, worldId, map.width, map.depth).then(data => {
            if (this.terrainRenderLoad === loading) loading.data = data
        }).catch(error => { console.warn('Could not load precomputed terrain for world', worldId, error) })
    },

    fetchWorldDataIfNeeded() {
        if (this.worldDataMap.get(MyPlayer.worldId)?.allChunksLoaded) return
        if (!this.worldDataMap.has(MyPlayer.worldId)) {
            this.worldDataMap.set(MyPlayer.worldId, new WorldData(1024))
        }

        const worldData = this.worldDataMap.get(MyPlayer.worldId)!

        const actualPos = MyPlayer.myChar.getPositionRounded()
        const actualChunkX = Math.floor(actualPos.x / this.MAP_CHUNK_SIZE) * this.MAP_CHUNK_SIZE
        const actualChunkZ = Math.floor(actualPos.z / this.MAP_CHUNK_SIZE) * this.MAP_CHUNK_SIZE

        // Fetch only if we don't have the chunk yet
        if (!worldData.hasChunkAt(actualChunkX, actualChunkZ)) {
            Connector.sendMessage(new FetchWorldDataMsg(MyPlayer.worldId, actualChunkX, actualChunkZ))
        }

        // Check surrounding chunks as well
        const surroundingOffsets = [
            [-this.MAP_CHUNK_SIZE, 0], [this.MAP_CHUNK_SIZE, 0], [0, -this.MAP_CHUNK_SIZE], [0, this.MAP_CHUNK_SIZE],
            [-this.MAP_CHUNK_SIZE, -this.MAP_CHUNK_SIZE], [-this.MAP_CHUNK_SIZE, this.MAP_CHUNK_SIZE], [this.MAP_CHUNK_SIZE, -this.MAP_CHUNK_SIZE], [this.MAP_CHUNK_SIZE, this.MAP_CHUNK_SIZE]
        ]

        for (const offset of surroundingOffsets) {
            const chunkX = actualChunkX + offset[0]
            const chunkZ = actualChunkZ + offset[1]

            if (chunkX < 0 || chunkZ < 0 || chunkX >= worldData.worldSize || chunkZ >= worldData.worldSize) {
                continue
            }

            if (!worldData.hasChunkAt(chunkX, chunkZ)) {
                Connector.sendMessage(new FetchWorldDataMsg(MyPlayer.worldId, chunkX, chunkZ))
            }
        }
    },

    consumeMapChunk(mapChunk) {
        if (!this.worldDataMap.has(MyPlayer.worldId)) {
            this.worldDataMap.set(MyPlayer.worldId, new WorldData(1024))
        }
        this.worldDataMap.get(MyPlayer.worldId)!.consumeMapChunk(mapChunk)
    },

    consumeMapUpdate(worldId: number, data: MapBlockDataChange[], cavernTerrainVariant?: string) {
        this.worldDataMap.get(worldId)!.consumeMapUpdate(data, cavernTerrainVariant)
        if (!MyPlayer.myChar) return
        TreeManager.recountYPositions()
        WorldRenderer.renderWorld()
    },

    getPlaneBlockMap() {
        return this.worldDataMap.get(MyPlayer.worldId)!.planeBlockMap;
    },

    getBlockMap() {
        return this.worldDataMap.get(MyPlayer.worldId)!.blockMap;
    },

    getTerrainRevision() {
        return this.worldDataMap.get(MyPlayer.worldId)?.renderRevision ?? 0
    },

    getBlockOnPosition(pos: Vector3): MapBlock | null {
        const map = WorldDataManager.getBlockMap()
        return map[Math.floor(pos.x)]?.[Math.floor(pos.z)] ?? null
    },

    getCoveredBlocks(pos: Vector3, boxSize: number, blockSize = 1): MapBlock[] {
        const worldData = this.worldDataMap.get(MyPlayer.worldId)
        if (!worldData) {
            return []
        }

        const threshold = blockSize - (boxSize / 2)
        const coveredBlocks: MapBlock[] = []

        for (let x = Math.floor(pos.x) - 2; x <= Math.ceil(pos.x) + 2; x++) {
            if (x < 0 || x >= worldData.worldSize) {
                continue
            }

            for (let z = Math.floor(pos.z) - 2; z <= Math.ceil(pos.z) + 2; z++) {
                if (z < 0 || z >= worldData.worldSize) {
                    continue
                }

                if (Math.abs(x - pos.x) < threshold && Math.abs(z - pos.z) < threshold) {
                    coveredBlocks.push(worldData.blockMap[x][z])
                }
            }
        }

        return coveredBlocks
    }
}

export class WorldData {
    allChunksLoaded = false
    worldSize: number = 1024
    blockMap: MapBlock[][] = [] as MapBlock[][]
    planeBlockMap: (MapBlock | false)[][] = []
    loadedChunkCoords: Vector3[] = []
    renderRevision = 0
    cavernSpiderSpawns?: readonly CavernSpiderSpawn[]
    cavernLevels?: CavernRandomization
    cavernRandomization?: CavernRandomizationConfig
    terrainSceneryRevision = 0
    terrainSceneryTiles?: Set<number>
    private terrainSceneryChunks = new Set<number>()
    private terrainSceneryChunkSize = 0
    noGrassTiles = new Set<number>()
    forcedGrassTiles = new Map<number, number>()
    readonly originalBlocks?: WeakSet<MapBlock>
    cavernTerrainVariant?: string

    configureCavernRandomization(levels: CavernRandomization | undefined, areas: readonly WorldArea[]) {
        this.cavernLevels = levels
        const config = cavernRandomizationConfig(levels, areas)
        if (this.cavernRandomization?.key === config?.key) return false
        this.cavernRandomization = config
        return true
    }

    updateTerrainSceneryChunk({x, z, size}: {x: number, z: number, size: number}, loaded: boolean) {
        const key = x * this.worldSize + z
        this.terrainSceneryChunkSize = size
        if (loaded ? !this.terrainSceneryChunks.has(key) : this.terrainSceneryChunks.delete(key)) {
            if (loaded) this.terrainSceneryChunks.add(key)
            this.terrainSceneryRevision++
        }
    }

    hasTerrainSceneryAt(x: number, z: number) {
        const size = this.terrainSceneryChunkSize
        return size > 0 && this.terrainSceneryChunks.has((x - x % size) * this.worldSize + z - z % size)
    }

    constructor(size: number, compiled?: CompiledMap, indoor = false) {
        this.worldSize = size
        if (compiled) {
            if (compiled.width < size || compiled.depth < size) throw new Error('Compiled terrain is smaller than its world')
            const palette = compiled.palette.map(MapBlock.fromCompiledTile)
            this.originalBlocks = new WeakSet(palette)
            this.blockMap = Array.from({length: size}, (_, x) =>
                Array.from({length: size}, (_, z) => palette[compiled.indices[x * compiled.depth + z]]))
            this.planeBlockMap = this.blockMap.map((row, x) => row.map((block, z) =>
                compiled.palette[compiled.indices[x * compiled.depth + z]].flags & TileFlags.plane ? block : false))
            this.allChunksLoaded = true
            return
        }
        const defaultHeight = indoor ? CAVERN_DEFAULT_HEIGHT : 0
        this.blockMap = Array.from({ length: size }, () => Array(size).fill(new MapBlock(defaultHeight, 0)))
        this.planeBlockMap = Array.from({ length: size }, () => Array(size).fill(false))
    }

    consumeMapChunk(mapChunk) {
        this.renderRevision++
        for (let i = 0; i < mapChunk.blockMap.length; i++) {
            for (let j = 0; j < mapChunk.blockMap[i].length; j++) {
                const data = (mapChunk.blockMap[i][j] as string).split(":")

                const mapBlock: MapBlock = new MapBlock(parseInt(data[0]), parseInt(data[1]))
                this.blockMap[mapChunk.x + i][mapChunk.z + j] = mapBlock

                // Planes are marked with "P" at the end
                if (data[2] === "P") {
                    this.planeBlockMap[mapChunk.x + i][mapChunk.z + j] = mapBlock
                }

                // Snowed blocks are marked with "S" at the end
                if (data[3] === "S") {
                    mapBlock.snowed = true
                }
                if (data[4] === "R") {
                    mapBlock.stonePath = true
                } else if (data[4] === 'B') {
                    mapBlock.beigeStonePath = true
                }
                mapBlock.setMinable(data[5])
            }
        }
        this.computeBlockDataInArea(mapChunk.x - 1, mapChunk.z - 1, mapChunk.x + mapChunk.blockMap.length, mapChunk.z + mapChunk.blockMap[0].length)
        this.loadedChunkCoords.push(new Vector3(mapChunk.x, 0, mapChunk.z))
    }

    consumeMapUpdate(changes: MapBlockDataChange[], cavernTerrainVariant?: string) {
        this.renderRevision++
        this.cavernTerrainVariant = cavernTerrainVariant
        for (const change of changes) {
            const data = change.data.split(":")
            // Keep live map updates identical to the initial chunk load. In
            // particular, effective type 51 represents deep water and must be
            // normalized by MapBlock to WATER (50). Assigning the raw value
            // makes the terrain renderer treat it as a regular plane without
            // a matching UV entry until the next relog.
            const block = new MapBlock(parseInt(data[0]), parseInt(data[1]))
            this.blockMap[change.x][change.z] = block

            // Planes are marked with "P" at the end
            if (data[2] === "P") {
                this.planeBlockMap[change.x][change.z] = block
            } else {
                this.planeBlockMap[change.x][change.z] = false
            }

            // Snowed blocks are marked with "S" at the end
            if (data[3] === "S") {
                block.snowed = true
            } else {
                block.snowed = false
            }
            block.stonePath = data[4] === "R"
            block.beigeStonePath = data[4] === 'B'
            block.setMinable(data[5])
        }

        for (const change of changes) {
            this.computeBlockDataInArea(change.x - 1, change.z - 1, change.x + 1, change.z + 1)
        }

        if (MyPlayer.myChar) WorldRenderer.renderWorld()
    }

    computeBlockDataInArea(fromX: number, fromZ: number, toX: number, toZ: number) {
        const startX = Math.max(0, fromX)
        const startZ = Math.max(0, fromZ)
        const endX = Math.min(this.worldSize - 1, toX)
        const endZ = Math.min(this.worldSize - 1, toZ)

        for (let x = startX; x <= endX; x++) {
            for (let z = startZ; z <= endZ; z++) {
                this.blockMap[x][z].computeData()
            }
        }
    }

    hasChunkAt(x: number, z: number): boolean {
        return this.allChunksLoaded || this.loadedChunkCoords.some(coord => coord.x === x && coord.z === z)
    }
}

export class MapBlock {
    height: number
    type: number
    heightOffset: number
    totalHeight: number
    walkHeight: number
    shallowWater: boolean = false
    deepWater: boolean = false
    snowed: boolean = false
    stonePath: boolean = false
    beigeStonePath: boolean = false
    minableCoal: boolean
    minableOre: number | null
    minableOreAvailable: boolean = false

    static fromCompiledTile(tile: CompiledTile): MapBlock {
        const block = new MapBlock(tile.height, tile.flags & TileFlags.deep ? 51 : tile.type)
        block.snowed = !!(tile.flags & TileFlags.snow)
        block.stonePath = !!(tile.flags & TileFlags.stone)
        block.beigeStonePath = !!(tile.flags & TileFlags.beige)
        block.setMinable(tile.flags & TileFlags.coal ? 'C' : tile.ore > 0 ? `M${tile.ore}` : null)
        block.computeData()
        return block
    }

    constructor(height: number, type: number) {
        this.height = height
        this.type = type
        if (type === 50) {
            this.shallowWater = true
        }
        if (type === 51) {
            this.type = 50
            this.deepWater = true
        }
    }

    computeData() {
        this.heightOffset = this.getRenderedHeightOffset()
        this.totalHeight = this.height + this.heightOffset
        this.walkHeight = this.getWalkHeight()
    }

    getRenderedHeightOffset() {
        if (this.snowed) {
            return 0
        }

        if (this.stonePath || this.beigeStonePath) {
            return 0.12
        }

        // Water blocks are rendered slightly lower
        if (this.type === 50) {
            return -0.1
        }
        return 0
    }

    getWalkHeight() {
        if (this.shallowWater || this.deepWater) {
            return this.height - 0.5
        }

        return this.totalHeight
    }

    setMinable(minable: undefined | string | null) {
        this.minableCoal = minable === 'C'
        this.minableOreAvailable = minable?.startsWith('M') === true
        this.minableOre = null

        if (minable) {
            const oreTier = parseInt(minable.substring(1))
            if (this.minableOreAvailable && Number.isInteger(oreTier)) {
                this.minableOre = oreTier
            }
        }
    }

    getMinableValue(): string | null {
        if (this.minableCoal) {
            return 'C'
        }

        if (this.minableOreAvailable) {
            return this.minableOre ? `M${this.minableOre}` : 'M'
        }

        return null
    }

    equals(other: MapBlock) {
        return this.height === other.height && this.type === other.type
            && this.snowed === other.snowed && this.stonePath === other.stonePath
            && this.beigeStonePath === other.beigeStonePath
    }
}
