const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const {humanModelFixture, humanEntries} = require('./humanModelFixture.cjs')
const assert = require('node:assert/strict')
const {test} = require('node:test')

function loadModule(file, dependencies) {
    return loadTsWithStubs('src/' + file, dependencies, ['./worldMessageHandlers'])
}

test('visible Blood Lust plays and logs once per cast while buffs update each recipient independently', async () => {
    const log = []
    const sounds = []
    const t = (key, params) => key === 'activityLog.monsterSkill' ? [params.caster, params.skill] : key
    const deps = {
        '@/i18n': {t}, '@/data/myPlayer': {MyPlayer: {worldId: 7}},
        '@/data/activityLogManager': {ActivityLogManager: {add: entry => log.push(entry)}},
        '@/babylon/audio/audioManager': {AudioManager: {playBloodLustSound: pos => sounds.push(pos)}},
        '@/babylon/npc/npcManager': {NpcManager: {guards: new Map()}},
    }
    deps['@/data/affects'] = loadModule('data/affects.ts', deps)
    const {Monster} = loadModule('babylon/monsters/monster.ts', deps)
    deps['@/babylon/monsters/monsterManager'] = loadModule('babylon/monsters/monsterManager.ts', deps)
    const {MonsterManager} = deps['@/babylon/monsters/monsterManager']
    const {MessageProcessor} = loadModule('network/messageProcessor.ts', deps)
    const monster = (name, insideView) => Object.assign(Object.create(Monster.prototype), {
        mobType: {name}, insideView, nameDisplayTime: 0, publiclyVisibleAffects: new Map(),
    })
    const leader = monster('Leader', true)
    leader.pos = {x: 12, y: 0, z: 7}
    const hunter = monster('Hunter', false)
    MonsterManager.monsters.set(1, leader)
    MonsterManager.monsters.set(2, hunter)
    const cast = (id, worldId) => ({t: 123, d: {id, worldId, skill: 'bloodLust'}})
    const buff = (tgt, p) => ({t: 45, d: {tp: 'M', id: 12, tgt, p}})
    await MessageProcessor.processResponse([cast(1, 8), cast(2, 7), cast(1, 7), buff(1, 1), buff(2, 1)])
    assert.deepEqual(log, [['Leader', 'affects.bloodLustName']])
    assert.deepEqual(sounds, [leader.pos])
    assert.equal(leader.nameDisplayTime, 0)
    assert.equal(hunter.nameDisplayTime, 0)
    assert.ok(leader.bloodLustStartedAt > 0)
    assert.equal(hunter.publiclyVisibleAffects.get(12).p, 1)
    await MessageProcessor.processResponse([buff(1, 0)])
    assert.equal(leader.publiclyVisibleAffects.has(12), false)
    assert.equal(leader.bloodLustStartedAt, 0)
    leader.consumePubliclyVisibleAffects([{tp: 12, p: 1}])
    assert.equal(leader.publiclyVisibleAffects.has(12), true)
    assert.equal(leader.nameDisplayTime, 0)
    leader.consumePubliclyVisibleAffects([])
    assert.equal(leader.publiclyVisibleAffects.has(12), false)
    assert.equal(hunter.publiclyVisibleAffects.has(12), true)
    assert.deepEqual(sounds, [leader.pos])
})

test('a second party selection inspects the companion stats, inventory and skills and ignores stale replies', async () => {
    const sent = []
    const companion = {id: -3, worldId: 7, name: 'Eira', gender: 'F', equipSet: new Map([['BODY', {id: 42}]])}
    const targeting = {
        selectedCharacterId: {value: null},
        setSelectedTarget(character) { this.selectedCharacterId.value = character.id },
    }
    const deps = {
        vue: require('vue'),
        '@/data/myPlayer': {MyPlayer: {worldId: 7, myChar: {id: 1}, isDead: {value: false}}},
        '@/gui/targettingManager': {TargetingManager: targeting},
        '@/babylon/character/characterManager': {CharacterManager: {characters: new Map([[companion.id, companion]])}},
        '@/network/connector': {Connector: {sendMessage: msg => sent.push(msg)}},
        '@/network/messages': loadModule('network/messages.ts', {}),
    }
    deps['@/data/partyManager'] = loadModule('data/partyManager.ts', deps)
    const {PartyManager: party} = deps['@/data/partyManager']
    const {MessageProcessor} = loadModule('network/messageProcessor.ts', deps)
    const details = {inventory: [{id: 54}], gold: 9, combat: {str: 27}, skillSet: {bows: {rank: 2, experience: 340}},
        skillCaps: {bows: 3}, gameClass: {key: 'FIGHTER', name: 'Fighter'}, monsterKnowledge: []}
    const reply = id => MessageProcessor.processResponse([{t: 125, d: {id, ...details}}])
    party.receiveState({leaderId: 1, members: [companion]})
    await party.selectMember(-3)
    assert.equal(targeting.selectedCharacterId.value, -3)
    assert.equal(party.inspectedMember.value, null)
    assert.equal(sent.length, 0)
    await party.selectMember(-3)
    assert.deepEqual(sent.map(msg => [msg.t, msg.d]), [[85, {targetId: -3}]])
    assert.equal(party.inspectedMember.value.equipSet.get('BODY').id, 42)
    await reply(9)
    assert.equal(party.inspectedMember.value.details, undefined)
    await reply(-3)
    assert.deepEqual(party.inspectedMember.value.details, {id: -3, ...details})
    party.receiveState(null)
    await reply(-3)
    assert.equal(party.inspectedMember.value, null)
})

test('monster aggro message routes to the private overlay alert', async () => {
    const calls = []
    const {MessageProcessor: processor} = loadModule('network/messageProcessor.ts', {
        '@/gui/overlay/overlayManager': {OverlayManager: {addMonsterAggroAlert(data) {calls.push(data)}}},
    })
    const data = {id: 42, worldId: 7}
    await processor.processResponse([{t: 97, d: data}])
    assert.deepEqual(calls, [data])
})

test('autoattack retargeting highlights the replacement without sending an attack', async () => {
    const makeMonster = id => ({id, getObjectType: () => 'M', getRelationToMyPlayer: () => 'ENEMY'})
    const killed = makeMonster(10)
    const replacement = makeMonster(11)
    const myPlayer = {worldId: 7, isDead: {value: false}, myChar: {autoAttackTarget: null}}
    const selections = [], outgoing = []
    const dependencies = {
        '@babylonjs/core': require('babylonjs'),
        vue: {ref: value => ({value})},
        '@/data/myPlayer': {MyPlayer: myPlayer},
        '@/babylon/world/groundItemsManager': {GroundItemsManager: {selectItem() {}}},
        '@/gui/overlay/overlayManager': {OverlayManager: {targetSelected: target => selections.push(target)}},
        '@/gui/actionButtonsManager': {ActionButtonsManager: {isButtonToggled: () => true}},
        '@/data/actions/characterActions': {CharacterActions: {AUTO_ATTACK: {}}},
        '@/network/connector': {Connector: {sendMessage: message => outgoing.push(message)}},
        '@/network/messages': {SelectAutoAttackTarget: class {}},
        '@/utils/utils': {Utils: {getAttackTargetByTypeAndId: (type, id) => type === 'M' && id === 11 ? replacement : null}},
    }
    const {TargetingManager} = loadModule('gui/targettingManager.ts', dependencies)
    const {MessageProcessor} = loadModule('network/messageProcessor.ts', {...dependencies, '@/gui/targettingManager': {TargetingManager}})
    const retarget = (worldId = 7) => MessageProcessor.processResponse([{t: 117, d: {worldId, killedId: killed.id, targetId: replacement.id}}])

    TargetingManager.selectedTarget = makeMonster(12)
    await retarget()
    TargetingManager.selectedTarget = null
    await retarget(8)
    TargetingManager.selectionClearedByClick = true
    await retarget()
    assert.deepEqual(selections, [])

    TargetingManager.selectionClearedByClick = false
    await retarget()
    assert.equal(TargetingManager.selectedTarget, replacement)
    assert.deepEqual(selections, [replacement])
    assert.deepEqual(outgoing, [])
    assert.equal(myPlayer.myChar.autoAttackTarget, null)
})

test('monster colors interpolate through the enemy orange and clamp to the power limits', () => {
    const {getMonsterDangerColor, getRelationColor} = loadModule('gui/combatColors.ts', {})
    assert.equal(getMonsterDangerColor(0), '#ffe04c')
    assert.equal(getMonsterDangerColor(0.2), '#ffe04c')
    assert.equal(getMonsterDangerColor(0.6), '#f8b851')
    assert.equal(getMonsterDangerColor(1), getRelationColor('ENEMY'))
    assert.equal(getMonsterDangerColor(2), '#e65844')
    assert.equal(getMonsterDangerColor(3), '#dc2032')
    assert.equal(getMonsterDangerColor(9), '#dc2032')
})

test('danger colors and skulls arrive with spawns and update only in the current world', async () => {
    const monster = {}
    const {MessageProcessor: processor} = loadModule('network/messageProcessor.ts', {
        '@/gui/combatColors': loadModule('gui/combatColors.ts', {}),
        '@/data/monsterCatalog': {MonsterCatalog: {get() {}}},
        '@/babylon/monsters/monsterManager': {MonsterManager: {addMonster() {}, monsters: new Map([[42, monster]])}},
        '@/data/myPlayer': {MyPlayer: {worldId: 7}},
    })
    processor.addMonster({id: 42, skulls: 2, powerRatio: 3})
    assert.equal(monster.skulls, 2)
    assert.equal(monster.dangerColor, '#dc2032')
    await processor.processResponse([{t: 98, d: {worldId: 8, monsters: [{id: 42, skulls: 0, powerRatio: 1}]}}])
    assert.equal(monster.skulls, 2)
    assert.equal(monster.dangerColor, '#dc2032')
    await processor.processResponse([{t: 98, d: {worldId: 7, monsters: [{id: 42, skulls: 0, powerRatio: 1}]}}])
    assert.equal(monster.skulls, 0)
    assert.equal(monster.dangerColor, '#f08f56')
    processor.addMonster({id: 42, alignment: 'neutral'})
    assert.equal(monster.dangerColor, undefined)
})

test('monster spawn forwards initial aggro and the server-selected weapon model', async () => {
    const renderData = []
    const monsters = new Map([[42, {}], [43, {}]])
    const {MessageProcessor} = loadModule('network/messageProcessor.ts', {
        '@/babylon/monsters/monsterManager': {MonsterManager: {addMonster(...args) {renderData.push(args.slice(-2))}, monsters}},
        '@/data/monsterCatalog': {MonsterCatalog: {get() {}}},
    })
    const spawn = {id: 42, tp: 70, x: 2, z: 3, hpp: 100}
    await MessageProcessor.processResponse([
        {t: 3, d: {...spawn, weaponModelId: 550, hasAggro: true, aggroOnYou: true, aggroCharacterId: 1}},
        {t: 3, d: {...spawn, id: 43, tp: 71}},
    ])
    assert.deepEqual(renderData, [[550, true], [undefined, false]])
    assert.equal(monsters.get(42).aggroOnYou, true)
    assert.equal(monsters.get(42).aggroCharacterId, 1)
    assert.equal(monsters.get(43).aggroOnYou, false)
})

test('party reveals track retargeting and membership without duplicating a selected mob', async () => {
    const party = {state: {value: {members: [{id: 1}, {id: 2}]}}}
    const targeting = {selectedTarget: null}
    const deps = {
        '@/data/myPlayer': {MyPlayer: {worldId: 7, myChar: {id: 1}}},
        '@/data/partyManager': {PartyManager: party},
        '@/gui/targettingManager': {TargetingManager: targeting},
    }
    const {MonsterManager: manager} = deps['@/babylon/monsters/monsterManager'] = loadModule('babylon/monsters/monsterManager.ts', deps)
    const {MessageProcessor} = loadModule('network/messageProcessor.ts', deps)
    const reveals = []
    const ids = () => {
        manager.collectAggroReveals(reveals)
        return reveals.map(mob => mob.id)
    }
    const attack = (id, aggroCharacterId, worldId = 7) => MessageProcessor.processMonsterAggroChanged({
        id, worldId, hasAggro: true, aggroOnYou: aggroCharacterId === 1, aggroCharacterId,
    })
    for (const id of [10, 11, 12, 13, 14]) {
        manager.monsters.set(id, {id, model: {setHasAggro() {}}})
        if (id !== 14) manager.visibleMonsters.add(id)
        attack(id, id === 10 ? 1 : id === 13 ? 3 : 2)
    }
    assert.deepEqual(ids(), [10, 11, 12])
    targeting.selectedTarget = manager.monsters.get(11)
    attack(12, 3, 8)
    assert.deepEqual(ids(), [10, 12])
    targeting.selectedTarget = null
    attack(12, 3)
    assert.deepEqual(ids(), [10, 11])
    party.state.value = null
    assert.deepEqual(ids(), [10])
    party.state.value = {members: [{id: 1}, {id: 3}]}
    assert.deepEqual(ids(), [10, 12, 13])
    attack(12, undefined)
    manager.monsters.delete(13)
    assert.deepEqual(ids(), [10])
    MessageProcessor.processMonsterAggroChanged({worldId: 7, id: 10, hasAggro: false, aggroOnYou: false})
    assert.deepEqual(ids(), [])
})

test('aggro switches update personal threat independently of combat animation in the current world', async () => {
    const model = {setHasAggro(value) {this.hasAggro = value}}
    const monster = {model}
    const {MessageProcessor} = loadModule('network/messageProcessor.ts', {
        '@/babylon/monsters/monsterManager': {MonsterManager: {monsters: new Map([[42, monster]])}},
        '@/data/myPlayer': {MyPlayer: {worldId: 7}},
    })
    const send = (worldId, hasAggro, aggroOnYou = false) => MessageProcessor.processResponse([{t: 118, d: {id: 42, worldId, hasAggro, aggroOnYou}}])
    await send(7, true, true)
    await send(8, false)
    assert.equal(monster.aggroOnYou, true)
    await send(7, true)
    assert.equal(monster.aggroOnYou, false)
    assert.equal(model.hasAggro, true)
    await send(7, false)
    assert.equal(model.hasAggro, false)
})

test('world mutation messages render once through the complete world renderer', async () => {
    const calls = []
    const TreeManager = {addTree(data) {calls.push('addTree'); return data.levelOnly !== true}, removeTreeAt() {calls.push('removeTree')},
        renderTrees() {calls.push('trees')}}
    const StaticsManager = {addObject() {calls.push('addStatic')}, removeObjects() {calls.push('removeStatics')},
        removeObjectAt() {calls.push('removeStatic')}, renderObjects() {calls.push('statics')}}
    const {MessageProcessor: processor} = loadModule('network/messageProcessor.ts', {
        '@/babylon/world/treeManager': {TreeManager},
        '@/babylon/world/statics/staticsManager': {StaticsManager},
        '@/babylon/world/worldRenderer': {WorldRenderer: {renderWorld() {
            calls.push('world'); TreeManager.renderTrees(); StaticsManager.renderObjects()
        }}},
    })
    for (const [type, expected, data] of [[13, 'addTree', {}], [14, 'removeTree', {}],
        [15, 'addStatic', {}], [16, 'removeStatic', {}], [16, 'removeStatics', {objects: []}]]) {
        calls.length = 0
        await processor.processResponse([{t: type, d: data}])
        assert.deepEqual(calls, [expected, 'world', 'trees', 'statics'])
    }
    calls.length = 0
    await processor.processResponse([{t: 13, d: {levelOnly: true}}])
    assert.deepEqual(calls, ['addTree'])
})

test('map-before-login ordering and the asynchronous login barrier remain intact', async () => {
    const {MessageProcessor: processor} = loadModule('network/messageProcessor.ts', {
        '@/GameManager': {GameManager: {started: false}},
    })
    const calls = []
    let resolveLogin
    processor.processWorldData = () => calls.push('map')
    processor.loginResponse = () => new Promise(resolve => {calls.push('login'); resolveLogin = resolve})
    processor.charMove = () => calls.push('move')
    const processing = processor.processResponse([{t: 7}, {t: 2}, {t: 6}])
    assert.deepEqual(calls, ['map', 'login'])
    resolveLogin()
    await processing
    assert.deepEqual(calls, ['map', 'login', 'move'])
})

test('streaming chunks update collisions before scheduling scenery and render world transitions immediately', () => {
    const calls = []
    const noop = () => {}
    const player = {myChar: {}, worldTransitionPending: false}
    const {MessageProcessor: processor} = loadModule('network/messageProcessor.ts', {
        '@/GameManager': {GameManager: {started: true}},
        '@/data/myPlayer': {MyPlayer: player},
        '@/babylon/world/treeManager': {TreeManager: {consumeTrees: noop}},
        '@/babylon/scene/lights': {Lights: {indoor: false}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {
            consumeObjects() {calls.push('collisions')}, resolveStackedStaticPositions: noop,
        }},
        '@/babylon/world/statics/staticFireParticleManager': {StaticFireParticleManager: {flush: noop}},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {consumeBuildings: noop}},
        '@/babylon/world/equipmentDecorationsManager': {EquipmentDecorationsManager: {consume: noop}},
        '@/babylon/world/fightSplatsRenderer': {FightSplatsRenderer: {consumeSplats: noop}},
        '@/babylon/world/worldRenderer': {WorldRenderer: {
            block1: {}, requestStreamingRender() {calls.push('scheduled')}, renderWorld() {calls.push('immediate')},
        }},
    })
    const chunk = {a: [{trees: [], statics: [{}]}], r: []}
    processor.processWorldChunkData(chunk)
    assert.deepEqual(calls, ['collisions', 'scheduled'])
    player.worldTransitionPending = true
    calls.length = 0
    processor.processWorldChunkData(chunk)
    assert.deepEqual(calls, ['collisions', 'immediate'])
})

test('initial nearby equipment data is processed before the first render', async (t) => {
    const calls = []
    const previousWindow = globalThis.window
    globalThis.window = {dispatchEvent: event => calls.push(event.type)}
    t.after(() => {
        if (previousWindow === undefined) delete globalThis.window
        else globalThis.window = previousWindow
    })
    const {MessageProcessor: processor} = loadModule('network/messageProcessor.ts', {
        '@/GameManager': {GameManager: {
            async initializeCharacter() { calls.push('character') },
            async startGame() { calls.push('render') },
        }},
        '@/data/storyManager': {StoryManager: {onWorldReady() {}}},
    })
    processor.processWorldData = () => calls.push('map')
    processor.processWorldChunkData = (_, render) => calls.push(render ? 'live chunk' : 'initial chunk')
    processor.addCharacter = async () => { await Promise.resolve(); calls.push('nearby character') }
    processor.processAddGroundItem = () => calls.push('ground items')
    await processor.processResponse([{t: 7}, {t: 2, d: {char: {}}}, {t: 9}, {t: 5}, {t: 31}])
    assert.deepEqual(calls, ['map', 'character', 'initial chunk', 'nearby character', 'ground items', 'render', 'game:started'])
})

test('a character removed before its asynchronous model assignment does not leave a model behind', async () => {
    let releaseModel, disposals = 0, initializations = 0
    class Character {
        constructor(data) {this.id = data.id; this.model = null}
        async createModel() {
            await new Promise(resolve => {releaseModel = resolve})
            this.model = {removeFromScene() {disposals++}, async initAsync() {initializations++}}
        }
        clearTimedAction() {}
    }
    const {CharacterManager: manager} = loadModule('babylon/character/characterManager.ts', {
        '@/babylon/character/character': {default: Character},
        '@/data/myPlayer': {MyPlayer: {myChar: {autoAttackTarget: null}}},
        '@/gui/targettingManager': {TargetingManager: {selectedTarget: null}},
    })
    manager.isCharInViewport = () => true
    const adding = manager.addCharacter({id: 1})
    manager.removeCharacter(1)
    releaseModel()
    await adding
    assert.equal(disposals, 1)
    assert.equal(initializations, 0)
    assert.equal(manager.characters.size, 0)
})

test('movement confirmations retain pending waypoints without reallocating the queue', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {default: Character} = loadModule('babylon/character/character.ts', {'@babylonjs/core': core})
    const char = Object.create(Character.prototype)
    char.pos = core.Vector3.Zero()
    char.setMoveAngle = () => {}
    const point = x => new core.Vector3(x, 0, 0)
    const queue = [point(1), point(2), point(3)]
    char.serverMoveTargets = queue
    char.syncServerMovement(1, 0, 2, 0, 3, 0)
    assert.equal(char.serverMoveTargets, queue)
    assert.deepEqual(queue.map(p => p.x), [1, 2])
    char.syncServerMovement(2, 0, 3, 0, 4, 0)
    assert.deepEqual(queue.map(p => p.x), [1, 2, 3])
    assert.equal(char.finishServerMovement(2, 0), true)
    assert.deepEqual(queue.map(p => p.x), [1, 2])
    char.clearServerMovementTargets()
    assert.equal(queue.length, 0)
    char.syncServerMovement(20, 0, 21, 0)
    assert.equal(char.pos.x, 20)
    assert.deepEqual(queue.map(p => p.x), [21])
})

test('interrupted bow attacks keep one animation-end observer and cannot restart an inactive clip', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {CharacterModel} = humanModelFixture(core, scene, () => ({
        instantiateModelsToScene: () => humanEntries(core, scene),
    }), {
        '@/data/items/item': {EquipItemSlots: {}, WeaponTypes: {BOW: 'bow'}, WeaponCategories: {AXE: 'axe'},
            EquipSlotModelsCb: {HALBERD: {modelId: 42}}},
        '@/utils/utils': {Utils: {rollDice: () => 0}},
        '@/babylon/animations/animation': {AnimTransition: class {
            constructor(_duration, _from, to) {to.start(false)}
            forceEnd() {}
        }},
    })
    try {
        const model = new CharacterModel({id: 1, pos: core.Vector3.Zero(), insideView: true, equipSet: new Map(),
            getModelHeight: () => 2, isMyChar: () => false, attackAnimationTime: 1000,
            getWeapon: () => ({modelId: 99, slotInfo: {weaponType: 'bow'}})})
        model.snapToParentPosition = () => {}
        await model.initAsync()
        const bow = model.bowAimAnim
        for (let i = 0; i < 200; i++) {
            model.doAttackAnimation()
            assert.equal(model.actualAnim, bow)
            assert.equal(bow.onAnimationEndObservable.observers.length, 1)
        }
        model.actualAnim = model.idleAnim
        bow.stop()
        bow.onAnimationEndObservable.notifyObservers(bow)
        assert.equal(bow.isPlaying, false)
        model.removeFromScene()
        assert.equal(bow.onAnimationEndObservable.hasObservers(), false)
    } finally {
        scene.dispose(); engine.dispose()
    }
})

test('NPC and guard spawn continuations release models removed before assignment', async () => {
    for (const guard of [false, true]) {
        let releaseModel, disposals = 0
        class Npc {
            constructor(data) {this.id = data.id}
            async createModel() {
                await new Promise(resolve => {releaseModel = resolve})
                this.model = {removeFromScene() {disposals++}}
            }
        }
        const {NpcManager: manager} = loadModule('babylon/npc/npcManager.ts', {
            '@/babylon/npc/npc': {Npc, Guard: Npc},
            '@/gui/targettingManager': {TargetingManager: {selectedTarget: null}},
        })
        manager.applyNpcData = () => {}
        await manager.initialize()
        manager.setNpcPosition = () => {}
        const adding = guard ? manager.addGuard({id: 1}) : manager.addNpc({id: 1})
        if (guard) manager.removeGuard(1, false)
        else manager.removeNpc(1)
        releaseModel()
        await adding
        assert.equal(disposals, 1)
        assert.equal(manager.npcs.size + manager.guards.size, 0)
    }
})
