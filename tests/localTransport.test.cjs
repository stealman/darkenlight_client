const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join, resolve} = require('node:path')
const ts = require('typescript')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

function loadConnector(processResponse = async () => {}, clock = Date, player = {}) {
    const transports = []
    class Transport {
        ready = Promise.resolve()
        open = true
        frames = []
        constructor(_mode, saveSlot) { this.saveSlot = saveSlot; transports.push(this) }
        send(frame) { this.frames.push(structuredClone(frame)) }
        async close() { this.open = false }
        async save() {}
    }
    class LoginMsg {
        t = 1
        constructor(login, password, guestName) { Object.assign(this, {login, password, guestName}) }
    }
    const source = readFileSync(join(__dirname, '../src/network/connector.ts'), 'utf8').replaceAll('import.meta.env', '({DEV: false})')
    const exports = {}
    const dependencies = {
        '@/data/myPlayer': {MyPlayer: player},
        '@/network/messages': {LoginMsg},
        '@/data/monsterCatalog': {MonsterCatalog: {reset() {}}},
        '@/network/messageProcessor': {MessageProcessor: {processResponse}},
        './transport': {WebSocketTransport: Transport},
        '@/local/workerTransport': {WorkerTransport: Transport},
    }
    new Function('exports', 'require', 'Date', ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText)(exports, name => dependencies[name] || {}, clock)
    return {connector: exports.Connector, transports}
}

test('an immediate movement stop supersedes throttled movement before the interaction message', () => {
    const {connector} = loadConnector()
    const sent = []
    connector.transport = {send: msg => sent.push(msg.d)}
    connector.lastMoveMessageTime = Date.now()
    connector.sendMoveMessage({t: 5, d: 'moving'})
    assert.deepEqual(sent, [])
    connector.sendMoveMessage({t: 5, d: 'arrived'}, true)
    connector.sendMessage({t: 99, d: 'use'})
    connector.processMessages(Date.now() + 100)
    assert.deepEqual(sent, ['arrived', 'use'])
})

test('mana potion hotbar and inventory use current MP after casting and respect the shared cooldown', () => {
    const sent = []
    const player = {myChar: {mp: 50, maxMp: 50}, isDead: {value: false}, nextPotionUseTime: 0}
    const deps = {
        '@/data/myPlayer': {MyPlayer: player},
        '@/data/inventoryManager': {InventoryManager: {getTotalResourceItemCountByType: id => [1011, 1013].includes(id) ? 1 : 0}},
        '@/network/connector': {Connector: {sendMessage: msg => sent.push(msg)}},
        '@/network/messages': loadTsWithStubs('src/network/messages.ts'),
        '@/gui/onScreenMessageManager': {OnScreenMessageManager: {addMessage() {}}},
        '@/i18n': {t: key => key},
    }
    const consumables = loadTsWithStubs('src/data/items/consumableHelper.ts', deps, ['./consumablesCodebook'])
    const {ActionButtonsManager: manager} = loadTsWithStubs('src/gui/actionButtonsManager.ts', {
        ...deps,
        '@/data/items/consumableHelper': consumables,
        '@/data/items/item': {WeaponCategories: {}},
        '@/data/actions/characterActions': loadTsWithStubs('src/data/actions/characterActions.ts'),
        '@/babylon/audio/audioManager': {AudioManager: {playGuiButtonClick() {}}},
    })
    manager.actionButtons.set(6, {actionBinding: {name: 'MANA_POTION'}})
    manager.onclickActionButton(6)
    assert.equal(sent.length, 0)
    player.myChar.mp = 42.5
    manager.onclickActionButton(6)
    consumables.ConsumableHelper.clickOnConsumeItem(1011)
    player.nextPotionUseTime = Date.now() + 10000
    manager.onclickActionButton(6)
    assert.deepEqual(sent.map(msg => [msg.t, msg.d.cbId]), [[19, 1013], [19, 1011]])
})

test('inventory hotkeys use healing for bandages, camping for any log and a specific item for food and potions', () => {
    const sent = []
    const deps = {
        '@/data/myPlayer': {MyPlayer: {isDead: {value: false}, startHealingAction: () => sent.push('heal')}},
        '@/data/inventoryManager': {InventoryManager: {getTotalResourceItemCountByType: id => [1, 202].includes(id) ? 1 : 0}},
        '@/network/connector': {Connector: {sendMessage: msg => sent.push([msg.t, msg.d.cbId])}},
        '@/network/messages': loadTsWithStubs('src/network/messages.ts'),
        '@/data/items/item': {WeaponCategories: {}},
        '@/data/actions/characterActions': loadTsWithStubs('src/data/actions/characterActions.ts'),
        '@/babylon/audio/audioManager': {AudioManager: {playGuiButtonClick() {}}},
    }
    deps['@/data/items/consumableHelper'] = loadTsWithStubs('src/data/items/consumableHelper.ts', deps, ['./consumablesCodebook'])
    const {ActionButtonsManager: manager} = loadTsWithStubs('src/gui/actionButtonsManager.ts', deps)
    manager.renderActionButtons = manager.notifyBindingsChanged = manager.setActiveAction = () => {}
    const bind = cbId => manager.setInventoryBindingForIndex(7, {cbType: 'R', cbId})
    for (const cbId of [351, 1001, 1012, 1023]) {
        bind(cbId)
        assert.equal(manager.getBoundConsumableCbId(manager.bindings.get(7)), cbId)
    }
    for (const cbId of [1, 201, 220]) assert.equal(manager.getInventoryAction({cbType: 'W', cbId}), null)
    assert.equal(manager.getInventoryAction({cbType: 'R', cbId: 1031}), null)
    const activate = () => {
        manager.actionButtons.set(7, {actionBinding: manager.bindings.get(7)})
        manager.onclickActionButton(7)
    }
    bind(1)
    assert.equal(manager.getBindingActionNameForIndex(7), 'HEAL')
    activate()
    for (let cbId = 201; cbId <= 220; cbId++) {
        bind(cbId)
        assert.equal(manager.getBindingActionNameForIndex(7), 'CAMPING')
    }
    activate()
    assert.deepEqual(sent, ['heal', [20, 202]])
})

test('local hotkeys stay with their save and character even when game IDs are reused', async t => {
    const savedWindow = globalThis.window
    const savedStorage = globalThis.localStorage
    const settings = new Map([['DARKENLIGHT_CHARACTER_1_ACTION_BUTTONS_BINDINGS', '[[1,{"name":"CAMPING","data":{}}]]']])
    globalThis.window = {location: {search: '', hostname: 'localhost'}}
    globalThis.localStorage = {getItem: key => settings.get(key), setItem: (key, value) => settings.set(key, value)}
    t.after(() => { globalThis.window = savedWindow; globalThis.localStorage = savedStorage })

    const {connector} = loadConnector()
    function load(path, dependencies = {}) {
        const exports = {}
        const source = readFileSync(join(__dirname, '../src', path), 'utf8')
        const {outputText} = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}})
        new Function('exports', 'require', outputText)(exports, name => dependencies[name] ?? {})
        return exports
    }
    const classes = load('data/gameClass.ts')
    const inventory = []
    const inventoryModule = {InventoryManager: {inventory,
        getTotalResourceItemCountByType: cbId => inventory.filter(item => item.cbId === cbId).length}}
    const consumables = load('data/items/consumableHelper.ts', {
        './consumablesCodebook': load('data/items/consumablesCodebook.ts'),
        '@/data/inventoryManager': inventoryModule,
    })
    const starterSkills = {burningFlames: {rank: 1}}
    const char = {gameClass: classes.GameClasses.MYSTIC, skillSet: starterSkills}
    const {ActionButtonsManager: manager} = load('gui/actionButtonsManager.ts', {
        '@/data/actions/characterActions': load('data/actions/characterActions.ts'),
        '@/data/gameClass': classes,
        '@/data/inventoryManager': inventoryModule,
        '@/data/items/consumableHelper': consumables,
        '@/data/items/item': {WeaponCategories: {SWORD: 'SWORD', AXE: 'AXE', POLEARM: 'POLEARM', MACE: 'MACE', WAND: 'WAND'}},
        '@/data/myPlayer': {MyPlayer: {myChar: char}},
        '@/network/connector': {Connector: connector},
    })
    manager.renderActionButtons = () => {}
    manager.notifyBindingsChanged = () => {}
    manager.setActiveAction = () => {}
    const profile = {id: 'char-first', name: 'První Mystic'}
    await connector.initialize('play', profile)
    manager.loadBindingsForCharacter(1, profile.name)
    const bindingNames = () => [...manager.bindings].map(([index, binding]) => [index, binding.name])
    const starterBar = [[1, 'BURNING_FLAMES'], [2, 'AUTO_ATTACK'], [3, 'HEAL']]
    assert.deepEqual(bindingNames(), starterBar)
    assert.equal(manager.hasManaPotionAvailable(), false)
    const small = {cbType: 'R', cbId: 1011, imgUrl: 'images/items/resources/potions/mana_small.png'}
    const great = {cbType: 'R', cbId: 1013, imgUrl: 'images/items/resources/potions/mana_great.png'}
    inventory.push(small, great)
    assert.equal(manager.hasManaPotionAvailable(), true)
    assert.equal(manager.getConsumableItemImage(small.cbId), `/${small.imgUrl}`)
    assert.equal(manager.getConsumableItemImage(great.cbId), `/${great.imgUrl}`)

    assert.ok(manager.actionBindingKey.includes(encodeURIComponent(profile.name)))
    manager.bindings.get(1).name = 'MAGIC_ARROW'
    manager.bindings.set(8, {name: 'EQUIP_STORED_WEAPONS', data: {}})
    manager.storeBindings()

    await connector.initialize('play', {id: 'char-second', name: 'Druhý Mystic'})
    manager.loadBindingsForCharacter(1, 'Druhý Mystic')
    assert.deepEqual(bindingNames(), starterBar)
    const oldMystic = ['MAGIC_ARROW', 'AUTO_ATTACK', 'HEALING_SPELL', 'HEAL', 'HEALING_POTION', 'MANA_POTION', 'CAMPING']
    const storeLegacy = names => {
        manager.bindings = new Map(names.flatMap((name, index) => name
            ? [[index + 1, {name, data: name === 'CONSUMABLE_ITEM' ? {cbId: 351} : {}}]] : []))
        manager.storeBindings()
    }
    for (const names of [
        ['AUTO_ATTACK', 'HEAL', 'HEALING_POTION', 'EQUIP_STORED_WEAPONS', 'STAMINA_POTION', 'CONSUMABLE_ITEM', 'CAMPING'],
        [...oldMystic, 'CONSUMABLE_ITEM'],
        [...oldMystic, 'EQUIP_STORED_WEAPONS', 'CONSUMABLE_ITEM'],
        [...oldMystic, null, 'CONSUMABLE_ITEM'],
    ]) {
        storeLegacy(names)
        manager.loadBindingsForCharacter(1, 'Druhý Mystic')
        assert.deepEqual(bindingNames(), starterBar)
    }
    storeLegacy([...oldMystic, 'CONSUMABLE_ITEM'])
    manager.bindings.get(1).toggled = true
    manager.storeBindings()
    manager.loadBindingsForCharacter(1, 'Druhý Mystic')
    assert.equal(manager.bindings.get(1).toggled, true)
    assert.equal(manager.bindings.size, 7)
    assert.ok(!bindingNames().some(([, name]) => name === 'HEALING_SPELL'))

    manager.loadBindingsForCharacter(1, 'Druhý Mystic', true)
    manager.finishIntro()
    assert.deepEqual(bindingNames(), starterBar)
    manager.loadBindingsForCharacter(1, 'Druhý Mystic', false, true)
    assert.deepEqual(bindingNames(), starterBar)
    storeLegacy(['AUTO_ATTACK', 'HEAL'])
    manager.loadBindingsForCharacter(1, 'Druhý Mystic', false, true)
    assert.deepEqual(bindingNames(), [[1, 'AUTO_ATTACK'], [2, 'HEAL']])

    const learn = skill => {
        const previous = char.skillSet
        char.skillSet = {...previous, [skill]: {rank: 1}}
        manager.onSkillsChanged(previous, char.skillSet)
    }
    for (const first of ['magicArrow', 'healingSpell']) {
        char.skillSet = starterSkills
        manager.loadBindingsForCharacter(1, 'Druhý Mystic', true, true)
        learn(first)
        const withArrow = [[1, 'BURNING_FLAMES'], [2, 'MAGIC_ARROW'], [3, 'AUTO_ATTACK'], [4, 'HEAL']]
        assert.deepEqual(bindingNames(), first === 'magicArrow' ? withArrow : [...starterBar, [4, 'HEALING_SPELL']])
        learn(first === 'magicArrow' ? 'healingSpell' : 'magicArrow')
        manager.loadBindingsForCharacter(1, 'Druhý Mystic', false, true)
        assert.deepEqual(bindingNames(), [...withArrow, [5, 'HEALING_SPELL']])
        manager.bindings.delete(2)
        learn('magicArrow')
        assert.equal(manager.bindings.has(2), false)
    }
    char.skillSet = starterSkills
    manager.loadBindingsForCharacter(1, 'Druhý Mystic', true, true)
    const item = {name: 'CONSUMABLE_ITEM', data: {cbId: 351}}
    manager.bindings.set(4, item)
    manager.bindings.set(7, {name: 'CAMPING', data: {}})
    learn('magicArrow')
    assert.equal(manager.bindings.get(5), item)
    assert.equal(manager.bindings.get(7).name, 'CAMPING')
    learn('healingSpell')
    assert.equal(manager.bindings.get(8).name, 'HEALING_SPELL')

    await connector.initialize('play', profile)
    manager.loadBindingsForCharacter(1, profile.name)
    assert.equal(manager.bindings.get(1).name, 'MAGIC_ARROW')
    assert.equal(manager.bindings.get(8).name, 'EQUIP_STORED_WEAPONS')
    await connector.closeConnection()
    assert.equal(connector.localSaveSlot, undefined)
})

test('new weapon skills share one hotkey after auto attack in either purchase order', () => {
    const classes = loadTsWithStubs('src/data/gameClass.ts')
    const char = {gameClass: classes.GameClasses.FIGHTER, isWeaponRanged: () => false}
    const {ActionButtonsManager: manager} = loadTsWithStubs('src/gui/actionButtonsManager.ts', {
        '@/data/actions/characterActions': loadTsWithStubs('src/data/actions/characterActions.ts'),
        '@/data/gameClass': classes,
        '@/data/items/item': {WeaponCategories: {}},
        '@/data/myPlayer': {MyPlayer: {myChar: char}},
    })
    manager.renderActionButtons = manager.notifyBindingsChanged = () => {}
    const names = () => Array.from({length: 10}, (_, i) => manager.getBindingActionNameForIndex(i + 1))
    const both = {powerStrike: {rank: 1}, preciseShot: {rank: 1}}
    for (const [skill, action] of [['powerStrike', 'POWER_STRIKE'], ['preciseShot', 'PRECISE_SHOT']]) {
        manager.bindings.clear()
        manager.setBindingForIndex(3, 'AUTO_ATTACK')
        manager.setBindingForIndex(4, 'HEAL')
        manager.setConsumableBindingForIndex(5, 351)
        manager.setBindingForIndex(8, 'CAMPING')
        const first = {[skill]: {rank: 1}}
        manager.onSkillsChanged({}, first)
        assert.deepEqual(names().slice(2, 8), ['AUTO_ATTACK', action, 'HEAL', 'CONSUMABLE_ITEM', null, 'CAMPING'])
        assert.equal(manager.bindings.get(6).data.cbId, 351)

        const slot = skill === 'powerStrike' ? 4 : 9
        if (slot !== 4) {
            manager.clearBindingForIndex(4)
            manager.setBindingForIndex(slot, action)
        }
        const expected = names()
        expected[slot - 1] = 'WEAPON_SPECIAL_ATTACK'
        manager.onSkillsChanged(first, both)
        assert.deepEqual(names(), expected)
        for (const ranged of [false, true]) {
            char.isWeaponRanged = () => ranged
            assert.equal(manager.getActionForBinding(manager.bindings.get(slot)).name, ranged ? 'PRECISE_SHOT' : 'POWER_STRIKE')
        }
        manager.clearBindingForIndex(slot)
        manager.onSkillsChanged(both, {...both, [skill]: {rank: 2}})
        assert.equal(manager.bindings.size, 4)
    }

    manager.bindings.clear()
    manager.setBindingForIndex(10, 'AUTO_ATTACK')
    const first = {powerStrike: {rank: 1}}
    manager.onSkillsChanged({}, first)
    assert.equal(manager.getBindingActionNameForIndex(1), 'POWER_STRIKE')
    for (let i = 2; i < 10; i++) manager.setConsumableBindingForIndex(i, 350 + i)
    manager.onSkillsChanged(first, both)
    assert.equal(manager.getBindingActionNameForIndex(1), 'WEAPON_SPECIAL_ATTACK')
    manager.setBindingForIndex(1, 'AUTO_ATTACK')
    manager.setBindingForIndex(10, 'HEAL')
    const fullBar = [...manager.bindings]
    manager.onSkillsChanged({}, first)
    assert.deepEqual([...manager.bindings], fullBar)
})

test('local weapon sets ignore legacy IDs and repair non-hand items without losing valid gear', t => {
    const savedStorage = globalThis.localStorage
    const legacy = 'DARKENLIGHT_CHARACTER_1_WEAPON_SETUP'
    const stale = JSON.stringify({primary: {rhand: 2, lhand: null}, secondary: {rhand: 3, lhand: null}})
    const stored = new Map([[legacy, stale]])
    globalThis.localStorage = {getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value)}
    t.after(() => { globalThis.localStorage = savedStorage })

    const arms = {id: 2, cbType: 'A', slotInfo: {slot: 'PAULDRONS'}}
    const coal = {id: 3, cbType: 'R', slotInfo: null}
    const sword = {id: 4, cbType: 'W', slotInfo: {slot: 'R_HAND'}}
    const shield = {id: 5, cbType: 'A', slotInfo: {slot: 'L_HAND'}}
    const char = {id: 1, name: 'GM', equipSet: new Map([['PAULDRONS', arms], ['R_HAND', sword]])}
    const Connector = {localSaveSlot: 'char-first'}
    const {InventoryManager: inv} = loadTsWithStubs('src/data/inventoryManager.ts', {
        '@/data/myPlayer': {MyPlayer: {myChar: char, isDead: {value: false}}},
        '@/network/connector': {Connector},
        '@/data/items/item': {EquipItemSlots: {R_HAND: 'R_HAND'}},
    })
    inv.inventory = [coal, shield]
    inv.initializeWeaponSetupsForCharacter()
    const key = inv.getWeaponSetupKey()
    const empty = {rhand: null, lhand: null}
    assert.deepEqual(JSON.parse(stored.get(key)), {primary: empty, secondary: empty})
    assert.equal(stored.get(legacy), stale)

    stored.set(key, stale)
    inv.initializeWeaponSetupsForCharacter()
    assert.deepEqual(JSON.parse(stored.get(key)), {primary: empty, secondary: empty})
    inv.unequipSlot = inv.equipItem = () => assert.fail('invalid set changed equipment')
    inv.equipStoredWeaponSetup('primary')
    inv.equipStoredWeaponSetup('secondary')

    const valid = {rhand: sword.id, lhand: shield.id}
    stored.set(key, JSON.stringify({primary: valid, secondary: {rhand: shield.id, lhand: arms.id}}))
    inv.initializeWeaponSetupsForCharacter()
    assert.deepEqual(inv.getStoredWeaponSetups(), {primary: valid, secondary: empty})
    inv.inventory = [coal]
    inv.updateWeaponSetup('secondary')
    assert.equal(inv.getStoredWeaponSetups().primary.lhand, null)
    inv.inventory.push(shield)
    assert.deepEqual(inv.getStoredWeaponSetups().primary, valid)

    Connector.localSaveSlot = 'char-second'
    inv.initializeWeaponSetupsForCharacter()
    assert.deepEqual(inv.getStoredWeaponSetups(), {primary: empty, secondary: empty})
})

test('finishing the Fighter introduction binds F4 to the rewarded axe and bow', t => {
    const savedStorage = globalThis.localStorage
    const stored = new Map()
    globalThis.localStorage = {getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value)}
    t.after(() => { globalThis.localStorage = savedStorage })

    const classes = loadTsWithStubs('src/data/gameClass.ts')
    const char = {id: 1, name: 'Fighter', gameClass: classes.GameClasses.FIGHTER, equipSet: new Map()}
    const MyPlayer = {myChar: char, isDead: {value: false}}
    const Connector = {localSaveSlot: 'first-fighter'}
    const dependencies = {'@/data/myPlayer': {MyPlayer}, '@/network/connector': {Connector}, '@/data/items/item': {
        EquipItemSlots: {R_HAND: 'R_HAND'},
        WeaponCategories: {SWORD: 'SWORD', AXE: 'AXE', POLEARM: 'POLEARM', MACE: 'MACE', WAND: 'WAND'},
    }}
    const {InventoryManager} = loadTsWithStubs('src/data/inventoryManager.ts', dependencies)
    const {ActionButtonsManager: manager} = loadTsWithStubs('src/gui/actionButtonsManager.ts', {
        ...dependencies,
        '@/data/gameClass': classes,
        '@/data/actions/characterActions': loadTsWithStubs('src/data/actions/characterActions.ts'),
        '@/data/inventoryManager': {InventoryManager},
        '@/babylon/audio/audioManager': {AudioManager: {playGuiButtonClick() {}}},
    })
    manager.renderActionButtons = () => {}
    manager.notifyBindingsChanged = () => {}
    manager.setActiveAction = () => {}
    InventoryManager.initializeWeaponSetupsForCharacter(true)
    manager.loadBindingsForCharacter(char.id, char.name, true)
    assert.equal(manager.bindings.has(4), false)

    const axe = {id: 10, cbType: 'W', nameKey: 'steel-hand-axe', slotInfo: {slot: 'R_HAND'}}
    const bow = {id: 11, cbType: 'W', nameKey: 'wooden-hunting-bow', slotInfo: {slot: 'R_HAND'}}
    InventoryManager.inventory = [axe, bow]
    manager.finishIntro()
    const binding = manager.bindings.get(4)
    assert.equal(binding.name, 'EQUIP_STORED_WEAPONS')
    assert.deepEqual(InventoryManager.getStoredWeaponSetups(), {
        primary: {rhand: axe.id, lhand: null}, secondary: {rhand: bow.id, lhand: null},
    })

    InventoryManager.unequipSlot = slot => {
        InventoryManager.inventory.push(char.equipSet.get(slot))
        char.equipSet.delete(slot)
    }
    InventoryManager.equipItem = item => {
        if (char.equipSet.has('R_HAND')) InventoryManager.unequipSlot('R_HAND')
        char.equipSet.set('R_HAND', item)
        InventoryManager.inventory = InventoryManager.inventory.filter(candidate => candidate !== item)
    }
    manager.actionButtons.set(4, {actionBinding: binding})
    for (const weapon of [axe, bow, axe]) {
        manager.onclickActionButton(4)
        assert.equal(char.equipSet.get('R_HAND'), weapon)
    }

    Connector.localSaveSlot = 'other-fighter'
    InventoryManager.initializeWeaponSetupsForCharacter(true)
    assert.equal(InventoryManager.getStoredWeaponSetups().primary.rhand, null)
    Connector.localSaveSlot = 'first-fighter'
    manager.loadBindingsForCharacter(char.id, char.name, false, true)
    assert.equal(manager.bindings.get(4).name, binding.name)
    assert.equal(InventoryManager.getStoredWeaponSetups().secondary.rhand, bow.id)
})

test('movement stays blocked throughout world loading, including deferred packets', () => {
    const player = {worldTransitionPending: false}
    const {connector} = loadConnector(undefined, Date, player)
    const frames = []
    connector.transport = {send: message => frames.push(message)}
    connector.sendMoveMessage({t: 5, d: [96, 82, 0, 'W', 2]})
    connector.sendMoveMessage({t: 5, d: [96.1, 82, 0, 'W', 2]})
    player.worldTransitionPending = true
    connector.cancelPendingMoveMessage()
    connector.sendMoveMessage({t: 5, d: [96.2, 82, 0, 'W', 1]})
    connector.processMessages(Date.now() + 1000)
    assert.equal(frames.length, 1)
    player.worldTransitionPending = false
    connector.sendMoveMessage({t: 5, d: [966, 1004, 0, 'W', 1]})
    connector.processMessages(Date.now() + 1000)
    assert.equal(frames.length, 2)
    assert.equal(frames[1].d[0], 966)
})

test('local transport retains outgoing limits and deferred movement behavior', async () => {
    const savedWindow = globalThis.window
    let time = 10000
    class Clock extends Date {
        constructor(...args) { super(...(args.length ? args : [time])) }
        static now() { return time }
    }
    globalThis.window = {location: {search: '', hostname: 'localhost'}, dispatchEvent() {}}
    try {
        const {connector, transports} = loadConnector(undefined, Clock)
        await connector.initialize()
        const transport = transports[0]
        for (let index = 0; index < 12; index++) connector.sendMessage({t: 9, d: {index}})
        assert.equal(transport.frames.length, 10)
        assert.equal(connector.queuedMessages.length, 2)
        connector.processMessages(time + 999)
        assert.equal(transport.frames.length, 10)
        time += 1000
        connector.processMessages(time)
        assert.equal(transport.frames.length, 12)
        assert.deepEqual(transport.frames.map(frame => frame.d.index), Array.from({length: 12}, (_, index) => index))
        connector.resetSession()
        connector.sendMoveMessage({t: 5, d: {index: 1}})
        connector.sendMoveMessage({t: 5, d: {index: 2}})
        const beforeMovement = transport.frames.length
        connector.processMessages(time + 51)
        assert.equal(transport.frames.length, beforeMovement + 1)
        assert.equal(transport.frames.at(-1).d.index, 2)
        connector.processMessages(time + 52)
        assert.equal(transport.frames.length, beforeMovement + 1)
        const original = {t: 9, d: {value: 1}}
        connector.doSend(original, time)
        original.d.value = 2
        assert.equal(transport.frames.at(-1).d.value, 1)
        assert.equal(transport.frames.at(-1).sentTime, undefined)
        connector.sendLoginRequest('user', 'password', null)
        assert.deepEqual({...transport.frames.at(-1)}, {t: 1, login: 'user', password: 'password', guestName: null})
    } finally { globalThis.window = savedWindow }
})

test('response processing keeps the async barrier and ignores frames from a previous runtime', async () => {
    const savedWindow = globalThis.window
    globalThis.window = {location: {search: '', hostname: 'localhost'}, dispatchEvent() {}}
    try {
        let release
        const barrier = new Promise(resolve => { release = resolve })
        const received = []
        const {connector, transports} = loadConnector(async response => {
            received.push(response[0].t)
            if (response[0].t === 1) await barrier
        })
        await connector.initialize()
        transports[0].onFrame([{"t":1,"d":{}}])
        transports[0].onFrame([{"t":2,"d":{}}])
        await new Promise(resolve => setImmediate(resolve))
        assert.deepEqual(received, [1])
        release()
        await connector.responseQueue
        assert.deepEqual(received, [1, 2])
        const staleCallback = transports[0].onFrame
        await connector.initialize()
        staleCallback([{"t":99,"d":{}}])
        transports[1].onFrame([{"t":3,"d":{}}])
        await connector.responseQueue
        assert.deepEqual(received, [1, 2, 3])
    } finally { globalThis.window = savedWindow }
})

test('closing waits for the active response and discards queued and late frames before world teardown', async () => {
    const savedWindow = globalThis.window
    globalThis.window = {location: {search: '', hostname: 'localhost'}, dispatchEvent() {}}
    let release
    const barrier = new Promise(resolve => { release = resolve })
    try {
        let worldAvailable = true
        const received = []
        const {connector, transports} = loadConnector(async response => {
            received.push(response[0].t)
            await barrier
            assert.equal(worldAvailable, true, 'World was cleared during an active response')
        })
        await connector.initialize()
        const receive = transports[0].onFrame
        receive([{"t":1}])
        receive([{"t":2}])
        await new Promise(resolve => setImmediate(resolve))
        let closed = false
        const closing = connector.closeConnection().then(() => { closed = true; worldAvailable = false })
        receive([{"t":3}])
        await new Promise(resolve => setImmediate(resolve))
        assert.equal(closed, false, 'Connection close must drain its active response')
        release()
        await closing
        assert.deepEqual(received, [1])
        assert.equal(connector.transport, null)
    } finally { release(); globalThis.window = savedWindow }
})

test('game shutdown closes the runtime before clearing the world or rebuilding the renderer', async () => {
    let release
    const barrier = new Promise(resolve => { release = resolve })
    const calls = []
    const dependencies = {
        '@/network/connector': {Connector: {
            resetSession() { calls.push('reset queues') },
            async closeConnection() { calls.push('close'); await barrier; calls.push('closed') },
        }},
        '@/data/partyManager': {PartyManager: {reset() { calls.push('reset party') }}},
        '@/data/myPlayer': {MyPlayer: {reset() { calls.push('reset player') }}},
        '@/utils/minimap': {MiniMap: {restoreExploration() { calls.push('reset exploration') }}},
        '@/data/worldDataManager': {WorldDataManager: {reset() { calls.push('reset world') }}},
        '@/babylon/scene/renderer': {Renderer: {engine: {stopRenderLoop() { calls.push('stop rendering') }}, async gameStopped() { calls.push('reset renderer') }}},
    }
    const exports = {}
    const source = readFileSync(join(__dirname, '../src/GameManager.ts'), 'utf8')
    new Function('exports', 'require', ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText)(exports, name => dependencies[name] || {})
    const stopping = exports.GameManager.stopGame(false)
    try {
        await new Promise(resolve => setImmediate(resolve))
        assert.deepEqual(calls, ['stop rendering', 'close'])
    } finally { release(); await stopping }
    assert.deepEqual(calls, ['stop rendering', 'close', 'closed', 'reset party', 'reset player', 'reset exploration', 'reset world', 'reset renderer'])
})

// Use the worker's entry point before importing modules that depend on each other.
let runtimeRoot
function loadServerRuntime() {
    if (runtimeRoot) return runtimeRoot
    const server = resolve(__dirname, '../../../server/darkenlight_server')
    require(join(server, 'node_modules/ts-node')).register({project: join(server, 'tsconfig.json'), transpileOnly: true})
    require(join(server, 'src/runtime/gameRuntime.ts'))
    runtimeRoot = server
    return server
}

test('authoritative broadcasts preserve recipient isolation and snapshot a batch before clearing its queue', async () => {
    const server = loadServerRuntime()
    const {Connector} = require(join(server, 'src/network/connector.ts'))
    const {GameManager} = require(join(server, 'src/game/game.ts'))
    const frames = [[], []]
    const connections = frames.map(target => Connector.createConnection({open: true, sendMessages: frame => target.push(structuredClone(frame)), close() {}}))
    const recipients = connections.map(conn => ({conn}))
    const batch = [{t: 41, d: {text: 'private'}}]
    GameManager.messageQueue.set(recipients[0], batch)
    GameManager.processBroadcast()
    assert.deepEqual(frames, [[[ {t: 41, d: {text: 'private'}} ]], []])
    assert.equal(batch.length, 0)
    GameManager.messageQueue.delete(recipients[0])
    await Promise.all(connections.map(conn => Connector.closeConnection(conn)))
})

test('WebSocket and local peers deliver identical setup frames to the same authoritative dispatcher', async () => {
    const serverRoot = loadServerRuntime()
    const {Repository} = require(join(serverRoot, 'src/db/repo.ts'))
    const {LocalGameStorage} = require(join(serverRoot, 'src/db/localStorage.ts'))
    const {Connector} = require(join(serverRoot, 'src/network/connector.ts'))
    const {startWebSocketHost} = require(join(serverRoot, 'src/network/webSocketHost.ts'))
    const WebSocket = require(join(serverRoot, 'node_modules/ws'))
    await Repository.initialize(new LocalGameStorage('test', {}, async () => {}))
    const host = startWebSocketHost(0)
    await new Promise(resolve => host.once('listening', resolve))
    const localFrames = []
    const local = Connector.createConnection({open: true, sendMessages: frame => localFrames.push(structuredClone(frame)), close() {}})
    const remote = new WebSocket(`ws://127.0.0.1:${host.address().port}`)
    try {
        await new Promise((resolve, reject) => { remote.once('open', resolve); remote.once('error', reject) })
        const frame = JSON.stringify({t: 34, d: {name: 'ProtocolCompatibility'}})
        Connector.receiveMessage(local, JSON.parse(frame))
        await Connector.waitForIdle()
        const response = new Promise(resolve => remote.once('message', data => resolve(data.toString())))
        remote.send(frame)
        assert.deepEqual(JSON.parse(await response), localFrames[0])
    } finally {
        await new Promise(resolve => { remote.once('close', resolve); remote.close() })
        await Connector.closeConnection(local)
        await new Promise(resolve => host.close(resolve))
    }
})


test('player movement skips static neighborhoods while gathering queries nearby world tiles', () => {
    const server = loadServerRuntime()
    const {CharacterVisibility} = require(join(server, 'src/character/characterVisibility.ts'))
    const {LumberJackingAction} = require(join(server, 'src/game/actions/lumberJackingAction.ts'))
    const {CampingAction} = require(join(server, 'src/game/actions/campingAction.ts'))
    const tree = {x: 10, z: 11}
    const player = {
        isBot: false, equipSet: {}, nearbyDistance: 3, getPos: () => ({x: 10, z: 10}),
        monstersNearby: new Set(), npcsNearby: new Set(), charactersNearby: new Set(),
        monstersAround: new Set(), npcsAround: new Set(), charactersAround: new Set(),
        // Accessing chunks would reproduce the old broad static scan.
        get chunksAround() { throw new Error('Player movement scanned static chunks') },
        world: {trees: [], isTreeHarvestable: candidate => candidate === tree}, treesNearby: new Set(),
    }
    CharacterVisibility.actualizeNearbyObjects.call(player)
    player.world.trees[10] = []
    player.world.trees[10][11] = tree
    assert.equal(LumberJackingAction.getJackableTree(player), tree)
    const action = new LumberJackingAction(player, tree)
    assert.equal(action.isJackedTreeInRange(), true)
    player.world.mapData = {blockMap: []}
    player.world.mapData.blockMap[10] = []
    player.world.mapData.blockMap[10][11] = {isCampable: () => true}
    player.chunk = {hasStaticObjectOnBlock: () => false}
    assert.equal(CampingAction.isBlockCampable(player, 10, 11), false)
    delete player.world.trees[10][11]
    assert.equal(action.isJackedTreeInRange(), false)
    assert.equal(CampingAction.isBlockCampable(player, 10, 11), true)
    player.world.trees[13] = []
    player.world.trees[13][10] = {x: 13, z: 10}
    assert.equal(LumberJackingAction.getJackableTree(player), null)
    const bot = Object.create(player)
    bot.isBot = true
    bot.blockingStaticObjectsNearby = new Set()
    Object.defineProperty(bot, 'chunksAround', {value: [{trees: [tree], blockingStaticObjects: []}]})
    CharacterVisibility.actualizeNearbyObjects.call(bot)
    assert.equal(bot.treesNearby.has(tree), true)
})
