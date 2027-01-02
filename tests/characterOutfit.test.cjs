const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const robeStyles = loadTsWithStubs('../../server/darkenlight_server/src/npc/npcRobe.ts')

test('cached armor pose follows only the light owner and the currently equipped body type', () => {
    const core = require('babylonjs')
    const {registerBodyShadow, trackTorsoShadow} = loadTsWithStubs('src/babylon/character/characterMaterial.ts', {
        '@babylonjs/core': core,
    })
    const light = {parent: {}}
    const map = {onBeforeRenderObservable: new core.Observable()}
    const shadow = {
        backFaceCasters: new WeakSet(), getLight: () => light, getShadowMap: () => map, getDarkness: () => .1,
    }
    const type = {}
    const world = core.Matrix.Translation(1, 2, 3)
    const equipment = new Map([['BODY', {type, attachmentWorldMatrix: world}]])
    registerBodyShadow({}, shadow, light.parent, equipment)
    let pose, pivot
    const material = {
        onBindObservable: new core.Observable(), onDisposeObservable: new core.Observable(),
        CustomParts: {}, Vertex_MainEnd() {},
        AddUniform(name, kind, value) {if (kind === 'mat4') pose = value},
        getEffect: () => ({setFloat4(name, ...values) {pivot = values}}),
    }
    trackTorsoShadow(material, shadow, type)
    map.onBeforeRenderObservable.notifyObservers(0)
    world.setTranslationFromFloats(4, 5, 6)
    material.onBindObservable.notifyObservers()
    assert.deepEqual(pose.getTranslation().asArray(), [1, 2, 3])
    assert.deepEqual(pivot, [4, 5, 6, 1])
    equipment.set('BODY', {type: {}, attachmentWorldMatrix: world})
    map.onBeforeRenderObservable.notifyObservers(0)
    material.onBindObservable.notifyObservers()
    assert.deepEqual(pivot, [0, 0, 0, 0])
})

function assertTorsoRemoved(mesh) {
    const points = mesh.getVerticesData('position')
    const indices = mesh.getIndices()
    const regions = new Set()
    for (let i = 0; i < indices.length; i += 3) {
        const face = [indices[i], indices[i + 1], indices[i + 2]]
        if (face.every(v => points[3 * v + 1] < 3.6)) regions.add('legs')
        else if (face.every(v => points[3 * v + 1] > 4.8)) regions.add('neck')
        else if (face.every(v => points[3 * v + 2] < -0.28)) regions.add('left')
        else if (face.every(v => points[3 * v + 2] > 0.28)) regions.add('right')
        else assert.fail('A triangle still spans the torso under the armor')
    }
    assert.equal(regions.size, 4)
    assert.equal(mesh.subMeshes[0].indexCount, indices.length)
    assert.equal(mesh.getVerticesData('matricesWeights').length, mesh.getTotalVertices() * 4)
}

function assertFemaleWalk(mesh, animation) {
    const [neck, left, right] = ['Head', 'UpperLeg.L', 'UpperLeg.R'].map(name =>
        mesh.skeleton.bones.find(bone => bone.name === name))
    // Sample both steps, including the transfer of weight between boots.
    for (let frame = 100; frame <= 250; frame += 2.5) {
        animation.goToFrame(frame)
        mesh.skeleton.prepare(true)
        const hips = left.getAbsolutePosition().add(right.getAbsolutePosition()).scale(0.5)
        const torso = neck.getAbsolutePosition().subtract(hips)
        assert.ok(Math.abs(torso.x) < 0.04 * torso.y, `Torso leaning at frame ${frame}`)
        const vertices = mesh.getPositionData(true)
        let sole = Infinity
        for (let i = 1; i < vertices.length; i += 3) sole = Math.min(sole, vertices[i])
        assert.ok(Math.abs(sole) < 0.06, `Boots lost ground contact at frame ${frame}`)
    }
}

for (const gender of ['M', 'F']) for (const suffix of ['', '_lod2', '_lod3']) {
    const sex = gender === 'F' ? 'female' : 'male'
    test(`wardrobe ${sex}${suffix} shares the rig, covers the complete draw range and resets for pool reuse`, async () => {
        const core = await import('@babylonjs/core/index.js')
        await import('@babylonjs/loaders/glTF/index.js')
        const {PBRCustomMaterial} = await import('@babylonjs/materials/custom/pbrCustomMaterial.js')
        const engine = new core.NullEngine()
        const scene = new core.Scene(engine)
        const load = name => {
            const file = join(__dirname, '../public/models/human', name + '_' + sex + suffix + '.glb')
            return core.SceneLoader.LoadAssetContainerAsync('', 'data:;base64,' + readFileSync(file).toString('base64'), scene, undefined, '.glb')
        }
        try {
            const [base, wardrobe] = await Promise.all([load('human'), load('wardrobe')])
            const bones = container => container.skeletons[0].bones.map(bone => [bone.name, bone.getIndex()])
            assert.deepEqual(bones(wardrobe), bones(base))
            assert.equal(wardrobe.animationGroups.length, 0)
            const assets = loadTsWithStubs('src/babylon/modelAssetUrl.ts')
            assets.setSceneModelLod(scene, suffix ? Number(suffix.at(-1)) : 1)
            const deps = {
                '@babylonjs/core': core,
                '@babylonjs/materials': {PBRCustomMaterial},
                '@game/npc/npcRobe': robeStyles,
                '@/babylon/loadActorTemplate': {loadActorTemplate: () => wardrobe},
                '@/babylon/modelAssetUrl': {...assets, modelAssetUrl: path => path},
                '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {invalidate() {}}},
                '@/babylon/item/equipManager': {EquipManager: {getItemType: () => ({cbData: {resolveMaterialAtlasIndex: index => index === 7 ? 10 : 12}})}},
                '@/data/items/item': {EquipSlotModelsCb: {
                    LEGS_PLATE: {modelId: 1300}, CHAIN_GREAVES: {modelId: 2300}, LEATHER_GREAVES: {modelId: 3300},
                }},
            }
            deps['./characterEnvironment'] = loadTsWithStubs('src/babylon/character/characterEnvironment.ts', deps)
            const materials = loadTsWithStubs('src/babylon/character/characterMaterial.ts', deps)
            const weathering = suffix ? undefined : {mode: 6, strength: 0.65, isEnabled: () => true}
            const {loadOutfits, CharacterOutfit} = loadTsWithStubs('src/babylon/character/characterOutfit.ts', {
                ...deps, './characterMaterial': materials,
                '@/babylon/item/codebook/greaves': loadTsWithStubs('src/babylon/item/codebook/greaves.ts', deps),
                './characterEquipmentFitting': {getCharacterArmorWeathering: () => weathering},
                '@/babylon/item/armorWeathering': loadTsWithStubs('src/babylon/item/armorWeathering.ts', deps),
            })
            await loadOutfits(scene, gender)
            const entries = base.instantiateModelsToScene(undefined, false, {doNotInstantiate: true})
            const mesh = entries.rootNodes[0].getChildMeshes().find(m => m.skeleton)
            const original = mesh.geometry
            const outfit = new CharacterOutfit(mesh, gender)
            assert.equal(!!outfit.environment, !suffix)
            outfit.environment?.update(2, 5)
            const other = mesh.clone('other')
            const otherOutfit = new CharacterOutfit(other, gender)
            const custom = {shirt: '#00ff00', trousers: '#0000ff'}
            const boundColors = body => {
                const material = body.material
                const effect = material.getEffect
                const colors = {}
                material.getEffect = () => ({
                    setVector2() {},
                    setFloat3(key, x, y, z) {
                        assert.deepEqual([key, x, y, z], ['bodyShadowOffset', 0, 0, 0])
                    },
                    setColor3(key, value) { colors[key] = value.toGammaSpace().toHexString().toLowerCase() },
                })
                material.onBindObservable.notifyObservers(body)
                material.getEffect = effect
                return {shirt: colors.shirtDye, trousers: colors.trouserDye}
            }
            outfit.setClothing(custom)
            const animation = entries.animationGroups[0]
            animation.start(true)
            animation.pause()
            for (const [style, modelId] of [['mail', 2300], ['plate', 1300], ['leather', 3300], ['sun-robe'], ['tunic']]) {
                assert.ok(outfit.apply(modelId ? 'equipment' : style, modelId))
                assert.equal(mesh.geometry, wardrobe.meshes.find(m => m.name === style).geometry)
                assert.equal(mesh.subMeshes.length, 1)
                assert.equal(mesh.subMeshes[0].indexCount, mesh.getTotalIndices())
                assert.equal(mesh.skeleton, entries.skeletons[0])
                const wear = mesh.material.pluginManager.getPlugin('ArmorWeathering')
                const environment = mesh.material.pluginManager.getPlugin('CharacterEnvironment')
                assert.equal(!!environment, !suffix)
                if (environment) {
                    otherOutfit.apply(modelId ? 'equipment' : style, modelId)
                    assert.equal(other.material, mesh.material)
                    const bindings = []
                    const buffer = {updateFloat: (name, value) => bindings.push([name, value])}
                    for (const body of [mesh, other, mesh]) {
                        environment.hardBindForSubMesh(buffer, scene, engine, body.subMeshes[0])
                    }
                    assert.deepEqual(bindings, [['bootFrost', 0.5], ['bootFrost', 0], ['bootFrost', 0.5]])
                }
                assert.equal(!!wear, !!(modelId && weathering))
                if (wear) {
                    assert.equal(wear.settings, weathering)
                    assert.match(mesh.material.CustomParts.Fragment_Definitions, /ARMOR_WEAR_MASK/)
                }
                if (modelId) {
                    const material = mesh.material
                    assert.equal(material.name, 'wardrobe-' + style)
                    const fitted = style === 'plate' || style === 'mail'
                    const maps = fitted ? style + '-' + sex : style
                    assert.equal(material.albedoTexture.name, '/models/human/' + (fitted ? maps + '-wardrobe.jpg' : 'wardrobe.jpg'))
                    assert.equal(material.bumpTexture.name, '/models/human/' + maps + '_normal.png')
                    assert.equal(material.metallicTexture.name, '/models/human/' + maps + '_mr.png')
                    assert.equal(material.metallic, style === 'mail' ? 0.5 : 0.75)
                    const uv = mesh.getVerticesData('uv2')
                    assert.equal(uv.length, 2 * mesh.getTotalVertices())
                    assert.ok(uv.every(v => v >= 0 && v <= 1))
                    if (fitted) {
                        const atlas = mesh.getVerticesData('uv')
                        let samples = 0
                        for (let i = 0; i < atlas.length; i += 2) {
                            if (atlas[i + 1] < 0.5) continue
                            assert.ok(atlas[i] < 0.25 && atlas[i + 1] < 0.75)
                            assert.ok(uv[i + 1] >= 16/512)
                            samples++
                        }
                        assert.ok(samples > 0)
                    }
                    assert.equal(material.bumpTexture.coordinatesIndex, 1)
                    assert.equal(material.metallicTexture.coordinatesIndex, 1)
                    assert.equal(material.metallicTexture.gammaSpace, false)
                    const effect = material.getEffect
                    const tiles = []
                    assert.deepEqual(boundColors(mesh), custom)
                    if (environment) assert.deepEqual(boundColors(other), materials.defaultClothing)
                    material.getEffect = () => ({setColor3() {}, setFloat3() {}, setVector2: (key, value) => tiles.push([key, value.x, value.y])})
                    material.onBindObservable.notifyObservers(mesh)
                    outfit.apply('equipment', modelId, 7)
                    material.onBindObservable.notifyObservers(mesh)
                    material.getEffect = effect
                    const columns = fitted ? 4 : 8
                    assert.deepEqual(tiles, [['garmentTile', 0, 0], ['garmentTile', 2/columns, 1/columns]])
                    assert.equal(mesh.material, material)
                } else {
                    assert.ok(!mesh.material.metallicTexture)
                }
                for (const frame of [1, 188, 332, 2020, 2310]) {
                    animation.goToFrame(frame)
                    mesh.skeleton.prepare(true)
                    const points = mesh.getPositionData(true)
                    assert.ok(points.length && points.every(Number.isFinite))
                }
            }
            assert.ok(!wardrobe.meshes.some(m => m.name === 'robe'))
            const robeGeometry = wardrobe.meshes.find(m => m.name === 'sun-robe').geometry
            assert.ok(outfit.apply('sun-robe'))
            const robeMaterial = mesh.material
            const maleRobe = gender === 'M'
            assert.equal(robeMaterial.albedoTexture.name, '/models/human/' + (maleRobe ? 'sun-robe-male.jpg' : 'wardrobe.jpg'))
            const uv = mesh.getVerticesData('uv')
            const clothRow = maleRobe ? 0.5 : 0.375
            const columns = maleRobe ? 4 : 8
            let clothVertices = 0
            for (let i = 0; i < uv.length; i += 2) {
                if (uv[i + 1] < clothRow) continue
                assert.ok(uv[i] >= 0 && uv[i] < 1 / columns)
                clothVertices++
            }
            assert.ok(clothVertices > 0)
            for (const [index, style] of robeStyles.NpcRobeBodyTypes.entries()) {
                assert.ok(outfit.apply(style))
                assert.equal(mesh.geometry, robeGeometry)
                assert.equal(mesh.material, robeMaterial)
                const effect = mesh.material.getEffect
                const tile = []
                mesh.material.getEffect = () => ({setVector2: (key, value) => tile.push([key, value.x, value.y])})
                mesh.material.onBindObservable.notifyObservers(mesh)
                mesh.material.getEffect = effect
                assert.deepEqual(tile, [['garmentTile', index / columns, 0]])
            }
            outfit.apply('equipment', 2300)
            const chainMaterial = mesh.material
            outfit.setBreastplate(true)
            assertTorsoRemoved(mesh)
            assert.equal(mesh.material, chainMaterial)
            const limit = {'': 1500, _lod2: 1030, _lod3: 600}[suffix]
            assert.ok(mesh.getTotalIndices() / 3 <= limit, 'Mail legs including exposed arms and neck')
            if (gender === 'F') assertFemaleWalk(mesh, animation)
            assert.ok(mesh.geometry.isVerticesDataPresent('uv2'))
            outfit.apply('equipment', 3300)
            assertTorsoRemoved(mesh)
            outfit.setBreastplate(false)
            outfit.apply('equipment', 1300)
            assert.notEqual(mesh.material, chainMaterial)
            const unarmored = mesh.geometry
            const positions = unarmored.getVerticesData('position').slice()
            outfit.setBreastplate(true)
            const covered = mesh.geometry
            assertTorsoRemoved(mesh)
            assert.ok(mesh.getTotalIndices() / 3 <= limit, 'Plate legs including exposed arms and neck')
            if (gender === 'F') assertFemaleWalk(mesh, animation)
            otherOutfit.apply('equipment', 1300)
            assert.equal(other.geometry, unarmored)
            otherOutfit.setBreastplate(true)
            assert.equal(other.geometry, covered)
            otherOutfit.clear()
            assert.equal(other.geometry, original)
            assert.equal(mesh.geometry, covered)
            assert.ok(covered.isVerticesDataPresent('uv2'))
            assert.notEqual(covered, unarmored)
            assert.notDeepEqual(covered.getVerticesData('position'), positions)
            assert.deepEqual(unarmored.getVerticesData('position'), positions)
            outfit.setBreastplate(false)
            assert.equal(mesh.geometry, unarmored)
            outfit.setBreastplate(true)
            assert.equal(mesh.geometry, covered)
            outfit.reset()
            assert.notEqual(mesh.geometry, original)
            assertTorsoRemoved(mesh)
            outfit.reset()
            assert.deepEqual(boundColors(mesh), custom)
            outfit.clear()
            assert.deepEqual(boundColors(mesh), materials.defaultClothing)
            assert.equal(outfit.apply('equipment'), false)
            assert.equal(mesh.geometry, original)
            assert.equal(mesh.material, materials.getCharacterBodyMaterial(scene, gender))
            assert.equal(!!mesh.material.pluginManager.getPlugin('CharacterEnvironment'), !suffix)
            if (outfit.environment) {
                assert.equal(outfit.environment.bootFrost, 0.5)
                assert.equal(new CharacterOutfit(mesh, gender).environment.bootFrost, 0)
            }
            assert.ok(!mesh.material.pluginManager.getPlugin('ArmorWeathering'))
            assert.equal(mesh.subMeshes[0].indexCount, mesh.getTotalIndices())
        } finally {
            scene.dispose()
            engine.dispose()
        }
    })
}
