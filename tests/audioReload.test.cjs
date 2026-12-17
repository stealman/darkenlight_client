const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')
const vm = require('node:vm')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('reloading gathering sound banks replaces disposed sounds and every random variant plays', () => {
    let selected = 0
    const callbacks = []
    class Sound {
        constructor(name, url, scene, ready) {
            Object.assign(this, {name, scene, plays: 0})
            callbacks.push(ready)
        }
        setVolume() {}
        setPlaybackRate() {}
        play() { assert.equal(this.scene.disposed, false); this.plays++ }
    }
    const exports = {}
    const dependencies = {
        '@babylonjs/core': {Sound},
        './combatSoundTypes': loadTsWithStubs('src/babylon/audio/combatSoundTypes.ts'),
        '@/utils/utils': {Utils: {rollDice: () => selected}},
        '@/babylon/audio/audioUtils': {AudioUtils: {getVolumeRatioByDistance: () => 1}},
    }
    vm.runInNewContext(ts.transpileModule(readFileSync(join(__dirname, '../src/babylon/audio/audioManager.ts'), 'utf8'), {
        compilerOptions: {module: ts.ModuleKind.CommonJS},
    }).outputText, {exports, require: name => dependencies[name] || {}})
    const manager = exports.AudioManager
    const files = ['one.ogg', 'two.ogg', 'three.ogg', 'four.ogg']
    for (const [bank, play] of [[manager.miningSounds, 'playMiningSound'], [manager.lumberJackingSounds, 'playLumberJackingSound']]) {
        let previous
        for (let generation = 0; generation < 4; generation++) {
            if (previous) previous.disposed = true
            const scene = {disposed: false}
            manager.loadSoundArray(bank, files, 'gathering', scene, {volume: 1, playbackRate: 1})
            callbacks.splice(0).forEach(ready => ready())
            assert.equal(bank.length, files.length)
            for (selected = 0; selected < files.length; selected++) manager[play]({})
            assert.ok(bank.every(sound => sound.scene === scene && sound.plays === 1))
            previous = scene
        }
    }
})

test('moving mutes already playing footsteps from other party members until the player stops', () => {
    let playerAngle = null
    let playerSpeed = 0
    const myChar = {id: 1, getObjectType: () => 'C', getMoveAngle: () => playerAngle, getActualSpeed: () => playerSpeed}
    const partyTarget = loadTsWithStubs('src/gui/overlay/partyTarget.ts', {
        '@/data/partyManager': {PartyManager: {state: {value: {members: [{id: 1}, {id: 2}]}}}},
    })
    const {CharacterModel} = loadTsWithStubs('src/babylon/character/characterModel.ts', {
        '@/data/myPlayer': {MyPlayer: {myChar}},
        '@/gui/worldLoading': {worldLoading: {value: false}},
        '@/gui/overlay/partyTarget': partyTarget,
    })
    function model(parent) {
        const sound = {
            isPlaying: false, setPlaybackRate() {}, setVolume() {},
            play() { this.isPlaying = true },
            stop() { this.isPlaying = false },
        }
        return Object.assign(Object.create(CharacterModel.prototype), {
            parent,
            actualStepSound: null,
            footStepSounds: new Map([['dirt', sound]]),
            getStepSoundByTerrain: () => sound,
            getStepSoundParams: () => ({speed: 1, volume: 1}),
            sound,
        })
    }
    const own = model(myChar)
    const party = model({id: 2, getObjectType: () => 'C', getMoveAngle: () => 0})
    const stranger = model({id: 3, getObjectType: () => 'C', getMoveAngle: () => 0})
    party.checkActiveStepSound()
    assert.equal(party.sound.isPlaying, true)

    playerAngle = 0
    playerSpeed = 2
    for (const character of [own, party, stranger]) character.checkActiveStepSound()
    assert.equal(own.sound.isPlaying, true)
    assert.equal(party.sound.isPlaying, false)
    assert.equal(party.actualStepSound, null)
    assert.equal(stranger.sound.isPlaying, true)

    playerAngle = null
    party.checkActiveStepSound()
    assert.equal(party.sound.isPlaying, true)
})
