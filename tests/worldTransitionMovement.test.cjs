const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const {test} = require('node:test')
const assert = require('node:assert/strict')

function load(file, dependencies) {
    return loadTsWithStubs(file, dependencies, ['./worldMessageHandlers'])
}

test('loading backdrop and title use the destination area before map replacement and clear stale names', async t => {
    const loading = load('src/gui/worldLoading.ts', {vue: require('vue')})
    const previousDocument = globalThis.document
    globalThis.document = {getElementById: () => null}
    t.after(() => {
        if (previousDocument === undefined) delete globalThis.document
        else globalThis.document = previousDocument
    })
    const player = {worldId: 1, myChar: {}, beginWorldTransition() {}}
    const {MessageProcessor: processor} = load('src/network/messageProcessor.ts', {
        '@/GameManager': {GameManager: {started: true}},
        '@/data/myPlayer': {MyPlayer: player},
        '@/gui/worldLoading': loading,
    })
    const covers = []
    processor.processWorldData = map => {
        assert.equal(loading.worldLoading.value, true)
        covers.push(loading.worldLoadingArea.value)
        player.worldId = map.id
        loading.worldLoading.value = false
    }
    for (const d of [
        {id: 2, entryAreaId: 1, areas: [{id: 1, name: 'Greyvein Mines'}]},
        {id: 1, entryAreaId: 2, areas: [{id: 1, name: 'Frostmere Isle'}, {id: 2, name: 'Greyvein Camp'}]},
        {id: 2, entryAreaId: 1},
        {id: 1},
    ]) {
        await processor.processResponse([{t: 7, d}])
    }
    assert.deepEqual(covers, [
        {key: '2:1', name: 'Greyvein Mines'},
        {key: '1:2', name: 'Greyvein Camp'},
        {key: '2:1', name: undefined},
        undefined,
    ])
})

function setupWorldMessages(loading) {
    const calls = [], afterRender = []
    const noop = () => {}
    const CharacterActions = {AUTO_ATTACK: {name: 'autoAttack'}, HEAL: {name: 'heal'}}
    const game = {started: false}
    const {MyPlayer: player} = load('src/data/myPlayer.ts', {
        vue: {ref: value => ({value})},
        '@/data/actions/characterActions': {CharacterActions},
        '@/gui/actionButtonsManager': {ActionButtonsManager: {setActiveAction: noop}},
        '@/gui/guiButtonsManager': {GuiButtonsManager: {setActiveAction: noop}},
        '@game/game/spells/magicArrow': {MagicArrow: {cooldown: 2000}},
        '@game/game/spells/healingSpell': {HealingSpell: {cooldown: 2000}},
        '@/controlls/controller': {Controller: {cancelHeldMovement() {calls.push('cancel input')}}},
        '@/network/connector': {Connector: {cancelPendingMoveMessage() {calls.push('cancel packet')},
            sendMessage({t, d}) {calls.push({t, d})}}},
        '@/network/messages': load('src/network/messages.ts', {}),
    })
    const worldRenderer = {block1: null, renderWorld() {calls.push('render world')}}
    const lights = {indoor: false, synchronizeDayNightCycle: noop}
    const worldLoading = loading?.worldLoading ?? {value: false}
    let cavernReady = false
    const {MessageProcessor: processor} = load('src/network/messageProcessor.ts', {
        '@/data/myPlayer': {MyPlayer: player},
        '@/GameManager': {GameManager: game},
        '@/gui/worldLoading': loading ?? {coverWorld() {worldLoading.value = true}, worldLoading},
        '@/data/storyManager': {StoryManager: {onWorldReady: noop}},
        '@/babylon/item/equipManager': {EquipManager: {pendingModels: new Set()}},
        '@/babylon/scene/renderer': {Renderer: {environmentType: 'outdoor', prepareGameView: noop, scene: {
            onAfterRenderObservable: {add(callback) { afterRender.push(callback); return callback }, remove: noop},
        }}},
        '@/babylon/world/worldRenderer': {WorldRenderer: worldRenderer},
        '@/babylon/scene/lights': {Lights: lights},
        '@/gm/GM': {GMManager: {indoorTerrain: {value: false}}},
        '@/babylon/world/weather/weatherManager': {WeatherManager: {setEnabled: noop}},
        '@/babylon/world/terrainManager': {TerrainManager: {setSeaWaterLevel: noop, cavernTerrain: {isReadyAt: () => cavernReady},
            currentCavern: {isVisibleTerrainReady: () => cavernReady}}},
        '@/utils/minimap': {MiniMap: {setEnvironmentType: noop, updateMiniMap: noop}},
        '@/data/worldDataManager': {WorldDataManager: {replaceWorldData: noop, prepareTerrainRenderData: noop, worldDataMap: new Map()}},
        '@/data/worldAreaManager': {WorldAreaManager: {setWorld: noop, index: {areas: [{id: 3, name: 'Ice Passage'}]}}},
        '@/babylon/world/foggyAreaManager': {FoggyAreaManager: {setAreas: noop}},
        '@/data/actions/characterActions': {CharacterActions},
        '@/babylon/character/characterManager': {CharacterManager: {characterTeleported(data) {
            if (!data.departure && data.id === player.myChar.id) Object.assign(player.myChar.pos, data)
        }}},
    })
    processor.clearWorldForTransition = noop
    return {player, processor, game, calls, afterRender, lights, worldLoading, markCavernReady() {cavernReady = true}}
}

test('same-world area loading stops the player before chunks and stays covered until the cave renders', async t => {
    const loading = load('src/gui/worldLoading.ts', {vue: require('vue')})
    const {player, processor, game, calls, afterRender, lights, worldLoading, markCavernReady} = setupWorldMessages(loading)
    const previousDocument = globalThis.document
    let finishFade
    const finished = new Promise(resolve => {finishFade = resolve})
    globalThis.document = {getElementById: () => ({getAnimations: () => [{finished}]})}
    t.after(() => {
        if (previousDocument === undefined) delete globalThis.document
        else globalThis.document = previousDocument
    })
    game.started = true
    lights.indoor = true
    player.worldId = 2
    player.myChar = {id: 1, pos: {x: 10, z: 11}, stopMovementLocally() {calls.push('stop')}}
    processor.processWorldChunkData = () => calls.push('chunks')
    await processor.processResponse([
        {t: 60, d: {id: 2, departure: true, entryAreaId: 3}},
        {t: 60, d: {id: 1, departure: true}},
    ])
    assert.equal(player.worldTransitionPending, false)
    assert.equal(worldLoading.value, false)
    const processing = processor.processResponse([
        {t: 60, d: {id: 1, departure: true, entryAreaId: 3}},
        {t: 9, d: {}},
        {t: 60, d: {id: 1, departure: false, x: 45, z: 46}},
    ])
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(worldLoading.value, true)
    assert.deepEqual(loading.worldLoadingArea.value, {key: '2:3', name: 'Ice Passage'})
    assert.equal(player.worldTransitionPending, true)
    assert.deepEqual(calls, ['cancel input', 'cancel packet', 'stop'])
    assert.equal(player.myChar.pos.x, 10)
    finishFade()
    await processing
    assert.equal(player.myChar.pos.x, 45)
    assert.deepEqual(calls.slice(-2), ['chunks', 'render world'])
    const frame = afterRender.shift()
    frame()
    assert.equal(worldLoading.value, true)
    markCavernReady()
    frame()
    assert.equal(worldLoading.value, false)
    assert.equal(player.worldTransitionPending, false)
})

test('point movement respects fatigue and yields to manual steering', () => {
    const {player, calls} = setupWorldMessages()
    player.myChar = {
        pos: {x: 10, z: 10}, moveToPoint(x, z, type) {calls.push([x, z, type])},
        cancelPath() {calls.push('cancel path')}, inputAngle: null, getMoveType: () => 'W',
        startMove(type, angle) {calls.push([type, angle])},
    }
    player.moveToPoint(11, 10)
    player.moveToPoint(14, 10)
    player.isTired = () => true
    player.moveToPoint(14, 10)
    player.startMove('R', .5)
    assert.deepEqual(calls, [[11, 10, 'W'], [14, 10, 'R'], [14, 10, 'W'], 'cancel path', ['W', .5]])
})

test('teleport prompts stop movement and only send the preference on entry', async () => {
    const {player, processor, calls} = setupWorldMessages()
    player.myChar = {stopMovementLocally() {calls.push('stop')}}
    const ask = (requestId, warning) => processor.processResponse([{t: 128, d: {requestId, area: 'Frostmere Ice Passage', warning}}])
    const warning = 'story.actOne.missingPrisoner.icePassageWarning'
    await ask(1, warning)
    assert.equal(player.teleportPrompt.value.area, 'Frostmere Ice Passage')
    assert.equal(player.teleportPrompt.value.warning, warning)
    player.startMove('W', 1)
    player.moveToPoint(2, 3)
    assert.deepEqual(calls, ['cancel input', 'cancel packet', 'stop'])
    player.answerTeleport(false, true)
    player.answerTeleport(true, true)
    assert.equal(player.teleportPrompt.value, null)
    assert.deepEqual(calls.at(-1), {t: 89, d: {requestId: 1, enter: false, remember: false}})
    await ask(2)
    assert.equal(player.teleportPrompt.value.warning, undefined)
    player.answerTeleport(true, true)
    assert.deepEqual(calls.at(-1), {t: 89, d: {requestId: 2, enter: true, remember: true}})
    await ask(3)
    player.beginWorldTransition()
    assert.equal(player.teleportPrompt.value, null)
})

test('the first world map loads before login creates the player character', async () => {
    const {player, processor, calls} = setupWorldMessages()
    assert.equal(player.myChar, null)
    await processor.processResponse([{t: 7, d: {id: 1, name: 'Main Continent', size: 1024, environment: {type: 'outdoor'}}}])
    assert.equal(player.worldId, 1)
    assert.equal(player.worldName, 'Main Continent')
    assert.deepEqual(calls, ['cancel input', 'cancel packet'])
})

test('world transition blocks held input and movement until destination data and its first rendered frame', async () => {
    const {player, processor, game, calls, afterRender, lights, worldLoading, markCavernReady} = setupWorldMessages()
    game.started = true
    player.myChar = {id: 1, pos: {x: 96, y: 0, z: 82}, stopMovementLocally() {calls.push('stop')},
        startMove() {calls.push('move')}, stopMove() {calls.push('stop input')},
        cancelCombatApproach() {calls.push('approach')}, cancelPath() {}, inputAngle: null, getMoveType: () => null,
        onFrame() {throw new Error('Movement tick ran before the destination was ready')}}
    player.worldId = 2
    let release
    processor.addNpc = () => new Promise(resolve => {release = resolve})
    processor.processWorldChunkData = () => calls.push('destination collisions')
    const processing = processor.processResponse([
        {t: 7, d: {id: 1, name: 'Main Continent', size: 1024, environment: {type: 'outdoor'}}},
        {t: 51, d: {}}, // Slow asset loading yields to joystick and render events.
        {t: 9, d: {}},
        {t: 60, d: {id: 1, x: 966, y: 0, z: 1004, departure: false}},
    ])
    assert.equal(player.worldTransitionPending, true)
    await Promise.resolve() // Finish covering the old world before NPC loading pauses the response.
    player.startCombatApproach({worldId: 1, id: 2, tp: 'M', range: 6, run: true})
    player.startMove('R', 0)
    player.moveToPoint(2, 3)
    player.stopMove()
    player.onFrame(2, Date.now())
    assert.equal(calls.includes('move'), false)
    assert.equal(calls.includes('stop input'), false)
    assert.deepEqual(player.myChar.pos, {x: 96, y: 0, z: 82})
    release()
    await processing
    assert.ok(calls.includes('approach'))
    assert.equal(player.worldTransitionPending, true)
    assert.equal(player.myChar.pos.x, 966)
    assert.ok(calls.indexOf('destination collisions') < calls.indexOf('render world'))
    player.startMove('R', 0)
    assert.equal(calls.includes('move'), false)
    afterRender.shift()()
    assert.equal(player.worldTransitionPending, false)
    player.startMove('R', 0)
    assert.equal(calls.at(-1), 'move')

    // A callback from an earlier transition must not unlock a newer one.
    processor.processCharacterTeleport({id: 1, x: 967, y: 0, z: 1004, departure: false})
    player.beginWorldTransition()
    afterRender.shift()()
    assert.equal(player.worldTransitionPending, true)

    // A cave can render several frames before the baked destination is available.
    lights.indoor = true
    worldLoading.value = true
    lights.destinationShadersPending = true
    let warmups = 0, finish
    lights.warmUpDestinationShaders = () => {
        warmups++
        lights.destinationShadersPending = false
        return new Promise(resolve => {finish = resolve})
    }
    processor.processCharacterTeleport({id: 1, x: 100, y: 2, z: 84, departure: false})
    const arrival = afterRender.shift()
    arrival()
    arrival()
    assert.equal(player.worldTransitionPending, true)
    markCavernReady()
    assert.equal(warmups, 0)
    arrival()
    arrival()
    assert.equal(warmups, 1)
    assert.equal(player.worldTransitionPending, true)
    finish()
    await new Promise(resolve => setImmediate(resolve))
    arrival()
    assert.equal(player.worldTransitionPending, false)
})
