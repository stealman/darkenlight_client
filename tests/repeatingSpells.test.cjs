const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const ts = require('typescript')

function load(path, dependencies = {}) {
    const exports = {}
    const {outputText} = ts.transpileModule(readFileSync(path, 'utf8'), {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    })
    new Function('exports', 'require', outputText)(exports, name => dependencies[name] ?? {})
    return exports
}

function setup(t) {
    t.mock.method(Date, 'now', () => 1000)
    const weapons = load('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts')
    const timing = load('../../server/darkenlight_server/src/game/spells/spellTiming.ts', {'../../character/items/codebook/weaponsCodebook': weapons})
    const {MagicArrow} = load('../../server/darkenlight_server/src/game/spells/magicArrow.ts', {'./spellTiming': timing})
    const {HealingSpell} = load('../../server/darkenlight_server/src/game/spells/healingSpell.ts', {'./spellTiming': timing})
    const CharacterActions = Object.fromEntries([
        'MAGIC_ARROW', 'BURNING_FLAMES', 'HEALING_SPELL', 'AUTO_ATTACK', 'MINING', 'LUMBERJACKING', 'CAMPING',
        'HEAL', 'HEALING_POTION', 'MANA_POTION', 'STAMINA_POTION', 'POWER_STRIKE', 'PRECISE_SHOT',
    ].map(name => [name, {name}]))
    CharacterActions.getActionByName = name => CharacterActions[name]
    const targeting = {selectedTarget: null, cycleThroughClosestTargets() {}}
    const targets = new Map()
    const sent = []
    const combat = {arcaneInterference: 0}
    const messages = []
    const noop = () => {}
    const {MyPlayer: player} = load('src/data/myPlayer.ts', {
        vue: {ref: value => ({value})},
        '@/data/myCombatData': {MyCombatData: combat},
        '@game/game/spells/spellTiming': timing,
        '@/i18n': {t: key => key},
        '@/gui/onScreenMessageManager': {
            OnScreenMessageManager: {addMessage: text => messages.push(text)}, OnScreenMessageSeverities: {ERROR: 'ERROR'},
        },
        '@game/game/spells/magicArrow': {MagicArrow},
        '@game/game/spells/healingSpell': {HealingSpell},
        '@/data/actions/characterActions': {CharacterActions},
        '@/gui/targettingManager': {TargetingManager: targeting},
        '@/gui/actionButtonsManager': {ActionButtonsManager: {setActiveAction: noop}},
        '@/gui/guiButtonsManager': {GuiButtonsManager: {setActiveAction: noop}},
        '@/network/connector': {Connector: {sendMessage: message => sent.push(message)}},
        '@/network/messages': load('src/network/messages.ts'),
        '@/utils/utils': {Utils: {getAttackTargetByTypeAndId: (type, id) => targets.get(`${type}:${id}`)}},
    })
    player.resolveLowHealthStatus = noop
    player.updateNearbyFireplace = noop
    player.clearPowerStrikeQueued = noop
    player.clearPreciseShotQueued = noop
    function addTarget(type, id, hpPercent = 100) {
        const target = {id, hpPercent, getObjectType: () => type}
        targets.set(`${type}:${id}`, target)
        return target
    }
    player.myChar = Object.assign(addTarget('C', 1), {
        pos: {x: 0, z: 0}, getBoxSize: () => 1, onFrame: noop,
        hp: 100, maxHp: 100, mp: 10, getWeapon: () => ({weaponCategory: 'WAND'}), cancelCombatApproach: noop,
    })
    return {player, targeting, sent, addTarget, CharacterActions, combat, messages}
}

test('one press casts one offensive spell even after cooldown and mana recovery', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    const first = targeting.selectedTarget = addTarget('M', 2)
    player.castOffensiveSpell('magicArrow')
    player.setAction(actions.MAGIC_ARROW.name, first)
    assert.equal(player.offensiveSpellTarget, first)
    player.magicArrowCooldownEnd = 3000
    player.setAction(null)
    assert.equal(player.offensiveSpellTarget, null)
    player.myChar.mp = 0
    player.onFrame(1, 3000)
    player.myChar.mp = 50
    player.myChar.hp = 80
    player.onFrame(1, 5000)
    assert.deepEqual(sent.map(message => message.d), [{id: 2, tp: 'M'}])

    targeting.selectedTarget = addTarget('M', 3)
    player.castOffensiveSpell('magicArrow')
    player.setAction(actions.MAGIC_ARROW.name, targeting.selectedTarget)
    player.setAction(null)
    targeting.selectedTarget = addTarget('M', 4)
    player.castOffensiveSpell('burningFlames')
    player.setAction(actions.BURNING_FLAMES.name, targeting.selectedTarget)
    assert.equal(player.offensiveSpellTarget, targeting.selectedTarget)
    player.setAction(null)
    player.onFrame(1, 9000)
    assert.deepEqual(sent.map(message => [message.t, message.d.id]), [[77, 2], [77, 3], [80, 4]])
})

test('blocked casts do not restart once interference drops', t => {
    const {player, targeting, sent, addTarget, combat, messages} = setup(t)
    targeting.selectedTarget = addTarget('M', 2)
    combat.arcaneInterference = 50
    player.castHealingSpell()
    player.castOffensiveSpell('magicArrow')
    player.castOffensiveSpell('burningFlames')
    assert.deepEqual(messages, Array(3).fill('messages.castingBlockedByInterference'))
    combat.arcaneInterference = 0
    player.onFrame(1, 5000)
    assert.equal(sent.length, 0)
})

test('healing waits for the full MP cost after interference and mana efficiency', t => {
    const {player, sent, combat} = setup(t)
    combat.arcaneInterference = 25
    player.myChar.getWeapon = () => ({weaponCategory: 'STAFF', manaEfficiency: 15})
    player.myChar.hp = 50
    player.myChar.mp = 12.749
    player.castHealingSpell()
    assert.equal(sent.length, 0)
    player.myChar.mp = 12.75
    player.onFrame(1, 1010)
    assert.equal(sent.length, 0)
    player.castHealingSpell()
    assert.equal(sent.length, 1)
})

test('cast cancellation clears only the matching player cooldown and immediately allows a new heal', t => {
    const {player, sent, CharacterActions: actions} = setup(t)
    const {MessageProcessor} = load('src/network/messageProcessor.ts', {'@/data/myPlayer': {MyPlayer: player}})
    player.worldId = 1
    player.myChar.hp = 80
    player.myChar.startMagicArrow = player.myChar.startHealingSpell = () => {}
    const charge = {id: 1, worldId: 1, event: {phase: 'charge', duration: 1000, cooldown: 2000}}
    const cancel = {...charge, event: {phase: 'cancel'}}
    MessageProcessor.processMagicArrow(charge)
    MessageProcessor.processHealingSpell(charge)
    MessageProcessor.processHealingSpell({...cancel, id: 2})
    MessageProcessor.processMagicArrow({...cancel, worldId: 2})
    player.castHealingSpell()
    assert.equal(sent.length, 0)
    MessageProcessor.processHealingSpell(cancel)
    assert.equal(player.getActionCooldownPercent(actions.HEALING_SPELL, 1100), 100)
    assert.equal(player.magicArrowCooldownEnd, 3000)
    player.castHealingSpell()
    assert.equal(sent.length, 1)
    MessageProcessor.processMagicArrow(cancel)
    assert.equal(player.getActionCooldownPercent(actions.MAGIC_ARROW, 1100), 100)
})

test('pressing Magic Arrow during a cast sends the follow-up even on its own cooldown', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    const target = targeting.selectedTarget = addTarget('M', 2)
    for (const action of [actions.BURNING_FLAMES, actions.MAGIC_ARROW]) {
        player.setAction(action.name, target)
        player.myChar.activeTimedAction = {type: action.name, isSpellCast: true}
        player.magicArrowCooldownEnd = 3000
        player.castOffensiveSpell('magicArrow')
        assert.equal(player.activeAction, action)
    }
    assert.deepEqual(sent.map(message => [message.t, message.d.id]), [[77, 2], [77, 2]])
})

test('Healing Light targets self during an offensive cast even with the monster still selected', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    const enemy = targeting.selectedTarget = addTarget('M', 2)
    player.setAction(actions.MAGIC_ARROW.name, enemy)
    player.myChar.activeTimedAction = {isSpellCast: true}
    player.myChar.hp = 60
    player.castHealingSpell()
    assert.deepEqual(sent.map(message => [message.t, message.d.id]), [[78, player.myChar.id]])
    assert.equal(targeting.selectedTarget, enemy)
})

test('Healing Light can switch recipients while approaching an ally', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    player.setAction(actions.HEALING_SPELL.name, addTarget('C', 2, 60))
    targeting.selectedTarget = addTarget('C', 3, 40)
    player.castHealingSpell()
    assert.deepEqual(sent.map(message => [message.t, message.d.id]), [[78, 3]])
})

test('Healing Light allows a follow-up during casting but never repeats automatically after cooldown', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    const target = targeting.selectedTarget = addTarget('C', 2, 80)
    player.castHealingSpell()
    player.setAction(actions.HEALING_SPELL.name, target)
    assert.equal(player.offensiveSpellTarget, null)
    player.healingSpellCooldownEnd = 3000
    player.myChar.activeTimedAction = {isSpellCast: true}
    player.castHealingSpell()
    player.myChar.activeTimedAction = null
    player.setAction(null)
    player.castHealingSpell()
    Date.now.mock.mockImplementation(() => 4000)
    player.onFrame(1, 4000)
    assert.deepEqual(sent.map(message => [message.t, message.d.id]), [[78, 2], [78, 2]])
    targeting.selectedTarget = addTarget('C', 3, 40)
    player.castHealingSpell()
    assert.deepEqual(sent.map(message => [message.t, message.d.id]), [[78, 2], [78, 2], [78, 3]])
})

test('pressing Healing Light at full health never arms a later self-heal', t => {
    const {player, sent} = setup(t)
    player.castHealingSpell()
    player.myChar.hp = 99
    player.onFrame(1, 1200)
    assert.equal(sent.length, 0)
    player.castHealingSpell()
    assert.deepEqual(sent.map(message => message.d), [{id: player.myChar.id}])
})

test('a brief steering input cancels pursuit for this attack even before a movement frame', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    player.worldId = 7
    const target = targeting.selectedTarget = addTarget('M', 2)
    const request = {worldId: 7, range: 8, run: true, id: 2, tp: 'M'}
    const approaches = []
    let angle = null
    Object.assign(player.myChar, {
        getMoveAngle: () => angle, stopMove() {angle = null}, cancelPath: () => false,
        getMoveType: () => 'R', startMove(type, direction) {angle = direction},
        startCombatApproach(...args) {approaches.push(args); angle = 0},
    })
    player.setAction(actions.AUTO_ATTACK.name, target)
    player.startCombatApproach(request)
    assert.equal(approaches.length, 1)
    player.startMove('R', 1)
    player.startMove('R', 1.5)
    assert.equal(angle, 1.5)
    player.stopMove()
    player.setAction(actions.AUTO_ATTACK.name, target)
    player.startCombatApproach(request)
    assert.equal(angle, null)
    assert.equal(approaches.length, 1)
    assert.equal(player.activeAction, actions.AUTO_ATTACK)
    assert.equal(player.myChar.autoAttackTarget, target)
    assert.deepEqual(sent.map(({t, d}) => [t, d]), [[84, {action: 'AUTO_ATTACK', worldId: 7, id: 2, tp: 'M'}]])
    player.setAction(null)
    player.setAction(actions.AUTO_ATTACK.name, target)
    player.startCombatApproach(request)
    assert.equal(approaches.length, 2)
})

test('a nearby ground click prevents queued pursuit from restarting after arrival', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    const target = targeting.selectedTarget = addTarget('M', 2)
    const request = {worldId: player.worldId, range: 1.6, run: true, id: 2, tp: 'M'}
    const points = []
    Object.assign(player.myChar, {
        getMoveAngle: () => null,
        moveToPoint: (x, z) => points.push([x, z]),
        startCombatApproach: () => assert.fail('pursuit resumed'),
    })
    player.setAction(actions.AUTO_ATTACK.name, target)
    player.moveToPoint(.1, .2)
    player.moveToPoint(.3, .4)
    player.startCombatApproach(request)
    assert.deepEqual(points, [[.1, .2], [.3, .4]])
    assert.deepEqual(sent.map(message => message.t), [84])
    assert.equal(player.actionTarget, target)
})

for (const [skill, id] of [['powerStrike', 71], ['preciseShot', 73]]) {
    test(skill + ' re-enables pursuit of the same target after manual movement', t => {
        const {player, targeting, sent, addTarget, CharacterActions} = setup(t)
        const {ActionButtonsManager} = load('src/gui/actionButtonsManager.ts', {
            '@/data/actions/characterActions': {CharacterActions},
            '@/data/items/item': {WeaponCategories: {}},
            '@/gui/targettingManager': {TargetingManager: targeting},
            '@/data/myPlayer': {MyPlayer: player},
        })
        player.worldId = 7
        const target = targeting.selectedTarget = addTarget('M', 2)
        targeting.isAttackableTarget = () => true
        player.myChar.isWeaponRanged = () => skill === 'preciseShot'
        player.myChar.getMoveAngle = () => null
        const approaches = []
        player.myChar.startCombatApproach = (...args) => approaches.push(args)
        player.setAction(CharacterActions.AUTO_ATTACK.name, target)
        player.disableCombatApproach()
        ActionButtonsManager.clickOnWeaponSpecialAttackButton()
        assert.deepEqual(sent.map(message => message.t), [84, id])
        const range = skill === 'preciseShot' ? 8 : 1.6
        player.startCombatApproach({worldId: 7, range, run: true, id: 2, tp: 'M'})
        assert.deepEqual(approaches, [[target, range, 'R', undefined]])
    })
}

test('pressing the same pending spell cancels the approach without a second cast', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    for (const [action, spell] of [[actions.MAGIC_ARROW, 'magicArrow'], [actions.BURNING_FLAMES, 'burningFlames'],
        [actions.HEALING_SPELL, null]]) {
        const target = targeting.selectedTarget = addTarget(spell ? 'M' : 'C', 2, 60)
        player.setAction(action.name, target)
        if (spell) player.castOffensiveSpell(spell)
        else player.castHealingSpell()
        assert.equal(player.activeAction, null)
        assert.equal(player.actionTarget, null)
    }
    assert.deepEqual(sent.map(message => message.t), [9, 9, 9])
})

test('spell approaches require a matching active target and never enable auto-attack', async t => {
    const {player, targeting, addTarget, CharacterActions: actions} = setup(t)
    const {MessageProcessor} = load('src/network/messageProcessor.ts', {
        '@/data/myPlayer': {MyPlayer: player},
        '@/utils/utils': {Utils: {getAttackTargetByTypeAndId: (type, id) =>
            type === targeting.selectedTarget.getObjectType() && id === targeting.selectedTarget.id ? targeting.selectedTarget : null}},
    })
    const approaches = []
    player.myChar.getMoveAngle = () => null
    player.myChar.startCombatApproach = (...args) => approaches.push(args)
    for (const action of [actions.MAGIC_ARROW, actions.BURNING_FLAMES, actions.HEALING_SPELL]) {
        const tp = action === actions.HEALING_SPELL ? 'C' : 'M'
        const target = targeting.selectedTarget = addTarget(tp, 2, 60)
        const request = {worldId: player.worldId, range: 6, run: true, id: 2, tp, positions: [{x: 10, z: 12}]}
        await MessageProcessor.processResponse([
            {t: 28, d: {type: action.name, tgt: target.id, tp}},
            {t: 66, d: {...request, id: 3}},
            {t: 66, d: request},
        ])
        assert.equal(player.myChar.autoAttackTarget, null)
        player.setAction(null)
        player.startCombatApproach(request)
        assert.deepEqual(approaches.splice(0), [[target, 6, 'R', request.positions]])
    }
})
