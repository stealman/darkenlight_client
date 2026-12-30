const {test} = require('node:test')
const assert = require('node:assert/strict')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

const world = 'src/babylon/world/'

test('outdoor stones follow the surface, respect occupied tiles and stay stable across detail changes', async () => {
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
        '../../stoneBatch': {STONE_SHAPE_COUNT: 3, Fieldstone: {snow: 3, moss: 2, bare: 1},
            StoneBatch: {addFieldstone: ({m}, shape, finish, distance) => draws.push([finish, shape, ...m, distance])}},
        '../staticVariation': loadTsWithStubs(world + 'statics/staticVariation.ts'),
    }
    for (const name of ['terrainRoofShape', 'trees/treeGroundSurface', 'foliageManager', 'statics/objects/terrainDebris']) {
        deps['./' + name] = loadTsWithStubs(world + name + '.ts', deps)
    }
    const {TerrainDebrisManager: debris} = loadTsWithStubs(world + 'terrainDebrisManager.ts', deps)
    const view = {minX: 0, minZ: 0, maxX: 49, maxZ: 35}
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
        assert.ok(matrix.every(Number.isFinite) && shape >= 0 && shape < 3)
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
