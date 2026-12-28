const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

const {getHumanAnimationRange} = loadTsWithStubs('src/babylon/character/humanModelRig.ts')

// Peak tip travel in the original clips, counted from the start at Blender's 24 FPS.
const strikeKeys = {
    Slash: 17, Jab: 17, LeftSlash: 19, RightSlash: 16, HighJab: 17, Slash2: 17,
    GreatAxeAttack: 17, TwoHandedSwordAttack: 17, TwoHandedSwordAttack2: 17,
}

test('adminUtils uses equipped weapon intervals for single and repeated attacks', async t => {
    const core = await import('@babylonjs/core/index.js')
    await import('@babylonjs/loaders/glTF/index.js')
    const engine = new core.NullEngine()
    t.after(() => engine.dispose())
    const scene = new core.Scene(engine)
    const data = readFileSync(join(__dirname, '../public/models/human/human_male.glb')).toString('base64')
    const container = await core.SceneLoader.LoadAssetContainerAsync('', 'data:;base64,' + data, scene, undefined, '.glb')
    const rig = loadTsWithStubs('src/babylon/character/humanModelRig.ts')
    const dependencies = {
        '@babylonjs/core': core, './humanModelRig': rig, '@/babylon/character/humanModelRig': rig,
        '@/babylon/animations/animation': loadTsWithStubs('src/babylon/animations/animation.ts'),
        '@game/game/mechanics/constants': loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts'),
    }
    const {WeaponsCodebookData} = loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts')
    const {prepareAnimations} = loadTsWithStubs('src/babylon/character/characterModelPool.ts', dependencies)
    const {CharacterModel} = loadTsWithStubs('src/babylon/character/characterModel.ts', dependencies)
    const {startPreviewAttack} = loadTsWithStubs('src/adminUtils/previewAttack.ts', dependencies)
    const clips = prepareAnimations(container.instantiateModelsToScene())
    const model = Object.assign(Object.create(CharacterModel.prototype), {
        isActive: () => true, bowAimAnim: clips.find(c => c.name === 'BowAim'),
    })
    for (const [name, id, interval] of [['Slash', 110, 700], ['Slash', 40, 740], ['GreatAxeAttack', 155, 1000], ['BowAim', 510, 1400]]) {
        const clip = clips.find(c => c.name === name)
        const weapon = WeaponsCodebookData.find(w => w.modelId === id)
        for (const loop of [false, true]) {
            const tick = startPreviewAttack(model, clip, weapon)
            const repeats = []
            for (let ms = 5; ms <= 2 * interval; ms += 5) {
                scene._animate(5)
                if (tick(0.005, loop)) repeats.push(ms)
                if (name !== 'BowAim' && (loop || ms < interval) && Math.abs(ms % interval - 0.32 * interval) < 2.5) {
                    assert.ok(Math.abs(clip.getCurrentFrame() - clip.from - 30) < 1.5, name)
                }
            }
            assert.deepEqual(repeats, loop ? [interval, 2 * interval] : [])
            if (!loop) assert.equal(clip.isPlaying, false)
            model.resetAnimationBlend()
            clip.stop(true)
            model.actualAnim = undefined
        }
    }
})

test('woodcutters and miners keep their grip and play one sound per impact across repeated swings', async t => {
    const core = await import('@babylonjs/core/index.js')
    await import('@babylonjs/loaders/glTF/index.js')
    const engine = new core.NullEngine()
    t.after(() => engine.dispose())
    const gathering = loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/gathering.ts')
    const impacts = []
    const dependencies = {
        '@babylonjs/core': core,
        '@game/game/mechanics/gathering': gathering,
        '@/babylon/audio/audioManager': {AudioManager: {
            playMiningSound: pos => impacts.push(['M', pos]),
            playLumberJackingSound: pos => impacts.push(['L', pos]),
        }},
        '@/utils/utils': {Utils: {getAngleBetweenPoints: () => 0}},
        '@/data/myPlayer': {MyPlayer: {}},
        './humanModelRig': loadTsWithStubs('src/babylon/character/humanModelRig.ts'),
        '@/babylon/animations/animation': loadTsWithStubs('src/babylon/animations/animation.ts'),
    }
    const {prepareAnimations} = loadTsWithStubs('src/babylon/character/characterModelPool.ts', dependencies)
    const {CharacterModel} = loadTsWithStubs('src/babylon/character/characterModel.ts', dependencies)
    const effects = loadTsWithStubs('src/babylon/character/characterActionEffects.ts', dependencies)
    const {default: Character} = loadTsWithStubs('src/babylon/character/character.ts', {...dependencies, './characterActionEffects': effects})
    for (const [body, gt, npc] of [['male', 'M'], ['female', 'M'], ['male', 'L'], ['female', 'L'], ['male', 'M', true]]) {
        impacts.length = 0
        const scene = new core.Scene(engine)
        const data = readFileSync(join(__dirname, '../public/models/human', `human_${body}.glb`)).toString('base64')
        const container = await core.SceneLoader.LoadAssetContainerAsync('', 'data:;base64,' + data, scene, undefined, '.glb')
        const entries = container.instantiateModelsToScene()
        const clips = prepareAnimations(entries)
        const idle = clips.find(c => c.name === 'Idle')
        const actor = Object.assign(Object.create(Character.prototype), {
            isMyChar: () => !npc, isRecentlyInCombat: () => false, pos: new core.Vector3(10, 0, 5),
            storyPose: npc ? {kind: 'mining', facing: 0} : undefined,
            setLookAngle() {}, getMoveAngle: () => null, resolveTimedAction() {},
        })
        const model = actor.model = Object.assign(Object.create(CharacterModel.prototype), {
            parent: actor, onFrame() {},
            shouldAnimateIdle: () => true,
            isActive: () => true, setWeaponTrailEnabled() {}, getIdleAnimation: () => idle,
            idleAnim: idle, actualAnim: idle, oreMiningAnim: clips.find(c => c.name === 'OreMining'),
        })
        const hand = name => entries.skeletons[0].bones.find(b => b.name === name).getTransformNode()
        const left = hand('Hand.L'), right = hand('Hand.R')
        const grip = () => core.Vector3.Distance(left.computeWorldMatrix(true).getTranslation(), right.computeWorldMatrix(true).getTranslation())
        idle.start(true)
        const duration = gathering.GATHERING_STRIKE_DURATION_MS
        const step = duration / 30
        for (let i = 0; i <= 91; i++) {
            if (npc) model.stopAnimation()
            else {
                if (i % 30 === 0) {
                    if (i > 0) actor.finishGathering({gt, g: 0, q: 0})
                    actor.startGathering({gt, dur: duration, x: 11, z: 5})
                }
                actor.onFrame(step / 1000, i * step, true)
            }
            scene._animate(step)
            model.advanceAnimationBlend(step / 1000)
            if (i % 30 === 1) assert.equal(impacts.length, Math.floor(i / 30))
            if (i < 5) continue // initial blend from standing
            assert.ok(grip() < 0.6, body + ' lost grip at ' + i)
            const height = right.getWorldMatrix().getTranslation().y
            if (i % 30 === 0) assert.ok(height < 2.5)
            if (i % 30 === 18) assert.ok(height > 5.8)
        }
        assert.ok(impacts.every(([sound, pos]) => sound === gt && pos === actor.pos))
        actor.stopGathering()
        model.parent.storyPose = undefined
        model.stopAnimation()
        model.advanceAnimationBlend(0.3)
        scene._animate(duration)
        assert.equal(impacts.length, 3)
        assert.equal(model.actualAnim, idle)
        assert.ok(grip() > 1.5)
    }
})

test('a hit preserves swing, walk and cast timing, foot placement and held poses', async t => {
    const core = await import('@babylonjs/core/index.js')
    await import('@babylonjs/loaders/glTF/index.js')
    const engine = new core.NullEngine()
    t.after(() => engine.dispose())
    let now = 1000
    t.mock.method(performance, 'now', () => now)
    const {HumanHitReaction} = loadTsWithStubs('src/babylon/character/humanHitReaction.ts', {'@babylonjs/core': core})
    const motions = [['', 'Idle'], ['', 'CombatIdleTwoHanded'], ['', 'GreatAxeAttack'], ['_lod2', 'Walk'], ['_lod3', 'SPELL_CASTING_WAND_1']]
    for (const body of ['male', 'female']) for (const [lod, motion] of motions) {
        const scene = new core.Scene(engine)
        scene.activeCamera = new core.FreeCamera('camera', new core.Vector3(0, 0, -5), scene)
        scene.useConstantAnimationDeltaTime = true
        const file = `human_${body}${lod}.glb`
        const data = readFileSync(join(__dirname, '../public/models/human', file)).toString('base64')
        const container = await core.SceneLoader.LoadAssetContainerAsync('', 'data:;base64,' + data, scene, undefined, '.glb')
        const entries = container.instantiateModelsToScene()
        const rig = entries.skeletons[0]
        const group = entries.animationGroups[0]
        const reaction = new HumanHitReaction(rig, {
            actualAnim: group, idleAnim: motion === 'Idle' ? group : undefined,
            combatIdleTwoHandedAnim: motion === 'CombatIdleTwoHanded' ? group : undefined,
        })
        const {startFrame, endFrame} = getHumanAnimationRange(motion)
        group.start(true, 1, startFrame, endFrame)
        scene.render()
        const frame = group.getCurrentFrame()
        const joint = name => rig.bones.find(b => b.name === name).getTransformNode()
        const matrix = name => joint(name).computeWorldMatrix(true)
        const pose = () => ({
            head: matrix('Head').getTranslation(), hips: matrix('Body').getTranslation(),
            feet: ['Foot.L', 'Foot.R'].map(name => matrix(name).getTranslation()),
            neck: joint('Head').rotationQuaternion.clone(), elbow: joint('Arml.L').rotationQuaternion.clone(),
            grip: matrix('Hand.L').multiply(matrix('Hand.R').clone().invert()).getTranslation(),
        })
        let visible
        scene.onBeforeRenderObservable.add(() => { visible = pose() })
        const source = new core.Vector3(5, 0, 0)
        reaction.play(source)
        now += 65
        scene.render()
        assert.ok(group.isPlaying && group.getCurrentFrame() > frame, file)
        const base = pose()
        assert.ok(visible.head.x < base.head.x - 0.1, file)
        group.pause()
        const peak = visible.head
        reaction.play(source)
        for (const dt of [0, 65, 80, 110, 200]) {
            now += dt
            scene.render()
            visible.feet.forEach((foot, i) => assert.ok(core.Vector3.Distance(foot, base.feet[i]) < 0.0001, file + ' ' + motion))
            if (!dt) assert.ok(core.Vector3.Distance(visible.head, peak) < 0.0001, file)
            if (motion === 'CombatIdleTwoHanded' || motion === 'GreatAxeAttack') {
                assert.ok(core.Vector3.Distance(visible.grip, base.grip) < 0.0001, file + ' grip')
            }
            if (motion === 'Idle' && dt === 80) {
                assert.ok(visible.hips.y < base.hips.y - 0.1, file + ' hips drop')
                assert.ok(Math.abs(core.Quaternion.Dot(visible.neck, base.neck)) < 0.99, file + ' chin tucks')
                assert.ok(Math.abs(core.Quaternion.Dot(visible.elbow, base.elbow)) < 0.95, file + ' elbow flexes')
            }
            assert.deepEqual(pose(), base, file)
        }
        assert.deepEqual(visible, base, file)
        assert.equal(group.isPlaying, false)
        scene.dispose()
    }
})

test('human attacks preserve timing, elbow extension, shield transitions, two-handed grip and foot contact', async t => {
    const core = await import('@babylonjs/core/index.js')
    await import('@babylonjs/loaders/glTF/index.js')
    const engine = new core.NullEngine()
    t.after(() => engine.dispose())
    for (const body of ['male', 'female']) for (const lod of ['', '_lod2', '_lod3']) {
        const scene = new core.Scene(engine)
        const file = `human_${body}${lod}.glb`
        const data = readFileSync(join(__dirname, '../public/models/human', file)).toString('base64')
        const container = await core.SceneLoader.LoadAssetContainerAsync('', 'data:;base64,' + data, scene, undefined, '.glb')
        const entries = container.instantiateModelsToScene()
        const joint = name => entries.skeletons[0].bones.find(b => b.name === name).getTransformNode()
        const right = joint('Hand.R'), left = joint('Hand.L'), foot = joint('Foot.R')
        const shoulder = joint('Arm.R'), elbow = joint('Arml.R')
        const tip = new core.Vector3(0.17, 3, 0.03)
        const group = entries.animationGroups[0]
        group.start(true)
        group.pause()
        const shieldArm = [joint('Arm.L'), joint('Arml.L'), left]
        const guard = getHumanAnimationRange('CombatIdle').startFrame
        const cast = getHumanAnimationRange('SPELL_CASTING_WAND_1')
        const release = getHumanAnimationRange('SPELL_RELEASE_WAND_1')
        // Compare local joint rotations so the torso can move independently of the guard.
        function checkShieldTransition(from, to) {
            group.goToFrame(from)
            const pose = shieldArm.map(node => node.rotationQuaternion.clone())
            group.goToFrame(to)
            shieldArm.forEach((node, i) => {
                const dot = core.Quaternion.Dot(node.rotationQuaternion, pose[i])
                assert.ok(Math.abs(dot) > 0.9999, `${file} ${node.name} shield transition ${from} -> ${to}`)
            })
        }
        for (const name of ['Slash', 'Jab', 'LeftSlash', 'RightSlash', 'HighJab', 'Slash2']) {
            const {startFrame, endFrame} = getHumanAnimationRange(name)
            checkShieldTransition(guard, startFrame)
            checkShieldTransition(endFrame, guard)
        }
        checkShieldTransition(guard, cast.startFrame)
        checkShieldTransition(cast.endFrame, release.startFrame)
        checkShieldTransition(release.endFrame, guard)
        for (const [name, strike] of Object.entries(strikeKeys)) {
            const {startFrame, endFrame} = getHumanAnimationRange(name)
            const travel = []
            let previous, extension = 0
            for (let key = 0; key <= 30; key++) {
                group.goToFrame(startFrame + key * 60 / 24)
                const hand = right.computeWorldMatrix(true)
                const point = core.Vector3.TransformCoordinates(tip, hand)
                if (previous) travel.push(core.Vector3.Distance(point, previous))
                previous = point
                if (key >= strike && key <= strike + 3) {
                    const pivot = elbow.getAbsolutePosition()
                    const upper = pivot.subtract(shoulder.getAbsolutePosition()).normalize()
                    const lower = hand.getTranslation().subtract(pivot).normalize()
                    extension = Math.max(extension, core.Vector3.Dot(upper, lower))
                }
            }
            const label = `${file} ${name}`
            const peak = Math.max(...travel)
            // All nine swings have at least twelve keys of wind-up before the strike.
            const windUp = travel.slice(0, 12).reduce((sum, distance) => sum + distance, 0) / 12
            assert.equal(endFrame - startFrame, 75, label + ' duration')
            assert.equal(travel.indexOf(peak) + 1, strike, label + ' peak speed')
            assert.ok(peak > 3 * windUp, label + ' strike accelerates out of the wind-up')
            assert.ok(extension > Math.cos(15 * Math.PI / 180), label + ' elbow opens past 165 degrees')
        }
        for (const name of ['CombatIdleTwoHanded', 'GreatAxeAttack', 'TwoHandedSwordAttack', 'TwoHandedSwordAttack2']) {
            const {startFrame, endFrame} = getHumanAnimationRange(name)
            group.goToFrame(startFrame)
            const plant = foot.computeWorldMatrix(true).clone()
            // Sample between authored keys too. The grip runs along the right hand's local Y axis.
            for (let frame = startFrame; frame <= endFrame; frame++) {
                group.goToFrame(frame)
                const inverse = right.computeWorldMatrix(true).clone().invert()
                const grip = left.computeWorldMatrix(true).multiply(inverse).getTranslation()
                const label = `${file} ${name} frame ${frame}`
                assert.ok(Math.hypot(grip.x, grip.z) < 0.05, label + ' hand stays on shaft')
                assert.ok(Math.abs(grip.y + 0.62) < 0.025, label + ' two-handed spacing')
                const current = foot.computeWorldMatrix(true)
                assert.ok(current.m.every((v, i) => Math.abs(v - plant.m[i]) < 0.025), label + ' foot')
            }
        }
        scene.dispose()
    }
})
