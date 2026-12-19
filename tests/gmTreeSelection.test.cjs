const assert = require('node:assert/strict')
const {test} = require('node:test')
const core = require('babylonjs')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('Biome clicks select and delete a tree by its crown beyond the trunk tile', async () => {
    const {Matrix, Observable, PointerEventTypes, Ray, Vector3} = core
    const babylon = {'@babylonjs/core': core}
    const base = 'src/babylon/world/'
    const load = (file, stubs, localModules) => loadTsWithStubs(base + file, {...babylon, ...stubs}, localModules)
    const model = {shapes: new Map([['wood6', [{matrix: Matrix.Translation(2, 4, 0), radius: .3, taper: 1}]]])}
    const variant = {yaw: Math.PI / 2, height: 5, models: {LOW: model}}
    const offsets = new Map()
    const treeAppearance = require('../../../server/darkenlight_server/src/world/treeAppearance.ts')
    const {TreeManager} = load('treeManager.ts', {
        '@/babylon/geometryUtils': loadTsWithStubs('src/babylon/geometryUtils.ts', babylon),
        '@/data/myPlayer': {MyPlayer: {worldId: 1}},
        '@/data/worldAreaManager': {WorldAreaManager: {worldId: -1}},
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => []}},
        '@/settings/settings': {Settings: {detailLevel: {name: 'LOW'}}},
        '@game/world/treeAppearance': treeAppearance,
        './statics/staticVariation': {createStaticVariation: () => ({unit: () => 0})},
        './trees/treeGenerator': {TreeVariants: class {warmUp() {} get() { return variant }}},
        './trees/treeGroundSurface': {createTreeSnowFootprint: () => ({})},
        './trees/treeRenderer': {TreeRenderer: class {setYOffset(id, offset) { offsets.set(id, offset) }}},
    }, ['./collisionGrid', './trees/treeSpecies', './trees/treeRevealBounds'])
    await TreeManager.initialize({onDisposeObservable: new Observable()}, null)
    TreeManager.addTree({x: 10, z: 12, type: 17, level: 4, size: 2})
    const tree = TreeManager.getTreeAt(10, 12)
    TreeManager.visibleTrees.push(tree)

    const messages = []
    const marker = {position: Vector3.Zero(), enabled: false, isEnabled() { return this.enabled },
        setEnabled(enabled) { this.enabled = enabled }}
    const dependencies = {
        ...babylon,
        vue: require('vue'),
        '@/babylon/gm/GmSceneManager': {GMSceneManager: {hoverBlockMarker: marker, updateHoverBlockMarker(x, z) {
            marker.position.set(Math.round(x), 0, Math.round(z))
            return true
        }}},
        '@/babylon/world/treeManager': {TreeManager},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {updateSelectionPreview() {}}},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {updateSelectionPreview() {}}},
        '@/data/myPlayer': {MyPlayer: {isDead: {value: false}}},
        '@/data/storyManager': {StoryManager: {blocked: {value: false}, interactionBlocked: {value: false}}},
        '@/gm/worldAreaPreview': {WorldAreaPreview: {handlePointer: () => false, update() {}}},
        '@/network/connector': {Connector: {sendMessage: message => messages.push(message.d)}},
        '@/network/messages': {GMStaticObjectChange: class {
            constructor(changeType, data) { this.d = {changeType, data} }
        }},
        '@game/world/statics/stoneObstacle': {normalizeStoneObstacleRequirements: () => ({})},
        '@game/world/statics/spiderNest': require('../../../server/darkenlight_server/src/world/statics/spiderNest.ts'),
        '@game/world/statics/timberBeam': {normalizeTimberBeamTransform: () => ({})},
    }
    const {GMManager, GmTabs} = loadTsWithStubs('src/gm/GM.ts', dependencies)
    const {Controller} = loadTsWithStubs('src/controlls/controller.ts', {
        ...dependencies, '@/gm/GM': {GMManager, GmTabs},
    })
    GMManager.tab = GmTabs.BIOME_EDIT
    GMManager.gmPanelVisible.value = true
    GMManager.consumeLeftClickEvents = true
    const crownZ = tree.position.z - 2 * tree.placement.size
    const pick = {hit: true, distance: 10, pickedPoint: new Vector3(10, 0, crownZ),
        ray: new Ray(new Vector3(10, 10, crownZ), new Vector3(0, -1, 0))}
    const scene = {
        getEngine: () => ({getRenderingCanvas: () => null}),
        onDisposeObservable: new Observable(),
        onPointerObservable: new Observable(),
        pick: () => pick,
    }
    Controller.initializeController(scene)
    const click = () => scene.onPointerObservable.notifyObservers({type: PointerEventTypes.POINTERDOWN,
        event: {pointerType: 'mouse', buttons: 1, button: 0}})

    pick.distance = 1
    click()
    assert.equal(GMManager.editingTree.value, null, 'the tree is behind an opaque scene hit')
    pick.distance = 10
    click()
    assert.deepEqual(GMManager.editingTree.value, {x: 10, z: 12})
    assert.equal(GMManager.treeLevel.value, 4)
    GMManager.onFrame(1, 50)
    GMManager.onFrame(1, 250)
    assert.ok(offsets.get(tree.placement.id) > .15, 'the selected tree bounces')

    GMManager.editingTree.value = null
    GMManager.onFrame(1, 300)
    assert.equal(offsets.get(tree.placement.id), 0, 'deselecting restores the tree height')
    GMManager.selectedTree.value = GMManager.selectedShrub.value = -1
    click()
    assert.deepEqual(messages, [{changeType: 'REMOVE_TREE', data: [{x: 10, z: 12}]}])
})
