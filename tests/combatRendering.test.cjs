const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const vm = require('node:vm')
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

test('aggro alert pulses above the HP bar for five seconds and ignores other worlds', () => {
    const MyPlayer = {worldId: 7}
    const monster = {hpPercent: 100, getNameTextNodeScreenPosition: () => ({x: 100, y: 80})}
    const MonsterManager = {monsters: new Map([[42, monster]]), visibleMonsters: new Set([42])}
    const {OverlayIndicators} = loadModule('gui/overlay/overlayIndicators.ts', {
        '@/data/myPlayer': {MyPlayer}, '@/babylon/monsters/monsterManager': {MonsterManager},
    }, {now: () => 1000})
    const view = {ctx: null, canvas: {}, fontSize: 14, letterSpacingFix: 0}
    const overlay = new OverlayIndicators(view)
    const drawn = []
    const icon = {width: 40, height: 50}
    overlay.aggroAlertIcon = icon
    const ctx = {save() {}, restore() {}, drawImage(...args) {drawn.push({args, alpha: this.globalAlpha})}}
    view.ctx = ctx
    overlay.addMonsterAggroAlert({id: 42, worldId: 8})
    assert.equal(overlay.monsterAggroAlerts.size, 0)
    overlay.addMonsterAggroAlert({id: 42, worldId: 7})
    overlay.renderMonsterAggroAlerts(1000)
    assert.equal(drawn[0].args[0], icon)
    assert.ok(Math.abs(drawn[0].args[3] - icon.width * 1.2) < 1e-9)
    overlay.renderMonsterAggroAlerts(1350)
    assert.ok(drawn[1].alpha < drawn[0].alpha)
    assert.ok(drawn[1].args[3] < drawn[0].args[3])
    assert.ok(Math.abs(drawn[1].args[3] - icon.width) < 1e-9)
    for (const {args} of drawn) {
        const [, x, y, width, height] = args
        assert.ok(Math.abs(x + width / 2 - 100) < 1e-9)
        assert.ok(Math.abs(y + height * (icon.height - 10) / icon.height - 70) < 1e-9)
    }
    overlay.renderMonsterAggroAlerts(6000)
    assert.equal(drawn.length, 2)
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
        '@/data/items/item': {WeaponTypes: {SWORD: 'sword', TWO_HANDED_SWORD: 'greatsword'}, WeaponCategories: {AXE: 'axe'},
            EquipSlotModelsCb: {HALBERD: {modelId: 1}}},
    })
    try {
        for (const {shortGap, animateIdle} of [
            {shortGap: false, animateIdle: true},
            {shortGap: false, animateIdle: false},
            {shortGap: true, animateIdle: true},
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
                    attackAnimationTime: 1000,
                    autoAttackMessage: {cd: 1000},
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

test('combat detail rules include incoming attacks and exclude unrelated fights on medium', () => {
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
        const tip = new core.TransformNode('tip', scene)
        const trail = new core.TrailMesh('weapon', tip, scene, .3, 60, false)
        trail.setEnabled(false)
        const item = Object.create(EquipItem.prototype)
        item.weaponTrail = trail
        let updates = 0
        const update = trail.update.bind(trail)
        trail.update = () => { updates++; update() }
        item.setWeaponTrailEnabled(true)
        for (now = 1000; now < 1150; now += 10) {
            item.updateWeaponTrailFade()
            scene.onBeforeRenderObservable.notifyObservers(scene)
        }
        assert.equal(updates, 0)
        item.updateWeaponTrailFade()
        scene.onBeforeRenderObservable.notifyObservers(scene)
        assert.equal(updates, 1)
        assert.equal(trail.isEnabled(), true)
        item.stopWeaponTrailImmediately()
        item.setWeaponTrailEnabled(true)
        item.setWeaponTrailEnabled(false)
        now += 500
        item.updateWeaponTrailFade()
        scene.onBeforeRenderObservable.notifyObservers(scene)
        assert.equal(updates, 1)
        assert.equal(trail.isEnabled(), false)

        glow.configureSpellGlowLayer(scene, true, false)
        item.setWeaponTrailEnabled(true, true)
        assert.equal(scene.effectLayers.length, 0)
        now += 100
        item.updateWeaponTrailFade()
        const [layer] = scene.effectLayers
        assert.ok(layer?._mainTexture.renderList.includes(trail))
        assert.ok(trail.diameter > 0.3)
        now += 80
        item.updateWeaponTrailFade()
        item.setWeaponTrailEnabled(false)
        assert.equal(layer.isEnabled, true)
        now += 180
        item.updateWeaponTrailFade()
        assert.equal(layer.isEnabled, false)
        assert.equal(layer._mainTexture.renderList.includes(trail), false)
        item.setWeaponTrailEnabled(true)
        assert.equal(trail.diameter, 0.3)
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
    let now = 1000
    const compactMaterial = new core.StandardMaterial('compact test trail', scene)
    const elemental = loadModule('babylon/gfx/elementalWeaponEffect.ts', {'@babylonjs/core': core})
    const {EquipItem, EquipItemType, EquipManager} = loadModule('babylon/item/equipManager.ts', {
        '@babylonjs/core': core,
        '@/babylon/gfx/elementalWeaponEffect': elemental,
        '@/settings/settings': {Settings: {isDetailLevelMedium: () => false}},
        '@/babylon/materials': {Materials: {compactWeaponTrailMaterial: compactMaterial}},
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
            new Vector3(0.3, -0.1, 0.2), {position: new Vector3(0.05, 0.15, 0.03),
                rotation: new Vector3(0.1, 0.8, 0), scale: new Vector3(1, 1.3, 0.7)},
            {radius: 0.13, samples: 16, fadeDuration: 110})
        EquipManager.equippedItems.set(type, new Set([item]))
        skeleton.prepare()
        item.onFrame()
        item.setWeaponTrailEnabled(true, false, {element: 'fire', percent: 18})
        EquipManager.onFrame()
        assert.ok(!scene.particleSystems.some(system => system.name === 'elementalWeaponTrail'))
        assert.equal(item.weaponTrail.material, compactMaterial)
        assert.equal(item.weaponTrail.diameter, 0.13)
        assert.equal(item.weaponTrail._segments, 16)
        now += 160
        const verifyTrail = () => {
            EquipManager.onFrame()
            scene.onBeforeRenderObservable.notifyObservers(scene)
            const batchMatrix = Matrix.FromArray(type.instanceBuffer).multiply(mesh.getWorldMatrix())
            const expected = Vector3.TransformCoordinates(type.weaponTipInMesh, batchMatrix)
            assert.ok(Vector3.Distance(item.weaponTrailTip.position, expected) < 1e-5)
            const trail = item.weaponTrail, points = trail.getVerticesData('position')
            const center = Vector3.Zero(), section = trail._sectionPolygonPointsCount
            for (let i = points.length - 3 * (section + 1); i < points.length - 3; i += 3) {
                center.addInPlaceFromFloats(points[i], points[i + 1], points[i + 2])
            }
            assert.ok(Vector3.Distance(center.scaleInPlace(1 / section), expected) < 1e-5)
            return expected
        }
        const first = verifyTrail()
        const sparks = scene.particleSystems.find(system => system.name === 'elementalWeaponTrail')
        assert.ok(sparks.emitter.equalsWithEpsilon(first))
        let stopped = 0
        sparks.onStoppedObservable.add(() => { stopped++ })
        item.attachUsingFullBoneTransform(Matrix.RotationX(0.8).multiply(Matrix.Translation(0.3, 0.2, 0)), false)
        const transformed = verifyTrail()
        assert.ok(Vector3.Distance(first, transformed) > 0.1)
        assert.ok(sparks.emitter.equalsWithEpsilon(transformed))
        now += 111
        verifyTrail()
        item.setWeaponTrailEnabled(false)
        assert.equal(stopped, 1)
        assert.equal(item.weaponTrailFadeEnd, now + 110)
        now += 110
        EquipManager.onFrame()
        assert.equal(item.weaponTrail.isEnabled(), false)
        item.disposeWeaponTrail()
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('elemental particles have distinct palettes and both trails and splashes grow with the enchant', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {createElementalWeaponTrail, ElementalWeaponImpactEffect} =
        loadModule('babylon/gfx/elementalWeaponEffect.ts', {'@babylonjs/core': core})
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        const colors = new Set()
        for (const element of ['fire', 'ice', 'lightning', 'poison']) {
            const trail = createElementalWeaponTrail(scene, core.Vector3.Zero(), {element, percent: 5})
            colors.add([...trail.getColorGradients()[1].color1.asArray()].join(','))
        }
        assert.equal(colors.size, 4)
        const weak = createElementalWeaponTrail(scene, core.Vector3.Zero(), {element: 'ice', percent: 5})
        const strong = createElementalWeaponTrail(scene, core.Vector3.Zero(), {element: 'ice', percent: 20})
        const stacked = createElementalWeaponTrail(scene, core.Vector3.Zero(), {element: 'ice', percent: 35})
        assert.ok(strong.emitRate > weak.emitRate)
        assert.ok(strong.maxSize > weak.maxSize)
        assert.ok(stacked.emitRate > strong.emitRate)
        assert.ok(strong.emitRate * strong.maxLifeTime < strong.getCapacity())

        const target = {pos: new core.Vector3(5, 1, 0), getBoxSize: () => 1, getModelHeight: () => 2,
            isEffectVisible: includeDying => includeDying}
        const splash = percent => {
            const effect = new ElementalWeaponImpactEffect(scene, target, core.Vector3.Zero(), {element: 'ice', percent})
            effect.onStart(1000)
            return {effect, system: scene.particleSystems.at(-1)}
        }
        const lowImpact = splash(5)
        const highImpact = splash(20)
        assert.ok(highImpact.system.manualEmitCount > lowImpact.system.manualEmitCount)
        assert.ok(highImpact.system.maxEmitPower > lowImpact.system.maxEmitPower)
        assert.ok(highImpact.system.emitter.x < target.pos.x)
        assert.ok(highImpact.system.emitter.y > target.pos.y)
        assert.ok(highImpact.system.direction1.x < 0 && highImpact.system.direction2.x > 0)
        highImpact.system.animate(true)
        assert.equal(highImpact.system.particles.length, highImpact.system.getCapacity())
        assert.equal(highImpact.effect.isFinished(1900), true)
        highImpact.effect.onEnd()
        assert.ok(!scene.particleSystems.includes(highImpact.system))
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('elemental splashes are triggered by confirmed enchanted hits on characters and monsters', async () => {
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
    const actor = {pos: core.Vector3.Zero(), isWeaponRanged: () => false}
    let target
    const {finishAutoAttack} = loadModule('babylon/character/characterActionEffects.ts', {
        '@babylonjs/core': core,
        './character': {default: Character},
        '@/babylon/monsters/monster': {Monster},
        '@/babylon/audio/audioManager': {AudioManager: {playWeaponSwing() {}, playWeaponHit() {}}},
        '@/data/myPlayer': {MyPlayer: {myChar: actor}},
        '@/utils/utils': {Utils: {getAttackTargetByTypeAndId: () => target}},
        '@/settings/settings': {Settings: {isCombatEffectEnabled: involved => involved}},
        '@/babylon/gfx/gfxManager': {GfxManager: {scene: {}, addEffect: effect => effects.push(effect)}},
        '@/babylon/gfx/elementalWeaponEffect': {ElementalWeaponImpactEffect},
        '@/babylon/gfx/hitSparkEffect': {HitSparkEffect: class {}},
    })
    const enchant = {element: 'ice', percent: 18}
    for (const entity of [new Character(), new Monster()]) {
        target = entity
        const splashCount = () => effects.filter(effect => effect instanceof ElementalWeaponImpactEffect).length
        const before = splashCount()
        for (const h of ['m', 'b']) {
            finishAutoAttack.call(actor, {res: {h, el: enchant, tgt: {hpp: 90}}})
        }
        finishAutoAttack.call(actor, {res: {h: 'h', ed: {elements: {ice: 8}}, tgt: {hpp: 90}}})
        assert.equal(splashCount(), before)
        finishAutoAttack.call(actor, {res: {h: 'h', el: enchant, tgt: {hpp: 80}}})
        assert.equal(splashCount(), before + 1)
        const splash = effects.findLast(effect => effect instanceof ElementalWeaponImpactEffect)
        assert.equal(splash.target, target)
        assert.equal(splash.enchant, enchant)
    }
})

test('elemental bow particles follow the nocked arrow and its flight, then stop at impact', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const elemental = loadModule('babylon/gfx/elementalWeaponEffect.ts', {'@babylonjs/core': core})
    const {ArrowsManager} = loadModule('babylon/world/arrowsManager.ts', {
        '@babylonjs/core': core,
        '@/babylon/scene/renderer': {Renderer: {scene}},
        '@/babylon/materials': {Materials: {}},
        '@/babylon/gfx/elementalWeaponEffect': elemental,
    }, {now: () => 1000})
    try {
        ArrowsManager.initialize()
        const hand = new core.TransformNode('bowHand', scene)
        hand.position.set(1, 2, 3)
        const attacker = {pos: core.Vector3.Zero()}
        const target = {pos: new core.Vector3(7, 0, 3), getModelHeight: () => 2}
        const arrow = ArrowsManager.addArrow(attacker, target, 1200, '', false, 1500, {element: 'lightning', percent: 18})
        arrow.assignHandNode(hand, 1, 'world')
        arrow.onFrame(1050, 0)
        assert.equal(scene.particleSystems.length, 0)
        arrow.onFrame(1100, 0)
        const system = scene.particleSystems.find(system => system.name === 'elementalWeaponTrail')
        let stopped = 0
        system.onStoppedObservable.add(() => { stopped++ })
        const before = system.emitter.clone()
        arrow.onFrame(1200, 0)
        arrow.onFrame(1350, 0)
        const tip = core.Vector3.TransformCoordinates(new core.Vector3(0, 0.7, 0), arrow.meshInstance.computeWorldMatrix(true))
        assert.ok(system.emitter.equalsWithEpsilon(tip))
        assert.ok(core.Vector3.Distance(system.emitter, before) > 1)
        arrow.onFrame(1500, 0)
        assert.equal(arrow.disposed, true)
        assert.equal(stopped, 1)
    } finally {
        ArrowsManager.clear()
        scene.dispose()
        engine.dispose()
    }
})

test('arrow instances share their source, preserve launch transform and release trail observers', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {Settings} = loadModule('settings/settings.ts', {})
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {ArrowsManager, Arrow} = loadModule('babylon/world/arrowsManager.ts', {
        '@babylonjs/core': core,
        '@/settings/settings': {Settings},
        '@/babylon/scene/renderer': {Renderer: {scene}},
        '@/babylon/materials': {Materials: {}},
    })
    try {
        ArrowsManager.initialize()
        const hand = new core.TransformNode('hand', scene)
        hand.position.set(2, 3, 4)
        hand.rotationQuaternion = core.Quaternion.RotationYawPitchRoll(.4, .2, .1)
        const attacker = {pos: core.Vector3.Zero()}
        const target = {pos: new core.Vector3(7, 0, 7), getModelHeight: () => 2}
        const observerCount = () => scene.onBeforeRenderObservable.observers.filter(observer => !observer._willBeUnregistered).length
        const initialObservers = observerCount()
        for (const level of ['LOW', 'MEDIUM', 'HIGH']) {
            Settings.setDetailLevel(level)
            for (let i = 0; i < 5; i++) {
                const arrow = new Arrow(attacker, target, Date.now(), null, false)
                assert.ok(arrow.meshInstance instanceof core.InstancedMesh)
                assert.equal(arrow.meshInstance.sourceMesh, ArrowsManager.mesh)
                assert.equal(ArrowsManager.mesh.isVisible, false)
                assert.equal(arrow.meshInstance.isVisible, true)
                arrow.assignHandNode(hand, .25)
                const before = arrow.meshInstance.computeWorldMatrix(true).clone()
                arrow.startFlying()
                const after = arrow.meshInstance.computeWorldMatrix(true)
                before.asArray().forEach((value, index) => assert.ok(Math.abs(value - after.asArray()[index]) < 1e-5))
                assert.equal(arrow.trail.getTotalVertices(), 76 * 5)
                arrow.onFrame(Date.now(), arrow.flightDuration / 2)
                assert.ok(Number.isFinite(arrow.meshInstance.position.y))
                arrow.dispose()
                arrow.dispose()
                assert.equal(ArrowsManager.mesh.instances.length, 0)
                assert.equal(observerCount(), initialObservers)
            }
        }
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('Skeleton Archer arrows preserve their scale and fly until the scheduled impact', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const arrows = loadModule('babylon/world/arrowsManager.ts', {
        '@babylonjs/core': core,
        '@/babylon/scene/renderer': {Renderer: {scene}},
        '@/babylon/materials': {Materials: {}},
    })
    const archerType = {id: 20}
    const {Monster} = loadModule('babylon/monsters/monster.ts', {
        '@babylonjs/core': core,
        '@/babylon/monsters/codebook/monsterCodebook': {MonsterTypes: {SKELETON_ARCHER: archerType}},
        '@/utils/utils': {Utils: {calculateCharacterYPos: () => 0}},
        '@/babylon/audio/audioManager': {AudioManager: {monsterIdleSounds: new Map()}},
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
        archer.model = {initialized: true, lhandNode, template: {scale: rig.scaling}, updateFootsteps() {}, onFrame() {}}
        archer.autoAttackTarget = {pos: new core.Vector3(7, 0, 6), getModelHeight: () => 2}
        archer.autoAttackEnd = archer.arrowShotTime = 1200
        archer.arrowCreateTime = 1000
        archer.arrowImpactTime = 1500
        archer.onFrame(0, 1000)

        const arrow = archer.arrow
        const size = new core.Vector3(.25, .25, .25)
        const worldScale = new core.Vector3()
        lhandNode.position.z += 1
        arrows.ArrowsManager.onFrame(0, 1100)
        arrow.meshInstance.computeWorldMatrix(true).decompose(worldScale)
        assert.ok(worldScale.equalsWithEpsilon(size))
        assert.ok(arrow.meshInstance.getAbsolutePosition().equalsWithEpsilon(lhandNode.getAbsolutePosition()))

        lhandNode.position.x += 1
        const oldHand = new core.TransformNode('oldArrowHand', scene)
        oldHand.position.copyFrom(lhandNode.computeWorldMatrix(true).getTranslation())
        const originalArrow = arrows.ArrowsManager.addArrow(archer, archer.autoAttackTarget, 1200, '')
        originalArrow.heightOffset.copyFrom(arrow.heightOffset)
        originalArrow.assignHandNode(oldHand, .25)
        arrows.ArrowsManager.onFrame(0, 1200)
        assert.ok(arrow.startPos.equalsWithEpsilon(lhandNode.getAbsolutePosition()))
        const originalScale = new core.Vector3()
        originalArrow.meshInstance.computeWorldMatrix(true).decompose(originalScale)
        arrow.meshInstance.computeWorldMatrix(true).decompose(worldScale)
        assert.ok(worldScale.equalsWithEpsilon(originalScale))
        arrow.trail.update()
        originalArrow.trail.update()
        const positions = arrow.trail.getVerticesData(core.VertexBuffer.PositionKind)
        const originalPositions = originalArrow.trail.getVerticesData(core.VertexBuffer.PositionKind)
        assert.equal(positions.length, originalPositions.length)
        assert.ok(positions.every((value, i) => Math.abs(value - originalPositions[i]) < 1e-5))

        arrow.onFrame(1350, 0)
        assert.equal(arrow.flightTime, 0.15)
        assert.equal(arrow.disposed, false)
        arrow.onFrame(1500, 0)
        assert.equal(arrow.disposed, true)
    } finally {
        arrows.ArrowsManager.clear()
        scene.dispose()
        engine.dispose()
    }
})

test('Precise Shot tracks its tip and tracer in the glow layer until the arrow is removed', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const glow = loadModule('babylon/gfx/spellGlowLayer.ts', {'@babylonjs/core': core})
    const {Materials} = loadModule('babylon/materials.ts', {'@babylonjs/core': core})
    Materials.preciseShotArrowTrailMaterial = Materials.createPreciseShotArrowTrailMaterial(scene)
    const {ArrowsManager} = loadModule('babylon/world/arrowsManager.ts', {
        '@babylonjs/core': core,
        '@/babylon/gfx/spellGlowLayer': glow,
        '@/babylon/materials': {Materials},
        '@/babylon/scene/renderer': {Renderer: {scene}},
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
        assert.equal(arrow.trail.material, Materials.preciseShotArrowTrailMaterial)
        assert.equal(scene.particleSystems.length, 1)
        assert.equal(scene.effectLayers.length, 0)

        glow.configureSpellGlowLayer(scene, true, false)
        const [layer] = scene.effectLayers
        const tip = scene.getMeshByName('preciseShotArrowhead')
        assert.ok(tip?.isEnabled())
        assert.ok(layer.isEnabled)
        assert.ok(layer.hasMesh(tip))
        assert.ok(layer.hasMesh(arrow.trail))
        glow.configureSpellGlowLayer(scene, false, false)
        assert.equal(layer.isEnabled, false)
        glow.configureSpellGlowLayer(scene, true, false)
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

test('removing human models releases all animation clips, skeletons and footstep sounds', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const material = new core.PBRMaterial('shared', scene)
    const {CharacterModel} = loadModule('babylon/character/characterModel.ts', {
        '@babylonjs/core': core,
        '@/babylon/materials': {Materials: {getPBRMaterial: () => material}},
        '@/data/items/item': {EquipItemSlots: {}},
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {setSkeletonActive() {}}},
    })
    try {
        for (let i = 0; i < 25; i++) {
            const entries = new core.InstantiatedEntries()
            const root = new core.Mesh('human', scene)
            const skeleton = new core.Skeleton('humanSkeleton', 'humanSkeleton', scene)
            new core.Bone('Bone.012', skeleton, null, core.Matrix.Identity())
            new core.Bone('Bone.009', skeleton, null, core.Matrix.Identity())
            const source = new core.AnimationGroup('humanAnimation', scene)
            const animation = new core.Animation('position', 'position.x', 30, core.Animation.ANIMATIONTYPE_FLOAT)
            animation.setKeys([{frame: 0, value: 0}, {frame: 1800, value: 1}])
            source.addTargetedAnimation(animation, root)
            entries.rootNodes.push(root)
            entries.skeletons.push(skeleton)
            entries.animationGroups.push(source)
            let instantiations = 0
            CharacterModel.instantiate = async () => {instantiations++; return entries}
            const model = new CharacterModel({id: i, pos: core.Vector3.Zero(), insideView: true,
                isMyChar: () => false, getModelHeight: () => 2, equipSet: new Map()})
            model.snapToParentPosition = () => {}
            const loading = model.initAsync()
            assert.equal(model.initAsync(), loading, 'overlapping visibility and spawn initialization share one load')
            await loading
            await model.initAsync()
            assert.equal(instantiations, 1)
            assert.equal(scene.animationGroups.length, 18)
            let soundDisposed = false
            model.footStepSounds.set('dirt', {isPlaying: false, dispose() {soundDisposed = true}})
            model.removeFromScene()
            assert.equal(scene.animationGroups.length, 0)
            assert.equal(scene._activeAnimatables.length, 0)
            assert.equal(scene.skeletons.length, 0)
            assert.equal(soundDisposed, true)
            assert.equal(scene.transformNodes.length, 0)
            assert.equal(scene.meshes.length, 0)
        }
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('removing monsters releases per-monster clips and nodes while preserving the reusable model', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const node = new core.Mesh('reusableMonster', scene)
    const skeleton = new core.Skeleton('reusableSkeleton', 'reusableSkeleton', scene)
    const source = new core.AnimationGroup('reusableSource', scene)
    const animation = new core.Animation('position', 'position.x', 30, core.Animation.ANIMATIONTYPE_FLOAT)
    animation.setKeys([{frame: 0, value: 0}, {frame: 600, value: 1}])
    source.addTargetedAnimation(animation, node)
    const {MonsterModel} = loadModule('babylon/monsters/monsterModel.ts', {
        '@babylonjs/core': core,
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {setSkeletonActive() {}}},
        '@/babylon/monsters/monsterLoader': {MonsterLoader: {monsterTemplates: new Map([[1, {
            deactivateClone() {node.setEnabled(false)}, freeClone() {node.setEnabled(false)},
        }]])}},
    })
    try {
        for (let i = 0; i < 25; i++) {
            const model = new MonsterModel({}, {insideView: true})
            Object.assign(model, {node, mesh: node, skeleton, animation: source, template: {id: 1}, initialized: true})
            model.nameTextNode.parent = node
            model.lhandNode.parent = node
            const clips = Array.from({length: 6}, (_, index) => ({animation: source.clone(`clip${index}`)}))
            ;[model.idleAnim, model.walkAnim, model.deadAnim, model.attackBowAnim, ...model.attackAnims] = clips
            for (const clip of clips) {clip.animation.start(true); clip.animation.pause()}
            model.removeFromScene()
            assert.equal(scene.animationGroups.length, 1)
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

test('a human model removed while loading disposes the late result without activating it', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {CharacterModel} = loadModule('babylon/character/characterModel.ts', {'@babylonjs/core': core})
    try {
        const entries = new core.InstantiatedEntries()
        entries.rootNodes.push(new core.Mesh('lateHuman', scene))
        entries.skeletons.push(new core.Skeleton('lateSkeleton', 'lateSkeleton', scene))
        entries.animationGroups.push(new core.AnimationGroup('lateAnimation', scene))
        let resolveLoad
        CharacterModel.instantiate = () => new Promise(resolve => { resolveLoad = resolve })
        const model = new CharacterModel({id: 1, pos: core.Vector3.Zero()})
        const loading = model.initAsync()
        model.removeFromScene()
        resolveLoad(entries)
        await loading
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
    const element = () => {
        const classes = new Set()
        return new Proxy({
            style: new Proxy({}, {set(obj, key, value) { writes++; obj[key] = value; return true }}),
            classList: {
                contains: key => classes.has(key),
                add(key) { writes++; classes.add(key) },
                remove(...keys) { writes++; keys.forEach(key => classes.delete(key)) },
                toggle(key, enabled) { writes++; enabled ? classes.add(key) : classes.delete(key) },
            },
        }, {set(obj, key, value) { writes++; obj[key] = value; return true }})
    }
    const MyPlayer = {myChar: {hp: 100, maxHp: 100, st: 80, maxSt: 100, mp: 50, maxMp: 100}}
    const tooltip = {visible: false, isVisibleFor: () => false}
    const {MyStatusPanel: status} = loadModule('gui/myStatusPanel.ts', {
        '@/data/myPlayer': {MyPlayer}, '@/gui/tooltipOverlayManager': {TooltipOverlayManager: tooltip},
    })
    status.panel = element()
    status.nameEl = element()
    status.stBarEl = element()
    status.mpBarEl = element()
    for (const key of ['hpFillEls', 'stFillEls', 'mpFillEls']) status[key] = Array.from({length: 10}, element)
    status.onFrame(1000)
    writes = 0
    status.onFrame(1100)
    assert.equal(writes, 0)
    MyPlayer.myChar.hp = 95
    status.onFrame(1200)
    assert.equal(status.hpFillEls[9].style.width, '50%')
    MyPlayer.myChar.maxMp = 0
    status.onFrame(1300)
    assert.equal(status.mpBarEl.style.display, 'none')
    assert.equal(status.stFillEls[7].style.width, '100%')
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
    selected.hpFillEls = Array.from({length: 10}, element)
    selected.onFrame(1000)
    writes = 0
    selected.onFrame(1100)
    assert.equal(writes, 0)
    name = 'Warrior'
    target.hpPercent = 95
    selected.onFrame(1200)
    assert.equal(selected.nameTextEl.textContent, name)
    assert.equal(selected.hpFillEls[9].style.width, '50%')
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
    assert.equal(selected.hpFillEls[9].style.width, '50%')
})


test('speech reuses rasters while NPC names, combat names and healing draw directly', () => {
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
    const char = {id: 1, getNameTextNodeScreenPosition: () => ({x: 150, y: 250})}
    const dependencies = {
        '@/data/myPlayer': {MyPlayer: {myChar: char}},
        '@/gui/canvasTextUtils': canvasUtils,
        '@/gui/combatColors': loadModule('gui/combatColors.ts'),
        '@/utils/viewport': {ViewportManager: {movePositionToScreen() {}}},
    }
    const {OverlayLabels} = loadModule('gui/overlay/overlayLabels.ts', dependencies, {now: () => 1000}, globals)
    const {OverlayIndicators} = loadModule('gui/overlay/overlayIndicators.ts', dependencies, Date, globals)
    const view = {ctx: makeContext(), canvas: {clientWidth: 800}, fontSize: 14, letterSpacingFix: -20}
    view.ctx.measureText = () => { throw new Error('Raster text must not be measured on the overlay') }
    const overlay = new OverlayLabels(view)
    const indicators = new OverlayIndicators(view)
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

    const initialAllocations = allocations
    const initialDraws = draws.length
    const healingPaints = paints
    indicators.renderHealingMarker({x: 100, y: 200}, 1000, false)
    indicators.renderHealingMarker({x: 100, y: 200}, 1100, true)
    assert.ok(paints > healingPaints)
    assert.equal(draws.length, initialDraws)
    assert.equal(allocations, initialAllocations)

    view.ctx.measureText = text => ({width: text.length * 8})
    overlay.renderNpcLabel({x: 150, y: 250}, 'Merchant', 'Trader', false, false)
    assert.deepEqual(strokedText.slice(-2), ['Merchant', '[Trader]'])
    const labelPaints = paints
    overlay.renderNpcLabel({x: 180, y: 260}, 'Merchant', 'Trader', false, false)
    assert.ok(paints > labelPaints)
    overlay.renderName({x: 150, y: 250}, 'Skeleton', false, 'ENEMY', true)
    assert.equal(strokedText.at(-1), 'Skeleton')
    overlay.renderScaledOutlinedText(180, 260, 'Skeleton', false, 'ENEMY', view.fontSize, 1.17, .4)
    assert.equal(view.ctx.globalAlpha, .4)
    overlay.renderScaledOutlinedText(180, 260, 'Skeleton', false, 'ALLY', view.fontSize, 1, 1, false, '#58ef83')
    assert.equal(view.ctx.fillStyle, '#58ef83')
    assert.equal(draws.length, initialDraws)
    assert.equal(allocations, initialAllocations)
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
    const gold = {...onGround(null), gold: 12}

    const overlay = new OverlayLabels({fontSize: 14})
    overlay.initialize()
    let alpha = 1
    overlay.getTemporaryNameAlpha = () => alpha
    const drawn = []
    overlay.renderOutlinedText = (_x, _y, text, _tight, relation, _size, _pos, alpha, color, gradient) =>
        drawn.push({text, relation, alpha, color, gradient})
    overlay.renderGroundItemName(blue, 1000, 100, false)
    alpha = 0.4
    overlay.renderGroundItemName(green, 1000, 100, true)
    overlay.renderGroundItemName(plain, 1000, 100, false)
    overlay.renderGroundItemName(gold, 1000, 100, false)
    overlay.renderGroundItemName(blue, 99, 100, false)
    assert.deepEqual(drawn, [
        {text: 'Silver Halberd', relation: 'NEUTRAL', alpha: 1, color: 'rgb(145, 205, 255)', gradient: false},
        {text: 'Silver Halberd', relation: 'NEUTRAL', alpha: 0.4, color: 'rgb(148, 194, 152)', gradient: false},
        {text: 'Silver Halberd', relation: 'NEUTRAL', alpha: 0.4, color: null, gradient: true},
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
        onResize() { calls.push('indicators:resize') }
        addMonsterAggroAlert(data) { this.alert = data }
        renderDamagedBars() { calls.push('hp') }
        renderMonsterAggroAlerts() { calls.push('aggro') }
        renderHealingMarkers() { calls.push('healing') }
    }
    const ctx = {clearRect() { calls.push('clear') }, setTransform() {}}
    const canvas = {clientWidth: 800, clientHeight: 600, getContext: () => ctx}
    const {OverlayManager: overlay} = loadModule('gui/overlay/overlayManager.ts', {
        '@/gui/overlay/overlayLabels': {OverlayLabels},
        '@/gui/overlay/overlayIndicators': {OverlayIndicators},
        '@/gui/canvasTextUtils': {CanvasTextUtils: {computeLetterSpacingFix: () => -2}},
        '@/data/myPlayer': {MyPlayer: {myChar: {hpPercent: 100}}},
        '@/gui/uiIconManager': {UiIconManager: {getUrl: url => url}},
        '@/gui/overlay/targetSelector': {TargetSelector: {
            initialize() { calls.push('targets:init') }, unselectTarget() { calls.push('targets:reset') },
        }},
        '@/gui/gm/oreTierOverlay': {GmOreTierOverlay: {onFrame() { calls.push('gm') }}},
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
    assert.equal(labels.view.letterSpacingFix, -2)
    assert.equal(overlay.letterSpacingFix, -2)
    for (const [method, label] of [['renderDamageNumbers', 'damage'], ['renderItemGainNumbers', 'items']]) {
        overlay[method] = () => calls.push(label)
    }
    calls.length = 0
    overlay.onFrame(1 / 60, 1000)
    assert.deepEqual(calls, ['clear', 'names', 'damage', 'items', 'hp', 'aggro', 'healing', 'speech', 'gm', 'tree-levels', 'spawn-counts'])
    overlay.damageNumbers.push({})
    overlay.itemGainNumbers.push({})
    calls.length = 0
    overlay.reset()
    assert.equal(overlay.damageNumbers.length + overlay.itemGainNumbers.length, 0)
    assert.deepEqual(calls, ['labels:reset', 'indicators:reset', 'targets:reset'])
})
