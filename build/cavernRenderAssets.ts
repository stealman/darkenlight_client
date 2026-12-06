import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {decodeCompiledMap} from '../../../server/darkenlight_server/src/runtime/compiledMap'
import {cavernTerrainForType, cavernTileForType} from '../../../server/darkenlight_server/src/world/cavernTerrain'
import {storyCavernTerrainVariants} from '../../../server/darkenlight_server/src/game/story/terrainVariants'
import type {CavernTerrainVariant} from '../../../server/darkenlight_server/src/world/mapData'
import {cavernChunkKey, getCavernLayout} from '../src/babylon/world/cavernChunks'
import {findCavernChunks, prepareCavernChunks} from '../src/babylon/world/cavernChunkBaker'
import {CAVERN_DETAILS, cavernIndexName, createCavernIndex, encodeCavernRegion} from '../src/babylon/world/cavernRegionData'
import type {CavernSpiderSpawn} from '../src/babylon/world/rockyCavernSurface'
import type {CavernRandomizationConfig} from '../src/babylon/world/cavernRandomization'

export function emitCavernRenderAssets(bytes: Uint8Array, worldId: number, buildId: string,
    spiderSpawns: readonly CavernSpiderSpawn[], randomization: CavernRandomizationConfig | undefined,
    emit: (fileName: string, source: string | Uint8Array) => void) {
    const {width, depth, palette, indices} = decodeCompiledMap(bytes)
    // Both indexes can point to the same asset when the encoded regions match.
    const encodedRegions = new Map<string, {name: string, bytes: number}>()

    function emitIndex(variant?: CavernTerrainVariant) {
        const tileAt = (x: number, z: number) =>
            variant && x >= variant.minX && x <= variant.maxX && z >= variant.minZ && z <= variant.maxZ
                ? variant : palette[indices[x * depth + z]]
        // Bake the whole layout so the wall field and normals agree across chunk edges.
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
                const bytes = new Uint8Array(encodeCavernRegion(bake(detail, position)))
                const digest = `${detail}:${createHash('sha256').update(bytes).digest('hex')}`
                let region = encodedRegions.get(digest)
                if (!region) {
                    const source = gzipSync(bytes, {level: 9})
                    const name = `${createHash('sha256').update(source).digest('hex').slice(0, 32)}.dlc`
                    region = {name, bytes: source.length}
                    encodedRegions.set(digest, region)
                    emit(`world/caverns/${worldId}/${detail}/${name}`, source)
                }
                index.regions[detail][key] = region.name
                total += region.bytes
            }
            sizes.push(`${detail} ${total} B`)
        }
        emit(`world/${cavernIndexName(worldId, buildId, variant?.key)}`, JSON.stringify(index))
        return `${variant?.key ?? 'base'}: ${chunks.length} regions per detail (${sizes.join(', ')})`
    }

    const summaries = [emitIndex()]
    for (const variant of storyCavernTerrainVariants) {
        if (variant.worldId === worldId) summaries.push(emitIndex(variant))
    }
    return summaries.join(' | ')
}
