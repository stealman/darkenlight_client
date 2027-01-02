const {test} = require('node:test')
const assert = require('node:assert/strict')
const {loadTsWithStubs: load} = require('./loadTsWithStubs.cjs')

test('gathering replaces only the hand models and restores current gear on interruption', () => {
    const deps = {
        '@game/character/items/codebook/weaponsCodebook': load('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts'),
        '@game/character/items/codebook/armorsCodebook': {LeatherArmorModelIds: {}},
        '@game/world/equipmentDecorations': {paleWeaponModels: {}},
        './weaponEffect': load('src/data/items/weaponEffect.ts'),
        '@babylonjs/core': {Vector3: class {}},
        '@/utils/utils': {Utils: {getAngleBetweenPoints: () => 0}},
        '@/babylon/audio/audioManager': {AudioManager: {playMiningSound() {}, playLumberJackingSound() {}}},
        '@/data/myPlayer': {MyPlayer: {}},
        '@/babylon/item/equipManager': {EquipManager: {removeEquippedItem() {}}},
    }
    deps['@/data/items/item'] = load('src/data/items/item.ts', deps)
    const Character = load('src/babylon/character/character.ts', deps, ['./characterActionEffects']).default
    const {CharacterModel} = load('src/babylon/character/characterModel.ts', deps, ['./characterModelEquipment'])
    const char = Object.assign(Object.create(Character.prototype), {equipSet: new Map(), pos: {y: 0}})
    const model = char.model = Object.assign(Object.create(CharacterModel.prototype), {
        initialized: true, parent: char, equipSet: new Map(),
        setWeaponTrailEnabled() {},
        assignWeapon(id, material) { this.equipSet.set('WEAPON', {id, material}) },
        assignShield(id, material) { this.equipSet.set('SHIELD', {id, material}) },
    })
    model.refreshHands()
    assert.equal(char.getWeapon().nameKey, 'steel-pickaxe')
    assert.deepEqual(model.equipSet.get('WEAPON'), {id: 150, material: 0})
    assert.equal(char.equipSet.size, 0)
    char.isBot = true
    assert.equal(char.getWeapon(), null)
    char.isBot = false
    const shield = {modelId: 1400, materialId: 2}
    const sword = {modelId: 10, materialId: 3}
    char.equipSet.set('L_HAND', shield)
    assert.equal(char.getWeapon(), null)
    char.equipSet.set('R_HAND', sword)
    model.refreshHands()
    for (const [gt, id] of [['M', 150], ['L', 155]]) {
        const strike = {gt, dur: 800, x: 0, z: 1}
        char.startGathering(strike)
        const tool = model.equipSet.get('WEAPON')
        assert.deepEqual(tool, {id, material: 0})
        assert.equal(model.equipSet.has('SHIELD'), false)
        assert.equal(char.getWeapon(), sword)
        assert.equal(char.equipSet.get('L_HAND'), shield)
        char.finishGathering({gt, g: 0})
        char.startGathering(strike)
        assert.equal(model.equipSet.get('WEAPON'), tool)
        char.clearTimedAction()
        char.finishGathering({gt, g: 0})
        assert.deepEqual(model.equipSet.get('WEAPON'), {id: 10, material: 2})
        assert.deepEqual(model.equipSet.get('SHIELD'), {id: 1400, material: 1})
    }
    char.startGathering({gt: 'L', dur: 800, x: 0, z: 1})
    char.equipSet.clear()
    char.equipSet.set('R_HAND', {modelId: 510, materialId: 1})
    char.stopGathering()
    assert.deepEqual(model.equipSet.get('WEAPON'), {id: 510, material: 0})
    assert.equal(model.equipSet.has('SHIELD'), false)
})
