const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('covered loot uses one probe per second and shares the normal stack, gold and hover labels', () => {
    const core = require('babylonjs')
    const player = {pos: core.Vector3.Zero(), nameDisplayTime: 0}
    const probes = []
    let covered = true
    const deps = {
        '@babylonjs/core': core,
        '@/data/myPlayer': {MyPlayer: {myChar: player}},
        '@/babylon/scene/nameOcclusion': loadTsWithStubs('src/babylon/scene/nameOcclusion.ts'),
        '@/babylon/scene/renderer': {Renderer: {isPointOccluded(pos) {
            probes.push([pos.x, pos.y])
            return covered && pos.x !== 3
        }}},
        '@/utils/viewport': {ViewportManager: {viewPortInitialized: true, isPointInVisibleMatrix: x => x >= 0,
            getPositionOnScreen: pos => pos}},
        '@/data/items/item': {Item: {fromData: item => item}},
        '@/utils/utils': {Utils: {calculateWalkYPos: () => 1}},
        '@/babylon/item/equipManager': {EquipBatchMesh: core.Mesh, EquipManager: {getItemType: () => undefined}},
        '@/babylon/monsters/monsterManager': {MonsterManager: {visibleMonsters: new Set()}},
        '@/babylon/character/characterManager': {CharacterManager: {visibleCharacters: new Set()}},
        '@/babylon/npc/npcManager': {NpcManager: {visibleGuards: new Set(), visibleNpcs: new Set()}},
        '@/i18n': {t: (_, {amount}) => amount + ' gold'},
    }
    const {GroundItemsManager: manager} = deps['@/babylon/world/groundItemsManager'] =
        loadTsWithStubs('src/babylon/world/groundItemsManager.ts', deps)
    const {OverlayLabels} = loadTsWithStubs('src/gui/overlay/overlayLabels.ts', deps)
    const overlay = new OverlayLabels({})
    const names = []
    overlay.renderName = (_, name) => names.push(name)
    const draw = time => { names.length = 0; overlay.renderNames(time); return names.slice() }
    manager.addItems([
        {pos: {x: 6, z: 8}, item: {id: 1, name: 'Ore', atts: {qty: 4}, isStackable: () => true,
            isEquippable: () => false, is3DModel: () => false}},
        {pos: {x: 2, z: 1}, gold: 5, id: 2},
        {pos: {x: 3, z: 1}, gold: 6, id: 3},
        {pos: {x: 6.01, z: 8}, gold: 7, id: 4},
        {pos: {x: -1, z: 0}, gold: 8, id: 5},
        {pos: {x: 4, z: 1}, gold: 9, id: 6},
    ])
    const [ore, gold] = manager.items
    manager.items[5].dropping = true
    ore.terrainLift = .5
    manager.updateVisibleItems()
    assert.deepEqual(draw(1000), ['4x  Ore', '5 gold'])
    assert.deepEqual(probes, [[6, ore.animatedY + manager.ITEM_FLAT_Y_LIFT], [2, gold.animatedY], [3, manager.items[2].animatedY]])
    manager.nearbyItem = manager.hoveredItem = ore
    manager.hoverNameDisplayTime = 1800
    assert.deepEqual(draw(1200), ['5 gold', '4x  Ore'])
    assert.deepEqual(draw(1999), ['5 gold', '4x  Ore'])
    assert.equal(probes.length, 3)
    manager.nearbyItem = manager.hoveredItem = null
    covered = false
    assert.deepEqual(draw(2000), ['4x  Ore', '5 gold'])
    assert.equal(probes.length, 6)
    assert.deepEqual(draw(2250), [])
    covered = true
    assert.deepEqual(draw(3000), ['4x  Ore', '5 gold'])
    player.pos.x = -.01
    assert.deepEqual(draw(3001), ['5 gold'])
    manager.removeItems([2])
    assert.deepEqual(draw(3002), [])
    assert.equal(probes.length, 9)
    player.pos.x = 0
    ore.fxModel = {center: new core.Vector3(.5, 0, 0)}
    ore.fxWorld.copyFrom(core.Matrix.Translation(6, 2, 8))
    manager.updateVisibleItems()
    assert.deepEqual(draw(4000), ['4x  Ore'])
    assert.deepEqual(probes[9], [6.5, 2])
    manager.renderItems = () => {}
    manager.clearWorld()
    assert.deepEqual(draw(4001), [])
})

test('visible equipment drops sound at release and land once at their destination', async (t) => {
    const babylon = await import('@babylonjs/core')
    const start = Date.now()
    t.mock.method(Date, 'now', () => start)
    const itemSounds = []
    const landings = []
    const goldSounds = []
    const {GroundItemsManager: manager} = loadTsWithStubs('src/babylon/world/groundItemsManager.ts', {
        '@babylonjs/core': babylon,
        '@/utils/viewport': {ViewportManager: {viewPortInitialized: true, isPointInVisibleMatrix: x => x < 10}},
        '@/data/items/item': {Item: {fromData: item => item}},
        '@/utils/utils': {Utils: {calculateWalkYPos: () => 1}},
        '@/data/partyManager': {PartyManager: {state: {value: null}}},
        '@/babylon/item/equipManager': {EquipBatchMesh: babylon.Mesh, EquipManager: {getItemType: () => undefined}},
        '@/babylon/audio/audioManager': {AudioManager: {
            playDropSmallItemSound: (position, ...args) => itemSounds.push(['small', position.x, ...args]),
            playDropFullItemSound: position => itemSounds.push(['full', position.x]),
            playItemLandingSound: (position, item) => landings.push([position.x, item.id]),
            playDropGoldSound: position => goldSounds.push(position.x),
        }},
        './goldDropMeshes': {GoldDropAnimation: class { constructor(source) { this.source = source } }},
        '@game/game/mechanics/constants': {GOLD_PILE_FOOTPRINT: 1, GOLD_DROP_DURATION_MS: 850},
    })
    const dropFrom = {x: 4, y: 1, z: 8}
    const itemDrop = (id, {stackable = false, equippable = false}, from) => ({
        pos: {x: id, z: 8}, dropFrom: from,
        item: {id, is3DModel: () => equippable, isEquippable: () => equippable, isStackable: () => stackable},
    })
    manager.addItems([
        itemDrop(1, {stackable: true}, dropFrom),
        itemDrop(2, {equippable: true}, {...dropFrom, x: 5}),
        itemDrop(3, {stackable: true}),
        itemDrop(4, {equippable: true}),
        itemDrop(5, {}, dropFrom),
        itemDrop(7, {stackable: true}, {...dropFrom, x: 12}),
        itemDrop(8, {equippable: true}, {...dropFrom, x: 12}),
        {id: -1, pos: {x: 6, z: 8}, dropFrom, gold: 10},
    ])
    assert.deepEqual(itemSounds, [['small', 4], ['full', 5], ['small', 12]])
    assert.equal(manager.items[0].dropping, true)
    assert.equal(manager.items[1].dropping, true)
    assert.equal(manager.items.find(item => item.id === 7).dropping, false)
    assert.deepEqual(goldSounds, [])
    for (const item of manager.items) item.onFrame(1, start + 649)
    assert.equal(manager.items[0].dropSpinAngle, 0)
    assert.deepEqual(landings, [[8, 8]])
    for (const item of manager.items) item.onFrame(1, start + 650)
    assert.deepEqual(landings, [[8, 8], [1, 1], [2, 2], [5, 5]])
    for (const item of manager.items) item.onFrame(1, start + 1600)
    assert.equal(landings.length, 4)
    assert.equal(itemSounds.length, 3)
    assert.deepEqual(goldSounds, [4])
})

test('loot stars rise and fade relative to bouncing off-centre models and reset when the pool is reused', async () => {
    const core = await import('@babylonjs/core')
    const {Mesh, MeshBuilder, NullEngine, Scene, Matrix, Vector3} = core
    const engine = new NullEngine()
    try {
        const scene = new Scene(engine)
        const source = MeshBuilder.CreateBox('staff', {width: .08, depth: .08, height: 1.4}, scene)
        source.bakeTransformIntoVertices(Matrix.Translation(0, .9, 0))
        const equipType = {id: 549, mesh: source, usesInstanceUvs: false, cbData: {resolveMaterialAtlasIndex: () => 0}}
        const {GroundItemsManager: manager} = loadTsWithStubs('src/babylon/world/groundItemsManager.ts', {
            '@babylonjs/core': core,
            '@/data/items/item': {Item: {fromData: item => item}},
            '@/utils/utils': {Utils: {calculateWalkYPos: () => 1}},
            '@/babylon/item/equipManager': {EquipBatchMesh: Mesh, EquipManager: {getItemType: () => equipType}},
            '@/babylon/scene/lights': {Lights: {addShadowCaster() {}, registerDynamicLightMesh() {}}},
            '@/babylon/item/codebook/armorsModelsCb': {TEXTURED_ARMOR_MODEL_IDS: new Set()},
            '@/babylon/item/codebook/armorEquipScales': {getArmorEquipScale: () => undefined},
            './terrainManager': {TerrainManager: {}},
        })
        manager.scene = scene
        manager.initializeItemFx(scene)
        manager.updateItemFx(10)
        let time = 20
        for (const rarity of ['green', 'blue', undefined]) {
            manager.addItems([{pos: {x: 4, z: 7}, item: {
                id: -1, modelId: 549, rarity, is3DModel: () => true, isEquippable: () => true,
            }}])
            const item = manager.items[0]
            manager.visibleItems.push(item)
            manager.renderItems()
            manager.updateItemFx(time)
            const stars = manager.fxParticles.filter(p => p.active)
            assert.equal(stars.length, rarity ? 6 : 4)
            assert.equal(stars.filter(p => p.sprite.isVisible).length, 1)
            for (let frame = 0; frame < 4; frame++) manager.updateItemFx(time += 180)
            assert.ok(stars.every(p => p.sprite.isVisible))
            const batch = manager.itemTypes.get(equipType)
            const resting = Matrix.FromArray(batch.instanceBuffer).multiply(batch.mesh.getWorldMatrix())
            const local = Matrix.Invert(resting)
            const before = stars.map(({sprite}) => sprite.position.clone())
            for (const {sprite, age, duration, rise, peakSize} of stars) {
                const lift = .035 + rise * age / duration
                const point = Vector3.TransformCoordinates(sprite.position.subtract(new Vector3(0, lift, 0)), local)
                assert.ok(Math.abs(point.x) <= .041 && Math.abs(point.z) <= .041 && point.y >= .2 && point.y <= 1.6)
                const {r, g, b} = sprite.color
                assert.ok(rarity === 'green' ? g > r && g > b : rarity === 'blue' ? b > r && b > g : r > g && g > b)
                assert.equal(peakSize > manager.FX_PARTICLE_SIZE, !!rarity)
            }
            item.yOffset = .17
            manager.renderItems()
            manager.updateItemFx(time)
            const raised = Matrix.FromArray(batch.instanceBuffer).multiply(batch.mesh.getWorldMatrix())
            assert.ok(Math.abs(raised.m[13] - resting.m[13] - .17) < 1e-5)
            assert.ok(item.fxWorld.equalsWithEpsilon(raised, 1e-5))
            stars.forEach(({sprite}, i) => assert.ok(sprite.position.equalsWithEpsilon(before[i].addInPlaceFromFloats(0, .17, 0), 1e-5)))
            const oldest = stars.find(p => p.age > .7)
            const {sprite} = oldest
            const height = sprite.position.y, alpha = sprite.color.a, size = sprite.size
            manager.updateItemFx(time += 150)
            assert.ok(sprite.position.y > height)
            assert.ok(sprite.color.a < alpha && sprite.size < size)
            manager.removeItems([-1])
            manager.visibleItems.length = 0
            manager.updateItemFx(++time)
            assert.ok(stars.every(p => !p.sprite.isVisible))
        }
    } finally {
        engine.dispose()
    }
})

test('outdoor loot follows the slope under its base without being lifted onto the next tile', async () => {
    const core = await import('@babylonjs/core')
    const engine = new core.NullEngine()
    try {
        const scene = new core.Scene(engine)
        const bottle = core.MeshBuilder.CreateBox('bottle', {width: .2, depth: .2, height: .4}, scene)
        bottle.bakeTransformIntoVertices(core.Matrix.Translation(0, .2, 0))
        const map = Array.from({length: 5}, (_, x) => Array.from({length: 5}, () => ({
            walkHeight: x < 3 ? 1 : 3, totalHeight: x < 3 ? 1 : 3,
        })))
        let slope = 0, samples = 0
        const outdoorTerrain = {surfaceRevision: 0, sampleSurface(x) {
            samples++
            return slope ? 1.3 + (x - 2.25) * slope : undefined
        }}
        const terrain = {TerrainManager: {outdoorTerrain}}
        const player = {myChar: null, isDead: {value: false}}
        const lights = {Lights: {indoor: false, addShadowCaster() {}, registerSharedLightMesh() {}}}
        const utils = loadTsWithStubs('src/utils/utils.ts', {
            '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => map}},
            '@/babylon/world/statics/staticsManager': {StaticsManager: {getWalkableHeightAtTile: () => 0}},
            '@/babylon/world/buildings/buildingManager': {BuildingManager: {getFloorHeightAtTile: () => 0}},
            '@/babylon/world/terrainManager': terrain,
            '@/babylon/scene/lights': lights,
            '@game/world/statics/walkableBlock': {WALKABLE_BLOCK_MAX_OVERHANG: .25},
        })
        const {GroundItemsManager: manager} = loadTsWithStubs('src/babylon/world/groundItemsManager.ts', {
            '@babylonjs/core': core,
            '@/utils/utils': utils,
            '@game/game/mechanics/constants': loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts'),
            '@/utils/viewport': {ViewportManager: {viewPortInitialized: false}},
            '@/data/myPlayer': {MyPlayer: player},
            '@/data/items/item': {Item: {fromData: item => item}},
            '@/babylon/scene/lights': lights,
            './terrainManager': terrain,
            './groundPotions': {groundPotion: () => ({size: 1, offset: core.Vector2.Zero()}),
                loadPotionMeshes: async () => new Map([[1, bottle]])},
            './worldInstanceBuffers': {warmUpWorldInstanceMaterials() {}},
        })
        manager.scene = scene
        await manager.initializePotions(scene)
        manager.addItems([{pos: {x: 2.25, z: 2}, item: {id: 1, cbType: 'R', cbId: 1001, isEquippable: () => false}}])
        const [item] = manager.items
        item.rotationY = 0
        manager.visibleItems.push(item)
        const height = () => manager.potionTypes.get(1).instanceBuffer[13]
        manager.renderItems()
        assert.ok(Math.abs(height() - 1.006) < 1e-5)
        const firstSamples = samples
        manager.renderItems()
        assert.equal(samples, firstSamples)
        slope = .4
        outdoorTerrain.surfaceRevision++
        manager.onFrame(1, Date.now())
        assert.ok(Math.abs(height() - 1.346) < 1e-5)
        slope = 2
        outdoorTerrain.surfaceRevision++
        manager.onFrame(1, Date.now())
        assert.ok(Math.abs(height() - 1.4) < 1e-5)
        assert.equal(item.pos.y, 3.15)
        assert.equal(item.pickupY, 1)

        const y = utils.Utils.calculateCharacterYPos(2.25, 2, .64)
        player.myChar = {pos: new core.Vector3(2.25, y, 2), getMoveAngle: () => null}
        manager.detectNearestItemProximity(1000)
        assert.equal(manager.nearbyItem?.id, item.id, 'the higher neighboring tile does not prevent pickup')
        player.myChar.pos.y = 3
        manager.detectNearestItemProximity(1100)
        assert.ok(!manager.nearbyItem, 'loot on another level does not take the pickup button')
    } finally {
        engine.dispose()
    }
})

test('ground potions share a batch per size and land upright with the right atlas cell', async () => {
    const core = await import('@babylonjs/core')
    await import('@babylonjs/loaders/glTF/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        const {readFileSync} = require('node:fs')
        const {join} = require('node:path')
        const deps = {
            '@babylonjs/core': {...core, SceneLoader: {ImportMeshAsync: (names, root, path) => {
                const bytes = readFileSync(join(__dirname, '../public', path))
                return core.SceneLoader.ImportMeshAsync(names, root, 'data:;base64,' + bytes.toString('base64'), scene, undefined, '.glb')
            }}},
            '@/babylon/modelAssetUrl': {modelAssetUrl: path => path},
            '@/babylon/materials': {Materials: {getPBRCustomMaterialFrom: () => {
                const material = new core.PBRMaterial('potions', scene)
                material.albedoTexture = new core.Texture(null, scene)
                material.Fragment_Before_FinalColorComposition = () => {}
                return material
            }}},
            '@/babylon/item/equipManager': {EquipBatchMesh: core.Mesh},
            '@/babylon/scene/lights': {Lights: {addShadowCaster() {}, registerSharedLightMesh() {}}},
            '@/data/items/item': {Item: {fromData: item => item}},
            '@/utils/utils': {Utils: {calculateWalkYPos: () => 1}},
            './worldInstanceBuffers': {warmUpWorldInstanceMaterials() {}},
            './terrainManager': {TerrainManager: {currentCavern: {surfaceRevision: 1,
                sampleSurfaceRange(x1, z1, x2, z2, range) { range.max = 1.4; return true },
            }}},
        }
        const {GroundItemsManager: manager} = loadTsWithStubs('src/babylon/world/groundItemsManager.ts', deps, ['./groundPotions'])
        manager.scene = scene
        await manager.initializePotions(scene)
        const ids = [1031, 1011, 1021, 1001].flatMap(first => [first, first + 1, first + 2, first + 3])
        manager.addItems(ids.map(id => ({pos: {x: 2, z: 3}, item: {
            id, cbId: id, cbType: 'R', is3DModel: () => false, isEquippable: () => false,
        }})))
        manager.visibleItems.push(...manager.items)
        manager.renderItems()
        assert.equal(manager.flatItemTypes.size, 0)
        assert.equal(manager.potionTypes.size, 4)
        for (const [size, type] of manager.potionTypes) {
            assert.equal(type.mesh.thinInstanceCount, 4)
            assert.deepEqual([...type.uvBuffer], [0, 0, 1, 0, 0, 1, 1, 1])
            const item = manager.items[size - 1]
            assert.equal(item.fxModel, type)
            assert.equal(item.pos.y, 1.15)
            assert.ok(Math.abs(item.fxWorld.m[13] - 1.42) < 1e-5)
            assert.equal(item.fxWorld.m[5], 1)
            assert.equal(Math.min(...type.corners.map(p => p.y)), 0)
        }
        manager.visibleItems.length = 0
        manager.renderItems()
        for (const type of manager.potionTypes.values()) assert.equal(type.mesh.isEnabled(), false)
    } finally {
        engine.dispose()
    }
})

test('dropped essences use the transparent inventory sprite without masking dark details again', async () => {
    const core = await import('@babylonjs/core')
    const engine = new core.NullEngine()
    try {
        const {GroundItemsManager: manager} = loadTsWithStubs('src/babylon/world/groundItemsManager.ts', {
            '@babylonjs/core': core,
            '@/babylon/scene/lights': {Lights: {registerDynamicLightMesh() {}}},
            '@/gui/uiIconManager': {UiIconManager: {getUrl: url => url}},
        })
        manager.scene = new core.Scene(engine)
        const imgUrl = 'images/items/resources/essences/essence-fireDamage-1.png'
        const drop = {item: {imgUrl}}
        const type = manager.getOrCreateFlatType(drop)
        assert.equal(manager.getOrCreateFlatType(drop), type)
        assert.equal(type.material.albedoTexture.url, imgUrl)
        assert.equal(type.material.opacityTexture, null)
        assert.equal(type.material.albedoTexture.getAlphaFromRGB, false)
        assert.equal(type.material.useAlphaFromAlbedoTexture, true)
        assert.equal(type.material.transparencyMode, core.PBRMaterial.PBRMATERIAL_ALPHATEST)
        assert.equal(type.material.needAlphaTesting(), true)
        assert.equal(type.material.needAlphaBlending(), false)
        const other = manager.getOrCreateFlatType({item: {imgUrl: 'images/items/resources/cloth.png'}})
        assert.equal(other.material.transparencyMode, core.PBRMaterial.PBRMATERIAL_ALPHABLEND)
    } finally {
        engine.dispose()
    }
})

test('flat and 3D equipment spin around Y and land in the resting pose above the cavern surface', async (t) => {
    const babylon = await import('@babylonjs/core')
    const {Matrix, Mesh, MeshBuilder, NullEngine, Scene, Texture, Vector3} = babylon
    const engine = new NullEngine()
    const scene = new Scene(engine)
    try {
        const source = MeshBuilder.CreateBox('equipped model', {width: 1.2, height: 0.3, depth: 0.16}, scene)
        source.thinInstanceSetBuffer('matrix', Float32Array.from(Matrix.Identity().m), 16, false)
        source.thinInstanceRegisterAttribute('uvc', 2)
        source.thinInstanceSetBuffer('uvc', new Float32Array(2), 2, false)
        const equipType = {id: 155, mesh: source, usesInstanceUvs: true, cbData: {resolveMaterialAtlasIndex: () => 0}}
        let floor = 1.6
        const footprints = []
        const shadowCasters = []
        const cavern = {surfaceRevision: 1, sampleSurfaceRange(minX, minZ, maxX, maxZ, range) {
            footprints.push({minX, minZ, maxX, maxZ})
            range.min = 1
            range.max = floor
            return true
        }}
        const {GroundItemsManager: manager} = loadTsWithStubs('src/babylon/world/groundItemsManager.ts', {
            '@babylonjs/core': babylon,
            '@/utils/viewport': {ViewportManager: {viewPortInitialized: false}},
            '@/babylon/audio/audioManager': {AudioManager: {playItemLandingSound() {}}},
            '@/data/items/item': {Item: {fromData: item => item}},
            '@/utils/utils': {Utils: {calculateWalkYPos: () => 1}},
            '@/data/myPlayer': {MyPlayer: {myChar: null}},
            '@/babylon/item/equipManager': {EquipBatchMesh: Mesh, EquipManager: {getItemType: id => id ? equipType : undefined}},
            '@/babylon/scene/lights': {Lights: {addShadowCaster: mesh => shadowCasters.push(mesh), registerDynamicLightMesh() {}}},
            '@/babylon/item/codebook/armorsModelsCb': {TEXTURED_ARMOR_MODEL_IDS: new Set()},
            '@/babylon/item/codebook/armorEquipScales': {getArmorEquipScale: () => undefined},
            './terrainManager': {TerrainManager: {currentCavern: cavern}},
        })
        manager.scene = scene
        manager.createFlatItemTexture = () => new Texture(null, scene)
        manager.addItems([1, 2].map(id => ({pos: {x: 3, z: 8}, item: {
            id, modelId: id === 1 ? 0 : 155, materialId: 1, imgUrl: 'item', is3DModel: () => id === 2, isEquippable: () => true,
        }})))
        manager.visibleItems.push(...manager.items)
        manager.renderItems()
        const flatType = manager.flatItemTypes.get('item')
        const modelType = manager.itemTypes.get(equipType)
        const types = [flatType, modelType]
        assert.deepEqual(shadowCasters, [modelType.mesh])
        assert.equal(flatType.mesh.receiveShadows, false)
        assert.equal(modelType.mesh.receiveShadows, true)
        const checkHeight = () => {
            for (const [index, type] of types.entries()) {
                assert.equal(type.mesh.thinInstanceCount, 1)
                const matrix = Matrix.FromArray(type.instanceBuffer).multiply(type.mesh.getWorldMatrix())
                const minY = Math.min(...type.corners.map(corner => Vector3.TransformCoordinates(corner, matrix).y))
                assert.ok(Math.abs(minY - floor - 0.02) < 1e-5)
                assert.equal(manager.items[index].pos.y, 1.15)
            }
        }
        checkHeight()
        assert.ok(footprints.every(({minX,minZ,maxX,maxZ}) => minX < 3 && minZ < 8 && maxX > 3 && maxZ > 8))
        assert.equal(footprints.length, 2)
        manager.renderItems()
        assert.equal(footprints.length, 2)
        floor += 0.25
        cavern.surfaceRevision++
        manager.onFrame(1, Date.now())
        assert.equal(footprints.length, 4)
        checkHeight()

        const restingTransforms = types.map(type => Matrix.FromArray(type.instanceBuffer))
        const start = Date.now()
        t.mock.method(Date, 'now', () => start)
        for (const item of manager.items) {
            item.startDrop({x: 2, y: 1.5, z: 7})
            manager.animatingItems.add(item)
        }
        manager.onFrame(1, start + 325)
        const expectedHalfTurn = Matrix.RotationY(Math.PI).m.slice(0, 12)
        for (const [index, type] of types.entries()) {
            const halfTurn = Matrix.Invert(restingTransforms[index]).multiply(Matrix.FromArray(type.instanceBuffer))
            assert.ok(expectedHalfTurn.every((value, i) => Math.abs(value - halfTurn.m[i]) < 1e-5))
        }
        manager.onFrame(1, start + 649)
        for (const [index, type] of types.entries()) {
            const restingRotation = restingTransforms[index].m.slice(0, 12)
            assert.ok(restingRotation.every((value, i) => Math.abs(value - type.instanceBuffer[i]) < 0.0001))
        }
        manager.onFrame(1, start + 650)
        for (const [index, type] of types.entries()) {
            assert.deepEqual(type.instanceBuffer, restingTransforms[index].m)
        }
        assert.equal(manager.animatingItems.size, 0)
        assert.equal(footprints.length, 4)
        checkHeight()
    } finally {
        engine.dispose()
    }
})
