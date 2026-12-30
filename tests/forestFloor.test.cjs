const {test} = require('node:test')
const assert = require('node:assert/strict')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

const world = 'src/babylon/world/'
const dependencies = import('@babylonjs/core').then(core => {
    const deps = {'@babylonjs/core': core, '@/data/myPlayer': {MyPlayer: {worldId: 7}}}
    deps['@/babylon/materials'] = {TerrainEnum1: {TERRAIN_DIRT: {index: 1}, TERRAIN_MUDDY_DIRT: {index: 4}}}
    deps['./foliageManager'] = loadTsWithStubs(world + 'foliageManager.ts', deps)
    deps['./forestSlope'] = loadTsWithStubs(world + 'forestSlope.ts', deps)
    deps['./terrainRoofShape'] = deps['@/babylon/world/terrainRoofShape'] = loadTsWithStubs(world + 'terrainRoofShape.ts', deps)
    deps['./terrainSlopeProfiles'] = deps['@/babylon/world/terrainSlopeProfiles'] = loadTsWithStubs(world + 'terrainSlopeProfiles.ts', deps)
    deps['./trees/treeGroundSurface'] = loadTsWithStubs(world + 'trees/treeGroundSurface.ts', deps)
    return deps
})

const ground = () => Array.from({length: 32}, () => Array.from({length: 24}, () => ({
    type: 4, snowed: true, height: 2, totalHeight: 2,
})))
const tree = {kind: 'needles', x: 16, z: 12, spread: 2.8, radius: 3.2}
const region = {originX: 0, originZ: 0, visible: () => true, canDecorate: () => true, grassSources: [tree]}

test('open soil gets sparse, stable twigs and leaves only on exposed flat ground above low detail', async () => {
    const {scatterForestFloor} = loadTsWithStubs(world + 'forestFloor.ts', await dependencies)
    const map = ground()
    for (let x = 0; x < map.length; x++) for (const tile of map[x]) {
        tile.snowed = false
        tile.type = x < 16 ? 1 : 4
    }
    const collect = (high, low = false, overrides = {}, slopes) => {
        const patches = []
        scatterForestFloor(map, {...region, grassSources: [], recordBed: () => assert.fail('soil litter cleared snow'),
            ...overrides}, high, ({m}, cell) => {
            assert.ok(cell >= 10 && cell <= 13)
            assert.ok(Math.hypot(m[0], m[2]) < 1)
            patches.push([cell, ...m])
        }, slopes, low)
        return patches
    }
    const high = collect(true), medium = collect(false)
    assert.ok(high.length < map.length * map[0].length / 4)
    assert.ok(medium.length > 0 && medium.length < high.length)
    assert.deepEqual(high, collect(true))
    for (const item of medium) assert.ok(high.some(p => p.join() === item.join()))
    assert.deepEqual(collect(false, true), [])
    assert.deepEqual(collect(true, false, {canDecorate: () => false}), [])
    assert.deepEqual(collect(true, false, {}, {sample: () => 2}), [])
    const left = collect(true, false, {visible: x => x < 16})
    const right = collect(true, false, {visible: x => x >= 16})
    assert.ok(left.length && right.length)
    assert.deepEqual([...left, ...right], high)
    for (const [x, row] of map.entries()) for (const tile of row) {
        Object.assign(tile, [{stonePath: true}, {beigeStonePath: true}, {snowed: true}, {type: 2}, {type: 3}][x % 5])
    }
    assert.deepEqual(collect(true), [])
})

test('winter litter stays anchored across region boundaries and scales down to a subset', async () => {
    const {scatterForestFloor} = loadTsWithStubs(world + 'forestFloor.ts', await dependencies)
    const map = ground()
    const collect = (options, high = true) => {
        const items = []
        scatterForestFloor(map.slice(options.originX), options, high, ({m}, cell) => {
            assert.equal(m[15], 1)
            assert.ok(m[13] > 2 && m[13] < 2.02)
            items.push([cell, (m[12] + options.originX).toFixed(4), m[14].toFixed(4), m[0], m[2]])
        })
        return items
    }
    const full = collect(region)
    const left = collect({...region, visible: x => x < 16})
    const right = collect({...region, originX: 8, visible: x => x >= 8})
    assert.ok(left.length && right.length)
    assert.deepEqual([...left, ...right].sort(), full.sort())
    const medium = collect(region, false)
    assert.ok(medium.length && medium.length < full.length)
    assert.ok(full.some(([cell]) => cell >= 14))
    for (const item of medium) {
        assert.ok(item[0] < 14)
        assert.ok(full.some(other => other.join() === item.join()))
    }
})

test('tree beds thin out with distance while loose litter still reaches the outer snow', async () => {
    const {scatterForestFloor} = loadTsWithStubs(world + 'forestFloor.ts', await dependencies)
    const map = ground()
    for (const high of [false, true]) {
        let inner = 0, outer = 0, loose = 0
        for (let x = 6; x <= 25; x++) for (let z = 6; z <= 17; z++) {
            const distance = (px, pz) => Math.hypot(px - x, pz - z) / tree.spread
            scatterForestFloor(map, {...region, grassSources: [{...tree, x, z}],
                recordBed(px, pz, radius) {
                    // Compare the area of snow obscured outside the root bed.
                    const d = distance(px, pz)
                    if (d >= .6) outer += radius ** 2
                    else if (d >= .3) inner += radius ** 2
                },
            }, high, ({m}, cell) => {
                if (cell >= 10 && cell < 14 && distance(m[12], m[14]) >= .6) loose++
            })
        }
        assert.ok(inner > 0 && outer < inner * .5)
        assert.ok(loose > 0)
    }
})

test('close trees keep their root beds but share the space between trunks', async () => {
    const {scatterForestFloor} = loadTsWithStubs(world + 'forestFloor.ts', await dependencies)
    const map = ground()
    const grove = [tree, {...tree, x: 14}, {...tree, z: 14}, {...tree, x: 14, z: 14}]
    const collect = (grassSources, visible = region.visible) => {
        const patches = []
        scatterForestFloor(map, {...region, grassSources, visible}, true, ({m}, cell) => patches.push([m[12], m[14], cell]))
        return patches
    }
    const isolated = grove.flatMap(t => collect([t]))
    const together = collect(grove)
    assert.ok(together.length < isolated.length)
    for (const t of grove) {
        assert.ok(together.some(([x,z,cell]) => cell < 4 && Math.hypot(x - t.x, z - t.z) < .35))
    }
    const left = collect(grove, x => x < 15)
    const right = collect(grove.slice().reverse(), x => x >= 15)
    assert.deepEqual([...left, ...right].sort(), together.sort())
})

test('axe, plain and harvested stumps keep their bark bed even at low detail', async () => {
    const grid = objects => ({forEachInBounds: (x, z, right, bottom, visit) => objects.forEach(visit)})
    const deps = await dependencies
    const {getGrassSources} = loadTsWithStubs(world + 'grassPlacement.ts', {
        ...deps,
        './treeManager': {TreeManager: {isStump: () => true, collisionGrid: grid([{position: {x: 22, z: 12}}])}},
        './statics/staticsManager': {StaticsManager: {collisionGrid: grid([
            {type: 307, renderPosition: {x: 6, z: 12}}, {type: 311, renderPosition: {x: 13, z: 12}},
        ])}},
    })
    const {scatterForestFloor} = loadTsWithStubs(world + 'forestFloor.ts', deps)
    const grassSources = [...getGrassSources(0, 0, 30, 22), tree]
    const map = ground()
    map[6][12].snowed = false
    const beds = []
    scatterForestFloor(map, {...region, grassSources}, false, ({m}, cell) => {
        assert.ok(cell === 8 || cell === 9)
        beds.push(Math.round(m[12]))
    }, undefined, true)
    assert.deepEqual(beds, [6, 13, 22])
})

test('shrub litter varies by location and keeps the same roots at medium detail', async () => {
    const {scatterForestFloor} = loadTsWithStubs(world + 'forestFloor.ts', await dependencies)
    const map = ground()
    const counts = new Set(), beds = new Set()
    for (let x = 4; x < 28; x++) {
        const shrub = {kind: 'shrub', x, z: 12, spread: 1.06, radius: 2.05, olive: true}
        const collect = high => {
            const patches = []
            scatterForestFloor(map, {...region, grassSources: [shrub]}, high, ({m}, cell) => patches.push([cell, ...m]))
            return patches
        }
        const full = collect(true), medium = collect(false)
        assert.deepEqual(medium[0], full[0])
        assert.ok(full.length >= 1 && full.length <= 4)
        counts.add(full.length)
        beds.add(full[0][0])
    }
    assert.ok(counts.has(1) && counts.size >= 3)
    assert.ok(beds.has(7) && beds.size > 1)
})

test('litter clips to supported tiles beside paving, buildings and fire exclusions', async () => {
    const {scatterForestFloor} = loadTsWithStubs(world + 'forestFloor.ts', await dependencies)
    const map = ground()
    const blocked = () => assert.fail('unexpected ground overlay')
    scatterForestFloor(map, {...region, canDecorate: () => false}, true, blocked)
    scatterForestFloor(map, {...region, grassSources: [tree, {kind: 'fire', x: 16, z: 12, radius: 3}]}, true, blocked)
    for (let x = 17; x < map.length; x++) for (const tile of map[x]) tile.stonePath = true
    let count = 0
    const clipped = scatterForestFloor(map, region, true, ({m}, cell) => {
        const radius = cell >= 14 ? 0 : .5 * (Math.abs(m[0]) + Math.abs(m[2]))
        assert.ok(m[12] + radius < 16.5)
        count++
    })
    assert.ok(count > 0)
    assert.ok(clipped.matrices.length)
    clipped.matrices.forEach(({m}, i) => assert.ok(m[12] + clipped.attributes[0].values[4*i+1] <= 16.50001))
    map[16][12].type = 50
    scatterForestFloor(map, region, true, blocked)
})

test('a tree on a ramp keeps its litter on both sides and ferns root on the sampled surface', async () => {
    const deps = await dependencies
    const {scatterForestFloor} = loadTsWithStubs(world + 'forestFloor.ts', deps)
    const {createTerrainPreviewSlopes} = loadTsWithStubs('src/adminUtils/terrainPreviewSlopes.ts', deps)
    const map = ground()
    for (let x = 16; x < map.length; x++) for (const tile of map[x]) tile.totalHeight = tile.height = 3
    for (const detail of [3, 4]) {
        const slopes = createTerrainPreviewSlopes(map, (x,z) => map[x]?.[z]?.height,
            {detail, wide: true, protect: () => false}, 0, 0)
        const strips = scatterForestFloor(map, region, true, ({m}, cell) => {
            if (cell < 14) return
            const y = slopes.sample(m[12], m[14]) ?? map[Math.round(m[12])][Math.round(m[14])].height
            assert.ok(m[13] > y && m[13] < y + .02)
        }, slopes)
        const [span, rows, left, right, ends] = strips.attributes.map(a => a.values)
        const sides = new Set()
        strips.matrices.forEach(({m}, i) => {
            const start = 4*i
            for (const side of [0, 1]) for (let j = 0; j <= 4; j++) {
                const swap = span[start + 3]
                const u = span[start + side], v = span[start + 2] + (j === 4 ? 1 : rows[start + j])
                const x = m[12] + (swap ? v : u)
                const z = m[14] + (swap ? u : v)
                const h = m[13] + (j === 4 ? ends[start + side] : (side ? right : left)[start + j])
                const y = slopes.sample(x, z) ?? map[Math.round(x)][Math.round(z)].height
                assert.ok(Math.abs(h - y - .011) < .00001)
                sides.add(x < 15.5)
            }
        })
        assert.equal(sides.size, 2)
    }
})

test('snow suppresses clumps at the trunk and keeps the seed heads short', async () => {
    const {createGrassGrowth} = loadTsWithStubs(world + 'grassPlacement.ts', await dependencies)
    const map = ground()
    const growth = sources => createGrassGrowth(map, 0, 0, sources, () => false)
    const winter = growth([tree])
    assert.ok(winter.atTile(16, 12) < growth([]).atTile(16, 12))
    assert.equal(winter.scaleAt(16, 12, 16, 12), 1)
    map[16][12].snowed = false
    assert.ok(growth([tree]).atTile(16, 12) > growth([]).atTile(16, 12))
})
