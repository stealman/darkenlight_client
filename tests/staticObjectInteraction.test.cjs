const assert = require('node:assert/strict')
const {test} = require('node:test')
const core = require('babylonjs')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('stumps replay their profile and rotation, with a level axe seat for every facing', () => {
    const {Vector2, Vector3} = core
    const stump = loadTsWithStubs('src/babylon/world/statics/stumpPrefabs.ts', {'@babylonjs/core': core})
    const StumpBatches = Array.from({length: stump.STUMP_COUNT}, () => ({prefab: {matrices: []}}))
    for (let i = 0; i < StumpBatches.length; i++) {
        const mesh = stump.stumpGeometry(i, -10, -6)
        assert.ok(mesh.indices.length / 3 <= 480)
        assert.ok(mesh.indices.every(n => n >= 0 && n < mesh.positions.length / 3))
        assert.ok(mesh.normals.every(Number.isFinite))
        for (let j = 0; j < mesh.uvs.length / 2; j++) {
            if (mesh.uvs[2 * j] < 0) assert.equal(mesh.positions[3 * j + 1], .5)
        }
    }
    const deps = {
        '@babylonjs/core': core, '../stumpPrefabs': stump,
        '@/babylon/world/staticPrismBatch': {StumpBatches},
        '@/babylon/world/statics/staticVariation': loadTsWithStubs('src/babylon/world/statics/staticVariation.ts'),
        '@/babylon/world/worldRenderer': {WorldRenderer: {
            addTerrainContactBlock(matrix, uv, blend, reach, damp, contact, target) {
                target.prefab.matrices.push(matrix)
            },
        }},
        '@/data/myPlayer': {MyPlayer: {worldId: 1}},
        '@/babylon/materials': {FrostmereCampWood: {dark: Vector2.Zero(), cut: new Vector2(-10, -6)}},
        '@/babylon/world/statics/staticsCodebook': {StaticObjectsCodebook: new Map([307, 311].map(id => [id, {sizeX: 1, sizeZ: 1}]))},
    }
    deps['@/babylon/world/statics/objects/baseStaticObject'] = loadTsWithStubs(
        'src/babylon/world/statics/objects/baseStaticObject.ts', deps)
    const {Stump, StumpWithAxe} = loadTsWithStubs('src/babylon/world/statics/objects/campObjects.ts', deps)
    for (const axe of [false, true]) {
        const profiles = new Set(), widths = new Set(), heights = new Set(), angles = new Set()
        for (let x = 0; x < 64; x++) {
            const create = () => axe ? new StumpWithAxe(307, new Vector3(x, 3, 47), {facing: ['+X', '-X', '+Z', '-Z'][x % 4]})
                : new Stump(311, new Vector3(x, 3, 47))
            const a = create(), b = create()
            if (axe) a.prefab = {matrices: []}
            a.render()
            b.render()
            assert.equal(a.secondaryPrefab, b.secondaryPrefab)
            const matrices = a.secondaryPrefab.matrices
            const m = matrices.at(-1).m
            assert.deepEqual(m, matrices.at(-2).m)
            profiles.add(a.secondaryPrefab)
            widths.add(Math.hypot(m[0], m[2]))
            heights.add(m[5])
            angles.add(Math.atan2(m[2], m[0]))
            if (axe) {
                assert.ok(Math.abs(m[13] + m[5] / 2 - .5 - 3.58) < 1e-6)
                assert.ok(Math.abs(a.prefab.matrices[0].m[13] - 4.1) < 1e-6)
            }
        }
        assert.equal(profiles.size, stump.STUMP_COUNT)
        assert.ok(widths.size > 1 && angles.size > 1)
        assert.equal(heights.size === 1, axe)
    }
})

test('chest bodies and lids stay inside their tile with independent atlas crops and valid geometry', () => {
    const {staticContainers} = require('../../../server/darkenlight_server/src/world/statics/staticContainers.ts')
    const {chestGeometry} = loadTsWithStubs('src/babylon/world/statics/chestGeometry.ts', {
        '@babylonjs/core': core, './chestMeshes.json': {default: require('../src/babylon/world/statics/chestMeshes.json')},
    })
    const wood = new core.Vector2(12.5, 12.5), iron = new core.Vector2(.5, 8.5)
    for (const model of staticContainers.values()) {
        if (model.style === 'barrel') continue
        for (const lid of [false, true]) {
            const origin = new core.Vector2(lid ? 2.5 : .5, 12.5)
            const data = chestGeometry(model, lid, origin, wood, iron)
            const count = data.positions.length / 3
            assert.equal(data.indices.length % 3, 0)
            assert.ok(data.indices.length > 0)
            assert.ok(data.colors.every(Number.isFinite))
            assert.ok(count > 0 && data.indices.every(i => i >= 0 && i < count))
            assert.equal(data.normals.length, count * 3)
            assert.equal(data.colors.length, count * 4)
            assert.equal(data.uvs.length, count * 2)
            for (let i = 0; i < count; i++) {
                const [x, y, z] = data.positions.slice(i * 3, i * 3 + 3)
                assert.ok(Math.abs(x) <= .51 && Math.abs(y) <= .51 && Math.abs(z) <= .51)
                assert.ok(Math.abs(Math.hypot(...data.normals.slice(i * 3, i * 3 + 3)) - 1) < 1e-5)
                const u = origin.x + data.uvs[i * 2], v = origin.y + data.uvs[i * 2 + 1]
                assert.ok([wood, iron].some(cell => u > cell.x && u < cell.x + 1 && v > cell.y && v < cell.y + 1))
            }
        }
    }
})

test('two barrels share the body and lid batches and only the active lid moves', () => {
    const {Vector2, Vector3} = core
    const makeBatch = () => ({prefab: {matrices: [], uvData: [], matrixBuffer: new Float32Array(32)}})
    const BarrelBodies = makeBatch(), BarrelLids = makeBatch()
    const WorldRenderer = {
        getSnowContactHeight: () => undefined,
        addTerrainContactBlock(matrix, uv, blend, reach, damp, contact, target) {
            target.prefab.matrices.push(matrix)
        },
    }
    const deps = {
        '@babylonjs/core': core,
        '@game/world/statics/staticContainers': require('../../../server/darkenlight_server/src/world/statics/staticContainers.ts'),
        '@/babylon/world/staticPrismBatch': {containerBatches: new Map([[305, {body: BarrelBodies, lid: BarrelLids}]])},
        '@/babylon/world/worldRenderer': {WorldRenderer},
        '@/babylon/materials': {MaterialEnum1: {WOOD_1: {uv: Vector2.Zero()}, WOOD_2: {uv: Vector2.Zero()}}},
        '@/babylon/scene/lights': {Lights: {indoor: false}},
        '@/babylon/world/statics/staticsCodebook': {StaticObjectsCodebook: new Map([[305, {sizeX: 1, sizeZ: 1}]])},
    }
    deps['@/babylon/world/statics/objects/baseStaticObject'] = loadTsWithStubs(
        'src/babylon/world/statics/objects/baseStaticObject.ts', deps)
    const {StaticContainer} = loadTsWithStubs('src/babylon/world/statics/objects/campObjects.ts', deps)
    const barrels = [0, 1].map(x => new StaticContainer(305, new Vector3(x, 0, 0)))
    for (const barrel of barrels) barrel.render()
    for (const {prefab} of [BarrelBodies, BarrelLids]) {
        assert.equal(prefab.matrices.length, 2)
        prefab.matrices.forEach((m, i) => prefab.matrixBuffer.set(m.m, i * 16))
    }
    const lids = BarrelLids.prefab.matrixBuffer
    const bodies = BarrelBodies.prefab.matrixBuffer.slice()
    const rest = lids[13]
    barrels[1].setBounce(true, 0)
    barrels[1].onFrame(1, 0)
    assert(barrels[1].onFrame(1, Math.PI / StaticContainer.BOUNCE_SPEED))
    assert.equal(lids[13], rest)
    assert(Math.abs(lids[29] - rest - StaticContainer.BOUNCE_HEIGHT) < 1e-6)
    assert.deepEqual(BarrelBodies.prefab.matrixBuffer, bodies)
    barrels[1].setBounce(false, 400)
    barrels[1].onFrame(1, 420)
    assert.equal(lids[29], rest)
})

test('mouse and touch activate the hit chest or stone through the opportunity actions', () => {
    const {Observable, PointerEventTypes, Vector2, Vector3} = core
    let path
    const player = {worldId: 7, myChar: {pos: Vector3.Zero(), cancelPointMove() {path = null}}, isDead: {value: false},
        canMove: () => true, moveToPoint(x, z, interaction) {path = {x, z, ...interaction}}}
    const opened = []
    const pushed = []
    const {StaticContainer} = loadTsWithStubs('src/babylon/world/statics/objects/campObjects.ts', {
        '@babylonjs/core': core,
        '@/babylon/world/statics/objects/baseStaticObject': {BaseStaticObject: class {
            constructor(type, position) {
                this.type = type
                this.position = position
                this.renderPosition = position.clone()
            }
            getSize() { return 1 }
            getSizeX() { return 1 }
            getSizeZ() { return 1 }
        }},
        '@game/world/statics/staticContainers': require('../../../server/darkenlight_server/src/world/statics/staticContainers.ts'),
        '@/babylon/world/staticPrismBatch': {containerBatches: new Map([305, 317].map(id => [id, {body: {}, lid: {}}]))},
        '@/babylon/materials': {MaterialEnum1: {WOOD_1: {uv: Vector2.Zero()}, WOOD_2: {uv: Vector2.Zero()}}},
    })
    const nearestBarrel = new StaticContainer(305, new Vector3(1, 0, 0), {containerId: 'near'})
    const hitChest = new StaticContainer(317, new Vector3(2, 0, 0), {containerId: 'hit'})
    const makeStone = z => ({position: new Vector3(0, 0, z), getSizeX: () => 1, getSizeZ: () => 1})
    const nearestStone = makeStone(1)
    const hitStone = makeStone(1.5)
    const statics = {
        visibleStatics: [nearestBarrel, hitChest],
        containers: new Set([nearestBarrel, hitChest]),
        closestContainer: () => nearestBarrel,
        getDistanceToStaticFootprint: (player, object) => Math.hypot(player.x - object.x, player.z - object.z),
        stoneObstacles: {
            visible: new Set([nearestStone, hitStone]),
            pick: ray => ray.origin.x === 0 ? hitStone : null,
        },
    }
    const dependencies = {
        '@babylonjs/core': core,
        '@game/game/mechanics/gathering': {WOOD_BY_TREE_LEVEL: []},
        '@game/world/statics/stoneObstacle': require('../../../server/darkenlight_server/src/world/statics/stoneObstacle.ts'),
        '@game/world/statics/staticContainers': require('../../../server/darkenlight_server/src/world/statics/staticContainers.ts'),
        '@/babylon/world/statics/objects/campObjects': {StaticContainer},
        '@/babylon/world/statics/staticsManager': {StaticsManager: statics},
        '@/babylon/world/groundItemsManager': {GroundItemsManager: {visibleItems: []}},
        '@/babylon/audio/audioManager': {AudioManager: {playGuiButtonClick() {}}},
        '@/data/myPlayer': {MyPlayer: player},
        '@/data/storyManager': {StoryManager: {blocked: {value: false}, interactionBlocked: {value: false}}},
        '@/babylon/world/terrainManager': {TerrainManager: {currentCavern: null}},
        '@/data/containerManager': {ContainerManager: {open: id => opened.push(id)}},
        '@/network/connector': {Connector: {sendMessage: message => pushed.push(message.d)}},
        '@/network/messages': {PushStoneObstacleMsg: class {
            constructor(worldId, x, z) { this.d = {worldId, x, z} }
        }},
        '@/gm/worldAreaPreview': {WorldAreaPreview: {handlePointer: () => false}},
        '@/gm/GM': {GMManager: {gmPanelVisible: {value: false}, pictureMode: {value: false}}},
    }
    const gui = loadTsWithStubs('src/gui/guiButtonsManager.ts', dependencies)
    const {Controller} = loadTsWithStubs('src/controlls/controller.ts', {
        ...dependencies,
        '@/gui/guiButtonsManager': gui,
    })
    const scene = {
        getEngine: () => ({getRenderingCanvas: () => null}),
        onDisposeObservable: new Observable(),
        onPointerObservable: new Observable(),
        pointerY: 0,
        createPickingRayToRef(x, y, world, ray) {
            ray.origin.set(x, 0.5, -5)
            ray.direction.set(0, 0, 1)
        },
    }
    Controller.initializeController(scene)
    const press = (pointerType, x) => {
        scene.pointerX = x
        scene.onPointerObservable.notifyObservers({
            type: PointerEventTypes.POINTERDOWN,
            event: {pointerType, buttons: 1, button: 0},
        })
    }

    press('mouse', 2)
    press('touch', 2)
    press('mouse', 0)
    press('touch', 0)
    gui.GuiButtonsManager.onclickOpportunityButton(gui.GuiOpportunityActions.USE_CHEST.name)
    gui.GuiButtonsManager.onclickOpportunityButton(gui.GuiOpportunityActions.PUSH_STONE.name)
    assert.deepEqual(opened, ['hit', 'hit', 'near'])
    assert.deepEqual(pushed, [
        {worldId: 7, x: 0, z: 1.5},
        {worldId: 7, x: 0, z: 1.5},
        {worldId: 7, x: 0, z: 1},
    ])

    player.myChar.pos.set(-0.1, 0, -0.1)
    press('mouse', 2)
    assert.deepEqual([path.x, path.z, path.range], [2, 0, 2])
    press('touch', 0)
    assert.deepEqual([path.x, path.z, path.range], [0, 1.5, 1.5])
    assert.equal(opened.length, 3, 'a distant hit cannot open a different, closer barrel')
    assert.equal(pushed.length, 3, 'a distant hit cannot push a different, closer stone')
    player.myChar.pos.set(0, 0, .1)
    path.onArrival()
    assert.deepEqual(pushed.at(-1), {worldId: 7, x: 0, z: 1.5})
    assert.equal(pushed.length, 4)
    press('touch', 2)
    player.myChar.pos.set(.2, 0, 0)
    path.onArrival()
    assert.deepEqual(opened, ['hit', 'hit', 'near', 'hit'])
    player.myChar.pos.set(-2, 0, 0)
    press('mouse', 2)
    statics.containers.delete(hitChest)
    player.myChar.pos.set(.2, 0, 0)
    path.onArrival()
    assert.equal(opened.length, 4, 'removed objects cannot be used on arrival')
})

test('approaching a quest target or planks rechecks the exact object before sending the action', () => {
    const pos = core.Vector3.Zero()
    let path
    const player = {worldId: 7, myChar: {pos}, isDead: {value: false}, canMove: () => true,
        moveToPoint(x, z, interaction) {path = {x, z, ...interaction}}, claimedPlankPiles: new Set()}
    const nest = {type: 343, x: 9, z: 8, centerX: 9.5, centerZ: 8}
    const remains = {type: 20, x: 15, z: 8, worldId: 7, reach: 1.5}
    const pile = {position: new core.Vector3(22, 0, 8)}
    const story = {blocked: {value: false}, interactionBlocked: {value: false},
        mineNestTargets: [nest], missingPrisonerTarget: remains}
    const staticsByType = new Map([[20, new Set([{position: remains}])], [302, new Set([pile])]])
    const sent = []
    const {GuiButtonsManager: gui} = loadTsWithStubs('src/gui/guiButtonsManager.ts', {
        '@babylonjs/core': core,
        '@game/game/mechanics/gathering': {WOOD_BY_TREE_LEVEL: []},
        '@game/game/story/mineCleanupNests': {MINE_NEST_REACH: 2},
        '@game/world/statics/plankPile': require('../../../server/darkenlight_server/src/world/statics/plankPile.ts'),
        '@/data/myPlayer': {MyPlayer: player},
        '@/data/storyManager': {StoryManager: story},
        '@/data/inventoryManager': {InventoryManager: {getResourceItemsByType: () => []}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {staticsByType}},
        '@/babylon/world/groundItemsManager': {GroundItemsManager: {canPickUpItem: () => true}},
        '@/babylon/audio/audioManager': {AudioManager: {playGuiButtonClick() {}}},
        '@/network/connector': {Connector: {sendMessage: msg => sent.push(msg.d)}},
        '@/network/messages': loadTsWithStubs('src/network/messages.ts'),
    })
    gui.destroyMineNest(nest, true)
    assert.deepEqual([path.x, path.z, path.range], [9.5, 8, 2])
    assert.equal(sent.length, 0)
    story.mineNestTargets = [{...nest}]
    pos.set(7.6, 0, 8)
    path.onArrival()
    assert.deepEqual(sent.pop(), {worldId: 7, type: 343, x: 9, z: 8})
    gui.examineQuestRemains(true)
    assert.deepEqual([path.x, path.z, path.range], [15, 8, 1.5])
    pos.set(13.6, 0, 8)
    path.onArrival()
    assert.deepEqual(sent.pop(), {worldId: 7, x: 15, z: 8})
    gui.collectPlankPile(pile, true)
    assert.deepEqual([path.x, path.z, path.range], [22, 8, 2])
    pos.set(20.1, 0, 8)
    player.claimedPlankPiles.add('7:22:8')
    path.onArrival()
    assert.equal(sent.length, 0)
    gui.destroyMineNest(story.mineNestTargets[0], true)
    story.mineNestTargets = []
    pos.set(9, 0, 8)
    path.onArrival()
    assert.equal(sent.length, 0)
})
