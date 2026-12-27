const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')
const vm = require('node:vm')

test('selection follows the same body through shearing and wool regrowth', () => {
    const bodyHighlights = new WeakMap()
    const Renderer = {camera: null}
    let now = 1000
    const exports = {}
    const source = readFileSync(join(__dirname, '../src/babylon/monsters/monsterModel.ts'), 'utf8')
    vm.runInNewContext(ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText, {exports, Date: {now: () => now}, require: name => ({
        '@/babylon/scene/renderer': {Renderer},
        './monsterGroundBlend': {bodyHighlights},
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {invalidate() {}}},
    }[name] || {})})
    const woollyLod = {near: {}, far: {}}
    const makeModel = (woolReadyAt, shornAppearance) => {
        const model = Object.create(exports.MonsterModel.prototype)
        const template = {material: {}, selectedEmissiveStrength: .1, shornAppearance,
            applyDistanceLod(useFar, lod) {
                const geometry = useFar ? lod.far : lod.near
                if (model.mesh.geometry === geometry) return false
                model.mesh.geometry = geometry
                return true
            }}
        Object.assign(model, {initialized: true, parent: {woolReadyAt}, template,
            mesh: {material: template.material, geometry: woollyLod.near}, selected: false})
        model.node = {getChildMeshes: () => [model.mesh]}
        return model
    }
    const shorn = {woollyLod, lod: {near: {}, far: {}}, material: {}}
    const sheep = makeModel(2000, shorn)
    const otherSheep = makeModel(2000)
    let appearanceReady = false
    sheep.isAppearanceReady = () => appearanceReady
    sheep.updateDistanceLod()
    assert.equal(sheep.mesh.geometry, woollyLod.near)
    assert.equal(sheep.mesh.material, sheep.template.material)
    appearanceReady = true
    sheep.updateDistanceLod()
    assert.equal(sheep.mesh.geometry, shorn.lod.near)
    assert.equal(sheep.mesh.material, shorn.material)
    otherSheep.updateDistanceLod()
    assert.equal(otherSheep.mesh.geometry, woollyLod.near)
    assert.equal(otherSheep.mesh.material, otherSheep.template.material)
    sheep.setSelectedVisual(true)
    assert.equal(sheep.mesh.material, shorn.material)
    assert.equal(bodyHighlights.get(sheep.mesh), .1)
    now = 2000
    sheep.updateDistanceLod()
    assert.equal(sheep.mesh.geometry, woollyLod.near)
    assert.equal(bodyHighlights.get(sheep.mesh), .1)
    sheep.setSelectedVisual(false)
    assert.equal(bodyHighlights.has(sheep.mesh), false)
    assert.equal(sheep.mesh.material, sheep.template.material)
})
