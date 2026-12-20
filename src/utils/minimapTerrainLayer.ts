import { WorldDataManager, type WorldData } from '@/data/worldDataManager'
import { loadCavernMinimapPalette, loadOutdoorMinimapPalette } from './minimapPalette'
import { cavernMapColors, outdoorMapColors, rasterizeMinimap } from './minimapTerrain'

const regionSize = 32
const regionOrigin = (value: number) => Math.floor(value / regionSize) * regionSize

function createStarPattern() {
    const sky = document.createElement('canvas')
    sky.width = sky.height = 256
    const context = sky.getContext('2d')
    if (!context) return null

    context.fillStyle = '#070911'
    context.fillRect(0, 0, sky.width, sky.height)
    context.fillStyle = '#dce8ff'
    for (let i = 0; i < 300; i++) {
        const x = Math.floor(Math.random() * sky.width)
        const y = Math.floor(Math.random() * sky.height)
        const brightness = Math.random() ** 2
        if (brightness > 0.85) {
            context.globalAlpha = 0.08
            context.fillRect(x - 1, y - 1, 3, 3)
        }
        context.globalAlpha = 0.2 + brightness * 0.7
        context.fillRect(x, y, 1, 1)
    }
    return context.createPattern(sky, 'repeat')
}

export class MinimapTerrainLayer {
    readonly canvas = document.createElement('canvas')
    readonly starPattern = createStarPattern()
    private readonly regions = new Set<number>()
    private world?: WorldData
    private indoor = false
    private seaLevel: number | null = null
    private outdoorPalette = outdoorMapColors
    private cavernPalette = cavernMapColors
    private readonly context = this.canvas.getContext('2d')
    private edgePattern: CanvasPattern | null = null

    constructor(private readonly redraw: () => void) {
        const stone = new Image()
        stone.onload = () => {
            this.edgePattern = this.context?.createPattern(stone, 'repeat') ?? null
            this.redraw()
        }
        stone.src = '/images/gui/bck_stone1.png'
    }

    drawWorldEdge(context: CanvasRenderingContext2D, left: number, top: number, span: number) {
        const size = this.canvas.width
        if (left >= 0 && top >= 0 && left + span <= size && top + span <= size) return

        // Keep the stone anchored to the terrain and leave unexplored tiles dark.
        context.beginPath()
        context.rect(left - 1, top - 1, span + 2, span + 2)
        context.rect(0, 0, size, size)
        context.fillStyle = this.edgePattern ?? '#a09f9c'
        context.globalAlpha = 0.35
        context.fill('evenodd')
        context.globalAlpha = 1
    }

    setWorld(world: WorldData, indoor: boolean, seaLevel: number | null) {
        if (world === this.world && indoor === this.indoor && seaLevel === this.seaLevel) return
        this.world = world
        this.indoor = indoor
        this.seaLevel = seaLevel
        this.canvas.width = this.canvas.height = world.worldSize
        this.regions.clear()

        if (indoor && this.cavernPalette === cavernMapColors) {
            void loadCavernMinimapPalette().then(palette => {
                if (palette === this.cavernPalette) return
                this.cavernPalette = palette
                if (this.indoor) this.refreshPalette()
            })
        } else if (!indoor && this.outdoorPalette === outdoorMapColors) {
            void loadOutdoorMinimapPalette().then(palette => {
                if (palette === this.outdoorPalette) return
                this.outdoorPalette = palette
                if (!this.indoor) this.refreshPalette()
            })
        }
    }

    private refreshPalette() {
        this.regions.clear()
        this.redraw()
    }

    invalidate(world: WorldData, x: number, z: number, width: number, depth: number) {
        if (world !== this.world) return
        // Include neighboring pixels whose relief or shoreline depends on the changed tiles.
        for (let rx = regionOrigin(Math.max(0, x - 1)); rx < Math.min(world.worldSize, x + width + 1); rx += regionSize) {
            for (let rz = regionOrigin(Math.max(0, z - 1)); rz < Math.min(world.worldSize, z + depth + 1); rz += regionSize) {
                this.regions.delete(rx * world.worldSize + rz)
            }
        }
    }

    paintView(x: number, z: number, span: number) {
        const {world, context} = this
        if (!world || !context) return
        const size = world.worldSize
        const chunkSize = WorldDataManager.MAP_CHUNK_SIZE
        const chunkOrigin = (value: number) => Math.floor(value / chunkSize) * chunkSize
        const loadedChunks = world.allChunksLoaded ? null : new Set(world.loadedChunkCoords.map(chunk => chunk.x * size + chunk.z))
        const isLoaded = (x: number, z: number) => !loadedChunks || loadedChunks.has(chunkOrigin(x) * size + chunkOrigin(z))
        const readTile = (x: number, z: number) => x >= 0 && z >= 0 && x < size && z < size && isLoaded(x, z)
            ? world.blockMap[x][z] : undefined
        const style = this.indoor ? {cavern: this.cavernPalette} : {outdoor: this.outdoorPalette, seaLevel: this.seaLevel}

        for (let rx = regionOrigin(Math.max(0, x)); rx < Math.min(size, x + span); rx += regionSize) {
            for (let rz = regionOrigin(Math.max(0, z)); rz < Math.min(size, z + span); rz += regionSize) {
                const key = rx * size + rz
                if (this.regions.has(key) || !isLoaded(rx, rz)) continue
                const width = Math.min(regionSize, size - rx), depth = Math.min(regionSize, size - rz)
                const image = context.createImageData(depth, width)
                rasterizeMinimap(readTile, style, {x: rx, z: rz, width, depth}, image.data)
                context.putImageData(image, rz, rx)
                this.regions.add(key)
            }
        }
    }
}
