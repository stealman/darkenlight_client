const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('equipment and stackable drops play immediately at the throw position', async () => {
    const babylon = await import('@babylonjs/core')
    const itemSounds = []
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
            playDropFullItemSound: (position, ...args) => itemSounds.push(['full', position.x, ...args]),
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
        {id: -1, pos: {x: 6, z: 8}, dropFrom, gold: 10},
    ])
    assert.deepEqual(itemSounds, [['small', 4], ['full', 5], ['small', 12]])
    assert.equal(manager.items[0].dropping, true)
    assert.equal(manager.items[1].dropping, true)
    assert.equal(manager.items.find(item => item.id === 7).dropping, false)
    assert.deepEqual(goldSounds, [])
    manager.items[0].onFrame(1, Date.now() + 200)
    assert.equal(manager.items[0].dropSpinAngle, 0)
    const afterLanding = Date.now() + 1000
    manager.items[0].onFrame(1, afterLanding)
    manager.items[1].onFrame(1, afterLanding)
    assert.equal(itemSounds.length, 3)
    manager.items.at(-1).onFrame(1, 1000)
    assert.deepEqual(goldSounds, [4])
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
