import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {decodeCompiledMap} from '../../../server/darkenlight_server/src/runtime/compiledMap'
import {CAVERN_DEPTHS, CAVERN_VOID} from '../../../server/darkenlight_server/src/world/cavernTerrain'
import {getCavernLayout, type CavernChunkPosition} from '../src/babylon/world/cavernChunks'
import {findCavernChunks, prepareCavernChunks} from '../src/babylon/world/cavernChunkBaker'
import {CAVERN_DETAILS, cavernIndexName, cavernRegionKey, createCavernIndex, encodeCavernRegion} from '../src/babylon/world/cavernRegionData'

export function emitCavernRenderAssets(bytes: Uint8Array, worldId: number, buildId: string,
    emit: (fileName: string, source: string | Uint8Array) => void) {
    const {width, depth, palette, indices} = decodeCompiledMap(bytes)
    const {x, z, layout} = getCavernLayout(width, depth, worldId, (tx, tz) => {
        const tile = palette[indices[tx * depth + tz]]
        return tile.type === CAVERN_VOID ? 'VOID' : tile.type === CAVERN_DEPTHS ? 'DEPTHS' : tile.height
    })
    const index = createCavernIndex(x, z)
    const regions = new Map<string, CavernChunkPosition[]>()
    for (const position of findCavernChunks(layout)) {
        const key = cavernRegionKey(position.x, position.z)
        const group = regions.get(key)
        if (group) group.push(position)
        else regions.set(key, [position])
    }
    const bake = prepareCavernChunks(layout)
    const sizes: string[] = []
    for (const detail of CAVERN_DETAILS) {
        let total = 0
        for (const [key, positions] of regions) {
            const buffer = encodeCavernRegion(positions.map(position => bake(detail, position)))
            const source = gzipSync(new Uint8Array(buffer), {level: 9})
            const name = `${createHash('sha256').update(source).digest('hex').slice(0, 32)}.dlc`
            index.regions[detail][key] = name
            emit(`world/caverns/${worldId}/${detail}/${name}`, source)
            total += source.length
        }
        sizes.push(`${detail} ${total} B`)
    }
    emit(`world/${cavernIndexName(worldId, buildId)}`, JSON.stringify(index))
    return `${regions.size} regions per detail (${sizes.join(', ')})`
}
