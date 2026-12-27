const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('a fall crossing its contact frame hits once at the torso, then sinks and releases the clone', async t => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    t.after(() => { scene.dispose(); engine.dispose() })
    let now = 1000
    t.mock.method(Date, 'now', () => now)
    const hits = []
    const bodyContacts = new WeakMap()
    const bodyHighlights = new WeakMap()
    const {MonsterModel, MONSTER_CORPSE_MS} = loadTsWithStubs('src/babylon/monsters/monsterModel.ts', {
        '@babylonjs/core': core,
        '@/babylon/audio/audioManager': {AudioManager: {playDeathRattle() {}}},
        '@/babylon/monsters/monsterLoader': {MonsterLoader: {monsterTemplates: new Map()}},
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {setSkeletonActive() {}}},
        './monsterGroundBlend': {bodyContacts, bodyHighlights},
        '@/babylon/world/stepMarksRenderer': {StepMarksRenderer: {
            addBodyImpact(...args) { hits.push(args); return {height: 2, color: core.Color3.White()} },
        }},
    })
    const parent = {insideView: true, mobType: {}, killedTime: now}
    const model = new MonsterModel({boxHeight: 1.8, deathAnimSpeed: 1}, parent)
    model.node = new core.TransformNode('root', scene)
    model.mesh = new core.Mesh('body', scene)
    model.mesh.parent = model.node
    model.node.position.set(1, 2, 3)
    model.initialized = true
    model.template = {id: 1, selectedEmissiveStrength: .1}
    model.setSelectedVisual(true)
    assert.equal(bodyHighlights.get(model.mesh), .1)
    model.animation = new core.AnimationGroup('source', scene)
    model.skeleton = {prepare() {}, bones: [{name: 'Body', getAbsolutePosition: () => new core.Vector3(2, 2.3, 3)}]}
    model.deadAnim = {
        fromFrame: 300, impactFrame: 365, impactBone: 'Body', actualFrame: 0,
        start() { this.running = true },
        onAnimFrame() { this.actualFrame += 12; this.running = this.actualFrame < 100 },
    }
    model.doDie()
    for (let i = 0; i < 5; i++) model.onAnimFrame()
    assert.equal(hits.length, 0)
    model.onAnimFrame()
    assert.deepEqual(hits, [[2, 2, 3, 1.8]])
    now += 900
    model.onFrame(0.1)
    assert.equal(model.node.position.y, 2)
    for (let i = 0; i < 6; i++) model.onAnimFrame()
    model.onFrame(0.1)
    now += 1000
    model.onFrame(0.1)
    const depth = bodyContacts.get(model.mesh).depth
    assert.ok(depth > 0 && depth < 0.5)
    assert.equal(model.node.position.y, 2 - depth)
    now = parent.killedTime + MONSTER_CORPSE_MS
    model.onFrame(0.1)
    assert.ok(model.node.position.y < 1.2)
    assert.equal(hits.length, 1)
    model.removeFromScene()
    assert.equal(bodyContacts.has(model.mesh), false)
    assert.equal(bodyHighlights.has(model.mesh), false)
})

test('impact clouds follow exposed snow and cavern foot dust, skipping water and raised floors', async () => {
    const core = await import('@babylonjs/core/index.js')
    const tile = {type: 3, totalHeight: 4, snowed: true}
    const Lights = {indoor: false}
    const bursts = []
    class BodyImpactDust {
        constructor(_scene, snow) { this.snow = snow }
        emit(x, y, z, size, amount) { bursts.push([this.snow, y, amount]) }
    }
    const {StepMarksRenderer: effects} = loadTsWithStubs('src/babylon/world/stepMarksRenderer.ts', {
        '@babylonjs/core': core,
        '@game/world/cavernTerrain': loadTsWithStubs('../../server/darkenlight_server/src/world/cavernTerrain.ts'),
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => [[tile]]}},
        '@/babylon/scene/lights': {Lights},
        './buildings/buildingManager': {BuildingManager: {hasFloorAtTile: () => false}},
        './statics/staticsManager': {StaticsManager: {getWalkableHeightAtPoint: () => 0}},
        './terrainManager': {TerrainManager: {currentCavern: {sampleWalkSurface: () => 4.1}}},
        './worldRenderer': {WorldRenderer: {getSnowSurfaceHeight: () => tile.snowed ? 4 : undefined}},
        './cavernDust': {BodyImpactDust},
    }, ['./cavernBiomes'])
    effects.scene = {}
    const impact = (y = 4) => effects.addBodyImpact(0.1, y, 0.1, 1.8)
    const snow = impact()
    assert.equal(impact(5), undefined)
    tile.shallowWater = true
    assert.equal(impact(), undefined)
    tile.shallowWater = tile.snowed = false
    Lights.indoor = true
    const rock = impact()
    assert.ok(snow.color.b > rock.color.b)
    tile.type = 53
    assert.ok(impact().color.r < rock.color.r)
    tile.type = 56
    assert.ok(impact().color.b > rock.color.b)
    tile.type = 59
    assert.equal(impact(), undefined)
    assert.deepEqual(bursts, [[true, 4, 1], [false, 4.1, 1], [false, 4.1, 0.38]])
})
