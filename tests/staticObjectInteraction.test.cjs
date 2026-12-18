const assert = require('node:assert/strict')
const {test} = require('node:test')
const core = require('babylonjs')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('mouse and touch activate the hit barrel or stone through the opportunity actions', () => {
    const {Observable, PointerEventTypes, Vector2, Vector3} = core
    const player = {worldId: 7, myChar: {pos: Vector3.Zero()}, isDead: {value: false}}
    const opened = []
    const pushed = []
    const {CampBarrel} = loadTsWithStubs('src/babylon/world/statics/objects/campObjects.ts', {
        '@babylonjs/core': core,
        '@/babylon/world/statics/objects/baseStaticObject': {BaseStaticObject: class {
            constructor(type, position) {
                this.position = position
                this.renderPosition = position.clone()
            }
            getSize() { return 1 }
            getSizeX() { return 1 }
            getSizeZ() { return 1 }
        }},
        '@/babylon/world/staticPrismBatch': {LowDetailDodecagonalPrisms: {}, StaticPrisms: {}},
    })
    const uv = Vector2.Zero()
    const nearestBarrel = new CampBarrel(305, new Vector3(1, 0, 0), uv, uv, uv, {containerId: 'near'})
    const hitBarrel = new CampBarrel(305, new Vector3(2, 0, 0), uv, uv, uv, {containerId: 'hit'})
    const makeStone = z => ({position: new Vector3(0, 0, z), getSizeX: () => 1, getSizeZ: () => 1})
    const nearestStone = makeStone(1)
    const hitStone = makeStone(1.5)
    const statics = {
        visibleStatics: [nearestBarrel, hitBarrel],
        getClosestStaticInDistance: () => nearestBarrel,
        getDistanceToStaticFootprint: (player, object) => Math.hypot(player.x - object.x, player.z - object.z),
        stoneObstacles: {
            visible: new Set([nearestStone, hitStone]),
            pick: ray => ray.origin.x === 0 ? hitStone : null,
        },
    }
    const dependencies = {
        '@babylonjs/core': core,
        '@game/world/statics/stoneObstacle': require('../../../server/darkenlight_server/src/world/statics/stoneObstacle.ts'),
        '@/babylon/world/statics/objects/campObjects': {CampBarrel},
        '@/babylon/world/statics/staticsManager': {StaticsManager: statics},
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
    press('touch', 0)
    assert.equal(opened.length, 3, 'a distant hit cannot open a different, closer barrel')
    assert.equal(pushed.length, 3, 'a distant hit cannot push a different, closer stone')
})
