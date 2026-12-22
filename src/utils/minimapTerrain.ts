import { cavernTerrainForType } from '@game/world/cavernTerrain'
import { isSnowRoof, WATER_BLOCK_TYPE, type TerrainColumn } from '../babylon/world/terrainRoofShape'

export type MapColor = readonly [number, number, number]
export type MinimapOutdoorPalette = Record<'dirt' | 'grass' | 'winterGrass' | 'rock' | 'snow' | 'stonePath' | 'beigePath', MapColor>
export type MinimapCavernPalette = ReadonlyArray<{floor: MapColor, wall: MapColor}>
type OutdoorMapStyle = {outdoor: MinimapOutdoorPalette, seaLevel: number | null}
type MapStyle = OutdoorMapStyle | {cavern: MinimapCavernPalette}
type Bounds = {x: number, z: number, width: number, depth: number}
type TileReader = (x: number, z: number) => TerrainColumn | undefined
type Tile = {kind: 'ground' | 'wall' | 'drop' | 'water', color: MapColor, height: number, depth?: number}

export const outdoorMapColors: MinimapOutdoorPalette = {
    dirt: [141, 113, 78],
    grass: [110, 135, 80],
    winterGrass: [151, 145, 98],
    rock: [136, 129, 113],
    snow: [213, 224, 219],
    stonePath: [173, 165, 145],
    beigePath: [189, 166, 123],
}

export const cavernMapColors: MinimapCavernPalette = [
    {floor: [119, 113, 106], wall: [83, 80, 83]},
    {floor: [91, 85, 81], wall: [61, 58, 64]},
    {floor: [141, 183, 197], wall: [85, 118, 142]},
    {floor: [142, 128, 104], wall: [103, 91, 77]},
]

const waterColor: MapColor = [46, 91, 108]
const dropColor: MapColor = [24, 21, 33]
const solidRock: MapColor = [20, 19, 22]
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function outdoorTile(tile: TerrainColumn, {outdoor, seaLevel}: OutdoorMapStyle): Tile | undefined {
    const lake = tile.type === WATER_BLOCK_TYPE
    const sea = seaLevel !== null && (tile.type <= 0 || (lake ? tile.height <= seaLevel : tile.height < seaLevel))
    if (lake || sea) {
        return {
            kind: 'water',
            color: waterColor,
            height: sea ? seaLevel : tile.height,
            depth: sea ? (tile.type <= 0 ? 8 : seaLevel - tile.height) : (tile.deepWater ? 4 : 0.5),
        }
    }
    if (tile.type <= 0) return undefined
    const material = isSnowRoof(tile) ? 'snow'
        : tile.stonePath ? 'stonePath'
        : tile.beigeStonePath ? 'beigePath'
        : tile.type === 2 ? 'grass'
        : tile.type === 5 ? 'winterGrass'
        : tile.type === 3 ? 'rock' : 'dirt'
    return {kind: 'ground', color: outdoor[material], height: tile.height}
}

function cavernTile(tile: TerrainColumn, palette: MinimapCavernPalette): Tile {
    const terrain = cavernTerrainForType(tile.type)
    const colors = palette[terrain?.biome ?? 0]
    switch (terrain?.kind) {
        case 'wall': return {kind: 'wall', color: colors.wall, height: tile.height}
        case 'depths': return {kind: 'drop', color: dropColor, height: tile.height}
        case 'water': return {kind: 'water', color: waterColor, height: tile.height, depth: 2}
        default: return {kind: 'ground', color: colors.floor, height: tile.height}
    }
}

function grainAt(x: number, z: number) {
    const hash = Math.imul(x, 374761393) + Math.imul(z, 668265263)
    return ((Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 24) / 255) - 0.5
}

// Canvas Y follows world X and canvas X follows world Z. A one-tile halo
// keeps relief continuous between regions and bounds the cost of live edits.
export function rasterizeMinimap(readTile: TileReader, style: MapStyle, bounds: Bounds, pixels: Uint8ClampedArray) {
    const {x: startX, z: startZ, width, depth} = bounds
    const stride = depth + 2
    const tiles = Array.from({length: (width + 2) * stride}, (_, i) => {
        const tile = readTile(startX + Math.floor(i / stride) - 1, startZ + i % stride - 1)
        if (!tile) return undefined
        return 'cavern' in style ? cavernTile(tile, style.cavern) : outdoorTile(tile, style)
    })
    const indoor = 'cavern' in style

    for (let x = 0; x < width; x++) {
        for (let z = 0; z < depth; z++) {
            const i = (x + 1) * stride + z + 1
            const tile = tiles[i]
            const offset = (x * depth + z) * 4
            if (!tile) {
                pixels.fill(0, offset, offset + 4)
                continue
            }
            const up = tiles[i - stride], down = tiles[i + stride]
            const left = tiles[i - 1], right = tiles[i + 1]
            const near = [up, down, left, right]
            const grain = grainAt(startX + x, startZ + z)
            let color = tile.color
            let light = grain * 7

            if (tile.kind === 'ground') {
                const h = tile.height
                const floorHeight = (neighbor: Tile | undefined) => neighbor?.kind === 'ground' ? neighbor.height : h
                const du = floorHeight(up) - h, dd = floorHeight(down) - h
                const dl = floorHeight(left) - h, dr = floorHeight(right) - h
                // Light from the top left after the HUD's isometric rotation.
                light += clamp((dl - dr + (dd - du) * 0.5) * 7, -36, 34)
                if (indoor) {
                    if (near.some(neighbor => neighbor?.kind === 'wall')) light -= 23
                    if (near.some(neighbor => neighbor?.kind === 'drop')) light += 15
                } else {
                    const band = Math.floor(h / 5)
                    if (near.some(neighbor => neighbor?.kind === 'ground' && Math.floor(neighbor.height / 5) > band)) light -= 9
                    if (Math.min(du, dd, dl, dr) <= -2) light += 10
                    if (near.some(neighbor => neighbor?.kind === 'water')) light += 8
                }
            } else if (tile.kind === 'wall') {
                const exposed = (neighbor: Tile | undefined) => neighbor && (neighbor.kind === 'ground' || neighbor.kind === 'water')
                if (exposed(up) || exposed(down) || exposed(left) || exposed(right)) {
                    light -= exposed(right) || exposed(down) ? 4 : 24
                } else {
                    color = solidRock
                    light *= 0.35
                }
            } else if (tile.kind === 'water') {
                const shore = near.some(neighbor => neighbor?.kind === 'ground')
                light += shore ? 25 : 8 - Math.min(tile.depth ?? 0, 8) * 3
                if (!shore && (Math.floor((startX + x + grain) / 3) + Math.floor((startZ + z) / 11)) % 6 === 0) light += 4
            } else if (near.some(neighbor => neighbor?.kind === 'ground')) {
                light -= 7
            }

            pixels[offset] = color[0] + light
            pixels[offset + 1] = color[1] + light
            pixels[offset + 2] = color[2] + light
            pixels[offset + 3] = 255
        }
    }
}
