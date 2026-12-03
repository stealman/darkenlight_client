const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

const cavernTerrain = loadTsWithStubs('../../server/darkenlight_server/src/world/cavernTerrain.ts')
const {rasterizeMinimap, cavernMapColors, outdoorMapColors} = loadTsWithStubs(
    'src/utils/minimapTerrain.ts', {'@game/world/cavernTerrain': cavernTerrain}, ['../babylon/world/terrainRoofShape'])

const tile = (type, height = 16, flags = {}) => ({
    type, height, deepWater: false, snowed: false, stonePath: false, beigeStonePath: false, ...flags,
})
const render = (read, style, x, z, width, depth) => {
    const data = new Uint8ClampedArray(width * depth * 4)
    rasterizeMinimap(read, style, {x, z, width, depth}, data)
    return (worldX, worldZ) => {
        const offset = ((worldX - x) * depth + worldZ - z) * 4
        return [...data.subarray(offset, offset + 4)]
    }
}

test('outdoor minimap keeps the ground materials, shoreline and submerged tiles distinct', () => {
    const read = (x, z) => x === 0 ? [tile(0, 0), tile(1, 4), tile(1, 6), tile(2, 6),
        tile(2, 6, {stonePath: true}), tile(2, 8, {snowed: true})][z] : undefined
    const pixel = render(read, {outdoor: outdoorMapColors, seaLevel: 5}, 0, 0, 2, 6)
    assert.deepEqual(pixel(1, 0), [0, 0, 0, 0], 'unloaded terrain remains transparent even below sea level')
    assert.ok(pixel(0, 1)[2] > pixel(0, 0)[2], 'water lightens at the shore')
    assert.ok(pixel(0, 2)[0] > pixel(0, 2)[1], 'dirt remains warm above sea level')
    assert.ok(pixel(0, 3)[1] > pixel(0, 3)[0], 'grass retains its material color')
    assert.ok(pixel(0, 4)[0] > pixel(0, 3)[0], 'paving stands out from grass')
    assert.ok(pixel(0, 5)[2] > pixel(0, 4)[2], 'snow overrides the ground material')
})

test('cavern walls have a lit outline, walkable floors and dark drops', () => {
    const read = (x, z) => x === 10 ? [tile(0), tile(0), tile(3), tile(52), tile(56), tile(59)][z - 20] : undefined
    const pixel = render(read, {cavern: cavernMapColors}, 10, 20, 1, 6)
    assert.ok(pixel(10, 21)[0] > pixel(10, 20)[0], 'exposed rock is brighter than solid rock')
    assert.ok(pixel(10, 22)[0] > pixel(10, 21)[0], 'the floor is brighter than the wall outline')
    assert.ok(pixel(10, 23)[0] < pixel(10, 20)[0] + 8, 'a drop stays dark beside a floor')
    assert.ok(pixel(10, 24)[2] > pixel(10, 24)[0], 'ice biome retains its blue tint')
    assert.ok(pixel(10, 25)[2] > pixel(10, 25)[0], 'cavern water is blue')
})

test('relief crosses region boundaries and raster Y follows world X', () => {
    const read = (x, z) => tile(2, z >= 32 ? 10 : 7, {snowed: x === 31 && z === 32})
    const style = {outdoor: outdoorMapColors, seaLevel: null}
    const whole = render(read, style, 30, 30, 4, 6)
    const west = render(read, style, 30, 30, 4, 2)
    const east = render(read, style, 30, 32, 4, 4)
    for (let x = 30; x < 34; x++) {
        for (let z = 30; z < 36; z++) assert.deepEqual(whole(x, z), (z < 32 ? west : east)(x, z))
    }
    assert.ok(whole(31, 32)[2] > whole(32, 31)[2] + 80)
    assert.ok(Math.abs(whole(30, 31)[1] - whole(30, 30)[1]) > 15, 'a height step shades neighboring cells')
})
