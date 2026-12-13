const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

const gameConstants = loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts')

function load(path, dependencies) {
    const source = readFileSync(join(__dirname, '../src', path), 'utf8')
    const compiled = ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText
    const exports = {}
    new Function('exports', 'require', compiled)(exports, name => name === '@game/game/mechanics/constants'
        ? gameConstants : dependencies[name] || {})
    return exports
}

test('old settings enable ingredients by default and preserve explicit checkbox choices', (t) => {
    const previousWindow = globalThis.window
    globalThis.window = {innerWidth: 1280, innerHeight: 720}
    t.after(() => {
        if (previousWindow === undefined) delete globalThis.window
        else globalThis.window = previousWindow
    })
    const {Settings} = load('settings/settings.ts', {
        '@/babylon/audio/audioManager': {AudioManager: {setGlobalVolume() {}, setAmbientSoundVolume() {}}},
    })
    Settings.initialize({})
    assert.equal(Settings.autoPickupIngredients, true)
    assert.equal(Settings.autoPickupPurity, false)
    Settings.initialize({autoPickupIngredients: false, autoPickupPurity: true})
    assert.equal(Settings.autoPickupIngredients, false)
    assert.equal(Settings.autoPickupPurity, true)
    const saved = JSON.parse(JSON.stringify(Settings))
    Settings.initialize(saved)
    assert.equal(Settings.autoPickupIngredients, false)
    assert.equal(Settings.autoPickupPurity, true)
    const defaults = Settings.getDefaultSettings()
    assert.equal(defaults.autoPickupIngredients, true)
    assert.equal(defaults.autoPickupPurity, false)
})

test('opening settings refreshes checkbox state after settings were loaded outside the Vue proxy', () => {
    const {ref, computed, triggerRef} = require('vue')
    const {parse} = require('@vue/compiler-sfc')
    const {descriptor} = parse(readFileSync(join(__dirname, '../src/vue/views/settingsDialog.vue'), 'utf8'))
    const ast = ts.createSourceFile('settings.ts', descriptor.scriptSetup.content, ts.ScriptTarget.Latest, true)
    const declaration = ast.statements.filter(ts.isVariableStatement)
        .flatMap(statement => [...statement.declarationList.declarations])
        .find(declaration => declaration.name.getText(ast) === 'openDialog')
    const settings = {autoPickupIngredients: true, autoPickupPurity: false}
    const storedSettings = ref(settings)
    const ingredientCheckbox = computed(() => storedSettings.value.autoPickupIngredients)
    const purityCheckbox = computed(() => storedSettings.value.autoPickupPurity)
    assert.equal(ingredientCheckbox.value, true)
    assert.equal(purityCheckbox.value, false)
    settings.autoPickupIngredients = false
    settings.autoPickupPurity = true
    assert.equal(ingredientCheckbox.value, true, 'reproduces the stale checkbox before refresh')
    const open = new Function('triggerRef', 'storedSettings', 'graphicSettingsChanged', 'syncSelectedDeviceType',
        'return ' + ts.transpileModule(declaration.initializer.getText(ast), {}).outputText)(
        triggerRef, storedSettings, {value: false}, () => {})
    open()
    assert.equal(ingredientCheckbox.value, settings.autoPickupIngredients)
    assert.equal(purityCheckbox.value, settings.autoPickupPurity)
    storedSettings.value.autoPickupIngredients = true
    assert.equal(settings.autoPickupIngredients, true, 'checkbox still changes the setting used by auto pickup')
})

test('auto pickup respects proximity, falling animation, category, death and request throttling', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {CharacterActions} = load('data/actions/characterActions.ts', {})
    const settings = {autoPickupIngredients: true, autoPickupPurity: false}
    const player = {myChar: {pos: core.Vector3.Zero(), getMoveAngle: () => null}, isDead: {value: false}}
    const sent = []
    const {GroundItemsManager: manager} = load('babylon/world/groundItemsManager.ts', {
        '@babylonjs/core': core,
        '@/data/actions/characterActions': {CharacterActions},
        '@/babylon/monsters/monsterManager': {MonsterManager: {monsters: new Map()}},
        '@/settings/settings': {Settings: settings},
        '@/data/myPlayer': {MyPlayer: player},
        '@/network/connector': {Connector: {sendMessage: message => sent.push(message)}},
        '@/network/messages': {PickItemMsg: class {constructor(id) {this.t = 15; this.d = {id}}}},
    })
    const item = (id, cbId, distance, extra = {}) => ({
        id, item: {id, cbId, cbType: 'R'}, pos: new core.Vector3(distance, 0, 0),
        dropping: false, autoPickupAvailableAt: 0, lastAutoPickupAttemptAt: -Infinity, ...extra,
    })
    const ingredient = item(1, 401, 1, {item: {id: 1, cbId: 401, cbType: 'R', atts: new Map([['qty', 2]])}})
    const purity = item(2, 51, 0.1)
    manager.items = [purity, ingredient]
    manager.detectNearestItemProximity(100)
    assert.equal(manager.nearbyItem, purity, 'manual pickup target stays nearest')
    assert.deepEqual(sent.map(m => m.d.id), [1], 'unselected nearest item does not block auto pickup')
    manager.detectNearestItemProximity(200)
    manager.detectNearestItemProximity(400)
    assert.equal(sent.length, 1, 'same stack waits for server confirmation')
    settings.autoPickupPurity = true
    manager.detectNearestItemProximity(500)
    manager.detectNearestItemProximity(1099)
    assert.equal(sent.length, 1, 'other nearby stacks also wait one full second')
    manager.detectNearestItemProximity(1100)
    assert.deepEqual(sent.map(m => m.d.id), [1, 2])
    manager.items = [item(3, 402, 1.01), item(4, 403, 0.2, {dropping: true}),
        item(5, 1001, 0.1), item(6, 401, 0.1, {item: {id: 6, cbId: 401, cbType: 'W'}})]
    manager.detectNearestItemProximity(2200)
    assert.equal(sent.length, 2)
    manager.items = [ingredient]
    player.isDead.value = true
    manager.detectNearestItemProximity(3000)
    assert.equal(sent.length, 2)
    player.isDead.value = false
    manager.detectNearestItemProximity(3100)
    assert.equal(sent.length, 3, 'unconfirmed stack can be retried')
    settings.autoPickupIngredients = false
    manager.detectNearestItemProximity(6000)
    assert.equal(sent.length, 3)
    settings.autoPickupIngredients = true
    manager.ignoredAutoPickupItemIds.add(1)
    manager.detectNearestItemProximity(7000)
    assert.equal(sent.length, 3, 'locally excluded drops remain available for manual pickup only')
    assert.equal(manager.nearbyItem, ingredient)
    manager.removeItems([1])
    assert.equal(manager.ignoredAutoPickupItemIds.has(1), false, 'forget when leaving the item visibility area')
    manager.items = [ingredient]
    manager.detectNearestItemProximity(8000)
    assert.equal(sent.length, 4, 'returning to the item allows auto pickup again')
})

test('gold auto pickup uses horizontal proximity and leaves attack animations alone', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {CharacterActions} = load('data/actions/characterActions.ts', {})
    let pickupAnimations = 0
    const character = {pos: core.Vector3.Zero(), getMoveAngle: () => null, autoAttackTarget: {}, autoAttackEnd: 0,
        model: {playPickupAnimation: () => pickupAnimations++}}
    const player = {myChar: character, isDead: {value: false}, activeAction: CharacterActions.AUTO_ATTACK}
    const monsters = new Map()
    const sent = []
    const {GroundItemsManager: manager} = load('babylon/world/groundItemsManager.ts', {
        '@babylonjs/core': core,
        '@/data/actions/characterActions': {CharacterActions},
        '@/data/myPlayer': {MyPlayer: player},
        '@/babylon/monsters/monsterManager': {MonsterManager: {monsters}},
        '@/network/connector': {Connector: {sendMessage: id => sent.push(id)}},
        '@/network/messages': {PickItemMsg: class {constructor(id) {this.id = id}}},
    })
    const gold = (id, x, y = 0) => ({id, gold: 10, pos: new core.Vector3(x, y, 0),
        autoPickupAvailableAt: 0, lastAutoPickupAttemptAt: -Infinity})
    manager.items = [gold(-1, gameConstants.GOLD_PICKUP_RANGE - 0.01, 2), gold(-2, gameConstants.GOLD_PICKUP_RANGE + 0.01)]

    manager.detectNearestItemProximity(100)
    assert.deepEqual(sent.map(message => message.id), [-1], 'an active auto attack never holds up a gold pile in reach')
    assert.equal(pickupAnimations, 0)
    manager.removeItems([-1])

    manager.detectNearestItemProximity(1100)
    assert.equal(sent.length, 1, 'a distant pile is still outside pickup range')

    player.activeAction = null
    character.autoAttackEnd = 1200
    monsters.set(1, {autoAttackTarget: character, autoAttackEnd: 1300})
    manager.items.push(gold(-3, 0.5))
    manager.detectNearestItemProximity(1250)
    assert.deepEqual(sent.map(message => message.id), [-1, -3])
    assert.equal(pickupAnimations, 0, 'incoming attacks suppress the animation only')
    manager.removeItems([-3])

    manager.items.push(gold(-4, 0.5))
    manager.detectNearestItemProximity(2250)
    assert.deepEqual(sent.map(message => message.id), [-1, -3, -4])
    assert.equal(pickupAnimations, 1, 'stale attack target does not prevent animation after combat')
})

test('a stationary character collects landed gold while bandaging, even with a closer ingredient', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {CharacterActions} = load('data/actions/characterActions.ts', {})
    const character = {pos: core.Vector3.Zero(), getMoveAngle: () => null, healingActive: true}
    const player = {myChar: character, isDead: {value: false}, activeAction: CharacterActions.HEAL}
    const sent = []
    const {GroundItemsManager: manager} = load('babylon/world/groundItemsManager.ts', {
        '@babylonjs/core': core,
        '@/data/actions/characterActions': {CharacterActions},
        '@/data/myPlayer': {MyPlayer: player},
        '@/babylon/monsters/monsterManager': {MonsterManager: {monsters: new Map()}},
        '@/settings/settings': {Settings: {autoPickupIngredients: true}},
        '@/network/connector': {Connector: {sendMessage: message => sent.push(message.id)}},
        '@/network/messages': {PickItemMsg: class {constructor(id) {this.id = id}}},
    })
    const ingredient = {id: -1, item: {cbType: 'R', cbId: 401}, pos: core.Vector3.Zero(),
        autoPickupAvailableAt: 0, lastAutoPickupAttemptAt: -Infinity}
    const gold = {id: -2, gold: 10, pos: new core.Vector3(0.1, 0, 0),
        autoPickupAvailableAt: 1450, lastAutoPickupAttemptAt: -Infinity}
    manager.items = [ingredient, gold]

    manager.detectNearestItemProximity(1449)
    assert.deepEqual(sent, [])
    manager.detectNearestItemProximity(1450)
    assert.deepEqual(sent, [-2])

    manager.removeItems([-2])
    manager.detectNearestItemProximity(2450)
    assert.deepEqual(sent, [-2])
    character.healingActive = false
    manager.detectNearestItemProximity(2451)
    assert.deepEqual(sent, [-2, -1])
})

test('a gold pile in range gets an attempt even when two closer pickups keep being rejected', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {CharacterActions} = load('data/actions/characterActions.ts', {})
    const player = {myChar: {pos: core.Vector3.Zero(), getMoveAngle: () => null}, isDead: {value: false}}
    const sent = []
    const {GroundItemsManager: manager} = load('babylon/world/groundItemsManager.ts', {
        '@babylonjs/core': core,
        '@/data/actions/characterActions': {CharacterActions},
        '@/data/myPlayer': {MyPlayer: player},
        '@/babylon/monsters/monsterManager': {MonsterManager: {monsters: new Map()}},
        '@/network/connector': {Connector: {sendMessage: message => sent.push(message.id)}},
        '@/network/messages': {PickItemMsg: class {constructor(id) {this.id = id}}},
    })
    manager.items = [0.1, 0.2, 0.3].map((x, index) => ({id: -1 - index, gold: 10, pos: new core.Vector3(x, 0, 0),
        autoPickupAvailableAt: 0, lastAutoPickupAttemptAt: -Infinity}))

    for (const time of [100, 1100, 2100, 3100, 4100, 5100]) manager.detectNearestItemProximity(time)
    assert.deepEqual(sent, [-1, -2, -3, -1, -2, -3])
})

test('only animated drops from visible party member positions are locally excluded', async () => {
    const core = await import('@babylonjs/core/index.js')
    const party = {state: {value: {members: [{id: 2}]}}}
    const characters = new Map([[2, {insideView: true, pos: {x: 10, z: 20}}],
        [3, {insideView: true, pos: {x: 30, z: 40}}]])
    const {GroundItemsManager: manager} = load('babylon/world/groundItemsManager.ts', {
        '@babylonjs/core': core,
        '@/data/partyManager': {PartyManager: party},
        '@/babylon/character/characterManager': {CharacterManager: {characters}},
    })
    const drop = {item: {id: 123}, dropFrom: {x: 10, y: 0, z: 20}}
    assert.equal(manager.isVisiblePartyDrop(drop), true)
    assert.equal(manager.isVisiblePartyDrop({...drop, item: {id: -123}}), false, 'monster loot is never excluded')
    assert.equal(manager.isVisiblePartyDrop({...drop, dropFrom: undefined}), false, 'old ground items are not excluded')
    assert.equal(manager.isVisiblePartyDrop({...drop, dropFrom: {x: 30, y: 0, z: 40}}), false, 'unrelated players')
    characters.get(2).insideView = false
    assert.equal(manager.isVisiblePartyDrop(drop), false)
    party.state.value = null
    assert.equal(manager.isVisiblePartyDrop(drop), false)
})
