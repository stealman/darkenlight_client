import type {Item} from '@/data/items/item'
import {bagColumns, bagHeight as bagMinRows, bagSize, packInventory, type BagTile} from '@game/character/items/bag'

export {bagColumns, bagMinRows, type BagTile}
export type Position = {x: number, y: number}
export type BagPositions = Record<number, Position>

export function dimensions(item: Item) {
    if (item.cbType === 'W') return bagSize('weapon', item.isTwoHanded(), item.weaponCategory, item.weaponTags)
    const slot = item.slotInfo?.slot
    return bagSize(slot === 'L_HAND' ? 'shield' : slot === 'PAULDRONS' ? 'arms' : slot?.toLowerCase() ?? '')
}

function inBounds({x, y}: Position, w: number, columns: number) {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x + w <= columns && y >= 0
}

export function fitsBag(tiles: BagTile[], tile: BagTile) {
    const {id, x, y, w, h} = tile
    return inBounds(tile, w, bagColumns) &&
        !tiles.some(t => t.id !== id && t.x < x + w && t.x + t.w > x && t.y < y + h && t.y + t.h > y)
}

// Preserve inventory indices for item actions. Reserve existing placements before packing new arrivals.
export function layoutBag(items: readonly Item[], positions: BagPositions, columns = bagColumns): BagTile[] {
    if (!Number.isInteger(columns) || columns < 2 || columns > bagColumns) throw new RangeError('Invalid bag width')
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
        if (!point || !inBounds(point, tile.w, columns) || point.y >= bagMinRows + 4 * items.length ||
            !reserve(tile, point.x, point.y)) waiting.push(tile)
    }

    // Occupied cells only grow within a pass, so identical shapes can resume their last scan.
    waiting.sort((a, b) => b.h - a.h || b.w - a.w)
    let cell = 0
    let previous: BagTile | undefined
    for (const tile of waiting) {
        if (previous?.w !== tile.w || previous.h !== tile.h) cell = 0
        while (cell % columns + tile.w > columns || !reserve(tile, cell % columns, Math.floor(cell / columns))) cell++
        previous = tile
    }

    return tiles
}

export function bagRows(tiles: readonly BagTile[]) {
    return tiles.reduce((rows, tile) => Math.max(rows, tile.y + tile.h), 0)
}

export function layoutInventory(items: readonly Item[], positions: BagPositions) {
    const tiles = layoutBag(items, positions)
    if (bagRows(tiles) <= bagMinRows) return tiles
    // Keep older oversized saves accessible until their owner frees enough space.
    const compact = tiles.map(tile => ({...tile}))
    return packInventory(compact) ? compact : tiles
}

// A complete two-handed weapon needs four rows even in a short dialog.
export function transferGrid(width: number, height: number) {
    const columns = Math.min(bagColumns, Math.max(4, Math.round(width / 50), Math.ceil(4 * width / height)))
    const rows = Math.max(4, Math.round(height * columns / width))
    return {columns, rows}
}

export function layoutTransfer(items: readonly Item[], width: number, height: number, limited: boolean) {
    const grid = transferGrid(width, height)
    let columns = grid.columns
    let tiles = layoutBag(items, {}, columns)
    let rows = Math.max(grid.rows, bagRows(tiles))
    // After shrinking a full sale dialog, reflow the existing selection instead of hiding items.
    while (limited && rows > grid.rows && columns < bagColumns && width / columns > height / rows) {
        columns++
        tiles = layoutBag(items, {}, columns)
        rows = Math.max(Math.round(height * columns / width), bagRows(tiles))
    }
    return {tiles, columns, rows, visibleRows: limited ? rows : grid.rows}
}

export function bagStyle(tile: BagTile) {
    return {gridArea: [tile.y + 1, tile.x + 1, 'span ' + tile.h, 'span ' + tile.w].join(' / ')}
}
