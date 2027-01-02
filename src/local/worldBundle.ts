import {decodeCompiledMap, type CompiledMap} from '@game/runtime/compiledMap'
import type {CompiledNavigation} from '@game/bot/poiNavigation'
import type {WorldDocument} from '@game/db/documents/worldDoc'
import {decodeTerrainRenderData, terrainRenderAssetName} from '@/babylon/world/terrainRenderData'
import type {CavernSpiderSpawn} from '@/babylon/world/rockyCavernSurface'
import {extractCavernSpiderSpawns, type CavernWorldSpawn} from '@/babylon/world/cavernSpiderSpawns'

export interface LocalWorldBundle {
    contentId: string
    worldJson: string
    maps: Array<{worldId: number, map: CompiledMap}>
    navigation: CompiledNavigation[]
}

/** Main-thread map templates are independent of the simulation and save slot. */
export const localWorldMaps = new Map<number, CompiledMap>()
export const localMonsterSpawns = new WeakMap<CompiledMap, readonly CavernWorldSpawn[]>()
export const localCavernSpiderSpawns = new Map<number, CavernSpiderSpawn[]>()

async function openWorldBundle(baseUrl: string) {
    const base = new URL('./world/', baseUrl)
    const response = await fetch(new URL('manifest.json', base))
    if (!response.ok) throw new Error('World bundle is missing. Run yarn export:world.')
    const manifest = await response.json()
    if (manifest.schemaVersion !== 1 || typeof manifest.contentId !== 'string' || !manifest.files || !manifest.terrainMaps || !manifest.navigationMaps) {
        throw new Error('World bundle needs compiled terrain and navigation. Run yarn export:world and rebuild the game.')
    }
    const read = async (path: string) => {
        if (!manifest.files[path] || path.includes('..') || path.startsWith('/')) throw new Error('Invalid world asset path')
        const response = await fetch(new URL(path, base))
        if (!response.ok) throw new Error(`Missing world asset: ${path}`)
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (crypto.subtle) {
            const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('')
            if (hash !== manifest.files[path]) throw new Error(`World asset checksum mismatch: ${path}`)
        }
        return bytes
    }
    return {base, manifest, read}
}

/** Render a single exported world without loading navigation or starting a simulation. */
export async function loadWorldPreview(baseUrl: string, worldId: number) {
    const {manifest, read} = await openWorldBundle(baseUrl)
    const [json, terrain] = await Promise.all([read('world.json'), read(manifest.terrainMaps[worldId])])
    const {worlds}: {worlds: WorldDocument[]} = JSON.parse(new TextDecoder().decode(json))
    const world = worlds.find(entry => entry.id === worldId)
    if (!world) throw new Error(`Missing world definition: ${worldId}`)
    return {world, map: decodeCompiledMap(terrain)}
}

export async function loadLocalTerrainRenderData(baseUrl: string, worldId: number, width: number, depth: number) {
    if (!import.meta.env.PROD) return undefined
    const {base, manifest} = await openWorldBundle(baseUrl)
    const asset = manifest.terrainMaps[worldId]
    const mapHash = manifest.files[asset]
    if (typeof mapHash !== 'string' || !/^[a-f0-9]{64}$/.test(mapHash)) throw new Error('Missing terrain render source')
    const response = await fetch(new URL(terrainRenderAssetName(mapHash, worldId, manifest.contentId), base))
    if (!response.ok) throw new Error('Missing compiled terrain render data')
    const compressed = await response.blob()
    const stream = compressed.stream().pipeThrough(new DecompressionStream('gzip'))
    return decodeTerrainRenderData(await new Response(stream).arrayBuffer(), width, depth)
}

export async function loadWorldBundle(baseUrl: string): Promise<LocalWorldBundle> {
    const {manifest, read} = await openWorldBundle(baseUrl)
    const contentId = manifest.contentId
    const worldJson = new TextDecoder().decode(await read('world.json'))
    const definitions = JSON.parse(worldJson) as {worlds?: Array<{id: number; spawns?: CavernWorldSpawn[]}>}
    localCavernSpiderSpawns.clear()
    for (const world of definitions.worlds ?? []) {
        const spawns = extractCavernSpiderSpawns(world.spawns)
        if (spawns.length) localCavernSpiderSpawns.set(world.id, spawns)
    }
    const maps: LocalWorldBundle['maps'] = []
    // Sequential decoding bounds temporary memory on mobile devices.
    for (const [id, path] of Object.entries(manifest.terrainMaps)) {
        const worldId = Number(id)
        if (!Number.isSafeInteger(worldId) || worldId <= 0) throw new Error('Invalid compiled world ID')
        const map = decodeCompiledMap(await read(path as string))
        const spawns = definitions.worlds?.find(world => world.id === worldId)?.spawns
        if (spawns) localMonsterSpawns.set(map, spawns)
        maps.push({worldId, map})
    }
    const navigation: CompiledNavigation[] = []
    for (const {worldId} of maps) {
        const path = manifest.navigationMaps[worldId]
        if (typeof path !== 'string') throw new Error(`Missing navigation for world ${worldId}`)
        const graph = JSON.parse(new TextDecoder().decode(await read(path))) as CompiledNavigation
        if (graph.schemaVersion !== 1 || graph.worldId !== worldId) throw new Error('Invalid world navigation asset')
        navigation.push(graph)
    }
    return {contentId, worldJson, maps, navigation}
}
