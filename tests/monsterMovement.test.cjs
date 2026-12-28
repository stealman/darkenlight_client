const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

// Exercise the model's movement without initializing the browser or game scene.
const paleGroup = {id: 3}
const constants = loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts')
const {MonsterModel} = loadTsWithStubs('src/babylon/monsters/monsterModel.ts', {
    '@game/game/mechanics/constants': constants,
    '@/babylon/world/worldRenderer': {WorldRenderer: {getSnowSurfaceHeight: () => undefined}},
    '@/babylon/monsters/monsterLoader': {MonsterLoader: {
        getMonsterClone: type => type.template, idleSunShadows: new Map(), idleModels: new Map(),
    }},
    '@/babylon/monsters/codebook/monsterCodebook': {MonsterGroups: {PALE: paleGroup}, MonsterCodebook: {initializeEquipAndAnimations() {}}},
})

test('all variants of a running model share the run frames through their asset path', () => {
    const {MonsterTemplates} = loadTsWithStubs('src/babylon/monsters/codebook/monsterTemplates.ts', {
        '@/babylon/utils': {BabylonUtils: {getSymVector: y => ({x: y, y, z: y})}},
        '@/babylon/gfx/monsterPersistentEffectTypes': {MonsterPersistentEffectTypes: {}},
    })
    for (const key of ['KOBOLD', 'KOBOLD_HUNTER', 'KOBOLD_PACK_LEADER', 'GREAT_SPIDER']) {
        const template = Object.create(MonsterTemplates[key])
        template.getAnimationClip = (name, from, to) => ({name, from, to})
        const model = Object.assign(Object.create(MonsterModel.prototype), {
            type: {template}, parent: {getModelHeight: () => 1}, nameTextNode: {position: {}},
            snapToPosition() {}, updateDistanceLod() {},
        })
        model.initializeModel()
        assert.deepEqual(model.runAnim, key === 'GREAT_SPIDER' ? undefined : {name: 'Run', from: 875, to: 950})
    }
})

test('the movement flag selects the run loop independently of aggro, with a walk fallback', () => {
    const model = Object.create(MonsterModel.prototype)
    model.activeAnims = new Set()
    model.type = {walkAnimSpeed: 2.1}
    model.parent = {}
    model.walkAnim = {name: 'walk'}
    model.runAnim = {name: 'run'}
    const played = []
    model.transitionToAnimation = (clip, fade, loop, speed) => {
        assert.ok(fade && loop)
        played.push([clip.name, speed])
    }
    model.doWalk()
    model.setHasAggro(true)
    model.parent.isRunning = true
    model.doWalk()
    model.parent.isRunning = false
    model.doWalk()
    model.setHasAggro(false)
    model.runAnimSpeed = 1.7
    model.parent.isRunning = true
    model.doWalk()
    model.runAnim = undefined
    model.doWalk()
    assert.deepEqual(played, [['walk', 2.1], ['run', 2.1], ['walk', 2.1], ['run', 1.7], ['walk', 2.1]])
    assert.equal(model.getMovementAnimationSpeed({name: 'attack'}), 1)
})

test('Pale pursuit accelerates the active walk clip and slows it down again when backing away', () => {
    const {moveSpeed, runSpeed} = constants.PALE_SPEEDS
    const walkAnim = {speed: 3}
    const model = Object.assign(Object.create(MonsterModel.prototype), {
        type: {walkAnimSpeed: 3, group: paleGroup}, parent: {moveSpeed: runSpeed, isRunning: true},
        activeAnims: new Set([walkAnim]), walkAnim, isActive: () => true,
        leaveIdleBody() {}, useAnimatedSunCaster() {},
    })
    model.doWalk()
    assert.equal(walkAnim.speed, 3 * runSpeed / moveSpeed)
    model.parent.moveSpeed = moveSpeed
    model.parent.isRunning = false
    model.doWalk()
    assert.equal(walkAnim.speed, 3)
})

test('monster position converges without overshooting, including a 100 ms frame', () => {
    for (const delta of [1 / 60, 1 / 30, 0.08, 0.1]) {
        const model = Object.create(MonsterModel.prototype)
        model.parent = {pos: {x: 12, y: 2, z: 7}, logicYpos: 3, moveSpeed: 3.2}
        model.node = {position: {x: 10, y: 2, z: 10}}
        model.mesh = {computeWorldMatrix() {}}
        model.resolveModelRotation = () => {}
        let previousDistance = Infinity
        for (let frame = 0; frame < 30; frame++) {
            model.resolveMovement(delta)
            const {x, y, z} = model.node.position
            assert.ok(x >= 10 && x <= 12, `x overshot at delta ${delta}`)
            assert.ok(z >= 7 && z <= 10, `z overshot at delta ${delta}`)
            assert.ok(y >= 2 && y <= 3, `y overshot at delta ${delta}`)
            const distance = Math.hypot(12 - x, 3 - y, 7 - z)
            assert.ok(distance <= previousDistance)
            previousDistance = distance
        }
    }
})
