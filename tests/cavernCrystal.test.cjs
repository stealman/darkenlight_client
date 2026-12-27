const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const core = require('babylonjs')
const chunks = loadTsWithStubs('src/babylon/world/cavernChunks.ts')
const decoration = loadTsWithStubs('src/babylon/world/cavernDecoration.ts')
const {fitCrystal, crystalRosette, crystalPulse} = loadTsWithStubs('src/babylon/world/cavernCrystalGrowth.ts', {
    '@babylonjs/core': core, './cavernChunks': chunks, './cavernDecoration': decoration,
})
const {updateCrystalGlow} = loadTsWithStubs('src/babylon/world/cavernCrystalGlow.ts', {'@babylonjs/core': core})
const face = {x: 0, z: -1}
const wall = (z, h = 4) => chunks.prepareCavernFaces([0,0,z, 4,0,z, 4,h,z, 0,h,z], [0,1,2, 0,2,3], 0, 0)

test('each height hits the exposed rock slab even on low walls at chunk boundaries', () => {
    const origin = new core.Vector3(64, 0, 32)
    for (const h of [4, .82]) {
        let last = 0
        for (let level = 1; level <= 5; level++) {
            const {root, normal} = fitCrystal(2, 32, 0, face, [wall(32,h), wall(31.3,h)], level, origin)
            assert.ok(Math.abs(root.z - 63.3) < 1e-5)
            assert.equal(root.x, 66)
            assert.ok(normal.z < -.99)
            assert.ok(root.y > last && root.y < h)
            last = root.y
        }
    }
    assert.equal(fitCrystal(2, 32, 0, face, [], 3), undefined)
})

test('a descending ridge below its neighbour still supports all heights in order', () => {
    const ridge = chunks.prepareCavernFaces([0,.7,1, 4,.7,1, 4,.1,3, 0,.1,3], [0,1,2, 0,2,3], 0, 0)
    let previous = 0
    for (let h = 1; h <= 5; h++) {
        const {root, normal} = fitCrystal(2, 2, 1, face, [ridge], h)
        assert.ok(root.y > previous && root.y < 1)
        assert.ok(normal.y > .7)
        previous = root.y
    }
})

test('blades follow the local relief with stable, tile-specific satellites', () => {
    const slab = wall(31.3)
    slab.positions[0] = slab.positions[9] = 2.01
    const mount = fitCrystal(2, 32, 0, face, [slab, wall(31.6)], 3)
    const group = x => crystalRosette(mount, 5, x, 32, 2)
    const blades = group(2)
    assert.ok(blades.length > 11)
    assert.ok(blades.some(b => b.matrix.getTranslation().z < 31.5))
    assert.ok(blades.some(b => b.matrix.getTranslation().z > 31.5))
    assert.ok(blades.slice(11).every(b => b.emission < 1))
    assert.deepEqual(group(2).map(b => b.matrix.m), blades.map(b => b.matrix.m))
    assert.notDeepEqual(group(3)[0].matrix.m, blades[0].matrix.m)
})

test('floor and wall-base rosettes sit on the ledge, grow upward and avoid gaps at the centre', () => {
    const shelf = x => chunks.prepareCavernFaces([x,0,0, 4,0,0, 4,0,4, x,0,4], [0,1,2, 0,2,3], 0, 0)
    const origin = new core.Vector3(64, 0, 32)
    for (const placement of ['floor', 'wallBase']) {
        const direction = placement === 'floor' ? {x: 0, z: 0} : face
        const mount = fitCrystal(2, 2, 0, direction, [wall(1.45), shelf(0)], 3, origin, placement)
        assert.equal(mount.root.y, 0)
        assert.equal(mount.root.x, 66)
        assert.ok(Math.abs(mount.root.z - (placement === 'floor' ? 34 : 33.35)) < .001)
        const group = crystalRosette(mount, 5, 66, 34, 2, placement, direction)
        assert.ok(group.length > 11)
        assert.ok(group.every(b => b.matrix.m[5] > 0 && b.matrix.determinant() > 0))
        if (placement === 'wallBase') assert.ok(group[0].matrix.m[6] < 0)
    }
    const ledge = fitCrystal(2, 2, 0, {x: 0, z: 0}, [shelf(2.1)], 3, origin, 'floor')
    assert.ok(ledge.root.x > 66.1 && ledge.root.x < 66.5)
    assert.deepEqual(ledge.sample(0, 0).root, ledge.root)
})

test('ground clusters have one independently elevated light and only floor mode blocks movement', () => {
    const terrain = loadTsWithStubs('../../server/darkenlight_server/src/world/cavernTerrain.ts')
    const crystal = loadTsWithStubs('../../server/darkenlight_server/src/world/statics/cavernCrystal.ts', {'../cavernTerrain': terrain})
    const map = [[{type: 53}, {type: 54}]]
    const lights = []
    const {CavernCrystal} = loadTsWithStubs('src/babylon/world/statics/objects/cavernCrystal.ts', {
        '@babylonjs/core': core, '@game/world/statics/cavernCrystal': crystal,
        '@/babylon/scene/lights': {Lights: {registerStaticLight: (_, pos, profile) => {
            lights.push(pos.y)
            assert.equal(profile.pulse, submittedPulse)
        }}},
        '@/babylon/scene/lighting/lightConfig': {getStaticLightIntensityLevelFactor: () => 1, getStaticLightRangeLevelFactor: () => 1},
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => map}},
        '@/data/myPlayer': {MyPlayer: {worldId: 2}}, '../../cavernCrystalGrowth': {crystalRosette, crystalPulse},
        './baseStaticObject': loadTsWithStubs('src/babylon/world/statics/objects/baseStaticObject.ts', {
            '@babylonjs/core': core, '@/babylon/world/worldRenderer': {},
            '@/babylon/world/statics/staticsCodebook': {StaticObjectsCodebook: new Map([
                [crystal.CAVERN_CRYSTAL_STATIC_ID, {sizeX: 1, sizeZ: 1, collisionTolerance: 0}],
            ])},
        }),
    })
    let submittedPulse
    for (const placement of ['floor', 'wallBase', 'wall']) {
        for (const height of [0, 4.5]) {
            const obj = new CavernCrystal(new core.Vector3(0, 0, placement === 'floor' ? 0 : 1),
                {crystalPlacement: placement, crystalLightHeight: height})
            assert.equal(obj.isObjectInCollision(0, obj.position.z, .5), placement === 'floor')
            assert.equal(obj.isObjectInCollision(1, obj.position.z, .5), false)
            obj.submit({add(_, __, pulse) { submittedPulse = pulse }}, {surfaceRevision: 1, crystalMount: () => ({
                floor: 12, root: new core.Vector3(0, 13, 0),
                normal: placement === 'wall' ? new core.Vector3(0, 0, -1) : core.Vector3.Up(),
            })})
            assert.deepEqual(submittedPulse, crystalPulse(0, obj.position.z, 2))
        }
    }
    assert.deepEqual(lights, [15, 16.5, 15, 16.5, 13.25, 16.5])
})

test('wall glow lights rock above the mount and clears without changing geometry', t => {
    const engine = new core.NullEngine()
    t.after(() => engine.dispose())
    const scene = new core.Scene(engine)
    const mesh = new core.Mesh('rock', scene)
    const positions = new Float32Array([0,0,0, 0,1,0, 0,4,0, 0,1,1])
    mesh.setVerticesData('position', positions)
    const origin = new core.Vector3(32,0,64)
    const glow = {root: origin, normal: new core.Vector3(0,0,-1), color: core.Color3.Blue(), strength: 1, radius: 2}
    updateCrystalGlow(mesh, positions, origin, [glow])
    const values = mesh.getVerticesData('color')
    assert.ok(values[6] > 0 && values[6] < values[2])
    assert.equal(values[10], 0)
    assert.equal(values[14], 0)
    updateCrystalGlow(mesh, positions, origin, [])
    assert.ok(mesh.getVerticesData('color').every(v => v === 0))
    assert.deepEqual(mesh.getVerticesData('position'), positions)
})

test('pulse timing survives remounts and varies between neighbouring clusters', () => {
    const pulse = crystalPulse(264, 72, 2)
    assert.deepEqual(pulse, crystalPulse(264, 72, 2))
    assert.notEqual(pulse.phase, crystalPulse(265, 72, 2).phase)
    assert.notEqual(pulse.speed, crystalPulse(264, 73, 2).speed)
    assert.ok(pulse.amplitude > 0 && pulse.amplitude <= .1)
    const period = 2 * Math.PI / pulse.speed
    assert.ok(period >= 2.2 && period <= 3.2)
})

test('all rosette sizes use one shared batch, one glow per cluster and no stale blades', async t => {
    const babylon = await import('@babylonjs/core/index.js')
    const {PBRCustomMaterial} = await import('@babylonjs/materials/custom/pbrCustomMaterial.js')
    const deps = {
        '@/babylon/scene/lights': {Lights: {staticLightFlickerTime: 1.5}},
        '@/settings/settings': {Settings: {isDetalLevelHigh: () => true}},
        '@babylonjs/core': babylon, '@babylonjs/materials': {PBRCustomMaterial}, './cavernDecoration': decoration,
        './cavernBiomes': loadTsWithStubs('src/babylon/world/cavernBiomes.ts'),
        './worldInstanceBuffers': loadTsWithStubs('src/babylon/world/worldInstanceBuffers.ts', {'@babylonjs/core': babylon}),
        './terrainNoiseShader': loadTsWithStubs('src/babylon/world/terrainNoiseShader.ts'),
    }
    deps['./rockyCavern'] = loadTsWithStubs('src/babylon/world/rockyCavern.ts', deps)
    const {CavernCrystalBatch} = loadTsWithStubs('src/babylon/world/cavernCrystalBatch.ts', deps)
    const engine = new babylon.NullEngine()
    t.after(() => engine.dispose())
    const scene = new babylon.Scene(engine)
    const batch = new CavernCrystalBatch(new babylon.TransformNode('parent', scene))
    const mount = {root: core.Vector3.Zero(), normal: new core.Vector3(0,0,-1)}
    for (const [i, count] of [1,2,4,7,11].entries()) {
        const blades = crystalRosette(mount, i + 1, 4, 8, 2)
        assert.equal(blades.length, count)
        assert.ok(blades.every(b => b.matrix.determinant() > 0))
        batch.add(blades, {color: i === 0 ? core.Color3.Red() : core.Color3.Blue()}, crystalPulse(i, 8, 2))
    }
    batch.flush({setCrystalGlow: sources => assert.equal(sources.length, 5)})
    assert.equal(scene.meshes.length, 1)
    const [mesh] = scene.meshes
    assert.equal(mesh.thinInstanceCount, 25)
    assert.deepEqual([...mesh.getVertexBuffer('crystalTint').getData().slice(0,8)], [1,0,0,1,0,0,1,1])
    const surface = mesh.getVertexBuffer('cavernSurface').getData()
    const pair = crystalPulse(1, 8, 2)
    for (const offset of [4, 8]) {
        assert.equal(surface[offset], Math.fround(pair.phase))
        assert.equal(surface[offset + 3], Math.fround(pair.speed))
    }
    batch.flush({setCrystalGlow: sources => assert.equal(sources.length, 0)})
    assert.equal(mesh.isEnabled(), false)
    batch.add(crystalRosette(mount, 1, 2, 3, 4), {color: core.Color3.White()}, crystalPulse(2, 3, 4))
    batch.flush()
    assert.equal(mesh.thinInstanceCount, 1)
    assert.equal(mesh.isEnabled(), true)
})
