const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const load = (file, requireModule) => {
    const mod = {exports: {}}
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText
    new Function('exports', 'require', code)(mod.exports, requireModule)
    return mod.exports
}
const environmentMaps = load('../../server/darkenlight_server/src/world/environmentMaps.ts', require)
const cavernRandomization = load('../../server/darkenlight_server/src/world/cavernRandomization.ts', require)
const dependencies = {'@game/world/environmentMaps': environmentMaps, '@game/world/cavernRandomization': cavernRandomization}
const geometry = load('src/data/worldAreas.ts', id => dependencies[id] ?? require(id))
const worldLoading = load('src/gui/worldLoading.ts', require)
const lighting = load('src/babylon/scene/lighting/lightConfig.ts', () => ({
    Color3: class {}, Vector3: class {normalize() {return this}},
}))
const {WorldAreaManager: manager} = load('src/data/worldAreaManager.ts', id =>
    id === './worldAreas' ? geometry : id === '@/gui/worldLoading' ? worldLoading :
        id === '@/babylon/scene/lighting/lightConfig' ? lighting : require(id))
const areas = [
    {id: 1, name: 'Island', points: [0,0,20,0,20,20,0,20]},
    {id: 2, name: 'Town', parentId: 1, points: [5,5,10,5,10,10,5,10]},
]
const start = () => {manager.resetLocation(); manager.setWorld(1, areas, 0, 'Continent')}
test('boundary hopping displays only the current area after five seconds, including while stationary', () => {
    start()
    manager.updateLocation(1, 1, 1, 0)
    const first = manager.announcement.value.sequence
    manager.updateLocation(1, 6, 6, 1000)
    manager.updateLocation(1, 1, 1, 2000)
    manager.updateLocation(1, 6, 6, 3000)
    manager.updateLocation(1, 6, 6, 4999)
    assert.equal(manager.announcement.value.sequence, first)
    manager.updateLocation(1, 6, 6, 5000)
    assert.equal(manager.announcement.value.name, 'Town')
    assert.equal(manager.announcement.value.sequence, first + 1)
    manager.updateLocation(1, 6, 6, 10000)
    assert.equal(manager.announcement.value.sequence, first + 1)
})
test('leaving all areas queues the world name and respects cooldown', () => {
    start(); manager.updateLocation(1, 1, 1, 0)
    const first = manager.announcement.value.sequence
    manager.updateLocation(1, 6, 6, 1000)
    manager.updateLocation(1, 30, 30, 4000)
    manager.updateLocation(1, 30, 30, 5000)
    assert.equal(manager.announcement.value.name, 'Continent')
    assert.equal(manager.announcement.value.sequence, first + 1)
    manager.updateLocation(1, 6, 6, 6000)
    assert.equal(manager.announcement.value.name, 'Continent')
    manager.updateLocation(1, 6, 6, 10000)
    assert.equal(manager.announcement.value.name, 'Town')
    assert.equal(manager.announcement.value.sequence, first + 2)
})
test('cooldown survives world changes and resets for a new session', () => {
    start(); manager.updateLocation(1, 1, 1, 0)
    const first = manager.announcement.value.sequence
    manager.setWorld(2, areas)
    manager.updateLocation(2, 6, 6, 1000)
    assert.equal(manager.announcement.value, null)
    manager.updateLocation(2, 6, 6, 5000)
    assert.equal(manager.announcement.value.sequence, first + 1)
    manager.resetLocation()
    manager.updateLocation(2, 1, 1, 5100)
    assert.equal(manager.announcement.value.name, 'Island')
})

test('initial position outside defined areas shows the world name once', () => {
    start()
    manager.updateLocation(1, 30, 30, 0)
    assert.equal(manager.announcement.value.name, 'Continent')
    const first = manager.announcement.value.sequence
    manager.updateLocation(1, 40, 40, 6000)
    assert.equal(manager.announcement.value.sequence, first)
})

test('area intensity inherits each channel independently and updates without movement', () => {
    manager.resetLocation()
    const mapped = geometry.validateWorldAreas([{...areas[0], nightEnvironmentIntensity: 0},
        {...areas[1], environmentIntensity: 0.4}], 64)
    manager.setWorld(1, mapped, 3, 'Continent', {environmentIntensity: 0.3, nightEnvironmentIntensity: 0.01875})
    const check = (x, day, night, now = 4000) => {
        manager.updateLocation(1, x, x, now)
        assert.deepEqual([manager.environmentIntensity, manager.nightEnvironmentIntensity], [day, night])
    }
    check(6, 0.4, 0, 0)
    check(2, 0.4, 0, 1000)
    check(2, 0.3, 0)
    manager.receive({worldId: 1, revision: 3, areas: mapped, worldLighting: {environmentIntensity: 0.5, nightEnvironmentIntensity: 0.02}})
    check(2, 0.5, 0)
    manager.receive({worldId: 1, revision: 4, areas})
    check(2, 0.5, 0.02)
    manager.setWorld(2, [], 0, 'Cave', {environmentIntensity: 0.12})
    manager.updateLocation(2, 2, 2)
    assert.equal(manager.environmentIntensity, 0.12)
    assert.equal(manager.nightEnvironmentIntensity, lighting.NIGHT_ENVIRONMENT_INTENSITY)
})

test('area lighting eases both channels for three seconds and reverses from the visible values', () => {
    manager.resetLocation()
    manager.setWorld(1, [{...areas[0], environmentIntensity: 1, nightEnvironmentIntensity: 0},
        {...areas[1], environmentIntensity: 0, nightEnvironmentIntensity: 0.5}])
    const check = (x, now, day, night) => {
        manager.updateLocation(1, x, x, now)
        assert.deepEqual([manager.environmentIntensity, manager.nightEnvironmentIntensity], [day, night])
    }
    check(1, 0, 1, 0)
    check(6, 100, 1, 0)
    check(7, 850, 0.84375, 0.078125)
    check(7, 1600, 0.5, 0.25)
    check(1, 1600, 0.5, 0.25)
    check(1, 3100, 0.75, 0.125)
    check(1, 4600, 1, 0)
    check(30, 5000, 1, 0)
    check(30, 8000, lighting.DAY_ENVIRONMENT_INTENSITY, lighting.NIGHT_ENVIRONMENT_INTENSITY)
})

test('a different world cancels the blend and applies its entry area immediately', () => {
    manager.resetLocation()
    manager.setWorld(1, [{...areas[0], environmentIntensity: 0}], 0, 'Cave', {type: 'indoor'})
    manager.updateLocation(1, 30, 30, 0)
    manager.updateLocation(1, 1, 1, 100)
    manager.updateLocation(1, 1, 1, 1600)
    assert.equal(manager.environmentIntensity, 0.06)
    manager.setWorld(2, [{...areas[0], environmentIntensity: 0.9}])
    manager.updateLocation(2, 1, 1, 1600)
    assert.equal(manager.environmentIntensity, 0.9)
    manager.updateLocation(2, 1, 1, 5000)
    assert.equal(manager.environmentIntensity, 0.9)
})

test('environment map changes immediately, inherits from parents and responds to edits while stationary', () => {
    const mapped = [{...areas[0], environmentMap: 'dark-cavern'}, areas[1],
        {id: 3, name: 'Frozen Vault', parentId: 2, points: [7,7,9,7,9,9,7,9], environmentMap: 'ice-cavern'}]
    manager.resetLocation()
    manager.setWorld(1, mapped, 0, 'Continent')
    manager.updateLocation(1, 1, 1, 0)
    assert.equal(manager.environmentMap, 'dark-cavern')
    manager.updateLocation(1, 6, 6, 100)
    assert.equal(manager.environmentMap, 'dark-cavern')
    manager.updateLocation(1, 8, 8, 200)
    assert.equal(manager.environmentMap, 'ice-cavern')
    assert.equal(manager.announcement.value.name, 'Island')
    manager.receive({worldId: 1, revision: 1, areas: mapped.slice(0, 2)})
    manager.updateLocation(1, 8, 8, 300)
    assert.equal(manager.environmentMap, 'dark-cavern')
    manager.updateLocation(1, 30, 30, 400)
    assert.equal(manager.environmentMap, undefined)
})
