const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

function fixture(t) {
    let time = 0
    let mouthX = 0.5
    let targetX = 2
    let mouthPitch = 0.2
    t.mock.method(performance, 'now', () => time)
    const observers = new Set()
    const events = []
    const scene = {onBeforeRenderObservable: {
        add(callback) { observers.add(callback); return callback },
        remove(callback) { observers.delete(callback) },
    }}
    class Vector3 {
        constructor(x, y, z) { Object.assign(this, {x, y, z}) }
        static Zero() { return new Vector3(0, 0, 0) }
    }
    class VenomSpitEffect {
        launch(origin, target, duration) { events.push(['launch', origin.x, target.x, duration]) }
        finish(target) { events.push(['impact', target.x]) }
        dispose() { events.push(['dispose']) }
    }
    class FireBreathEffect extends VenomSpitEffect {
        charge(origin) { events.push(['charge', origin.x]) }
        emit(progress, origin, target, direction) { events.push(['emit', progress, origin.x, target.x, direction.y]) }
        finish() { events.push(['finish']) }
    }
    class BatLightningEffect extends FireBreathEffect {
        constructor(_scene, groundHeight) {
            super()
            this.groundHeight = groundHeight
        }
        updateTail(elapsed) {
            events.push(['tail', elapsed, this.groundHeight?.(2, 0)])
            return elapsed < 650
        }
    }
    const {MonsterAttackEffect, clearMonsterAttackEffects} = loadTsWithStubs('src/babylon/gfx/monsterAttackEffect.ts', {
        '@babylonjs/core': {Vector3}, './venomSpitEffect': {VenomSpitEffect}, './fireBreathEffect': {FireBreathEffect},
        './batLightningEffect': {BatLightningEffect},
        '@game/game/mechanics/constants': loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts'),
    })
    const play = (kind, visible = () => true, onLaunch, onImpact) => new MonsterAttackEffect(scene, kind, 800, {
        visible, onLaunch, onImpact, groundHeight: () => 0.25, target: point => {point.x = targetX},
        mouth: (_target, point, direction) => {
            point.x = mouthX
            direction.y = mouthPitch
        },
    })
    const frame = value => {
        time = value
        observers.forEach(callback => callback())
    }
    const move = (mouth, target, pitch) => {
        mouthX = mouth
        targetX = target
        mouthPitch = pitch
    }
    return {play, frame, move, events, observers, clear: () => clearMonsterAttackEffects(scene)}
}

test('fire cues sound at release and follows the mouth and target during emission', t => {
    const {play, frame, move, events, observers} = fixture(t)
    play('fireBreath', undefined, origin => events.push(['sound', origin.x]))
    frame(247)
    assert.deepEqual(events, [['charge', 0.5]])
    frame(248)
    move(0.7, 1.8, 0.4)
    frame(384)
    frame(520)
    frame(550)
    frame(1250)
    assert.deepEqual(events, [
        ['charge', 0.5], ['launch', 0.5, 2, 272], ['sound', 0.5], ['emit', 0.5, 0.7, 1.8, 0.4], ['finish'], ['dispose'],
    ])
    assert.equal(observers.size, 0)
})

test('interrupting a launched breath stops emission and leaves the particles to fade', t => {
    const {play, frame, events} = fixture(t)
    const fire = play('fireBreath')
    frame(300)
    fire.interrupt()
    frame(600)
    frame(1250)
    assert.deepEqual(events, [['launch', 0.5, 2, 220], ['finish'], ['dispose']])
})

test('lightning cues sound at release and disposes when landed sparks fade', t => {
    const {play, frame, events, observers} = fixture(t)
    play('batLightning', undefined, origin => events.push(['sound', origin.x]), target => events.push(['hit sound', target.x]))
    frame(339)
    assert.deepEqual(events, [['charge', 0.5]])
    frame(340)
    frame(520)
    frame(890)
    frame(990)
    assert.deepEqual(events, [
        ['charge', 0.5], ['launch', 0.5, 2, 180], ['sound', 0.5], ['finish'], ['hit sound', 2],
        ['tail', 550, 0.25], ['tail', 650, 0.25], ['dispose'],
    ])
    assert.equal(observers.size, 0)
})

function loadBatLightning(core) {
    const glow = loadTsWithStubs('src/babylon/gfx/spellGlowLayer.ts', {'@babylonjs/core': core})
    const ribbons = loadTsWithStubs('src/babylon/gfx/lightningRibbons.ts', {'@babylonjs/core': core, './spellGlowLayer': glow})
    const lighting = loadTsWithStubs('src/babylon/scene/lighting/impactLighting.ts', {'@babylonjs/core': core})
    const dependencies = {'@babylonjs/core': core, './lightningRibbons': ribbons, './spellGlowLayer': glow,
        '@/babylon/scene/lighting/impactLighting': lighting}
    const lightningImpact = loadTsWithStubs('src/babylon/gfx/lightningImpact.ts', dependencies, ['./lightningGroundSparks', './lightningScorchMarks'])
    const {BatLightningEffect} = loadTsWithStubs('src/babylon/gfx/batLightningEffect.ts', {
        ...dependencies, './lightningImpact': lightningImpact,
    })
    return {BatLightningEffect, glow, lighting}
}

test('lightning impact sparks continue after the discharge without ground sparks', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {BatLightningEffect, glow} = loadBatLightning(core)
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    scene.activeCamera = new core.FreeCamera('camera', new core.Vector3(2, 2, 5), scene)
    scene.activeCamera.getViewMatrix()
    glow.configureSpellGlowLayer(scene, true)
    const effect = new BatLightningEffect(scene)
    const origin = new core.Vector3(0, 0.6, 0)
    const target = new core.Vector3(1, 0.5, 0)
    try {
        effect.launch(origin, target, 180)
        effect.emit(0.5, origin, target)
        effect.finish(target)
        const mesh = scene.getMeshByName('batLightning')
        const [layer] = scene.effectLayers
        assert.ok(layer._mainTexture.renderList.includes(mesh) && layer._useMeshMaterial(mesh))
        assert.equal(mesh.isEnabled(), true)
        assert.equal(effect.updateTail(205), true)
        assert.ok(mesh.getVerticesData(core.VertexBuffer.ColorKind).some((value, i) => i % 4 === 3 && value > 0))
        assert.equal(effect.updateTail(370), false)
    } finally {
        effect.dispose()
        scene.dispose()
        engine.dispose()
    }
})

test('bat lightning flashes and sends glowing arcs around the target even when the impact frame is skipped', async t => {
    const core = await import('@babylonjs/core/index.js')
    const {BatLightningEffect, glow, lighting} = loadBatLightning(core)
    const {MonsterAttackEffect} = loadTsWithStubs('src/babylon/gfx/monsterAttackEffect.ts', {
        '@babylonjs/core': core, './batLightningEffect': {BatLightningEffect},
        '@game/game/mechanics/constants': loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts'),
    })
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    scene.activeCamera = new core.FreeCamera('camera', new core.Vector3(2, 2, 5), scene)
    scene.activeCamera.getViewMatrix()
    glow.configureSpellGlowLayer(scene, true)
    const receiver = new core.PBRMaterial('impact receiver', scene)
    lighting.addImpactLighting(receiver)
    const plugin = receiver.pluginManager.getPlugin('ImpactLighting')
    const lightStrength = () => {
        let strength = 0
        plugin.hardBindForSubMesh({updateFloat4: (_name, _x, _y, _z, power) => { strength = Math.max(strength, power) }})
        return strength
    }
    const target = new core.Vector3(1.7, 0.9, 0.3)
    let time = 0
    t.mock.method(performance, 'now', () => time)
    const frame = value => {
        time = value
        scene.onBeforeRenderObservable.notifyObservers(scene)
    }
    try {
        new MonsterAttackEffect(scene, 'batLightning', 800, {
            target: point => point.copyFrom(target),
            mouth: (_target, point, direction) => {
                point.set(0, 0.7, 0)
                direction.set(1, 0, 0)
            },
            groundHeight: (x, z) => x + z > 1.8 ? 0.1 : 0,
        })
        frame(320)
        const [layer] = scene.effectLayers
        const inGlow = mesh => layer._mainTexture.renderList.includes(mesh) && layer._useMeshMaterial(mesh)
        const bolt = scene.getMeshByName('batLightning')
        assert.ok(inGlow(bolt))
        const joined = bolt.getVerticesData(core.VertexBuffer.ColorKind)
        assert.ok(joined.some((value, i) => i % 4 === 3 && value > 0.15))
        assert.ok(joined.every((value, i) => i % 4 !== 3 || value === 0 || joined[i - 3] === 1), 'charge draws only the linked arcs')
        frame(340)
        assert.equal(lightStrength(), 0)
        frame(520)
        assert.ok(lightStrength() > 1)
        const arcs = scene.getMeshByName('lightningDischarge')
        const marks = scene.getMeshByName('lightningGroundEmbers')
        assert.ok(inGlow(arcs) && inGlow(scene.getMeshByName('lightningImpactFlash')))
        const positions = marks.getVerticesData(core.VertexBuffer.PositionKind)
        const landings = Array.from({length: 8}, (_, i) => core.Vector3.FromArray(positions, (i * 9 + 4) * 3))
        for (const axis of ['x', 'z']) {
            assert.ok(landings.some(end => end[axis] < target[axis] - 0.2))
            assert.ok(landings.some(end => end[axis] > target[axis] + 0.2))
        }
        assert.ok(landings.every(end => Math.abs(end.y - (end.x + end.z > 1.8 ? 0.124 : 0.024)) < 0.00001))
        frame(765)
        assert.equal(lightStrength(), 0)
        assert.ok(arcs.getVerticesData(core.VertexBuffer.ColorKind).some((value, i) => i % 4 === 3 && value > 0.2))
        frame(1790)
        assert.ok(arcs.isDisposed() && marks.isDisposed())
        assert.equal(layer.isEnabled, false)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('frost bite only shatters on contact and freezes the sampled ground until its tail ends', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {FrostBiteEffect} = loadTsWithStubs('src/babylon/gfx/frostBiteEffect.ts', {
        '@babylonjs/core': core,
        '@/babylon/scene/lighting/impactLighting': loadTsWithStubs('src/babylon/scene/lighting/impactLighting.ts', {'@babylonjs/core': core}),
        './elementalWeaponWisps': {ElementalWeaponWisps: class {update() {} dispose() {}}},
    }, ['./elementalWeaponParticles', './elementalGroundImpact'])
    const origin = new core.Vector3(0, .4, 0), target = new core.Vector3(1, .9, 0)
    try {
        for (const interrupted of [true, false]) {
            const effect = new FrostBiteEffect(scene, () => .1)
            effect.charge(origin, .5, core.Vector3.Right())
            effect.launch(origin, target)
            effect.emit(.75, origin, target)
            effect.finish(target, interrupted ? undefined : 180)
            const ice = scene.getMeshByName('elementalImpactGround-water')
            assert.equal(!!ice, !interrupted)
            assert.equal(scene.particleSystems.some(p => p.name === 'elementalImpact-water-shard'), !interrupted)
            if (ice) assert.ok(Math.abs(ice.getVerticesData(core.VertexBuffer.PositionKind)[1] - .125) < .001)
            assert.equal(effect.updateTail(300), !interrupted)
            assert.equal(effect.updateTail(1050), false)
            effect.dispose()
            assert.equal(scene.getMeshByName('elementalImpactGround-water'), null)
        }
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('venom releases earlier for a 30% slower flight and splashes at combat impact', t => {
    const {play, frame, events, observers, clear} = fixture(t)
    const venom = play('venomSpit')
    const impact = 520
    const launch = impact - 120 / 0.7
    frame(launch - 1)
    assert.deepEqual(events, [])
    frame(launch)
    assert.deepEqual(events, [['launch', 0.5, 2, impact - launch]])
    venom.interrupt()
    frame(impact - 1)
    assert.equal(events.length, 1)
    frame(impact)
    assert.deepEqual(events.at(-1), ['impact', 2])
    play('fireBreath', () => false, () => events.push(['sound']))
    play('fireBreath', undefined, () => events.push(['sound'])).interrupt()
    frame(800)
    assert.deepEqual(events, [['launch', 0.5, 2, impact - launch], ['impact', 2]])
    clear()
    assert.equal(observers.size, 0)
    assert.deepEqual(events.at(-1), ['dispose'])
})
