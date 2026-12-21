const test = require('node:test')
const assert = require('node:assert/strict')
const {join} = require('node:path')
const server = join(__dirname, '../../../server/darkenlight_server')
require(join(server, 'node_modules/ts-node')).register({project: join(server, 'tsconfig.json'), transpileOnly: true})
const {layoutBag, fitsBag, bagColumns, bagMinRows} = require('../src/gui/bagLayout.ts')

const shield = {id: 20, slotInfo: {slot: 'L_HAND'}}
const sword = {id: 10, cbType: 'W', isTwoHanded: () => false}
const staff = {id: 30, cbType: 'W', isTwoHanded: () => true}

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
