const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('clock display counts midnight rollover and preserves day after world resynchronization', () => {
    let now = 0
    const exports = {}
    const dependencies = {
        '@babylonjs/core': {Color3: class {}},
        '@/babylon/scene/lighting/lightConfig': {INITIAL_DAY_NIGHT_PHASE: 0, DEFAULT_DAY_NIGHT_CYCLE_DURATION_MS: 3600000},
    }
    const source = readFileSync(join(__dirname, '../src/babylon/scene/lighting/dayNightLighting.ts'), 'utf8')
    new Function('exports', 'require', 'performance', ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText)(exports, name => dependencies[name] || {}, {now: () => now})
    const host = {sunLight: null}
    exports.resetDayNightLighting(host)
    const sync = {day: 7, phase: 12.5 / 24, cycleDurationMs: 3600000, paused: true}
    exports.synchronizeDayNightCycle(host, sync)
    assert.equal(exports.getGameTimeInfo(host).day, 7)
    assert.equal(exports.getGameTimeInfo(host).time, '12:30')
    now += 100000
    assert.equal(exports.getGameTimeInfo(host).time, '12:30')
    exports.synchronizeDayNightCycle(host, {...sync, phase: 23 / 24, paused: false})
    now += 3600000 / 24
    assert.equal(exports.getGameTimeInfo(host).day, 8)
    assert.equal(exports.getGameTimeInfo(host).time, '00:00')
    exports.synchronizeDayNightCycle(host, {day: 8, phase: 0, cycleDurationMs: 3600000})
    assert.equal(exports.getGameTimeInfo(host).day, 8)
    assert.equal(exports.getGameTimeInfo(host).time, '00:00')
})

test('the shared personal light factor follows the player spotlight through daylight and indoors', async () => {
    const babylon = await import('@babylonjs/core')
    const {NullEngine, Scene, DirectionalLight, SpotLight, Vector3} = babylon
    const dependencies = {'@babylonjs/core': babylon}
    const config = loadTsWithStubs('src/babylon/scene/lighting/lightConfig.ts', dependencies)
    const {resetDayNightLighting, synchronizeDayNightCycle} = loadTsWithStubs('src/babylon/scene/lighting/dayNightLighting.ts', {
        ...dependencies,
        '@/babylon/scene/lighting/lightConfig': config,
        '@/settings/settings': {Settings: {isShadowsEnabled: () => false}, getBrightnessIntensityFactor: () => 1},
        '@/babylon/scene/lighting/lightningEffect': {LightningEffect: {apply() {}}},
    })
    const engine = new NullEngine()
    try {
        const scene = new Scene(engine)
        const host = {
            sunLight: new DirectionalLight('sun', Vector3.Down(), scene),
            personalLight: new SpotLight('player', Vector3.Zero(), Vector3.Down(), Math.PI / 2, 1, scene),
            indoor: false, buildingInteriorBlend: 0,
            getEnvironmentIntensity: () => config.DEFAULT_ENVIRONMENT_INTENSITY,
            updateSharedLightMeshes() {},
            updateActorLightMeshes() {},
        }
        resetDayNightLighting(host)
        const setHour = hour => synchronizeDayNightCycle(host, {day: 1, phase: hour / 24, cycleDurationMs: 3600000, paused: true})
        setHour(0)
        const fullOutdoorIntensity = host.personalLight.intensity
        assert.ok(fullOutdoorIntensity > 0)
        assert.ok(Math.abs(scene.environmentIntensity - .01875) < 1e-10)
        for (const [hour, sun, environment] of [[8, .5, .159375], [12, 1, .30], [18, .5, .159375]]) {
            setHour(hour)
            assert.ok(Math.abs(host.sunLight.intensity - sun) < 1e-10)
            assert.ok(Math.abs(scene.environmentIntensity - environment) < 1e-10)
        }
        for (const [hour, factor] of [[6, 1], [7.375, 0.5], [8, 0], [12, 0], [18, 0], [18.625, 0.5], [19, 1]]) {
            setHour(hour)
            assert.ok(Math.abs(host.personalLightFactor - factor) < 1e-10, `factor at hour ${hour}`)
            assert.equal(host.personalLight.intensity, fullOutdoorIntensity * host.personalLightFactor)
        }
        host.indoor = true
        setHour(12)
        assert.equal(host.personalLightFactor, 1)
        assert.equal(host.sunLight.intensity, 0)
        assert.equal(scene.environmentIntensity, .12)
    } finally {
        engine.dispose()
    }
})
