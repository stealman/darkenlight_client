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
    const CharacterActions = Object.fromEntries(['MAGIC_ARROW', 'BURNING_FLAMES', 'HEALING_SPELL', 'AUTO_ATTACK', 'MINING', 'LUMBERJACKING', 'CAMPING'].map(name => [name, {name}]))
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
    player.toggleHealingSpell()
    const first = targeting.selectedTarget = addTarget('M', 2)
    player.castOffensiveSpell('magicArrow')
    assert.equal(player.repeatingHeal, null)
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
    player.toggleHealingSpell()
    combat.arcaneInterference = 50
    player.onFrame(1, 3000)
    assert.equal(player.repeatingHeal, null)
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
    player.myChar.mp = 10.199
    player.toggleHealingSpell()
    assert.equal(sent.length, 0)
    player.myChar.mp = 10.2
    player.repeatHeal(1010)
    assert.equal(sent.length, 1)
})

test('healing repeats after cooldown and waits for missing health and mana on the same character', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    const target = targeting.selectedTarget = addTarget('C', 2, 80)
    player.toggleHealingSpell()
    player.setAction(actions.HEALING_SPELL.name)
    player.healingSpellCooldownEnd = 3000
    player.repeatHeal(2000)
    assert.equal(sent.length, 1)
    player.setAction(null)
    player.repeatHeal(2999)
    assert.equal(sent.length, 1)
    player.repeatHeal(3000)
    assert.equal(sent.length, 2)
    target.hpPercent = 100
    targeting.selectedTarget = addTarget('C', 3, 40)
    player.repeatHeal(5000)
    assert.equal(sent.length, 2)

    target.hpPercent = 90
    player.myChar.mp = 0
    player.repeatHeal(5100)
    assert.equal(sent.length, 2)
    player.myChar.mp = 8
    player.repeatHeal(5200)
    assert.deepEqual(sent.map(message => message.d), [{id: 2}, {id: 2}, {id: 2}])

    player.toggleHealingSpell()
    player.setAction(null)
    player.repeatHeal(8000)
    assert.equal(player.repeatingHeal, null)
    assert.deepEqual(sent.map(message => message.t), [78, 78, 78, 9])
})

test('self-healing armed at full health resumes after taking damage and clears on world transition', t => {
    const {player, sent} = setup(t)
    player.stopMovementForTeleport = () => {}
    player.toggleHealingSpell()
    assert.equal(sent.length, 0)
    player.myChar.hp = 99
    player.repeatHeal(1200)
    assert.deepEqual(sent.map(message => message.d), [{id: player.myChar.id}])

    player.beginWorldTransition()
    player.worldTransitionPending = false
    player.repeatHeal(4000)
    assert.equal(player.repeatingHeal, null)
    assert.equal(sent.length, 1)
})
