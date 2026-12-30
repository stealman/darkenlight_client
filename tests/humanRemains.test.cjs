const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('winter bone variants keep the original meshes and add separate snow surfaces', async () => {
    const camp = loadTsWithStubs('../../server/darkenlight_server/src/world/statics/primitiveCamp.ts')
    const deps = {
        '@babylonjs/core': await import('@babylonjs/core'),
        '@game/world/statics/primitiveCamp': camp,
        './campProps.json': {default: require('../src/babylon/world/statics/campProps.json')},
    }
    const {buildPrimitiveCampGeometry: build} = loadTsWithStubs(
        'src/babylon/world/statics/primitiveCampGeometry.ts', deps, ['./campProps'])
    const {animalSkull, ribs, longBone, jawbone, boneFragments} = camp.PrimitiveCamp
    for (const id of [animalSkull, ribs, longBone, jawbone, boneFragments]) {
        const dry = build(id, 0, 9, false)
        const snow = build(id, 1, 9, false)
        const low = build(id, 1, 4, false)
        assert.ok(low.data.indices.length > dry.data.indices.length && low.data.indices.length < snow.data.indices.length)
        assert.deepEqual(snow.data.positions.slice(0, dry.data.positions.length), dry.data.positions)
        assert.ok(snow.data.normals.every(Number.isFinite))
        assert.equal(snow.parts.length * 3, snow.data.positions.length)
        assert.ok(snow.parts.slice(dry.parts.length).every(part => part === 1))
    }
})

test('cave bones follow terrain, preserving ice patches and leaving equipment and outdoor bones clean', () => {
    const terrain = loadTsWithStubs('../../server/darkenlight_server/src/world/cavernTerrain.ts')
    const blockMap = terrain.cavernTerrainRows.map(row => [{type: row.floor.id}])
    blockMap.push([{type: terrain.CAVERN_WATER}])
    const lights = {indoor: true}
    const area = {worldId: 2, index: {getAt: () => ({}), inherited: () => 'dark-cavern'}}
    const {TerrainManager: manager} = loadTsWithStubs('src/babylon/world/terrainManager.ts', {
        '@game/world/cavernTerrain': terrain,
        '@/data/worldDataManager': {WorldDataManager: {worldDataMap: new Map([[2, {blockMap}]])}},
        '@/data/worldAreaManager': {WorldAreaManager: area},
        '@/data/myPlayer': {MyPlayer: {worldId: 2}},
        '@/babylon/scene/lights': {Lights: lights},
    })
    const profiles = () => blockMap.map((_, x) => manager.decorationWeatherAt(x, 0))
    assert.deepEqual(profiles(), [-1, -2, 1, -3, 0])
    assert.deepEqual(blockMap.map((_, x) => manager.decorationFrostAt(x, 0)), [0, 0, 1, 0, 0])
    area.index.inherited = () => 'ice-cavern'
    assert.equal(manager.decorationWeatherAt(0, 0), .5)
    assert.equal(manager.decorationFrostAt(0, 0), .5)
    area.worldId = 1
    assert.equal(manager.decorationWeatherAt(0, 0), -1)
    lights.indoor = false
    assert.deepEqual(profiles(), [0, 0, 0, 0, 0])
})

test('human remains share one GLB and only draw submitted copies at ground level', async t => {
    const core = await import('@babylonjs/core/index.js')
    await import('@babylonjs/loaders/glTF/index.js')
    const engine = new core.NullEngine()
    t.after(() => engine.dispose())
    const scene = new core.Scene(engine)
    const parent = new core.TransformNode('world', scene)
    const {humanRemains} = loadTsWithStubs('../../server/darkenlight_server/src/world/statics/humanRemains.ts')
    const codebook = new Map(Array.from(humanRemains.keys(), id => [id, {sizeX: 1, sizeZ: 1, blocking: false}]))
    core.DracoCompression.DefaultNumWorkers = 0
    core.DracoCompression.Configuration = {decoder: {fallbackUrl: 'local', jsModule: require('draco3dgltf').createDecoderModule}}
    const deps = {
        '@babylonjs/core': {...core, SceneLoader: {
            LoadAssetContainerAsync: (_, url, scene) => core.SceneLoader.LoadAssetContainerAsync('',
                new Uint8Array(readFileSync(join(__dirname, '../public', url))), scene, undefined, '.glb'),
        }},
        '@game/world/statics/humanRemains': {humanRemains},
        '@/babylon/modelAssetUrl': {modelAssetUrl: path => path},
        '@/babylon/scene/lights': {Lights: {indoor: true, registerSharedLightMesh() {}, addShadowCaster() {}}},
        '@/babylon/world/statics/staticsCodebook': {StaticObjectsCodebook: codebook},
        '../../terrainManager': {TerrainManager: {sampleIndoorSurface: () => undefined, decorationWeatherAt: x =>
            deps['@/babylon/scene/lights'].Lights.indoor ? (x === 7 ? 1 : -2) : 0}},
        '../primitiveCampBatches': {campYaw: facing => facing === '+X' ? Math.PI / 2 : 0},
    }
    const world = 'src/babylon/world/'
    deps['../primitiveCampGround'] = deps['./statics/primitiveCampGround'] = loadTsWithStubs(world + 'statics/primitiveCampGround.ts', {
        '@game/world/statics/primitiveCamp': loadTsWithStubs('../../server/darkenlight_server/src/world/statics/primitiveCamp.ts'),
    })
    deps['@/babylon/world/terrainManager'] = deps['../../terrainManager']
    deps['../../decorationFrost'] = loadTsWithStubs(world + 'decorationFrost.ts', deps)
    deps['@/babylon/world/worldInstanceBuffers'] = loadTsWithStubs(world + 'worldInstanceBuffers.ts', deps)
    deps['../../worldRenderer'] = deps['@/babylon/world/worldRenderer'] = loadTsWithStubs(world + 'worldRenderer.ts', deps)
    deps['./baseStaticObject'] = loadTsWithStubs(world + 'statics/objects/baseStaticObject.ts', deps)
    const {RemainsBatches, HumanRemains} = loadTsWithStubs(world + 'statics/objects/humanRemains.ts', deps)
    const batches = new RemainsBatches(parent)
    assert.equal(batches.load(), batches.load())
    await batches.load()
    assert.equal(scene.meshes.length, 6)
    assert.equal(new Set(scene.meshes.map(m => m.material)).size, 1)
    for (const [type, {variant}] of humanRemains) {
        const prefab = batches.prefabs.get(type)
        assert.equal(prefab.mesh.name, 'Remains_' + variant)
        assert.ok(prefab.mesh.material.albedoTexture)
        assert.ok(prefab.mesh.isVerticesDataPresent('color'))
        assert.equal(prefab.mesh.isEnabled(), false)
        for (const facing of ['+Z', '+X']) {
            const object = new HumanRemains(type, new core.Vector3(facing === '+Z' ? 7 : 9, 2, 8), facing)
            assert.ok(object.prepare(batches))
            object.render()
        }
    }
    batches.flush()
    for (const {mesh, matrixBuffer} of batches.prefabs.values()) {
        assert.ok(mesh.isEnabled())
        assert.equal(mesh.thinInstanceCount, 2)
        assert.ok(mesh.material.pluginManager.getPlugin('DecorationFrost'))
        assert.deepEqual([...mesh.getVertexBuffer('uvc').getData().slice(0, 4)], [1, 0, -2, 0])
        assert.ok(Math.abs(mesh.getBoundingInfo().boundingBox.minimum.y - 2) < .001)
        assert.equal(matrixBuffer[0], 1)
        assert.ok(Math.abs(matrixBuffer[16]) < .001)
    }
    batches.clear()
    batches.flush()
    assert.ok(scene.meshes.every(mesh => !mesh.isEnabled() && !mesh.thinInstanceCount))
    deps['@/babylon/scene/lights'].Lights.indoor = false
    const renderer = deps['../../worldRenderer'].WorldRenderer
    // Snow in the center column only. A lower ledge to the east must not coat the outstretched bones.
    renderer.getSnowSurfaceHeight = x => x === 7 ? 2 : x === 8 ? 1 : undefined
    for (const [type, x, y, expected] of [[373, 7, 2, 1.968], [374, 7, 2, 1.968], [375, 7, 2, 1.968],
        [375, 9, 2, 2], [373, 7, 3, 3], [378, 7, 2, 2]]) {
        const object = new HumanRemains(type, new core.Vector3(x, y, 8))
        object.prepare(batches)
        object.render()
        assert.ok(Math.abs(batches.prefabs.get(type).matrices.at(-1).m[13] - expected) < .0001)
        const contact = batches.prefabs.get(type).uvData.at(-1)
        assert.deepEqual([contact.x, contact.y], expected < y ? [0b010010010, -.032] : [0, 0])
        assert.equal(object.renderPosition.y, y)
    }
})
