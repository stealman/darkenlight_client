const {test} = require('node:test')
const assert = require('node:assert/strict')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('reloading gathering sound banks replaces disposed sounds and every random variant plays', t => {
    t.mock.method(Math, 'random', () => 0)
    let selected = 0
    class Sound {
        constructor(name, url, scene) {
            Object.assign(this, {name, scene, plays: 0})
        }
        isReady() { return true }
        setVolume() {}
        setPlaybackRate(rate) { assert.equal(rate, 0.92) }
        play() { assert.equal(this.scene.disposed, false); this.plays++ }
    }
    const {AudioManager: manager} = loadTsWithStubs('src/babylon/audio/audioManager.ts', {
        '@babylonjs/core': {Sound},
        '@/utils/utils': {Utils: {rollDice: () => selected}},
        '@/babylon/audio/audioUtils': {AudioUtils: {getVolumeRatioByDistance: () => 1}},
    }, ['./combatSoundTypes'])
    const files = ['one.ogg', 'two.ogg', 'three.ogg', 'four.ogg']
    for (const [bank, play] of [[manager.miningSounds, 'playMiningSound'], [manager.lumberJackingSounds, 'playLumberJackingSound']]) {
        let previous
        for (let generation = 0; generation < 4; generation++) {
            if (previous) previous.disposed = true
            const scene = {disposed: false}
            manager.loadSoundArray(bank, files, 'gathering', scene, {volume: 1, playbackRate: 1})
            assert.equal(bank.length, files.length)
            for (selected = 0; selected < files.length; selected++) manager[play]({})
            assert.ok(bank.every(sound => sound.scene === scene && sound.plays === 1))
            previous = scene
        }
    }
})

test('overlapping hits and monster sounds vary independently around their configured rates', t => {
    const played = []
    class Sound {
        constructor(name, url, scene, ready, options) {
            Object.assign(this, {name, url, rate: options.playbackRate, volume: options.volume})
            this.onEndedObservable = {addOnce: callback => { this.end = callback }}
        }
        isReady() { return true }
        getVolume() { return this.volume }
        getPlaybackRate() { return this.rate }
        setVolume(volume) { this.volume = volume }
        setPlaybackRate(rate) { this.rate = rate }
        clone() { return new Sound(this.name, this.url, null, null, {volume: this.volume, playbackRate: this.rate}) }
        play() { this.isPlaying = true; played.push(this) }
        dispose() { this.disposed = true }
    }
    const {AudioManager} = loadTsWithStubs('src/babylon/audio/audioManager.ts', {
        '@babylonjs/core': {Sound},
        '@/utils/utils': {Utils: {rollDice: () => 0}},
        '@/babylon/audio/audioUtils': {AudioUtils: {getVolumeRatioByDistance: () => 0.5}},
    }, ['./combatSoundTypes'])
    AudioManager.loadCombatSounds({})
    AudioManager.loadDeathRattleSound('SKELETON', 'death-skeleton.ogg', {}, {volume: 0.7, playbackRate: 0.85})
    let roll = 0
    t.mock.method(Math, 'random', () => roll)
    AudioManager.playWeaponHit('SWORD', 'HARD', {}, true, 'fire')
    AudioManager.playDeathRattle('SKELETON', {})
    roll = 0.75
    AudioManager.playWeaponHit('SWORD', 'SOFT', {}, false, 'fire')
    AudioManager.playDeathRattle('SKELETON', {})
    assert.deepEqual(played.map(sound => sound.rate), [
        1.1 * 0.6 * 0.92, 0.9, 0.85 * 0.9, 1.1 * 1.04, 1.05, 0.85 * 1.05,
    ])
    assert.equal(played[0].volume, 0.6 * 0.5 * 1.6)
    assert.equal(played[3].url, played[0].url)
    assert.equal(played[3].volume, 0.6 * 0.5)
    for (const clone of played.slice(1)) {
        clone.end()
        assert.ok(clone.disposed)
    }
    played[0].isPlaying = false
    roll = 0.5
    AudioManager.playWeaponHit('SWORD', 'HARD')
    assert.equal(played.at(-1).rate, 1.1)
})

test('players, bots and guards use the correct voice once per death, never when loading a corpse', () => {
    const sounds = []
    const soundTypes = loadTsWithStubs('src/babylon/audio/combatSoundTypes.ts')
    const {AudioManager} = loadTsWithStubs('src/babylon/audio/audioManager.ts', {
        '@babylonjs/core': {Engine: {}, Sound: class {
            constructor(name, url) { this.url = url }
            setVolume() {}
        }},
        '@/settings/settings': {Settings: {volume: 0.5, ambientVolume: 0.5}},
        './combatSoundTypes': soundTypes,
    })
    AudioManager.initialize({})
    AudioManager.playSoundAt = (sound, pos) => sounds.push([sound.url, pos])
    const {default: Character} = loadTsWithStubs('src/babylon/character/character.ts', {
        '@/babylon/audio/audioManager': {AudioManager},
        '@/babylon/audio/combatSoundTypes': soundTypes,
    })
    const {Guard} = loadTsWithStubs('src/babylon/npc/npc.ts', {
        '@/babylon/character/character': {default: Character},
    })
    for (const [model, isBot] of [[Character, false], [Character, true], [Guard, false]]) {
        const pos = {x: 2, y: 0, z: 1}
        for (const [gender, voice] of [['M', 'male'], ['F', 'female']]) {
            const actor = Object.assign(Object.create(model.prototype), {gender, isBot, pos, dead: true, serverMoveTargets: []})
            actor.die()
            assert.equal(sounds.length, 0)
            actor.revive()
            actor.die()
            actor.die()
            assert.deepEqual(sounds.splice(0), [[`./sounds/monster/death-human-${voice}.ogg`, pos]])
        }
    }
})

test('footsteps keep a stable variation as speed changes and reroll on restart', t => {
    const {AudioManager} = loadTsWithStubs('src/babylon/audio/audioManager.ts', {}, ['./combatSoundTypes'])
    const sound = {
        play() { this.isPlaying = true },
        setPlaybackRate(rate) { this.rate = rate },
        setVolume() {},
    }
    let roll = 0
    t.mock.method(Math, 'random', () => roll)
    AudioManager.updateFootstepSound(sound, 1, 1)
    assert.equal(sound.rate, 0.95)
    roll = 0.75
    AudioManager.updateFootstepSound(sound, 1.2, 1)
    assert.equal(sound.rate, 1.2 * 0.95)
    sound.isPlaying = false
    AudioManager.updateFootstepSound(sound, 1, 1)
    assert.equal(sound.rate, 1.025)
})

test('moving mutes already playing footsteps from other party members until the player stops', () => {
    let playerAngle = null
    let playerSpeed = 0
    const myChar = {id: 1, getObjectType: () => 'C', getMoveAngle: () => playerAngle, getActualSpeed: () => playerSpeed}
    const partyTarget = loadTsWithStubs('src/gui/overlay/partyTarget.ts', {
        '@/data/partyManager': {PartyManager: {state: {value: {members: [{id: 1}, {id: 2}]}}}},
    })
    const {CharacterModel} = loadTsWithStubs('src/babylon/character/characterModel.ts', {
        '@/babylon/audio/audioManager': loadTsWithStubs('src/babylon/audio/audioManager.ts', {}, ['./combatSoundTypes']),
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
