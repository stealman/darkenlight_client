const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const robeStyles = loadTsWithStubs('../../server/darkenlight_server/src/npc/npcRobe.ts')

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
                    assert.equal(material.bumpTexture.name, '/models/human/' + style + '_normal.png')
                    assert.equal(material.metallicTexture.name, '/models/human/' + style + '_mr.png')
                    assert.equal(material.metallic, style === 'mail' ? 0.5 : 0.75)
                    const uv = mesh.getVerticesData('uv2')
                    assert.equal(uv.length, 2 * mesh.getTotalVertices())
                    assert.ok(uv.every(v => v >= 0 && v <= 1))
                    if (style === 'mail') {
                        // Even the shared crotch seam must sample the ring strip,
                        // never the boot leather or the neutral skin strip.
                        const positions = mesh.getVerticesData('position')
                        const atlas = mesh.getVerticesData('uv')
                        let samples = 0
                        for (let i = 0; i < mesh.getTotalVertices(); i++) {
                            const y = positions[i * 3 + 1]
                            if (y < 1.65 || y > 3.2 || atlas[i * 2] < 0.5) continue
                            assert.ok(uv[i * 2 + 1] > 0.44 && uv[i * 2 + 1] < 0.9)
                            samples++
                        }
                        assert.ok(samples > 0)
                    }
                    assert.equal(material.bumpTexture.coordinatesIndex, 1)
                    assert.equal(material.metallicTexture.coordinatesIndex, 1)
                    assert.equal(material.metallicTexture.gammaSpace, false)
                    const effect = material.getEffect
                    const tiles = []
                    material.getEffect = () => ({setVector2: (key, value) => tiles.push([key, value.x, value.y])})
                    material.onBindObservable.notifyObservers(mesh)
                    outfit.apply('equipment', modelId, 7)
                    material.onBindObservable.notifyObservers(mesh)
                    material.getEffect = effect
                    assert.deepEqual(tiles, [['garmentTile', 0, 0], ['garmentTile', 2/8, 1/8]])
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
            assert.equal(mesh.material, chainMaterial)
            assert.ok(mesh.geometry.isVerticesDataPresent('uv2'))
            outfit.setBreastplate(false)
            outfit.apply('equipment', 1300)
            assert.notEqual(mesh.material, chainMaterial)
            const unarmored = mesh.geometry
            const positions = unarmored.getVerticesData('position').slice()
            outfit.setBreastplate(true)
            const covered = mesh.geometry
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
            outfit.clear()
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
