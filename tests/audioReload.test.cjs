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

test('workshop crafting selects its sound and stops it with the character action', () => {
    const played = []
    class Sound {
        constructor(name, url, scene, ready, options) {
            Object.assign(this, {name, url, scene, options, disposals: 0})
            this.onEndedObservable = {addOnce: callback => { this.end = callback }}
        }
        isReady() { return true }
        getVolume() { return this.options?.volume ?? 1 }
        setVolume(volume) { this.volume = volume }
        clone() { return new Sound(this.name, this.url, this.scene) }
        play() { played.push(this) }
        dispose() { this.disposals++ }
    }

    const {AudioManager} = loadTsWithStubs('src/babylon/audio/audioManager.ts', {
        '@babylonjs/core': {Sound, Engine: {}},
        '@/settings/settings': {Settings: {volume: 0.5, ambientVolume: 0.5}},
        '@/babylon/audio/audioUtils': {AudioUtils: {getVolumeRatioByDistance: () => 0.5}},
    }, ['./combatSoundTypes'])
    AudioManager.initialize({})
    const actions = loadTsWithStubs('src/data/actions/characterActions.ts')
    const MyPlayer = {myChar: null}
    const dependencies = {
        '@/babylon/audio/audioManager': {AudioManager},
        '@/data/actions/characterActions': actions,
        '@/data/myPlayer': {MyPlayer},
        '@/data/crafting/craftingManager': {CraftingTypes: {COOKING: 'COOKING'}, CraftingManager: {activeCraftingContext: null}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {getClosestStaticInDistance: () => null}},
    }
    const {default: Character} = loadTsWithStubs('src/babylon/character/character.ts', dependencies, ['./characterActionEffects'])
    const player = Object.assign(Object.create(Character.prototype), {id: 1})
    const nearby = Object.assign(Object.create(Character.prototype), {id: 2, pos: {x: 2, y: 0, z: 2}})
    MyPlayer.myChar = player

    for (const [type, name] of [
        ['NPC_WEAPONS', 'blacksmith'], ['NPC_METAL_ARMOR', 'blacksmith'],
        ['NPC_BOWS', 'carpenter'], ['NPC_STAVES_AND_WANDS', 'carpenter'], ['NPC_LEATHER_ARMOR', 'leatherwork'],
        ['NPC_POTIONS', 'alchemy'],
    ]) {
        player.startCrafting({id: 1, dur: 3000, type})
        const sound = played.at(-1)
        assert.equal(sound.url, `./sounds/gui/${name}.ogg`)
        assert.equal(sound.volume, 1)
        assert.equal(sound.disposals, 0)
        player.resolveTimedAction(player.activeTimedAction.endsAt)
        sound.end()
        assert.equal(sound.disposals, 1)
    }

    player.startCrafting({id: 1, dur: 3000, type: 'NPC_WEAPONS'})
    const ownSound = played.at(-1)
    nearby.startCrafting({id: 2, dur: 3000, type: 'NPC_WEAPONS'})
    const nearbySound = played.at(-1)
    assert.equal(nearbySound.volume, 0.5)
    nearby.clearTimedAction()
    assert.equal(nearbySound.disposals, 1)
    assert.equal(ownSound.disposals, 0)
    player.finishCrafting({id: 1, g: 0, q: 0})
    assert.equal(ownSound.disposals, 1)

    const count = played.length
    player.startCrafting({id: 1, dur: 3000, type: 'COOKING'})
    player.startCrafting({id: 1, dur: 3000, type: 'NPC_RESOURCES'})
    assert.equal(played.length, count)
})

test('landing sounds follow the equipment material and support a missing leather clip', async t => {
    let hasLeatherClip = false
    const fetchSound = t.mock.method(globalThis, 'fetch', async () => ({
        ok: hasLeatherClip,
        arrayBuffer: async () => Uint8Array.of(0x4f, 0x67, 0x67, 0x53).buffer,
    }))
    const {AudioManager} = loadTsWithStubs('src/babylon/audio/audioManager.ts', {
        '@babylonjs/core': {Engine: {}, Sound: class {
            constructor(name, url) { Object.assign(this, {name, url}) }
            setVolume() {}
            isReady() { return true }
        }},
        '@/settings/settings': {Settings: {volume: 0.5, ambientVolume: 0.5}},
        '@game/character/items/codebook/armorsCodebook': loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/armorsCodebook.ts'),
        '@game/character/items/codebook/weaponsCodebook': loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts'),
    }, ['./combatSoundTypes'])
    const scene = {}
    AudioManager.initialize(scene)
    const play = t.mock.method(AudioManager, 'playSoundAt', () => {})
    const position = {x: 2, z: 3}
    for (const [type, category, file] of [
        ['W', 'SWORD', 'drop-metal-weapon'], ['W', 'POLEARM', 'drop-metal-weapon'],
        ['W', 'BOW', 'drop-wooden-weapon'], ['W', 'WAND', 'drop-wooden-weapon'], ['W', 'STAFF', 'drop-wooden-weapon'],
        ['A', 'PLATE', 'drop-armor'], ['A', 'CHAIN', 'drop-armor'], ['A', 'SHIELD', 'drop-armor'],
        ['A', 'LEATHER', 'land-item-full'], ['J', null, 'land-item-full'], ['R', null, 'land-item-small'],
    ]) {
        AudioManager.playItemLandingSound(position, {
            cbType: type, weaponCategory: type === 'W' ? category : null, armorCategory: type === 'A' ? category : null,
            isEquippable: () => type !== 'R',
        })
        const [sound, source] = play.mock.calls.at(-1).arguments
        assert.equal(sound.url, `./sounds/sfx/${file}.ogg`)
        assert.equal(source, position)
    }

    hasLeatherClip = true
    await AudioManager.loadLeatherArmorLandingSound(scene, AudioManager.equipmentLandingSound)
    assert.equal(fetchSound.mock.calls.at(-1).arguments[0], './sounds/sfx/drop-leather-armor.ogg')
    AudioManager.playItemLandingSound(position, {cbType: 'A', armorCategory: 'LEATHER', isEquippable: () => true})
    assert.equal(play.mock.calls.at(-1).arguments[0].name, 'leatherArmorLanding')
})
