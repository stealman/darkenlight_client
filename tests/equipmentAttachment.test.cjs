const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

function loadEquipment(core, dependencies = {}) {
    const source = readFileSync(join(__dirname, '../src/babylon/item/equipManager.ts'), 'utf8')
    const compiled = ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText
    const exports = {}
    new Function('exports', 'require', compiled)(exports, name => name === '@babylonjs/core' ? core : dependencies[name] ?? {})
    return exports
}

test('only ice decorations carry frost when the same weapon batch is reordered or resized', async t => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    t.after(() => engine.dispose())
    const scene = new core.Scene(engine)
    const {EquipItemType, EquipManager} = loadEquipment(core, {
        '@/settings/settings': {Settings: {isDetailLevelMedium: () => false}},
        '@/babylon/scene/lights': {Lights: {indoor: true}},
    })
    const type = new EquipItemType({id: 560, matCols: 1, matRows: 1}, undefined, false)
    type.mesh = core.MeshBuilder.CreateBox('weapon', {}, scene)
    EquipManager.itemTypes.set(560, type)
    const {EquipmentDecorationsManager: decorations} = loadTsWithStubs('src/babylon/world/equipmentDecorationsManager.ts', {
        '@babylonjs/core': core,
        '@/babylon/item/equipManager': {EquipManager},
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => [[{totalHeight: 9}]]}},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {getFloorHeightAtTile: () => 0}},
        '@/babylon/world/terrainManager': {TerrainManager: {sampleIndoorSurface: () => 9, decorationFrostAt: x => x === 0 ? 1 : 0}},
    })
    const preview = x => decorations.setPreview({
        category: 'PALE_WEAPON', modelId: 560, materialId: 1, x: 0, z: 0,
        offset: {x, y: 0, z: 0}, rotation: {x: 0, y: 0, z: 0},
    })
    const addHeld = () => EquipManager.addThinInstance({
        type, position: core.Vector3.Zero(), matVector: core.Vector2.Zero(),
        quaternion: core.Quaternion.Identity(), scaleMatrix: core.Matrix.Identity(),
    })
    const contacts = () => {
        EquipManager.onFrame()
        return Array.from(type.mesh.getVertexBuffer('frostContact').getData().slice(0, type.count * 2))
    }
    preview(0)
    addHeld()
    assert.deepEqual(contacts(), [1, .5, 0, 0])
    preview(.3)
    assert.deepEqual(contacts(), [0, 0, 0, 0])
    for (let i = 0; i < 8; i++) addHeld()
    preview(0)
    assert.deepEqual(contacts(), [...Array(18).fill(0), 1, .5])
})

test('fixed-metal equipment uses one matrix-only batch per visible metal', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {EquipItem, EquipItemType, EquipManager} = loadEquipment(core, {
        '@/settings/settings': {Settings: {isDetailLevelMedium: () => false}},
    })
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        const data = {id: 10, resolveMaterialAtlasIndex: index => index}
        const loads = []
        const createBatch = metal => {
            const type = new EquipItemType(data, async () => {
                loads.push(metal)
                type.mesh = core.MeshBuilder.CreateBox(metal, {}, scene)
                type.mesh.setEnabled(false)
            }, false)
            return type
        }
        const steel = createBatch('steel')
        const silver = createBatch('silver')
        steel.materialBatches = new Map([[6, silver]])
        EquipManager.itemTypes.set(data.id, steel)
        const parent = {worldMatrix: core.Matrix.Identity(), rotationQuaternion: core.Quaternion.Identity()}
        const equipped = [0, 0, 6].map(index => new EquipItem(steel, index, parent, null, null, null, null))
        equipped.forEach(item => EquipManager.addThinInstance(item))
        await Promise.all(EquipManager.pendingModels.values())
        EquipManager.onFrame()

        assert.deepEqual(loads, ['steel', 'silver'])
        assert.deepEqual([steel.mesh.thinInstanceCount, silver.mesh.thinInstanceCount], [2, 1])
        assert.deepEqual([steel.uvBuffer.length, silver.uvBuffer.length], [0, 0])
        assert.equal(EquipManager.getItemType(data.id, 5), steel)

        equipped.slice(0, 2).forEach(item => EquipManager.removeThinInstance(item))
        EquipManager.onFrame()
        assert.equal(steel.mesh.isEnabled(), false)
        assert.deepEqual([...EquipManager.equippedItems.keys()], [silver])
    } finally {
        engine.dispose()
    }
})

function near(actual, expected, message) {
    assert.ok(actual.subtract(expected).length() < 0.0001,
        `${message}: ${actual.asArray()} != ${expected.asArray()}`)
}

test('monster weapon offsets follow the animated hand while preserving rest-pose placement', async () => {
    const core = await import('@babylonjs/core/index.js')
    const gltf = await import('@babylonjs/loaders/glTF/index.js')
    const source = readFileSync(join(__dirname, '../src/babylon/loadActorTemplate.ts'), 'utf8')
    const compiled = ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText
    const loader = {}
    new Function('exports', 'require', compiled)(loader, name => name === '@babylonjs/core' ? core : gltf)
    core.DracoCompression.Configuration = {decoder: {
        wasmUrl: 'local', wasmBinaryUrl: 'local',
        wasmBinary: readFileSync(join(__dirname, '../public/models/draco/draco_decoder_gltf.wasm')),
        jsModule: require('../public/models/draco/draco_decoder_gltf.js'),
    }}
    const {EquipItem} = loadEquipment(core)
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        for (const [name, scale, offsets] of [
            // Include the zero offset used by skeleton weapons.
            ['skeletons/skeleton-warrior', 0.5775, [[-0.15, -0.12, -0.03], [-0.2, -0.05, -0.03], [0, 0, 0]]],
        ]) {
            const data = readFileSync(join(__dirname, `../public/models/monsters/${name}.gltf`), 'utf8')
            const container = await loader.loadActorTemplate(`data:${data}`, scene)
            assert.equal(scene.animatables.length, 0, 'loading a template must not animate its source rig')
            const entries = container.instantiateModelsToScene(undefined, false, {doNotInstantiate: true})
            const root = entries.rootNodes[0]
            root.scaling.setAll(scale)
            root.rotation = core.Vector3.Zero()
            root.position.set(3, 2, -5)
            root.rotation.y = 0.7
            const skeleton = entries.skeletons[0]
            const mesh = root.getChildMeshes().find(mesh => mesh.skeleton === skeleton)
            const bone = skeleton.bones.find(bone => bone.id === 'Bone.008')
            const animation = entries.animationGroups[0]
            const parent = {worldMatrix: core.Matrix.Identity(), rotationQuaternion: core.Quaternion.Identity()}
            const update = () => {
                scene.incrementRenderId()
                mesh.computeWorldMatrix(true)
                skeleton.prepare()
                parent.worldMatrix.copyFrom(mesh.getWorldMatrix())
                parent.worldMatrix.decompose(undefined, parent.rotationQuaternion)
            }
            update()
            const type = {cbData: {matCols: 1, matRows: 1, resolveMaterialAtlasIndex: () => 0}}
            const makeItem = offset => new EquipItem(type, 0, parent, bone, core.Vector3.One(),
                new core.Vector3(Math.PI, 0, Math.PI), core.Vector3.FromArray(offset))
            const items = offsets.map(makeItem)
            const handWorld = () => bone.getFinalMatrix().multiply(parent.worldMatrix)
            const restWorld = handWorld()
            const localGrips = items.map(item => {
                item.onFrame()
                const origin = core.Vector3.TransformCoordinates(core.Vector3.Zero(), restWorld)
                const offset = core.Vector3.TransformNormal(item.itemPosition,
                    core.Matrix.Compose(core.Vector3.One(), parent.rotationQuaternion, core.Vector3.Zero()))
                near(item.position, origin.add(offset), `${name}: existing rest-pose offset`)
                return core.Vector3.TransformCoordinates(item.position, restWorld.clone().invert())
            })
            animation.start(true)
            assert.ok(scene.animatables.length > 0)
            assert.equal(container.animationGroups[0].animatables.length, 0)
            animation.pause()
            for (const frame of [0, 226, 250, 275, 300, 350, 400]) {
                animation.goToFrame(frame)
                update()
                const currentWorld = handWorld()
                items.forEach((item, i) => {
                    item.onFrame()
                    near(core.Vector3.TransformCoordinates(item.position, currentWorld.clone().invert()),
                        localGrips[i], `${name}: grip relative to ${bone.id} at frame ${frame}`)
                    // Reused monster clones may already be in an attack pose at attachment time.
                    const reattached = makeItem(offsets[i])
                    reattached.onFrame()
                    near(reattached.position, item.position, `${name}: attaching during animation`)
                })
            }
            animation.dispose()
            root.dispose()
            skeleton.dispose()
            container.dispose()
        }
    } finally {
        engine.dispose()
    }
})
