const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const vm = require('node:vm')
const {humanModelFixture, humanEntries} = require('./humanModelFixture.cjs')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const ts = require('typescript')

function loadModule(path, dependencies, clock = Date, globals = {}) {
    const source = readFileSync(join(__dirname, '../src', path), 'utf8')
    const compiled = ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText
    const exports = {}
    vm.runInNewContext(compiled, {...globals, exports, Date: clock, require: name => dependencies[name] || {}})
    return exports
}

const weaponEffects = loadModule('data/items/weaponEffect.ts', {}, Date, {Map})
function loadWeaponEffects(core) {
    const strength = loadModule('babylon/gfx/enchantmentEffectStrength.ts', {'@/data/items/weaponEffect': weaponEffects})
    const glow = loadModule('babylon/gfx/spellGlowLayer.ts', {'@babylonjs/core': core})
    const ribbons = loadModule('babylon/gfx/lightningRibbons.ts', {'@babylonjs/core': core, './spellGlowLayer': glow})
    const groundSparks = loadModule('babylon/gfx/lightningGroundSparks.ts', {'@babylonjs/core': core, './lightningRibbons': ribbons})
    const impactLighting = loadModule('babylon/scene/lighting/impactLighting.ts', {'@babylonjs/core': core})
    const scorchMarks = loadModule('babylon/gfx/lightningScorchMarks.ts', {'@babylonjs/core': core, './lightningRibbons': ribbons})
    const lightning = loadModule('babylon/gfx/weaponLightningEffect.ts', {
        '@babylonjs/core': core, './lightningRibbons': ribbons, './enchantmentEffectStrength': strength,
    })
    const lightningImpact = loadModule('babylon/gfx/lightningImpact.ts', {
        '@babylonjs/core': core, './lightningRibbons': ribbons,
        './lightningGroundSparks': groundSparks, './lightningScorchMarks': scorchMarks, './spellGlowLayer': glow,
        '@/babylon/scene/lighting/impactLighting': impactLighting,
    })
    const enchantWisps = loadModule('babylon/gfx/elementalWeaponWisps.ts', {'@babylonjs/core': core, './lightningRibbons': ribbons})
    const flameWake = loadModule('babylon/gfx/weaponFlameWake.ts', {'@babylonjs/core': core, './spellGlowLayer': glow})
    const enchantParticles = loadModule('babylon/gfx/elementalWeaponParticles.ts', {
        '@babylonjs/core': core, './elementalWeaponWisps': enchantWisps, './weaponFlameWake': flameWake,
    })
    const elementalGroundImpact = loadModule('babylon/gfx/elementalGroundImpact.ts', {
        '@babylonjs/core': core, './elementalWeaponParticles': enchantParticles,
    })
    const elemental = loadModule('babylon/gfx/elementalWeaponEffect.ts', {
        '@babylonjs/core': core, './lightningImpact': lightningImpact, './enchantmentEffectStrength': strength,
        './elementalGroundImpact': elementalGroundImpact, './elementalWeaponParticles': enchantParticles,
        '@/babylon/scene/lighting/impactLighting': impactLighting,
    })
    const weaponAura = loadModule('babylon/gfx/weaponAura.ts', {
        '@babylonjs/core': core, './lightningRibbons': ribbons, './elementalWeaponParticles': enchantParticles,
    })
    return {elemental, enchantParticles, flameWake, lightning, impactLighting, glow, strength, weaponAura}
}

function overlayCanvasGlobals() {
    const {createCanvas} = require('@napi-rs/canvas')
    return {
        window: {devicePixelRatio: 1}, Image: class { naturalWidth = 112 },
        document: {createElement: () => createCanvas(1, 1)},
        getComputedStyle: () => ({getPropertyValue: () => '#ad382a'}),
    }
}

test('only local non-spell timed actions show a progress bar above the character', async () => {
    const globals = overlayCanvasGlobals()
    const {CharacterTimedAction, CharacterActions} = loadModule('data/actions/characterActions.ts',
        {'@/i18n': {t: key => key}}, {now: () => 0})
    const char = {activeTimedAction: new CharacterTimedAction(CharacterActions.RESTING.name, 1, 100, null, null)}
    const deps = {
        '@babylonjs/core': await import('@babylonjs/core/index.js'),
        '@/data/myPlayer': {MyPlayer: {myChar: char}},
        '@/gui/canvasTextUtils': loadModule('gui/canvasTextUtils.ts', {}, Date, globals),
        '@/utils/viewport': {ViewportManager: {movePositionToScreen() {}}},
    }
    const {OverlayIndicators} = loadModule('gui/overlay/overlayIndicators.ts', deps, Date, globals)
    const {OverlayLabels} = loadModule('gui/overlay/overlayLabels.ts', deps, Date, globals)
    const draws = []
    const ctx = {drawImage(...args) { draws.push(args) }, measureText: () => ({width: 30})}
    const view = {ctx, fontSize: 14}
    const indicators = new OverlayIndicators(view)
    indicators.initialize()
    const labels = new OverlayLabels(view, indicators)
    labels.renderOutlinedText = () => {}
    const pos = {x: 100, y: 80}
    indicators.renderDamagedBar(pos, 100, false)
    labels.renderCharacterLabel(pos, char, 50)
    const [frame, hp, progressFrame, progress] = draws
    assert.equal(progressFrame[0], frame[0])
    assert.equal(progressFrame[1], frame[1])
    assert.ok(progressFrame[2] + progressFrame[4] < frame[2])
    assert.notEqual(progress[0], hp[0])
    assert.equal(progress[3], hp[3] / 2)
    labels.renderCharacterLabel(pos, char, 100)
    assert.equal(draws[5][0], progress[0])
    assert.equal(draws[5][3], hp[3])
    labels.renderCharacterLabel(pos, char, 0)
    assert.equal(draws[6][0], frame[0])
    labels.renderCharacterLabel(pos, {...char}, 50)
    char.activeTimedAction = new CharacterTimedAction(CharacterActions.RESTING.name, 1, null, null, null)
    labels.renderCharacterLabel(pos, char, 50)
    assert.equal(draws.length, 7)
    for (const spell of [CharacterActions.MAGIC_ARROW, CharacterActions.HEALING_SPELL, CharacterActions.BURNING_FLAMES]) {
        char.activeTimedAction = new CharacterTimedAction(spell.name, 1, 100, null, null)
        labels.renderCharacterLabel(pos, char, 50)
        assert.equal(draws.length, 7, spell.name)
        assert.equal(char.activeTimedAction.getProgressPercent(50), 50)
    }
})

test('aggro alert lifts once, clears the name and HP bar, and fades after five seconds', () => {
    const globals = overlayCanvasGlobals()
    const MyPlayer = {worldId: 7}
    const monster = {hpPercent: 100, nameDisplayTime: 0, occludedNameUntil: 0, getNameTextNodeScreenPosition: () => ({x: 100, y: 80})}
    const MonsterManager = {monsters: new Map([[42, monster]]), visibleMonsters: new Set([42])}
    const {OverlayIndicators} = loadModule('gui/overlay/overlayIndicators.ts', {
        '@/data/myPlayer': {MyPlayer}, '@/babylon/monsters/monsterManager': {MonsterManager},
        '@/gui/canvasTextUtils': loadModule('gui/canvasTextUtils.ts', {}, Date, globals),
    }, {now: () => 1000}, globals)
    const view = {ctx: null, canvas: {}, fontSize: 14}
    const overlay = new OverlayIndicators(view)
    const drawn = []
    overlay.initialize()
    const ctx = {save() {}, restore() {}, drawImage(...args) {drawn.push({args, alpha: this.globalAlpha})}}
    view.ctx = ctx
    overlay.addMonsterAggroAlert({id: 42, worldId: 8})
    assert.equal(overlay.monsterAggroAlerts.size, 0)
    overlay.addMonsterAggroAlert({id: 42, worldId: 7})
    overlay.renderMonsterAggroAlerts(1000)
    const [icon, x, y, width, height] = drawn[0].args
    assert.equal(x + width / 2, 100)
    assert.ok(y + height < 80)
    overlay.renderMonsterAggroAlerts(1160)
    assert.ok(drawn[1].args[2] < y && drawn[1].args[3] > width)
    overlay.renderMonsterAggroAlerts(1350)
    overlay.renderMonsterAggroAlerts(2800)
    assert.deepEqual(drawn[2], drawn[0])
    assert.deepEqual(drawn[3], drawn[0])
    monster.nameDisplayTime = 5000
    overlay.renderMonsterAggroAlerts(3000)
    assert.equal(drawn[4].args[0], icon)
    assert.ok(drawn[4].args[2] + height <= y + height - view.fontSize)
    globals.window.devicePixelRatio = 2
    overlay.renderMonsterAggroAlerts(5800)
    assert.equal(icon.src, '/images/gui/aggro.png')
    assert.equal(drawn[5].args[0], icon)
    assert.deepEqual(drawn[5].args.slice(1), drawn[0].args.slice(1))
    assert.ok(drawn[5].alpha > 0 && drawn[5].alpha < drawn[0].alpha)
    overlay.renderMonsterAggroAlerts(6000)
    assert.equal(drawn.length, 6)
    assert.equal(overlay.monsterAggroAlerts.size, 0)
})

test('sitting shares one bench lookup every five frames and movement interrupts immediately', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    let frame = 100
    scene.getFrameId = () => frame
    let moving = false
    const parent = {id: 1, pos: new core.Vector3(4, 0, 4), autoAttackEnd: 0,
        getObjectType: () => 'C',
        getMoveAngle: () => moving ? 0 : null, getLookAngle: () => 0}
    const bench = {getSizeX: () => 2, getSizeZ: () => 1}
    let currentBench = bench
    const calls = []
    const {CharacterModel} = loadModule('babylon/character/characterModel.ts', {
        '@babylonjs/core': core,
        '@/data/myPlayer': {MyPlayer: {myChar: parent}},
        '@/data/actions/characterActions': {CharacterActions: {
            AUTO_ATTACK: {name: 'attack'}, MINING: {name: 'mining'}, LUMBERJACKING: {name: 'wood'},
        }},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {
            getBenchAtPosition: (x, z) => {calls.push([frame, x, z]); return currentBench},
        }},
    })
    try {
        const model = new CharacterModel(parent)
        model.model = {rotation: {y: 0}}
        model.idleAnim = {}
        model.sittingIdleAnim = {}
        for (; frame < 115; frame++) {
            assert.equal(model.getIdleAnimation(), model.sittingIdleAnim)
            model.actualAnim = model.sittingIdleAnim
            model.resolveModelRotation(1 / 60)
            model.getIdleAnimation()
        }
        assert.deepEqual(calls, [[100, 4, 4], [105, 4, 4], [110, 4, 4]])
        moving = true
        assert.equal(model.getIdleAnimation(), model.idleAnim)
        assert.equal(calls.length, 3)
        moving = false
        currentBench = null
        parent.pos.x = 8
        assert.equal(model.getIdleAnimation(), model.idleAnim)
        assert.deepEqual(calls.at(-1), [115, 8, 4])
        currentBench = bench
        frame = 119
        assert.equal(model.getIdleAnimation(), model.idleAnim, 'cache also retains misses')
        frame = 120
        assert.equal(model.getIdleAnimation(), model.sittingIdleAnim)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('new weapon models share their family attacks and magic weapons keep their melee animations', () => {
    const items = loadModule('data/items/item.ts', {
        '@game/world/equipmentDecorations': loadTsWithStubs('../../server/darkenlight_server/src/world/equipmentDecorations.ts'),
        './weaponEffect': weaponEffects,
        '@game/character/items/codebook/armorsCodebook': {LeatherArmorModelIds: {}},
    })
    const {CharacterModel} = loadModule('babylon/character/characterModel.ts', {'@/data/items/item': items})
    const {EquipSlotModelsCb: slots, WeaponCategories} = items
    const model = Object.assign(Object.create(CharacterModel.prototype), {
        slashAnim: 'slash', slashAnim2: 'slash2', leftSlashAnim: 'left', rightSlashAnim: 'right',
        greatAxeAttackAnim: 'heavy', twoHandedSwordAttackAnim: 'two-handed', twoHandedSwordAttackAnim2: 'two-handed2',
    })
    const swings = (modelId, weaponCategory) => model.getWeaponAttackAnimations({
        weaponCategory, slotInfo: slots.getById(modelId), isTwoHanded: () => false,
    })
    for (const [key, reference, category] of [
        ['SABER', 'LONGSWORD', 'SWORD'], ['FALCHION', 'BROADSWORD', 'SWORD'],
        ['TWO_HANDED_SWORD', 'GREATSWORD', 'SWORD'],
        ['BEARDED_HAND_AXE', 'HAND_AXE', 'AXE'], ['DOUBLE_BIT_HAND_AXE', 'BATTLE_AXE', 'AXE'],
        ['GUARD_SPEAR', 'HUNTING_SPEAR', 'POLEARM'], ['BARDICHE', 'HALBERD', 'POLEARM'],
        ['RANGER_BOW', 'RECURVE_BOW', 'BOW'],
    ]) {
        assert.deepEqual(swings(slots[key].modelId, category), swings(slots[reference].modelId, category), key)
    }
    for (const {modelId, category} of items.magicWeaponModels) {
        const reference = category === WeaponCategories.WAND ? slots.LIGHT_MACE : slots.WARHAMMER
        assert.deepEqual(swings(modelId, category), swings(reference.modelId, WeaponCategories.MACE))
    }
})

test('a predicted melee wind-up overlaps the live swing, synchronizes on confirmation and expires safely', async t => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    t.after(() => engine.dispose())
    let now = 0
    const {CharacterModel} = loadModule('babylon/character/characterModel.ts', {
        '@babylonjs/core': core,
        '@/babylon/animations/animation': loadModule('babylon/animations/animation.ts', {}),
        './humanModelRig': loadModule('babylon/character/humanModelRig.ts', {}),
        '@/data/myPlayer': {MyPlayer: {}},
        '@/data/items/item': {WeaponTypes: {BOW: 'bow'}},
        '@/utils/utils': {Utils: {rollDice: () => 0}},
    }, {now: () => now})
    for (const repeat of [true, false]) {
        const scene = new core.Scene(engine)
        const arm = new core.TransformNode('arm', scene)
        const clip = (name, start) => {
            const group = new core.AnimationGroup(name, scene)
            const anim = new core.Animation(name, 'position.x', 60, core.Animation.ANIMATIONTYPE_FLOAT)
            anim.setKeys([{frame: start, value: 0}, {frame: start + 75, value: 1}])
            group.addTargetedAnimation(anim, arm)
            return group
        }
        const first = clip('slash', 550), next = repeat ? first : clip('jab', 650), idle = clip('guard', 450)
        const groupCount = scene.animationGroups.length
        const weapon = {}, target = {hpPercent: 90}
        const parent = {
            getWeapon: () => weapon, getMoveAngle: () => null, isWeaponRanged: () => false,
            autoAttackMessage: {cd: 1500}, autoAttackCooldownEnd: 1500, autoAttackTarget: target,
        }
        const model = Object.assign(Object.create(CharacterModel.prototype), {
            parent, isActive: () => true, getCombatIdleAnimation: () => idle,
            getWeaponAttackAnimations: () => [now === 0 ? first : next],
        })
        const advance = end => {
            while (now < end) {
                now += 10
                if (model.followUp) model.updateFollowUp(now)
                model.advanceAnimationBlend(0.01)
                scene._animate(10)
            }
        }
        now = 0
        model.doAttackAnimation()
        advance(480)
        assert.ok(Math.abs(first.getCurrentFrame() - (first.from + 30)) < 1)
        advance(1000)
        assert.ok(Math.abs(first.getCurrentFrame() - (first.from + 50)) < 1)
        model.prepareFollowUp()
        advance(1390)
        const old = model.animTransition.outgoing[0].animation
        const before = old.getCurrentFrame()
        advance(1420)
        assert.ok(old.getCurrentFrame() > before)
        assert.ok(next.getCurrentFrame() > next.from)
        advance(1570) // Confirmation arrives one simulation tick late.
        const frame = next.getCurrentFrame()
        parent.autoAttackCooldownEnd = now + 1500
        model.doAttackAnimation()
        assert.equal(next.getCurrentFrame(), frame)
        advance(2050)
        assert.ok(Math.abs(next.getCurrentFrame() - (next.from + 30)) < 1)
        advance(2570)
        assert.ok(Math.abs(next.getCurrentFrame() - (next.from + 50)) < 1)
        assert.equal(scene.animationGroups.length, groupCount)
        model.prepareFollowUp()
        advance(3000)
        assert.ok(model.followUp.started)
        advance(3440)
        assert.equal(model.actualAnim, idle)
        assert.equal(scene.animationGroups.length, groupCount)
        assert.equal(next.isStarted, false)

        // Interrupt a faster weapon halfway through the overlap, including a repeated clip.
        parent.autoAttackMessage = {cd: 900}
        parent.autoAttackCooldownEnd = now + 900
        model.doAttackAnimation()
        advance(4040)
        model.prepareFollowUp()
        advance(4250)
        assert.ok(model.followUp.started)
        target.hpPercent = 0
        advance(4480)
        assert.equal(model.actualAnim, idle)
        assert.equal(model.animTransition, null)
        assert.equal(scene.animationGroups.length, groupCount)
        assert.equal(next.isStarted, false)
        scene.dispose()
    }
})

test('autoattacks blend into combat idle and back into a new swing even during the return', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const animations = loadModule('babylon/animations/animation.ts', {})
    const rig = loadModule('babylon/character/humanModelRig.ts', {})
    const {CharacterModel} = loadModule('babylon/character/characterModel.ts', {
        '@babylonjs/core': core,
        '@/babylon/animations/animation': animations,
        './humanModelRig': rig,
        '@/utils/utils': {Utils: {rollDice: () => 0}},
        '@/data/items/item': {WeaponTypes: {SWORD: 'sword', TWO_HANDED_SWORD: 'greatsword'},
            WeaponCategories: {AXE: 'axe', POLEARM: 'polearm'}},
    })
    try {
        for (const {shortGap, animateIdle, ps} of [
            {shortGap: false, animateIdle: true},
            {shortGap: false, animateIdle: false},
            {shortGap: true, animateIdle: true},
            {shortGap: false, animateIdle: true, ps: true},
        ]) {
            const scene = new core.Scene(engine)
            const leg = new core.TransformNode('leg', scene)
            leg.rotationQuaternion = core.Quaternion.Identity()
            const makeClip = (name, start, first, last = first) => {
                const group = new core.AnimationGroup(name, scene)
                const animation = new core.Animation(name, 'rotationQuaternion', 60, core.Animation.ANIMATIONTYPE_QUATERNION)
                const rotation = angle => core.Quaternion.RotationAxis(core.Vector3.Right(), angle)
                animation.setKeys([{frame: start, value: rotation(first)}, {frame: start + 60, value: rotation(last)}])
                group.addTargetedAnimation(animation, leg)
                return group
            }
            const idle = makeClip('combat idle', 450, 0.6)
            const attack = makeClip('slash', 550, -0.8, -0.4)
            const model = Object.assign(Object.create(CharacterModel.prototype), {
                parent: {
                    getWeapon: () => ({slotInfo: {weaponType: shortGap ? 'greatsword' : 'sword'},
                        isTwoHanded: () => shortGap}),
                    attackAnimationTime: 666.6,
                    autoAttackMessage: {cd: 1000, ps},
                    isWeaponRanged: () => false,
                    isRecentlyInCombat: () => true,
                },
                combatIdleAnim: shortGap ? undefined : idle,
                combatIdleTwoHandedAnim: shortGap ? idle : undefined,
                slashAnim: attack,
                greatAxeAttackAnim: attack,
                actualAnim: attack,
                isActive: () => true,
                shouldAnimateIdle: () => animateIdle,
            })
            function tick(elapsed = 1 / 60) {
                model.animTransition?.onFrame(elapsed)
                if (model.animTransition?.ended) model.animTransition = null
                scene._animate(elapsed * 1000)
                return leg.rotationQuaternion.toEulerAngles().x
            }
            const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} should equal ${expected}`)
            attack.start(false)
            for (let frame = 0; frame < 63; frame++) tick()
            assert.equal(attack.isStarted, false)
            near(tick(), -0.4)

            model.stopAnimation()
            near(tick(0), -0.4)
            const returning = tick()
            assert.ok(returning > -0.4 && returning < 0.6)
            if (!shortGap) {
                for (let frame = 0; frame < 17; frame++) {
                    model.stopAnimation()
                    tick()
                }
                model.stopAnimation()
                assert.equal(idle.isPlaying, animateIdle)
                assert.equal(attack.isStarted, false)
                near(tick(), 0.6)
            }

            const beforeAttack = shortGap ? returning : 0.6
            model.doAttackAnimation()
            near(attack.speedRatio, 1.25)
            near(tick(0), beforeAttack)
            const entering = tick()
            assert.ok(entering < beforeAttack && entering > -0.8)
            let currentPose = entering
            for (let frame = 0; frame < 10; frame++) currentPose = tick()
            assert.equal(idle.isStarted, false)
            if (shortGap) {
                model.doAttackAnimation()
                near(tick(0), currentPose)
                for (let frame = 0; frame < 10; frame++) tick()
            }
            assert.deepEqual(scene.animationGroups, [idle, attack])
            assert.equal(scene._activeAnimatables.length, 1)
            scene.dispose()
        }
    } finally {
        engine.dispose()
    }
})

test('low shows elemental attacks involving the player and medium also shows ordinary combat effects', () => {
    const {Settings} = loadModule('settings/settings.ts', {})
    const MyPlayer = {myChar: {}}
    const dependencies = {'@/settings/settings': {Settings}, '@/data/myPlayer': {MyPlayer}}
    const {CharacterModel} = loadModule('babylon/character/characterModel.ts', dependencies)
    const {MonsterModel} = loadModule('babylon/monsters/monsterModel.ts', dependencies)
    for (const level of ['LOW', 'MEDIUM', 'HIGH']) {
        Settings.setDetailLevel(level)
        for (const involved of [false, true]) {
            const expected = level === 'HIGH' || (level === 'MEDIUM' && involved)
            assert.equal(Settings.isCombatEffectEnabled(involved), expected)
            assert.equal(Settings.isCombatEffectEnabled(involved, true), level === 'HIGH' || involved)
            for (const Model of [CharacterModel, MonsterModel]) {
                const model = Object.create(Model.prototype)
                model.parent = {autoAttackTarget: involved ? MyPlayer.myChar : {}}
                const calls = []
                model.weaponEquipItem = {setWeaponTrailEnabled: enabled => calls.push(enabled)}
                model.setWeaponTrailEnabled(true)
                assert.equal(calls.length, expected ? 1 : 0, `${level}: ${Model.name}`)
                model.setWeaponTrailEnabled(false)
                assert.equal(calls.at(-1), false, 'ending an existing effect is always allowed')
            }
        }
    }
})

test('weapon trail stays stopped during delay and an interrupted swing cannot start it later', async () => {
    const core = await import('@babylonjs/core/index.js')
    let now = 1000
    const {Settings} = loadModule('settings/settings.ts', {})
    const glow = loadModule('babylon/gfx/spellGlowLayer.ts', {'@babylonjs/core': core})
    const {EquipItem} = loadModule('babylon/item/equipManager.ts', {
        '@babylonjs/core': core,
        '@/settings/settings': {Settings},
        '@/babylon/materials': {Materials: {}},
        '@/babylon/gfx/spellGlowLayer': glow,
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {invalidate() {}}},
    }, {now: () => now})
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        const {WeaponSwingTrail} = loadModule('babylon/gfx/weaponSwingTrail.ts', {'@babylonjs/core': core})
        const trail = new WeaponSwingTrail(scene)
        const item = Object.create(EquipItem.prototype)
        const world = core.Matrix.Identity()
        item.weaponTrail = trail
        item.type = {weaponTipInMesh: core.Vector3.Up()}
        item.parent = {worldMatrix: world}
        let updates = 0
        const sample = trail.sample.bind(trail)
        trail.sample = (...args) => { updates++; sample(...args) }
        item.setWeaponTrailEnabled(true)
        for (now = 1000; now < 1150; now += 10) {
            item.updateWeaponTrail(world, world)
        }
        assert.equal(updates, 0)
        item.updateWeaponTrail(world, world)
        assert.equal(updates, 1)
        assert.equal(trail.isEnabled(), true)
        item.stopWeaponTrailImmediately()
        item.setWeaponTrailEnabled(true)
        item.setWeaponTrailEnabled(false)
        now += 500
        item.updateWeaponTrail(world, world)
        assert.equal(updates, 1)
        assert.equal(trail.isEnabled(), false)

        glow.configureSpellGlowLayer(scene, true)
        item.setWeaponTrailEnabled(true, true)
        assert.equal(scene.effectLayers.length, 0)
        now += 100
        item.updateWeaponTrail(world, world)
        const [layer] = scene.effectLayers
        assert.ok(layer?._mainTexture.renderList.includes(trail))
        assert.ok(trail.radius > 0.3)
        now += 80
        item.updateWeaponTrail(world, world)
        item.setWeaponTrailEnabled(false)
        assert.equal(layer.isEnabled, true)
        now += 180
        item.updateWeaponTrail(world, world)
        assert.equal(layer.isEnabled, false)
        assert.equal(layer._mainTexture.renderList.includes(trail), false)
        item.setWeaponTrailEnabled(true)
        assert.equal(trail.radius, 0.3)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('weapon trail tapers over time at different frame rates and never bridges a teleport', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {WeaponSwingTrail} = loadModule('babylon/gfx/weaponSwingTrail.ts', {'@babylonjs/core': core})
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        const trail = new WeaponSwingTrail(scene, 32, 200)
        const tip = core.Vector3.Up()
        const pose = x => core.Matrix.Translation(x, 0, 0)
        trail.visibility = .5
        for (const step of [40, 10, 4]) {
            trail.reset()
            for (let t = 0; t <= 400; t += step) trail.sample(t, tip, pose(t / 100), .28)
            const p = trail.getVerticesData('position'), sweep = trail.getVerticesData('sweep')
            assert.equal(p[3], 4)
            assert.ok(Math.abs(sweep[2] - .5) < 1e-5)
            let previous = Infinity, tail = 0
            for (; tail < p.length; tail += 9) {
                const width = p[tail + 7] - p[tail + 1]
                assert.ok(width >= 0 && width <= previous)
                previous = width
                if (sweep[tail + 1] === 1) break
            }
            assert.equal(previous, 0)
            assert.ok(Math.abs(p[tail + 3] - 2) < .02, 'tail is 200 ms behind the tip')
        }
        trail.sample(410, tip, pose(20), .28)
        const p = trail.getVerticesData('position')
        assert.ok(p.every((value, i) => i % 3 || value === 20))
        trail.sample(425, tip, pose(20), .28)
        assert.equal(trail.getVerticesData('sweep')[2], 0, 'stationary blade emits no light')
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('weapon trail follows the rendered tip for item offsets and full bone attachments', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {Bone, Matrix, MeshBuilder, NullEngine, Quaternion, Scene, Skeleton, Vector3} = core
    const engine = new NullEngine()
    const scene = new Scene(engine)
    scene.activeCamera = new core.FreeCamera('camera', new Vector3(3, 5, 6), scene)
    scene.activeCamera.getViewMatrix()
    let now = 1000
    const compactMaterial = new core.StandardMaterial('compact test trail', scene)
    const {enchantParticles, lightning, strength, weaponAura} = loadWeaponEffects(core)
    const {EquipItem, EquipItemType, EquipManager} = loadModule('babylon/item/equipManager.ts', {
        '@babylonjs/core': core,
        '@/babylon/gfx/weaponAura': weaponAura,
        '@/babylon/gfx/elementalWeaponParticles': enchantParticles,
        '@/babylon/gfx/enchantmentEffectStrength': strength,
        '@/babylon/gfx/weaponLightningEffect': lightning,
        '@/settings/settings': {Settings: {isDetailLevelMedium: () => false}},
        '@/babylon/materials': {Materials: {compactWeaponTrailMaterial: compactMaterial}},
        '@/babylon/gfx/weaponSwingTrail': loadModule('babylon/gfx/weaponSwingTrail.ts', {'@babylonjs/core': core}),
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {invalidate() {}}},
    }, {now: () => now})
    try {
        const mesh = MeshBuilder.CreateBox('weapon geometry', {}, scene)
        mesh.position.set(1, 0, -0.5)
        mesh.rotation.y = 0.4
        mesh.computeWorldMatrix(true)
        const type = new EquipItemType({id: 1, matCols: 1, matRows: 1, weaponTipPosition: new Vector3(0, 4.609, 0),
            resolveMaterialAtlasIndex: () => 0})
        type.mesh = mesh
        type.weaponTipInMesh = new Vector3(0, 1.106, 0)
        type.updateCount(1)
        const skeleton = new Skeleton('test rig', 'test rig', scene)
        const bone = new Bone('hand', skeleton, null, Matrix.Translation(0, 0.6, 0))
        const parent = {worldMatrix: Matrix.Translation(2, 1, 3), rotationQuaternion: Quaternion.Identity(),
            getMasterNode: () => mesh, getOwnerId: () => 1}
        const item = new EquipItem(type, 0, parent, bone, new Vector3(0.8, 1.1, 0.7), new Vector3(0.4, 0.7, 0.9),
            new Vector3(0.3, -0.1, 0.2),
            {radius: 0.13, samples: 16, fadeDuration: 110})
        EquipManager.equippedItems.set(type, new Set([item]))
        skeleton.prepare()
        item.onFrame()
        item.setWeaponTrailEnabled(true)
        EquipManager.onFrame()
        assert.ok(!scene.particleSystems.some(system => system.name.startsWith('elementalWeaponAura')))
        assert.equal(item.weaponTrail.material, compactMaterial)
        assert.equal(item.weaponTrail.radius, 0.13)
        assert.equal(item.weaponTrail.history.length, 16)
        now += 160
        const verifyTrail = () => {
            EquipManager.onFrame()
            scene.onBeforeRenderObservable.notifyObservers(scene)
            const batchMatrix = Matrix.FromArray(type.instanceBuffer).multiply(mesh.getWorldMatrix())
            const expected = Vector3.TransformCoordinates(type.weaponTipInMesh, batchMatrix)
            const points = item.weaponTrail.getVerticesData('position')
            assert.ok(Vector3.Distance(Vector3.FromArray(points, 3), expected) < 1e-5)
            return expected
        }
        const first = verifyTrail()
        item.attachUsingFullBoneTransform(Matrix.RotationX(0.8).multiply(Matrix.Translation(0.3, 0.2, 0)), false)
        const transformed = verifyTrail()
        assert.ok(Vector3.Distance(first, transformed) > 0.1)
        now += 111
        verifyTrail()
        item.setWeaponTrailEnabled(false)
        assert.equal(item.weaponTrailFadeEnd, now + 110)
        now += 110
        EquipManager.onFrame()
        assert.equal(item.weaponTrail.isEnabled(), false)
        const bounds = new core.BoundingBox(new Vector3(-0.15, 0.41, -0.035), new Vector3(0.13, 1.03, 0.045),
            Matrix.RotationZ(-0.47).multiply(Matrix.Translation(0.12, -0.04, 0.028)))
        type.weaponBoundsInMesh = bounds
        item.setWeaponEffect({element: 'air', percent: 20})
        EquipManager.onFrame()
        assert.ok(item.getLightningOrigin().equalsWithEpsilon(transformed))
        const aura = scene.getMeshByName('weaponLightningCharge')
        const sampleCenters = new Set()
        let longestArc = 0
        for (let frame = 0; frame < 40; frame++) {
            now += 34
            bone.setPosition(new Vector3(0.1 * frame, 0.6, -0.03 * frame))
            skeleton.prepare()
            EquipManager.onFrame()
            const meshToWorld = Matrix.FromArray(type.instanceBuffer).multiply(mesh.getWorldMatrix())
            const worldToBox = bounds.getWorldMatrix().multiply(meshToWorld).invert()
            const vertices = aura.getVerticesData(core.VertexBuffer.PositionKind)
            const colors = aura.getVerticesData(core.VertexBuffer.ColorKind)
            let minY = Infinity, maxY = -Infinity
            for (let i = 0; i < vertices.length / 3; i += 2) {
                // Each idle arc has four quads of four vertices each.
                if (i % 16 === 0) {
                    minY = Infinity
                    maxY = -Infinity
                }
                if (colors[i * 4 + 3] <= 0.01) continue
                const center = Vector3.Center(Vector3.FromArray(vertices, i * 3), Vector3.FromArray(vertices, i * 3 + 3))
                Vector3.TransformCoordinatesToRef(center, worldToBox, center)
                for (const axis of ['x', 'y', 'z']) {
                    assert.ok(center[axis] >= bounds.minimum[axis] - 1e-5 && center[axis] <= bounds.maximum[axis] + 1e-5)
                }
                sampleCenters.add(center.y.toFixed(2))
                minY = Math.min(minY, center.y)
                maxY = Math.max(maxY, center.y)
                longestArc = Math.max(longestArc, maxY - minY)
            }
        }
        assert.ok(sampleCenters.size > 6, 'idle arcs sample different parts of the rotating blade box')
        assert.ok(longestArc > (bounds.maximum.y - bounds.minimum.y) * 0.5, 'idle arcs can span over half the blade box length')
        item.setWeaponEffect({element: 'air', percent: 20}, 0.4)
        const sparkBands = new Set(), sparkFaces = new Set()
        for (let frame = 0; frame < 80; frame++) {
            now += 19
            bone.setPosition(new Vector3(4, 0.6 + frame * 0.02, -1.2))
            skeleton.prepare()
            EquipManager.onFrame()
            const meshToWorld = Matrix.FromArray(type.instanceBuffer).multiply(mesh.getWorldMatrix())
            const worldToBox = bounds.getWorldMatrix().multiply(meshToWorld).invert()
            const vertices = aura.getVerticesData(core.VertexBuffer.PositionKind)
            const colors = aura.getVerticesData(core.VertexBuffer.ColorKind)
            for (let i = 0; i < vertices.length / 3; i += 4) {
                if (colors[i * 4] !== 0 || colors[i * 4 + 3] <= 0.015) continue
                const rear = Vector3.Center(Vector3.FromArray(vertices, i * 3), Vector3.FromArray(vertices, i * 3 + 3))
                Vector3.TransformCoordinatesToRef(rear, worldToBox, rear)
                const face = Math.abs(rear.z - bounds.minimum.z) < 1e-5 ? 'near' : Math.abs(rear.z - bounds.maximum.z) < 1e-5 ? 'far' : undefined
                if (!face) continue
                const along = (rear.y - bounds.minimum.y) / (bounds.maximum.y - bounds.minimum.y)
                if (along < 0 || along >= 1) continue
                sparkFaces.add(face)
                sparkBands.add(Math.floor(along * 4))
            }
        }
        assert.equal(sparkBands.size, 4, 'charged sparks start in every quarter of the rotating blade box')
        assert.equal(sparkFaces.size, 2, 'charged sparks break away from both faces')
        item.setWeaponEffect({element: 'fire', percent: 20}, 0.82)
        assert.equal(aura.isDisposed(), true)
        EquipManager.onFrame()
        const flame = scene.particleSystems.find(system => system.name === 'elementalWeaponAura-fire-flame')
        const origin = Vector3.Zero()
        flame.startPositionFunction(Matrix.Identity(), origin)
        const meshToWorld = Matrix.FromArray(type.instanceBuffer).multiply(mesh.getWorldMatrix())
        const worldToBox = bounds.getWorldMatrix().multiply(meshToWorld).invert()
        const onBlade = Vector3.TransformCoordinates(origin, worldToBox)
        assert.ok(onBlade.y >= bounds.minimum.y && onBlade.y <= bounds.maximum.y)
        assert.ok(onBlade.z < bounds.minimum.z || onBlade.z > bounds.maximum.z)
        for (const kind of Object.keys(weaponEffects.weaponEffectReference)) {
            item.setWeaponEffect({kind, ratio: .75})
            EquipManager.onFrame()
            const meshes = scene.meshes.filter(mesh => mesh.name.startsWith('weaponAura-'))
            assert.equal(meshes.length, 1)
            assert.equal(meshes[0].name, 'weaponAura-' + kind)
            item.setWeaponEffect({kind, ratio: 2}, .95)
            EquipManager.onFrame()
            assert.ok(meshes[0].getVerticesData('position').every(Number.isFinite))
            assert.ok(meshes[0].getVerticesData('color').some((value, i) => i % 4 === 3 && value > 0))
            assert.equal(meshes[0].isDisposed(), false)
        }
        item.setWeaponEffect()
        assert.ok(!scene.meshes.some(mesh => mesh.name.startsWith('weaponAura-')))
        assert.ok(!scene.particleSystems.some(system => system.name.startsWith('weaponPoison-')))
        assert.ok(!scene.particleSystems.includes(flame))
        item.disposeWeaponTrail()
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('non-elemental strokes stay readable when zoomed out and stop growing past the game camera', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {weaponAura: {WeaponAura}} = loadWeaponEffects(core)
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        const {Vector3} = core
        const camera = scene.activeCamera = new core.FreeCamera('camera', Vector3.Zero(), scene)
        const aura = new WeaponAura(scene, 'precision')
        const tip = new Vector3(0, 1, 0)
        const sample = distance => {
            camera.position.set(0, 1, -distance)
            camera.getViewMatrix(true)
            aura.update(Vector3.Zero(), tip, 1000, .75, .12)
            const mesh = scene.getMeshByName('weaponAura-precision')
            const positions = mesh.getVerticesData('position')
            return {
                width: Vector3.Distance(Vector3.FromArray(positions), Vector3.FromArray(positions, 3)),
                brightness: mesh.getVerticesData('color')[3],
            }
        }
        const close = sample(3), game = sample(21), distant = sample(50)
        assert.ok(game.width > close.width && game.brightness > close.brightness)
        assert.ok(Math.abs(distant.width - game.width) < .0001)
        assert.equal(distant.brightness, game.brightness)
        aura.dispose()
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('elemental visual strength has a half-strength floor and grows more slowly toward the cap', () => {
    const {elementalEffectStrength: strength} = loadModule('babylon/gfx/enchantmentEffectStrength.ts', {'@/data/items/weaponEffect': weaponEffects})
    assert.equal(strength(0), 0)
    assert.equal(strength(2), 0.5)
    assert.equal(strength(5), 0.5)
    assert.equal(strength(20), 1)
    assert.ok(strength(20) < strength(35) && strength(35) < strength(45))
    assert.ok(strength(45) < strength(60) && strength(1e6) <= 1.25)
    assert.equal(strength(Infinity), 0)
    assert.ok(strength(10) - strength(5) > strength(20) - strength(15))
})

test('elemental weapon auras ramp along the blade and hits layer distinct bursts, light and ground effects', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {elemental: {ElementalWeaponImpactEffect}, enchantParticles: {ElementalWeaponAura}, impactLighting} = loadWeaponEffects(core)
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        const target = {pos: new core.Vector3(5, 1, 0), getBoxSize: () => 1, getModelHeight: () => 2,
            isEffectVisible: includeDying => includeDying}
        const receiver = new core.PBRMaterial('impact receiver', scene)
        impactLighting.addImpactLighting(receiver)
        const plugin = receiver.pluginManager.getPlugin('ImpactLighting')
        const tints = new Set()
        const base = core.Vector3.Zero(), tip = new core.Vector3(0, 1, 0)
        for (const [element, primary] of [['fire', 'flame'], ['water', 'shard'], ['nature', 'leaf']]) {
            const aura = new ElementalWeaponAura(scene, element)
            aura.update(base, tip, .5, .12)
            const layers = scene.particleSystems.filter(system => system.name.startsWith('elementalWeaponAura'))
            assert.equal(layers.length, 2)
            const idleRates = layers.map(layer => layer.emitRate)
            aura.update(base, tip, .5, 1)
            const weakRates = layers.map(layer => layer.emitRate)
            aura.update(base, tip, 1, 1)
            assert.ok(layers.every((layer, i) => layer.emitRate === weakRates[i] * 2 && weakRates[i] > idleRates[i]))
            aura.dispose()
            assert.equal(scene.particleSystems.length, 0)

            const effect = new ElementalWeaponImpactEffect(scene, target, core.Vector3.Zero(), {element, percent: 20}, undefined, () => 1)
            effect.onStart(1000)
            const spray = scene.particleSystems.find(system => system.name === `elementalImpact-${element}-${primary}`)
            assert.ok(spray.emitter.x < target.pos.x && spray.emitter.y > target.pos.y)
            assert.ok(scene.particleSystems.length >= 3)
            assert.ok(spray.manualEmitCount >= 30)
            const surface = scene.getMeshByName(`elementalImpactGround-${element}`)
            assert.ok(surface)
            const groundFlames = scene.particleSystems.find(system => system.name === 'elementalImpactGround-fire-flames')
            assert.equal(!!groundFlames, element === 'fire')
            if (groundFlames) {
                const flameOrigin = core.Vector3.Zero()
                groundFlames.startPositionFunction(core.Matrix.Identity(), flameOrigin)
                assert.equal(flameOrigin.y, 1.13)
                assert.ok(core.Vector3.Distance(flameOrigin, target.pos) > .15)
            }
            plugin.hardBindForSubMesh({updateFloat4: (name, r, g, b) => { if (name.endsWith('Tint')) tints.add([r, g, b].join()) }})
            effect.onUpdate(1350)
            assert.ok(!effect.isFinished(1350))
            assert.ok(effect.isFinished(2000))
            effect.onEnd()
            assert.ok(surface.isDisposed())
            assert.equal(scene.particleSystems.length, 0)
        }
        assert.equal(tints.size, 3)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('elemental fire wake stitches blade poses together and fades after the swing', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {flameWake: {WeaponFlameWake}} = loadWeaponEffects(core)
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        const trail = new WeaponFlameWake(scene)
        const mesh = scene.getMeshByName('elementalWeaponFlameWake')
        const base = core.Vector3.Zero(), tip = new core.Vector3(0, 1, 0)
        const bounds = new core.BoundingBox(new core.Vector3(-.06, 0, -.02), new core.Vector3(.06, 1, .02))
        trail.update(1000, base, tip, 0, bounds, core.Matrix.Identity())
        assert.ok(!mesh.isEnabled())
        trail.update(1016, base, tip, .8, bounds, core.Matrix.Identity())
        trail.update(1032, base, tip, .8, bounds, core.Matrix.Translation(.13, 0, 0))
        trail.update(1048, base, tip, .8, bounds, core.Matrix.Translation(.52, 0, 0))
        assert.ok(mesh.isEnabled())
        const positions = mesh.getVerticesData(core.VertexBuffer.PositionKind)
        assert.ok(positions[0] > positions[6] && positions[6] > positions[12])
        assert.ok(Math.abs(positions[4] - 1.07) < 1e-6)
        assert.deepEqual(Array.from(mesh.getIndices().slice(0, 12)), [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5])
        const colors = mesh.getVerticesData(core.VertexBuffer.ColorKind)
        const peak = colors[3]
        assert.ok(peak > colors[11] && colors[11] > 0)
        trail.update(1100, base, tip, 0)
        assert.ok(mesh.isEnabled() && mesh.getVerticesData(core.VertexBuffer.ColorKind)[3] < peak)
        trail.update(1200, base, tip, 0)
        assert.ok(!mesh.isEnabled())
        trail.dispose()
        assert.ok(mesh.isDisposed())
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('idle light buffers clear once and reactivate after a flash or a nearby ally', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const deps = {'@babylonjs/core': core}
    const party = loadModule('babylon/scene/lighting/partyLighting.ts', {
        ...deps,
        '@/babylon/scene/lighting/lightConfig': loadModule('babylon/scene/lighting/lightConfig.ts', deps),
        '@/babylon/world/actorContactShadowProfile': loadModule('babylon/world/actorContactShadowProfile.ts', {}),
    })
    const impact = loadModule('babylon/scene/lighting/impactLighting.ts', deps)
    try {
        const material = new core.PBRMaterial('receiver', scene)
        party.initializePartyLighting(scene)
        party.addPartyLighting(material)
        impact.addImpactLighting(material)
        const values = new Map()
        const buffer = {useUbo: true, updateFloat2() {}, updateFloat4(name, x, y, z, w) {values.set(name, w)}}
        const bind = () => {
            values.clear()
            for (const name of ['PartyLighting', 'ImpactLighting']) material.pluginManager.getPlugin(name).hardBindForSubMesh(buffer)
        }
        bind()
        assert.equal(values.get('impactLight0'), 0)
        bind()
        assert.equal(values.size, 0)
        const ally = {insideView: true, model: {initialized: true, node: {
            isEnabled: () => true, getAbsolutePosition: () => core.Vector3.Zero(),
        }}, getModelHeight: () => 1.8, getBoxSize: () => 1}
        party.updatePartyLighting(scene, 1, 1, 1, [{id: 2, worldId: 1}], new Map([[2, ally]]))
        const flash = impact.createImpactFlash(scene, core.Vector3.Zero(), 1)
        bind()
        assert.ok(values.get('partyLightSource0') > 0 && values.get('impactLight0') > 0)
        flash.dispose()
        party.updatePartyLighting(scene, 0, 1, 1, [], new Map())
        bind()
        assert.equal(values.get('partyLightSource0'), 0)
        assert.equal(values.get('impactLight0'), 0)
        bind()
        assert.equal(values.size, 0)
        const plain = {...buffer, useUbo: false}
        for (const name of ['PartyLighting', 'ImpactLighting']) {
            const plugin = material.pluginManager.getPlugin(name)
            plugin.hardBindForSubMesh(plain)
            values.clear()
            plugin.hardBindForSubMesh(plain)
            assert.ok(values.size > 0)
        }
    } finally {
        engine.dispose()
    }
})

test('Frostbite extinguishes flames without the ordinary particle fade on the same character only', () => {
    const ended = []
    class BurningEffect {
        constructor(id) {this.target = {id, isEffectVisible: () => true}}
        onEnd() {ended.push('fade ' + this.target.id)}
        dispose() {ended.push('extinguish ' + this.target.id)}
    }
    const {GfxManager: gfx} = loadModule('babylon/gfx/gfxManager.ts', {
        '@/babylon/gfx/burningEffect': {BurningEffect},
    })
    for (const id of [1, 2]) gfx.activeCharacterAffects.set(gfx.getAffectKey(id, 6), new BurningEffect(id))
    gfx.cleanupInactiveCharacterAffects(new Set([gfx.getAffectKey(1, 13)]), 100)
    assert.deepEqual(ended, ['extinguish 1', 'fade 2'])
    assert.equal(gfx.activeCharacterAffects.size, 0)
})

test('Slow tooltip skips snow duration and counts down a concurrent timed effect', () => {
    const deps = {'@/i18n': {t: key => key}}
    const {ClientAffectGroup} = loadModule('data/affects.ts', deps)
    const {MyStatusPanel} = loadModule('gui/myStatusPanel.ts', deps)
    const snow = new ClientAffectGroup({id: 5, p: 2, af: [{data: [5, Infinity, 2]}], lastUpdatedAt: 1000})
    assert.equal(MyStatusPanel.buildAffectTooltipContent(snow, 3000).topRightText, null)
    snow.af.push({data: [6, 65, 1]})
    assert.equal(MyStatusPanel.buildAffectTooltipContent(snow, 3000).topRightText, '1:03')
})

test('Frostbite breaks in place, freezes at each footfall and regrows only after stopping', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    engine.getCaps().instancedArrays = true
    const scene = new core.Scene(engine)
    const deps = {'@babylonjs/core': core, '@/i18n': {t: key => key}}
    deps['@/utils/utils'] = {Utils: {sampleLoadedGroundY: x => x * .1}}
    deps['./elementalWeaponParticles'] = loadModule('babylon/gfx/elementalWeaponParticles.ts', deps)
    const {ClientAffectGroup} = loadModule('data/affects.ts', deps)
    const status = new ClientAffectGroup({id: 13, p: 6, af: [{data: [14, 10, 6]}]})
    assert.equal(status.getIconBadgeLabel(), '6')
    assert.equal(status.getMinDurationSeconds(), 10)
    assert.ok(status.isAdverse())
    assert.ok(readFileSync(join(__dirname, '../public', status.getImageUrl())).length)
    const actor = id => {
        const node = new core.TransformNode('actor' + id, scene)
        const feet = {L: new core.TransformNode('left', scene), R: new core.TransformNode('right', scene)}
        return {id, node, feet, getEffectFootNode: side => feet[side], getEffectAnchorNode: () => node, isEffectVisible: () => true,
            publiclyVisibleAffects: new Map([[13, {p: 5, timed: true}]])}
    }
    const player = actor(1), ally = actor(2)
    const visibleCharacters = new Set([2])
    const affectGroups = [status]
    deps['@/data/myPlayer'] = {MyPlayer: {myChar: player, affectGroups}}
    deps['@/babylon/character/characterManager'] = {CharacterManager: {visibleCharacters, characters: new Map([[2, ally]])}}
    deps['@/babylon/gfx/frostbiteStatusEffect'] = loadModule('babylon/gfx/frostbiteStatusEffect.ts', deps)
    const {GfxManager: gfx} = loadModule('babylon/gfx/gfxManager.ts', deps)
    try {
        gfx.syncCharacterAffects(100)
        assert.equal(scene.meshes.length, 2)
        const [ice] = scene.meshes
        const {timing, matrices} = gfx.activeCharacterAffects.get('1_13').ice
        const mist = gfx.activeCharacterAffects.get('1_13').ice.mist
        const restingRate = mist.emitRate
        const move = (time, x, leftDown) => {
            player.node.position.set(x, .1 * x, 0)
            player.feet.L.position.set(x, .1 * x + (leftDown ? .07 : .22), .14)
            player.feet.R.position.set(x, .1 * x + (leftDown ? .21 : .08), -.14)
            for (const node of [player.node, player.feet.L, player.feet.R]) node.computeWorldMatrix(true)
            gfx.syncCharacterAffects(time)
        }
        visibleCharacters.clear()
        move(600, .4, true)
        assert.ok(mist.emitRate > restingRate)
        assert.equal(scene.meshes.length, 1)
        assert.equal(scene.meshes[0], ice)
        assert.equal(ice.thinInstanceCount, 2)
        assert.equal(timing[1], .5)
        assert.equal(matrices[12], 0)
        assert.equal(matrices[28], Math.fround(.4))
        assert.equal(matrices[29], Math.fround(.04))
        assert.equal(matrices[30], Math.fround(.14))
        move(805, .6, true)
        assert.equal(ice.thinInstanceCount, 2)
        move(990, 1, false)
        assert.equal(ice.thinInstanceCount, 3)
        assert.equal(matrices[46], Math.fround(-.14))
        assert.equal(matrices[28], Math.fround(.4))
        move(1220, 1, false)
        move(1700, 1, false)
        assert.equal(mist.emitRate, restingRate)
        assert.equal(ice.thinInstanceCount, 4)
        assert.equal(timing[14], 1)
        for (let i = 1; i <= 25; i++) move(1700 + 300 * i, 1 + .55 * i, i % 2 === 1)
        assert.equal(ice.thinInstanceCount, matrices.length / 16)
        move(9800, 30, true)
        assert.equal(ice.thinInstanceCount, 1)
        assert.equal(matrices[12], 30)
        affectGroups.length = 0
        gfx.syncCharacterAffects(10100)
        assert.equal(scene.particleSystems.length, 0)
        assert.equal(scene.meshes.length, 0)
        assert.ok(!scene.materials.some(material => material.name === 'frostbiteIce'))
    } finally {
        engine.dispose()
    }
})

test('Blood Lust pulses twice on live application, restores only the aura and follows each visible recipient', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {createCanvas, Path2D, DOMMatrix} = require('@napi-rs/canvas')
    const engine = new core.NullEngine()
    engine.createCanvas = createCanvas
    const scene = new core.Scene(engine)
    let time = 5000
    const clock = {now: () => time}
    const deps = {'@babylonjs/core': core, '@/i18n': {t: key => key}}
    deps['@/data/affects'] = loadModule('data/affects.ts', deps)
    deps['./spellGlowLayer'] = loadModule('babylon/gfx/spellGlowLayer.ts', deps)
    deps['@/babylon/gfx/bloodLustEffect'] = loadModule('babylon/gfx/bloodLustEffect.ts', deps, clock, {Path2D, DOMMatrix})
    const {Monster} = loadModule('babylon/monsters/monster.ts', deps, clock)
    const mob = id => Object.assign(Object.create(Monster.prototype), {
        id, mobType: {name: 'Ally', boxHeight: 1.8, boxSize: .6}, killedTime: 0, insideView: true,
        nameDisplayTime: 0, publiclyVisibleAffects: new Map(),
        model: {initialized: true, node: new core.TransformNode('actor', scene)},
    })
    const leader = mob(1), wolf = mob(2)
    const visibleMonsters = new Set([1, 2])
    const monsters = new Map([[1, leader], [2, wolf]])
    deps['@/babylon/monsters/monsterManager'] = {MonsterManager: {monsters, visibleMonsters}}
    const {GfxManager: gfx} = loadModule('babylon/gfx/gfxManager.ts', deps)
    const frame = ms => gfx.syncMonsterAffects(time = ms)
    const enabled = name => scene.meshes.filter(mesh => mesh.name === name && mesh.isEnabled())
    try {
        leader.setPubliclyVisibleAffect(12, 1)
        wolf.consumePubliclyVisibleAffects([{tp: 12, p: 1}])
        frame(5350)
        const [paw] = enabled('bloodLustMark')
        assert.equal(enabled('bloodLustMark').length, 1)
        assert.equal(enabled('bloodLustWisp').length, 1)
        assert.equal(scene.textures.filter(texture => texture.name === 'bloodLustSigil').length, 1)
        const peak = paw.scaling.x
        frame(5700)
        assert.ok(paw.scaling.x < peak)
        frame(6050)
        assert.equal(paw.scaling.x, peak)
        frame(7000)
        assert.equal(enabled('bloodLustMark').length, 0)
        assert.equal(enabled('bloodLustWisp').length, 2)
        visibleMonsters.delete(1)
        frame(7100)
        assert.equal(scene.meshes.length, 2)
        visibleMonsters.add(1)
        frame(7200)
        assert.equal(enabled('bloodLustMark').length, 0)
        leader.setPubliclyVisibleAffect(12, 1)
        wolf.killedTime = time
        frame(7550)
        assert.equal(enabled('bloodLustMark').length, 1)
        assert.equal(scene.meshes.length, 2)
        leader.setPubliclyVisibleAffect(12, 0)
        frame(7600)
        assert.equal(scene.meshes.length, 0)
        assert.equal(gfx.activeMonsterAffects.size, 0)
    } finally { gfx.clear(); scene.dispose(); engine.dispose() }
})

test('only visible live burning monsters light the surroundings, independently of party light', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const timers = []
    const deps = {'@babylonjs/core': core, '@/babylon/scene/renderer': {Renderer: {scene}}}
    const lighting = loadModule('babylon/scene/lighting/partyLighting.ts', {
        ...deps,
        '@/babylon/scene/lighting/lightConfig': loadModule('babylon/scene/lighting/lightConfig.ts', deps),
        '@/babylon/world/actorContactShadowProfile': loadModule('babylon/world/actorContactShadowProfile.ts', {}),
    })
    const particles = loadWeaponEffects(core)
    const burning = loadModule('babylon/gfx/burningEffect.ts', {
        ...deps,
        '@/babylon/gfx/characterEffect': loadModule('babylon/gfx/characterEffect.ts', deps, Date, {
            window: {setTimeout(fn) {return timers.push(fn)}, clearTimeout() {}},
        }),
        '@/babylon/gfx/elementalWeaponParticles': particles.enchantParticles,
        '@/babylon/scene/lighting/impactLighting': particles.impactLighting,
        '@/settings/settings': {Settings: {isDetalLevelLow: () => true}},
    })
    const target = id => ({id, pos: new core.Vector3(id, 1, 0), killedTime: 0, publiclyVisibleAffects: new Map([[6, {}]]),
        isEffectVisible: () => true, getModelHeight: () => 1.8, getBoxSize: () => .75})
    const monsters = new Map([5, 4, 3, 2, 1].map(id => [id, target(id)]))
    const visibleMonsters = new Set(monsters.keys())
    const player = target(99)
    const {GfxManager: gfx} = loadModule('babylon/gfx/gfxManager.ts', {
        '@/babylon/gfx/burningEffect': burning,
        '@/data/myPlayer': {MyPlayer: {myChar: player, affectGroups: [{id: 6}]}},
        '@/babylon/character/characterManager': {CharacterManager: {visibleCharacters: new Set()}},
        '@/babylon/monsters/monsterManager': {MonsterManager: {visibleMonsters, monsters}},
    })
    try {
        lighting.initializePartyLighting(scene)
        const material = new core.PBRMaterial('cave', scene)
        lighting.addPartyLighting(material)
        const plugin = material.pluginManager.getPlugin('PartyLighting')
        const values = {}
        const read = () => plugin.hardBindForSubMesh({
            updateFloat4(name, ...v) { values[name] = v },
            updateFloat2(name, ...v) { values[name] = v },
        })
        const frame = time => {
            gfx.onFrame(time)
            lighting.updateBurningLighting(scene, gfx.burningMonsters, core.Vector3.Zero())
            read()
        }
        frame(0)
        assert.equal(values.partyLightSource0[3], 0)
        assert.deepEqual([0, 1, 2, 3].map(i => values['burningLightSource' + i][0]).sort(), [1, 2, 3, 4])
        visibleMonsters.delete(5)
        monsters.get(4).killedTime = 125
        monsters.get(3).publiclyVisibleAffects.clear()
        monsters.get(2).isEffectVisible = () => false
        monsters.get(1).pos.set(7, 2, 3)
        const ally = {...target(8), insideView: true, model: {initialized: true, node: {
            isEnabled: () => true, getAbsolutePosition: () => new core.Vector3(8, 1, 0),
        }}}
        lighting.updatePartyLighting(scene, 1, player.id, 1, [{id: 8, worldId: 1}], new Map([[8, ally]]))
        frame(800)
        assert.equal(gfx.burningMonsters.length, 1)
        const [x, y, z, intensity] = values.burningLightSource0
        assert.ok(x === 7 && y > 2 && y < 3 && z === 3)
        assert.equal(values.burningLightContact0[0], 2)
        assert.ok(intensity > values.partyLightSource0[3] && values.partyLightSource0[3] > 0)
        assert.equal(values.burningLightSource1[3], 0)
        frame(920)
        assert.notEqual(values.burningLightSource0[3], intensity)
        monsters.get(1).publiclyVisibleAffects.clear()
        frame(1100)
        assert.equal(values.burningLightSource0[3], 0)
        assert.ok(values.partyLightSource0[3] > 0)
    } finally {
        gfx.clear()
        timers.forEach(fn => fn())
        scene.dispose()
        engine.dispose()
    }
})

test('bandages rise with the recipient, share textures and fade after stopping', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    engine.createCanvas = require('@napi-rs/canvas').createCanvas
    const scene = new core.Scene(engine)
    const deps = {'@babylonjs/core': core, '@/babylon/scene/renderer': {Renderer: {scene}}}
    const {BandageEffect} = loadModule('babylon/gfx/bandageEffect.ts', {
        ...deps, './characterEffect': loadModule('babylon/gfx/characterEffect.ts', deps),
    })
    try {
        const CharacterActions = {HEAL: {}}
        const MyPlayer = {activeAction: CharacterActions.HEAL}
        const characters = new Map()
        let effect
        const {default: Character} = loadModule('babylon/character/character.ts', {
            ...deps, '@/babylon/gfx/bandageEffect': {BandageEffect},
            '@/babylon/gfx/gfxManager': {GfxManager: {addEffect(fx, time) { effect = fx; fx.onStart(time) }}},
            '@/utils/utils': {Utils: {getAttackTargetByTypeAndId: (_, id) => characters.get(id)}},
            '@/data/myPlayer': {MyPlayer}, '@/data/actions/characterActions': {CharacterActions},
        }, {now: () => 1000})
        const target = MyPlayer.myChar = Object.assign(Object.create(Character.prototype), {
            id: 1, pos: core.Vector3.Zero(), boxSize: .8, hpPercent: 50, insideView: true, model: {initialized: true},
        })
        characters.set(1, target)
        characters.set(2, Object.assign(Object.create(Character.prototype), target, {id: 2, pos: new core.Vector3(2, 0, 0)}))
        target.startHealing({id: 1, tgt: 1, tp: 'C', dur: 1000})
        const [system] = scene.particleSystems
        const red = system.particleTexture
        assert.equal(red.name, 'bandageSelf')
        const first = system.particles[0]
        const start = first.position.clone()
        assert.ok(start.y < .2 && Math.hypot(start.x, start.z) > .4)
        target.pos.x += 3
        system.animate(true)
        assert.ok(first.position.y > start.y && first.position.y - start.y < .5)
        assert.ok(first.color.a > .7 && first.color.a <= .75)
        assert.ok(Math.abs(first.position.x - start.x - 3) < .1)
        MyPlayer.activeAction = null
        target.clearTimedAction()
        assert.equal(target.healingActive, false)
        assert.equal(target.healingEndTime, 0)
        effect.onUpdate(1200)
        assert.ok(!effect.isFinished(1200))
        for (let i = 0; i < 7; i++) system.animate(true)
        assert.equal(system.particles.length, 0)
        assert.ok(effect.isFinished(2200))
        effect.onEnd()
        assert.equal(scene.particleSystems.length, 0)

        MyPlayer.activeAction = CharacterActions.HEAL
        for (const tgt of [2, 1]) {
            target.startHealing({id: 1, tgt, tp: 'C', dur: 1000})
            const [crosses] = scene.particleSystems
            const recipient = characters.get(tgt)
            assert.equal(crosses.emitter, recipient.pos)
            if (tgt === 1) assert.equal(crosses.particleTexture, red)
            else assert.equal(crosses.particleTexture.name, 'bandageAlly')
            effect.onUpdate(2000)
            recipient.insideView = false
            effect.onUpdate(2100)
            assert.equal(scene.particleSystems.length, 0)
            recipient.insideView = true
            effect.onUpdate(2200)
            assert.equal(scene.particleSystems.length, 0)
            effect.onEnd()
        }
    } finally { scene.dispose(); engine.dispose() }
})

test('potion trails follow the character and release particles and glow on completion or culling', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const deps = {'@babylonjs/core': core, '@/babylon/scene/renderer': {Renderer: {scene}}}
    const glow = loadModule('babylon/gfx/spellGlowLayer.ts', deps)
    const {PotionConsumeEffect} = loadModule('babylon/gfx/potionConsumeEffect.ts', {
        ...deps, '@/babylon/gfx/spellGlowLayer': glow,
        '@/babylon/gfx/characterEffect': loadModule('babylon/gfx/characterEffect.ts', deps),
    })
    try {
        glow.configureSpellGlowLayer(scene, true)
        const anchor = new core.TransformNode('character', scene)
        const target = {getEffectAnchorNode: () => anchor, isEffectVisible: () => true}
        const effect = new PotionConsumeEffect(target, 'HP')
        effect.onStart(1000)
        const swirl = scene.getMeshByName('potionSwirl')
        const layer = scene.effectLayers[0]
        assert.ok(layer.isEnabled && !swirl.isPickable)
        assert.ok(scene.particleSystems.length > 0 && scene.particleSystems.every(p => p.isLocal && p.emitter === swirl))
        anchor.position.set(6, 0, 3)
        effect.onUpdate(1500)
        assert.equal(swirl.computeWorldMatrix(true).getTranslation().x, 6)
        assert.ok(!effect.isFinished(1500))
        let stopped = 0
        for (const p of scene.particleSystems) p.onStoppedObservable.addOnce(() => stopped++)
        effect.onUpdate(2000)
        assert.equal(stopped, scene.particleSystems.length)
        assert.ok(effect.isFinished(2500))
        effect.onEnd()
        assert.ok(swirl.isDisposed() && !layer.isEnabled)
        assert.equal(scene.particleSystems.length, 0)

        const nearby = new PotionConsumeEffect(target, '')
        nearby.onStart(3000)
        assert.ok(layer.isEnabled)
        target.isEffectVisible = () => false
        nearby.onUpdate(3100)
        assert.equal(scene.particleSystems.length, 0)
        assert.equal(layer._mainTexture.renderList.length, 0)
        assert.equal(scene.transformNodes.length, 1)
        nearby.onEnd()
    } finally { scene.dispose(); engine.dispose() }
})

test('poison follows the player, other characters and monsters, then fades or cleans up on culling', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const timers = []
    const deps = {'@babylonjs/core': core, '@/babylon/scene/renderer': {Renderer: {scene}}}
    const anchored = loadModule('babylon/gfx/characterEffect.ts', deps, Date, {
        window: {setTimeout(fn) {return timers.push(fn)}, clearTimeout() {}},
    })
    const poison = loadModule('babylon/gfx/poisonEffect.ts', {
        ...deps, './characterEffect': anchored,
        './elementalWeaponParticles': loadWeaponEffects(core).enchantParticles,
        '@/settings/settings': {Settings: {isDetalLevelLow: () => false}},
    })
    const target = id => ({id, pos: core.Vector3.Zero(), killedTime: 0, publiclyVisibleAffects: new Map([[9, {}]]),
        isEffectVisible: () => true, getModelHeight: () => 1.8, getBoxSize: () => .75})
    const player = target(1), other = target(2), monster = target(3)
    const MyPlayer = {myChar: player, affectGroups: [{id: 9}]}
    const {GfxManager: gfx} = loadModule('babylon/gfx/gfxManager.ts', {
        '@/babylon/gfx/poisonEffect': poison, '@/data/myPlayer': {MyPlayer},
        '@/babylon/character/characterManager': {CharacterManager: {visibleCharacters: new Set([2]), characters: new Map([[2, other]])}},
        '@/babylon/monsters/monsterManager': {MonsterManager: {visibleMonsters: new Set([3]), monsters: new Map([[3, monster]])}},
    })
    try {
        gfx.onFrame(0)
        player.pos.set(5, 1, 7)
        gfx.onFrame(950)
        assert.equal(scene.particleSystems.length, 9)
        const bubbles = scene.particleSystems.find(p => p.name === 'poisonBubbles')
        assert.ok(bubbles.emitter.equals(player.pos))
        const rate = bubbles.emitRate
        gfx.onFrame(1000)
        assert.ok(bubbles.emitRate > rate)
        MyPlayer.affectGroups.length = 0
        other.isEffectVisible = () => false
        monster.publiclyVisibleAffects.clear()
        gfx.onFrame(1050)
        assert.equal(gfx.activeCharacterAffects.size + gfx.activeMonsterAffects.size, 0)
        assert.equal(scene.particleSystems.length, 6)
        timers.forEach(fn => fn())
        assert.equal(scene.particleSystems.length, 0)
    } finally { scene.dispose(); engine.dispose() }
})

test('weapon lightning builds to impact and sends staggered arcs to the terrain around the target', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {elemental: {ElementalWeaponImpactEffect}, lightning, impactLighting, glow} = loadWeaponEffects(core)
    const {WeaponLightningAura, weaponElementalCharge} = lightning
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    scene.activeCamera = new core.FreeCamera('camera', new core.Vector3(-12, 12, -12), scene)
    scene.activeCamera.getViewMatrix()
    const alphaTotal = mesh => Array.from(mesh.getVerticesData(core.VertexBuffer.ColorKind))
        .reduce((sum, value, i) => i % 4 === 3 ? sum + value : sum, 0)
    try {
        const charge = [undefined, 0.2, 0.4, 0.7, 0.95, 1].map(weaponElementalCharge)
        assert.ok(charge.slice(1).every((strength, i) => strength > charge[i]))
        assert.equal(charge.at(-1), 1)
        const base = new core.Vector3(1, 0.9, 0)
        const tip = new core.Vector3(1.7, 0.9, 0)
        const aura = new WeaponLightningAura(scene)
        const chargeMesh = scene.getMeshByName('weaponLightningCharge')
        assert.equal(scene.effectLayers.length, 0)
        glow.configureSpellGlowLayer(scene, true)
        const [glowLayer] = scene.effectLayers
        const glows = mesh => glowLayer._mainTexture.renderList.includes(mesh) && glowLayer._useMeshMaterial(mesh)
        assert.ok(glowLayer.isEnabled && glows(chargeMesh))
        const sample = (percent, phase) => {
            aura.update(base, tip, 1040, percent, weaponElementalCharge(phase))
            return alphaTotal(chargeMesh)
        }
        const idle = sample(20)
        const weak = sample(5, 1)
        const strong = sample(20, 1)
        assert.ok(idle > 0 && strong > idle)
        assert.ok(Math.abs(weak / strong - 0.5) < 0.01)
        assert.ok(chargeMesh.getVerticesData(core.VertexBuffer.PositionKind)[0] >= base.x - 0.2)

        const sparkReach = (phase, startTime) => {
            let farthest = 0
            for (let frame = 0; frame < 32; frame++) {
                aura.update(base, tip, startTime + frame * 16, 5, weaponElementalCharge(phase))
                const positions = chargeMesh.getVerticesData(core.VertexBuffer.PositionKind)
                const colors = chargeMesh.getVerticesData(core.VertexBuffer.ColorKind)
                for (let vertex = 0; vertex < positions.length / 3; vertex++) {
                    if (colors[vertex * 4 + 3] < 0.04) continue
                    const [x, y, z] = positions.slice(vertex * 3, vertex * 3 + 3)
                    const closestX = Math.min(tip.x, Math.max(base.x, x))
                    farthest = Math.max(farthest, Math.hypot(x - closestX, y - base.y, z - base.z))
                }
            }
            return farthest
        }
        const idleReach = sparkReach(undefined, 1100)
        const windupReach = sparkReach(0.65, 1700)
        assert.ok(idleReach < 0.3 && windupReach > 0.45 && windupReach > idleReach * 1.8)

        const target = {pos: new core.Vector3(2.4, 0, 0), getBoxSize: () => 0.6, getModelHeight: () => 1.8,
            isEffectVisible: () => true}
        const receiverMaterial = new core.PBRMaterial('impact receiver', scene)
        impactLighting.addImpactLighting(receiverMaterial)
        const lightingPlugin = receiverMaterial.pluginManager.getPlugin('ImpactLighting')
        const flashStrength = () => {
            let max = 0
            lightingPlugin.hardBindForSubMesh({updateFloat4: (_name, _x, _y, _z, strength) => { max = Math.max(max, strength) }})
            return max
        }
        const hit = new ElementalWeaponImpactEffect(scene, target, core.Vector3.Zero(), {element: 'air', percent: 20}, tip)
        hit.onStart(1200)
        const discharge = scene.getMeshByName('lightningDischarge')
        const flash = scene.getMeshByName('lightningImpactFlash')
        assert.ok(glows(discharge) && glows(flash))
        const dischargeStart = alphaTotal(discharge)
        assert.ok(dischargeStart > 0 && flash.position.x > tip.x)
        assert.ok(Math.abs(discharge.getVerticesData(core.VertexBuffer.PositionKind)[0] - tip.x) < 0.1)
        const peakLight = flashStrength()
        assert.ok(peakLight > 1)
        hit.onUpdate(1270)
        assert.ok(flashStrength() > 0 && flashStrength() < peakLight)
        hit.onUpdate(1350)
        assert.equal(flashStrength(), 0)
        assert.equal(alphaTotal(discharge), 0, 'secondary discharges require a terrain destination')
        hit.onUpdate(1400)
        assert.ok(!flash.isEnabled() && !glows(flash))
        assert.equal(hit.isFinished(1560), true)
        hit.onEnd()

        const sampledFloors = []
        const groundedHit = new ElementalWeaponImpactEffect(scene, target, core.Vector3.Zero(), {element: 'air', percent: 20}, tip, (x, z) => {
            const floor = x < target.pos.x ? 0.1 : 0.25
            sampledFloors.push(new core.Vector3(x, floor, z))
            return floor
        })
        groundedHit.onStart(2000)
        const groundMesh = scene.getMeshByName('lightningDischarge')
        assert.ok(sampledFloors.length > 16, 'scorch geometry samples the terrain around each ground strike')
        const sparkFloors = sampledFloors.slice(0, 8)
        const arcFloors = sampledFloors.slice(8, 16)
        const arcTargets = arcFloors.map(floor => floor.add(new core.Vector3(0, 0.045, 0)))
        const marks = scene.getMeshByName('lightningGroundEmbers')
        assert.ok(glows(groundMesh) && !glows(marks))
        assert.equal(marks.material.alphaMode, core.Constants.ALPHA_ADD)
        const markPositions = marks.getVerticesData(core.VertexBuffer.PositionKind)
        const markProfiles = marks.getVerticesData(core.VertexBuffer.ColorKind)
        assert.equal(markPositions.length, arcFloors.length * 9 * 3)
        let lastScorchStart = 0
        for (let i = 0; i < arcFloors.length; i++) {
            const center = core.Vector3.FromArray(markPositions, (i * 9 + 4) * 3)
            const expected = arcFloors[i].add(new core.Vector3(0, 0.024, 0))
            assert.ok(center.equalsWithEpsilon(expected, 1e-5), `${center} should match ground strike ${expected}`)
            const edge = core.Vector3.FromArray(markPositions, (i * 9 + 5) * 3)
            const radius = Math.hypot(edge.x - center.x, edge.z - center.z)
            assert.ok(radius >= 0.09 - 1e-6 && radius <= 0.14 + 1e-6)
            lastScorchStart = Math.max(lastScorchStart, markProfiles[i * 9 * 4])
        }
        assert.ok(arcTargets.every(end => {
            const radius = Math.hypot(end.x - target.pos.x, end.z - target.pos.z)
            return radius >= 0.67 && radius <= 1.12
        }))
        for (const destinations of [arcTargets, sparkFloors]) {
            for (const axis of ['x', 'z']) {
                assert.ok(destinations.some(end => end[axis] < target.pos[axis] - 0.2))
                assert.ok(destinations.some(end => end[axis] > target.pos[axis] + 0.2))
            }
        }
        const peakBrightness = new Array(arcTargets.length).fill(0)
        const arcOrigins = new Array(arcTargets.length).fill(null)
        let lastArcTime = 0
        for (let age = 40; age <= 630; age += 10) {
            groundedHit.onUpdate(2000 + age)
            const vertices = groundMesh.getVerticesData(core.VertexBuffer.PositionKind)
            const colors = groundMesh.getVerticesData(core.VertexBuffer.ColorKind)
            for (let i = 0; i < vertices.length / 12; i++) {
                const brightness = colors[i * 16 + 3]
                if (brightness < 0.03) continue
                const end = core.Vector3.Center(core.Vector3.FromArray(vertices, i * 12 + 6), core.Vector3.FromArray(vertices, i * 12 + 9))
                const arcIndex = arcTargets.findIndex(point => end.equalsWithEpsilon(point, 1e-5))
                if (arcIndex >= 0) {
                    const firstSegment = (i - 6) * 12
                    arcOrigins[arcIndex] ??= core.Vector3.Center(core.Vector3.FromArray(vertices, firstSegment),
                        core.Vector3.FromArray(vertices, firstSegment + 3))
                    lastArcTime = age
                    peakBrightness[arcIndex] = Math.max(peakBrightness[arcIndex], brightness)
                }
            }
        }
        assert.ok(peakBrightness.every(value => value > 0.3))
        assert.ok(Math.max(...peakBrightness) - Math.min(...peakBrightness) > 0.015)
        assert.ok(arcOrigins.every(origin => origin && origin.y > 0.5 && origin.y < 1.1))
        assert.equal(new Set(arcOrigins.map(origin => origin.asArray().map(coordinate => coordinate.toFixed(3)).join(','))).size, 8)
        assert.ok(lastArcTime > 400, 'secondary bolts remain visible past the previous midair burst')

        assert.ok(!groundedHit.isFinished(2360))
        groundedHit.onUpdate(2640)
        const vertices = groundMesh.getVerticesData(core.VertexBuffer.PositionKind)
        const colors = groundMesh.getVerticesData(core.VertexBuffer.ColorKind)
        for (let i = 0; i < sparkFloors.length; i++) {
            assert.ok(colors[i * 16 + 3] > 0)
            const end = core.Vector3.Center(core.Vector3.FromArray(vertices, i * 12 + 6), core.Vector3.FromArray(vertices, i * 12 + 9))
            assert.ok(end.equalsWithEpsilon(sparkFloors[i].add(new core.Vector3(0, 0.035, 0)), 1e-5))
        }
        assert.equal(groundedHit.isFinished(2000 + lastScorchStart + 620), false)
        assert.equal(groundedHit.isFinished(3200), true)
        groundedHit.onEnd()
        aura.dispose()
        assert.ok(discharge.isDisposed() && flash.isDisposed() && groundMesh.isDisposed() && chargeMesh.isDisposed() && marks.isDisposed())
        assert.equal(glowLayer._mainTexture.renderList.length, 0)
        assert.equal(glowLayer.isEnabled, false)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('monster hits move surviving characters on any detail and emit sparks for the player on medium detail', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {Settings} = loadModule('settings/settings.ts', {})
    const player = {
        id: 1, pos: new core.Vector3(2, 0, 0), getBoxSize: () => 0.8, getModelHeight: () => 2,
        getBodySoundType() {}, getParrySoundType() {}, isEffectVisible: () => true,
    }
    const {default: Character} = loadModule('babylon/character/character.ts', {'@babylonjs/core': core})
    const reactions = []
    player.onDirectHit = Character.prototype.onDirectHit
    player.model = {playHitReaction: source => reactions.push([player.id, source])}
    const other = {...player, id: 2, model: {playHitReaction: source => reactions.push([other.id, source])}}
    const sparks = loadModule('babylon/gfx/hitSparkEffect.ts', {
        '@babylonjs/core': core, '@/babylon/scene/renderer': {Renderer: {scene}},
    })
    const {Monster} = loadModule('babylon/monsters/monster.ts', {
        '@babylonjs/core': core,
        '@/babylon/monsters/codebook/monsterCodebook': {MonsterAATypes: {RANGED_ARROW: 'arrow'}},
        '@/babylon/audio/audioManager': {AudioManager: {playWeaponSwing() {}, playWeaponHit() {}}},
        '@/data/myPlayer': {MyPlayer: {myChar: player, setMyCharHp() {}}},
        '@/utils/utils': {Utils: {calculateCharacterYPos: () => 0, getAttackTargetByTypeAndId: (_, id) => id === 1 ? player : other}},
        '@/settings/settings': {Settings},
        '@/babylon/gfx/gfxManager': {GfxManager: {addEffect: effect => effect.onStart(1000)}},
        '@/babylon/gfx/hitSparkEffect': sparks,
    })
    try {
        const mob = new Monster(3, {}, 0, 0, 100)
        mob.model = {setWeaponTrailEnabled() {}}
        const attack = (h, tgt = player.id, d = 20, hp = 80) => mob.autoAttackFinished({tp: 'C', tgt, res: {h, d, tgt: {hp, hpp: hp}}})
        Settings.setDetailLevel('LOW')
        attack('h', player.id, 0)
        attack('h', player.id, 80, 0)
        attack('h')
        Settings.setDetailLevel('MEDIUM')
        attack('m')
        attack('b')
        attack('h', other.id)
        assert.deepEqual(reactions, [[player.id, mob.pos], [other.id, mob.pos]])
        assert.equal(scene.particleSystems.length, 0)
        attack('h')
        assert.equal(scene.particleSystems.length, 1)
        const burst = scene.particleSystems[0]
        assert.ok(burst.manualEmitCount > 0)
        assert.ok(burst.emitter.x > mob.pos.x && burst.emitter.x < player.pos.x)
        assert.ok(burst.emitter.y > 0 && burst.emitter.y < player.getModelHeight())
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('confirmed enchanted hits trigger elemental splashes and reuse monster attack sounds', async () => {
    const core = await import('@babylonjs/core/index.js')
    class Character {
        pos = new core.Vector3(2, 0, 0)
        markCombatActivity() {}
        getBodySoundType() {}
        getParrySoundType() {}
    }
    class Monster {
        pos = new core.Vector3(2, 0, 0)
        getBodySoundType() {}
        getParrySoundType() {}
    }
    class ElementalWeaponImpactEffect {
        constructor(_scene, target, _position, enchant) {
            this.target = target
            this.enchant = enchant
        }
    }
    const effects = []
    const sounds = []
    const soundTypes = loadModule('babylon/audio/combatSoundTypes.ts', {})
    const {MonsterAttackSoundTypes, WeaponSoundTypes, BodySoundTypes} = soundTypes
    const {AudioManager} = loadModule('babylon/audio/audioManager.ts', {
        './combatSoundTypes': soundTypes,
        '@babylonjs/core': {Sound: class { constructor(_name, url) { this.url = url } }},
        '@/babylon/audio/audioUtils': {AudioUtils: {getVolumeRatioByDistance: () => 1}},
    })
    AudioManager.loadCombatSounds({})
    AudioManager.playSoundAt = (sound, position) => sounds.push({sound, position})
    const {Settings} = loadModule('settings/settings.ts', {})
    Settings.setDetailLevel('MEDIUM')
    const actor = {pos: core.Vector3.Zero(), isWeaponRanged: () => false}
    let target
    const {finishAutoAttack} = loadModule('babylon/character/characterActionEffects.ts', {
        '@babylonjs/core': core,
        './character': {default: Character},
        '@/babylon/monsters/monster': {Monster},
        '@/babylon/audio/audioManager': {AudioManager},
        '@/data/myPlayer': {MyPlayer: {myChar: actor}},
        '@/utils/utils': {Utils: {getAttackTargetByTypeAndId: () => target}},
        '@/settings/settings': {Settings},
        '@/babylon/gfx/gfxManager': {GfxManager: {scene: {}, addEffect: effect => effects.push(effect)}},
        '@/babylon/gfx/elementalWeaponEffect': {ElementalWeaponImpactEffect},
        '@/babylon/gfx/weaponAuraImpact': loadModule('babylon/gfx/weaponAuraImpact.ts', {
            '@babylonjs/core': core,
            './enchantmentEffectStrength': loadWeaponEffects(core).strength,
        }),
        '@/babylon/gfx/hitSparkEffect': {HitSparkEffect: class {}},
    })
    const enchant = {element: 'water', percent: 18}
    for (const entity of [new Character(), new Monster()]) {
        target = entity
        sounds.length = 0
        const splashCount = () => effects.filter(effect => effect instanceof ElementalWeaponImpactEffect).length
        const before = splashCount()
        for (const h of ['m', 'b']) {
            finishAutoAttack.call(actor, {res: {h, el: enchant, tgt: {hpp: 90}}})
        }
        finishAutoAttack.call(actor, {res: {h: 'h', ed: {elements: {water: 8}}, tgt: {hpp: 90}}})
        assert.equal(splashCount(), before)
        assert.deepEqual(sounds, [])
        finishAutoAttack.call(actor, {res: {h: 'h', el: enchant, tgt: {hpp: 80}}})
        assert.equal(splashCount(), before + 1)
        assert.deepEqual(sounds, [{sound: AudioManager.monsterAttackSounds.get(MonsterAttackSoundTypes.ICE), position: target.pos}])
        const splash = effects.findLast(effect => effect instanceof ElementalWeaponImpactEffect)
        assert.equal(splash.target, target)
        assert.equal(splash.enchant, enchant)
    }

    Settings.setDetailLevel('LOW')
    const before = effects.length
    finishAutoAttack.call(actor, {res: {h: 'h', tgt: {hpp: 80}}})
    assert.equal(effects.length, before, 'low skips ordinary hit sparks')
    finishAutoAttack.call(actor, {res: {h: 'h', el: enchant, tgt: {hpp: 70}}})
    assert.equal(effects.length, before + 1, 'low shows the elemental impact')
    assert.ok(effects.at(-1) instanceof ElementalWeaponImpactEffect)
    actor.attackEffect = {kind: 'lifeDrain', ratio: 1}
    finishAutoAttack.call(actor, {res: {h: 'h', el: enchant, ld: 2, tgt: {hpp: 66}}})
    assert.equal(effects.length, before + 2, 'elemental impact wins even on a confirmed drain')
    assert.ok(effects.at(-1) instanceof ElementalWeaponImpactEffect)
    finishAutoAttack.call(actor, {res: {h: 'h', tgt: {hpp: 64}}})
    assert.equal(effects.length, before + 2, 'no drain without healing')
    finishAutoAttack.call(actor, {res: {h: 'h', ld: 2, tgt: {hpp: 61}}})
    assert.equal(effects.length, before + 3, 'confirmed drain produces exactly one effect')
    assert.equal(effects.at(-1).effect.kind, 'lifeDrain')
    actor.attackEffect = undefined
    for (const [element, type, filename] of [
        ['fire', MonsterAttackSoundTypes.FLAME, 'common-att-flame.ogg'],
        ['water', MonsterAttackSoundTypes.ICE, 'common-att-ice.ogg'],
        ['nature', MonsterAttackSoundTypes.NATURE, 'common-att-nature.ogg'],
        ['air', MonsterAttackSoundTypes.LIGHTNING, 'common-att-lightning.ogg'],
    ]) {
        const sound = AudioManager.monsterAttackSounds.get(type)
        assert.equal(sound.url, `./sounds/monster/${filename}`)
        for (const ranged of [false, true]) {
            actor.isWeaponRanged = () => ranged
            sounds.length = 0
            for (const [h, sec] of [['m', false], ['b', false], ['h', true], ['h', false]]) {
                finishAutoAttack.call(actor, {sec, res: {h, el: {element, percent: 18}, tgt: {hpp: 80}}})
            }
            assert.deepEqual(sounds, [{sound, position: target.pos}])
        }

        const physicalHits = []
        AudioManager.playRandomSound = bank => physicalHits.push(bank)
        sounds.length = 0
        AudioManager.playWeaponHit(WeaponSoundTypes.SWORD, BodySoundTypes.HARD, undefined, true, element)
        assert.deepEqual(physicalHits, [AudioManager.swordHitHardSounds])
        assert.deepEqual(sounds, [{sound, position: undefined}])
    }
})

function arrowTrailDependencies(core, scene) {
    const swing = loadModule('babylon/gfx/weaponSwingTrail.ts', {'@babylonjs/core': core})
    const deps = {'@babylonjs/core': core, '@/babylon/gfx/weaponSwingTrail': swing}
    const {Materials} = loadModule('babylon/materials.ts', deps)
    Materials.initializeTrails(scene)
    return {...deps, '@/babylon/scene/renderer': {Renderer: {scene}}, '@/babylon/materials': {Materials}}
}

test('elemental bow particles follow the arrow, charging the lightning until impact', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {enchantParticles, lightning, strength} = loadWeaponEffects(core)
    const {ArrowsManager} = loadModule('babylon/world/arrowsManager.ts', {
        ...arrowTrailDependencies(core, scene),
        '@/babylon/gfx/elementalWeaponParticles': enchantParticles,
        '@/babylon/gfx/enchantmentEffectStrength': strength,
        '@/babylon/gfx/weaponLightningEffect': lightning,
    }, {now: () => 1000})
    try {
        ArrowsManager.initialize()
        const hand = new core.TransformNode('bowHand', scene)
        hand.position.set(1, 2, 3)
        const attacker = {pos: core.Vector3.Zero()}
        const target = {pos: new core.Vector3(7, 0, 3), getModelHeight: () => 2}
        const arrow = ArrowsManager.addArrow(attacker, target, 1200, '', false, 1500, {element: 'water', percent: 18})
        const chargedArrow = ArrowsManager.addArrow(attacker, target, 1200, '', false, 1500, {element: 'air', percent: 18})
        const charge = []
        const updateAura = lightning.WeaponLightningAura.prototype.update
        lightning.WeaponLightningAura.prototype.update = function (base, tip, time, percent, strength) {
            charge.push(strength)
            return updateAura.call(this, base, tip, time, percent, strength)
        }
        arrow.assignHandNode(hand, 1, 'world')
        chargedArrow.assignHandNode(hand, 1, 'world')
        arrow.onFrame(1050, 0)
        assert.equal(scene.particleSystems.length, 0)
        arrow.onFrame(1100, 0)
        chargedArrow.onFrame(1100, 0)
        const arcs = scene.getMeshByName('arrowLightningCharge')
        const nockedTip = chargedArrow.getLightningOrigin().clone()
        const system = scene.particleSystems.find(system => system.name === 'elementalWeaponAura-water-frost')
        let stopped = 0
        system.onStoppedObservable.add(() => { stopped++ })
        const before = arrow.elementalEmitter.clone()
        arrow.onFrame(1200, 0)
        arrow.onFrame(1350, 0)
        chargedArrow.onFrame(1150, 0)
        chargedArrow.onFrame(1200, 0)
        chargedArrow.onFrame(1350, 0)
        chargedArrow.onFrame(1499, 0)
        const lightningTrail = chargedArrow.trail
        assert.ok(lightningTrail?.isEnabled(), 'lightning and the regular arrow trail render together')
        const tip = core.Vector3.TransformCoordinates(new core.Vector3(0, 0.7, 0), arrow.meshInstance.computeWorldMatrix(true))
        assert.ok(arrow.elementalEmitter.equalsWithEpsilon(tip))
        assert.ok(core.Vector3.Distance(arrow.elementalEmitter, before) > 1)
        assert.ok(core.Vector3.Distance(chargedArrow.getLightningOrigin(), nockedTip) > 1)
        assert.equal(charge.length, 5)
        assert.ok(charge.slice(1).every((strength, i) => strength > charge[i]))
        assert.ok(charge.at(-1) > 0.998)
        arrow.onFrame(1500, 0)
        chargedArrow.onFrame(1500, 0)
        assert.ok(lightningTrail.isDisposed())
        assert.equal(arrow.disposed, true)
        assert.equal(stopped, 1)
        assert.ok(arcs.isDisposed() && chargedArrow.getLightningOrigin())
    } finally {
        ArrowsManager.clear()
        scene.dispose()
        engine.dispose()
    }
})

test('arrow instances sweep the melee trail from the tail across the camera view without render observers', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {Settings} = loadModule('settings/settings.ts', {})
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    scene.activeCamera = new core.FreeCamera('camera', new core.Vector3(1, 8, -4), scene)
    const deps = arrowTrailDependencies(core, scene)
    const {ArrowsManager, Arrow} = loadModule('babylon/world/arrowsManager.ts', {
        ...deps,
        '@/settings/settings': {Settings},
    })
    try {
        ArrowsManager.initialize()
        const hand = new core.TransformNode('hand', scene)
        hand.position.set(2, 3, 4)
        hand.rotationQuaternion = core.Quaternion.RotationYawPitchRoll(.4, .2, .1)
        const attacker = {pos: core.Vector3.Zero()}
        const target = {pos: new core.Vector3(19, 0, 7), getModelHeight: () => 2}
        const observerCount = () => scene.onBeforeRenderObservable.observers.filter(observer => !observer._willBeUnregistered).length
        const initialObservers = observerCount()
        for (const level of ['LOW', 'MEDIUM', 'HIGH']) {
            Settings.setDetailLevel(level)
            for (const fps of [30, 60, 120]) {
                hand.scaling.y = fps === 60 ? 1 : -1
                const arrow = new Arrow(attacker, target, Date.now(), null, false)
                assert.ok(arrow.meshInstance instanceof core.InstancedMesh)
                assert.equal(arrow.meshInstance.sourceMesh, ArrowsManager.mesh)
                assert.equal(ArrowsManager.mesh.isVisible, false)
                assert.equal(arrow.meshInstance.isVisible, true)
                arrow.assignHandNode(hand, .25)
                assert.equal(arrow.trail, null)
                const before = arrow.meshInstance.computeWorldMatrix(true).clone()
                arrow.startFlying()
                const after = arrow.meshInstance.computeWorldMatrix(true)
                assert.ok(before.getTranslation().equalsWithEpsilon(after.getTranslation(), 1e-5))
                assert.ok(arrow.meshInstance.scaling.equalsWithEpsilon(core.Vector3.One().scale(.25), 1e-5))
                const tangent = arrow.endPosFixed.subtract(arrow.startPosFixed)
                tangent.y += 4 * arrow.arcHeight
                assert.ok(arrow.flightDirection.equalsWithEpsilon(tangent.normalize(), 1e-5))
                const tip = core.Vector3.TransformNormal(core.Vector3.Up(), after)
                assert.ok(tip.normalize().equalsWithEpsilon(tangent, 1e-5), 'arrow points forward after detaching')
                const trail = arrow.trail
                assert.ok(trail instanceof deps['@/babylon/gfx/weaponSwingTrail'].WeaponSwingTrail)
                assert.equal(trail.material, deps['@/babylon/materials'].Materials.arrowTrailMaterial)
                const tint = trail.material._colors4.tint
                assert.ok(tint.r === tint.g && tint.g === tint.b && tint.a < .5)
                assert.equal(trail.isPickable, false)
                assert.equal(observerCount(), initialObservers)
                const launch = core.Vector3.FromArray(trail.getVerticesData('position'), 3)
                for (let frame = 0; frame < .6 * fps; ++frame) arrow.onFrame(Date.now(), 1 / fps)
                const points = trail.getVerticesData('position')
                const sweep = trail.getVerticesData('sweep')
                assert.ok(points.every(Number.isFinite))
                assert.ok(sweep.some((v, i) => i % 3 === 2 && v > 0))
                const tail = core.Vector3.TransformCoordinates(new core.Vector3(0, -.75, 0), arrow.meshInstance.getWorldMatrix())
                assert.ok(arrow.meshInstance.position.subtract(tail).normalize().equalsWithEpsilon(arrow.flightDirection, 1e-5))
                assert.ok(core.Vector3.FromArray(points, 3).equalsWithEpsilon(tail, 1e-5))
                const middle = core.Vector3.Center(core.Vector3.FromArray(points), core.Vector3.FromArray(points, 6))
                assert.ok(middle.equalsWithEpsilon(tail, 1e-5))
                assert.equal(sweep[0], sweep[6])
                const across = core.Vector3.FromArray(points, 6).subtract(core.Vector3.FromArray(points))
                assert.ok(across.length() > 0)
                // Compare directions so camera distance doesn't amplify Float32 vertex rounding.
                across.normalize()
                const viewDirection = scene.activeCamera.globalPosition.subtract(tail).normalize()
                assert.ok(Math.abs(core.Vector3.Dot(across, arrow.flightDirection)) < 1e-5)
                assert.ok(Math.abs(core.Vector3.Dot(across, viewDirection)) < 1e-5)
                const end = sweep.findIndex((v, i) => i % 9 === 1 && v === 1) - 1
                assert.ok(end > 0)
                assert.ok(core.Vector3.FromArray(points, end).equalsWithEpsilon(launch, 1e-5))
                assert.ok(core.Vector3.FromArray(points, end).equalsWithEpsilon(core.Vector3.FromArray(points, end + 6)))
                arrow.dispose()
                arrow.dispose()
                assert.ok(trail.isDisposed())
                assert.equal(ArrowsManager.mesh.instances.length, 0)
                assert.equal(observerCount(), initialObservers)
            }
        }
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('a melee monster charges its equipped element through the swing and respects combat effect settings', async () => {
    const core = await import('@babylonjs/core/index.js')
    const player = {}
    const {Monster} = loadModule('babylon/monsters/monster.ts', {
        '@babylonjs/core': core,
        '@/babylon/monsters/codebook/monsterCodebook': {MonsterAATypes: {RANGED_ARROW: 'arrow'}},
        '@/utils/utils': {Utils: {calculateCharacterYPos: () => 0}},
        '@/babylon/audio/audioManager': {AudioManager: {monsterIdleSounds: new Map()}},
        '@/data/myPlayer': {MyPlayer: {myChar: player}},
        '@/settings/settings': {Settings: {isCombatEffectEnabled: (local, attacking) => local && attacking}},
    })
    const elementalEffect = {element: 'fire', percent: 15}
    const mob = new Monster(1, {aaType: 'melee', weapon: {elementalEffect}}, 0, 0, 100)
    const blade = {setWeaponEffect(effect, progress) {this.effect = effect; this.progress = progress}}
    mob.model = {weaponEquipItem: blade, onFrame() {}, updateFootsteps() {}}
    mob.autoAttackTarget = player
    mob.attackAnimationTime = 800
    mob.autoAttackEnd = 1800
    mob.onFrame(0, 1400)
    assert.equal(blade.effect, elementalEffect)
    assert.equal(blade.progress, .5)
    assert.equal(mob.arrow, null)
    mob.autoAttackTarget = {}
    mob.onFrame(0, 1500)
    assert.equal(blade.effect, undefined)
})

test('Skeleton Archer arrows preserve their scale and fly until the scheduled impact', () => checkSkeletonArrow(20))
test('Pale Watcher keeps the tail on the string and releases the shaft at world scale', () => checkSkeletonArrow(21))

async function checkSkeletonArrow(id) {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {enchantParticles, lightning, strength, elemental} = loadWeaponEffects(core)
    const deps = {
        ...arrowTrailDependencies(core, scene),
        '@/babylon/gfx/elementalWeaponParticles': enchantParticles,
        '@/babylon/gfx/enchantmentEffectStrength': strength,
        '@/babylon/gfx/weaponLightningEffect': lightning,
    }
    const arrows = loadModule('babylon/world/arrowsManager.ts', deps)
    const rangedSkeletons = {id: 2}
    const bowTiming = id === 21 ? {arrowScale: .15, lengthScale: .49} : undefined
    const elementalEffect = id === 21 ? {element: 'water', percent: 20} : undefined
    const archerType = {id, group: rangedSkeletons, bowTiming, aaType: 'arrow', weapon: {elementalEffect, elementOnlyInCombat: id === 21}}
    const impacts = []
    const target = {pos: new core.Vector3(7, 0, 6), getModelHeight: () => 2, getBoxSize: () => .6, getBodySoundType: () => 'HARD'}
    const {Monster} = loadModule('babylon/monsters/monster.ts', {
        ...deps,
        '@/babylon/monsters/codebook/monsterCodebook': {MonsterGroups: {SKELETON_RANGED: rangedSkeletons}, MonsterAATypes: {RANGED_ARROW: 'arrow'}},
        '@/utils/utils': {Utils: {calculateCharacterYPos: () => 0, getAttackTargetByTypeAndId: () => target}},
        '@/babylon/audio/audioManager': {AudioManager: {monsterIdleSounds: new Map(), playWeaponHit() {}}},
        '@/data/myPlayer': {MyPlayer: {}},
        '@/settings/settings': {Settings: {isCombatEffectEnabled: () => true}},
        '@/babylon/gfx/elementalWeaponEffect': elemental,
        '@/babylon/gfx/gfxManager': {GfxManager: {scene, addEffect: effect => impacts.push(effect)}},
        '@/babylon/world/arrowsManager': arrows,
    })
    try {
        arrows.ArrowsManager.initialize()
        const rig = new core.TransformNode('rig', scene)
        rig.scaling.set(0.55, 0.375, 0.55)
        const lhandNode = new core.TransformNode('arrowHand', scene)
        lhandNode.parent = rig
        lhandNode.position.set(1, 2, 3)
        lhandNode.rotation.set(.4, .2, .3)
        lhandNode.scaling.setAll(4)
        const archer = new Monster(1, archerType, 0, 0, 100)
        const bow = {setWeaponEffect(effect, progress) {this.effect = effect; this.progress = progress}}
        archer.model = {initialized: true, lhandNode, weaponEquipItem: bow, template: {scale: rig.scaling},
            updateFootsteps() {}, onFrame() {}, setWeaponTrailEnabled() {}}
        archer.onFrame(0, 900)
        assert.equal(bow.effect, undefined)
        archer.model.combatIdleAnim = {running: true, weightChange: 0}
        archer.onFrame(0, 920)
        assert.equal(bow.effect, elementalEffect)
        archer.model.combatIdleAnim.weightChange = -1
        archer.onFrame(0, 940)
        assert.equal(bow.effect, undefined)
        archer.model.combatIdleAnim.running = false
        archer.autoAttackTarget = target
        archer.autoAttackEnd = archer.arrowShotTime = 1200
        archer.arrowCreateTime = 1000
        archer.arrowImpactTime = 1500
        archer.onFrame(0, 1000)
        assert.equal(bow.effect, elementalEffect)
        if (elementalEffect) assert.equal(bow.progress, .8 * lightning.BOW_LIGHTNING_RELEASE_PROGRESS)

        const arrow = archer.arrow
        const size = bowTiming ? new core.Vector3(.15, .49, .15) : new core.Vector3(.25, .25, .25)
        const worldScale = new core.Vector3()
        lhandNode.position.z += 1
        arrows.ArrowsManager.onFrame(0, 1100)
        const water = scene.particleSystems.find(system => system.name === 'elementalWeaponAura-water-frost')
        assert.equal(!!water, !!elementalEffect)
        arrow.meshInstance.computeWorldMatrix(true).decompose(worldScale)
        assert.ok(worldScale.equalsWithEpsilon(size))
        const anchor = new core.Vector3(0, bowTiming ? -.75 : 0, 0)
        const tail = core.Vector3.TransformCoordinates(anchor, arrow.meshInstance.getWorldMatrix())
        assert.ok(tail.equalsWithEpsilon(lhandNode.getAbsolutePosition()))

        lhandNode.position.x += 1
        const oldHand = new core.TransformNode('oldArrowHand', scene)
        oldHand.position.copyFrom(lhandNode.computeWorldMatrix(true).getTranslation())
        if (bowTiming) {
            const forward = core.Vector3.Up().applyRotationQuaternion(arrow.meshInstance.rotationQuaternion)
            oldHand.position.addInPlace(forward.scale(.75 * size.y))
        }
        const originalArrow = arrows.ArrowsManager.addArrow(archer, archer.autoAttackTarget, 1200, '')
        originalArrow.heightOffset.copyFrom(arrow.heightOffset)
        originalArrow.assignHandNode(oldHand, 1)
        originalArrow.meshInstance.scaling.copyFrom(size)
        arrows.ArrowsManager.onFrame(0, 1200)
        assert.ok(arrow.startPos.equalsWithEpsilon(oldHand.position))
        const originalScale = new core.Vector3()
        originalArrow.meshInstance.computeWorldMatrix(true).decompose(originalScale)
        arrow.meshInstance.computeWorldMatrix(true).decompose(worldScale)
        assert.ok(worldScale.equalsWithEpsilon(originalScale))
        assert.equal(arrow.trail.material, deps['@/babylon/materials'].Materials.arrowTrailMaterial)
        const positions = arrow.trail.getVerticesData(core.VertexBuffer.PositionKind)
        const originalPositions = originalArrow.trail.getVerticesData(core.VertexBuffer.PositionKind)
        assert.equal(positions.length, originalPositions.length)
        assert.ok(positions.every((value, i) => Math.abs(value - originalPositions[i]) < 1e-5))

        archer.arrowShotTime = 0
        archer.onFrame(0, 1350)
        assert.equal(bow.effect, undefined)
        arrow.onFrame(1350, 0)
        if (water) assert.ok(water.isStarted())
        assert.ok(arrow.trail.getVerticesData('sweep').some((v, i) => i % 3 === 2 && v > 0))
        assert.equal(arrow.flightTime, 0.15)
        assert.equal(arrow.disposed, false)
        arrow.onFrame(1500, 0)
        assert.equal(arrow.disposed, true)
        archer.autoAttackFinished({res: {h: 'm', tgt: {hpp: 100}}})
        assert.equal(impacts.length, 0)
        archer.autoAttackFinished({res: {h: 'h', tgt: {hpp: 70}}})
        assert.equal(impacts.length, elementalEffect ? 1 : 0)
        if (elementalEffect) assert.equal(impacts[0].enchant, elementalEffect)
        archer.killed()
        assert.equal(bow.effect, undefined)
    } finally {
        arrows.ArrowsManager.clear()
        scene.dispose()
        engine.dispose()
    }
}

test('Burning Flames glows only in the Mystic preview camera and releases it on return to gameplay', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {glow, enchantParticles} = loadWeaponEffects(core)
    const {BurningFlamesCharge} = loadModule('babylon/gfx/burningFlamesCharge.ts', {
        '@babylonjs/core': core, './elementalWeaponParticles': enchantParticles, './spellGlowLayer': glow,
    }, Date, {performance})
    try {
        scene.activeCamera = new core.FreeCamera('fighter', core.Vector3.Zero(), scene)
        const mystic = new core.FreeCamera('mystic', core.Vector3.Zero(), scene)
        glow.configureSpellGlowLayer(scene, true, mystic)
        const charge = new BurningFlamesCharge(scene, () => {}, 'HIGH', 1, 1250, 0x20000000)
        const [layer] = scene.effectLayers
        assert.equal(layer.camera, mystic)
        assert.equal(layer.neutralColor.a, 0)
        assert.ok(layer._mainTexture.renderList.some(mesh => mesh.name === 'burningFlamesFilament'))
        assert.ok(layer._mainTexture.renderList.some(mesh => mesh.name === 'burningFlamesCore'))
        charge.dispose()
        assert.equal(layer.isEnabled, false)
        glow.configureSpellGlowLayer(scene, true)
        assert.equal(scene.effectLayers.length, 0)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('Precise Shot tracks its tip and tracer in the glow layer until the arrow is removed', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const glow = loadModule('babylon/gfx/spellGlowLayer.ts', {'@babylonjs/core': core})
    const deps = arrowTrailDependencies(core, scene)
    const {ArrowsManager} = loadModule('babylon/world/arrowsManager.ts', {
        ...deps,
        '@/babylon/gfx/spellGlowLayer': glow,
        '@/settings/settings': {Settings: {isDetalLevelLow: () => false}},
    })
    try {
        ArrowsManager.initialize()
        const attacker = {pos: core.Vector3.Zero()}
        const target = {pos: new core.Vector3(8, 0, 8), getModelHeight: () => 2}
        const now = Date.now()
        const arrow = ArrowsManager.addArrow(attacker, target, now + 100, null, true)
        arrow.onFrame(now, 0.016)
        assert.equal(scene.particleSystems.length, 0)
        assert.equal(scene.effectLayers.length, 0)
        arrow.onFrame(now + 100, 0.016)
        assert.equal(arrow.trail.material, deps['@/babylon/materials'].Materials.preciseShotArrowTrailMaterial)
        assert.equal(scene.particleSystems.length, 1)
        assert.equal(scene.effectLayers.length, 0)

        glow.configureSpellGlowLayer(scene, true)
        const [layer] = scene.effectLayers
        const tip = scene.getMeshByName('preciseShotArrowhead')
        assert.ok(tip?.isEnabled())
        assert.ok(layer.isEnabled)
        assert.ok(layer.hasMesh(tip))
        assert.ok(layer.hasMesh(arrow.trail))
        glow.configureSpellGlowLayer(scene, false)
        assert.equal(layer.isEnabled, false)
        glow.configureSpellGlowLayer(scene, true)
        assert.equal(layer.isEnabled, true)

        arrow.onFrame(now + 700, arrow.flightDuration)
        assert.equal(tip.isDisposed(), true)
        assert.equal(layer.isEnabled, false)
        ArrowsManager.clear()
        assert.equal(scene.particleSystems.length, 0)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('cancelling an arrow before its particles start releases both systems and the emitter', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {ArrowsManager, Arrow} = loadModule('babylon/world/arrowsManager.ts', {
        '@babylonjs/core': core,
        '@/babylon/scene/renderer': {Renderer: {scene}},
    })
    try {
        ArrowsManager.initialize()
        for (let i = 0; i < 30; i++) {
            const arrow = new Arrow({pos: core.Vector3.Zero()}, {pos: core.Vector3.One(), getModelHeight: () => 2}, 0, null, false)
            arrow.effectTip = new core.TransformNode('effect', scene)
            arrow.effectTip.parent = arrow.meshInstance
            arrow.fireParticles = new core.ParticleSystem('fire', 8, scene)
            arrow.smokeParticles = new core.ParticleSystem('smoke', 8, scene)
            arrow.fireParticles.emitter = arrow.effectTip
            arrow.smokeParticles.emitter = arrow.effectTip
            const emitter = arrow.effectTip
            const emitterStatesAtDisposal = []
            for (const system of [arrow.fireParticles, arrow.smokeParticles]) {
                system.onDisposeObservable.addOnce(() => {
                    emitterStatesAtDisposal.push(emitter.isDisposed())
                })
            }
            ArrowsManager.arrows.push(arrow)
            arrow.dispose()
            assert.deepEqual(emitterStatesAtDisposal, [false, false], 'keep emitter until every system is disposed')
            ArrowsManager.clear()
            assert.equal(scene.particleSystems.length, 0)
            assert.equal(scene.transformNodes.length, 0)
            assert.equal(ArrowsManager.mesh.instances.length, 0)
            assert.equal(emitter.isDisposed(), true)
            assert.equal(ArrowsManager.arrows.length, 0)
        }
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('reusing a human body preserves one rig and releases per-character playback, observers and sounds', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    let instantiations = 0
    const {CharacterModel} = humanModelFixture(core, scene, () => ({
        instantiateModelsToScene() {
            instantiations++
            return humanEntries(core, scene)
        },
    }))
    try {
        let clipCount
        for (let i = 0; i < 25; i++) {
            const model = new CharacterModel({id: i, pos: core.Vector3.Zero(), insideView: true,
                isMyChar: () => false, getModelHeight: () => 2, equipSet: new Map()})
            model.snapToParentPosition = () => {}
            const loading = model.initAsync()
            assert.equal(model.initAsync(), loading, 'overlapping visibility and spawn initialization share one load')
            await loading
            await model.initAsync()
            assert.equal(instantiations, 1)
            assert.ok(model.bowAimAnim && model.idleAnim.isPlaying)
            clipCount ??= scene.animationGroups.length
            assert.equal(scene.animationGroups.length, clipCount)
            const bowEnd = model.bowAimAnim.onAnimationEndObservable
            let soundDisposed = false
            model.footStepSounds.set('dirt', {isPlaying: false, dispose() {soundDisposed = true}})
            model.removeFromScene()
            assert.equal(scene.animationGroups.length, clipCount)
            assert.equal(bowEnd.hasObservers(), false)
            assert.equal(scene._activeAnimatables.length, 0)
            assert.equal(scene.skeletons.length, 1)
            assert.equal(soundDisposed, true)
            assert.equal(scene.transformNodes.length, 0)
            assert.equal(scene.meshes.length, 1)
            assert.equal(scene.meshes[0].isEnabled(), false)
        }
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('removing monsters resets reusable animation clips and releases per-monster nodes', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const node = new core.Mesh('reusableMonster', scene)
    const skeleton = new core.Skeleton('reusableSkeleton', 'reusableSkeleton', scene)
    const source = new core.AnimationGroup('reusableSource', scene)
    const animation = new core.Animation('position', 'position.x', 30, core.Animation.ANIMATIONTYPE_FLOAT)
    animation.setKeys([{frame: 0, value: 0}, {frame: 600, value: 1}])
    source.addTargetedAnimation(animation, node)
    const {MonsterTemplate} = loadModule('babylon/monsters/codebook/monsterTemplates.ts', {
        '@babylonjs/core': core,
        '@/babylon/utils': {BabylonUtils: {getSymVector: n => core.Vector3.One().scale(n)}},
        '@/babylon/animations/animation': loadModule('babylon/animations/animation.ts', {'@babylonjs/core': core}),
        '@/babylon/gfx/monsterPersistentEffectTypes': {MonsterPersistentEffectTypes: {}},
    })
    const pool = new MonsterTemplate(1, 'test', 'body', null, null, 1, null)
    const clone = Object.assign(new MonsterTemplate(1, 'test', 'body', null, null, 1, null),
        {node, mesh: node, animation: source, skeleton})
    const {MonsterModel} = loadModule('babylon/monsters/monsterModel.ts', {
        '@babylonjs/core': core,
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {setSkeletonActive() {}}},
        '@/babylon/monsters/monsterLoader': {MonsterLoader: {monsterTemplates: new Map([[1, pool]])}},
    })
    try {
        for (let i = 0; i < 25; i++) {
            const model = new MonsterModel({}, {insideView: true})
            if (i) assert.equal(pool.clone(), clone)
            Object.assign(model, {node, mesh: node, skeleton, animation: source, template: clone, initialized: true})
            model.nameTextNode.parent = node
            model.lhandNode.parent = node
            const clips = Array.from({length: 6}, (_, index) => clone.getAnimationClip('clip' + index, 0, 60))
            for (const clip of clips) clip.start(false, 2, true)
            model.removeFromScene()
            assert.equal(scene.animationGroups.length, 1 + clips.length)
            assert.ok(clips.every(clip => !clip.running && !clip.loop && clip.weight === 0 && clip.speed === 1))
            assert.equal(scene._activeAnimatables.length, 0)
            assert.equal(scene.skeletons.length, 1)
            assert.equal(scene.meshes.length, 1)
            assert.equal(scene.transformNodes.length, 0)
            assert.equal(node.isDisposed(), false)
            const unseenModel = new MonsterModel({}, {insideView: false})
            unseenModel.removeFromScene()
            assert.equal(scene.transformNodes.length, 0, 'also release nodes of monsters that never entered view')
        }
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('rat clips share authored keys but isolate the fire breath head rotation and playback', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const deps = {
        '@babylonjs/core': core,
        '@/babylon/utils': {BabylonUtils: {getSymVector: n => core.Vector3.One().scale(n)}},
        '@/babylon/animations/animation': loadModule('babylon/animations/animation.ts', {'@babylonjs/core': core}),
        '@/babylon/gfx/monsterPersistentEffectTypes': {MonsterPersistentEffectTypes: {}},
        './monsterIdleClips.json': {default: require('../src/babylon/monsters/codebook/monsterIdleClips.json')},
    }
    const {MonsterTemplate} = loadModule('babylon/monsters/codebook/monsterTemplates.ts', deps)
    const {MonsterBonesAnims} = loadModule('babylon/monsters/codebook/monsterBonesAnims.ts', deps)
    try {
        const rotation = new core.Animation('head', 'rotationQuaternion', 60, core.Animation.ANIMATIONTYPE_QUATERNION)
        rotation.setKeys([0, 100, 140, 175, 240, 680].map(frame => ({frame, value: core.Quaternion.Identity()})))
        const makeRat = fire => {
            const template = new MonsterTemplate(1, 'rodents', 'rat', null, null, 1)
            const head = template.mesh = new core.Mesh('head', scene)
            template.animation = new core.AnimationGroup('rat', scene)
            template.animation.addTargetedAnimation(rotation, head)
            const model = {template, type: {attackEffect: fire ? 'fireBreath' : null},
                skeleton: {bones: [{name: 'Head', getTransformNode: () => head}]}}
            MonsterBonesAnims.initRat(model)
            return model
        }
        const fire = makeRat(true), normal = makeRat(false)
        const track = clip => clip.animation.targetedAnimations[0].animation
        assert.equal(track(normal.attackAnims[0]), rotation)
        assert.equal(track(fire.idleAnim), rotation)
        assert.equal(track(fire.walkAnim), rotation)
        const bite = track(fire.attackAnims[0])
        assert.notEqual(bite, rotation)
        assert.notEqual(bite.getKeys()[2].value.x, 0)
        assert.equal(track(fire.attackAnims[1]).getKeys()[2].value.x, 0)
        assert.equal(rotation.getKeys()[2].value.x, 0)
        fire.walkAnim.start(false, 1, true)
        normal.walkAnim.start(false, 1, true)
        fire.walkAnim.stop()
        assert.ok(normal.walkAnim.animation.isStarted)
        normal.walkAnim.stop()
        assert.equal(scene._activeAnimatables.length, 0)
    } finally {
        engine.dispose()
    }
})

test('a human removed during loading never instantiates the late container', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {promise, resolve} = Promise.withResolvers()
    const {CharacterModel} = humanModelFixture(core, scene, () => promise)
    try {
        const model = new CharacterModel({id: 1, pos: core.Vector3.Zero(), isMyChar: () => false})
        const loading = model.initAsync()
        model.removeFromScene()
        let instantiations = 0
        resolve({instantiateModelsToScene() {instantiations++; return humanEntries(core, scene)}})
        await loading
        assert.equal(instantiations, 0)
        assert.equal(model.initialized, false)
        assert.equal(scene.animationGroups.length, 0)
        assert.equal(scene.skeletons.length, 0)
        assert.equal(scene.meshes.length, 0)
        assert.equal(scene.transformNodes.length, 0)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})


test('HUD panels leave unchanged DOM alone and refresh resource and target changes', () => {
    let writes = 0
    const element = id => {
        const classes = new Set()
        return new Proxy({
            id, dataset: {}, appendChild() {}, querySelector: () => ({}),
            style: new Proxy({setProperty(key, value) { this[key] = value }}, {set(obj, key, value) { writes++; obj[key] = value; return true }}),
            classList: {
                contains: key => classes.has(key),
                add(key) { writes++; classes.add(key) },
                remove(...keys) { writes++; keys.forEach(key => classes.delete(key)) },
                toggle(key, enabled) { writes++; enabled ? classes.add(key) : classes.delete(key) },
            },
        }, {set(obj, key, value) { writes++; obj[key] = value; return true }})
    }
    const MyPlayer = {myChar: {hp: 100, maxHp: 100, st: 80, maxSt: 100, mp: 50, maxMp: 100}}
    const tooltip = {initialize() {}, visible: false, isVisibleFor: () => false}
    const nodes = new Map()
    const document = {createElement: element, getElementById(id) {
        if (!nodes.has(id)) nodes.set(id, element(id))
        return nodes.get(id)
    }}
    const {MyStatusPanel: status} = loadModule('gui/myStatusPanel.ts', {
        '@/data/myPlayer': {MyPlayer}, '@/gui/tooltipOverlayManager': {TooltipOverlayManager: tooltip},
        '@/settings/settings': {Settings: {hud: {hp: true, mp: true, st: true}}},
    }, Date, {document})
    status.initialize()
    status.onFrame(1000)
    assert.equal(nodes.get('hud-dock').classList.contains('has-mana'), true)
    assert.equal(nodes.get('hud-mp').style['--hud-level'], '50%')
    writes = 0
    status.onFrame(1100)
    assert.equal(writes, 0)
    MyPlayer.myChar.hp = 95
    status.onFrame(1200)
    assert.equal(nodes.get('hud-hp').style['--hud-level'], '95%')
    MyPlayer.myChar.maxMp = 0
    status.onFrame(1300)
    assert.equal(nodes.get('hud-dock').classList.contains('has-mana'), false)
    assert.equal(nodes.get('hud-st').style['--hud-level'], '80%')
    writes = 0
    status.onFrame(1400)
    assert.equal(writes, 0)

    let name = 'Skeleton'
    const target = {getName: () => name, getObjectType: () => 'M', getRelationToMyPlayer: () => 'ENEMY', hpPercent: 100, skulls: 1}
    const targeting = {selectedTarget: target}
    const {SelectedTargetPanel: selected} = loadModule('gui/selectedTargetPanel.ts', {
        '@/babylon/monsters/monster': {Monster: class Monster {}},
        '@/gui/targettingManager': {TargetingManager: targeting},
        '@/gui/tooltipOverlayManager': {TooltipOverlayManager: tooltip},
    })
    selected.panel = element()
    selected.nameEl = element()
    selected.nameTextEl = element()
    selected.skullsEl = element()
    selected.skullsEl.children = Array.from({length: 3}, element)
    selected.hpFillEl = element()
    selected.onFrame(1000)
    assert.equal(selected.hpFillEl.classList.contains('can-transition'), false)
    writes = 0
    selected.onFrame(1100)
    assert.equal(writes, 0)
    name = 'Warrior'
    target.hpPercent = 95
    selected.onFrame(1200)
    assert.equal(selected.nameTextEl.textContent, name)
    assert.equal(selected.hpFillEl.style.width, '95%')
    assert.equal(selected.hpFillEl.classList.contains('can-transition'), true)
    targeting.selectedTarget = {...target, hpPercent: 45}
    selected.onFrame(1250)
    assert.equal(selected.hpFillEl.style.width, '45%')
    assert.equal(selected.hpFillEl.classList.contains('can-transition'), false)
    let attributeClears = 0
    selected.attributesEl = {replaceChildren() { attributeClears++ }}
    selected.renderedAttributes = [{type: 'PHYSICAL_BLUNT', value: -3}]
    targeting.selectedTarget = null
    selected.onFrame(1300)
    assert.equal(attributeClears, 1)
    assert.equal(selected.renderedAttributes, null)
    writes = 0
    selected.onFrame(1400)
    assert.equal(writes, 0)
    targeting.selectedTarget = target
    selected.onFrame(1500)
    assert.equal(selected.nameTextEl.textContent, name)
    assert.equal(selected.hpFillEl.style.width, '95%')
})


test('speech and NPC labels reuse rasters while combat names draw directly', () => {
    let paints = 0
    let allocations = 0
    const draws = []
    const strokedText = []
    const filledText = []
    const makeContext = () => ({
        save() {}, restore() {}, setTransform() {}, translate() {}, scale() {},
        beginPath() { paints++ }, roundRect() { paints++ }, rect() { paints++ }, fill() { paints++ },
        strokeText(text) { paints++; strokedText.push(text) }, fillText(text) { paints++; filledText.push(text) },
        measureText(text) { return {width: text.length * 8} },
        createLinearGradient() { return {addColorStop() {}} },
        drawImage(...args) { draws.push(args) },
    })
    const document = {createElement() { allocations++; return {getContext: () => makeContext()} }}
    const globals = {document, window: {devicePixelRatio: 2}}
    const canvasUtils = loadModule('gui/canvasTextUtils.ts', {}, Date, globals)
    const char = {id: 1, getObjectType: () => 'C', getNameTextNodeScreenPosition: () => ({x: 150, y: 250})}
    const dependencies = {
        '@/data/myPlayer': {MyPlayer: {myChar: char}},
        '@/gui/canvasTextUtils': canvasUtils,
        '@/babylon/character/characterManager': {CharacterManager: {characters: new Map(), visibleCharacters: new Set()}},
        '@/gui/combatColors': loadModule('gui/combatColors.ts'),
        '@/utils/viewport': {ViewportManager: {movePositionToScreen() {}}},
    }
    const {OverlayLabels} = loadModule('gui/overlay/overlayLabels.ts', dependencies, {now: () => 1000}, globals)
    const view = {ctx: makeContext(), canvas: {clientWidth: 800}, fontSize: 14}
    view.ctx.measureText = () => { throw new Error('Raster text must not be measured on the overlay') }
    const overlay = new OverlayLabels(view)
    overlay.addSpeech({id: 1, text: 'Hello there'})
    const bubble = overlay.speech.get(char)[0]
    assert.ok(bubble.image)
    assert.equal(bubble.width, 108)
    assert.equal(filledText.at(-1), 'Hello there')
    const speechPaints = paints
    overlay.renderSpeech(1100)
    overlay.renderSpeech(1200)
    assert.equal(paints, speechPaints)
    assert.equal(draws.length, 2)
    overlay.renderSpeech(bubble.expiresAt + 1)
    assert.equal(overlay.speech.size, 0)
    assert.equal(draws.length, 2)

    overlay.addSpeech({id: 1, text: 'W'.repeat(60)})
    const longBubble = overlay.speech.get(char)[0]
    assert.deepEqual(Array.from(longBubble.lines, line => line.length), [27, 27, 6])
    assert.equal(longBubble.width, 236)
    overlay.speech.clear()

    const npc = {}
    // Both lines must stay intact. Only the backing raster grows with screen density.
    for (const dpr of [1, 2, 2.5, 3]) {
        globals.window.devicePixelRatio = dpr
        overlay.renderNpcLabel(npc, {x: 150, y: 250}, 'Harlan Forge', 'Bankéř', false)
        const [raster, , , width] = draws.at(-1)
        assert.equal(width, 'Harlan Forge'.length * 8 + 12)
        assert.equal(raster.width, width * dpr)
        assert.deepEqual(strokedText.slice(-2), ['Harlan Forge', '[Bankéř]'])
        assert.deepEqual(filledText.slice(-2), ['Harlan Forge', '[Bankéř]'])
    }
    const labelPaints = paints
    const initialAllocations = allocations
    const initialDraws = draws.length
    overlay.renderNpcLabel(npc, {x: 180, y: 260}, 'Harlan Forge', 'Bankéř', false)
    assert.equal(paints, labelPaints)
    assert.equal(draws.at(-1)[0], draws.at(-2)[0])
    view.ctx.measureText = text => ({width: text.length * 8})
    overlay.renderName({x: 150, y: 250}, 'Skeleton', 'ENEMY', true)
    assert.equal(strokedText.at(-1), 'Skeleton')
    overlay.renderScaledOutlinedText(180, 260, 'Skeleton', 'ENEMY', view.fontSize, 1.17, .4)
    assert.equal(view.ctx.globalAlpha, .4)
    overlay.renderScaledOutlinedText(180, 260, 'Skeleton', 'ALLY', view.fontSize, 1, 1, false, '#58ef83')
    assert.equal(view.ctx.fillStyle, '#58ef83')
    assert.equal(draws.length, initialDraws + 1)
    assert.equal(allocations, initialAllocations)
    globals.window.devicePixelRatio = 1
    overlay.addSpeech({id: 1, text: 'Resize me'})
    overlay.invalidateTextRasters()
    assert.equal(overlay.speech.get(char)[0].image, null)
    overlay.renderSpeech(1100)
    assert.ok(overlay.speech.get(char)[0].image)
})


test('ground item labels use rarity colors at full opacity and during fades', () => {
    const palette = loadModule('gui/itemRarityColors.ts', {})
    const channels = {'--ui-success': '148, 194, 152', '--ui-item-quality-prefix': '145, 205, 255'}
    let styleReads = 0
    const {Item} = loadModule('data/items/item.ts', {
        '@game/world/equipmentDecorations': loadTsWithStubs('../../server/darkenlight_server/src/world/equipmentDecorations.ts'),
        './weaponEffect': weaponEffects,
        '@/i18n': {t: key => key},
        '@game/character/items/codebook/armorsCodebook': {LeatherArmorModelIds: {body: 1, head: 2, arms: 3, legs: 4}},
    }, Date, {Map})
    const {OverlayLabels} = loadModule('gui/overlay/overlayLabels.ts', {
        '@/gui/itemRarityColors': palette,
        '@/i18n': {t: (_, {amount}) => `${amount} gold`},
    }, Date, {
        document: {documentElement: {}},
        getComputedStyle() {
            styleReads++
            return {getPropertyValue: token => channels[token] ?? ''}
        },
    })
    const itemData = {id: 1, cb: 425, tp: 'W', mId: 330, matId: 7, name: 'Silver Halberd', img: ''}
    const position = {x: 100, y: 120}
    const onGround = item => ({item, getNameTextNodeScreenPosition: () => position})
    const blue = onGround(Item.fromData({...itemData, atts: {rarity: 'blue'}}))
    const green = onGround(Item.fromData({...itemData, atts: new Map([['rarity', 'green']])}))
    const plain = onGround(Item.fromData({...itemData, atts: {}}))
    const essence = onGround(Item.fromData({id: 2, cb: 2101, tp: 'R', mId: 0, matId: 0, name: 'Fire Shard',
        img: 'resources/essences/essence-fireDamage-1', atts: {qty: 1, essenceKind: 'fireDamage', essenceValue: 6.5}}))
    const gold = {...onGround(null), gold: 12}

    const overlay = new OverlayLabels({fontSize: 14})
    overlay.initialize()
    let alpha = 1
    overlay.getTemporaryNameAlpha = () => alpha
    const drawn = []
    overlay.renderOutlinedText = (_x, _y, text, relation, _size, _pos, alpha, color, gradient) =>
        drawn.push({text, relation, alpha, color, gradient})
    overlay.renderGroundItemName(blue, 1000, 100)
    alpha = 0.4
    overlay.renderGroundItemName(green, 1000, 100)
    overlay.renderGroundItemName(plain, 1000, 100)
    overlay.renderGroundItemName(essence, 1000, 100)
    overlay.renderGroundItemName(gold, 1000, 100)
    overlay.renderGroundItemName(blue, 99, 100)
    assert.deepEqual(drawn, [
        {text: 'Silver Halberd', relation: 'NEUTRAL', alpha: 1, color: 'rgb(145, 205, 255)', gradient: false},
        {text: 'Silver Halberd', relation: 'NEUTRAL', alpha: 0.4, color: 'rgb(148, 194, 152)', gradient: false},
        {text: 'Silver Halberd', relation: 'NEUTRAL', alpha: 0.4, color: null, gradient: true},
        {text: '1x  Fire Shard', relation: 'NEUTRAL', alpha: 0.4, color: null, gradient: true},
        {text: '12 gold', relation: 'NEUTRAL', alpha: 0.4, color: null, gradient: true},
    ])
    assert.equal(styleReads, 1)
})

test('overlay manager shares its view, routes events and preserves frame and reset ordering', async () => {
    const calls = []
    let labels, indicators
    class OverlayLabels {
        constructor(view) { this.view = view; labels = this }
        initialize() { calls.push('labels:init') }
        reset() { calls.push('labels:reset') }
        invalidateTextRasters() { calls.push('labels:invalidate') }
        addSpeech(data) { this.speech = data }
        renderNames() { calls.push('names') }
        renderSpeech() { calls.push('speech') }
    }
    class OverlayIndicators {
        constructor(view) { this.view = view; indicators = this }
        initialize() { calls.push('indicators:init') }
        reset() { calls.push('indicators:reset') }
        addMonsterAggroAlert(data) { this.alert = data }
        renderDamagedBars() { calls.push('hp') }
        renderMonsterAggroAlerts() { calls.push('aggro') }
    }
    const ctx = {clearRect() { calls.push('clear') }, setTransform(...args) { this.transform = args }}
    const canvas = {clientWidth: 800, clientHeight: 600, getContext: () => ctx}
    const {OverlayManager: overlay} = loadModule('gui/overlay/overlayManager.ts', {
        '@/gui/overlay/overlayLabels': {OverlayLabels},
        '@/gui/overlay/overlayIndicators': {OverlayIndicators},
        '@/gui/canvasTextUtils': loadModule('gui/canvasTextUtils.ts'),
        '@/data/myPlayer': {MyPlayer: {myChar: {hpPercent: 100}}},
        '@/gui/uiIconManager': {UiIconManager: {getUrl: url => url}},
        '@/gui/overlay/targetSelector': {TargetSelector: {
            initialize() { calls.push('targets:init') }, unselectTarget() { calls.push('targets:reset') },
        }},
        '@/gui/overlay/worldObjectLabels': {WorldObjectLabels: {onFrame() { calls.push('gm') }}},
        '@/gui/gm/treeLevelOverlay': {TreeLevelOverlay: {onFrame() { calls.push('tree-levels') }}},
        '@/gui/gm/spawnCountOverlay': {SpawnCountOverlay: {onFrame() { calls.push('spawn-counts') }}},
    }, Date, {document: {getElementById: () => canvas}, window: {devicePixelRatio: 2}, Image: class {}})
    await overlay.initialize()
    assert.equal(labels.view, indicators.view)
    assert.equal(labels.view.ctx, ctx)
    assert.equal(overlay.fontSize, 14)
    assert.deepEqual(calls, ['indicators:init', 'labels:init', 'labels:reset', 'indicators:reset', 'targets:reset', 'targets:init'])
    const speech = {id: 1, text: 'Hello'}
    const alert = {id: 2, worldId: 3}
    overlay.addSpeech(speech)
    overlay.addMonsterAggroAlert(alert)
    assert.equal(labels.speech, speech)
    assert.equal(indicators.alert, alert)
    overlay.onResize()
    assert.equal(canvas.width, 1600)
    assert.equal(canvas.height, 1200)
    assert.deepEqual(ctx.transform, [2, 0, 0, 2, 0, 0])
    for (const [method, label] of [['renderDamageNumbers', 'damage'], ['renderItemGainNumbers', 'items']]) {
        overlay[method] = () => calls.push(label)
    }
    calls.length = 0
    overlay.onFrame(1 / 60, 1000)
    assert.deepEqual(calls, ['clear', 'names', 'damage', 'items', 'hp', 'aggro', 'speech', 'gm', 'tree-levels', 'spawn-counts'])
    overlay.damageNumbers.push({})
    overlay.itemGainNumbers.push({})
    calls.length = 0
    overlay.reset()
    assert.equal(overlay.damageNumbers.length + overlay.itemGainNumbers.length, 0)
    assert.deepEqual(calls, ['labels:reset', 'indicators:reset', 'targets:reset'])
})
