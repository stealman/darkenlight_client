const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('cavern blood splats follow the streamed floor and are enabled in the cavern shader', () => {
    class Vector3 {
        constructor(x, y, z) {
            Object.assign(this, {x, y, z})
        }
    }

    const uploads = []
    let floorY
    const cavern = {
        surfaceRevision: 0,
        sampleWalkSurface: () => floorY,
        sampleSurfaceRange(minX, minZ, maxX, maxZ, range) {
            assert.ok(minX < 0.2 && maxX > 0.2 && minZ < 0.3 && maxZ > 0.3)
            range.min = 1.3
            range.max = 1.8
            return true
        },
    }
    const Settings = {isDetalLevelLow: () => false, isDetalLevelHigh: () => false}
    const shader = loadTsWithStubs('src/babylon/world/fightSplatShader.ts')
    const {FightSplatsRenderer: renderer} = loadTsWithStubs('src/babylon/world/fightSplatsRenderer.ts', {
        '@babylonjs/core': {Vector3},
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => [[{totalHeight: 1}]]}},
        '@/settings/settings': {Settings},
        './buildings/buildingManager': {BuildingManager: {getFloorHeightAtTile: () => 0, hasFloorAtTile: () => false}},
        './stepMarksRenderer': {StepMarksRenderer: {field: {updateSplats: splats => {
            uploads.push(splats.map(({pos, type, surfaceDepth}) => [pos.x, pos.y, pos.z, type, surfaceDepth]))
        }}}},
        './terrainManager': {TerrainManager: {currentCavern: cavern}},
        './fightSplatShader': shader,
    })
    const time = Date.now()
    renderer.consumeSplats([{x: '0.2', z: '0.3', tp: 2, s: 2, lp: 0}])
    renderer.update(time)
    assert.deepEqual(uploads, [[[0.2, 1, 0.3, 2, undefined]]])

    floorY = 1.48
    cavern.surfaceRevision++
    renderer.update(time)
    renderer.update(time)
    assert.deepEqual(uploads, [[[0.2, 1, 0.3, 2, undefined]], [[0.2, 1.8, 0.3, 2, 0.5]]])

    renderer.consumeSplats([{x: '0.2', z: '0.3', tp: 9, s: 3, lp: 0}])
    renderer.update(time)
    assert.deepEqual(uploads.at(-1), [[0.2, 1.8, 0.3, 2, 0.5], [0.2, 1.8, 0.3, 9, 0.5]])

    const {TerrainStepField} = loadTsWithStubs('src/babylon/world/terrainStepField.ts', {
        '@/settings/settings': {Settings}, './fightSplatShader': shader,
    })
    const material = {
        CustomParts: {}, AddUniform() {}, AttachAfterBind() {},
        Fragment_Definitions() {}, Fragment_Before_Lights() {}, Fragment_Custom_MetallicRoughness() {},
    }
    const uniforms = new Map()
    const field = Object.create(TerrainStepField.prototype)
    field.splatsActive = true
    field.configure(material, {soil: '1.0', cavern: true})
    material.AttachAfterBind(null, {
        setTexture() {}, setFloat2() {}, setFloat: (name, value) => uniforms.set(name, value),
    })
    assert.equal(uniforms.get('terrainSplatsActive'), 1)

    renderer.clearWorld()
    assert.deepEqual(uploads.at(-1), [])
})
