import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import type { Plugin } from 'vite'
import { emitCavernRenderAssets } from './cavernRenderAssets'
import { Building } from '../../../server/darkenlight_server/src/world/buildings/buildings'
import { StaticObject, type StaticObjectMetadata } from '../../../server/darkenlight_server/src/world/statics/staticObjects'
import { ActiveStaticObjectIds } from '../../../server/darkenlight_server/src/world/statics/staticObjectsCb'
import type { BuildingDocument } from '../../../server/darkenlight_server/src/db/documents/worldDoc'
import { decodeCompiledMap, TileFlags } from '../../../server/darkenlight_server/src/runtime/compiledMap'
import { muddyDirtLayout, terrainCoverLayout, TERRAIN_ATLAS_REGION_SIZE, visitTerrainAtlasPlacements } from '../src/babylon/world/terrainAtlasPlacement'
import {
    createTerrainRenderBuffer, decodeTerrainRenderData, terrainRenderAssetName,
    terrainRenderBaseBytes, terrainTransitionArea, TERRAIN_RENDER_WORLD_BUDGET,
    TERRAIN_TRANSITION_FALLBACK, TERRAIN_TRANSITION_RECORD_BYTES, TERRAIN_TRANSITION_SNOWMELT_FLAG, PAVING_RECORD_BYTES,
    TERRAIN_TRANSITION_SNOWMELT_FIELD_FLAG, TERRAIN_SNOWMELT_FIELD_BYTES,
    TERRAIN_SECONDARY_TRANSITION_BYTES, TERRAIN_SECONDARY_TRANSITION_FLAG,
} from '../src/babylon/world/terrainRenderData'
import { isSnowRoof, outdoorSurfaceHeight, terrainRoofShape, terrainSurfaceAtlasType } from '../src/babylon/world/terrainRoofShape'
import { findTerrainTransitions, hasTerrainTransition, SNOWMELT_DRY_DISTANCE, TERRAIN_SNOW_SURFACE, terrainSurface } from '../src/babylon/world/terrainTransitionField'
import { visitPavingStones } from '../src/babylon/world/stonePathLayout'
import type { PavingStone } from '../src/babylon/world/stonePathLayout'

import { appendTerrainSlopeRecord, decodeTerrainSlopes, isSlopeOccupied, packTerrainSlopes, setSlopeOccupied } from '../src/babylon/world/terrainSlopeData'
import { hasTerrainSlopeSteps, isTerrainSlopeBank, prepareTerrainSlopeField, terrainRampAt, TERRAIN_SLOPE_BORDER, TERRAIN_SLOPE_MAX_STEP } from '../src/babylon/world/terrainSlopeProfiles'
import {extractCavernSpiderSpawns, type CavernWorldSpawn} from '../src/babylon/world/cavernSpiderSpawns'
import {cavernRandomizationConfig} from '../src/babylon/world/cavernRandomization'
import type {WorldEnvironment} from '../../../server/darkenlight_server/src/db/documents/worldDoc'
import type {WorldArea} from '../../../server/darkenlight_server/src/world/worldAreas'

const size = TERRAIN_ATLAS_REGION_SIZE
type TerrainWorld = {id: number, environment?: WorldEnvironment, areas?: WorldArea[], staticObjects?: string[], trees?: string[],
    buildings?: BuildingDocument[], spawns?: CavernWorldSpawn[]}

function terrainOccupancy(width: number, depth: number, world?: TerrainWorld) {
    const occupied = new Uint8Array(Math.ceil(width * depth / 8))
    const add = (x: number, z: number) => {
        if (Number.isInteger(x) && Number.isInteger(z) && x >= 0 && z >= 0 && x < width && z < depth) {
            setSlopeOccupied(occupied, x * depth + z)
        }
    }
    const addStatic = (x: number, z: number, type: number, metadata?: StaticObjectMetadata) => {
        if (!StaticObject.isSavedType(type)) return
        // Campfires use the same footprint as the base object. They need no simulation during export.
        const object = type === ActiveStaticObjectIds.FIREPLACE_SMALL || type === ActiveStaticObjectIds.FIREPLACE_LARGE
            ? new StaticObject(x, z, type, false, metadata) : StaticObject.create(x, z, type, false, metadata)
        for (let dx = 0; dx < object.getSizeX(); dx++) for (let dz = 0; dz < object.getSizeZ(); dz++) add(x + dx, z + dz)
    }
    for (const row of world?.staticObjects ?? []) {
        const [x, z, type, ...rawMetadata] = row.split(';')
        addStatic(Number(x), Number(z), Number(type), rawMetadata.length ? JSON.parse(rawMetadata.join(';')) : undefined)
    }
    for (const row of world?.trees ?? []) {
        const [x, z] = row.split(';', 2)
        add(Number(x), Number(z))
    }
    for (const document of world?.buildings ?? []) {
        const building = Building.fromDocument(document)
        const sx = building.getWidth(), sz = building.getDepth()
        for (let dx = 0; dx < sx; dx++) for (let dz = 0; dz < sz; dz++) add(building.x + dx, building.z + dz)
        for (const object of document.staticObjects ?? []) {
            const position = building.localTileToWorld(object.x, object.z)
            addStatic(position.x, position.z, object.type, object.metadata)
        }
    }
    return occupied
}

export function compileTerrainRenderData(bytes: Uint8Array, world?: TerrainWorld) {
    const {width, depth, indices, palette} = decodeCompiledMap(bytes)
    const tiles = palette.map(tile => ({
        type: tile.flags & TileFlags.deep || tile.type === 51 ? 50 : tile.type,
        height: tile.height,
        snowed: !!(tile.flags & TileFlags.snow),
        stonePath: !!(tile.flags & TileFlags.stone),
        beigeStonePath: !!(tile.flags & TileFlags.beige),
        deepWater: !!(tile.flags & TileFlags.deep) || tile.type === 51,
        deposit: !!(tile.flags & TileFlags.coal) || tile.ore > 0,
    }))
    const heights = tiles.map(outdoorSurfaceHeight)
    const inMap = (x: number, z: number) => x >= 0 && x < width && z >= 0 && z < depth
    const tileAt = (x: number, z: number) => inMap(x, z) ? tiles[indices[x * depth + z]] : undefined
    const heightAt = (x: number, z: number) => inMap(x, z) ? heights[indices[x * depth + z]] : undefined
    const snowAt = (x: number, z: number) => inMap(x, z) && isSnowRoof(tiles[indices[x * depth + z]])
    const makeWindow = (left: number, top: number, right: number, bottom: number) =>
        Array.from({length: right - left}, (_, dx) =>
            Array.from({length: bottom - top}, (_, dz) => tiles[indices[(left + dx) * depth + top + dz]]))
    const occupied = terrainOccupancy(width, depth, world)
    const columns = Math.ceil(depth / size)
    const records = Array.from({length: Math.ceil(width / size) * columns}, () => [] as number[])
    const chunk = size * 8
    for (let x = 0; x < width; x += chunk) for (let z = 0; z < depth; z += chunk) {
        const left = Math.max(0, x - TERRAIN_SLOPE_BORDER), top = Math.max(0, z - TERRAIN_SLOPE_BORDER)
        const endX = Math.min(width, x + chunk), endZ = Math.min(depth, z + chunk)
        const map = makeWindow(left, top, Math.min(width, endX + TERRAIN_SLOPE_BORDER), Math.min(depth, endZ + TERRAIN_SLOPE_BORDER))
        if (!hasTerrainSlopeSteps(map)) continue
        const field = prepareTerrainSlopeField(map, (tx, tz) => heightAt(left + tx, top + tz), {
            wide: true,
            protect: (tx, tz) => isTerrainSlopeBank(map, tx, tz),
            occupied: (tx, tz) => isSlopeOccupied(occupied, (left + tx) * depth + top + tz),
        }, left, top)
        for (let tx = x; tx < endX; tx++) for (let tz = z; tz < endZ; tz++) {
            const profile = field[tx - left][tz - top]
            if (!profile) continue
            const region = Math.floor(tx / size) * columns + Math.floor(tz / size)
            appendTerrainSlopeRecord(records[region], tx % size * size + tz % size, heightAt(tx, tz)!, profile)
        }
    }
    const slopeBytes = packTerrainSlopes(occupied, records)
    const slopeData = decodeTerrainSlopes(slopeBytes, width, depth)
    const baseBytes = terrainRenderBaseBytes(width, depth)
    const pathRegions = new Map<number, {x: number, z: number}>()
    for (let x = 0; x < width; x++) for (let z = 0; z < depth; z++) {
        const tile = tiles[indices[x * depth + z]]
        if ((!tile.stonePath && !tile.beigeStonePath) || tile.type <= 0 || tile.type >= 50) continue
        const rx = Math.floor(x / size) * size, rz = Math.floor(z / size) * size
        const key = rx * depth + rz
        if (!pathRegions.has(key)) pathRegions.set(key, {x: rx, z: rz})
    }
    const paving: {key: number, stone: PavingStone}[] = []
    for (const {x, z} of pathRegions.values()) {
        const maxX = Math.min(x + size, width) - 1, maxZ = Math.min(z + size, depth) - 1
        const left = Math.max(0, x - 2), top = Math.max(0, z - 2)
        const right = Math.min(maxX + 3, width), bottom = Math.min(maxZ + 3, depth)
        const slopes = slopeData.readField({left, top, right, bottom}, (tx, tz) => heightAt(left + tx, top + tz))
        visitPavingStones(tileAt, heightAt, stone => {
            const tx = Math.round((stone.left + stone.right) / 2), tz = Math.round((stone.front + stone.back) / 2)
            if (tx >= x && tx <= maxX && tz >= z && tz <= maxZ) paving.push({key: tx * depth + tz, stone})
        }, {minX: x, minZ: z, maxX, maxZ}, (tx, tz, dx, dz) => terrainRampAt(slopes, tx - left, tz - top, dx, dz))
    }
    paving.sort((a, b) => a.key - b.key)
    const requiredBytes = bytes.byteLength + baseBytes + paving.length * PAVING_RECORD_BYTES
    const extraBudget = TERRAIN_RENDER_WORLD_BUDGET - requiredBytes
    if (extraBudget < 0) throw new Error(`Terrain and paving need ${requiredBytes} B before transitions`)
    const buffer = createTerrainRenderBuffer(width, depth, extraBudget)
    const result = decodeTerrainRenderData(buffer, width, depth)
    let used = 0
    for (let x = 0; x < width; x++) {
        for (let z = 0; z < depth; z++) {
            const key = x * depth + z
            const tile = tiles[indices[key]]
            if (tile.type <= 0 || heights[indices[key]] === undefined) continue
            result.shapes[key] = terrainRoofShape(x, z, tile, heights[indices[key]]!, heightAt, snowAt)
        }
    }
    const canBlend = (a: typeof tiles[number], b: typeof tiles[number]) => {
        if (Math.abs(a.height - b.height) > TERRAIN_SLOPE_MAX_STEP) return false
        const first = terrainSurface(a), second = terrainSurface(b)
        return hasTerrainTransition(first, second) || hasTerrainTransition(second, first)
    }
    for (let x = 0; x < width; x += size) {
        for (let z = 0; z < depth; z += size) {
            const regionWidth = Math.min(size, width - x)
            const regionDepth = Math.min(size, depth - z)
            const byType = new Map<number, Map<number, number>>()
            for (let dx = 0; dx < regionWidth; dx++) {
                for (let dz = 0; dz < regionDepth; dz++) {
                    const tile = tiles[indices[(x + dx) * depth + z + dz]]
                    const atlasType = terrainSurfaceAtlasType(tile)
                    if (!(atlasType >= 1 && atlasType <= 5 || atlasType === 104) || tile.type === 50
                        || (tile.deposit && (tile.type !== 3 || tile.snowed))) continue
                    let remaining = byType.get(atlasType)
                    if (!remaining) byType.set(atlasType, remaining = new Map())
                    remaining.set(dx * regionDepth + dz, tile.height)
                }
            }
            for (const [type, remaining] of byType) {
                visitTerrainAtlasPlacements(remaining, regionDepth, regionWidth, x, z,
                    type === 1 || type === 4 ? muddyDirtLayout : terrainCoverLayout, type === 3 || type === 104,
                    false, (_, dx, dz, _height, code) => { result.atlas[(x + dx) * depth + z + dz] = code })
            }
            const left = Math.max(0, x - TERRAIN_SLOPE_BORDER), top = Math.max(0, z - TERRAIN_SLOPE_BORDER)
            const right = Math.min(width, x + size + TERRAIN_SLOPE_BORDER), bottom = Math.min(depth, z + size + TERRAIN_SLOPE_BORDER)
            const region = x / size * result.columns + z / size
            let hasContacts = false
            scan: for (let tx = left; tx < right; tx++) {
                for (let tz = top; tz < bottom; tz++) {
                    const index = tx * depth + tz
                    const tile = tiles[indices[index]]
                    if ((tx + 1 < right && canBlend(tile, tiles[indices[index + depth]]))
                        || (tz + 1 < bottom && canBlend(tile, tiles[indices[index + 1]]))) {
                        hasContacts = true
                        break scan
                    }
                }
            }
            if (!hasContacts) continue
            const window = makeWindow(left, top, right, bottom)
            const slopes = slopeData.readField({left, top, right, bottom}, (tx, tz) => heightAt(left + tx, top + tz))
            const field = findTerrainTransitions(window, hasTerrainTransition, true, terrainSurface, (tx, tz, dx, dz) => terrainRampAt(slopes, tx, tz, dx, dz))
            const area = terrainTransitionArea(width, depth, x, z)
            const stride = area.bottom - area.top
            const start = used
            let count = 0
            used++ // One byte for the number of records in the region.
            write: for (let tx = area.left; tx < area.right; tx++) {
                for (let tz = area.top; tz < area.bottom; tz++) {
                    const tile = field[tx - left][tz - top]
                    if (!tile) continue
                    // A snow boundary already stores the full signed runoff distance.
                    const melt = !tile.snowmeltOnly && (tile.coverType === TERRAIN_SNOW_SURFACE
                        || tile.secondary?.coverType === TERRAIN_SNOW_SURFACE) ? undefined : tile.snowmeltField
                    const primaryBytes = TERRAIN_TRANSITION_RECORD_BYTES + (melt ? TERRAIN_SNOWMELT_FIELD_BYTES : 0)
                    const recordBytes = primaryBytes
                        + (tile.secondary ? TERRAIN_SECONDARY_TRANSITION_BYTES : 0)
                    if (used + recordBytes > extraBudget) {
                        result.transitionOffsets[region] = TERRAIN_TRANSITION_FALLBACK
                        break write
                    }
                    result.transitionBytes.setUint8(used, (tx - area.left) * stride + tz - area.top)
                    const packedCover = tile.coverType | (tile.snowmeltOnly ? TERRAIN_TRANSITION_SNOWMELT_FLAG : 0)
                    result.transitionBytes.setUint8(used + 1, packedCover)
                    const packedSubstrate = tile.substrateType | (melt ? TERRAIN_TRANSITION_SNOWMELT_FIELD_FLAG : 0)
                        | (tile.secondary ? TERRAIN_SECONDARY_TRANSITION_FLAG : 0)
                    result.transitionBytes.setUint8(used + 2, packedSubstrate)
                    tile.field.forEach((value, index) => result.transitionBytes.setFloat32(used + 3 + index * 4, value, true))
                    melt?.forEach((value, index) =>
                        result.transitionBytes.setUint8(used + TERRAIN_TRANSITION_RECORD_BYTES + index,
                            Math.round(value * 255 / SNOWMELT_DRY_DISTANCE)))
                    if (tile.secondary) {
                        const offset = used + primaryBytes
                        result.transitionBytes.setUint8(offset, tile.secondary.coverType)
                        result.transitionBytes.setUint8(offset + 1, tile.secondary.substrateType)
                        tile.secondary.field.forEach((value, index) =>
                            result.transitionBytes.setFloat32(offset + 2 + index * 4, value, true))
                    }
                    used += recordBytes
                    count++
                }
            }
            if (!count || result.transitionOffsets[region] === TERRAIN_TRANSITION_FALLBACK) used = start
            else {
                result.transitionOffsets[region] = start + 1
                result.transitionBytes.setUint8(start, count)
            }
        }
    }
    const output = createTerrainRenderBuffer(width, depth, used, paving, slopeBytes)
    const headerBytes = result.shapes.byteOffset
    new Uint8Array(output, headerBytes).set(new Uint8Array(buffer, headerBytes, baseBytes + used - headerBytes))
    return output
}

export function terrainRenderAssets(worldDir: string, buildId: string): Plugin {
    return {
        name: 'world-terrain-render-data',
        apply: 'build',
        generateBundle() {
            const manifest = JSON.parse(readFileSync(resolve(worldDir, 'manifest.json'), 'utf8'))
            const releasePaths = ['world.json', ...Object.values<string>(manifest.terrainMaps), ...Object.values<string>(manifest.navigationMaps)]
            const releaseFiles = Object.fromEntries(releasePaths.map(path => [path, manifest.files[path]]))
            this.emitFile({type: 'asset', fileName: 'world/manifest.json', source: JSON.stringify({...manifest, files: releaseFiles}, null, 2) + '\n'})
            const sources = new Map(releasePaths.map(path => {
                const bytes = readFileSync(resolve(worldDir, path))
                if (createHash('sha256').update(bytes).digest('hex') !== releaseFiles[path]) {
                    this.error(`World asset checksum mismatch: ${path}`)
                }
                this.emitFile({type: 'asset', fileName: `world/${path}`, source: bytes})
                return [path, bytes] as const
            }))
            const {worlds} = JSON.parse(sources.get('world.json')!.toString('utf8')) as {
                worlds: TerrainWorld[]
            }
            const byId = new Map(worlds.map(world => [world.id, world]))
            for (const [worldId, path] of Object.entries<string>(manifest.terrainMaps)) {
                const world = byId.get(Number(worldId))
                const expected = releaseFiles[path]
                const bytes = sources.get(path)!
                if (world?.environment?.type === 'indoor') {
                    const spiderSpawns = extractCavernSpiderSpawns(world.spawns)
                    const randomization = cavernRandomizationConfig(world.environment.cavernRandomization, world.areas)
                    const summary = emitCavernRenderAssets(bytes, world.id, buildId, spiderSpawns, randomization,
                        (fileName, source) => this.emitFile({type: 'asset', fileName, source}))
                    this.info(`World ${worldId} cavern: ${summary}`)
                    continue
                }
                const asset = terrainRenderAssetName(expected, Number(worldId), manifest.contentId)
                let render: ArrayBuffer
                try {
                    render = compileTerrainRenderData(bytes, world)
                } catch (error) {
                    this.error(`World ${worldId}: ${String(error)}`)
                }
                const source = gzipSync(new Uint8Array(render), {level: 9})
                this.emitFile({type: 'asset', fileName: `world/${asset}`, source})
                this.info(`World ${worldId} terrain and render data: ${bytes.byteLength + source.byteLength} B (render asset ${source.byteLength} B)`)
            }
        },
    }
}
