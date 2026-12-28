const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs: load} = require('./loadTsWithStubs.cjs')

const server = '../../server/darkenlight_server/src/world/'
const terrain = load(server + 'cavernTerrain.ts')
const levels = load(server + 'cavernRandomization.ts')
const deps = {
    '@game/world/cavernTerrain': terrain,
    ['../../../' + server + 'cavernTerrain']: terrain,
    ['../../../' + server + 'cavernRandomization']: levels,
    ['../../../' + server + 'worldAreas']: load(server + 'worldAreas.ts', {'./cavernRandomization': levels}),
}
for (const name of ['cavernChunks', 'cavernWebGeometry', 'cavernDecoration', 'cavernBiomes', 'cavernWaterLayout',
    'cavernRandomization', 'rockyCavernSurface', 'cavernChunkBaker', 'cavernIceLayout']) {
    deps['./' + name] = load('src/babylon/world/' + name + '.ts', deps)
}

test('ice growth follows the sculpted banks in world coordinates, at every detail level', () => {
    const {cavernIceLayout} = deps['./cavernIceLayout']
    const {prepareCavernChunks} = deps['./cavernChunkBaker']
    const {getCavernWaterLayout} = deps['./cavernWaterLayout']
    const origin = {x: 416, z: 128}
    const tiles = Array.from({length: 32}, (_, x) => Array.from({length: 32}, (_, z) =>
        x < 3 || x > 28 || z < 3 || z > 28 ? 'VOID' : x > 7 && x < 23 && z > 7 && z < 23 ? 'WATER' : 10))
    const {levelAt} = getCavernWaterLayout(32, 32, (x, z) => tiles[x]?.[z])
    const water = (x, z) => levelAt(x - origin.x, z - origin.z)
    const typeAt = biome => (x, z) => {
        const tile = tiles[x - origin.x]?.[z - origin.z]
        if (tile === undefined) return -1
        if (tile === 'WATER') return terrain.CAVERN_WATER
        return terrain.cavernTerrainRows[biome][tile === 'VOID' ? 'wall' : 'floor'].id
    }
    const bake = prepareCavernChunks({tiles, biomes: tiles.map(col => col.map(() => 2)), seed: 112873})
    for (const detail of ['LOW', 'MEDIUM', 'HIGH']) {
        const chunk = bake(detail, {x: 0, z: 0})
        const layout = () => cavernIceLayout(chunk, origin, 2, typeAt(2), water)
        const sites = layout()
        assert.deepEqual(sites, layout())
        assert.deepEqual(cavernIceLayout(chunk, origin, 2, typeAt(1), water), [])
        assert.deepEqual(new Set(sites.map(s => s.shape)), new Set(['fern', 'shelf', 'floe', 'icicle']))
        for (const site of sites) {
            const x = site.x - origin.x, z = site.z - origin.z
            const floor = deps['./cavernChunks'].sampleCavernGrid(chunk.grid, x, z)
            if (site.shape === 'floe') {
                assert.ok(floor < 9.5 && site.y > 9.5 && site.y < 9.54)
                assert.ok(Math.max(Math.abs(x - 15), Math.abs(z - 15)) > 6)
            } else if (site.shape === 'fern') {
                assert.ok(Math.abs(site.y + 0.025 - floor) < 0.001)
                assert.ok(site.threshold >= 1 && site.threshold <= 10)
            } else {
                assert.ok(Math.abs(site.y - floor) < 0.15)
            }
        }
        assert.ok(!cavernIceLayout(chunk, origin, 2, typeAt(2), () => undefined)
            .some(s => s.shape === 'floe' || s.shape === 'icicle'))
    }
})

test('plant control inherits area levels, supports zero and does not invalidate baked terrain', () => {
    const {cavernRandomizationConfig, cavernLevelsAt} = deps['./cavernRandomization']
    const area = {id: 3, points: [10,10,20,10,20,20,10,20], cavernRandomization: {frostPlants: 0}}
    const config = cavernRandomizationConfig({frostPlants: 10}, [area])
    assert.equal(cavernLevelsAt(config, 12, 14).frostPlants, 0)
    assert.equal(cavernLevelsAt(config, 21, 14).frostPlants, 10)
    assert.equal(cavernLevelsAt(undefined, 12, 14).frostPlants, 5)
    assert.equal(config.surfaceKey, undefined)
})
