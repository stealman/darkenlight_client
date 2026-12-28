const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('Pale troop types equip their combat weapons, shields and both server-selected bows', async () => {
    const core = await import('@babylonjs/core/index.js')
    const deps = {
        '@babylonjs/core': core,
        '@/babylon/utils': {BabylonUtils: {getSymVector: n => core.Vector3.One().scale(n)}},
        '@/babylon/character/humanModelRig': {HUMAN_MODEL_SCALE: [1, 1, 1]},
        '@/babylon/audio/combatSoundTypes': loadTsWithStubs('src/babylon/audio/combatSoundTypes.ts'),
        '@/babylon/gfx/monsterPersistentEffectTypes': loadTsWithStubs('src/babylon/gfx/monsterPersistentEffectTypes.ts'),
        '@/data/items/weaponEffect': loadTsWithStubs('src/data/items/weaponEffect.ts'),
        '@/utils/utils': {Utils: {rollDice: () => 0}},
        '@/data/items/item': loadTsWithStubs('src/data/items/item.ts', {
            '@game/world/equipmentDecorations': loadTsWithStubs('../../server/darkenlight_server/src/world/equipmentDecorations.ts'),
            '@game/character/items/codebook/armorsCodebook': loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/armorsCodebook.ts'),
        }),
    }
    const templates = loadTsWithStubs('src/babylon/monsters/codebook/monsterTemplates.ts', deps)
    const {MonsterCodebook, MonsterGroups, MonsterAATypes} = loadTsWithStubs('src/babylon/monsters/codebook/monsterCodebook.ts', {
        ...deps,
        '@/babylon/monsters/codebook/monsterTemplates': templates,
        '@/babylon/monsters/codebook/monsterBonesAnims': loadTsWithStubs('src/babylon/monsters/codebook/monsterBonesAnims.ts', deps),
    })
    assert.deepEqual(MonsterGroups.getById(3).getAllTypes().map(type => type.id).sort((a, b) => a - b), [4, 5, 6, 7, 8, 21])
    const {BodySoundTypes} = deps['@/babylon/audio/combatSoundTypes']
    const equipment = loadTsWithStubs('src/babylon/item/codebook/equipCbItem.ts', deps)
    const {PaleWeaponModels} = loadTsWithStubs('src/babylon/item/codebook/monsterEquipmentModels.ts', {
        ...deps, '@/babylon/item/codebook/equipCbItem': equipment,
    })
    for (const id of [2, 3, 20]) assert.equal(MonsterCodebook.getMonsterTypeById(id).bodySoundType, BodySoundTypes.HARD)
    for (const [id, weapon, shield] of [[4, 560, 1402], [6, 561, 1402], [7, 562, 1402], [8, 563], [5, 567], [5, 566], [21, 564], [21, 565]]) {
        const type = MonsterCodebook.getMonsterTypeById(id)
        const model = {
            type, parent: {weaponModelId: id === 21 || id === 5 ? weapon : undefined},
            template: {getAnimationClip: name => ({name})},
            assignRhand(value) { this.weapon = value },
            assignShield(value) { this.shield = value },
        }
        MonsterCodebook.initEquip(model)
        assert.equal(type.group, MonsterGroups.PALE)
        const size = 1.1
        const template = Object.values(templates.MonsterTemplates).find(t => t.id === type.templateId)
        assert.ok(template.scale.equalsWithEpsilon(core.Vector3.One().scale(.636 * size)))
        assert.equal(type.boxHeight, 1.8 * size)
        assert.ok(type.weapon.scale.equalsWithEpsilon(core.Vector3.One().scale(size)))
        if (shield) assert.ok(type.shield.scale.equalsWithEpsilon(type.weapon.scale))
        assert.equal(type.bodySoundType, id === 5 ? BodySoundTypes.SOFT : BodySoundTypes.METAL)
        const item = PaleWeaponModels.find(item => item.id === weapon)
        assert.ok(item.weaponBounds)
        if (id === 21) {
            assert.equal(type.bowTiming.arrowScale, .15 * size)
            assert.equal(type.bowTiming.lengthScale, .49 * size)
            assert.equal(item.weaponBounds, equipment.bowGripBounds)
        }
        if (id === 5 || id === 21) {
            assert.equal(type.weapon.elementOnlyInCombat, id === 21)
            assert.deepEqual(type.weapon.elementalEffect, {element: 'water', percent: deps['@/data/items/weaponEffect'].ELEMENT_REFERENCE})
        } else {
            assert.equal(type.weapon.elementalEffect, undefined)
            if (item.weaponTipPosition) assert.ok(item.weaponBounds.intersectsPoint(item.weaponTipPosition))
        }
        assert.equal(type.aaType === MonsterAATypes.RANGED_ARROW, id === 21)
        assert.equal(model.weapon, weapon)
        assert.equal(model.shield, shield)
        if (id === 7) assert.equal(model.attackAnims[0].name, 'Spear Thrust')
        if (id === 8) assert.equal(model.attackAnims[0].name, 'Greatsword Slash 1')
    }
})

test('switching Pale Soldier weapons restores the original stance, gait and attacks', () => {
    const {MonsterBonesAnims} = loadTsWithStubs('src/babylon/monsters/codebook/monsterBonesAnims.ts', {
        '@/data/items/item': {EquipSlotModelsCb: {PALE_GREATSWORD: {modelId: 563}, PALE_SPEAR: {modelId: 562}}},
    })
    const template = {getAnimationClip: (name, from, to) => ({name, from, to})}
    const model = {template}
    const equip = id => {
        MonsterBonesAnims.setPaleSoldierWeapon(model, id)
        for (const clip of model.attackAnims) {
            assert.equal(clip.meleeImpactOffset, 42)
            assert.equal(clip.blendInFrames, 10)
        }
        return model.attackAnims.map(clip => clip.name)
    }
    assert.deepEqual(equip(560), ['Slash 1', 'Slash 2'])
    const {walkAnim, combatIdleAnim} = model
    assert.deepEqual(equip(563), ['Greatsword Slash 1', 'Greatsword Slash 2'])
    assert.ok(model.weaponIdleAnim)
    assert.notDeepEqual(model.walkAnim, walkAnim)
    assert.notDeepEqual(model.combatIdleAnim, combatIdleAnim)
    assert.deepEqual(equip(562), ['Spear Thrust'])
    assert.equal(model.weaponIdleAnim, undefined)
    assert.deepEqual(model.walkAnim, walkAnim)
    assert.deepEqual(model.combatIdleAnim, combatIdleAnim)
    assert.deepEqual(equip(561), ['Slash 1', 'Slash 2'])
})

test('a Pale thrust hits on cue and reaches the guard blend before movement unlocks', () => {
    const constants = loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts')
    const {getMonsterAttackAnimationSpeed} = loadTsWithStubs('src/babylon/gfx/monsterAttackEffect.ts', {
        '@babylonjs/core': {Vector3: class {}},
        '@game/game/mechanics/constants': constants,
    })
    const strike = {fromFrame: 825, toFrame: 900, meleeImpactOffset: 42}
    const speed = getMonsterAttackAnimationSpeed(strike, 800)
    assert.equal(Math.round(strike.meleeImpactOffset / (speed * 0.06)), 800 * constants.MONSTER_ATTACK_IMPACT_PROGRESS)
    assert.equal(Math.round(75 / (speed * 0.06)), 929)
    assert.ok(48 * speed >= 75 * 0.83)
    assert.equal(getMonsterAttackAnimationSpeed({fromFrame: 625, toFrame: 700}, 800), 75 / 48)
    assert.equal(getMonsterAttackAnimationSpeed({fromFrame: 526, toFrame: 600}, 500, 572), 46 / 30)
})

test('a fast bow clip finishes blending before reaching over the shoulder', () => {
    const {MeshAnimation} = loadTsWithStubs('src/babylon/animations/animation.ts', {
        '@/babylon/scene/renderer': {Renderer: {animationSpeedRatio: 1}},
    })
    const {MonsterModel} = loadTsWithStubs('src/babylon/monsters/monsterModel.ts')
    const clip = () => new MeshAnimation({
        start() {}, stop() {}, pause() {}, goToFrame() {}, setWeightForAllAnimatables() {},
    }, 526, 600)
    const guard = clip(), shot = clip()
    shot.blendInFrames = 7
    const model = Object.assign(Object.create(MonsterModel.prototype), {
        activeAnims: new Set(), mesh: {isEnabled: () => true}, isActive: () => true,
    })
    model.transitionToAnimation(guard, false, true)
    model.transitionToAnimation(shot, true, false, 2.67)
    model.onAnimFrame()
    assert.ok(shot.weight > 0 && shot.weight < 1)
    assert.equal(shot.weight + guard.weight, 1)
    model.onAnimFrame()
    model.onAnimFrame()
    assert.equal(shot.weight, 1)
    assert.equal(guard.running, false)
})

test('a humanoid recovers into a looping guard between shots and relaxes on aggro loss', () => {
    const {MeshAnimation} = loadTsWithStubs('src/babylon/animations/animation.ts', {
        '@/babylon/scene/renderer': {Renderer: {animationSpeedRatio: 1}},
    })
    const {MonsterModel} = loadTsWithStubs('src/babylon/monsters/monsterModel.ts')
    const clip = (from, to) => new MeshAnimation({
        start() {}, stop() {}, pause() {}, goToFrame() {}, setWeightForAllAnimatables() {},
    }, from, to)
    const idle = clip(425, 545), guard = clip(1100, 1190), shot = clip(575, 650)
    const model = Object.assign(Object.create(MonsterModel.prototype), {
        activeAnims: new Set(), mesh: {isEnabled: () => true}, isActive: () => true,
        idleAnim: idle, combatIdleAnim: guard, template: {}, initialized: true,
    })
    const tick = frames => { for (let i = 0; i < frames; i++) model.onAnimFrame() }
    model.doIdle()
    tick(16)
    assert.ok(idle.running && !guard.running)
    model.setHasAggro(true)
    tick(16)
    assert.ok(guard.running && guard.loop && !idle.running)
    for (let i = 0; i < 2; i++) {
        model.transitionToAnimation(shot, true)
        tick(60)
        assert.ok(shot.running && !guard.running, 'guard cannot interrupt arrow release')
        tick(40)
        assert.ok(!shot.running && guard.running && guard.weight === 1 && !idle.running)
    }
    model.setHasAggro(false)
    tick(16)
    assert.ok(idle.running && !guard.running)
    const walk = clip(125, 200)
    model.transitionToAnimation(walk, true, true)
    model.setHasAggro(true)
    tick(16)
    assert.ok(walk.running && !guard.running, 'gaining aggro cannot interrupt movement')
    model.doIdle()
    tick(16)
    assert.ok(guard.running && !walk.running)
    model.transitionToAnimation(shot, true)
    model.setHasAggro(false)
    tick(16)
    assert.ok(shot.running && !idle.running, 'losing aggro cannot interrupt an attack')
    model.setHasAggro(true)
    model.isDying = true
    model.transitionToAnimation(clip(300, 400), true)
    tick(120)
    assert.ok(!guard.running, 'a death clip cannot trigger recovery')
})

test('switching from walk to attack keeps the previous pose and blends over several frames', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const renderer = {animationSpeedRatio: 1}
    const {MeshAnimation} = loadTsWithStubs('src/babylon/animations/animation.ts', {
        '@babylonjs/core': core,
        '@/babylon/scene/renderer': {Renderer: renderer},
    })
    const {MonsterModel} = loadTsWithStubs('src/babylon/monsters/monsterModel.ts', {})
    try {
        for (const ratio of [1, 3, 6]) {
            renderer.animationSpeedRatio = ratio
            const scene = new core.Scene(engine)
            const leg = new core.TransformNode('leg', scene)
            leg.rotationQuaternion = core.Quaternion.Identity()
            const makeClip = (name, angle) => {
                const group = new core.AnimationGroup(name, scene)
                const animation = new core.Animation(name, 'rotationQuaternion', 60, core.Animation.ANIMATIONTYPE_QUATERNION)
                const rotation = core.Quaternion.RotationAxis(core.Vector3.Right(), angle)
                animation.setKeys([{frame: 0, value: rotation}, {frame: 120, value: rotation}])
                group.addTargetedAnimation(animation, leg)
                return new MeshAnimation(group, 0, 120)
            }
            const walk = makeClip('Walk', 0.65)
            const attack = makeClip('Attack', -0.7)
            const model = Object.assign(Object.create(MonsterModel.prototype), {
                activeAnims: new Set(), mesh: {isEnabled: () => true}, isActive: () => true,
            })
            const pose = () => leg.rotationQuaternion.toEulerAngles().x
            const tick = () => {
                model.onAnimFrame()
                scene._animate(1000 * ratio / 60)
                return pose()
            }
            model.transitionToAnimation(walk, false, true)
            assert.ok(Math.abs(tick() - 0.65) < 1e-6)

            model.transitionToAnimation(attack, true)
            assert.ok(Math.abs(pose() - 0.65) < 1e-6, 'starting the attack does not snap to its first pose')
            assert.ok(Math.abs(tick() - 0.65) < 1e-6)
            assert.ok(tick() < 0.65 && pose() > -0.7)

            model.transitionToAnimation(walk, true, true)
            assert.equal(walk.running, true)
            assert.ok(walk.weightChange >= 0, 'returning to a fading walk restores its weight')
            for (let frame = 0; frame < 15; frame++) tick()
            assert.ok(Math.abs(pose() - 0.65) < 1e-6)
            assert.equal(attack.running, false)
            scene.dispose()
        }
    } finally {
        engine.dispose()
    }
})
