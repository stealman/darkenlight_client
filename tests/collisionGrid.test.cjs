const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join, posix} = require('node:path')
const ts = require('typescript')

function createLoader(core) {
    const cache = new Map()
    const dependencies = {
        '@babylonjs/core': core,
        vue: require('vue'),
        '@/data/myPlayer': {MyPlayer: {worldId: 1}},
        '@/babylon/world/terrainManager': {TerrainManager: {currentCavern: null}},
        '@/babylon/world/worldRenderer': {WorldRenderer: {towerCutouts: null}},
        '../staticSurfacePlanes': {StaticSurfaceAtlas: {fur: new core.Vector2()}},
        '@/settings/settings': {Settings: {isDetalLevelLow: () => false, isDetailLevelMedium: () => false}},
        '@/babylon/world/statics/staticFireBatches': {StaticFireBatches: {clear() {}, flush() {}}},
        '../sunShadowProxyBatch': {StaticSunShadowBoxes: {walls: [], flush() {}}},
        '@/babylon/world/taperedBlockBatch': {
            taperedBlockBatches: [], TaperedBlockBatch: {prefab: null}, TaperedBlocksWithoutSun: {prefab: null},
        },
        '@/babylon/world/staticPrismBatch': {staticShapeBatches: [], StaticPrisms: {prefab: null}},
        '../stoneBatch': {StoneBatch: {clear() {}, flush() {}}},
        '@/babylon/scene/lights': {Lights: new Proxy({}, {get: () => () => {}})},
        '@/babylon/world/masonryBatch': {masonryBatches: [], MasonryWithoutSun: {prefab: null}, MasonryBatch: {prefab: null}},
        '@game/world/treeAppearance': require('../../../server/darkenlight_server/src/world/treeAppearance.ts'),
    }
    const load = (name, extra = '') => {
        if (cache.has(name)) return cache.get(name)
        const path = name.startsWith('@game/') ? '../../../server/darkenlight_server/src/' + name.slice(6) : '../src/' + name.slice(2)
        const source = readFileSync(join(__dirname, path + '.ts'), 'utf8') + extra
        const compiled = ts.transpileModule(source, {
            compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
        }).outputText
        const exports = {}
        cache.set(name, exports)
        new Function('exports', 'require', compiled)(exports, dependency => {
            if (dependencies[dependency]) return dependencies[dependency]
            const id = dependency.startsWith('.') ? posix.join(name, '..', dependency) : dependency
            if (dependencies[id]) return dependencies[id]
            if (id.endsWith('/shrubPrefabs.json')) return {default: require(join(__dirname, '../src/', id.slice(2)))}
            if (id.startsWith('@game/world/')) return load(id)
            const world = id.slice('@/babylon/world/'.length)
            if (id.startsWith('@/babylon/world/') && (
                (name.startsWith('@/babylon/world/buildings/') && world.startsWith('buildings/')) || world.startsWith('statics/objects/')
                || ['collisionGrid', 'statics/lanternFrame', 'statics/staticsCodebook', 'statics/staticVariation', 'statics/staticWoodShape',
                    'statics/woodPileSupport', 'statics/palisadeWoodJoin', 'trees/treeGenerator', 'trees/treeSpecies', 'trees/treeGroundSurface'].includes(world)
            )) return load(id)
            return {}
        })
        return exports
    }
    dependencies['@/babylon/materials'] = load('@/babylon/materials')
    return {load, dependencies}
}

test('thickets follow the terrain and block at most their centre tile', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {load} = createLoader(core)
    const {Shrub} = load('@/babylon/world/statics/objects/shrubs')
    const {createStaticVariation} = load('@/babylon/world/statics/staticVariation')
    for (const type of [161, 181]) {
        const origin = new core.Vector3(5, 2, 7)
        const shrub = new Shrub(type, origin, 0, 0, createStaticVariation(1, origin, type))
        assert.deepEqual(shrub.renderPosition.asArray(), [6, 2, 8])
        for (let x = 5; x <= 7; x++) for (let z = 7; z <= 9; z++) {
            assert.equal(shrub.isObjectInCollision(x, z, .8), type === 181 && x === 6 && z === 8)
        }
        const parts = []
        const slope = x => 2 + (x - 6) * .3
        shrub.appendPlacements(parts, 'HIGH', true, slope)
        assert.equal(parts.length, 14)
        for (let i = 0; i < parts.length; i += 2) {
            const {position, shrubMotion, id} = parts[i]
            assert.equal(position.y, slope(position.x))
            assert.equal(shrubMotion, type === 181 && i === 0 ? 'impact' : 'pass')
            assert.equal(parts[i + 1].position, position)
            assert.equal(parts[i + 1].id, id)
        }
    }
})

test('grid matches full scans across boundaries and large multi-cell objects, without duplicate tests', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {load} = createLoader(core)
    const {CollisionGrid} = load('@/babylon/world/collisionGrid')
    const grid = new CollisionGrid()
    let seed = 107
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
    const objects = Array.from({length: 1000}, () => {
        const minX = random() * 200 - 100, minZ = random() * 200 - 100
        return {minX, minZ, maxX: minX + random() * 20, maxZ: minZ + random() * 20}
    })
    for (const obj of objects) grid.add(obj, obj.minX, obj.minZ, obj.maxX, obj.maxZ)
    for (let i = 0; i < 12000; i++) {
        const x = i < 100 ? (i - 50) * 4 : random() * 250 - 125
        const z = i < 100 ? 0 : random() * 250 - 125
        const size = [.4, .8, 1, 2, 9][i % 5]
        const collides = obj => x - size / 2 < obj.maxX && x + size / 2 > obj.minX
            && z - size / 2 < obj.maxZ && z + size / 2 > obj.minZ
        const tested = new Set()
        assert.equal(grid.findFirst(x, z, size, obj => {
            assert.equal(tested.has(obj), false)
            tested.add(obj)
            return collides(obj)
        }), objects.find(collides) ?? null)
    }
    for (const obj of objects) grid.remove(obj)
    assert.equal(grid.findFirst(0, 0, 1000, () => true), null)
    assert.equal(grid.cells.size, 0)
    const obj = objects[0]
    grid.add(obj, 0, 0, 1, 1)
    grid.clear()
    grid.add(obj, -1, -1, 1, 1)
    assert.equal(grid.findFirst(0, 0, .8, () => true), obj)
})

test('compact ruin walls align their contact shadow and collision with the rotated stonework', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {load} = createLoader(core)
    const {RuinObject} = load('@/babylon/world/statics/objects/ruins')
    const {Ruin, COMPACT_RUIN_SCALE} = load('@game/world/statics/ruins')
    const {StaticObjectsCodebook} = load('@/babylon/world/statics/staticsCodebook')
    for (const type of [Ruin.wall, Ruin.window]) for (const facing of ['+X', '-X', '+Z', '-Z']) {
        const wall = Object.assign(Object.create(RuinObject.prototype), {
            type, objectInfo: StaticObjectsCodebook.get(type), status: {facing, compactRuin: true}, position: core.Vector3.Zero(),
        })
        const acrossX = facing.endsWith('X')
        const hit = offset => wall.isObjectInCollision(acrossX ? offset : 1.5, acrossX ? 1.5 : offset, .8)
        const shadow = wall.getContactShadowSize()
        assert.equal(acrossX ? shadow.width : shadow.depth, .83 * COMPACT_RUIN_SCALE)
        assert.equal(acrossX ? shadow.depth : shadow.width, .83 * 4)
        assert.equal(hit(.64), true)
        assert.equal(hit(.68), false)
        assert.equal(hit(-.68), false)
        wall.status.compactRuin = false
        assert.equal(hit(.68), true)
    }
})

test('crypt stairs are open in front and sealed behind both lanes in every rotation', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {load} = createLoader(core)
    const {StoneEntrance} = load('@/babylon/world/statics/objects/walls')
    const {StaticObjectsCodebook} = load('@/babylon/world/statics/staticsCodebook')
    for (const [facing, dx, dz] of [['+Z', 0, 1], ['-Z', 0, -1], ['+X', 1, 0], ['-X', -1, 0]]) {
        const entrance = Object.assign(Object.create(StoneEntrance.prototype), {
            objectInfo: StaticObjectsCodebook.get(281), status: {facing, crypt: true}, position: core.Vector3.Zero(),
        })
        const cx = (entrance.getSizeX() - 1) / 2, cz = (entrance.getSizeZ() - 1) / 2
        const blocked = (side, depth) => entrance.isObjectInCollision(
            cx + dx * depth + dz * side, cz + dz * depth - dx * side, .8)
        for (const side of [-.5, 0, .5]) {
            assert.equal(blocked(side, -.5), false)
            assert.equal(blocked(side, .5), true)
            assert.equal(blocked(side, 1.3), true)
            assert.equal(blocked(side, 1.5), false)
            entrance.status.crypt = false
            assert.equal(blocked(side, .5), false)
            entrance.status.crypt = true
        }
    }
})

test('static manager preserves rotated footprints, connected fences and open dungeon entrances', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {load, dependencies} = createLoader(core)
    dependencies['@/babylon/world/statics/staticFireParticleManager'] = {StaticFireParticleManager: {flush() {}}}
    const {StaticsManager: manager} = load('@/babylon/world/statics/staticsManager')
    manager.getBaseHeight = () => 0
    manager.resolveStackedStaticPositions = () => {}
    manager.renderObjects = () => {}
    const {StoneEntrance, PalisadeWall2} = load('@/babylon/world/statics/objects/walls')
    const {CampFence} = load('@/babylon/world/statics/objects/campObjects')
    // Bypass portal lighting construction; exercise its real footprint and exact collision method.
    const {StaticObjectsCodebook} = load('@/babylon/world/statics/staticsCodebook')
    for (const facing of ['+Z', '-Z', '+X', '-X']) {
        const entrance = Object.create(StoneEntrance.prototype)
        Object.assign(entrance, {type: 281, objectInfo: StaticObjectsCodebook.get(281),
            status: {facing}, position: new core.Vector3(4, 0, 4), renderPosition: new core.Vector3(4, 0, 4)})
        manager.allStatics.push(entrance)
        manager.collisionGrid.add(entrance, 3.5, 3.5, 4 + entrance.getSizeX() - .5, 4 + entrance.getSizeZ() - .5)
        for (let x = 2; x <= 10; x += .2) for (let z = 2; z <= 10; z += .2) {
            const expected = entrance.isObjectInCollision(x, z, .8)
                ? {x: entrance.renderPosition.x, z: entrance.renderPosition.z} : null
            assert.deepEqual(manager.getPointInStatic(x, z, .8), expected)
        }
        manager.allStatics.length = 0
        manager.collisionGrid.clear()
    }
    for (const [tp, x, z, meta] of [[201, -4, -4], [101, 0, 0], [121, 4, 4],
        [161, 0, 10], [181, 6, 14],
        [203, 7, 7, {orientation: 'X'}], [207, 8, 8, {orientation: 'Z'}],
        [210, 12, 12, {orientation: 'X'}], [303, 16, 16, {length: 5, facing: '+X'}]]) {
        manager.addObject({tp, x, z, meta})
    }
    for (const obj of manager.allStatics) {
        if (obj instanceof CampFence || obj instanceof PalisadeWall2) obj.setCornerDirections([{x: 1, z: 0}, {x: 0, z: 1}])
    }
    for (let x = -6; x <= 24; x += .23) for (let z = -6; z <= 20; z += .31) {
        for (const size of [.4, .8, 1.2]) {
            const expected = manager.allStatics.find(obj => obj.isObjectInCollision(x, z, size))
            assert.deepEqual(manager.getPointInStatic(x, z, size), expected
                ? {x: expected.renderPosition.x, z: expected.renderPosition.z} : null)
        }
    }
    manager.removeObjectAt(-4, -4, 201)
    assert.equal(manager.getPointInStatic(-4, -4, .8), null)
    manager.clearWorld()
    assert.equal(manager.getPointInStatic(4, 4, .8), null)
    assert.equal(manager.collisionGrid.cells.size, 0)
})

test('bench tile index preserves rounded positions, rotated footprints, overlaps and removal', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {load, dependencies} = createLoader(core)
    dependencies['@/babylon/world/statics/staticFireParticleManager'] = {StaticFireParticleManager: {flush() {}}}
    const {StaticsManager: manager} = load('@/babylon/world/statics/staticsManager')
    manager.getBaseHeight = () => 0
    manager.resolveStackedStaticPositions = () => {}
    manager.renderObjects = () => {}
    for (const [x, z, facing] of [[4, 4, '+Z'], [5, 4, '+X'], [-4, -4, '-X']]) {
        manager.addObject({tp: 301, x, z, meta: {facing}})
    }
    for (let x = -6; x < 9; x += .23) for (let z = -6; z < 9; z += .31) {
        const expected = manager.allStatics.find(bench => Math.round(x) >= bench.position.x
            && Math.round(x) < bench.position.x + bench.getSizeX()
            && Math.round(z) >= bench.position.z && Math.round(z) < bench.position.z + bench.getSizeZ())
        assert.equal(manager.getBenchAtPosition(x, z), expected ?? null)
    }
    const [first, second] = manager.allStatics
    assert.equal(manager.getBenchAtPosition(5, 4), first)
    manager.removeObjectAt(4, 4, 301)
    assert.equal(manager.getBenchAtPosition(4, 4), null)
    assert.equal(manager.getBenchAtPosition(5, 4), second)
    assert.equal(manager.getBenchAtPosition(5, 5), second)
    manager.removeObjectAt(5, 4, 301)
    assert.equal(manager.getBenchAtPosition(5, 5), null)
    manager.clearWorld()
    assert.equal(manager.benchesByTile.size, 0)
    assert.equal(manager.getBenchAtPosition(-4, -4), null)
})

async function treeFixture() {
    const core = await import('@babylonjs/core/index.js')
    const {load, dependencies} = createLoader(core)
    const {Settings: settings} = load('@/settings/settings')
    settings.setDetailLevel('HIGH')
    const batches = []
    let surface, shadowCasting
    const map = Array.from({length: 20}, () => Array.from({length: 20}, () => ({type: 4, height: 0, totalHeight: 0})))
    map[4][4].snowed = true
    dependencies['@/data/worldDataManager'] = {WorldDataManager: {getBlockMap: () => map}}
    const pos = new core.Vector3(4, 0, 4)
    dependencies['@/data/myPlayer'] = {MyPlayer: {worldId: 1, myChar: {pos, getModelHeight: () => 2},
        myModel: {node: {getAbsolutePosition: () => pos}}}}
    dependencies['@/gui/targettingManager'] = {TargetingManager: {}}
    dependencies['@/babylon/world/staticPrismBatch'].StumpBatches = [{prefab: {}}]
    dependencies['@/data/worldAreaManager'] = {WorldAreaManager: {worldId: 1, index: {getChainAt: () => []}}}
    dependencies['@/babylon/scene/renderer'] = {Renderer: {camera: null}}
    dependencies['@/settings/settings'] = {Settings: settings}
    dependencies['@/utils/viewport'] = {ViewportManager: {viewPortInitialized: true,
        minX: -4, minZ: -4, maxX: 5, maxZ: 15,
        isPointInVisibleMatrix: x => x < 10, isPointNearVisibleBounds: () => true}}
    dependencies['@/babylon/scene/lights'] = {Lights: {indoor: false}}
    dependencies['@/babylon/world/worldRenderer'] = {WorldRenderer: {getSnowSurfaceHeight: (x, z) =>
        map[x][z].snowed ? 0 : undefined}}
    dependencies['./collisionGrid'] = load('@/babylon/world/collisionGrid')
    dependencies['./foliageMotion'] = load('@/babylon/world/foliageMotion')
    dependencies['./statics/staticVariation'] = load('@/babylon/world/statics/staticVariation')
    dependencies['./trees/treeSpecies'] = load('@/babylon/world/trees/treeSpecies')
    dependencies['./treeSpecies'] = dependencies['./trees/treeSpecies']
    dependencies['./trees/treeGenerator'] = load('@/babylon/world/trees/treeGenerator')
    dependencies['./trees/treeInstanceTemplates'] = load('@/babylon/world/trees/treeInstanceTemplates')
    dependencies['./trees/treeRevealBounds'] = load('@/babylon/world/trees/treeRevealBounds')
    dependencies['./terrainRoofShape'] = dependencies['../terrainRoofShape'] = load('@/babylon/world/terrainRoofShape')
    dependencies['./trees/treeGroundSurface'] = load('@/babylon/world/trees/treeGroundSurface')
    dependencies['./trees/greyveinThorn'] = {GreyveinThornBatch: {reveal: {}}}
    dependencies['./trees/treeRenderer'] = {TreeRenderer: class {
        setWindCenter() {}
        setRevealTargets() {}
        setSurfaceDetail(detail, features) {surface = {detail, features}}
        setShadowCasting(enabled) {shadowCasting = enabled}
        rebuild(placements) {batches.push(placements.map(tree => [tree.id, tree.detail, tree.shadowOnly === true]))}
    }}
    const {TreeManager: manager} = load('@/babylon/world/treeManager')
    await manager.initialize({onDisposeObservable: {addOnce() {}}}, null)
    return {core, manager, dependencies, map, batches, settings, get surface() {return surface}, get shadowCasting() {return shadowCasting}}
}

test('harvesting preserves the visible crown until it leaves the camera, then draws a stump until regrowth', async () => {
    const {core, manager, dependencies, batches} = await treeFixture()
    const renderer = dependencies['@/babylon/scene/renderer'].Renderer
    const world = dependencies['@/babylon/world/worldRenderer'].WorldRenderer
    const stumps = []
    let requests = 0
    world.requestStreamingRender = () => requests++
    world.addTerrainContactBlock = matrix => stumps.push(matrix.getTranslation())
    const tree = {type: 1, x: 4, z: 4, size: 2}
    const empty = {...tree, depleted: true}
    manager.addTree(tree)
    manager.renderTrees(false)
    const original = manager.visibleTrees[0]
    assert.equal(manager.addTree(empty), false)
    const view = core.Matrix.Translation(-4, -3, -4)
    renderer.camera = {getTransformationMatrix: () => view}
    manager.onFrame()
    assert.equal(requests, 0, 'the crown remains on screen even when the base is outside')
    manager.renderStumps()
    assert.equal(stumps.length, 0)
    view.setTranslationFromFloats(-50, 0, -4)
    manager.onFrame()
    manager.onFrame()
    assert.equal(requests, 1)
    renderer.camera = null
    manager.renderTrees(false)
    manager.renderStumps(() => 2)
    assert.deepEqual(batches.at(-1), [], 'both tree and shadow disappear')
    assert.equal(manager.visibleTrees.length, 0)
    assert.equal(stumps.length, 1)
    assert.ok(stumps[0].y > 2)
    assert.equal(manager.isAnyTreeInDistance(original.position, 1.5), false)
    assert.deepEqual(manager.getPointInTree(4, 4, .8), {x: 4, z: 4})
    assert.equal(manager.addTree(tree), true)
    manager.renderTrees(false)
    manager.renderStumps()
    assert.equal(manager.visibleTrees[0], original)
    assert.equal(stumps.length, 1)
    manager.addTree(empty)
    manager.removeTreeAt(4, 4)
    manager.consumeTrees([empty])
    manager.renderTrees(false)
    manager.renderStumps()
    assert.equal(stumps.length, 2, 'reloaded chunks already contain the stump')
    manager.clearWorld()
    manager.renderStumps()
    assert.equal(stumps.length, 2)
})

test('tree manager indexes scaled trunks and updates its grid through removal and world reset', async () => {
    const fixture = await treeFixture()
    const {core, manager, dependencies, map, batches, settings} = fixture
    const points = [[1, 4, 4, .5], [5, 8, 8, 5], [2, 10, 8, 2], [17, 14, 14, 1], [18, 3, 12, 1.2]]
    for (const [type, x, z, size] of points) assert.equal(manager.addTree({type, x, z, size}), true)
    const items = points.map(([, x, z]) => manager.getTreeAt(x, z))
    assert.equal(manager.addTree({type: 1, x: 4, z: 4, size: .5, level: 2}), false)
    assert.equal(manager.getTreeAt(4, 4).level, 2)
    const {TREE_SHADER} = dependencies['./treeSpecies']
    const lowFeatures = TREE_SHADER.lighting | TREE_SHADER.reveal
    const mediumFeatures = lowFeatures | TREE_SHADER.snow | TREE_SHADER.patina
    const highFeatures = mediumFeatures | TREE_SHADER.bark | TREE_SHADER.relief
    assert.deepEqual(manager.renderTrees(false), [])
    assert.deepEqual(fixture.surface, {detail: 'HIGH', features: highFeatures})
    assert.equal(fixture.shadowCasting, true)
    assert.deepEqual(batches.at(-1), [
        [0, 'HIGH', false], [0, 'SHADOW', true],
        [1, 'HIGH', false], [1, 'SHADOW', true],
        [2, 'SHADOW', true], [3, 'SHADOW', true],
        [4, 'HIGH', false], [4, 'SHADOW', true],
    ])
    assert.equal(manager.isAnyTreeInDistance(new core.Vector3(4, 0, 4), 1.5), true)
    const ground = manager.renderTrees(true)
    assert.deepEqual(ground.map(({x, z}) => [x, z]), [[4, 4], [8, 8]])
    assert.equal(manager.getTreeAt(8, 8).placement.snow, 0)
    assert.deepEqual(batches.at(-1), batches[0])
    settings.setDetailLevel('MEDIUM')
    assert.deepEqual(manager.renderTrees(true).map(({x, z}) => [x, z]), [[4, 4], [8, 8]])
    assert.deepEqual(fixture.surface, {detail: 'MEDIUM', features: mediumFeatures})
    assert.equal(fixture.shadowCasting, true)
    settings.setDetailLevel('LOW')
    assert.deepEqual(manager.renderTrees(true), [])
    assert.deepEqual(fixture.surface, {detail: 'LOW', features: lowFeatures})
    assert.equal(fixture.shadowCasting, false)
    assert.deepEqual(batches.at(-1), [[0, 'LOW', false], [1, 'LOW', false], [4, 'LOW', false]])
    for (let x = 0; x <= 15; x += .17) for (let z = 0; z <= 15; z += .19) {
        for (const size of [.4, .8, 2]) {
            const expected = items.find(tree => Math.abs(tree.position.x - x) < (tree.scale * .75 + size) / 2
                && Math.abs(tree.position.z - z) < (tree.scale * .75 + size) / 2)
            assert.deepEqual(manager.getPointInTree(x, z, size), expected ? {x: expected.position.x, z: expected.position.z} : null)
        }
    }
    manager.removeTreeAt(8, 8)
    assert.equal(manager.getPointInTree(7, 8, .4), null)
    assert.equal(manager.getTreeAt(8, 8), undefined)
    manager.clearWorld()
    assert.equal(manager.collisionGrid.cells.size, 0)
    manager.addTree({type: 1, x: 4, z: 4, size: 1})
    assert.deepEqual(manager.getPointInTree(4, 4, .8), {x: 4, z: 4})
    map[11][8].snowed = true
    manager.addTree({type: 1, x: 11, z: 8, size: 1})
    settings.setDetailLevel('HIGH')
    assert.deepEqual(manager.renderTrees(true).map(({x, z}) => [x, z]), [[4, 4], [11, 8]])
    assert.deepEqual(batches.at(-1), [[0, 'HIGH', false], [0, 'SHADOW', true], [1, 'SHADOW', true]])
    manager.clearWorld()
    const slots = new Set()
    for (let z = 0; z < 5; z++) for (let x = 0; x < 5; x++) {
        manager.addTree({type: 1 + x % 4, x, z, size: 1})
        slots.add(manager.getTreeAt(x, z).variantSlot)
    }
    assert.equal(slots.size, 25)
    const slot = manager.getTreeAt(0, 0).variantSlot
    manager.addTree({type: 1, x: 0, z: 0, size: 2})
    assert.equal(manager.getTreeAt(0, 0).variantSlot, slot)
})

test('mausoleum gates and their shadow bars swing out of the doorway on all four facings', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {load} = createLoader(core)
    const {createMausoleum} = load('@/babylon/world/buildings/mausoleumLayout')
    const {setDoorTransform} = load('@/babylon/world/buildings/humanHouseLayout')
    const hinge = core.Matrix.Identity()
    for (const facing of ['+X', '-X', '+Z', '-Z']) {
        for (const detail of ['high', 'medium', 'low']) {
            const layout = createMausoleum(facing, 37, detail)
            const {masonry, doorParts, gateBars, yaw} = layout
            assert.ok(masonry.some(p => p.wall) && masonry.some(p => p.roof && p.exposed))
            for (const {matrix} of [...masonry, ...doorParts]) assert.ok(matrix.determinant() > 0)
            const local = core.Matrix.RotationY(-yaw)
            const bars = progress => gateBars.map(i => {
                const right = i >= doorParts.length / 2
                setDoorTransform(hinge, core.Vector3.Zero(), layout, progress, right)
                return doorParts[i].matrix.multiply(hinge).multiply(local).getTranslation()
            })
            const closed = bars(0), open = bars(1)
            assert.ok(closed.some(p => Math.abs(p.x) < .1))
            assert.ok(closed.every(p => Math.abs(p.z - 2.11) < .05))
            assert.ok(open.every(p => Math.abs(p.x) > .70 && p.z > 2.11))
            assert.ok(open.some(p => p.x > 0) && open.some(p => p.x < 0))
        }
    }
})

test('existing building index covers rotated houses, large sheds, mausoleums and open doors', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {load, dependencies} = createLoader(core)
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const parent = new core.TransformNode('world', scene)
    const material = new core.PBRMaterial('shared', scene)
    dependencies['@/babylon/materials'].Materials = {
        blockMat1: material, blockMatTrans: material,
        createBlockMat1: () => new core.PBRMaterial('faded', scene),
    }
    const world = Array.from({length: 100}, () => Array.from({length: 100}, () => ({totalHeight: 0})))
    dependencies['@/data/worldDataManager'] = {WorldDataManager: {getBlockMap: () => world}}
    dependencies['@/babylon/audio/audioManager'] = {AudioManager: new Proxy({}, {get: () => () => {}})}
    dependencies['../statics/staticVariation'] = load('@/babylon/world/statics/staticVariation')
    dependencies['./houseVisibility'] = {getHouseVisibility: () => ({reset() {}})}
    dependencies['../stonePathLayout'] = {visitBuildingFloorStones() {}}
    dependencies['./humanHouseBatch'] = {HumanHouseBatch: class {
        detail = 'high'; timber = {}; panels = {}; glass = {}; stone = {prefab: {}}
    }}
    dependencies['./primitiveCampBuildingView'] = {PrimitiveCampBuildingView: class {}}
    const {BuildingManager: manager} = load('@/babylon/world/buildings/buildingManager')
    const {Utils} = load('@/utils/utils')
    let seed = 91
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
    try {
        manager.initialize(scene, parent)
        for (const tp of [1, 2, 3, 4]) for (const facing of ['+X', '-X', '+Z', '-Z']) {
            manager.addBuilding({id: 1, tp, x: 10, z: 10, facing, width: 12, depth: 9,
                shedSideFills: {'+X': 'CAMP_FENCE', '-X': 'CAMP_FENCE', '+Z': 'CAMP_FENCE', '-Z': 'CAMP_FENCE'}})
            const building = manager.buildings.get(1)
            assert.ok(building)
            for (const open of [false, true]) {
                building.setDoorOpen(open)
                building.updateDoorAnimation(1)
                if (tp === 3) {
                    const {x, z} = building.getDoorPosition()
                    assert.equal(building.isPointInCollision(x, z, .6), !open)
                    assert.equal(building.doorProgress, Number(open))
                    assert.equal(building.getFloorTiles().length, 16)
                    assert.ok(building.containsInteriorPoint(11.5, 11.5))
                    const {doorHinge, secondHinge} = building.layout
                    assert.equal(core.Vector3.Distance(doorHinge, secondHinge), 1.5)
                    assert.ok(Math.abs((doorHinge.x + secondHinge.x) / 2 + 11.5 - x) < .12)
                    assert.ok(Math.abs((doorHinge.z + secondHinge.z) / 2 + 11.5 - z) < .12)
                }
                for (let i = 0; i < 1500; i++) {
                    const x = 8 + random() * (building.getWidth() + 4)
                    const z = 8 + random() * (building.getDepth() + 4)
                    const size = [.4, .8, 1][i % 3]
                    const expected = building.isPointInCollision(x, z, size) ? building.getCollisionCenter() : null
                    assert.deepEqual(manager.getPointInBuilding(x, z, size, Utils.getCoveredBlocks(x, z, size)), expected,
                        `type=${tp}, facing=${facing}, doorOpen=${open}, x=${x}, z=${z}`)
                }
            }
            manager.removeBuilding(1)
            assert.equal(manager.collisionTiles.size, 0)
        }
    } finally {
        scene.dispose()
        engine.dispose()
    }
})
