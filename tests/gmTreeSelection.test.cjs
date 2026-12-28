const assert = require('node:assert/strict')
const {test} = require('node:test')
const core = require('babylonjs')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('axe labels use localized species names only on higher-level trees', () => {
    const species = loadTsWithStubs('src/babylon/world/trees/treeSpecies.ts')
    const locales = {cs: require('../src/i18n/locales/cs.json'), en: require('../src/i18n/locales/en.json')}
    let locale = 'cs', equipped = false
    const tree = {position: core.Vector3.Zero(), visualHeight: 4, type: 19, level: 2}
    const {TreeLevelOverlay} = loadTsWithStubs('src/gui/gm/treeLevelOverlay.ts', {
        '@babylonjs/core': core,
        '@/babylon/world/trees/treeSpecies': species,
        '@/babylon/world/treeManager': {TreeManager: {visibleTrees: [tree, {...tree, level: 1}]}},
        '@/i18n': {getLocale: () => locale, t: key => key.split('.').reduce((data, k) => data[k], locales[locale])},
        '@/data/myPlayer': {MyPlayer: {myChar: {getWeapon: () => equipped ? {hasWeaponTag: () => true} : null}}},
        '@/data/items/item': {WeaponTags: {GREAT_AXE: 'GREAT_AXE'}},
        '@/utils/viewport': {ViewportManager: {getPositionOnScreen: point => point}},
    })
    const labels = []
    const ctx = {save() {}, restore() {}, strokeText() {}, fillText: label => labels.push(label)}
    TreeLevelOverlay.onFrame(ctx)
    assert.deepEqual(labels, [])
    equipped = true
    TreeLevelOverlay.onFrame(ctx)
    locale = 'en'
    TreeLevelOverlay.onFrame(ctx)
    assert.deepEqual(labels, ['Rozkvetlá třešeň', 'Cherry Blossom'])
})

test('Biome clicks pick crowns for tree edits and use ground tiles for moves and thickets', async () => {
    const {Matrix, Observable, PointerEventTypes, Ray, Vector3} = core
    const babylon = {'@babylonjs/core': core}
    const base = 'src/babylon/world/'
    const load = (file, stubs, localModules) => loadTsWithStubs(base + file, {...babylon, ...stubs}, localModules)
    const model = {shapes: new Map([['wood6', [{matrix: Matrix.Translation(2, 4, 0), radius: .3, taper: 1}]]])}
    const variant = {yaw: Math.PI / 2, height: 5, models: {LOW: model}}
    const offsets = new Map()
    const treeAppearance = require('../../../server/darkenlight_server/src/world/treeAppearance.ts')
    const {TreeManager} = load('treeManager.ts', {
        '@/babylon/world/worldRenderer': {WorldRenderer: {towerCutouts: null}},
        '@/babylon/geometryUtils': loadTsWithStubs('src/babylon/geometryUtils.ts', babylon),
        '@/data/myPlayer': {MyPlayer: {worldId: 1}},
        '@/data/worldAreaManager': {WorldAreaManager: {worldId: -1}},
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => []}},
        '@/settings/settings': {Settings: {detailLevel: {name: 'LOW'}}},
        '@game/world/treeAppearance': treeAppearance,
        './statics/staticVariation': {createStaticVariation: () => ({unit: () => 0})},
        './trees/treeGenerator': {TreeVariants: class {warmUp() {} get() { return variant }}},
        './trees/treeGroundSurface': {createTreeSnowFootprint: () => ({})},
        './trees/greyveinThorn': {GreyveinThornBatch: {reveal: {}, occludesView: () => false}},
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
        './gmSelectionFootprints': loadTsWithStubs('src/gm/gmSelectionFootprints.ts'),
        '@/babylon/world/statics/staticsCodebook': {StaticObjectsCodebook: new Map([[181, {size: 3}]])},
        '@/babylon/gm/GmSceneManager': {GMSceneManager: {hoverBlockMarker: marker,
            setHoverBlockMarkerFootprint(tiles) { marker.tiles = tiles },
            updateHoverBlockMarker(x, z) {
                marker.position.set(Math.round(x), 0, Math.round(z))
                return true
            }}},
        '@/babylon/world/treeManager': {TreeManager},
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => ({10: {10: {type: 4}, 12: {type: 4}}})}},
        '@/babylon/world/terrainRoofShape': {WATER_BLOCK_TYPE: 50},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {updateSelectionPreview() {}}},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {updateSelectionPreview() {}}},
        '@/data/myPlayer': {MyPlayer: {isDead: {value: false}}},
        '@/data/storyManager': {StoryManager: {blocked: {value: false}, interactionBlocked: {value: false}}},
        '@/gm/worldAreaPreview': {WorldAreaPreview: {handlePointer: () => false, update() {}}},
        '@/gm/GmSpawns': {GMSpawns: {selectedSpawn: {value: null}}},
        '@/gm/GmFoggyAreas': {GMFoggyAreas: {selectedArea: {value: null}}},
        './gmEntityCommands': {gmEntityCommands: {selectedNpc: {value: null}, selectedBot: {value: null}}},
        '@/network/connector': {Connector: {sendMessage: message => messages.push(message.d)}},
        '@game/npc/guardUniform': loadTsWithStubs('../../server/darkenlight_server/src/npc/guardUniform.ts'),
        '@/network/messages': {GMStaticObjectChange: class {
            constructor(changeType, data) { this.d = {changeType, data} }
        }},
        '@game/world/statics/stoneObstacle': {normalizeStoneObstacleRequirements: () => ({})},
        '@game/world/statics/cavernCrystal': loadTsWithStubs('../../server/darkenlight_server/src/world/statics/cavernCrystal.ts'),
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
    const view = new Ray(new Vector3(10, 30, crownZ), new Vector3(0, -1, 0), 1)
    assert.equal(TreeManager.occludesView(view), false, 'a tree beyond the monster does not cover it')
    view.length = 30
    assert.equal(TreeManager.occludesView(view), true, 'the rotated crown is between the camera and monster')
    view.origin.x += 5
    assert.equal(TreeManager.occludesView(view), false, 'the monster is beside the crown')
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

    assert.ok(GMManager.toggleSelectionMove())
    GMManager.onEscape()
    assert.equal(GMManager.movingTree.value, false)
    assert.equal(GMManager.editingTree.value.x, 10)
    GMManager.toggleSelectionMove()
    pick.pickedPoint.z = 12
    click()
    assert.equal(messages.length, 0, 'clicking the same tree keeps move active')
    pick.pickedPoint.z = 10
    click()
    assert.deepEqual(messages.splice(0), [{changeType: 'MOVE_TREE', data: [{x: 10, z: 12, type: 17, toX: 10, toZ: 10}]}])
    assert.equal(GMManager.movingTree.value, false)
    assert.equal(GMManager.editingTree.value, null)
    pick.pickedPoint.z = crownZ
    GMManager.onFrame(1, 300)
    assert.equal(offsets.get(tree.placement.id), 0, 'deselecting restores the tree height')
    GMManager.selectedTree.value = GMManager.selectedShrub.value = -1
    click()
    assert.deepEqual(messages, [{changeType: 'REMOVE_TREE', data: [{x: 10, z: 12}]}])

    GMManager.selectedTree.value = 0
    GMManager.selectedShrub.value = 181
    await dependencies.vue.nextTick()
    assert.equal(marker.tiles.length, 9)
    assert.deepEqual(marker.tiles.at(-1), {x: 2, z: 2})
    pick.pickedPoint.x = pick.ray.origin.x = 16
    pick.pickedPoint.z = pick.ray.origin.z = 10
    click()
    assert.deepEqual(messages.at(-1), {changeType: 'ADD_OBJECT', data: [{x: 16, z: 10, type: 181}]})
    GMManager.selectedShrub.value = 0
    await dependencies.vue.nextTick()
    assert.deepEqual(marker.tiles, [{x: 0, z: 0}])
})
