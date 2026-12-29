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
        const makeChunk = (x, z) => ({x, z,
            grid: {startX: x - .5, startZ: z - .5, row: 33, columns: 33, subdivisions: 1,
                heights: new Float32Array(33 * 33).fill(9)},
            rock: {positions: new Float32Array([413.28, 9, 126.51]), surface: new Float32Array(4)},
        })
        const chunks = [makeChunk(384, 96), makeChunk(384, 128)]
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
        const positions = () => visible().flatMap(mesh => mesh.thinInstanceGetWorldMatrices().map(m => m.getTranslation()))
        assert.equal(positions().length, 7)
        assert.equal(equipment.size, 9)
        assert.equal(withPaleContacts(3, chunks[0], origin), chunks[0].rock)
        assert.ok(withPaleContacts(2, chunks[0], origin).surface[3] > 0)
        assert.equal(chunks[0].rock.surface[3], 0)

        // Stream the whole passage, including both side branches, then unload the entrance.
        const entrance = chunks.slice()
        for (let x = 352; x <= 448; x += 32) for (let z = 96; z <= 352; z += 32) {
            if (!chunks.some(chunk => chunk.x === x && chunk.z === z)) chunks.push(makeChunk(x, z))
        }
        show(2, true)
        assert.equal(visible().length, 10)
        assert.equal(positions().length, 31)
        assert.equal(equipment.size, 40)
        const {decode} = require('fast-png')
        const map = decode(readFileSync('../../server/darkenlight_server/assets/maps/1001_map_terrain.png'))
        const {cavernTerrainIdFromRgb, cavernTerrainRows} = loadTsWithStubs('../../server/darkenlight_server/src/world/cavernTerrain.ts')
        for (const {x, y, z} of [...positions(), ...Array.from(equipment, item => item.position)]) {
            const i = (Math.round(z) * map.width + Math.round(x)) * map.channels
            const tile = cavernTerrainIdFromRgb(map.data[i], map.data[i + 1], map.data[i + 2])
            assert.equal(tile, cavernTerrainRows[2].floor.id, `Expected ice at ${x}, ${z}`)
            assert.ok(Number.isFinite(y))
        }
        const bodies = positions()
        const loose = [...equipment].filter(({position}) =>
            bodies.every(p => Math.hypot(position.x - p.x, position.z - p.z) > 4))
        assert.equal(loose.length, 14)
        const axes = loose.map(({quaternion}) => core.Vector3.Up().applyRotationQuaternion(quaternion).y)
        assert.equal(axes.filter(y => Math.abs(y) > .01).length, 9)
        assert.ok(axes.some(y => y > .01) && axes.some(y => y < -.01))
        for (const weapon of equipment) {
            assert.ok(weapon.frostContact.x > 0)
            assert.ok(Math.abs(weapon.frostContact.y - (weapon.position.y - 9)) < 1e-6)
        }
        assert.equal(new Set(visible().map(mesh => mesh.material)).size, 2)
        assert.ok(positions().every(p => p.y < 9))
        for (const chunk of entrance) remains.setActive(2, chunk, origin, false)
        assert.equal(positions().length, 24)
        assert.equal(equipment.size, 31)
        show(2, false)
        assert.equal(visible().length, 0)
        assert.equal(equipment.size, 0)
    } finally {
        engine.dispose()
    }
})
