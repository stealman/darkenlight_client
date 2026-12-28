const assert = require('node:assert/strict')
const {test} = require('node:test')
const vue = require('vue')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('Static Objects cycles the clicked footprint and edits only the chosen prop after refresh', async () => {
    const lamp = {type: 263, position: {x: 4, z: 8}, status: {lightRange: 7}, getSizeX: () => 1, getSizeZ: () => 1}
    const base = {...lamp, type: 334, status: {facing: '-X'}}
    const tomb = {...lamp, type: 323, position: {x: 4, z: 7}, getSizeZ: () => 2}
    let stack = [base, lamp, tomb]
    const statics = {
        objectsRevision: vue.ref(1),
        staticsByTile: new Map([['4;8', new Set([base, lamp])], ['4;7', new Set([tomb])]]),
        getObjectsOnTile: (x, z) => x === 4 && z === 8 ? stack : [],
    }
    const sent = []
    const map = Array.from({length: 10}, () => Array.from({length: 10}, () => ({type: 53})))
    const deps = {
        vue, './GM': {}, '@babylonjs/core': require('babylonjs'),
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => map}},
        '@/babylon/scene/renderer': {Renderer: {environmentType: 'indoor'}},
        '@/data/myPlayer': {MyPlayer: {worldId: 2}},
        '@/babylon/gm/GmSceneManager': {GMSceneManager: {hoverBlockMarker: {position: lamp.position},
            showSelectedStaticTiles() {}, setHoverBlockMarkerFootprint() {}}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: statics},
        '@/babylon/world/statics/staticsCodebook': {StaticObjectsCodebook: new Map()},
        '@/network/connector': {Connector: {sendMessage: m => sent.push(m)}},
        '@/network/messages': {GMStaticObjectChange: class {
            constructor(changeType, data) { this.changeType = changeType; this.data = data }
        }},
        '@game/npc/guardUniform': {defaultGuardWeapon: () => ({})},
        '@game/world/statics/ruins': loadTsWithStubs('../../server/darkenlight_server/src/world/statics/ruins.ts'),
        '@game/world/statics/primitiveCamp': {primitiveCampInfo: new Map()},
        '@game/world/statics/staticContainers': loadTsWithStubs('../../server/darkenlight_server/src/world/statics/staticContainers.ts'),
        '@game/world/statics/humanRemains': loadTsWithStubs('../../server/darkenlight_server/src/world/statics/humanRemains.ts'),
        '@game/world/statics/stoneObstacle': {normalizeStoneObstacleRequirements: () => ({})},
        '@game/world/statics/cavernCrystal': loadTsWithStubs('../../server/darkenlight_server/src/world/statics/cavernCrystal.ts', {
            '../cavernTerrain': loadTsWithStubs('../../server/darkenlight_server/src/world/cavernTerrain.ts'),
        }),
        '@game/world/statics/spiderNest': require('../../../server/darkenlight_server/src/world/statics/spiderNest.ts'),
        '@game/world/statics/timberBeam': {normalizeTimberBeamTransform: () => ({})},
        './gmSelectionFootprints': loadTsWithStubs('src/gm/gmSelectionFootprints.ts'),
    }
    deps['./gmObjectTypes'] = loadTsWithStubs('src/gm/gmObjectTypes.ts', deps)
    deps['./gmStaticTools'] = loadTsWithStubs('src/gm/gmStaticTools.ts', deps)
    const gm = Object.assign(deps['./GM'], loadTsWithStubs('src/gm/GM.ts', deps))
    const {GMManager: editor, pickedStaticObjects, pickedStaticIndex} = gm
    editor.tab = gm.GmTabs.STATICS_EDIT
    for (const object of [base, lamp, tomb, base]) {
        editor.onLeftClickEvent()
        await vue.nextTick()
        assert.equal(editor.editingStatic.value, object)
        assert.equal(pickedStaticObjects.value[pickedStaticIndex.value], object)
    }
    editor.beginStaticEdit(pickedStaticObjects.value[1], editor.staticPickTile.value)
    await vue.nextTick()
    assert.equal(editor.lightRange.value, 7)
    assert.equal(sent.length, 0)
    const refreshed = {...lamp}
    stack = [base, tomb, refreshed]
    statics.staticsByTile.set('4;8', new Set([base, refreshed]))
    statics.objectsRevision.value++
    assert.equal(pickedStaticIndex.value, 2)
    editor.lightRange.value = 6
    await vue.nextTick()
    assert.equal(sent.length, 1)
    assert.deepEqual(sent[0].data, [{x: 4, z: 8, type: 263, meta: {lightRange: 6}}])
    editor.clearStaticSelection()
    assert.deepEqual(pickedStaticObjects.value, [])

    editor.gmPanelVisible.value = true
    for (const type of [...deps['@game/world/statics/humanRemains'].humanRemains.keys(),
        ...deps['@game/world/statics/staticContainers'].staticContainers.keys()]) {
        assert.ok(deps['./gmObjectTypes'].GENERAL_STATIC_IDS.has(type))
        editor.selectedStatic.value = type
        editor.campObjectFacing.value = '-X'
        editor.onLeftClickEvent()
        assert.equal(sent.at(-1).changeType, 'ADD_OBJECT')
        assert.deepEqual(sent.at(-1).data[0], {x: 4, z: 8, type, meta: {facing: '-X'}})
        const prop = {...lamp, type, status: {facing: '+X'}}
        stack = [prop]
        editor.beginStaticEdit(prop, {x: 4, z: 8})
        await vue.nextTick()
        assert.equal(editor.campObjectFacing.value, '+X')
        editor.campObjectFacing.value = '-Z'
        await vue.nextTick()
        assert.equal(sent.at(-1).changeType, 'UPDATE_OBJECT')
        assert.deepEqual(sent.at(-1).data[0], {x: 4, z: 8, type, meta: {facing: '-Z'}})
        editor.clearStaticSelection()
    }
    for (const type of [241, 242]) {
        assert.equal(editor.createStaticData(4, 8, type).meta.allowWaiting, false)
        const fire = {...lamp, type, status: {lightRange: 6, allowWaiting: true}}
        stack = [fire]
        editor.beginStaticEdit(fire)
        await vue.nextTick()
        assert.equal(editor.allowWaiting.value, true)
        for (const allowWaiting of [false, true]) {
            editor.allowWaiting.value = allowWaiting
            await vue.nextTick()
            assert.equal(sent.at(-1).changeType, 'UPDATE_OBJECT')
            assert.deepEqual(sent.at(-1).data, [{x: 4, z: 8, type, meta: {allowWaiting}}])
        }
        editor.clearStaticSelection()
    }
    const sentBeforeCrystal = sent.length
    editor.selectedStatic.value = 264
    editor.onLeftClickEvent()
    assert.equal(sent.length, sentBeforeCrystal, 'cannot mount a crystal in open space')
    map[4][8].type = 54
    editor.crystal.crystalColor = '#ffc166'
    editor.onLeftClickEvent()
    const [add] = sent.at(-1).data
    assert.deepEqual(add.meta, {crystalSize: 3, crystalHeight: 3, crystalColor: '#ffc166', lightIntensity: 0, lightRange: 0,
        crystalPlacement: 'wall', crystalLightHeight: 0})
    const crystal = {...lamp, type: 264, status: add.meta}
    stack = [crystal]
    editor.consumePlacedWallObject(crystal)
    await vue.nextTick()
    assert.equal(editor.editingStatic.value, crystal)
    editor.crystal.lightRange = 7
    editor.crystal.crystalHeight = 4
    editor.crystal.crystalSize = 5
    await vue.nextTick()
    assert.deepEqual(sent.at(-1).data[0].meta, {lightRange: 7, crystalSize: 5, crystalHeight: 4})
    editor.crystal.lightRange = 0
    await vue.nextTick()
    assert.deepEqual(sent.at(-1).data[0].meta, {lightRange: 0})
    assert.equal(editor.lightRange.value, 6, 'regular lights keep separate settings')
    editor.setCrystalPlacement('wallBase')
    editor.crystal.crystalLightHeight = 3.5
    await vue.nextTick()
    assert.deepEqual(sent.at(-1).data[0].meta, {crystalPlacement: 'wallBase', crystalLightHeight: 3.5})
    const before = sent.length
    editor.setCrystalPlacement('floor')
    assert.equal(editor.movingStatic.value, true)
    editor.toggleSelectionMove()
    assert.equal(editor.crystalPlacement, 'wallBase')
    editor.setCrystalPlacement('floor')
    await vue.nextTick()
    assert.equal(sent.length, before)
    deps['@/babylon/gm/GmSceneManager'].GMSceneManager.hoverBlockMarker.position = {x: 5, z: 8}
    editor.onLeftClickEvent()
    assert.equal(sent.at(-1).changeType, 'MOVE_OBJECT')
    assert.deepEqual(sent.at(-1).data[0], {x: 4, z: 8, type: 264, toX: 5, toZ: 8, crystalPlacement: 'floor'})
    editor.consumePlacedWallObject({...crystal, position: {x: 5,z: 8}, status: {...add.meta, crystalPlacement: 'floor'}})
    assert.equal(editor.crystalPlacement, 'floor')
})
