const {test} = require('node:test')
const assert = require('node:assert/strict')
const {resolve, join} = require('node:path')
const {readFileSync, readdirSync} = require('node:fs')
const server = resolve(__dirname, '../../../server/darkenlight_server')
require(join(server, 'node_modules/ts-node')).register({project: join(server, 'tsconfig.json'), transpileOnly: true})
const {ObjectId, EJSON} = require(join(server, 'node_modules/bson'))
const {LocalGameStorage, parseSave, restoreCharacterSave} = require(join(server, 'src/db/localStorage.ts'))
const {decodeMapPng, browserPlatform} = require('../src/local/browserPlatform.ts')
const {nodePlatform} = require(join(server, 'src/runtime/nodePlatform.ts'))

test('local repositories preserve BSON identities, dates, projections and conditional writes', async () => {
    let saved
    const store = new LocalGameStorage('world-v1', {}, async value => { saved = value })
    const call = (method, ...args) => store.execute({collection: 'characters', method, args})
    const created = new Date('2026-01-01T00:00:00Z')
    const id = await call('insert', {name: 'Hero.*', created, bank: {items: []}})
    assert(id instanceof ObjectId)
    assert.equal((await call('findByAtt', 'name', 'hero.*')).length, 1)
    assert.equal((await call('findByAtt', 'name', 'hero')).length, 0)
    const player = new ObjectId()
    assert.equal(await call('update', id, {player}, {$or: [{player: {$exists: false}}, {player: null}]}), true)
    assert.equal(await call('update', id, {player: new ObjectId()}, {$or: [{player: {$exists: false}}, {player: null}]}), false)
    const projected = await call('findByOid', id, {bank: 1})
    assert.deepEqual(Object.keys(projected).sort(), ['_id', 'bank'])
    const record = await call('findByOid', id)
    record.name = 'external mutation'
    assert.equal((await call('findByOid', id)).name, 'Hero.*')
    assert.equal(await call('nextId', 'darkenlight.items'), 1)
    assert.equal(await call('nextId', 'darkenlight.items'), 2)
    await store.flush()
    const restored = new LocalGameStorage('world-v1', parseSave(saved, 'world-v1'), async () => {})
    const restoredRecord = await restored.execute({collection: 'characters', method: 'findByOid', args: [id]})
    assert(restoredRecord.player.equals(player))
    assert.equal(restoredRecord.created.toISOString(), created.toISOString())
    assert.throws(() => parseSave(saved, 'other-world'), /different world version/)
})

test('local saves serialize writes, retain failed writes for retry, and preserve changes made during a write', async () => {
    let rejectFirst = true
    const snapshots = []
    const store = new LocalGameStorage('world', {}, async value => {
        if (rejectFirst) { rejectFirst = false; throw new Error('disk full') }
        snapshots.push(EJSON.parse(value))
        if (snapshots.length === 1) await store.execute({collection: 'characters', method: 'insert', args: [{id: 2}]})
    })
    await store.execute({collection: 'characters', method: 'insert', args: [{id: 1}]})
    await assert.rejects(store.flush(), /disk full/)
    await store.flush()
    await store.flush()
    assert.equal(snapshots[0].collections.characters.length, 1)
    assert.equal(snapshots[1].collections.characters.length, 2)
})

test('character saves exclude world definitions and reload the unchanged base world', async () => {
    let serialized
    const base = {worlds: [{id: 1, name: 'Authored world', trees: ['base']}], bots: [{id: 1}], containers: [{id: 1}], counters: [{_id: 'items', seq: 50}]}
    const store = new LocalGameStorage('world', base, async value => { serialized = value })
    await store.execute({collection: 'worlds', method: 'update', args: [undefined, {name: 'Session-only change'}]})
    await store.execute({collection: 'characters', method: 'insert', args: [{name: 'Hero', inventory: {items: [{id: 51}]}}]})
    await store.flush()
    const save = EJSON.parse(serialized)
    assert.deepEqual(Object.keys(save.collections).sort(), ['characters', 'counters'])
    assert.equal(serialized.includes('Authored world'), false)
    const restored = restoreCharacterSave(base, serialized, 'world')
    assert.deepEqual(restored.worlds, base.worlds)
    assert.equal(restored.characters[0].name, 'Hero')
    assert.equal(restored.counters[0].seq, 50)
    assert.throws(() => parseSave(EJSON.stringify({...save, collections: {...save.collections, worlds: base.worlds}}), 'world'), /unsupported/)
})

test('GM containers keep separate inventories when placed, rotated, saved and removed', async ({mock}) => {
    const {Repository} = require(join(server, 'src/db/repo.ts'))
    const {ContainerRepo} = require(join(server, 'src/db/repositories/containers.ts'))
    const {GmManager} = require(join(server, 'src/gm/gmManager.ts'))
    const {GameManager} = require(join(server, 'src/game/game.ts'))
    const {StaticObject, StaticObjectsManager} = require(join(server, 'src/world/statics/staticObjects.ts'))
    const {staticContainers} = require(join(server, 'src/world/statics/staticContainers.ts'))
    await Repository.initialize(new LocalGameStorage('containers', {containers: []}, async () => {}))
    const world = {size: 16, chars: new Map(), getChunkByCoords() {},
        addStaticObject(obj) {this.staticObjectsManager.addStaticObject(obj)},
        removeStaticObjectInstance(obj) {this.staticObjectsManager.removeStaticObjectInstance(obj)},
    }
    const manager = world.staticObjectsManager = new StaticObjectsManager(world)
    const messages = []
    mock.method(GameManager, 'addMessage', (_, message) => messages.push(message.d))
    const ids = new Set()
    for (const type of staticContainers.keys()) {
        const pos = {type, x: 4, z: 5}
        await GmManager.staticEdit('ADD_OBJECT', [pos], world)
        const object = manager.staticObjects.at(-1)
        const id = object.metadata.containerId
        assert.deepEqual((await ContainerRepo.load(id)).items, [])
        ids.add(id)
        await GmManager.staticEdit('UPDATE_OBJECT', [{...pos, meta: {facing: '-X', containerId: 'invalid'}}], world)
        assert.deepEqual(StaticObject.fromString(object.toString()).metadata, {facing: '-X', containerId: id})
    }
    assert.equal(ids.size, staticContainers.size)
    const {type, x, z, metadata} = manager.staticObjects[0]
    await GmManager.sendStaticDeleteInfo({}, x, z, world, type)
    assert.equal(messages.at(-1).barrelCount, 1)
    await GmManager.sendStaticDeleteInfo({}, x, z, world)
    assert.equal(messages.at(-1).barrelCount, ids.size)
    await GmManager.staticEdit('REMOVE_ON_TILE', [{type, x, z}], world)
    assert.equal(await ContainerRepo.load(metadata.containerId), null)
    for (const object of manager.staticObjects) assert.ok(await ContainerRepo.load(object.metadata.containerId))
})

test('withdrawing from a barrel and depositing into a chest persists both sides of the transfer across logins', async () => {
    const {GameCharacter} = require(join(server, 'src/character/character.ts'))
    const {ItemCodebook} = require(join(server, 'src/character/items/codebook/codebook.ts'))
    const {InventoryDocument} = require(join(server, 'src/db/documents/items.ts'))
    const {Repository} = require(join(server, 'src/db/repo.ts'))
    const {CharacterRepo} = require(join(server, 'src/db/repositories/characters.ts'))
    const {ContainerRepo} = require(join(server, 'src/db/repositories/containers.ts'))
    const {ContainerManager} = require(join(server, 'src/world/containers/containerManager.ts'))
    const {StaticObjectIds} = require(join(server, 'src/world/statics/staticObjectsCb.ts'))
    ItemCodebook.initialize()

    const char = new GameCharacter()
    char._id = new ObjectId()
    const [foodBarrel, emptyBarrel, otherBarrel] = Array.from({length: 3}, () => new ObjectId())
    const food = {id: 10, cbId: 351, cbType: 'R', cbName: 'bread-with-garlic', qty: 10}
    const bandages = {id: 11, cbId: 1, cbType: 'R', cbName: 'bandages', qty: 100}
    const base = {containers: [
        {_id: foodBarrel, items: [food]}, {_id: emptyBarrel, items: []}, {_id: otherBarrel, items: [bandages]},
    ]}
    const legacy = EJSON.stringify({schemaVersion: 2, contentId: 'world', collections: {
        characters: [{_id: char._id, inventory: {items: []}}], counters: [],
    }})
    char.world = {chars: new Map(), staticObjects: [foodBarrel, emptyBarrel].map(id => ({
        x: 0, z: 0, type: id === foodBarrel ? StaticObjectIds.CAMP_BARREL : 317, metadata: {containerId: String(id)},
    }))}
    let saved = legacy
    const login = async (contents = saved) => {
        const store = new LocalGameStorage('world', base, async value => { saved = value }, contents)
        await Repository.initialize(store)
        return store
    }
    const barrelItems = async id => (await ContainerRepo.load(String(id))).items

    let store = await login()
    assert.deepEqual(await barrelItems(foodBarrel), [food])
    await ContainerManager.processAction(char, String(foodBarrel), 'WITHDRAW', food.id)
    await store.close()
    assert.deepEqual(parseSave(saved, 'world').containers, [{_id: foodBarrel, items: []}])

    store = await login()
    assert.deepEqual(await barrelItems(foodBarrel), [])
    char.inventory.items = InventoryDocument.toItems((await CharacterRepo.findByOid(char._id)).inventory)
    assert.equal(char.inventory.getItemById(food.id)?.qty, 10)
    await ContainerManager.processAction(char, String(foodBarrel), 'WITHDRAW', food.id)
    assert.equal(char.inventory.getItemById(food.id)?.qty, 10)
    await ContainerManager.processAction(char, String(emptyBarrel), 'DEPOSIT', food.id)
    await store.close()

    await login()
    assert.deepEqual(await barrelItems(foodBarrel), [])
    assert.deepEqual(await barrelItems(otherBarrel), [bandages])
    assert.equal((await barrelItems(emptyBarrel))[0].qty, 10)
    assert.deepEqual((await CharacterRepo.findByOid(char._id)).inventory.items, [])
    await login(null)
    assert.deepEqual(await barrelItems(foodBarrel), [food])
    assert.deepEqual(await barrelItems(emptyBarrel), [])
})

test('web saves restore quest progress and counters on a changed world export', async () => {
    const character = {
        _id: new ObjectId(), name: 'Source Miner', class: 'MYSTIC',
        gameData: {world: 1}, skillSet: {}, equipSet: {}, inventory: {items: []},
        story: {escapeQuest: 'completed', mineCleanup: 'completed'}, spawnStates: [{worldId: 1}],
    }
    const save = {schemaVersion: 2, contentId: 'old', collections: {
        characters: [character], counters: [{_id: 'items', seq: 100}],
    }}
    const base = {worlds: [{id: 1}], counters: [{_id: 'items', seq: 150}]}
    let updated
    const restored = new LocalGameStorage('current', base, async value => { updated = value }, EJSON.stringify(save), true)
    assert.equal(restored.worldChanged, true)
    const all = collection => restored.execute({collection, method: 'findAll', args: []})
    assert.deepEqual((await all('characters'))[0], character)
    assert.deepEqual(await all('worlds'), base.worlds)
    assert.equal((await all('counters'))[0].seq, 150)
    await restored.execute({collection: 'counters', method: 'nextId', args: ['items']})
    await restored.flush()
    assert.equal(parseSave(updated, 'current').counters[0].seq, 151)
    assert.throws(() => new LocalGameStorage('current', base, async () => {}, EJSON.stringify({...save, schemaVersion: 3}), true), /unsupported/)
    assert.throws(() => new LocalGameStorage('current', base, async () => {}, EJSON.stringify(save)), /different world version/)
})

test('changed worlds preserve valid positions, move blocked characters and recover from removed maps', async t => {
    const {CharactersManager} = require(join(server, 'src/character/charManager.ts'))
    const {GameManager} = require(join(server, 'src/game/game.ts'))
    const {Repository} = require(join(server, 'src/db/repo.ts'))
    const old = GameManager.worlds
    t.after(() => { GameManager.worlds = old })
    const blockMap = []
    blockMap[952] = []
    blockMap[952][996] = {type: 3}
    const camp = {id: 1, size: 1024, mapData: {blockMap}, trees: [], staticObjectBlockedTiles: [],
        buildingManager: {blockedTiles: []}, npcManager: {isTileBlocked: () => false}, environment: {type: 'outdoor'}}
    GameManager.worlds = new Map([[1, camp]])
    const character = {_id: new ObjectId(), gameData: {world: 1, x: 952.1, z: 996, hp: 77}}
    const storage = new LocalGameStorage('current', {characters: [character]}, async () => {})
    await Repository.initialize(storage)
    const position = async () => (await storage.execute({collection: 'characters', method: 'findAll', args: []}))[0].gameData
    await CharactersManager.restorePosition(character)
    assert.deepEqual(await position(), character.gameData)
    camp.trees[952] = {996: {}}
    blockMap[952][997] = {type: 3}
    await CharactersManager.restorePosition(character)
    assert.deepEqual(await position(), {world: 1, x: 952, z: 997, hp: 77, escapedStarterMine: true})
    character.gameData.world = 42
    delete camp.trees[952]
    await CharactersManager.restorePosition(character)
    assert.deepEqual(await position(), {world: 1, x: 952, z: 996, hp: 77, escapedStarterMine: true})
    GameManager.worlds.clear()
    await assert.rejects(CharactersManager.restorePosition(character), /requires migration/)
})

test('a failed starter mine run resets on local runtime startup and preserves the same character', async t => {
    const {startGameRuntime} = require(join(server, 'src/runtime/gameRuntime.ts'))
    const {CharacterDocument} = require(join(server, 'src/db/documents/characterDoc.ts'))
    const {GameManager} = require(join(server, 'src/game/game.ts'))
    const {GameProcessor} = require(join(server, 'src/processor/gameProcessor.ts'))
    const {BotManager} = require(join(server, 'src/bot/botManager.ts'))
    const {StoryManager} = require(join(server, 'src/game/storyManager.ts'))
    const {CharacterDeath} = require(join(server, 'src/network/messages.ts'))
    const mine = {id: 2, getHighestOccupiedPos: () => 0}
    const oldMine = GameManager.worlds.get(mine.id)
    t.after(() => {
        if (oldMine) GameManager.worlds.set(mine.id, oldMine)
        else GameManager.worlds.delete(mine.id)
    })
    const initializeWorld = t.mock.method(GameManager, 'initialize', async () => GameManager.worlds.set(mine.id, mine))
    const restoreMine = t.mock.method(StoryManager, 'restoreMineExit', () => {})
    t.mock.method(BotManager, 'initialize', async () => {})
    t.mock.method(GameProcessor, 'initialize', () => {})

    const fallen = {
        _id: new ObjectId(), id: 8, name: 'Test Miner', class: 'MYSTIC', gender: 'F', created: new Date(),
        gameData: {world: 2, x: 104, z: 82, hp: 0, mp: 0, st: 7, emeralds: 20, deadAt: 1},
        story: {awakening: 'complete', escapeQuest: 'passageOpened', ulrik: 'helped', mineExitStone: {from: {x: 105, z: 82}, to: {x: 106, z: 82}}},
        skillSet: {stavesAndWands: {rank: 2, experience: 400}}, equipSet: {}, inventory: {items: [{id: 15}]},
        bank: {items: [{id: 16}]}, monsterExperience: {Spiders: 10}, companionBotIds: [1], gameTimeMs: 12000,
        mapExploration: {2: {'0:0': 'mine'}}, spawnStates: [{worldId: 2}], resourceStates: [{worldId: 2}],
    }
    const bandageBarrel = new ObjectId()
    const containers = [{_id: bandageBarrel, items: [{id: 20, cbId: 1, cbType: 'R', cbName: 'bandages', qty: 100}]}]
    const start = async character => {
        let persisted = null
        const save = EJSON.stringify({schemaVersion: 2, contentId: 'intro-test', collections: {
            characters: [character], containers: [{_id: bandageBarrel, items: []}],
        }})
        const storage = new LocalGameStorage('intro-test', {containers}, async value => { persisted = value }, save)
        await startGameRuntime(nodePlatform, storage, {restoreStoryWorld: true})
        const [record] = await storage.execute({collection: 'characters', method: 'findAll', args: []})
        const barrel = await storage.execute({collection: 'containers', method: 'findByOid', args: [bandageBarrel]})
        return {record, persisted, barrel}
    }

    const {record, persisted, barrel} = await start({...fallen, godmode: true, gmNoAggro: false, skipTeleportConfirmation: true})
    assert.ok(persisted, 'The restart is saved before login')
    assert.deepEqual(barrel.items, containers[0].items)
    assert.equal(parseSave(persisted, 'intro-test').containers, undefined)
    assert.ok(record._id.equals(fallen._id))
    assert.deepEqual([record.id, record.name, record.class, record.gender], [8, 'Test Miner', 'MYSTIC', 'F'])
    assert.deepEqual(record.story, {awakening: 'pending'})
    assert.deepEqual([record.gameData.world, record.gameData.x, record.gameData.z], [2, 96, 71])
    assert.ok(record.gameData.hp > 0)
    assert.equal(record.gameData.deadAt, undefined)
    assert.equal(record.gameData.emeralds, 0)
    assert.equal(record.skillSet.wands.rank, 1)
    assert.equal(record.skillSet.staves.rank, 1)
    assert.equal(record.equipSet.weapon, undefined)
    assert.deepEqual(record.inventory.items, [])
    assert.deepEqual(record.bank.items, [])
    assert.deepEqual(record.monsterExperience, {})
    assert.deepEqual(record.companionBotIds, [])
    assert.deepEqual(record.mapExploration, {})
    assert.equal(record.gameTimeMs, 0)
    assert.deepEqual(initializeWorld.mock.calls[0].arguments, [undefined, undefined])
    assert.equal(restoreMine.mock.calls[0].arguments[0], undefined)

    const char = CharacterDocument.toCharacter(record)
    assert.equal(char.godmode, true)
    assert.equal(char.gmNoAggro, false)
    assert.equal(char.skipTeleportConfirmation, true)
    assert.equal(char.isGM(), false)
    char.conn = {peer: {staticWorldMaps: true}}
    char.data.hp = 0
    assert.deepEqual(new CharacterDeath(char).d, {id: 8, restartStarterMine: true})
    char.respawn(true)
    assert.equal(char.data.hp, 0)
    char.escapedStarterMine = true
    assert.deepEqual(new CharacterDeath(char).d, {id: 8})

    const revisiting = {...fallen, mapExploration: {1: {'0:0': 'surface'}, ...fallen.mapExploration}}
    const normalDeath = await start(revisiting)
    assert.deepEqual(normalDeath.record.story, fallen.story)
    assert.deepEqual(normalDeath.barrel.items, [])
    assert.equal(normalDeath.persisted, null)
    assert.deepEqual(initializeWorld.mock.calls[1].arguments, [fallen.spawnStates, fallen.resourceStates])
    assert.deepEqual(restoreMine.mock.calls[1].arguments[0], fallen.story)
})

test('browser PNG decoding preserves every authored map pixel from the Node decoder', async () => {
    const directory = join(server, 'assets/maps')
    for (const file of readdirSync(directory).filter(name => /_map_(height|terrain|gathering|surface)\.png$/.test(name))) {
        const bytes = readFileSync(join(directory, file))
        const expected = await nodePlatform.decodePng(bytes)
        const actual = decodeMapPng(bytes)
        assert.equal(actual.width, expected.width, file)
        assert.equal(actual.height, expected.height, file)
        assert.deepEqual(actual.data, new Uint8Array(expected.data), file)
        const platform = browserPlatform({readFile: async () => bytes, writeFile: async () => {}})
        const encoded = await platform.encodePng(actual)
        assert.deepEqual((await nodePlatform.decodePng(encoded)).data, Buffer.from(expected.data), file)
    }
})

test('browser and Node password providers accept one another\'s bcrypt hashes', async () => {
    const browser = browserPlatform({readFile: async () => new Uint8Array(), writeFile: async () => {}})
    assert(await browser.checkPassword('runtime-test', await nodePlatform.hashPassword('runtime-test')))
    assert(await nodePlatform.checkPassword('runtime-test', await browser.hashPassword('runtime-test')))
    assert.equal(await browser.checkPassword('wrong', await nodePlatform.hashPassword('runtime-test')), false)
})
