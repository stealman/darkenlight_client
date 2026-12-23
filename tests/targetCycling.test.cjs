const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

function fixture() {
    const party = {state: {value: {members: [{id: 2}]}}}
    const {MonsterManager} = loadTsWithStubs('src/babylon/monsters/monsterManager.ts', {
        '@/data/partyManager': {PartyManager: party},
    })
    const {TargetingManager: targeting} = loadTsWithStubs('src/gui/targettingManager.ts', {
        '@babylonjs/core': require('babylonjs'),
        vue: require('vue'),
        '@/babylon/monsters/monsterManager': {MonsterManager},
        '@/babylon/audio/audioManager': {AudioManager: {playGuiButtonClick() {}}},
    })
    targeting.setSelectedTarget = target => { targeting.selectedTarget = target }
    const add = (distance, props = {}) => {
        const mob = {id: distance, getDistanceFromMyPlayer: () => distance, getObjectType: () => 'M',
            getRelationToMyPlayer: () => 'ENEMY', ...props}
        MonsterManager.monsters.set(mob.id, mob)
        MonsterManager.visibleMonsters.add(mob.id)
        return mob
    }
    const cycle = input => {
        if (input === 'touch') {
            targeting.onPointerDown()
            targeting.onPointerUp()
        } else targeting.cycleThroughClosestTargets(input)
        return targeting.selectedTarget.id
    }
    return {add, cycle, party, targeting}
}

for (const input of ['tab', 'touch']) {
    test(`${input} cycles only party attackers before applying the nearest-six limit`, () => {
        const {add, cycle, party} = fixture()
        add(8, {aggroCharacterId: 2})
        add(7, {aggroOnYou: true})
        add(1, {aggroCharacterId: 3})
        for (let i = 2; i <= 6; i++) add(i)
        assert.deepEqual([cycle(input), cycle(input), cycle(input)], [7, 8, 7])
        party.state.value = null
        assert.equal(cycle(input), 2)
    })
}

test('zero or one attacker preserves the normal TAB and touch filters', () => {
    const {add, cycle, targeting} = fixture()
    add(1, {getRelationToMyPlayer: () => 'NEUTRAL'})
    add(2)
    const mob = add(3)
    assert.equal(cycle('tab'), 1)
    mob.aggroOnYou = true
    targeting.resetCycleIndex()
    assert.equal(cycle('touch'), 2)
    targeting.resetCycleIndex()
    assert.equal(cycle('tab'), 1)
})

test('automatic selection still picks the nearest enemy when multiple mobs attack', () => {
    const {add, cycle, targeting} = fixture()
    targeting.autoTargetingEnabled = true
    add(1)
    add(2, {aggroOnYou: true})
    add(3, {aggroOnYou: true})
    assert.equal(cycle(), 1)
    assert.equal(cycle('tab'), 3)
})
