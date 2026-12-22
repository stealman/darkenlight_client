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
                assert.ok(Math.hypot(grip.x, grip.z) < 0.075 && grip.y < -0.35 && grip.y > -0.6, label + ' grip')
                const current = foot.computeWorldMatrix(true)
                assert.ok(current.m.every((v, i) => Math.abs(v - plant.m[i]) < 0.025), label + ' foot')
            }
        }
        scene.dispose()
    }
})
