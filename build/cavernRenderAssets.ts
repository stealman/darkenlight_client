import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {decodeCompiledMap} from '../../../server/darkenlight_server/src/runtime/compiledMap'
import {cavernTerrainForType, cavernTileForType} from '../../../server/darkenlight_server/src/world/cavernTerrain'
import {cavernChunkKey, getCavernLayout} from '../src/babylon/world/cavernChunks'
import {findCavernChunks, prepareCavernChunks} from '../src/babylon/world/cavernChunkBaker'
import {CAVERN_DETAILS, cavernIndexName, createCavernIndex, encodeCavernRegion} from '../src/babylon/world/cavernRegionData'
import type {CavernSpiderSpawn} from '../src/babylon/world/rockyCavernSurface'
import type {CavernRandomizationConfig} from '../src/babylon/world/cavernRandomization'

export function emitCavernRenderAssets(bytes: Uint8Array, worldId: number, buildId: string,
    spiderSpawns: readonly CavernSpiderSpawn[], randomization: CavernRandomizationConfig | undefined,
    emit: (fileName: string, source: string | Uint8Array) => void) {
    const {width, depth, palette, indices} = decodeCompiledMap(bytes)
    const tileAt = (tx: number, tz: number) => palette[indices[tx * depth + tz]]
    const {x, z, layout} = getCavernLayout(width, depth, worldId, (tx, tz) => {
        const tile = tileAt(tx, tz)
        return cavernTileForType(tile.type, tile.height)
    }, (tx, tz) => cavernTerrainForType(tileAt(tx, tz).type)?.biome ?? 0, spiderSpawns, randomization)
    const index = createCavernIndex(x, z)
    if (randomization?.surfaceKey) index.surfaceKey = randomization.surfaceKey
    const chunks = findCavernChunks(layout)
    const bake = prepareCavernChunks(layout)
    const sizes: string[] = []
    for (const detail of CAVERN_DETAILS) {
        let total = 0
        for (const position of chunks) {
            const key = cavernChunkKey(position.x, position.z)
            const buffer = encodeCavernRegion(bake(detail, position))
            const source = gzipSync(new Uint8Array(buffer), {level: 9})
            const name = `${createHash('sha256').update(source).digest('hex').slice(0, 32)}.dlc`
            index.regions[detail][key] = name
            emit(`world/caverns/${worldId}/${detail}/${name}`, source)
            total += source.length
        }
        sizes.push(`${detail} ${total} B`)
    }
    emit(`world/${cavernIndexName(worldId, buildId)}`, JSON.stringify(index))
    return `${chunks.length} regions per detail (${sizes.join(', ')})`
}
