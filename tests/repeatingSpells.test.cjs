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
    const CharacterActions = Object.fromEntries(['MAGIC_ARROW', 'BURNING_FLAMES', 'HEALING_SPELL', 'AUTO_ATTACK'].map(name => [name, {name}]))
    CharacterActions.getActionByName = name => CharacterActions[name]
    const targeting = {selectedTarget: null, isAttackableTarget: () => true}
    const targets = new Map()
    const sent = []
    const noop = () => {}
    const {MyPlayer: player} = load('src/data/myPlayer.ts', {
        vue: {ref: value => ({value})},
        '@game/game/spells/magicArrow': {MagicArrow},
        '@game/game/spells/healingSpell': {HealingSpell},
        '@/data/actions/characterActions': {CharacterActions},
        '@/gui/targettingManager': {TargetingManager: targeting},
        '@/gui/actionButtonsManager': {ActionButtonsManager: {setActiveAction: noop}},
        '@/gui/guiButtonsManager': {GuiButtonsManager: {setActiveAction: noop}},
        '@game/character/items/codebook/weaponsCodebook': weapons,
        '@/network/connector': {Connector: {sendMessage: message => sent.push(message)}},
        '@/network/messages': load('src/network/messages.ts'),
        '@/utils/utils': {Utils: {getAttackTargetByTypeAndId: (type, id) => targets.get(`${type}:${id}`)}},
    })
    player.clearPowerStrikeQueued = noop
    player.clearPreciseShotQueued = noop
    function addTarget(type, id, hpPercent = 100) {
        const target = {id, hpPercent, getObjectType: () => type}
        targets.set(`${type}:${id}`, target)
        return target
    }
    player.myChar = Object.assign(addTarget('C', 1), {
        hp: 100, maxHp: 100, mp: 10, getWeapon: () => ({weaponCategory: 'WAND'}), cancelCombatApproach: noop,
    })
    return {player, targeting, sent, addTarget, targets, CharacterActions}
}

test('Burning Flames casts once per press and uses the newly selected target', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    targeting.selectedTarget = addTarget('M', 2)
    player.toggleRepeatingSpell(actions.MAGIC_ARROW)
    targeting.selectedTarget = addTarget('M', 3)
    player.castBurningFlames()
    player.repeatSpell(2200)
    assert.equal(player.repeatingSpell, null)
    assert.deepEqual(sent.map(message => [message.t, message.d.id]), [[77, 2], [80, 3]])
    player.setAction(actions.BURNING_FLAMES.name, targeting.selectedTarget)
    assert.equal(player.offensiveSpellTarget, targeting.selectedTarget)

    player.setAction(null)
    targeting.selectedTarget = addTarget('M', 4)
    player.castBurningFlames()
    assert.deepEqual(sent.map(message => [message.t, message.d.id]), [[77, 2], [80, 3], [80, 4]])
})

test('Magic Arrow repeats at cooldown on its original target and stops when that target dies', t => {
    const {player, targeting, sent, addTarget, targets, CharacterActions: actions} = setup(t)
    const target = targeting.selectedTarget = addTarget('M', 2)
    player.toggleRepeatingSpell(actions.MAGIC_ARROW)
    player.repeatSpell(1100)
    assert.deepEqual(sent.map(message => message.d), [{id: 2, tp: 'M'}])

    player.setAction(actions.MAGIC_ARROW.name, target)
    player.repeatSpell(2100)
    assert.equal(sent.length, 1)
    player.magicArrowCooldownEnd = 4200
    player.setAction(null)
    targeting.selectedTarget = addTarget('M', 3)
    player.repeatSpell(4199)
    assert.equal(sent.length, 1)
    player.repeatSpell(4200)
    assert.deepEqual(sent.map(message => message.d), [{id: 2, tp: 'M'}, {id: 2, tp: 'M'}])

    targets.delete('M:2')
    player.repeatSpell(4300)
    player.repeatSpell(8000)
    assert.equal(player.repeatingSpell, null)
    assert.equal(sent.length, 2)
})

test('healing repeats after cooldown and waits for missing health and mana on the same character', t => {
    const {player, targeting, sent, addTarget, CharacterActions: actions} = setup(t)
    const target = targeting.selectedTarget = addTarget('C', 2, 80)
    player.toggleRepeatingSpell(actions.HEALING_SPELL)
    player.setAction(actions.HEALING_SPELL.name)
    player.healingSpellCooldownEnd = 3000
    player.repeatSpell(2000)
    assert.equal(sent.length, 1)
    player.setAction(null)
    player.repeatSpell(2999)
    assert.equal(sent.length, 1)
    player.repeatSpell(3000)
    assert.equal(sent.length, 2)
    target.hpPercent = 100
    targeting.selectedTarget = addTarget('C', 3, 40)
    player.repeatSpell(5000)
    assert.equal(sent.length, 2)

    target.hpPercent = 90
    player.myChar.mp = 0
    player.repeatSpell(5100)
    assert.equal(sent.length, 2)
    player.myChar.mp = 8
    player.repeatSpell(5200)
    assert.deepEqual(sent.map(message => message.d), [{id: 2}, {id: 2}, {id: 2}])

    player.toggleRepeatingSpell(actions.HEALING_SPELL)
    player.setAction(null)
    player.repeatSpell(8000)
    assert.equal(player.repeatingSpell, null)
    assert.deepEqual(sent.map(message => message.t), [78, 78, 78, 9])
})

test('self-healing armed at full health resumes after taking damage and clears on world transition', t => {
    const {player, sent, CharacterActions: actions} = setup(t)
    player.stopMovementForTeleport = () => {}
    player.toggleRepeatingSpell(actions.HEALING_SPELL)
    assert.equal(sent.length, 0)
    player.myChar.hp = 99
    player.repeatSpell(1200)
    assert.deepEqual(sent.map(message => message.d), [{id: player.myChar.id}])

    player.beginWorldTransition()
    player.worldTransitionPending = false
    player.repeatSpell(4000)
    assert.equal(player.repeatingSpell, null)
    assert.equal(sent.length, 1)
})
