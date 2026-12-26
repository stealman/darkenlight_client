const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('jewelry lands on the ground using two shared 3D batches with independent metal and socket colors', async () => {
    const core = await import('@babylonjs/core')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        const codebook = loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/jewelsCodebook.ts')
        const deps = {
            '@babylonjs/core': core,
            '@babylonjs/materials': await import('@babylonjs/materials'),
            '@/babylon/item/equipManager': {EquipBatchMesh: core.Mesh},
            '@game/character/items/codebook/jewelsCodebook': codebook,
            '@/babylon/scene/lights': {Lights: {addShadowCaster() {}, registerSharedLightMesh() {}}},
            '@/data/items/item': {Item: {fromData: item => item}},
            '@/utils/utils': {Utils: {calculateWalkYPos: () => 1}},
            './worldInstanceBuffers': {warmUpWorldInstanceMaterials() {}},
            './terrainManager': {TerrainManager: {currentCavern: null}},
        }
        const {GroundItemsManager: manager} = loadTsWithStubs('src/babylon/world/groundItemsManager.ts', deps, ['./groundJewels'])
        manager.scene = scene
        await manager.initializeJewels(scene)
        manager.addItems(codebook.JewelsCodebookData.map(piece => ({pos: {x: 2,z: 3},item: {
            id:piece.id, cbType:'J', matId:piece.oreId, slot:piece.slot, atts:{stones:piece.initialStones().join(',')},
            is3DModel:()=>false, isEquippable:()=>true,
        }})))
        manager.visibleItems.push(...manager.items)
        manager.renderItems()
        assert.equal(manager.flatItemTypes.size,0)
        const ring = manager.jewelTypes.get('ring'), pendant = manager.jewelTypes.get('necklace')
        assert.equal(ring.mesh.material,pendant.mesh.material)
        assert.equal(ring.mesh.thinInstanceCount,15)
        assert.equal(pendant.mesh.thinInstanceCount,18)
        assert.deepEqual([...ring.uvBuffer.slice(-6)],[0,1,0,2,0,3])
        assert.deepEqual([...pendant.uvBuffer.slice(-12)],[0,5,0,9,0,13,0,10,0,14,0,15])
        for (const type of [ring,pendant]) {
            assert.ok(type.mesh.getTotalVertices()>100)
            assert.ok(Math.min(...type.corners.map(p=>p.y)) >= -1e-5)
            assert.equal(new Set([...type.uvBuffer.slice(0,24)].filter((_,i)=>!(i%2))).size,12)
            assert.ok([...type.instanceBuffer].every(Number.isFinite))
        }
    } finally { engine.dispose() }
})
