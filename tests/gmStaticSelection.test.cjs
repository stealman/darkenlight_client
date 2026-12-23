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
    const deps = {
        vue, './GM': {}, '@babylonjs/core': require('babylonjs'),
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
        '@game/world/statics/stoneObstacle': {normalizeStoneObstacleRequirements: () => ({})},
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
})
