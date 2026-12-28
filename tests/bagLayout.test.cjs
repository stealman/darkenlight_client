const test = require('node:test')
const assert = require('node:assert/strict')
const {join} = require('node:path')
const server = join(__dirname, '../../../server/darkenlight_server')
require(join(server, 'node_modules/ts-node')).register({project: join(server, 'tsconfig.json'), transpileOnly: true})
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const bag = require(join(server, 'src/character/items/bag'))
const layout = loadTsWithStubs('src/gui/bagLayout.ts', {'@game/character/items/bag': bag})
const {layoutBag, layoutInventory, fitsBag, bagColumns, bagMinRows, bagRows, transferGrid, layoutTransfer} = layout

const shield = {id: 20, slotInfo: {slot: 'L_HAND'}}
const sword = {id: 10, cbType: 'W', isTwoHanded: () => false}
const staff = {id: 30, cbType: 'W', isTwoHanded: () => true}

test('automatic pickup counts equipment cells and room across matching stacks', () => {
    const {InventoryManager: inventory} = loadTsWithStubs('src/data/inventoryManager.ts', {
        '@game/character/items/bag': bag,
        '@game/character/items/itemContainer': require(join(server, 'src/character/items/itemContainer')),
        '@/gui/bagLayout': layout,
    })
    const stack = qty => ({cbType: 'R', cbId: 401, atts: {qty}})
    inventory.inventory = [...Array(11).fill(staff), ...Array(6).fill({}), stack(998), stack(997)]
    assert.equal(inventory.canAutoPickUpResource(stack(4)), false)
    assert.equal(inventory.canAutoPickUpResource(stack(3)), true)
    inventory.inventory.shift()
    assert.equal(inventory.canAutoPickUpResource(stack(4)), true)
})

test('the backpack repacks fragmented positions and keeps all 96 cells within eight rows', () => {
    const items = [staff, sword, shield, ...Array.from({length: 81}, (_, i) => ({id: 100 + i}))]
    const saved = Object.fromEntries(items.slice(3).map(({id}, i) => [id, {x: i % 12, y: Math.floor(i / 12)}]))
    const tiles = layoutInventory(items, saved)
    assert.equal(bagRows(tiles), 8)
    assert.ok(tiles.every(tile => fitsBag(tiles, tile)))
    assert.equal(tiles.reduce((sum, tile) => sum + tile.w * tile.h, 0), 96)
    const legacy = layoutInventory([...items, {id: 200}], saved)
    assert.ok(bagRows(legacy) > 8 && legacy.every(tile => fitsBag(legacy, tile)))
})

test('A transfer grid fits whole items, including gaps between larger pieces', () => {
    const {columns, rows} = transferGrid(200, 200)
    assert.deepEqual([columns, rows], [4, 4])
    const packed = [staff, sword]
    const height = items => bagRows(layoutBag(items, {}, columns))
    assert.equal(height(packed), rows)
    assert.equal(height([...packed, {id: 1}]), rows)
    assert.ok(height([...packed, {...shield, id: 2}]) > rows)
    assert.equal(height([]), 0)
    assert.throws(() => layoutBag([staff], {}, 1), RangeError)
})

test('Storage can grow past the viewport without losing item indices or overlapping cells', () => {
    const items = Array.from({length: 100}, (_, id) => ({...[sword, staff, shield, {}][id % 4], id}))
    for (const [w, h] of [[120, 420], [280, 110], [411, 470]]) {
        const {columns, visibleRows, rows, tiles} = layoutTransfer(items, w, h, false)
        assert.ok(rows > visibleRows)
        assert.deepEqual(tiles.map(tile => tile.id), items.map(item => item.id))
        assert.ok(tiles.every(tile => tile.x + tile.w <= columns && fitsBag(tiles, tile)))
    }
})

test('Only the sale selection reflows to keep all items visible after resize', () => {
    const items = Array.from({length: 8}, (_, id) => ({...staff, id}))
    const sale = layoutTransfer(items, 246, 145, true)
    const storage = layoutTransfer(items, 246, 145, false)
    assert.ok(sale.columns > storage.columns)
    assert.equal(sale.visibleRows, sale.rows)
    assert.ok(storage.visibleRows < storage.rows)
    assert.deepEqual(sale.tiles.map(tile => tile.id), items.map(item => item.id))
    assert.ok(sale.tiles.every(tile => tile.y + tile.h <= sale.visibleRows && tile.x + tile.w <= sale.columns))
})

test('bows, pickaxes and great axes keep their position and free the fourth row', () => {
    for (const weapon of [{weaponCategory: 'BOW'}, {weaponTags: ['PICKAXE']}, {weaponTags: ['GREAT_AXE']}]) {
        const tiles = layoutInventory([{...staff, ...weapon, id: 40}, shield], {40: {x: 4, y: 1}, 20: {x: 4, y: 4}})
        assert.deepEqual(tiles[0], {id: 40, x: 4, y: 1, w: 2, h: 3})
        assert.deepEqual(tiles[1], {id: 20, x: 4, y: 4, w: 2, h: 2})
    }
    assert.deepEqual(layout.dimensions({...staff, weaponTags: ['LARGE_BATTLE_AXE']}), {w: 2, h: 4})
})

test('Placement preserves item indices and reserves existing positions first', () => {
    const tiles = layoutBag([sword, shield, staff], {20: {x: 0, y: 0}})
    assert.deepEqual(tiles.map(t => [t.id, t.w, t.h]), [[10, 1, 3], [20, 2, 2], [30, 2, 4]])
    assert.deepEqual(tiles[1], {id: 20, x: 0, y: 0, w: 2, h: 2})
    assert.equal(fitsBag(tiles, {...tiles[0], x: 1, y: 1}), false)
    assert.equal(fitsBag(tiles, {...tiles[0], x: bagColumns, y: 0}), false)
    assert.equal(fitsBag(tiles, {...tiles[0], x: 7, y: 1}), true)
    const saved = Object.fromEntries(tiles.map(t => [t.id, t]))
    assert.deepEqual(layoutBag([staff, shield, sword], saved), tiles.reverse())
})

test('Oversize saves and bad preferences never hide or overlap items', () => {
    const items = Array.from({length: 500}, (_, id) => ({...([staff, shield, sword, {}][id % 4]), id}))
    const tiles = layoutBag(items, {0: {x: -1, y: 1}, 1: {x: 0, y: 0}, 2: {x: 0, y: 0}, 3: {x: 1, y: 0.5}, 4: {x: 0, y: 1e9}})
    assert.equal(tiles.length, items.length)
    assert.ok(tiles.some(tile => tile.y >= bagMinRows))
    assert.ok(tiles.every(tile => tile.y < 500 && fitsBag(tiles, tile)))
})
