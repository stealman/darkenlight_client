const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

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
