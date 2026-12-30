const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {test} = require('node:test')
const ts = require('typescript')

function loadModule(path, dependencies = {}) {
    const source = readFileSync(join(__dirname, '../src', path), 'utf8')
    const {outputText} = ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    })
    const exports = {}
    new Function('exports', 'require', outputText)(exports, name => dependencies[name] ?? {})
    return exports
}

async function loadWaterBed() {
    const babylon = await import('@babylonjs/core')
    return loadModule('babylon/world/terrainWaterBed.ts', {'@babylonjs/core': babylon})
}

test('outdoor lilies leave gaps, keep their shoreline sites across views and thin out on low', async () => {
    const deps = {'@babylonjs/core': await import('@babylonjs/core'), '@/data/myPlayer': {MyPlayer: {worldId: 1}}}
    deps['./foliageManager'] = loadModule('babylon/world/foliageManager.ts', deps)
    deps['./terrainRoofShape'] = loadModule('babylon/world/terrainRoofShape.ts')
    const {lilyLayout} = loadModule('babylon/world/waterLilies.ts', deps)
    const view = {minX: 0, maxX: 95, minZ: 0, maxZ: 10}
    const map = Array.from({length: 96}, () => Array.from({length: 11}, (_, z) =>
        ({type: z < 2 ? 4 : 50, height: 6})))
    const layout = (bounds, low = false) => lilyLayout(map, bounds, null, low).map(pad => [...pad.m])
    const pads = layout(view)
    const low = layout(view, true)
    assert.ok(low.length > 0 && low.length < pads.length)
    for (const pad of low) assert.ok(pads.some(other => other.join() === pad.join()))
    assert.deepEqual([...layout({...view, maxX: 47}), ...layout({...view, minX: 48})], pads)
    assert.deepEqual(layout({...view, minZ: 4}), [])
    for (const pad of pads) {
        assert.ok(pad[13] > 6 && pad[13] < 6.04)
        assert.ok(pad[14] > 1.5 && pad[14] < 3.5)
    }
    const sites = []
    for (let x = 0; x < map.length; x++) {
        const group = layout({...view, minX: x, maxX: x})
        if (!group.length) continue
        assert.ok(group.length >= 3)
        if (sites.length) assert.ok(x - sites.at(-1) >= 3)
        sites.push(x)
    }
    assert.ok(sites.length > 2 && sites.length < 24)

    // The sea also covers ordinary terrain below its waterline.
    for (const row of map) for (const tile of row.slice(2)) Object.assign(tile, {type: 4, height: 5})
    assert.deepEqual(layout(view), [])
    const coastal = lilyLayout(map, view, 5.75, false, (x, z) => z < 2.4 ? 5.76 : 5)
    assert.ok(coastal.length > 0)
    for (const {m} of coastal) {
        assert.ok(m[13] > 5.75 && m[13] < 5.79)
        assert.ok(m[14] > 2.4)
    }
    assert.deepEqual(lilyLayout(map, view, 5.75, false, () => 5.75), [])
    for (const row of map) row[1].stonePath = true
    assert.deepEqual(lilyLayout(map, view, 5.75, false), [])
})

function vertices(triangles) {
    return [...new Set(triangles.flatMap(triangle => triangle.points))]
}

test('sea movement allows one gentle shore tile, respects bridges and excludes diagonal corners', () => {
    const ground = height => ({type: 1, height, totalHeight: height, walkHeight: height})
    const map = Array.from({length: 6}, () => Array(6).fill(ground(4)))
    map[1][2] = ground(5)
    map[1][4] = ground(6)
    const terrain = {seaWaterLevel: 4.75}
    let bridge = 0
    const none = () => null
    const {Utils} = loadModule('utils/utils.ts', {
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => map}},
        '@/data/myPlayer': {MyPlayer: {}},
        '@/babylon/scene/lights': {Lights: {indoor: false}},
        '@/babylon/world/terrainManager': {TerrainManager: terrain},
        '@/babylon/world/terrainRoofShape': loadModule('babylon/world/terrainRoofShape.ts'),
        '@/babylon/world/statics/staticsManager': {StaticsManager: {
            getWalkableHeightAtTile: (x, z) => x === 3 && z === 2 ? bridge : 0,
            getWalkableHeightAtPoint: () => bridge,
            walkableObjectsByTile: new Map(), getPointInStatic: none}},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {getFloorHeightAtTile: () => 0, getPointInBuilding: none}},
        '@/babylon/world/treeManager': {TreeManager: {getPointInTree: none}},
        '@/babylon/monsters/monsterManager': {MonsterManager: {isPointInMonster: none}},
        '@/babylon/character/characterManager': {CharacterManager: {isPointInCharacter: none}},
        '@/babylon/npc/npcManager': {NpcManager: {isPointInNpc: none}},
        '@game/world/statics/walkableBlock': loadModule('../../../server/darkenlight_server/src/world/statics/walkableBlock.ts'),
    })
    const blocked = (x, z, tx, tz) => !!Utils.isMovementCollision(0.8, {x, z}, {x: tx, z: tz})
    assert.equal(blocked(1, 2, 2, 2), false)
    assert.equal(blocked(2, 2, 1, 2), false)
    assert.equal(blocked(2, 2, 2.45, 2), true, 'the footprint reaches the second row')
    assert.equal(blocked(2, 2, 3, 2), true)
    assert.equal(blocked(2, 2, 2, 3), true)
    assert.equal(blocked(1, 4, 2, 4), true)
    assert.equal(blocked(4, 2, 3, 2), false, 'a previous save on a submerged shelf can return')
    assert.equal(blocked(2.45, 2, 2.4, 2), false, 'the trailing edge can leave deep water')
    map[4][2] = ground(3)
    assert.equal(blocked(3, 2, 4, 2), true, 'an old save cannot descend farther')
    for (let x = 4; x > 1; x -= 0.1) assert.equal(blocked(x, 2, x - 0.1, 2), false)
    bridge = 1
    assert.equal(blocked(2, 2, 3, 2), false)
    terrain.seaWaterLevel = null
    assert.equal(blocked(2, 2, 2, 3), false)
    map[2][3] = {...ground(4), type: 50, deepWater: true}
    assert.equal(blocked(2, 2, 2, 3), true)
})

test('shore slopes descend from below the surface to an unchanged floor', async () => {
    const {createWaterBedSlope: createSlope, sampleWaterBedHeight} = await loadWaterBed()
    const heights = (x, z) => z === 0 ? x === -1 ? 0 : -0.5 : undefined
    const triangles = createSlope(0, 0, -0.5, 0, heights)
    const section = vertices(triangles).filter(point => point.z === 0).sort((a, b) => a.x - b.x)
    assert.equal(section[0].y, 0)
    assert.ok(section[1].y > -0.035)
    assert.ok(section.some(point => point.y > -0.5 && point.y < -0.04))
    assert.ok(section.every((point, index) => index === 0 || point.y <= section[index - 1].y))
    assert.ok(triangles.every(triangle => triangle.normal.y > 0))
    for (const point of section) {
        assert.ok(Math.abs(sampleWaterBedHeight(point.x, point.z, -0.5, 0, heights) - point.y) < 1e-9)
    }
    assert.equal(sampleWaterBedHeight(1, 0, -0.5, 0, heights), -0.5)
    assert.notEqual(sampleWaterBedHeight(0, -0.25, -0.5, 0, x => x < 0 ? 0 : -0.5),
        sampleWaterBedHeight(0, 0.25, -0.5, 0, x => x < 0 ? 0 : -0.5))
    assert.equal(createSlope(0, 0, -0.5, -0.04, () => -0.5), undefined)
})

test('the slope meets the neighboring floor along a mixed-depth shoreline', async () => {
    const {createWaterBedSlope: createSlope} = await loadWaterBed()
    const heights = (x, z) => x < 0 ? 0 : z < 1 ? -0.5 : -1
    const edge = (x, z, floor, ox, oz) => vertices(createSlope(x, z, floor, 0,
        (tx, tz) => heights(tx + ox, tz + oz), ox, oz))
        .filter(point => point.z + oz === 0.5).sort((a, b) => a.x - b.x).map(point => point.y)
    assert.deepEqual(edge(0, 0, -0.5, 0, 0), edge(1, 0, -1, -1, 1))
})

test('characters follow the shallow ramp while collision heights and bridge support stay intact', async () => {
    const bed = await loadWaterBed()
    const roofs = loadModule('babylon/world/terrainRoofShape.ts')
    const walkableBlock = loadModule('../../../server/darkenlight_server/src/world/statics/walkableBlock.ts')
    const land = {type: 1, height: 6, walkHeight: 6, totalHeight: 6}
    const shallow = {type: 50, height: 6, walkHeight: 5.5, totalHeight: 5.9, shallowWater: true}
    const map = [[land], [shallow], [shallow], [shallow]]
    let bridge = 0
    const {Utils} = loadModule('utils/utils.ts', {
        '@/babylon/scene/lights': {Lights: {indoor: false}},
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => map}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {
            getWalkableHeightAtTile: (x, z, dx, dz, reach) =>
                x === 1 && walkableBlock.walkableBlockMarginDepth(1, 1, dx, dz, reach) > 0 ? bridge : 0,
        }},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {getFloorHeightAtTile: () => 0}},
        '@/babylon/world/terrainRoofShape': roofs,
        '@/babylon/world/terrainWaterBed': bed,
        '@game/world/statics/walkableBlock': walkableBlock,
    })
    assert.equal(Utils.calculateCharacterYPos(0.5, 0, 0.8), 6)
    assert.ok(Utils.calculateCharacterYPos(1, 0, 0.8) > 5.8)
    assert.equal(Utils.calculateCharacterYPos(2, 0, 0.8), 5.5)
    assert.equal(Utils.calculateWalkYPos(1, 0, 0.8), 5.5)
    bridge = 0.3
    assert.ok(Math.abs(Utils.calculateCharacterYPos(1, 0, 0.8) - 6.2) < 1e-9)
})
