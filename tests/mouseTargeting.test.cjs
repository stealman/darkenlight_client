const assert = require('node:assert/strict')
const {test} = require('node:test')
const {ref} = require('vue')
const core = require('babylonjs')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

function fixture(t) {
    const engine = new core.NullEngine({renderWidth: 800, renderHeight: 600})
    t.after(() => engine.dispose())
    const scene = new core.Scene(engine)
    const camera = new core.FreeCamera('camera', new core.Vector3(0, 0, -10), scene)
    camera.setTarget(core.Vector3.Zero())
    const monsters = new Map()
    const visibleMonsters = new Set()
    const npcs = new Map(), guards = new Map()
    const visibleNpcs = new Set(), visibleGuards = new Set()
    const surfaces = new Set()
    const destinations = [], actions = [], pickups = []
    const terrain = {currentCavern: {isSurfaceMesh: mesh => surfaces.has(mesh), pickSurfaceDistance: () => undefined},
        sampleIndoorSurface: () => 0}
    const player = {isDead: ref(false), worldId: 1, canMove: () => !player.isDead.value && !player.worldTransitionPending,
        moveToPoint: (x, z, interaction) => destinations.push(interaction ? {x, z, interaction} : {x, z}),
        myChar: {pos: core.Vector3.Zero(), logicYpos: 0, getMoveAngle: () => null, cancelPointMove() {}, cancelInteractionMove() {}}}
    const pictureMode = ref(false)
    const settings = {deviceType: 'DESKTOP'}
    const statics = {visibleStatics: []}
    const props = {StaticContainer: class {}, PlankPile: class {}, WoodenSignpost: class {}}
    const story = {blocked: ref(false), interactionBlocked: ref(false), mineNestTargets: []}
    let examines = 0
    const buttons = {
        setPointedStone() {},
        getInspectableQuestRemains: () => story.missingPrisonerTarget,
        examineQuestRemains: () => examines++,
    }
    const dependencies = {
        '@game/game/mechanics/constants': loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts'),
        '@babylonjs/core': core,
        'vue': {ref},
        '@/babylon/monsters/monsterManager': {MonsterManager: {monsters, visibleMonsters}},
        '@/babylon/character/characterManager': {CharacterManager: {characters: new Map(), visibleCharacters: new Set()}},
        '@/babylon/npc/npcManager': {NpcManager: {npcs, guards, visibleNpcs, visibleGuards}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: statics},
        '@/babylon/world/statics/objects/campObjects': props,
        '@/babylon/world/statics/objects/woodenSignpost': props,
        '@/babylon/world/terrainManager': {TerrainManager: terrain},
        '@/data/myPlayer': {MyPlayer: player},
        '@/network/connector': {Connector: {sendMessage: msg => pickups.push(msg.d.id)}},
        '@/network/messages': loadTsWithStubs('src/network/messages.ts'),
        '@/gui/overlay/overlayManager': {OverlayManager: {targetSelected() {}, unselectTarget() {}}},
        '@/gui/actionButtonsManager': {ActionButtonsManager: {isButtonToggled: () => false,
            onclickActionButton: index => actions.push([index, TargetingManager.selectedTarget?.id])}},
        '@/data/actions/characterActions': {CharacterActions: {}},
        '@/babylon/audio/audioManager': {AudioManager: {playGuiButtonClick() {}}},
        '@/data/storyManager': {StoryManager: story},
        '@/settings/settings': {Settings: settings},
        '@/gui/guiButtonsManager': {GuiButtonsManager: buttons},
        '@/gm/worldAreaPreview': {WorldAreaPreview: {handlePointer: () => false}},
        '@/gm/GM': {GMManager: {gmPanelVisible: {value: false}, pictureMode}},
    }
    const {GroundItemsManager: ground} = dependencies['@/babylon/world/groundItemsManager'] =
        loadTsWithStubs('src/babylon/world/groundItemsManager.ts', dependencies)
    const {TargetingManager} = loadTsWithStubs('src/gui/targettingManager.ts', dependencies)
    const {Controller} = loadTsWithStubs('src/controlls/controller.ts', {
        ...dependencies, '@/gui/targettingManager': {TargetingManager},
    })
    Controller.initializeController(scene)
    const addMonster = (id, x, z) => {
        const mesh = core.MeshBuilder.CreateSphere(`rat-${id}`, {diameter: 1}, scene)
        mesh.position.set(x, 0, z)
        mesh.computeWorldMatrix(true)
        const monster = {id, model: {mesh}, getObjectType: () => 'M', getRelationToMyPlayer: () => 'ENEMY'}
        monsters.set(id, monster)
        visibleMonsters.add(id)
        return monster
    }
    const addNpc = (id, x, z, guard = false) => {
        const root = new core.Mesh(`npc-${id}`, scene)
        const body = core.MeshBuilder.CreateSphere(`npc-body-${id}`, {diameter: 1}, scene)
        root.position.set(x, 0, z)
        body.parent = root
        const npc = {id, model: {model: root}, getObjectType: () => guard ? 'M' : 'N', getRelationToMyPlayer: () => 'ALLY'}
        const actors = guard ? guards : npcs
        const visibleActors = guard ? visibleGuards : visibleNpcs
        actors.set(id, npc)
        visibleActors.add(id)
        return npc
    }
    const click = (x, y, z, pointerType = 'mouse') => {
        scene.render()
        const screen = core.Vector3.Project(new core.Vector3(x, y, z), core.Matrix.Identity(), scene.getTransformMatrix(),
            camera.viewport.toGlobal(800, 600))
        scene.pointerX = screen.x
        scene.pointerY = screen.y
        scene.onPointerObservable.notifyObservers({type: core.PointerEventTypes.POINTERDOWN,
            event: {pointerType, button: 0, buttons: 1, clientX: screen.x, clientY: screen.y}})
        return TargetingManager.selectedTarget?.id ?? null
    }
    return {scene, camera, surfaces, addMonster, addNpc, click, pictureMode, ground, story, buttons, settings, player, controller: Controller,
        statics, props, pickups,
        destinations, actions, terrain, targeting: TargetingManager, get examines() {return examines}}
}

function hoverFixture(t) {
    const oldDocument = global.document
    t.after(() => {
        if (oldDocument === undefined) delete global.document
        else global.document = oldDocument
    })
    const game = fixture(t)
    const {scene, camera, controller, player} = game
    player.worldId = 3
    camera.position.set(0, 7, -10)
    camera.setTarget(new core.Vector3(2.4, 0, 4.7))
    scene.render()
    const canvas = {getBoundingClientRect: () => ({left: 20, top: 10, width: 800, height: 600})}
    global.document = {hasFocus: () => true, elementFromPoint: () => canvas}
    t.mock.method(scene.getEngine(), 'getRenderingCanvas', () => canvas)
    const move = pointerType => scene.onPointerObservable.notifyObservers({type: core.PointerEventTypes.POINTERMOVE,
        event: {pointerType, buttons: 0, clientX: 420, clientY: 310}})
    const hover = () => {
        controller.updateHoverNames(scene, controller.nextHoverCheckTime)
        return controller.hoveredCavernTile.worldId
    }
    return {...game, move, hover}
}

test('only desktop mouse hover over unobstructed cave terrain points to an ore tile', t => {
    const {scene, controller, terrain, story, settings, move, hover} = hoverFixture(t)
    const floor = ray => -ray.origin.y / ray.direction.y
    terrain.currentCavern.pickSurfaceDistance = floor
    move('mouse')
    assert.equal(hover(), null)
    story.oreMiningAvailable = true
    assert.equal(hover(), 3)
    assert.deepEqual(controller.hoveredCavernTile, {worldId: 3, x: 2, z: 5})
    terrain.currentCavern.pickSurfaceDistance = (_, limit) => limit
    assert.equal(hover(), null)
    terrain.currentCavern.pickSurfaceDistance = floor
    settings.deviceType = 'PHONE'
    assert.equal(hover(), null)
    settings.deviceType = 'DESKTOP'
    assert.equal(hover(), 3)
    controller.resolveLeftPressed = () => {}
    scene.onPointerObservable.notifyObservers({type: core.PointerEventTypes.POINTERDOWN,
        event: {pointerType: 'touch', buttons: 1, button: 0}})
    assert.equal(controller.hoveredCavernTile.worldId, null)
    move('touch')
    assert.equal(hover(), null)
    move('mouse')
    controller.pickGroundItem = () => ({item: {}, distance: 1})
    assert.equal(hover(), null)
})

test('touch shows the tapped ore tile temporarily and retains normal ground movement', t => {
    const {scene, camera, controller, terrain, story, player, settings, click, destinations} = fixture(t)
    settings.deviceType = 'PHONE'
    player.worldId = 4
    story.oreMiningAvailable = true
    camera.position.set(0, 7, -10)
    camera.setTarget(core.Vector3.Zero())
    terrain.currentCavern.pickSurfaceDistance = ray => -ray.origin.y / ray.direction.y
    click(1.2, 0, 2.6, 'touch')
    assert.equal(destinations.length, 1)
    assert.deepEqual(controller.hoveredCavernTile, {worldId: 4, x: 1, z: 3})
    controller.updateHoverNames(scene, controller.touchLabelUntil)
    assert.equal(controller.hoveredCavernTile.worldId, null)
})

test('mouse and touch label active objects in front of other targets and clear inactive quest labels', t => {
    const {scene, controller, terrain, story, player, buttons, statics, props, settings, move, hover} = hoverFixture(t)
    const messages = require('../src/i18n/locales/cs.json')
    const containers = require('../../../server/darkenlight_server/src/world/statics/staticContainers.ts')
    const spider = require('../../../server/darkenlight_server/src/world/statics/spiderNest.ts')
    const {TRASH_PILE_STATIC_ID} = require('../../../server/darkenlight_server/src/world/statics/trashPile.ts')
    const {WorldObjectLabels} = loadTsWithStubs('src/gui/overlay/worldObjectLabels.ts', {
        '@babylonjs/core': core,
        '@/data/myPlayer': {MyPlayer: player},
        '@/data/storyManager': {StoryManager: story},
        '@/controlls/controller': {Controller: controller},
        '@/gui/guiButtonsManager': {GuiButtonsManager: buttons},
        '@/babylon/world/statics/staticsManager': {StaticsManager: statics},
        '@/gm/GM': {GMManager: {indoorTerrain: {value: false}}},
        '@/data/containerManager': loadTsWithStubs('src/data/containerManager.ts', {vue: {ref}}),
        '@game/world/statics/staticContainers': containers,
        '@game/world/statics/spiderNest': spider,
        '@/utils/viewport': {ViewportManager: {getPositionOnScreen: pos => pos}},
        '@/i18n': {t: key => key.split('.').reduce((obj, part) => obj[part], messages)},
    })
    const labels = []
    const ctx = {save() {}, restore() {}, strokeText() {}, fillText(text, x, y) {
        assert.equal(this.fillStyle, '#ffd45a')
        labels.push([text, x, y])
    }}
    const draw = () => {
        WorldObjectLabels.onFrame(ctx)
        return labels.splice(0)
    }
    const label = () => {
        hover()
        return draw()
    }
    scene.createPickingRayToRef = (x, y, world, ray) => {
        ray.origin.set(2, .3, -5)
        ray.direction.set(0, 0, 1)
    }
    terrain.currentCavern.sampleWalkSurface = () => 0
    const prop = (kind, z) => Object.assign(new kind(), {
        position: new core.Vector3(2, 0, z), renderPosition: new core.Vector3(2, 0, z),
        setPickBounds(min, max) {min.set(1.6, 0, z - .4); max.set(2.4, .65, z + .4)},
    })
    const box = prop(props.StaticContainer, 0)
    box.type = 305
    statics.visibleStatics.push(box)
    move('mouse')
    assert.deepEqual(label(), [])
    box.status = {containerId: 'usable'}
    for (const [type, name] of [[305, 'Barel'], [313, 'Bedna'], [314, 'Bedna'], [317, 'Truhla']]) {
        box.type = type
        assert.deepEqual(label(), [[name, 2, 1]])
    }
    settings.deviceType = 'TABLET'
    assert.deepEqual(label(), [])
    settings.deviceType = 'DESKTOP'
    const nest = {type: spider.SPIDER_NEST_STATIC_ID, centerX: 2, centerZ: 2, offsetY: .15}
    story.mineNestTargets.push(nest)
    assert.deepEqual(label(), [['Truhla', 2, 1]])
    statics.visibleStatics.length = 0
    assert.deepEqual(label(), [['Pavoučí hnízdo', 2, 1.25]])
    nest.type = TRASH_PILE_STATIC_ID
    assert.deepEqual(label(), [['Krysí hnízdo', 2, 1.25]])
    story.mineNestTargets.length = 0
    assert.deepEqual(draw(), [])
    story.missingPrisonerTarget = {x: 2, z: 0}
    assert.deepEqual(label(), [['Tomas Vale', 2, 1.2]])
    story.missingPrisonerTarget = undefined
    assert.deepEqual(draw(), [])
    const stone = {bodyMatrix: core.Matrix.Translation(2, 0, 0)}
    statics.stoneObstacles = {visible: new Set([stone]), pick: () => stone}
    assert.deepEqual(label(), [['Kámen', 2, 1.35]])
    stone.bodyMatrix.setTranslationFromFloats(2.5, 0, 0)
    assert.deepEqual(draw(), [['Kámen', 2.5, 1.35]])
    statics.stoneObstacles = null
    const planks = prop(props.PlankPile, 0)
    buttons.isPlankPileAvailable = () => true
    statics.visibleStatics.push(planks)
    assert.deepEqual(label(), [['Hromada prken', 2, 1]])
    buttons.isPlankPileAvailable = () => false
    assert.deepEqual(draw(), [])
    statics.visibleStatics.push(Object.assign(new props.WoodenSignpost(), {
        renderPosition: new core.Vector3(2, 0, 0), height: 2.2, intersectsRay: () => true,
    }))
    assert.deepEqual(label(), [['Rozcestník', 2, 2.2 + .35]])
    player.worldId++
    assert.deepEqual(draw(), [])
    player.worldId--
    settings.deviceType = 'PHONE'
    statics.visibleStatics.length = 0
    statics.visibleStatics.push(box)
    buttons.openContainer = () => {}
    scene.onPointerObservable.notifyObservers({type: core.PointerEventTypes.POINTERDOWN,
        event: {pointerType: 'touch', buttons: 1, button: 0}})
    const expires = controller.touchLabelUntil
    assert.ok(expires > Date.now())
    controller.updateHoverNames(scene, expires - 1)
    assert.deepEqual(draw(), [['Truhla', 2, 1]])
    controller.updateHoverNames(scene, expires)
    assert.deepEqual(draw(), [])
})

test('pressing the middle mouse button triggers the Space action once and prevents autoscroll', t => {
    const {scene, buttons, story} = fixture(t)
    let actions = 0, prevented = 0
    buttons.clickFirstAvailableOpportunityButton = () => actions++
    const event = {pointerType: 'mouse', button: 1, buttons: 4, preventDefault() {prevented++}}
    const send = type => scene.onPointerObservable.notifyObservers({type, event})
    send(core.PointerEventTypes.POINTERDOWN)
    send(core.PointerEventTypes.POINTERUP)
    assert.equal(actions, 1)
    assert.equal(prevented, 1)
    story.interactionBlocked.value = true
    send(core.PointerEventTypes.POINTERDOWN)
    assert.equal(actions, 1)
})

test('outdoor movement uses the nearest rendered terrain instance', t => {
    const {scene, camera, surfaces, click, destinations, terrain} = fixture(t)
    terrain.outdoorTerrain = terrain.currentCavern
    terrain.currentCavern = null
    scene.getEngine().getCaps().instancedArrays = true
    camera.position.set(0, 7, -10)
    camera.setTarget(core.Vector3.Zero())
    const mesh = core.MeshBuilder.CreateGround('terrain', {width: 4, height: 4}, scene)
    mesh.thinInstanceEnablePicking = true
    mesh.position.x = 5
    mesh.rawBoundingInfo = new core.BoundingInfo(mesh.getBoundingInfo().minimum, mesh.getBoundingInfo().maximum)
    mesh.thinInstanceAdd([core.Matrix.Translation(-2, 0, 3), core.Matrix.Translation(-2, 1, 1),
        ...Array.from({length: 100}, (_, i) => core.Matrix.Translation(i + 10, 0, 1))])
    let checks = 0
    const intersects = mesh.intersects.bind(mesh)
    mesh.intersects = (...args) => { checks++; return intersects(...args) }
    surfaces.add(mesh)
    click(2.5, 1, 1)
    assert.ok(checks <= 3, 'only test the batch and tiles along the ray')
    assert.equal(destinations.length, 1)
    assert.ok(Math.abs(destinations[0].x - 2.5) < .001)
    assert.ok(Math.abs(destinations[0].z - 1) < .001)
})

for (const input of ['mouse', 'touch']) {
    test(input + ' on terrain uses the actual ground intersection and ignores empty space and actors', t => {
        const {scene, camera, surfaces, click, destinations, addMonster} = fixture(t)
        camera.position.set(0, 7, -10)
        camera.setTarget(core.Vector3.Zero())
        const floor = core.MeshBuilder.CreateGround('terrain', {width: 8, height: 8}, scene)
        floor.isPickable = false
        surfaces.add(floor)
        click(1.25, 0, 2.45, input)
        click(5, 0, 0, input)
        addMonster(3, 0, 0)
        assert.equal(click(0, 0, 0, input), 3)
        assert.equal(destinations.length, 1)
        assert.ok(Math.abs(destinations[0].x - 1.25) < .001)
        assert.ok(Math.abs(destinations[0].z - 2.45) < .001)
    })

    test(input + ' fires slot one on every click on the selected monster, regardless of delay or selection source', t => {
        t.mock.timers.enable({apis: ['setTimeout']})
        const {click, addMonster, addNpc, actions, targeting} = fixture(t)
        const first = addMonster(1, -2, 0)
        addMonster(2, 0, 0)
        addNpc(3, 2, 0, true)
        const press = x => click(x, 0, 0, input)
        assert.equal(press(-2), 1)
        assert.equal(press(0), 2)
        assert.deepEqual(actions, [])
        assert.equal(press(0), 2)
        assert.deepEqual(actions, [[1, 2]])
        targeting.setSelectedTarget(first)
        t.mock.timers.tick(2000)
        assert.equal(press(-2), 1)
        assert.deepEqual(actions, [[1, 2], [1, 1]])
        t.mock.timers.tick(5000)
        assert.equal(press(-2), 1)
        assert.equal(targeting.selectedTarget, first)
        press(0)
        press(-4)
        press(0)
        press(2)
        press(2)
        assert.equal(targeting.selectedTarget, null)
        assert.deepEqual(actions, [[1, 2], [1, 1], [1, 1], [1, 2]])
    })
}

test('clicking the active quest remains selects them and requests examination', t => {
    const game = fixture(t)
    game.story.missingPrisonerTarget = {x: 0, z: 0}
    game.click(0, .45, 0)
    assert.equal(game.buttons.selectedQuestRemains, true)
    assert.equal(game.examines, 1)
    game.click(2, .45, 0)
    assert.equal(game.buttons.selectedQuestRemains, false)
    assert.equal(game.examines, 1)
})

function addDrop(ground, id, x, extra = {}) {
    const drop = {id, pos: new core.Vector3(x, 0, 0), animatedY: 0, pickupY: 0, dropOffsetX: 0, dropOffsetZ: 0,
        autoPickupAvailableAt: 0, lastAutoPickupAttemptAt: -Infinity, ...extra}
    ground.items.push(drop)
    ground.visibleItems.push(drop)
    return drop
}

test('clicking nearby loot picks exactly that drop and keeps its label until removal', t => {
    const {ground, click, addNpc, pickups, destinations} = fixture(t)
    const near = addDrop(ground, 1, 0), far = addDrop(ground, 2, .9)
    addNpc(4, 2, 0)
    click(.9, 0, 0)
    assert.deepEqual(pickups, [2])
    assert.equal(destinations.length, 0)
    assert.equal(ground.selectedItem, far)
    assert.equal(ground.nearbyItem, far)
    far.pos.x = 1.21
    ground.detectNearestItemProximity(90)
    assert.equal(ground.nearbyItem, near)
    far.pos.x = 1.2
    ground.detectNearestItemProximity(100)
    assert.equal(ground.nearbyItem, far)
    far.pos.x = .9
    far.pickupY = 2
    ground.detectNearestItemProximity(110)
    assert.equal(ground.nearbyItem, near, 'selection does not bypass pickup range')
    far.pickupY = 0
    ground.detectNearestItemProximity(120)
    assert.equal(ground.nearbyItem, far)
    click(.9, 0, 0)
    assert.deepEqual(pickups, [2], 'a repeated click during pickup does not duplicate the request')
    assert.equal(ground.nearbyItem, far)
    assert.equal(click(2, 0, 0), 4)
    assert.equal(ground.selectedItem, null)
    click(.9, 0, 0)
    ground.removeItems([far.id])
    assert.equal(ground.selectedItem, null)
    assert.equal(ground.nearbyItem, null)
})

for (const input of ['mouse', 'touch']) {
    test(input + ' approaches distant loot and picks the clicked item despite a closer neighbor', t => {
        const {ground, click, player, destinations, pickups} = fixture(t)
        const drop = addDrop(ground, 5, 4)
        addDrop(ground, 6, 2.85)
        click(4, 0, 0, input)
        assert.deepEqual(pickups, [])
        assert.equal(ground.selectedItem, drop)
        const [{x, z, interaction}] = destinations
        assert.deepEqual([x, z, interaction.range], [4, 0, 1.2])
        player.myChar.pos.x = 2.85
        interaction.onArrival()
        assert.deepEqual(pickups, [5])
    })
}

test('a nearby click while running stops at the current position before requesting pickup', t => {
    const {ground, click, player, destinations, pickups} = fixture(t)
    addDrop(ground, 12, 1)
    const char = player.myChar
    char.getMoveAngle = () => 0
    char.getActualSpeed = () => 4
    char.stopAndSyncMovement = immediate => {
        assert.equal(immediate, true)
        assert.deepEqual(pickups, [])
        char.getMoveAngle = () => null
    }
    click(1, 0, 0)
    assert.deepEqual(pickups, [12])
    assert.equal(destinations.length, 0)
})

test('loot on another level needs a walk even at short horizontal distance', t => {
    const {ground, click, player, destinations, pickups} = fixture(t)
    addDrop(ground, 11, 1, {pickupY: 2})
    click(1, 0, 0)
    assert.deepEqual(pickups, [])
    const {interaction} = destinations[0]
    assert.equal(interaction.range, 0)
    player.myChar.pos.x = 1
    player.myChar.logicYpos = 2
    interaction.onArrival()
    assert.deepEqual(pickups, [11])
})

test('pickup on arrival rejects lost drops, stale worlds and inaccessible heights', t => {
    const {ground, click, player, destinations, pickups} = fixture(t)
    const drop = addDrop(ground, 5, 4)
    click(4, 0, 0)
    const {interaction} = destinations[0]
    player.myChar.pos.x = 2
    interaction.onArrival()
    player.myChar.pos.x = 3
    drop.pickupY = 2
    interaction.onArrival()
    drop.pickupY = 0
    player.worldId++
    interaction.onArrival()
    player.worldId--
    ground.removeItems([5])
    addDrop(ground, 5, 4)
    interaction.onArrival()
    assert.deepEqual(pickups, [])
})

test('tapping gold uses its pickup radius and does not compete with automatic pickup', t => {
    const {ground, click, player, destinations, pickups} = fixture(t)
    addDrop(ground, -3, 4, {gold: 9})
    click(4, 0, 0, 'touch')
    const {interaction} = destinations[0]
    assert.equal(interaction.range, 2)
    player.myChar.pos.x = 2.1
    interaction.onArrival()
    ground.detectNearestItemProximity(Date.now())
    assert.deepEqual(pickups, [-3])
    assert.equal(ground.nearbyItem, null)
})

test('a foreground actor or opaque wall blocks pickup selection', t => {
    const {scene, surfaces, ground, click, addNpc} = fixture(t)
    const drop = {id: 3, pos: core.Vector3.Zero(), animatedY: 0, renderY: 0, dropOffsetX: 0, dropOffsetZ: 0}
    ground.items.push(drop)
    ground.visibleItems.push(drop)
    const wall = core.MeshBuilder.CreateBox('wall', {size: 1}, scene)
    wall.position.z = -2
    surfaces.add(wall)
    click(0, 0, 0)
    assert.equal(ground.selectedItem, null)
    wall.dispose()
    addNpc(4, 0, -2)
    assert.equal(click(0, 0, 0), 4)
    assert.equal(ground.selectedItem, null)
})

test('picture mode preserves the selected target until normal clicks resume', t => {
    const {addMonster, click, pictureMode} = fixture(t)
    const first = addMonster(1, -1, 0)
    const second = addMonster(2, 1, 0)
    assert.equal(click(-1, 0, 0), first.id)
    pictureMode.value = true
    assert.equal(click(1, 0, 0), first.id)
    pictureMode.value = false
    assert.equal(click(1, 0, 0), second.id)
})

test('click selects the foremost monster where silhouettes overlap and hits either exposed side', t => {
    const {addMonster, click} = fixture(t)
    const nearer = addMonster(1, -0.3, 0)
    const farther = addMonster(2, 0.3, 2)
    assert.equal(click(0, 0, 0), nearer.id)
    assert.equal(click(0.55, 0, 2), farther.id)
    assert.equal(click(-0.55, 0, 0), nearer.id)
})

test('a miss within 26 pixels selects the monster while clicks outside the margin do not', t => {
    const {addMonster, click} = fixture(t)
    const rat = addMonster(1, 0, 0)
    assert.equal(click(0.67, 0.67, 0), null)
    assert.equal(click(0.9, 0, 0), null)
    assert.equal(click(0, 1, 0), null)
    assert.equal(click(0.85, 0, 0), rat.id)
})

test('near clicks select visible NPCs and guards', t => {
    const {addNpc, click} = fixture(t)
    const npc = addNpc(1, 0, 0)
    const guard = addNpc(2, 2, 0, true)
    assert.equal(click(0.92, 0, 0), null)
    assert.equal(click(0.82, 0, 0), npc.id)
    assert.equal(click(2.82, 0, 0), guard.id)
})

test('a direct hit takes priority over a near miss on a closer monster', t => {
    const {addMonster, click} = fixture(t)
    addMonster(1, 0, 0)
    const farther = addMonster(2, 0.68, 2)
    assert.equal(click(0.68, 0, 2), farther.id)
})

test('a click between a monster and an NPC selects the silhouette closest to the pointer', t => {
    const {addNpc, addMonster, click} = fixture(t)
    const foreground = addNpc(1, -0.55, 0)
    const background = addMonster(2, 0.53, 2)

    assert.equal(click(0, 0, 0), background.id)
    assert.equal(click(-0.02, 0, 0), foreground.id)
})

test('opaque terrain blocks direct and near clicks on monsters and NPCs', t => {
    const {scene, surfaces, addMonster, addNpc, click} = fixture(t)
    addMonster(1, 0, 1)
    addNpc(2, 1.6, 1)
    const wall = core.MeshBuilder.CreateBox('wall', {width: 5, height: 1, depth: 1}, scene)
    wall.position.z = -1
    surfaces.add(wall)
    assert.equal(click(0, 0, 0), null)
    assert.equal(click(0.58, 0, 1), null)
    assert.equal(click(1.6, 0, 1), null)
    assert.equal(click(2.38, 0, 1), null)
})

test('revealed cavern faces allow picking through them while opaque faces in the same mesh still block', t => {
    const {scene, terrain, addMonster, click} = fixture(t)
    const deps = {'@babylonjs/core': core, './cavernChunks': {CAVERN_FACE_RANGE_SIZE: 8},
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {invalidate() {}}}}
    const {CavernRevealChunk} = loadTsWithStubs('src/babylon/world/cavernReveal.ts', deps)
    const {CavernDrawBatch} = loadTsWithStubs('src/babylon/world/cavernDrawBatch.ts', deps)
    const rat = addMonster(1, 0, 1)
    const wall = new core.Mesh('cavern chunk', scene)
    wall.setVerticesData(core.VertexBuffer.PositionKind, [
        -1, -1, -2, 1, -1, -2, 1, 1, -2, -1, 1, -2,
        -1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1,
    ])
    const rock = {positions: wall.getPositionData(), indices: new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]),
        ranges: new Float32Array([0, 12, -1, -1, -2, 1, 1, -1])}
    wall.setIndices(rock.indices, null, true)
    const chunk = new CavernRevealChunk(wall, rock, new CavernDrawBatch(wall, rock.ranges), {isReadyForSubMesh: () => true})
    const reveal = {frustum: {intersects: () => true}, plane: new core.Vector4(0, -1, -1.5, -2), viewDepth: new core.Vector3(0, 0, 1)}
    let picks = 0
    terrain.currentCavern.pickSurfaceDistance = (ray, limit) => { picks++; return chunk.pickDistance(ray, limit) }
    chunk.apply([reveal])
    assert.equal(click(0, 0, 0), null)
    assert.equal(picks, 1, 'reuse the blocking surface for movement')
    reveal.plane.z = 0
    chunk.apply([reveal])
    assert.equal(click(0, 0, 0), rat.id)
})

test('click follows the current skinned pose of the rendered monster', t => {
    const {scene, addMonster, click} = fixture(t)
    const rat = addMonster(1, 0, 0)
    const mesh = rat.model.mesh
    const skeleton = new core.Skeleton('rat skeleton', 'rat', scene)
    const bone = new core.Bone('body', skeleton)
    const indices = new Float32Array(mesh.getTotalVertices() * 4)
    const weights = indices.slice()
    for (let i = 0; i < weights.length; i += 4) weights[i] = 1
    mesh.setVerticesData(core.VertexBuffer.MatricesIndicesKind, indices)
    mesh.setVerticesData(core.VertexBuffer.MatricesWeightsKind, weights)
    mesh.skeleton = skeleton
    bone.setPosition(new core.Vector3(0.65, 0, 0))

    assert.equal(click(-0.33, 0, 0), null)
    assert.equal(click(0.85, 0, 0), rat.id)
})
