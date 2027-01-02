const {test} = require('node:test')
const assert = require('node:assert/strict')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

const world = 'src/babylon/world/'

async function setupDebris() {
    const map = Array.from({length: 50}, (_, x) => Array.from({length: 36}, (_, z) => ({
        height: 1, totalHeight: 1, type: x < 25 ? 4 : 3, snowed: z < 18,
    })))
    const settings = {detailLevel: {level: 3}, isDetalLevelLow: () => settings.detailLevel.level === 1,
        isDetalLevelHigh: () => settings.detailLevel.level === 3}
    const statics = {objectsRevision: {value: 1}, allStatics: []}
    const draws = []
    const deps = {
        '@babylonjs/core': await import('@babylonjs/core'),
        '@/data/myPlayer': {MyPlayer: {worldId: 7}},
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => map}},
        '@/settings/settings': {Settings: settings},
        '@/babylon/scene/lights': {Lights: {indoor: false}},
        '@/babylon/materials': {MaterialEnum1: {TERRAIN_ROCK: {}}, TerrainEnum1: {
            TERRAIN_MUDDY_DIRT: {index: 4}, TERRAIN_GRASS: {index: 1}, TERRAIN_GRASS_WINTER: {index: 5}, TERRAIN_ROCK: {index: 3},
        }},
        '@/babylon/world/worldRenderer': {WorldRenderer: {getSnowSurfaceHeight: (x, z) => map[x][z].snowed ? 1 : undefined}},
        '@/utils/viewport': {ViewportManager: {isPointInVisibleMatrix: () => true}},
        './buildings/buildingManager': {BuildingManager: {hasFloorAtTile: x => x === 1}},
        './treeManager': {TreeManager: {collisionGrid: {revision: 1}, getTreeAt: x => x === 2}},
        './statics/staticsManager': {StaticsManager: statics},
        './baseStaticObject': {BaseStaticObject: class {
            constructor(type, position) {this.position = this.renderPosition = position}
        }},
        '../../terrainManager': {TerrainManager: {}},
        '../../buildings/buildingManager': {BuildingManager: {hasFloorAtTile: () => false}},
        '../../stoneBatch': {...loadTsWithStubs(world + 'stoneBatch.ts'),
            StoneBatch: {addFieldstone: ({m}, shape, finish, distance) => draws.push([finish, shape, ...m, distance])}},
        '../staticVariation': loadTsWithStubs(world + 'statics/staticVariation.ts'),
    }
    for (const name of ['terrainRoofShape', 'trees/treeGroundSurface', 'foliageManager', 'statics/objects/terrainDebris']) {
        deps['./' + name] = loadTsWithStubs(world + name + '.ts', deps)
    }
    const {TerrainDebrisManager: debris} = loadTsWithStubs(world + 'terrainDebrisManager.ts', deps)
    const view = {minX: 0, minZ: 0, maxX: 49, maxZ: 35}
    return {map, deps, debris, view, draws, settings, statics}
}

test('outdoor stones follow the surface, respect occupied tiles and stay stable across detail changes', async () => {
    const {map, deps, debris, view, draws, settings, statics} = await setupDebris()
    let exclusions = new Set()
    const collect = () => {
        draws.length = 0
        debris.prepare(map, view, 1, 0, exclusions)
        debris.render()
        return draws.map(draw => draw.join())
    }
    const high = collect()
    assert.ok(debris.piles.size > 20 && high.length > debris.piles.size)
    assert.ok(debris.footprints.length >= debris.piles.size)
    assert.equal(new Set(draws.map(draw => draw[0])).size, 3)
    for (const [finish, shape, ...matrix] of draws) {
        assert.ok(matrix.every(Number.isFinite) && shape >= 0 && shape < 6)
        const x = Math.round(matrix[12]), z = Math.round(matrix[14])
        assert.ok(x !== 1 && x !== 2 && debris.piles.has(x * 36 + z))
        assert.equal(finish, z < 18 ? 3 : x < 25 ? 2 : 1)
    }
    const [first, second] = debris.piles.keys()
    const footprints = debris.footprints.length
    exclusions = new Set([first])
    assert.ok(collect().length < high.length)
    assert.ok(!debris.piles.has(first) && debris.footprints.length < footprints)
    exclusions = new Set([second])
    collect()
    assert.ok(debris.piles.has(first) && !debris.piles.has(second))
    exclusions = new Set()
    assert.deepEqual(collect(), high)
    settings.detailLevel.level = 1
    const low = collect()
    assert.ok(low.length > 0 && low.length < high.length && low.every(draw => high.includes(draw)))
    settings.detailLevel.level = 3
    assert.deepEqual(collect(), high)
    const blocked = [...debris.piles.keys()].slice(0, 5)
    const tile = i => map[Math.floor(blocked[i] / 36)][blocked[i] % 36]
    tile(0).stonePath = true
    tile(1).deposit = {tier: 0}
    tile(2).height = -1
    tile(3).type = 50
    statics.allStatics.push({position: debris.piles.get(blocked[4]).position, getSizeX: () => 1, getSizeZ: () => 1})
    statics.objectsRevision.value++
    collect()
    for (const key of blocked) assert.ok(!debris.piles.has(key))

    // Both sides of the snow line use the signed contour at each individual fragment.
    const {TerrainDebris} = deps['./statics/objects/terrainDebris']
    const {Vector3} = deps['@babylonjs/core']
    const snowEdges = new Map()
    const region = {snowEdges, litterBeds: []}
    deps['../../terrainManager'].TerrainManager.outdoorTerrain = {getSurfaceRegion: () => region}
    for (const z of [17, 18]) {
        const x = 33, sign = z === 17 ? 1 : -1
        snowEdges.set(x * 36 + z, [0, sign, 0, sign])
        const group = new TerrainDebris(155, new Vector3(x, 1, z))
        draws.length = 0
        group.render()
        assert.equal(draws.length, 8, 'editor piles keep their authored size')
        assert.ok(new Set(draws.map(draw => draw.at(-1))).size > 1)
        for (const [finish, shape, ...matrix] of draws) {
            assert.equal(finish, 3)
            assert.ok(Math.abs(matrix.at(-1) - sign * (matrix[12] - x + .5)) < 1e-5)
        }
        if (z === 17) {
            region.litterBeds.push({x: draws[0][14], z: draws[0][16], radiusSquared: .01})
            draws.length = 0
            group.render()
            assert.equal(draws[0][0], 2)
            assert.ok(draws.some(draw => draw[0] === 3), 'snow remains outside the litter bed')
            region.litterBeds.length = 0
            deps['@/babylon/world/worldRenderer'].WorldRenderer.getSnowSurfaceHeight = () => undefined
            draws.length = 0
            group.render()
            assert.ok(draws.every(draw => draw[0] === 2), 'a masked snowy rock tile uses the moss finish')
        }
    }
})

test('loose stones vary in shape, usually stand alone and keep a gap inside the owning tile', async () => {
    const {map, deps, debris, view, draws} = await setupDebris()
    // Sample all suitable tiles while retaining the seeded size, count and geometry.
    const foliage = deps['./foliageManager'].FoliageManager
    const roll = foliage.roll.bind(foliage)
    foliage.roll = (x, z, salt) => salt === 401 ? 0 : roll(x, z, salt)
    debris.prepare(map, view, 1, null, new Set())
    debris.render()
    const groups = new Map(), shapes = new Set()
    for (const [, shape, ...m] of draws) {
        const x = m[12], z = m[14], tx = Math.round(x), tz = Math.round(z)
        const key = tx * map[0].length + tz
        assert.ok(debris.piles.has(key))
        assert.ok(Math.abs(x - tx) + (Math.abs(m[0]) + Math.abs(m[8])) / 2 < .5)
        assert.ok(Math.abs(z - tz) + (Math.abs(m[2]) + Math.abs(m[10])) / 2 < .5)
        const radius = Math.hypot(m[0], m[2]) / 2
        const group = groups.get(key) ?? []
        for (const other of group) assert.ok(Math.hypot(x - other.x, z - other.z) > radius + other.radius + .029)
        group.push({x, z, radius})
        groups.set(key, group)
        shapes.add(shape)
    }
    const sites = [...groups.values()]
    assert.equal(shapes.size, 6)
    assert.ok(sites.filter(group => group.length === 1).length > .65 * sites.length)
    assert.ok(sites.filter(group => group.length === 2).length > .12 * sites.length)
    assert.ok(sites.filter(group => group.length >= 3).length < .1 * sites.length)
    assert.ok(sites.some(group => group.length === 1 && group[0].radius > .3))
})

test('rubble gathers below a ledge, leaving the upper lip and projecting corners clear', async () => {
    const {map, deps, debris, view} = await setupDebris()
    const foliage = deps['./foliageManager'].FoliageManager
    foliage.roll = () => .15
    foliage.patchDensity = () => 1
    for (const row of map) for (let z = 18; z < row.length; z++) row[z].height = row[z].totalHeight = 4
    const key = (x, z) => x * map[0].length + z
    const exclusions = new Set([key(10, 17)])
    debris.prepare(map, view, 1, null, exclusions)
    assert.ok(debris.piles.has(key(9, 17)) && debris.piles.has(key(9, 16)))
    assert.ok(!debris.piles.has(key(10, 17)))
    for (const {position} of debris.piles.values()) assert.ok([16, 17].includes(position.z))

    foliage.roll = () => .01
    map[11][20].height = map[11][20].totalHeight = 1
    debris.prepare(map, view, 2, null, exclusions)
    assert.ok(!debris.piles.has(key(9, 18)))
    assert.ok(!debris.piles.has(key(10, 19)), 'the only lower neighbour is diagonal')
    assert.ok(debris.piles.has(key(9, 19)))
})

test('steep faces and unsupported crests reject both stones and shadows when the surface changes', async () => {
    const {map, deps, debris, draws} = await setupDebris()
    const view = {minX: 30, maxX: 30, minZ: 20, maxZ: 20}
    const exclusions = new Set()
    deps['./foliageManager'].FoliageManager.roll = (x, z, salt) => salt === 403 ? .99 : .001
    const region = {left: 24, top: 16}
    deps['../../terrainManager'].TerrainManager.outdoorTerrain = {getSurfaceRegion: () => region}
    const place = (sample, revision) => {
        region.slopes = {sample}
        draws.length = 0
        debris.prepare(map, view, 1, null, exclusions, revision)
        debris.render()
    }
    place((x, z) => 1 + .2 * (x - 6) - .1 * (z - 4), 1)
    assert.equal(draws.length, 4)
    assert.ok(debris.footprints.length)
    for (const [finish, shape, ...m] of draws) {
        assert.ok(Math.abs(m[1] - (.2 * m[0] - .1 * m[2])) < 1e-6)
        assert.ok(Math.abs(m[9] - (.2 * m[8] - .1 * m[10])) < 1e-6)
    }
    const x0 = draws[0][14] - region.left
    place(x => 1 - 2 * Math.abs(x - x0), 2)
    assert.equal(draws.length, 0)
    assert.equal(debris.footprints.length, 0)
    place((x, z) => 1 + .5 * (x - 6) + .5 * (z - 4), 3)
    assert.equal(draws.length, 0)
    assert.equal(debris.footprints.length, 0)
    place(() => undefined, 4)
    assert.equal(draws.length, 4)
    assert.ok(debris.footprints.length)
})
