import type {Item} from '@/data/items/item'

export const bagColumns = 12
export const bagMinRows = 8
export type Position = {x: number, y: number}
export type BagTile = Position & {id: number, w: number, h: number}
export type BagPositions = Record<number, Position>

function dimensions(item: Item) {
    const slot = item.slotInfo?.slot
    if (item.cbType === 'W') {
        const wide = item.isTwoHanded() || item.weaponCategory === 'BOW'
        return {w: wide ? 2 : 1, h: wide ? 4 : 3}
    }
    if (slot === 'BODY' || slot === 'LEGS') return {w: 2, h: 3}
    if (slot === 'L_HAND' || slot === 'HEAD' || slot === 'PAULDRONS') return {w: 2, h: 2}
    return {w: 1, h: 1}
}

function inBounds({x, y}: Position, w: number) {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x + w <= bagColumns && y >= 0
}

export function fitsBag(tiles: BagTile[], tile: BagTile) {
    const {id, x, y, w, h} = tile
    return inBounds(tile, w) &&
        !tiles.some(t => t.id !== id && t.x < x + w && t.x + t.w > x && t.y < y + h && t.y + t.h > y)
}

// Preserve inventory indices for item actions. Reserve existing placements before packing new arrivals.
export function layoutBag(items: readonly Item[], positions: BagPositions): BagTile[] {
    const tiles = items.map(item => ({id: item.id, ...dimensions(item), x: 0, y: 0}))
    const occupied: number[] = []
    const waiting: BagTile[] = []
    function reserve(tile: BagTile, x: number, y: number) {
        const mask = ((1 << tile.w) - 1) << x
        for (let row = y; row < y + tile.h; row++) {
            if (occupied[row] & mask) return false
        }
        for (let row = y; row < y + tile.h; row++) occupied[row] |= mask
        tile.x = x
        tile.y = y
        return true
    }
    for (const tile of tiles) {
        const point = positions[tile.id]
        if (!point || !inBounds(point, tile.w) || point.y >= bagMinRows + 4 * items.length ||
            !reserve(tile, point.x, point.y)) waiting.push(tile)
    }

    // Occupied cells only grow within a pass, so identical shapes can resume their last scan.
    waiting.sort((a, b) => b.h - a.h || b.w - a.w)
    let cell = 0
    let previous: BagTile | undefined
    for (const tile of waiting) {
        if (previous?.w !== tile.w || previous.h !== tile.h) cell = 0
        while (cell % bagColumns + tile.w > bagColumns || !reserve(tile, cell % bagColumns, Math.floor(cell / bagColumns))) cell++
        previous = tile
    }

    return tiles
}

export function bagStyle(tile: BagTile) {
    return {gridArea: [tile.y + 1, tile.x + 1, 'span ' + tile.h, 'span ' + tile.w].join(' / ')}
}
