const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('low health warning only plays when HP drops across 25%', t => {
    const playLowHealthWarning = t.mock.fn()
    const {MyPlayer: player} = loadTsWithStubs('src/data/myPlayer.ts', {
        vue: {ref: value => ({value})},
        '@game/game/spells/magicArrow': {MagicArrow: {cooldown: 0}},
        '@game/game/spells/healingSpell': {HealingSpell: {cooldown: 0}},
        '@/babylon/audio/audioManager': {AudioManager: {playLowHealthWarning}},
    })
    player.myChar = {
        hp: 48, maxHp: 240, hpPercent: 20,
        basicDataChange(data) { this.hpPercent = data.hpp },
    }

    // 60.1 / 240 is above the threshold but rounds to 25.0% in the message.
    player.basicDataChange({hp: 60.1, mhp: 240, hpp: '25.0'})
    player.basicDataChange({hp: 61, mhp: 240, hpp: '25.4'})
    assert.equal(playLowHealthWarning.mock.callCount(), 0)
    assert.equal(player.heartBeatSoundTime, 0)

    player.basicDataChange({hp: 60, mhp: 240, hpp: '25.0'})
    assert.equal(playLowHealthWarning.mock.callCount(), 1)
    assert.ok(player.heartBeatSoundTime > 0)
    player.setMyCharHp(55)
    player.setMyCharHp(60)
    player.setMyCharHp(60)
    assert.equal(playLowHealthWarning.mock.callCount(), 1)
    player.setMyCharHp(61)
    player.setMyCharHp(59)
    assert.equal(playLowHealthWarning.mock.callCount(), 2)
})
