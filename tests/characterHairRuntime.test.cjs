const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {runInNewContext} = require('node:vm')
const ts = require('typescript')
const {collectDevelopmentModelLodUrls} = require('../build/modelAssets.cjs')

function load(file, dependencies) {
    return loadTsWithStubs('src/' + file, dependencies, ['./characterModelPool','./characterModelEquipment'])
}

test('the shared hair palette follows the sixteen persisted color IDs', () => {
    const {decode} = require('fast-png')
    const palette = require('../src/babylon/character/hairPalette.json')
    const {width, height, channels, data} = decode(readFileSync(join(__dirname, '../public/models/human/hair_palette.png')))
    assert.deepEqual([width, height, channels], [4, 4, 3])
    assert.equal(Buffer.from(data).toString('hex'), palette.map(({color}) => color.slice(1)).join('').toLowerCase())
})

for (const gender of ['M', 'F']) {
    for (const detail of ['HIGH', 'MEDIUM', 'LOW']) {
        test(`${gender} ${detail} shares hairstyles with the matching head LOD`, () => checkHairRuntime(detail, gender))
    }
}

async function checkHairRuntime(detail, gender) {
    const core = await import('@babylonjs/core/index.js')
    const {PBRCustomMaterial} = await import('@babylonjs/materials/custom/pbrCustomMaterial.js')
    await import('@babylonjs/loaders/glTF/index.js')
    core.DracoCompression.Configuration = {decoder: {
        wasmUrl: 'local', wasmBinaryUrl: 'local',
        wasmBinary: readFileSync(join(__dirname, '../public/models/draco/draco_decoder_gltf.wasm')),
        jsModule: require('../public/models/draco/draco_decoder_gltf.js'),
    }}
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {DetailLevels, Settings} = load('settings/settings.ts', {})
    Settings.setDetailLevel(detail)
    const modelAssets = {exports: {}, __MODEL_ASSET_URLS__: collectDevelopmentModelLodUrls(join(__dirname, '../public/models'))}
    const assetResolver = readFileSync(join(__dirname, '../src/babylon/modelAssetUrl.ts'), 'utf8')
    runInNewContext(ts.transpileModule(assetResolver, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText, modelAssets)
    modelAssets.exports.setSceneModelLod(scene, DetailLevels[detail].modelLod)
    const human = gender === 'F' ? 'human_female' : 'human_male'
    const suffix = {HIGH: '.glb', MEDIUM: '_lod2.glb', LOW: '_lod3.glb'}[detail]
    const loads = new Map()
    const readGlb = file => core.SceneLoader.LoadAssetContainerAsync('',
        `data:;base64,${readFileSync(join(__dirname, '../public/models/human', file)).toString('base64')}`, scene, undefined, '.glb')
    const deps = {
        '@babylonjs/materials': {PBRCustomMaterial},
        '@babylonjs/core': {...core, SceneLoader: {LoadAssetContainerAsync: async (_root, url) => {
            loads.set(url, (loads.get(url) ?? 0) + 1)
            return readGlb(url.split('/').pop())
        }}},
        '@/babylon/modelAssetUrl': modelAssets.exports,
        '@game/npc/npcRobe': loadTsWithStubs('../../server/darkenlight_server/src/npc/npcRobe.ts'),
        '@/settings/settings': {Settings},
        '@/data/myPlayer': {MyPlayer: {myChar: null}},
        '@/data/items/item': {EquipItemSlots: {HEAD: 'HEAD'}, EquipSlotModelsCb: {HELM: {modelId: 1100}, CHAIN_COIF: {modelId: 2100}}},
        '@/babylon/scene/actorVisualPreparation': {waitForActorVisualPreparation: async () => {}},
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {setSkeletonActive() {}}},
        '@/babylon/scene/lights': {Lights: {
            shadow: {addShadowCaster() {}, removeShadowCaster() {}},
            registerDynamicLightMesh() {}, addShadowCaster() {}, registerActorLightMesh() {},
            unregisterActorLightMesh() {}, removeShadowCaster() {}, supportsParallelShaderCompilation: () => false,
        }},
    }
    deps['@/babylon/scene/lighting/sharedShadowDepthWrapper'] = load('babylon/scene/lighting/sharedShadowDepthWrapper.ts', deps)
    const equipment = load('babylon/item/equipManager.ts', deps)
    deps['@/babylon/item/equipManager'] = equipment
    deps['@/babylon/item/codebook/equipCbItem'] = load('babylon/item/codebook/equipCbItem.ts', deps)
    deps['./characterEnvironment'] = load('babylon/character/characterEnvironment.ts', deps)
    const material = load('babylon/character/characterMaterial.ts', deps)
    deps['@/babylon/character/characterMaterial'] = material
    deps['./characterMaterial'] = material
    const appearance = load('babylon/character/characterAppearance.ts', deps)
    const hair = load('babylon/character/characterHair.ts', {...deps, './characterAppearance': appearance})
    deps['@/babylon/item/armorWeathering'] = load('babylon/item/armorWeathering.ts', deps)
    const equipmentFitting = load('babylon/character/characterEquipmentFitting.ts', deps)
    const headHair = load('babylon/character/characterHeadHair.ts', deps)
    const head = load('babylon/character/characterHead.ts', {
        ...deps, './characterHeadHair': headHair, './characterEquipmentFitting': equipmentFitting,
    })
    const originalFetch = global.fetch
    try {
        global.fetch = async url => ({ok: true, json: async () => {
            const {hair} = JSON.parse(readFileSync(join(__dirname, '../public', url), 'utf8'))
            return {equipment: {}, pauldrons: {}, hair}
        }})
        await equipmentFitting.preloadCharacterEquipmentFitting(scene, gender)
    } finally {
        global.fetch = originalFetch
    }
    const body = await readGlb(human + suffix)
    const {CharacterModel} = load('babylon/character/characterModel.ts', {...deps,
        '@/babylon/loadActorTemplate': {loadActorTemplate: async () => body},
        './characterOutfit': {
            ...load('babylon/character/characterOutfit.ts', deps),
            loadOutfits: async () => {},
        },
        './characterHead': head, './characterHair': hair,
        './humanModelRig': load('babylon/character/humanModelRig.ts', deps),
        './characterEquipmentFitting': equipmentFitting,
    })
    const models = []
    try {
        for (let index = 0; index < 2; index++) {
            const owner = {id: index + 1, pos: new core.Vector3(index * 3, 0, 0), logicYpos: 0, insideView: true,
                gender, headTypeId: 1, hairTypeId: 1, hairColorId: index ? 12 : 1,
                equipSet: new Map(), getModelHeight: () => 2, isMyChar: () => index === 0}
            models.push(await CharacterModel.create(owner, true))
        }
        const face = model => model.equipSet.get('FACE')
        const type = face(models[0]).type
        assert.equal(face(models[1]).type, type)
        assert.ok(!type.mesh.morphTargetManager, 'the combined thin instances must not share morph weights')
        const bodyMaterial = model => model.model.getChildMeshes().find(mesh => mesh.skeleton).material
        assert.equal(bodyMaterial(models[0]), bodyMaterial(models[1]), 'Bodies in one scene share the prepared material')
        assert.equal(loads.get(`/models/human/${human}_head_1${suffix}`), 1)
        const hairUrl = `/models/human/${human}_hair_1${suffix}`
        assert.equal(loads.get(hairUrl), 1)
        assert.equal(type.mesh.subMeshes.length, 1)
        const hairStart = type.mesh.getVerticesData('characterHair').indexOf(1)
        const positionDeltas = type.mesh.getVerticesData('hairPositionDeltas').slice(hairStart * 4)
        const packedStyles = Array.from({length: 4}, (_, style) => positionDeltas.filter((_, index) => index % 4 === style))
        for (const deltas of packedStyles) assert.ok(deltas.some(delta => delta !== 0x808080))
        assert.equal(new Set(packedStyles.map(deltas => deltas.join(','))).size, 4)
        assert.ok(type.mesh.getTotalIndices() / 3 <= {HIGH: 1500, MEDIUM: 950, LOW: 560}[detail])
        const source = await readGlb(human + '_hair_1' + suffix)
        try {
            const hair = source.meshes.find(mesh => mesh.getTotalVertices())
            const bounds = positions => core.extractMinAndMax(positions, 0, positions.length / 3)
            const base = bounds(hair.getVerticesData('position'))
            const styles = headHair.characterHairPresets.slice(1).map(({id}) => {
                const positions = hair.morphTargetManager.getTargetByName(id).getPositions()
                assert.equal(positions.length, hair.getTotalVertices() * 3)
                assert.ok(positions.every(Number.isFinite))
                return bounds(positions)
            })
            const [crop, long, swept, crest] = styles
            assert.ok(crop.maximum.y < base.maximum.y && crop.minimum.y > base.minimum.y)
            assert.ok(long.minimum.y < base.minimum.y, 'long hair reaches below the original nape')
            if (gender === 'M') {
                assert.ok(swept.minimum.x < -swept.maximum.x, 'side part is asymmetric')
                assert.ok(crest.maximum.x - crest.minimum.x < (base.maximum.x - base.minimum.x) * 0.65)
            } else {
                const cut = hair.morphTargetManager.getTargetByName('sidePart').getPositions()
                let left = Infinity, right = Infinity
                for (let i = 0; i < cut.length; i += 3) {
                    if (cut[i] < -0.15) left = Math.min(left, cut[i + 1])
                    if (cut[i] > 0.15) right = Math.min(right, cut[i + 1])
                }
                assert.ok(Number.isFinite(right - left) && right - left > 0.2, 'one side falls well below the other')
                assert.ok(crest.maximum.y > base.maximum.y, 'the bun rises above the bob')
                assert.ok(crest.minimum.y > base.minimum.y, 'the bun leaves the neck exposed')
            }
        } finally {
            source.dispose()
        }
        const dormantType = await head.createCharacterHeadSource(scene, 1, gender, equipmentFitting.getCharacterHairFitting(scene, gender))
        const material = dormantType.mesh.material
        const originalCheck = material.isReadyForSubMesh
        const layouts = []
        material.isReadyForSubMesh = (mesh, sub, instanced) => {
            layouts.push([instanced, mesh.hasThinInstances])
            return false
        }
        try {
            const {IdlePreparation} = load('babylon/scene/idlePreparation.ts', deps)
            const queue = new IdlePreparation()
            const start = performance.now()
            queue.update(start, false, () => {})
            queue.update(start + 400, false, q => equipment.EquipManager.queueModel(q, dormantType))
            queue.update(start + 420, false, () => {})
        } finally {
            material.isReadyForSubMesh = originalCheck
        }
        assert.deepEqual(layouts, [[true, true]])
        assert.equal(dormantType.mesh.thinInstanceCount, 0)
        assert.equal(dormantType.mesh.isEnabled(), false)
        equipment.EquipManager.onFrame()
        assert.equal(type.mesh.thinInstanceCount, 2)
        assert.deepEqual(Array.from(type.uvBuffer.slice(0, 4)), [1, 0, 1.75, 0.5])
        assert.ok(face(models[0]).attachmentWorldMatrix.equalsWithEpsilon(
            head.characterHeadMatrix(head.getCharacterHeadType(1, gender).fitting)
                .multiply(face(models[0]).bone.getTransformNode().computeWorldMatrix(true)), 1e-5))
        models[0].clearAllEquippedItems()
        assert.ok(models[0].equipSet.has('FACE'))
        models[0].parent.insideView = false
        models[0].removeFromView()
        equipment.EquipManager.onFrame()
        assert.equal(type.mesh.thinInstanceCount, 1)
        models[1].parent.hairColorId = 2
        const originalItem = face(models[1])
        await models[1].refreshHairAppearance()
        equipment.EquipManager.onFrame()
        assert.equal(face(models[1]), originalItem, 'color updates keep the same instance')
        assert.deepEqual(Array.from(type.uvBuffer.slice(0, 2)), [1.25, 0])
        models[1].parent.hairTypeId = 2
        await models[1].refreshHairAppearance()
        equipment.EquipManager.onFrame()
        assert.equal(type.mesh.thinInstanceCount, 1)
        assert.equal(face(models[1]).type, type)
        assert.deepEqual(Array.from(type.uvBuffer.slice(0, 2)), [2.25, 0])
        models[0].parent.hairTypeId = 3
        await models[0].refreshHairAppearance()
        equipment.EquipManager.onFrame()
        assert.equal(type.mesh.thinInstanceCount, 1, 'offscreen changes do not add a visible instance')
        models[0].parent.insideView = true
        await models[0].addToView()
        equipment.EquipManager.onFrame()
        assert.equal(type.mesh.thinInstanceCount, 2)
        assert.deepEqual(Array.from(type.uvBuffer.slice(0, 4)), [2.25, 0, 3, 0])
        const createWithHeadgear = async (modelId, hairTypeId) => {
            const owner = {...models[1].parent, id: models.length + 1, hairTypeId,
                equipSet: new Map([['HEAD', {modelId, materialId: 1}]])}
            const model = await CharacterModel.create(owner, true)
            models.push(model)
            return model
        }
        const initialCoif = await createWithHeadgear(2100, 2)
        assert.equal(initialCoif.equipSet.has('HEAD'), false)
        assert.equal(Math.floor(face(initialCoif).matVector.x), 2)
        assert.ok(initialCoif.parent.equipSet.has('HEAD'), 'hidden helmets remain equipped in character data')
        const initialPlate = await createWithHeadgear(1100, 4)
        assert.equal(initialPlate.equipSet.has('HEAD'), false)
        assert.equal(Math.floor(face(initialPlate).matVector.x), 4)
        for (const hairTypeId of [1, 2, 3, 4, 5]) {
            const model = models[1]
            model.parent.hairTypeId = hairTypeId
            await model.refreshHairAppearance()
            for (const modelId of [1100, 2100]) {
                model.parent.equipSet.set('HEAD', {modelId, materialId: 1})
                model.clearAllEquippedItems()
                model.assignEquippedItems()
                model.assignHelmet(modelId, 0)
                await model.refreshHairAppearance()
                assert.equal(model.equipSet.has('HEAD'), false)
                assert.equal(face(model).type, type)
                assert.deepEqual(face(model).matVector.asArray(), [hairTypeId + 0.25, 0])
            }
            model.parent.equipSet.delete('HEAD')
            model.removeEquippedItem('HEAD')
            await model.refreshHairAppearance()
            assert.deepEqual(face(model).matVector.asArray(), [hairTypeId + 0.25, 0])
        }
        assert.deepEqual([...loads.keys()].filter(url => url.includes('_hair_')), [hairUrl])
        models.forEach(model => model.removeFromScene())
        equipment.EquipManager.onFrame()
        for (const [type] of equipment.EquipManager.equippedItems) assert.equal(type.mesh.isEnabled(), false)
    } finally {
        scene.dispose()
        engine.dispose()
    }
}
