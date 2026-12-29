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
    'cavernRandomization', 'rockyCavernSurface', 'cavernChunkBaker', 'cavernSceneryLayout']) {
    deps['./' + name] = load('src/babylon/world/' + name + '.ts', deps)
}

const {cavernSceneryLayout} = deps['./cavernSceneryLayout']
const origin = {x: 416, z: 128}

function pond(biomeAt) {
    const {prepareCavernChunks} = deps['./cavernChunkBaker']
    const {getCavernWaterLayout} = deps['./cavernWaterLayout']
    const tiles = Array.from({length: 32}, (_, x) => Array.from({length: 32}, (_, z) =>
        x < 3 || x > 28 || z < 3 || z > 28 ? 'VOID' : x > 7 && x < 23 && z > 7 && z < 23 ? 'WATER' : 10))
    const {levelAt} = getCavernWaterLayout(32, 32, (x, z) => tiles[x]?.[z])
    const water = (x, z) => levelAt(x - origin.x, z - origin.z)
    const biomes = tiles.map((col, x) => col.map((_, z) => biomeAt(x, z)))
    const typeAt = (x, z) => {
        const u = x - origin.x, v = z - origin.z
        const tile = tiles[u]?.[v]
        if (tile === undefined) return -1
        if (tile === 'WATER') return terrain.CAVERN_WATER
        return terrain.cavernTerrainRows[biomes[u][v]][tile === 'VOID' ? 'wall' : 'floor'].id
    }
    const bake = prepareCavernChunks({tiles, biomes, seed: 112873})
    return detail => ({
        chunk: bake(detail, {x: 0, z: 0}),
        layout: (chunk, level = water) => cavernSceneryLayout(chunk, origin, 2, detail, typeAt, level),
    })
}

test('LOW skips all scenery before sampling terrain or water', () => {
    const unexpected = () => assert.fail('Unexpected scenery sampling on LOW')
    assert.deepEqual(cavernSceneryLayout({}, origin, 2, 'LOW', unexpected, unexpected), [])
})

for (const [biome, row] of terrain.cavernTerrainRows.entries()) {
    test(row.name + ' scenery follows sculpted banks on MEDIUM and HIGH', () => {
        const prepare = pond(() => biome)
        const shapes = biome === 2 ? ['fern', 'shelf', 'floe', 'icicle'] : ['shrub', 'shelf', 'duckweed']
        for (const detail of ['MEDIUM', 'HIGH']) {
            const {chunk, layout} = prepare(detail)
            const sites = layout(chunk)
            assert.deepEqual(sites, layout(chunk))
            if (detail === 'HIGH') assert.ok(sites.some(s => s.motion && Math.hypot(s.motion[0], s.motion[1]) > 0.02))
            assert.deepEqual(new Set(sites.map(s => s.shape)), new Set(shapes))
            assert.deepEqual(layout(chunk, () => undefined), sites.filter(s => ['shelf', 'fern', 'shrub'].includes(s.shape)))
            for (const site of sites) {
                assert.equal(site.biome, biome)
                if (site.shape !== 'icicle') assert.equal(site.bank, undefined)
                const x = site.x - origin.x, z = site.z - origin.z
                const floor = deps['./cavernChunks'].sampleCavernGrid(chunk.grid, x, z)
                const floating = site.shape === 'floe' || site.shape === 'duckweed'
                assert.equal(!!site.motion, floating && detail === 'HIGH')
                if (site.motion) {
                    const [dx, dz, tilt] = site.motion
                    assert.ok(tilt > 0 && tilt <= 0.13)
                    assert.ok(Math.hypot(dx, dz) <= 0.055)
                    for (const sign of [-1, 1]) {
                        assert.ok(deps['./cavernChunks'].sampleCavernGrid(chunk.grid, x + sign * dx, z + sign * dz) < 9.5)
                    }
                    const rim = site.depth * (site.shape === 'floe' ? 1 : 1.4)
                    assert.ok(site.y - rim * tilt - 0.002 > 9.5)
                    if (site.shape === 'floe') assert.ok(site.y + rim * tilt + 0.002 < 9.5 + site.height)
                }
                if (floating) {
                    assert.ok(floor < 9.5 && site.y > 9.5 && site.y < (site.shape === 'floe' ? 9.54 : 9.52))
                    assert.ok(Math.max(Math.abs(x - 15), Math.abs(z - 15)) > 6)
                } else if (site.shape === 'fern' || site.shape === 'shrub') {
                    assert.ok(Math.abs(site.y + 0.025 - floor) < 0.001)
                    assert.ok(site.threshold >= 1 && site.threshold <= 10)
                } else {
                    assert.ok(Math.abs(site.y - floor) < 0.15)
                }
            }
            if (biome !== 2) continue
            const bare = layout({...chunk, rock: {...chunk.rock, biomeWeights: new Uint8Array(0)}})
            const placement = ({bank, ...rest}) => rest
            assert.deepEqual(bare.map(placement), sites.map(placement))
            for (const [i, site] of sites.entries()) {
                if (site.shape !== 'icicle') continue
                const [nx, ny, nz, ice] = site.bank
                assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 0.001)
                assert.equal(ice, 1)
                assert.deepEqual(bare[i].bank, [nx, ny, nz, 0])
            }
        }
    })
}

test('opposite banks of one lake use their own biome', () => {
    const {chunk, layout} = pond(x => x < 16 ? 2 : 1)('HIGH')
    const sites = layout(chunk)
    const frozen = sites.filter(s => s.shape === 'icicle' || s.shape === 'floe')
    const green = sites.filter(s => s.shape === 'duckweed')
    assert.ok(frozen.length && frozen.every(s => s.biome === 2 && s.x < origin.x + 16))
    assert.ok(green.length && green.every(s => s.biome === 1 && s.x > origin.x + 15))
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
