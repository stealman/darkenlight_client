const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('ice passage streams static Pale poses and loose weapons with their owning chunks', async () => {
    const core = await import('@babylonjs/core')
    await import('@babylonjs/loaders/glTF/index.js')
    const {PBRCustomMaterial} = await import('@babylonjs/materials')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const equipment = new Set()
    const template = {scale: core.Vector3.One()}
    const {PaleRemains, withPaleContacts} = loadTsWithStubs('src/babylon/world/paleRemains.ts', {
        '@babylonjs/core': core,
        '@babylonjs/materials': {PBRCustomMaterial},
        '@/babylon/modelAssetUrl': {modelAssetUrl: path => path.endsWith('.glb')
            ? 'data:;base64,' + readFileSync('public' + path).toString('base64') : path},
        '@/babylon/scene/lights': {Lights: {registerSharedLightMesh() {}}},
        '@/babylon/monsters/codebook/monsterTemplates': {
            MonsterTemplates: {PALE_SOLDIER: template, PALE_WATCHER: template}, PALE_SIZE: 1.1,
        },
        '@/data/items/item': {EquipSlotModelsCb: new Proxy({}, {get: (_, modelId) => ({modelId})})},
        '@/babylon/item/equipManager': {EquipManager: {
            getItemType: id => id, addThinInstance: item => equipment.add(item), removeThinInstance: item => equipment.delete(item),
        }},
        './cavernChunks': loadTsWithStubs('src/babylon/world/cavernChunks.ts'),
    })
    try {
        const remains = new PaleRemains(new core.TransformNode('world', scene))
        const origin = new core.Vector3(64, 0, 0)
        const chunks = [96, 128].map(z => ({x: 384, z,
            grid: {startX: 383.5, startZ: z - .5, row: 33, columns: 33, subdivisions: 1,
                heights: new Float32Array(33 * 33).fill(9)},
            rock: {positions: new Float32Array([413, 9, 126.75]), surface: new Float32Array(4)},
        }))
        const show = (world, active) => chunks.forEach(chunk => remains.setActive(world, chunk, origin, active))
        const visible = () => scene.meshes.filter(mesh => mesh.isEnabled())
        show(3, true)
        assert.equal(equipment.size, 0)
        assert.equal(remains.loading, undefined)
        show(2, true)
        show(2, false)
        await remains.loading
        assert.equal(scene.meshes.length, 10)
        assert.equal(scene.skeletons.length, 0)
        assert.equal(scene.animationGroups.length, 0)
        assert.equal(visible().length, 0)
        assert.equal(equipment.size, 0)
        for (const mesh of scene.meshes) {
            assert.ok(mesh.isVerticesDataPresent('color') && mesh.isVerticesDataPresent('uv'))
            assert.equal(mesh.isPickable, false)
            assert.equal(mesh.material.needAlphaBlendingForMesh(mesh), false)
        }
        show(2, true)
        show(2, true)
        assert.equal(visible().length, 5)
        assert.equal(equipment.size, 5)
        for (const weapon of equipment) {
            assert.ok(weapon.frostContact.x > 0)
            assert.ok(Number.isFinite(weapon.frostContact.y))
        }
        assert.equal(new Set(visible().map(mesh => mesh.material)).size, 2)
        for (const mesh of visible()) {
            assert.equal(mesh.thinInstanceCount, 1)
            assert.ok(mesh.thinInstanceGetWorldMatrices()[0].getTranslation().y < 9)
        }
        assert.equal(withPaleContacts(3, chunks[0], origin), chunks[0].rock)
        assert.ok(withPaleContacts(2, chunks[0], origin).surface[3] > 0)
        assert.equal(chunks[0].rock.surface[3], 0)
        show(2, false)
        assert.equal(visible().length, 0)
        assert.equal(equipment.size, 0)
    } finally {
        engine.dispose()
    }
})
