const {test} = require('node:test')
const assert = require('node:assert/strict')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('selection and attack rings grow gradually above Great Spider size and reset per target', () => {
    const {MonsterTemplates: templates} = loadTsWithStubs('src/babylon/monsters/codebook/monsterTemplates.ts', {
        '@/babylon/utils': {BabylonUtils: {getSymVector: n => ({x: n, y: n, z: n})}},
        '@/babylon/gfx/monsterPersistentEffectTypes': {MonsterPersistentEffectTypes: {}},
    })
    const {Monster} = loadTsWithStubs('src/babylon/monsters/monster.ts')
    const mob = template => Object.assign(Object.create(Monster.prototype), {
        model: {template, getMasterNode: () => undefined}, pos: {x: 0, y: 0, z: 0},
        getRelationToMyPlayer: () => 'ENEMY',
    })
    const player = {offensiveSpellTarget: mob(templates.FIRE_RAT)}
    const {TargetSelector: selector} = loadTsWithStubs('src/gui/overlay/targetSelector.ts', {
        '@babylonjs/core': {VertexBuffer: {UVKind: 'uv'}},
        '@/gui/targettingManager': {TargetingManager: {isTargetVisible: () => true}},
        '@/gui/overlay/partyTarget': {isPartyTarget: () => false},
        '@/data/myPlayer': {MyPlayer: player},
        '@/babylon/world/terrainManager': {TerrainManager: {}},
        '@/babylon/world/worldRenderer': {WorldRenderer: {getSnowSurfaceHeight() {}}},
    })
    const ring = () => ({
        metadata: {}, rotation: {}, setEnabled() {}, updateVerticesData() {},
        position: {copyFrom(pos) {Object.assign(this, pos)}}, scaling: {setAll(n) {this.x = n}},
    })
    selector.selectedMesh = ring()
    selector.attackMesh = ring()
    selector.markerPopTime = 0
    for (const [name, percent] of Object.entries({
        GREAT_SPIDER: 100, VENOMOUS_SPIDER: 105, CAVE_SPIDER: 111, WINTER_SPIDER: 117,
        FROST_SPIDER: 117, ICE_SPIDER: 123, GREAT_SPIDER_HATCHLING: 100, ZOMBIE: 100,
    })) {
        selector.target = mob(templates[name])
        selector.onFrame(350, 1)
        assert.equal(Math.round(selector.selectedMesh.scaling.x * 100), percent, name)
        assert.equal(selector.attackMesh.scaling.x, (1 + .075 * (1 - Math.cos(350 / 160))) * templates.FIRE_RAT.targetMarkerScale)
    }
    assert.ok(templates.FIRE_RAT.targetMarkerScale > 1.2 && templates.FIRE_RAT.targetMarkerScale < 1.25)
})

test('cave selection is independent of the outdoor clock and only lights the selected body', () => {
    const Lights = {indoor: true, daylightFactor: 1}
    const blend = loadTsWithStubs('src/babylon/monsters/monsterGroundBlend.ts', {
        '@babylonjs/core': {MaterialPluginBase: class { _enable() {} }},
        '@/babylon/scene/lights': {Lights},
    })
    const {MonsterModel} = loadTsWithStubs('src/babylon/monsters/monsterModel.ts', {'./monsterGroundBlend': blend})
    const material = Object.freeze({emissiveTexture: {}, emissiveIntensity: 1.35})
    const plugin = new blend.MonsterGroundBlend(material)
    const mesh = {material}, other = {material}
    const model = Object.assign(Object.create(MonsterModel.prototype), {
        initialized: true, template: {selectedEmissiveStrength: .1}, mesh,
        node: {getChildMeshes: () => [mesh]},
    })
    function draw(body) {
        let value
        plugin.hardBindForSubMesh({updateFloat(name, amount) {
            if (name === 'bodyHighlight') value = amount
        }}, null, null, {getRenderingMesh: () => body})
        return value
    }
    assert.equal(draw(mesh), 0)
    model.setSelectedVisual(true)
    assert.equal(draw(mesh), .1)
    assert.equal(draw(other), 0)
    Lights.daylightFactor = 0
    assert.equal(draw(mesh), .1)
    Lights.indoor = false
    assert.equal(draw(mesh), .1)
    Lights.daylightFactor = 1
    assert.equal(draw(mesh), 0)
    Lights.indoor = true
    assert.equal(draw(mesh), .1)
    assert.equal(mesh.material, material)
    model.setSelectedVisual(false)
    assert.equal(draw(mesh), 0)
    assert.equal(mesh.material, material)
})
