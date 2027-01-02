const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')

function loadModule(path, dependencies) {
    const source = readFileSync(join(__dirname, '../src', path), 'utf8').replaceAll('import.meta.hot', 'undefined')
    const compiled = ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText
    const exports = {}
    new Function('exports', 'require', compiled)(exports, name => dependencies[name]
        || (name === '@game/world/treeAppearance' ? require('../../../server/darkenlight_server/src/world/treeAppearance.ts')
            : name === '@/babylon/world/collisionGrid' ? loadModule('babylon/world/collisionGrid.ts', {}) : {}))
    return exports
}

test('GM tile hover coalesces pointer moves and clicks pick their tile immediately', ({mock}) => {
    mock.timers.enable({apis: ['Date', 'setTimeout'], now: 0})
    mock.method(performance, 'now', () => Date.now())
    const babylon = require('babylonjs')
    const {Observable, PointerEventTypes} = babylon
    const canvas = new EventTarget()
    const picks = []
    const editedTiles = []
    let tile
    const scene = {
        getEngine: () => ({getRenderingCanvas: () => canvas}),
        onDisposeObservable: new Observable(),
        onPointerObservable: new Observable(),
        pick(x, y) {
            picks.push([x, y])
            return {hit: true, pickedPoint: {x, z: y}}
        },
    }
    const GMManager = {
        pictureMode: {value: false},
        gmPanelVisible: {value: true}, tab: 'terrain_edit', consumePointerMoveEvents: true, consumeLeftClickEvents: true,
        groundCoverTool: {value: null}, activeStaticTypes: null, onLeftClickEvent() {editedTiles.push(tile)},
    }
    const buttons = {pointedStone: {}, pointedMineNest: {}, setPointedStone(stone) {this.pointedStone = stone}}
    const {Controller} = loadModule('controlls/controller.ts', {
        '@/gui/guiButtonsManager': {GuiButtonsManager: buttons},
        '@babylonjs/core': babylon,
        '@/data/myPlayer': {MyPlayer: {worldId: 1, isDead: {value: false}}},
        '@/data/storyManager': {StoryManager: {blocked: {value: false}, interactionBlocked: {value: false}}},
        '@/settings/settings': {Settings: {touchEnabled: false}},
        '@/gm/worldAreaPreview': {WorldAreaPreview: {handlePointer: () => false}},
        '@/gm/GM': {GMManager, GmTabs: {BUILDINGS_EDIT: 'buildings_edit'}},
        '@/babylon/gm/GmSceneManager': {GMSceneManager: {updateHoverBlockMarker(x, z) {tile = [x, z]; return true}}},
    })
    Controller.initializeController(scene)

    const pointer = (x, y, buttons = 0) => {
        scene.pointerX = x
        scene.pointerY = y
        scene.onPointerObservable.notifyObservers({
            type: buttons ? PointerEventTypes.POINTERDOWN : PointerEventTypes.POINTERMOVE,
            event: {pointerType: 'mouse', buttons, clientX: x + 100, clientY: y + 100},
        })
    }
    pointer(10, 10)
    for (let x = 11; x <= 30; x++) pointer(x, 10)
    mock.timers.tick(49)
    assert.deepEqual(picks, [[10, 10]])
    mock.timers.tick(1)
    assert.deepEqual(picks, [[10, 10], [30, 10]])

    pointer(40, 10)
    pointer(50, 20, 1)
    assert.deepEqual(editedTiles, [[50, 20]])
    pointer(60, 20)
    canvas.dispatchEvent(new Event('pointerleave'))
    assert.equal(buttons.pointedStone, null)
    assert.equal(buttons.pointedMineNest, null)
    mock.timers.tick(50)
    assert.deepEqual(picks, [[10, 10], [30, 10], [50, 20]])
})

test('the first viewport calculation culls against initialized camera matrices', () => {
    const babylon = require('babylonjs')
    const engine = new babylon.NullEngine({renderWidth: 2560, renderHeight: 1313})
    const scene = new babylon.Scene(engine)
    try {
        const spawn = new babylon.Vector3(951, 9, 996)
        const parent = new babylon.TransformNode('player', scene)
        parent.position.copyFrom(spawn)
        const camera = new babylon.FreeCamera('game', new babylon.Vector3(-12, 12, -12), scene)
        camera.setTarget(new babylon.Vector3(0, -2, 0))
        camera.parent = parent
        const {ViewportManager: viewport} = loadModule('utils/viewport.ts', {
            '@babylonjs/core': babylon,
            '@/data/myPlayer': {MyPlayer: {myChar: {getPositionRounded: () => spawn}}},
        })

        viewport.calculateViewport(camera)
        assert.equal(viewport.isPointInVisibleMatrix(spawn.x, spawn.z, 0, spawn.y, 0, spawn), true)
        assert.equal(viewport.isPointInVisibleMatrix(spawn.x - 45, spawn.z - 45, 0, spawn.y, 0, spawn), false)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('overlay positions use pixel coordinates in the camera viewport', async () => {
    const {FreeCamera, Matrix, NullEngine, Scene, Vector3, Viewport} = await import('@babylonjs/core/index.js')
    const engine = new NullEngine({renderWidth: 1280, renderHeight: 800})
    const scene = new Scene(engine)
    try {
        const camera = new FreeCamera('overlay', Vector3.Zero(), scene)
        camera.setTarget(new Vector3(0, 0, 1))
        camera.viewport = new Viewport(0.125, 0.25, 0.75, 0.5)
        scene.setTransformMatrix(camera.getViewMatrix(), camera.getProjectionMatrix())
        const {ViewportManager} = loadModule('utils/viewport.ts', {
            '@babylonjs/core': {Matrix, Vector3, Viewport},
            '@/babylon/scene/renderer': {Renderer: {scene, engine, camera}},
        })

        ViewportManager.viewportWidth = engine.getRenderWidth()
        ViewportManager.viewportHeight = engine.getRenderHeight()
        const position = ViewportManager.getPositionOnScreen(new Vector3(0, 0, 10))
        assert.equal(position.x, 640)
        assert.equal(position.y, 400)
        assert.equal(ViewportManager.getPositionOnScreen(new Vector3(0, 0, -10)), null)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('spotlight buffers follow effect slots, shadow changes and specular variants', () => {
    let calls = 0, pass = 1, syncs = 0
    const bindings = [], shadows = []
    const buffer = {}
    class SpotLight {
        _bindLight(index, scene, effect, specular) {
            calls++
            this._renderId = scene.getRenderId()
            effect.bindUniformBuffer(buffer, 'Light' + index)
        }
    }
    const {GameSpotLight} = loadModule('babylon/scene/lighting/gameSpotLight.ts', {'@babylonjs/core': {SpotLight}})
    const scene = {shadowsEnabled: true, getRenderId: () => pass, getEngine: () => ({isWebGPU: false})}
    const light = new GameSpotLight()
    light.shadowEnabled = true
    let dirty = false
    light._uniformBuffer = {
        useUbo: true, isSync: true, getBuffer: () => buffer,
        bindToEffect: (effect, name) => effect.bindUniformBuffer(buffer, name),
        update() {this.isSync = true; syncs++},
    }
    light.getShadowGenerator = () => ({bindShadowLight(slot) {
        shadows.push(slot)
        if (dirty) light._uniformBuffer.isSync = false
    }})
    const bind = (i, specular = true, receive = true) => light._bindLight(i, scene, {
        bindUniformBuffer(value, name) {assert.equal(value, buffer); bindings.push(name)},
    }, specular, receive)
    bind(0)
    bind(1)
    bind(2, true, false)
    dirty = true
    bind(3)
    assert.deepEqual(bindings, ['Light0', 'Light1', 'Light2', 'Light3'])
    assert.deepEqual(shadows, ['1', '3'])
    assert.equal(syncs, 1)
    assert.equal(calls, 1)
    bind(3, false)
    pass++
    bind(3, false)
    light.projectionTexture = {}
    bind(3, false)
    light.projectionTexture = null
    light._uniformBuffer.useUbo = false
    bind(3, false)
    assert.equal(calls, 5)
})

test('shadow bindings are reused only for the same light slot and render pass', () => {
    const calls = []
    class ShadowGenerator {
        constructor(light) {this.light = light}
        getLight() {return this.light}
        bindShadowLight(slot, effect) {calls.push([this.light.name, slot, effect])}
    }
    const {GameShadowGenerator} = loadModule('babylon/scene/lighting/gameShadowGenerator.ts', {
        '@babylonjs/core': {ShadowGenerator},
    })
    const effect = {}, otherEffect = {}
    let renderId = 1, cachedEffect = effect
    const scene = {getRenderId: () => renderId, getCachedEffect: () => cachedEffect}
    const first = new GameShadowGenerator({getScene: () => scene, name: 'first'})
    const second = new GameShadowGenerator({getScene: () => scene, name: 'second'})

    first.bindShadowLight('0', effect)
    first.bindShadowLight('0', effect)
    first.bindShadowLight('1', effect)
    second.bindShadowLight('0', effect)
    first.bindShadowLight('0', effect)
    cachedEffect = otherEffect
    first.bindShadowLight('0', effect)
    cachedEffect = effect
    renderId++
    first.bindShadowLight('0', effect)
    assert.deepEqual(calls, [
        ['first', '0', effect], ['first', '1', effect], ['second', '0', effect],
        ['first', '0', effect], ['first', '0', effect], ['first', '0', effect],
    ])
})

test('shadow culling overrides stay local to tree cards and solid character casters', () => {
    const calls = []
    class ShadowGenerator {
        _renderSubMeshForShadowMap(mesh) {
            calls.push(this.forceBackFacesOnly)
            if (mesh.fail) throw new Error('draw failed')
        }
    }
    const {GameShadowGenerator} = loadModule('babylon/scene/lighting/gameShadowGenerator.ts', {
        '@babylonjs/core': {ShadowGenerator},
    })
    const generator = new GameShadowGenerator()
    const card = {}, foliage = {getMaterial: () => card}, trunk = {getMaterial: () => ({})}
    GameShadowGenerator.twoSidedCasters.add(card)
    generator.forceBackFacesOnly = true
    generator._renderSubMeshForShadowMap(foliage)
    generator._renderSubMeshForShadowMap(trunk)
    assert.throws(() => generator._renderSubMeshForShadowMap({...foliage, fail: true}), /draw failed/)
    assert.equal(generator.forceBackFacesOnly, true)
    generator.forceBackFacesOnly = false
    generator._renderSubMeshForShadowMap(foliage)
    assert.equal(generator.forceBackFacesOnly, false)
    const body = {}, armor = {}
    generator.backFaceCasters = new WeakSet([body, armor])
    const draw = (mesh, fail = false) => generator._renderSubMeshForShadowMap({getRenderingMesh: () => mesh, fail})
    draw(body)
    draw(trunk)
    draw(armor)
    assert.throws(() => draw(body, true), /draw failed/)
    assert.equal(generator.forceBackFacesOnly, false)
    draw(card)
    assert.deepEqual(calls, [false, true, false, false, true, false, true, true, false])
})

test('shadow uniforms are shared within a pass while each shader receives its matrix and sampler', () => {
    let pass = 1, uploads = 0
    const scene = {activeCamera: {}, getRenderId: () => pass, getCachedEffect: () => null}
    const light = {getScene: () => scene, _uniformBuffer: {useUbo: true}, needCube: () => false}
    const map = {}, transform = {}
    class ShadowGenerator {
        static FILTER_POISSONSAMPLING = 2
        static FILTER_PCF = 6
        filter = 2
        getLight() {return light}
        getShadowMap() {return map}
        getShadowMapForRendering() {return map}
        getTransformMatrix() {return transform}
        bindShadowLight() {uploads++}
    }
    const {GameShadowGenerator} = loadModule('babylon/scene/lighting/gameShadowGenerator.ts', {
        '@babylonjs/core': {ShadowGenerator},
    })
    const shadow = new GameShadowGenerator()
    const calls = []
    shadow.bindShadowLight('0', {})
    shadow.bindShadowLight('2', {
        setMatrix: (...args) => calls.push(args), setTexture: (...args) => calls.push(args),
    })
    assert.deepEqual(calls, [['lightMatrix2', transform], ['shadowTexture2', map]])
    assert.equal(uploads, 1)
    pass++
    shadow.bindShadowLight('0', {})
    assert.equal(uploads, 2)
    pass++
    light._uniformBuffer.useUbo = false
    shadow.bindShadowLight('0', {})
    shadow.bindShadowLight('1', {})
    assert.equal(uploads, 4)
    pass++
    light._uniformBuffer.useUbo = true
    shadow.filter = ShadowGenerator.FILTER_PCF
    calls.length = 0
    shadow.bindShadowLight('0', {})
    shadow.bindShadowLight('1', {
        setMatrix: (...args) => calls.push(args), setDepthStencilTexture: (...args) => calls.push(args),
    })
    assert.deepEqual(calls, [['lightMatrix1', transform], ['shadowTexture1', map]])
    assert.equal(uploads, 5)
})

test('PCF and campfires retain separate depth effects when a shared caster becomes dirty', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {GameShadowGenerator} = loadModule('babylon/scene/lighting/gameShadowGenerator.ts', {
        '@babylonjs/core': core,
    })
    const engine = new core.NullEngine()
    // Exercise the WebGL2 filter path without a hardware GL context in Node.
    engine._features.supportShadowSamplers = true
    engine._deletePipelineContext = () => {}
    const scene = new core.Scene(engine)
    try {
        new core.FreeCamera('camera', core.Vector3.Zero(), scene)
        const mesh = core.MeshBuilder.CreateBox('camp', {}, scene)
        const material = mesh.material = new core.StandardMaterial('camp', scene)
        const {SharedShadowDepthWrapper} = loadModule('babylon/scene/lighting/sharedShadowDepthWrapper.ts', {'@babylonjs/core': core})
        const wrapper = material.shadowDepthWrapper = new SharedShadowDepthWrapper(material, scene, {standalone: true})
        const sub = mesh.subMeshes[0]
        const create = name => new GameShadowGenerator(64, new core.SpotLight(name, core.Vector3.Up(),
            core.Vector3.Down(), 2, 3, scene))
        const player = create('player'), fire = create('fire'), second = create('second')
        player.usePercentageCloserFiltering = true
        fire.usePoissonSampling = second.usePoissonSampling = true
        const check = generator => {
            const pass = generator.getShadowMap().renderPassId
            engine.currentRenderPassId = pass
            engine.setColorWrite(!generator.usePercentageCloserFiltering)
            scene.incrementRenderId()
            mesh._markSubMeshesAsAttributesDirty()
            const ready = generator.isReady(sub, false, false)
            assert.equal(engine.getColorWrite(), !generator.usePercentageCloserFiltering)
            return ready && wrapper.getEffect(sub, generator, pass).effect
        }
        for (const generator of [player, fire]) {
            for (let i = 0; i < 100 && !check(generator); i++) await new Promise(resolve => setTimeout(resolve, 5))
        }
        const pcf = check(player), poisson = check(fire)
        assert.match(pcf.defines, /#define SM_DEPTHTEXTURE 1/)
        assert.match(poisson.defines, /#define SM_DEPTHTEXTURE 0/)
        for (let i = 0; i < 3; i++) {
            assert.equal(check(player).uniqueId, pcf.uniqueId)
            assert.equal(check(fire).uniqueId, poisson.uniqueId)
        }
        assert.equal(check(second), poisson)
        assert.notEqual(wrapper.getEffect(sub, fire, fire.getShadowMap().renderPassId),
            wrapper.getEffect(sub, second, second.getShadowMap().renderPassId))
        fire.usePercentageCloserFiltering = true
        assert.equal(check(fire), pcf)
        assert.equal(check(second).defines, poisson.defines)
        wrapper.isReadyForSubMesh = () => { throw new Error('test failure') }
        assert.throws(() => check(player), /test failure/)
        assert.equal(engine.getColorWrite(), false)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('an intermittent moving shadow samples the transform that rendered its map', () => {
    const {Matrix, Observable} = require('babylonjs')
    let renderId = 1
    const scene = {getRenderId: () => renderId, getCachedEffect: () => effect}
    const boundPositions = []
    const effect = {setMatrix: (_, matrix) => boundPositions.push(matrix.getTranslation().x)}
    class ShadowGenerator {
        transform = Matrix.Identity()
        getLight() {return {getScene: () => scene}}
        _initializeShadowMap() {this.shadowMap = {refreshRate: 2, onBeforeRenderObservable: new Observable()}}
        getShadowMap() {return this.shadowMap}
        getTransformMatrix() {return this.transform}
        bindShadowLight(slot, target) {target.setMatrix(slot, this.getTransformMatrix())}
    }
    const {GameShadowGenerator} = loadModule('babylon/scene/lighting/gameShadowGenerator.ts', {
        '@babylonjs/core': {ShadowGenerator},
    })
    const generator = new GameShadowGenerator()
    generator.trackRenderedTransform = true
    generator._initializeShadowMap()
    generator.transform.setTranslationFromFloats(10, 0, 0)
    generator.getShadowMap().onBeforeRenderObservable.notifyObservers(0)
    generator.bindShadowLight('0', effect)

    renderId++
    generator.transform.setTranslationFromFloats(11, 0, 0)
    generator.bindShadowLight('0', effect)
    assert.equal(generator.getTransformMatrix().getTranslation().x, 11)

    renderId++
    generator.getShadowMap().onBeforeRenderObservable.notifyObservers(0)
    generator.bindShadowLight('0', effect)

    renderId++
    generator.getShadowMap().refreshRate = 1
    generator.transform.setTranslationFromFloats(12, 0, 0)
    generator.bindShadowLight('0', effect)
    assert.deepEqual(boundPositions, [10, 10, 11, 12])
})

test('unchanged shadow projections keep their uniform revision across passes, including after a light moves', () => {
    const {Matrix} = require('babylonjs')
    let pass = 0
    const scene = {activeCamera: {}, getRenderId: () => pass, getCachedEffect: () => null}
    const light = {getScene: () => scene, _uniformBuffer: {useUbo: true}, needCube: () => false}
    class ShadowGenerator {
        static FILTER_POISSONSAMPLING = 2
        filter = 2
        matrix = Matrix.Identity()
        getLight() {return light}
        getShadowMap() {return {}}
        getShadowMapForRendering() {return this.getShadowMap()}
        getTransformMatrix() {return this.matrix}
        bindShadowLight(slot, effect) {effect.setMatrix('lightMatrix' + slot, this.getTransformMatrix())}
    }
    const {GameShadowGenerator} = loadModule('babylon/scene/lighting/gameShadowGenerator.ts', {
        '@babylonjs/core': {ShadowGenerator},
    })
    const shadow = new GameShadowGenerator()
    const revisions = []
    for (const x of [1, 1, 2, 2]) {
        pass++
        shadow.matrix.setTranslationFromFloats(x, 0, 0)
        const bind = () => shadow.bindShadowLight('0', {
            setMatrix(name, value) {
                assert.equal(name, 'lightMatrix0')
                assert.equal(value.getTranslation().x, x)
                revisions.push(value.updateFlag)
            },
            setTexture() {},
        })
        bind()
        bind()
        assert.equal(shadow.getTransformMatrix(), shadow.matrix)
    }
    assert.equal(new Set(revisions.slice(0, 4)).size, 1)
    assert.equal(new Set(revisions.slice(4)).size, 1)
    assert.notEqual(revisions[0], revisions[4])
})

test('running preserves the personal shadow cadence and only the player samples the previous position', () => {
    const {Matrix, Observable, Vector3} = require('babylonjs')
    const {PERSONAL_SHADOW_MAX_TRAVEL, intermittentShadowRefreshRate} = loadModule('babylon/scene/lighting/lightConfig.ts', {
        '@babylonjs/core': require('babylonjs'),
    })
    const position = new Vector3(110, 0, 40)
    const parent = {getAbsolutePosition: () => position}
    const player = {isDescendantOf: node => node === parent}
    const npc = {isDescendantOf: () => false}
    const offset = Vector3.Zero()
    let resets = 0
    const map = {refreshRate: 4, onBeforeRenderObservable: new Observable(), resetRefreshCounter: () => resets++}
    class ShadowGenerator {
        _initializeShadowMap() {}
        getLight() {return {parent}}
        getTransformMatrix() {return Matrix.Identity()}
        getShadowMap() {return map}
        getDarkness() {return this.darkness}
    }
    const {GameShadowGenerator} = loadModule('babylon/scene/lighting/gameShadowGenerator.ts', {
        '@babylonjs/core': {ShadowGenerator, Vector3},
    })
    const shadow = new GameShadowGenerator()
    shadow.trackRenderedTransform = true
    shadow.maxParentTravel = PERSONAL_SHADOW_MAX_TRAVEL
    shadow.darkness = .1
    shadow._initializeShadowMap()
    for (const fps of [20, 30, 45, 60, 120, 165]) {
        map.refreshRate = intermittentShadowRefreshRate(fps, 0)
        map.onBeforeRenderObservable.notifyObservers(0)
        const x = position.x
        for (let frame = 1; frame < map.refreshRate; frame++) {
            position.x += 3.2 / fps
            shadow.refreshAfterMovement()
            assert.equal(shadow.getBodyShadowOffset(player, offset).x, x - position.x)
            assert.equal(shadow.getBodyShadowOffset(npc, offset).lengthSquared(), 0)
        }
    }
    assert.equal(resets, 0)
    position.z += 1
    shadow.refreshAfterMovement()
    assert.equal(resets, 1)
    map.onBeforeRenderObservable.notifyObservers(0)
    assert.equal(shadow.getBodyShadowOffset(player, offset).lengthSquared(), 0)
    shadow.refreshAfterMovement()
    shadow.darkness = 1
    position.y += 1
    shadow.refreshAfterMovement()
    assert.equal(shadow.getBodyShadowOffset(player, offset).lengthSquared(), 0)
    assert.equal(resets, 1)
    assert.equal(map.refreshRate, 5)
})

test('shadow cadence stays stable near a refresh threshold', () => {
    const {intermittentShadowRefreshRate: refreshRate} = loadModule('babylon/scene/lighting/lightConfig.ts', {
        '@babylonjs/core': require('babylonjs'),
    })
    assert.equal(refreshRate(60, 0), 2)
    assert.equal(refreshRate(165, 2), 5)
    assert.equal(refreshRate(149, 5), 5)
    assert.equal(refreshRate(145, 5), 4)
    assert.equal(refreshRate(151, 4), 4)
    assert.equal(refreshRate(155, 4), 5)
    assert.equal(refreshRate(NaN, 5), 2)
})

test('lantern shadows require a nearby actor, freeze at rest and throttle movement', async () => {
    const core = await import('@babylonjs/core/index.js')
    const config = loadModule('babylon/scene/lighting/lightConfig.ts', {'@babylonjs/core': core})
    const {updateStaticLightShadowMode, invalidateStaticShadowSlot} = loadModule('babylon/scene/lighting/staticLighting.ts', {
        '@babylonjs/core': core, '@/babylon/scene/lighting/lightConfig': config,
    })
    const engine = new core.NullEngine()
    try {
        const scene = new core.Scene(engine)
        const light = new core.SpotLight('lantern', core.Vector3.Up(), core.Vector3.Down(), 2, 1, scene)
        const shadow = new core.ShadowGenerator(16, light)
        const map = shadow.getShadowMap()
        let frameId = 0
        scene.getFrameId = () => frameId
        const actor = new core.Mesh('actor', scene)
        const slot = {shadow, shadowActive: true, source: {profile: {shadowMotionInterval: 4}}, actorShadowCasters: new Set()}
        const host = {staticLightSlots: [slot], localLightFactor: 1, indoor: false}
        const renders = (fps, moving = false) => {
            engine.getFps = () => fps
            const frames = []
            for (let frame = 0; frame < 12; frame++, frameId++) {
                if (moving) {
                    actor.position.x += .1
                    actor.computeWorldMatrix(true)
                }
                updateStaticLightShadowMode(host)
                if (map._shouldRender()) frames.push(frame)
            }
            return frames
        }
        assert.deepEqual(renders(60), [])
        assert.equal(shadow.getDarkness(), 1)
        invalidateStaticShadowSlot(slot)
        assert.deepEqual(renders(60), [])
        slot.actorShadowCasters.add(actor)
        assert.deepEqual(renders(60), [0])
        assert.equal(shadow.getDarkness(), 0)
        assert.deepEqual(renders(60), [])
        assert.deepEqual(renders(60, true), [0, 4, 8])
        assert.deepEqual(renders(60), [0]) // settle at the last position
        assert.deepEqual(renders(60), [])
        actor.rotation.y = .35
        actor.computeWorldMatrix(true)
        assert.deepEqual(renders(60), [0])
        invalidateStaticShadowSlot(slot)
        assert.deepEqual(renders(60), [0])
        assert.deepEqual(renders(165, true), [0, 5, 10])
        slot.actorShadowCasters.clear()
        invalidateStaticShadowSlot(slot)
        assert.deepEqual(renders(60), [])
        assert.equal(shadow.getDarkness(), 1)
        slot.actorShadowCasters.add(actor)
        assert.deepEqual(renders(60), [0])
        assert.equal(shadow.getDarkness(), 0)
        slot.source = {profile: {}}
        assert.deepEqual(renders(60), [0, 2, 4, 6, 8, 10])
        slot.actorShadowCasters.clear()
        assert.deepEqual(renders(60), [0])
        assert.equal(shadow.getDarkness(), 0)
        assert.deepEqual(renders(60), [])
    } finally {
        engine.dispose()
    }
})

test('personal shadows refresh every other frame at 60 FPS at night and indoors', () => {
    const babylon = require('babylonjs')
    const engine = new babylon.NullEngine()
    const scene = new babylon.Scene(engine)
    try {
        let detail = 'HIGH'
        let fps = 60
        engine.getFps = () => fps
        const dependencies = {'@babylonjs/core': babylon}
        const lighting = loadModule('babylon/scene/lighting/dayNightLighting.ts', {
            ...dependencies,
            '@/babylon/scene/lighting/lightConfig': loadModule('babylon/scene/lighting/lightConfig.ts', dependencies),
            '@/babylon/scene/lighting/lightningEffect': {LightningEffect: {apply() {}}},
            '@/settings/settings': {
                getBrightnessIntensityFactor: () => 1,
                Settings: {isShadowsEnabled: () => detail !== 'LOW', isDetailLevelMedium: () => detail === 'MEDIUM'},
            },
        })
        const mockShadow = () => {
            const map = {refreshRate: 0, resetRefreshCounter() {}}
            let darkness = 1
            return {getShadowMap: () => map, getDarkness: () => darkness, setDarkness: value => {darkness = value}}
        }
        const host = {
            sunLight: new babylon.DirectionalLight('sun', new babylon.Vector3(1, -1, 0), scene),
            personalLight: new babylon.SpotLight('personal', babylon.Vector3.Zero(), babylon.Vector3.Down(), Math.PI / 2, 1, scene),
            shadow: mockShadow(), personalShadow: mockShadow(), indoor: false,
            buildingInteriorBlend: 0,
            getEnvironmentIntensity: () => 1, updateSharedLightMeshes() {}, updateActorLightMeshes() {},
        }
        const synchronize = phase => lighting.synchronizeDayNightCycle(host, {day: 1, phase, cycleDurationMs: 3600000, paused: true})
        const rates = () => [host.shadow.getShadowMap().refreshRate, host.personalShadow.getShadowMap().refreshRate]

        synchronize(lighting.dayNightPreviewPhases.DAY)
        assert.deepEqual(rates(), [2, 0])
        assert.equal(host.shadow.getDarkness(), 0)
        detail = 'MEDIUM'
        lighting.updateDayNightLighting(host)
        assert.deepEqual(rates(), [2, 0])

        synchronize(lighting.dayNightPreviewPhases.NIGHT)
        assert.deepEqual(rates(), [0, 2])
        lighting.updateDayNightLighting(host)
        assert.deepEqual(rates(), [0, 2])
        detail = 'HIGH'
        host.personalLight.position.x++
        lighting.updateDayNightLighting(host)
        assert.deepEqual(rates(), [0, 2])
        host.indoor = true
        synchronize(lighting.dayNightPreviewPhases.DAY)
        assert.deepEqual(rates(), [0, 2])
        for (const [speed, interval] of [[30, 2], [60, 2], [120, 4], [165, 5], [148, 5], [140, 4], [NaN, 2]]) {
            fps = speed
            lighting.updateDayNightLighting(host)
            assert.deepEqual(rates(), [0, interval])
        }
        host.indoor = false
        lighting.updateDayNightLighting(host)
        assert.deepEqual(rates(), [2, 0])
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

async function createShaderTestScene() {
    const core = await import('@babylonjs/core/index.js')
    const {registerSharedLightMesh} = loadModule('babylon/scene/lighting/meshLighting.ts', {
        '@babylonjs/core': core,
        '@/babylon/scene/lighting/staticLighting': {getStaticLightLimit: () => 0},
        '@/babylon/scene/lighting/partyLighting': {addPartyLighting() {}},
        '@/babylon/scene/lighting/impactLighting': {addImpactLighting() {}},
        '@/babylon/scene/lighting/staticShaderLighting': {addStaticShaderLighting() {}},
    })
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    scene.activeCamera = new core.FreeCamera('camera', new core.Vector3(0, 0, -4), scene)
    const host = {indoor: true, personalLight: new core.HemisphericLight('light', core.Vector3.Up(), scene),
        sharedLightMeshes: new Map(), staticLightSlots: []}
    return {core, registerSharedLightMesh, engine, scene, host}
}
test('transparent world batches retain both variants and preserve the custom shader and sampler order', async () => {
    const {core, registerSharedLightMesh, engine, scene, host} = await createShaderTestScene()
    try {
        const mesh = core.MeshBuilder.CreateBox('window', {}, scene)
        const material = mesh.material = new core.PBRMaterial('glass', scene)
        material.needDepthPrePass = true
        material.alpha = 0.6
        material.customShaderNameResolve = function(name, uniforms, blocks, samplers) {
            assert.equal(this, material)
            samplers.push('customAtlas')
            return name + 'Custom'
        }
        const draws = []
        mesh.render = function(sub) {
            draws.push(sub._drawWrapper)
            if (draws.length === 5) throw Error('test failure')
            return this
        }
        registerSharedLightMesh(host, mesh, 0)
        const samplers = ['albedoSampler', 'shadowTexture0', 'normalSampler', 'shadowTexture1']
        assert.equal(material.customShaderNameResolve('glass', [], [], samplers, {}), 'glassCustom')
        assert.deepEqual(samplers, ['shadowTexture0', 'shadowTexture1', 'albedoSampler', 'normalSampler', 'customAtlas'])
        engine.currentRenderPassId = scene.activeCamera.renderPassId
        const sub = mesh.subMeshes[0]
        const color = sub._drawWrapper
        for (const mode of [false, true, false, true]) {
            engine.setColorWrite(mode)
            mesh.render(sub, mode)
            assert.equal(sub._drawWrapper, color)
        }
        assert.notEqual(draws[0], color)
        assert.equal(draws[0], draws[2])
        assert.equal(draws[1], color)
        assert.equal(draws[3], color)
        engine.setColorWrite(false)
        assert.throws(() => mesh.render(sub, false), /test failure/)
        assert.equal(sub._drawWrapper, color)
    } finally {
        engine.dispose()
    }
})

test('glass reuses two clean effects and still rebuilds both when clip planes change', async () => {
    const {core, registerSharedLightMesh, engine, scene, host} = await createShaderTestScene()
    try {
        const mesh = core.MeshBuilder.CreateBox('window', {}, scene)
        const material = mesh.material = new core.PBRMaterial('glass', scene)
        material.needDepthPrePass = true
        material.alpha = 0.6
        let checks = 0
        const original = material.isReadyForSubMesh.bind(material)
        material.isReadyForSubMesh = (...args) => {checks++; return original(...args)}
        registerSharedLightMesh(host, mesh, 0)
        for (const write of [true, false]) {
            engine.setColorWrite(write)
            await material.forceCompilationAsync(mesh)
        }
        engine.setColorWrite(true)
        scene.render()
        scene.render()
        const variants = () => mesh.subMeshes[0]._drawWrappers.filter(w => w?.defines)
        assert.deepEqual(variants().map(w => w.defines.DEPTHPREPASS).sort(), [false, true])
        const baseline = checks
        scene.render()
        assert.equal(checks, baseline)
        scene.clipPlane = new core.Plane(0, 1, 0, 0)
        scene.render()
        assert.ok(checks >= baseline + 2)
        assert.ok(variants().every(w => w.defines.CLIPPLANE))
    } finally {
        engine.dispose()
    }
})

test('standalone shadow materials reuse clean base effects but react to lighting changes', async () => {
    const {core, registerSharedLightMesh, engine, scene, host} = await createShaderTestScene()
    try {
        const mesh = core.MeshBuilder.CreateBox('camp', {}, scene)
        const material = mesh.material = new core.StandardMaterial('camp', scene)
        const sub = mesh.subMeshes[0]
        let checks = 0
        const original = material.isReadyForSubMesh.bind(material)
        material.isReadyForSubMesh = (...args) => {checks++; return original(...args)}
        registerSharedLightMesh(host, mesh, 0)
        material.shadowDepthWrapper = new core.ShadowDepthWrapper(material, scene, {standalone: true})
        const pass = engine.currentRenderPassId = engine.createRenderPassId('test shadow')
        await material.forceCompilationAsync(mesh)
        assert.ok(material.isReadyForSubMesh(mesh, sub, false))
        const baseline = checks
        scene.incrementRenderId()
        assert.ok(material.isReadyForSubMesh(mesh, sub, false))
        assert.equal(checks, baseline)
        sub.materialDefines.markAsLightDirty()
        scene.incrementRenderId()
        material.isReadyForSubMesh(mesh, sub, false)
        assert.equal(checks, baseline + 1)
        engine.currentRenderPassId = scene.activeCamera.renderPassId
        engine.releaseRenderPassId(pass)
    } finally {
        engine.dispose()
    }
})

test('moving and frozen cameras reuse clean main-pass variants and still bind each frame', async () => {
    const {core, registerSharedLightMesh, engine, scene, host} = await createShaderTestScene()
    try {
        for (const Material of [core.PBRMaterial, core.StandardMaterial]) {
            const mesh = core.MeshBuilder.CreateBox('box', {}, scene)
            const material = mesh.material = new Material('test', scene)
            let checks = 0, binds = 0
            const check = material.isReadyForSubMesh.bind(material)
            material.isReadyForSubMesh = (...args) => { checks++; return check(...args) }
            material.onBindObservable.add(() => binds++)
            registerSharedLightMesh(host, mesh, 0)
            await material.forceCompilationAsync(mesh)
            scene.render()
            scene._activeMeshesFrozen = true
            const before = checks
            const bound = binds
            scene.render()
            scene._activeMeshesFrozen = false
            scene.activeCamera.position.x += 0.1
            scene.render()
            assert.equal(checks, before)
            assert.ok(binds > bound)
            const sub = mesh.subMeshes[0]
            const recheck = (instances = false) => {
                const old = checks
                scene.incrementRenderId()
                material.isReadyForSubMesh(mesh, sub, instances)
                assert.equal(checks, old + 1)
            }
            sub.materialDefines.markAsLightDirty()
            recheck()
            engine.setColorWrite(false)
            recheck()
            engine.setColorWrite(true)
            recheck()
            recheck(true)
            engine.currentRenderPassId = engine.createRenderPassId('test secondary pass')
            recheck()
            engine.releaseRenderPassId(engine.currentRenderPassId)
            engine.currentRenderPassId = scene.activeCamera.renderPassId
            mesh.dispose()
        }
    } finally {
        engine.dispose()
    }
})

test('destination warm-up only checks active meshes and restores the pass even on shadow failure', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {resetMeshLighting, warmUpVisibleShaders, warmUpShadowCasterShaders} =
        loadModule('babylon/scene/lighting/meshLighting.ts', {
            '@babylonjs/core': core,
            '@/babylon/scene/lighting/staticLighting': {getActorStaticLightLimit: () => 0, getStaticLightLimit: () => 0},
        })
    const engine = new core.NullEngine()
    try {
        const scene = new core.Scene(engine)
        const material = new core.StandardMaterial('actor', scene)
        const host = {indoor: true, sunLight: new core.DirectionalLight('sun', core.Vector3.Down(), scene),
            personalLight: new core.HemisphericLight('personal', core.Vector3.Up(), scene), staticLightSlots: [],
            shadow: {getShadowMap: () => null}, staticShadowGenerators: []}
        resetMeshLighting(host)
        const actors = [true, false, false].map(enabled => {
            const mesh = core.MeshBuilder.CreateBox('actor', {}, scene)
            mesh.material = material
            mesh.setEnabled(enabled)
            host.actorLightMeshes.add(mesh)
            return mesh
        })
        const checks = []
        scene.getActiveMeshes = () => ({length: 2, data: actors})
        for (const actor of actors) actor.isReady = complete => {
            checks.push([actor.name, actor === actors[0], complete])
            return true
        }
        await warmUpVisibleShaders(scene)
        assert.deepEqual(checks, [['actor', true, true]])
        const pass = engine.currentRenderPassId
        const shadowPass = engine.createRenderPassId('personal shadow')
        host.personalShadow = {
            getShadowMap: () => ({renderList: actors, renderPassId: shadowPass}),
            usePercentageCloserFiltering: true,
            isReady() {
                assert.equal(engine.currentRenderPassId, shadowPass)
                assert.equal(engine.getColorWrite(), false)
                throw new Error('test shader failure')
            },
        }
        engine.setColorWrite(true)
        await assert.rejects(warmUpShadowCasterShaders(host), /test shader failure/)
        assert.equal(engine.currentRenderPassId, pass)
        assert.equal(engine.getColorWrite(), true)
    } finally {
        engine.dispose()
    }
})

test('visible shader wait only advances terrain work while a camera shader is pending', async () => {
    const {warmUpVisibleShaders} = loadModule('babylon/scene/lighting/meshLighting.ts', {})
    let uploads = 0
    const ready = {isDisposed: () => false, isEnabled: () => true, isReady: () => true}
    const pending = {...ready, isReady: () => uploads === 1}
    const scene = {getActiveMeshes: () => ({length: 2, data: [ready, pending]})}
    const progress = []
    await warmUpVisibleShaders(scene, (done, count) => progress.push([done, count]), () => { uploads++ })
    assert.deepEqual(progress, [[1, 2], [2, 2]])
    assert.equal(uploads, 1)
    await warmUpVisibleShaders(scene, undefined, () => { uploads++ })
    assert.equal(uploads, 1)
})

test('world shaders overlap across materials and warm the depth pre-pass in isolation', async () => {
    const {warmUpWorldInstanceMaterials} = loadModule('babylon/world/worldInstanceBuffers.ts', {})
    const started = []
    const finish = []
    let colorWrite = true
    const engine = {
        getCaps: () => ({parallelShaderCompile: {}}),
        getColorWrite: () => colorWrite,
        setColorWrite: value => {colorWrite = value},
    }
    const material = (needDepthPrePass = false) => ({
        needDepthPrePass,
        forceCompilationAsync(mesh) {
            started.push([mesh.name, colorWrite])
            return new Promise(resolve => finish.push(resolve))
        },
    })
    const mesh = (name, material) => ({
        name, material, thinInstanceCount: 1, getVertexBuffer: () => ({}), getEngine: () => engine,
    })
    const shared = material()
    const warming = warmUpWorldInstanceMaterials([
        mesh('ground', shared), mesh('edge', shared), mesh('grass', material()), mesh('glass', material(true)),
    ])
    assert.deepEqual(started, [['ground', true], ['grass', true]])
    for (let i = 0; i < 5; i++) {
        assert.ok(finish.length)
        finish.shift()()
        await new Promise(resolve => setImmediate(resolve))
    }
    await warming
    assert.deepEqual(started, [['ground', true], ['grass', true], ['edge', true], ['glass', true], ['glass', false]])
    assert.equal(colorWrite, true)
})

test('the active mesh list only refreezes after movement stops', () => {
    const {ActiveMeshFreezer: freezer} = loadModule('babylon/scene/activeMeshFreezer.ts', {})
    const calls = []
    freezer.scene = {
        activeCamera: {},
        particleSystems: [],
        set _activeMeshesFrozen(value) {if (value) calls.push('freeze')},
        unfreezeActiveMeshes() {calls.push('unfreeze')},
        getActiveMeshes() {return {length: 1, data: [{}]}},
    }
    freezer.start()
    freezer.lastChangeAt = -Infinity
    freezer.beforeRender()
    freezer.afterRender()
    freezer.updateViewPosition({x: 1, y: 2, z: 3})
    freezer.beforeRender()
    freezer.afterRender()
    freezer.updateViewPosition({x: 1.2, y: 2, z: 3})
    freezer.beforeRender()
    freezer.afterRender()
    assert.deepEqual(calls, ['freeze', 'unfreeze'])
    assert.equal(freezer.unfreezeCount, 1)
    freezer.lastChangeAt = -Infinity
    freezer.beforeRender()
    freezer.afterRender()
    assert.deepEqual(calls, ['freeze', 'unfreeze', 'freeze'])
    assert.equal(freezer.unfreezeCount, 1)
})

test('switching idle light batches updates the active mesh list in the same frame', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const {ActiveMeshFreezer: freezer} = loadModule('babylon/scene/activeMeshFreezer.ts', {'@babylonjs/core': core})
    const buffers = loadModule('babylon/world/worldInstanceBuffers.ts', {'@babylonjs/core': core})
    const {MonsterIdleModel} = loadModule('babylon/monsters/monsterIdleModel.ts', {
        '@babylonjs/core': core,
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: freezer},
        '@/babylon/world/worldInstanceBuffers': buffers,
        '@/babylon/scene/lighting/meshLighting': {
            sameLights: (a, b) => a.length === b.length && a.every((light, index) => light === b[index]),
        },
    })
    try {
        scene.activeCamera = new core.FreeCamera('camera', new core.Vector3(0, 0, -6), scene)
        const body = core.MeshBuilder.CreateBox('body', {}, scene)
        body.material = new core.StandardMaterial('body', scene)
        body.material.isReadyForSubMesh = () => true
        body.layerMask = 0
        const firstLight = new core.HemisphericLight('first', core.Vector3.Up(), scene)
        const secondLight = new core.HemisphericLight('second', core.Vector3.Up(), scene)
        freezer.initialize(scene)
        freezer.start()
        const idle = new MonsterIdleModel({
            meshName: 'monster',
            createVisualClone() {
                const node = new core.TransformNode('rig', scene)
                return {
                    node,
                    mesh: body.clone('rig body', node),
                    skeleton: new core.Skeleton('rig', 'rig', scene),
                    animation: new core.AnimationGroup('idle', scene),
                }
            },
        }, () => false)
        body._lightSources = [firstLight]
        const first = idle.getBatch(body)
        const firstMatrixBuffer = first.mesh.getVertexBuffer('world0')
        first.use(body)
        body._lightSources = [secondLight]
        const second = idle.getBatch(body)
        assert.notEqual(first, second)
        assert.ok(first.mesh.getVertexBuffer('world0') === firstMatrixBuffer, 'creating a second batch must preserve existing matrices')
        assert.notEqual(second.mesh.getVertexBuffer('world0'), firstMatrixBuffer)
        assert.ok(!body.isVerticesDataPresent('world0'))
        assert.equal(idle.getBatch(body), second)

        scene.render()
        freezer.lastChangeAt = -Infinity
        freezer.afterRender()
        assert.equal(freezer.frozen, true)
        assert.equal(second.mesh.isEnabled(), false)

        first.remove(body)
        second.use(body)
        scene.render()

        const active = scene.getActiveMeshes()
        const visible = active.data.slice(0, active.length)
        assert.ok(visible.includes(second.mesh))
        assert.ok(!visible.includes(first.mesh))

        body._lightSources = []
        assert.equal(idle.getBatch(body), first)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('the first shared idle frame preserves the pose of a clip starting after frame zero', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const animations = loadModule('babylon/animations/animation.ts', {
        '@/babylon/scene/renderer': {Renderer: {animationSpeedRatio: 1}},
    })
    const {MonsterIdleModel} = loadModule('babylon/monsters/monsterIdleModel.ts', {
        '@babylonjs/core': core,
        '@/babylon/animations/animation': animations,
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {setSkeletonActive() {}}},
    })
    try {
        scene.activeCamera = new core.FreeCamera('camera', new core.Vector3(0, 0, -6), scene)
        const makeGroup = node => {
            const animation = new core.Animation('frames', 'position.x', 60, core.Animation.ANIMATIONTYPE_FLOAT)
            animation.setKeys([{frame: 0, value: 0}, {frame: 600, value: 600}])
            const group = new core.AnimationGroup(node.name, scene)
            group.addTargetedAnimation(animation, node)
            return group
        }
        const individualNode = new core.TransformNode('individual', scene)
        const sharedNode = new core.TransformNode('shared', scene)
        const idle = new animations.MeshAnimation(makeGroup(individualNode), 425, 545)
        const shared = new MonsterIdleModel({createVisualClone() {
            return {
                node: sharedNode,
                mesh: new core.Mesh('rig body', scene),
                skeleton: new core.Skeleton('rig', 'rig', scene),
                animation: makeGroup(sharedNode),
            }
        }}, () => true)
        idle.start(false, 1, true)
        idle.actualFrame = 13
        idle.onAnimFrame()
        shared.start(idle)
        scene.render()
        assert.deepEqual([shared.frame, individualNode.position.x, sharedNode.position.x], [438, 438, 438])

        idle.actualFrame = 80
        shared.synchronize(idle)
        idle.onAnimFrame()
        scene.render()
        assert.deepEqual([shared.frame, individualNode.position.x, sharedNode.position.x], [439, 439, 439])
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('the individual sun shadow stays until the idle batch can draw its first pose', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    engine.getCaps().instancedArrays = true
    const scene = new core.Scene(engine)
    const batch = loadModule('babylon/world/sunShadowProxyBatch.ts', {'@babylonjs/core': core})
    const {MonsterIdleSunShadow} = loadModule('babylon/monsters/monsterIdleSunShadow.ts', {
        '@babylonjs/core': core,
        '@/babylon/world/sunShadowProxyBatch': batch,
        './codebook/monsterIdleShadowGeometry.json': {default: {
            'monster.gltf': {
                positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2],
                minimum: [0, 0, 0], maximum: [1, 1, 0],
                bindPositions: [0, 0, 0, 1, 0, 0, 0, 1, 0], bones: Array(12).fill(0),
                weights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
            },
        }},
    })
    try {
        const sun = new core.ShadowGenerator(128, new core.DirectionalLight('sun', core.Vector3.Down(), scene))
        const map = sun.getShadowMap()
        map.refreshRate = 2
        let shaderReady = false
        let poseFrame
        let shaderChecks = 0
        const idleShadow = new MonsterIdleSunShadow('monster.gltf', scene, sun)
        const [proxy] = map.renderList
        sun.isReady = (subMesh, instances) => {
            assert.equal(subMesh.getMesh(), proxy)
            assert.equal(instances, true)
            assert.equal(proxy.thinInstanceCount, 1)
            assert.equal(engine.currentRenderPassId, map.renderPassId)
            shaderChecks++
            return shaderReady
        }
        idleShadow.setIdleModel({
            get frame() { return poseFrame },
            start() {},
            getSkinMatrices: () => core.Matrix.Translation(0, 1, 0).m,
        })
        const body = core.MeshBuilder.CreateBox('body', {}, scene)
        sun.addShadowCaster(body, false)
        const renderShadow = () => {
            assert.equal(map._shouldRender(), true)
            map.onBeforeBindObservable.notifyObservers(map)
        }
        const assertIndividualCaster = () => {
            assert.ok(map.renderList.includes(body))
            assert.equal(proxy.thinInstanceCount, 0)
        }

        idleShadow.useIdleCaster(body, {})
        assertIndividualCaster()
        renderShadow()
        assertIndividualCaster()
        assert.equal(shaderChecks, 0)

        poseFrame = 10
        assert.equal(map._shouldRender(), false)
        renderShadow()
        assertIndividualCaster()
        assert.equal(shaderChecks, 1)

        shaderReady = true
        assert.equal(map._shouldRender(), false)
        renderShadow()
        assert.ok(!map.renderList.includes(body))
        assert.equal(proxy.thinInstanceCount, 1)
        assert.equal(proxy.getVerticesData(core.VertexBuffer.PositionKind)[1], 1)

        idleShadow.useAnimatedCaster(body)
        assert.equal(map._shouldRender(), false)
        renderShadow()
        assertIndividualCaster()
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('adding a caster to an occupied shadow batch uploads its matrix before drawing', async t => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    engine.getCaps().instancedArrays = true
    const scene = new core.Scene(engine)
    const {SunShadowProxyBatch} = loadModule('babylon/world/sunShadowProxyBatch.ts', {'@babylonjs/core': core})
    try {
        const mesh = core.MeshBuilder.CreateBox('shadow proxy', {}, scene)
        const batch = new SunShadowProxyBatch(mesh, undefined, {registerCaster() {}, trackBounds: true})
        const first = core.Matrix.Translation(-2, 0, 0)
        const second = core.Matrix.Translation(3, 0, 1)
        batch.add(first)
        batch.flush()
        const buffer = mesh.getVertexBuffer('world0').getBuffer()
        const upload = t.mock.method(engine, 'updateDynamicVertexBuffer', () => {})

        batch.add(second)
        batch.flush()

        assert.equal(mesh.thinInstanceCount, 2)
        assert.equal(mesh.getVertexBuffer('world0').getBuffer(), buffer)
        const [destination, data, offset, length] = upload.mock.calls[0].arguments
        assert.equal(destination, buffer)
        assert.equal(offset, 0)
        assert.equal(length, 32 * Float32Array.BYTES_PER_ELEMENT)
        assert.deepEqual(data.slice(16, 32), second.m)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})

test('actor preparation processes one job per frame and releases waiters on scene disposal', async () => {
    const visual = loadModule('babylon/scene/actorVisualPreparation.ts', {})
    let dispose
    const scene = {onDisposeObservable: {addOnce: callback => {dispose = callback}}}
    const calls = []
    visual.startActorVisualPreparation(scene)
    assert.ok(visual.enqueueActorVisualPreparation(scene, () => calls.push('monster')))
    const pending = visual.waitForActorVisualPreparation(scene).then(() => calls.push('NPC'))
    visual.enqueueActorVisualPreparation(scene, () => calls.push('removed'))
    visual.flushActorVisualPreparation(scene, performance.now())
    assert.deepEqual(calls, ['monster'])
    dispose()
    await pending
    assert.deepEqual(calls, ['monster', 'NPC'])
    assert.equal(visual.enqueueActorVisualPreparation(scene, () => {}), false)
})

test('sea extends under the sloping bank but skips inland tiles and higher ponds', () => {
    const {seaRectangles} = loadModule('babylon/world/seaWaterSurface.ts', {
        './terrainRoofShape': loadModule('babylon/world/terrainRoofShape.ts', {}),
    })
    const land = {type: 1, height: 5}
    const bed = {type: 1, height: 3}
    const sea = {type: 50, height: 4}
    const pond = {type: 50, height: 6}
    const rectangles = seaRectangles([[land, land, bed, sea], [land, land, bed, pond]], 4, {minX: 0, maxX: 1, minZ: -1, maxZ: 3})
    assert.deepEqual(rectangles, [
        {minX: 0, maxX: 1, minZ: -1, maxZ: -1},
        {minX: 0, maxX: 0, minZ: 1, maxZ: 3},
        {minX: 1, maxX: 1, minZ: 1, maxZ: 2},
    ])
    assert.deepEqual(seaRectangles([[land]], 5, {minX: 0, maxX: 0, minZ: 0, maxZ: 0}), [])
    assert.deepEqual(seaRectangles([], 4, {minX: -4, maxX: 4, minZ: -4, maxZ: 4}), [
        {minX: -4, maxX: 4, minZ: -4, maxZ: 4},
    ])
})

test('water reuses the visible shoreline and rebuilds it when nearby terrain changes', () => {
    const uploads = []
    const mesh = {setEnabled() {}, getScene() {}, onDisposeObservable: {addOnce() {}}}
    const {TerrainWaterSurface} = loadModule('babylon/world/terrainWaterSurface.ts', {
        '@babylonjs/core': {
            Matrix: {Translation: (x, y, z) => ({x, y, z})},
            Vector2: class {set() {}},
            Texture: {},
            RawTexture: {CreateRGBATexture: () => ({dispose() {}, update: pixels => uploads.push(pixels.slice())})},
        },
        '@/babylon/builder': {Builder: {createHorizontalPlane: () => mesh}},
        './terrainRoofShape': {WATER_BLOCK_TYPE: 50, TERRAIN_CARDINAL_EDGES: [[1, 0], [-1, 0], [0, 1], [0, -1]]},
        './terrainWaterMaterial': {configureTerrainWater() {}, WATER_FIELD_RESOLUTION: 6, POND_DISTANCE_RANGE: 3},
        './worldInstanceBuffers': {updateWorldInstanceBuffers() {}},
    })
    const surface = new TerrainWaterSurface({})
    const map = Array.from({length: 5}, () => Array.from({length: 5}, () => ({type: 1, height: 0})))
    map[2][2].type = 50
    surface.render([{x: 2, z: 2, height: 0}], map, 0)
    surface.render([{x: 2, z: 2, height: 0}], map, 0)
    assert.equal(uploads.length, 1)
    map[2][3].type = 50
    surface.render([{x: 2, z: 2, height: 0}], map, 1)
    assert.equal(uploads.length, 2)
    assert.notDeepEqual(uploads[0], uploads[1])
})

test('actor lighting matches the previous stable sort and retains arrays when lights do not change', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {updateActorLightMesh} = loadModule('babylon/scene/lighting/meshLighting.ts', {
        '@babylonjs/core': core,
        '@/babylon/scene/lighting/staticLighting': {
            getActorStaticLightLimit: host => host.actorLimit,
            getStaticLightLimit: host => host.slotLimit,
        },
    })
    let seed = 37
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
    let distanceChecks = 0
    const Vector3 = {...core.Vector3, DistanceSquared: (a, b) => {
        distanceChecks++
        return core.Vector3.DistanceSquared(a, b)
    }}
    const {updateActorLightMesh: countedUpdate} = loadModule('babylon/scene/lighting/meshLighting.ts', {
        '@babylonjs/core': {Vector3},
        '@/babylon/scene/lighting/staticLighting': {
            getActorStaticLightLimit: host => host.actorLimit,
            getStaticLightLimit: host => host.slotLimit,
        },
    })
    const mesh = {position: core.Vector3.Zero(), _lightSources: [], dirty: 0,
        getAbsolutePosition() {return this.position}, get lightSources() {return this._lightSources},
        _markSubMeshesAsLightDirty() {this.dirty++}}
    for (let iteration = 0; iteration < 1000; iteration++) {
        const host = {indoor: random() < .5, sunLight: {}, personalLight: {},
            actorLimit: iteration % 5, slotLimit: iteration % 9,
            localPlayerLightWarmingMeshes: new Set(), staticLightSlots: Array.from({length: 8}, () => ({
                source: random() < .25 ? null : {},
                light: {position: new core.Vector3(Math.floor(random() * 7), 0, 0), range: Math.floor(random() * 8)},
            }))}
        const available = host.staticLightSlots.slice(0, host.slotLimit)
        const nearest = available.filter(slot => slot.source != null)
            .filter(slot => core.Vector3.DistanceSquared(slot.light.position, mesh.position) <= slot.light.range ** 2)
            .sort((a, b) => core.Vector3.DistanceSquared(a.light.position, mesh.position) - core.Vector3.DistanceSquared(b.light.position, mesh.position))
            .slice(0, host.actorLimit)
        const staticLights = [...nearest, ...available.filter(slot => !nearest.includes(slot))]
            .slice(0, host.actorLimit).map(slot => slot.light)
        const expected = host.indoor ? [host.personalLight, ...staticLights] : [host.sunLight, host.personalLight, ...staticLights]
        updateActorLightMesh(host, mesh)
        assert.deepEqual(mesh.lightSources, expected)
        const retained = mesh.lightSources, dirty = mesh.dirty
        distanceChecks = 0
        countedUpdate(host, mesh)
        assert.equal(mesh.lightSources, retained)
        assert.equal(mesh.dirty, dirty)
        assert.ok(distanceChecks <= available.filter(slot => slot.source != null).length)
    }
})

test('type index follows addition, removal and clearing, preserving closest-object tie order', async () => {
    const core = await import('@babylonjs/core/index.js')
    class StaticContainer {
        constructor(type, position, status) {Object.assign(this, {type, position, status, renderPosition: position})}
        getSize() {return 1}
        getWalkableHeight() {return null}
        getSizeX() {return 1}
        getSizeZ() {return 1}
        getCollisionTolerance() {return .12}
        clearRenderMatrices() {}
        dispose() {}
    }
    const {StaticsManager: manager} = loadModule('babylon/world/statics/staticsManager.ts', {
        '@game/world/statics/shrubs': {shrubsById: new Map()},
        '@/babylon/world/worldRenderer': {WorldRenderer: {}},
        '@babylonjs/core': core,
        '@game/world/statics/staticContainers': require('../../../server/darkenlight_server/src/world/statics/staticContainers.ts'),
        '@/babylon/world/statics/objects/campObjects': {StaticContainer},
        '@/data/myPlayer': {MyPlayer: {worldId: 1}},
        './staticVariation': loadModule('babylon/world/statics/staticVariation.ts', {}),
        '@game/world/statics/frostmereCamp': {FROSTMERE_CAMP: {worldId: 2}},
        vue: require('vue'),
        '@/babylon/world/statics/objects/shrubs': {Shrub: class {}},
        '@/babylon/world/statics/objects/walls': {StoneEntrance: class {}},
        '@/babylon/materials': {MaterialEnum1: {WOOD_1: {}, STEEL_1: {}, WOOD_2: {}}},
        '@/babylon/scene/lights': {Lights: {clearStaticLights() {}}},
        '@/babylon/world/statics/staticFireBatches': {StaticFireBatches: {clear() {}, flush() {}}},
        '@/babylon/world/statics/staticFireParticleManager': {StaticFireParticleManager: {flush() {}}},
        '../sunShadowProxyBatch': {StaticSunShadowBoxes: {walls: [], flush() {}}},
        '../taperedBlockBatch': {taperedBlockBatches: []},
        '@/babylon/world/masonryBatch': {masonryBatches: []},
        '@/babylon/world/staticPrismBatch': {staticShapeBatches: []},
        '../stoneBatch': {StoneBatch: {clear() {}, flush() {}}},
    })
    manager.getBaseHeight = () => 0
    manager.resolveStackedStaticPositions = () => {}
    manager.renderObjects = () => {}
    for (let i = 0; i < 5000; i++) manager.allStatics.push({type: 101, position: {x: 100, z: 100}, dispose() {}})
    for (const x of [-1, 1, 8]) manager.addObject({tp: 305, x, z: 0, meta: {containerId: 'barrel' + x}})
    manager.addObject({tp: 315, x: 0, z: 0, meta: {containerId: 'chest'}})
    // Queries must use the type index, never iterate unrelated scenery.
    manager.allStatics[Symbol.iterator] = () => {throw new Error('scanned all statics')}
    const position = core.Vector3.Zero()
    assert.equal(manager.closestContainer(position).type, 315)
    manager.removeObjectAt(0, 0, 315)
    assert.equal(manager.closestContainer(position).position.x, 1)
    assert.equal(manager.getClosestStaticInDistance(305, position, 2).position.x, 1)
    assert.equal(manager.getClosestStaticInDistance(999, position, 2), null)
    manager.removeObjectAt(1, 0, 305)
    assert.equal(manager.getClosestStaticInDistance(305, position, 2).position.x, -1)
    manager.removeObjectAt(-1, 0, 305)
    assert.equal(manager.getClosestStaticInDistance(305, position, 2), null)
    manager.clearWorld()
    assert.equal(manager.closestContainer(position), null)
    assert.equal(manager.staticsByType.size, 0)
    manager.addObject({tp: 305, x: 0, z: 0})
    assert.equal(manager.getClosestStaticInDistance(305, position, 2).position.x, 0)
})

test('static stacking is reused until terrain, floors, or scenery change', () => {
    const world = {blockMap: [[{totalHeight: 2}, {totalHeight: 2}]], renderRevision: 0}
    const floors = {floorTilesRevision: 0, height: 0, getFloorHeightAtTile() {return this.height}}
    const {StaticsManager: manager} = loadModule('babylon/world/statics/staticsManager.ts', {
        '@game/world/statics/shrubs': {shrubsById: new Map()},
        '@/babylon/world/worldRenderer': {WorldRenderer: {}},
        vue: {ref: value => ({value})},
        '@/data/myPlayer': {MyPlayer: {worldId: 1}},
        '@/data/worldDataManager': {WorldDataManager: {
            worldDataMap: new Map([[1, world]]), getBlockMap: () => world.blockMap,
        }},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: floors},
        './objects/woodenPier': {WoodenPier: class {}},
        '@/babylon/world/statics/objects/campObjects': {StaticContainer: class {}},
        '@/babylon/world/statics/objects/walls': {StoneEntrance: class {}},
        '@/babylon/world/statics/objects/shrubs': {Shrub: class {}},
        '@/babylon/world/statics/objects/cemeteryEmberBowl': {CemeteryEmberBowl: class {}},
        '@/babylon/world/statics/objects/cemeteryObjects': {CemeteryPedestal: class {}},
    })
    let reads = 0
    const prop = (type, surface, onStatic) => ({
        type, position: {x: 0, y: 0, z: 0}, renderPosition: {y: 0},
        getPlacementSurfaceHeight() {reads++; return surface},
        shouldPlaceOnStatic: () => onStatic, dispose() {},
    })
    const table = prop(304, 0.4, false), lamp = prop(263, null, true)
    const unrelated = prop(304, null, false)
    unrelated.position.z = 1
    manager.staticsByTile.set('0;0', new Set([table, lamp]))
    manager.staticsByTile.set('0;1', new Set([unrelated]))
    manager.allStatics.push(unrelated)
    manager.allStatics.push(table, lamp)
    for (let i = 0; i < 100; i++) manager.resolveStackedStaticPositions()
    assert.equal(reads, 3)
    assert.equal(lamp.renderPosition.y, 2.4)

    world.blockMap[0][0].totalHeight = 4
    world.renderRevision++
    manager.resolveStackedStaticPositions()
    assert.equal(lamp.renderPosition.y, 4.4)
    assert.equal(reads, 5)
    floors.height = 0.5
    floors.floorTilesRevision++
    manager.resolveStackedStaticPositions()
    assert.equal(lamp.renderPosition.y, 4.9)
    const beforeRemoval = reads
    manager.removeObjectAt(0, 0, 304, false)
    manager.resolveStackedStaticPositions()
    assert.equal(lamp.renderPosition.y, 4.5)
    assert.equal(reads, beforeRemoval + 1)

    floors.height = 0
    floors.floorTilesRevision++
    const surface = {surfaceRevision: 1, sampleSurface(x, z) {return z === 0 ? 4.6 : undefined}}
    manager.resolveStackedStaticPositions(surface)
    assert.equal(lamp.position.y, 4.6)
    assert.equal(lamp.renderPosition.y, 4.6)
    const onSlopeReads = reads
    manager.resolveStackedStaticPositions(surface)
    assert.equal(reads, onSlopeReads)
    surface.sampleSurface = () => undefined
    surface.surfaceRevision++
    manager.resolveStackedStaticPositions(surface)
    assert.equal(lamp.renderPosition.y, 4)
})

test('personal shadow casters refresh even without static lights', async () => {
    const core = await import('@babylonjs/core/index.js')
    const config = loadModule('babylon/scene/lighting/lightConfig.ts', {'@babylonjs/core': core})
    const {resetStaticLighting, onLightsFrame} = loadModule('babylon/scene/lighting/staticLighting.ts', {
        '@babylonjs/core': core, '@/babylon/scene/lighting/lightConfig': config,
    })
    let updates = 0
    const host = {staticLights: new Map(), updateDayNightLighting() {}, updateActorStaticShadowCasters() { updates++ }}
    resetStaticLighting(host)
    onLightsFrame(host, 0)
    onLightsFrame(host, config.ACTOR_STATIC_SHADOW_CASTER_UPDATE_SECONDS / 2)
    assert.equal(updates, 1)
    onLightsFrame(host, config.ACTOR_STATIC_SHADOW_CASTER_UPDATE_SECONDS / 2)
    assert.equal(updates, 2)
})

test('static smoke reuses a detached GPU system with new emitters and releases it on scene disposal', async ({mock}) => {
    mock.timers.enable({apis: ['setTimeout']})
    const core = await import('@babylonjs/core/index.js')
    const scene = {
        particleSystems: [], onDisposeObservable: new core.Observable(),
        addParticleSystem(system) { this.particleSystems.push(system) },
        removeParticleSystem(system) { this.particleSystems = this.particleSystems.filter(s => s !== system) },
    }
    class Smoke {
        static IsSupported = true
        gravity = core.Vector3.Zero()
        constructor(name, options) {
            this.name = name
            this.capacity = options.capacity
            scene.addParticleSystem(this)
        }
        getCapacity() { return this.capacity }
        addColorGradient() {}
        start() { this.running = true }
        stop() { this.running = false }
        reset() { this.cleared = true }
        dispose() { this.disposed = true; scene.removeParticleSystem(this) }
    }
    const {StaticFireParticleManager: fires} = loadModule('babylon/world/statics/staticFireParticleManager.ts', {
        '@babylonjs/core': {...core, GPUParticleSystem: Smoke, Texture: class {dispose() {}},
            ShaderStore: {ShadersStore: {gpuUpdateParticlesVertexShader: 'STATIC_FIRE_BALLISTIC_EMITTER'}, ShadersStoreWGSL: {}}},
        '@/babylon/scene/lighting/lightConfig': {USE_SHARED_GPU_STATIC_FIRE_PARTICLES: true, STATIC_FIRE_SMOKE_PARTICLE_FACTORS: [1]},
        '@/settings/settings': {Settings: {detailLevel: {level: 1}}},
    })
    const add = x => fires.register(scene, String(x), {profile: 'wallTorch', x, y: 1, z: 2,
        smokeHalfWidth: 0, smokeHalfDepth: 0, smokeMinY: 0, smokeMaxY: 1})
    add(1)
    add(2)
    fires.flush()
    const first = scene.particleSystems[0]
    fires.unregister('1')
    fires.unregister('2')
    fires.flush()
    assert.equal(first.running, false)
    mock.timers.tick(10000)
    assert.equal(scene.particleSystems.length, 0)
    assert.ok(first.cleared)
    add(3)
    fires.flush()
    assert.deepEqual(scene.particleSystems, [first])
    assert.ok(first.running)
    assert.equal(first.maxActiveParticleCount, first.getCapacity() / 2)
    const point = core.Vector3.Zero()
    first.particleEmitterType.particlePositionGenerator(0, null, point)
    assert.equal(point.x, 3)
    add(4)
    add(5)
    fires.flush()
    mock.timers.tick(10000)
    assert.equal(scene.particleSystems.length, 1)
    assert.equal(fires.spareSystems.size, 1)
    scene.onDisposeObservable.notifyObservers(scene)
    assert.equal(scene.particleSystems.length, 0)
    assert.equal(fires.spareSystems.size, 0)
    assert.ok(first.disposed)
})

test('static lights share intensity during handoff and respect both budgets', async () => {
    const core = await import('@babylonjs/core/index.js')
    const config = loadModule('babylon/scene/lighting/lightConfig.ts', {'@babylonjs/core': core})
    for (const [level, real, extra] of [[1, 3, 2], [2, 4, 3], [3, 5, 5]]) {
        const engine = new core.NullEngine()
        const scene = new core.Scene(engine)
        const pos = core.Vector3.Zero()
        const Settings = {detailLevel: {level}, isDetalLevelHigh: () => level === 3,
            isPhoneOrTablet: () => false, isShadowsEnabled: () => false}
        const deps = {'@babylonjs/core': core, './lightConfig': config,
            '@/babylon/scene/lighting/lightConfig': config, '@/data/myPlayer': {MyPlayer: {myChar: {pos}}},
            '@/settings/settings': {Settings, getBrightnessIntensityFactor: () => 1},
            '@/babylon/materials': {Materials: {blockMat1: {}}}}
        const shader = loadModule('babylon/scene/lighting/staticShaderLighting.ts', deps)
        const lighting = loadModule('babylon/scene/lighting/staticLighting.ts', {...deps, './staticShaderLighting': shader,
            '@/babylon/scene/lighting/gameSpotLight': loadModule('babylon/scene/lighting/gameSpotLight.ts', deps)})
        const host = {staticLights: new Map(), indoor: true, sunLight: {getScene: () => scene},
            updateDayNightLighting() {}, updateActorLightMeshes() {}, updateActorStaticShadowCasters() {}, updateSharedLightMeshes() {}}
        lighting.resetStaticLighting(host)
        lighting.configureStaticLightMaterials(host)
        const pulse = {speed: 1.24, phase: .37, amplitude: .09}
        const register = i => lighting.registerStaticLight(host, String(i), new core.Vector3(i, 0, 0),
            {color: core.Color3.White(), height: 2, intensity: 1, range: 10, pulse: i === real ? pulse : undefined})
        for (let i = 0; i <= real; i++) register(i)
        const tick = () => lighting.onLightsFrame(host, 0.05)
        for (let i = 0; i < 10; i++) tick()
        assert.equal(host.shaderLights[0].id, String(real))
        const material = new core.PBRMaterial('receiver', scene)
        shader.addStaticShaderLighting(material)
        const plugin = material.pluginManager.getPlugin('StaticShaderLighting')
        const mesh = {lightSources: [null, ...host.staticLightSlots.map(s => s.light)]}
        const uniforms = {}
        const bind = () => plugin.hardBindForSubMesh({
            updateFloat4: (name, ...values) => { uniforms[name] = values },
        }, scene, engine, {getRenderingMesh: () => mesh})
        bind()
        assert.deepEqual(uniforms.staticPos0, [real, 2, 0, 10])
        assert.equal(uniforms.staticPos1[3], 0)
        const omitted = mesh.lightSources.pop()
        bind()
        assert.deepEqual(uniforms.staticPos1, [omitted.position.x, 2, 0, 10])
        mesh.lightSources.push(omitted)
        bind()
        assert.equal(uniforms.staticPos1[3], 0)
        const writes = []
        const buffer = {useUbo: true, updateFloat4: (name, ...values) => writes.push([name, ...values])}
        const draw = (ubo = buffer) => {
            writes.length = 0
            plugin.hardBindForSubMesh(ubo, scene, engine, {getRenderingMesh: () => mesh})
            return writes.length
        }
        assert.ok(draw() > 0)
        assert.equal(draw(), 0)
        mesh.lightSources.pop()
        assert.ok(draw() > 0)
        const other = mesh.lightSources[1]
        mesh.lightSources[1] = omitted
        assert.ok(draw() > 0, 'same length, different lights')
        assert.deepEqual(writes.find(w => w[0] === 'staticPos1').slice(1), [other.position.x, 2, 0, 10])
        mesh.lightSources[1] = other
        mesh.lightSources.push(omitted)
        assert.ok(draw() > 0)
        assert.ok(draw({...buffer}) > 0, 'new material buffer')
        assert.ok(draw() > 0)
        scene.incrementRenderId()
        assert.ok(draw() > 0, 'refresh animated lights in a new pass')
        const plain = {...buffer, useUbo: false}
        assert.ok(draw(plain) > 0)
        assert.ok(draw(plain) > 0)
        pos.x = real
        let blended = false
        for (let i = 0; i < 20; i++) {
            tick()
            for (const source of host.staticLights.values()) {
                const spot = host.staticLightSlots.find(s => s.source === source)
                const total = (spot?.light.intensity ?? 0) + source.shaderIntensity
                // The pulsing source moves from the shader fallback into a real spotlight.
                const factor = source.id === String(real)
                    ? 1 + pulse.amplitude * Math.sin(host.staticLightFlickerTime * pulse.speed + pulse.phase) : 1
                assert.ok(Math.abs(total - config.STATIC_LIGHT_DEFAULT_BRIGHTNESS_FACTOR * factor) < 1e-6)
                if (spot?.light.intensity && source.shaderIntensity) blended = true
            }
        }
        assert.ok(blended)
        assert.equal(host.shaderLights[0].id, '0')
        for (let i = real + 1; i < real + extra + 3; i++) register(i)
        for (const x of [0, real + extra, 1]) {
            pos.x = x
            for (let i = 0; i < 50; i++) {
                tick()
                assert.ok(host.shaderLights.length <= extra)
            }
            assert.equal(host.shaderLights.length, extra)
            assert.equal(host.staticLightSlots.filter(s => s.active && s.weight === 1).length, real)
            assert.ok(host.staticLightSlots.some(s => s.source.id === String(x)))
        }
        for (const id of host.staticLights.keys()) lighting.unregisterStaticLight(host, id)
        for (let i = 0; i < 10; i++) tick()
        assert.equal(host.staticLights.size, 0)
        assert.equal(host.shaderLights.length, 0)
        scene.incrementRenderId()
        assert.equal(draw(), 1)
        assert.deepEqual(writes[0], ['staticPos0', 0, 0, 0, 0])
        scene.incrementRenderId()
        assert.equal(draw(), 0, 'an empty UBO remains cleared across frames')
        engine.dispose()
    }
})

test('unchanged static lights do not reschedule assignment or invalidate a shadow map', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {registerStaticLight, unregisterStaticLight} = loadModule('babylon/scene/lighting/staticLighting.ts', {
        '@babylonjs/core': core,
    })
    const host = {staticLights: new Map(), staticLightSlots: [], staticLightAssignmentsDirty: false}
    const id = 'torch'
    const position = new core.Vector3(1, 2, 3)
    const profile = {color: core.Color3.White(), height: 1, intensity: 2, range: 4}
    registerStaticLight(host, id, position, profile)
    let invalidations = 0
    host.staticLightSlots.push({source: host.staticLights.get(id), shadow: {
        getDarkness: () => 0, getShadowMap: () => ({resetRefreshCounter() {invalidations++}}),
    }})
    host.staticLightAssignmentsDirty = false
    for (let i = 0; i < 100; i++) registerStaticLight(host, id, position, {...profile})
    assert.equal(host.staticLightAssignmentsDirty, false)
    assert.equal(invalidations, 0)

    position.y++
    assert.equal(host.staticLights.get(id).position.y, position.y)
    registerStaticLight(host, id, position, profile)
    assert.equal(host.staticLightAssignmentsDirty, true)
    assert.equal(invalidations, 1)
    unregisterStaticLight(host, id)
    host.staticLightAssignmentsDirty = false
    unregisterStaticLight(host, id)
    assert.equal(host.staticLightAssignmentsDirty, false)
    registerStaticLight(host, id, position, profile)
    assert.equal(host.staticLightAssignmentsDirty, true)
    assert.equal(invalidations, 2)
})

test('name overlay uses visible IDs and tolerates IDs removed before the next visibility pass', async () => {
    const core = await import('@babylonjs/core/index.js')
    const position = {x: 1, y: 1}
    const entity = {nameDisplayTime: 100, getNameTextNodeScreenPosition: () => position,
        mobType: {name: 'monster'}, name: 'npc', getRelationToMyPlayer: () => 'NEUTRAL',
        getName() {return this.name}, getTitle: () => 'title'}
    const makeManager = (mapKey, setKey) => {
        const map = new Map([[1, entity]])
        map.forEach = () => {throw new Error('scanned all loaded entities')}
        return {[mapKey]: map, [setKey]: new Set([1, 999])}
    }
    const MonsterManager = makeManager('monsters', 'visibleMonsters')
    MonsterManager.updateOccludedName = mob => { mob.occludedNameUntil = 0 }
    const CharacterManager = makeManager('characters', 'visibleCharacters')
    const NpcManager = {...makeManager('npcs', 'visibleNpcs'), ...makeManager('guards', 'visibleGuards')}
    NpcManager.guards.set(1, {...entity, name: 'guard'})
    const {OverlayLabels} = loadModule('gui/overlay/overlayLabels.ts', {
        '@/data/storyManager': {StoryManager: {npcQuestMarkers: new Map()}},
        '@babylonjs/core': core,
        '@/babylon/monsters/monsterManager': {MonsterManager},
        '@/babylon/character/characterManager': {CharacterManager},
        '@/babylon/npc/npcManager': {NpcManager},
        '@/data/myPlayer': {MyPlayer: {myChar: {nameDisplayTime: 0}}},
        '@/babylon/world/groundItemsManager': {GroundItemsManager: {updateOccludedNames() {}, occludedNames: new Map()}},
        '@/gui/overlay/targetSelector': {TargetSelector: {}},
    })
    const overlay = new OverlayLabels({})
    const rendered = []
    overlay.getTemporaryNameAlpha = () => 1
    overlay.renderName = () => rendered.push('monster')
    overlay.renderCharacterLabel = () => rendered.push('character')
    overlay.renderNpcLabel = (_actor, _position, name) => rendered.push(name)
    overlay.renderNames(1)
    assert.deepEqual(rendered, ['monster', 'character', 'npc', 'guard'])
})

test('only nearby hidden monsters outside party aggro get an automatic name without overriding hover', () => {
    let behind = true, probes = 0
    const player = {pos: {x: 20, y: 0, z: 30}, nameDisplayTime: 0}
    const party = {state: {value: {members: [{id: 2}]}}}
    const deps = {
        '@/data/myPlayer': {MyPlayer: {myChar: player}},
        '@/data/partyManager': {PartyManager: party},
        '@/babylon/scene/renderer': {Renderer: {isPointOccluded() { probes++; return behind }}},
        '@/babylon/scene/nameOcclusion': loadModule('babylon/scene/nameOcclusion.ts', {}),
        '@/gui/overlay/targetSelector': {TargetSelector: {}},
        '@/babylon/character/characterManager': {CharacterManager: {visibleCharacters: new Set()}},
        '@/babylon/npc/npcManager': {NpcManager: {visibleGuards: new Set(), visibleNpcs: new Set()}},
        '@/babylon/world/groundItemsManager': {GroundItemsManager: {updateOccludedNames() {}, occludedNames: new Map()}},
    }
    const {MonsterManager} = deps['@/babylon/monsters/monsterManager'] = loadModule('babylon/monsters/monsterManager.ts', deps)
    const {OverlayLabels} = loadModule('gui/overlay/overlayLabels.ts', deps)
    const mob = {pos: {x: 26, y: 3, z: 38}, model: {isActive: () => true}, mobType: {name: 'Kobold'},
        getTargetMarkerPosition: () => undefined, getModelHeight: () => 1.7,
        nameDisplayTime: 0, occludedNameUntil: 0, nextNameProbe: 0, getNameTextNodeScreenPosition: () => ({x: 1, y: 1}),
        getRelationToMyPlayer: () => 'ENEMY', aggroCharacterId: 3}
    MonsterManager.visibleMonsters.add(42)
    MonsterManager.monsters.set(42, mob)
    const overlay = new OverlayLabels({})
    const names = []
    overlay.renderName = (_, name) => names.push(name)
    const draw = time => { names.length = 0; overlay.renderNames(time); return names.slice() }
    assert.deepEqual(draw(1000), ['Kobold'])
    for (let t = 1016; t < 2000; t += 16) assert.deepEqual(draw(t), ['Kobold'])
    assert.deepEqual(draw(1999), ['Kobold'])
    assert.equal(probes, 1)
    assert.deepEqual(draw(2000), ['Kobold'])
    assert.equal(probes, 2)
    assert.equal(mob.nameDisplayTime, 0)
    mob.pos.x += .01
    assert.deepEqual(draw(2060), [])
    mob.pos.x = 26
    draw(2100)
    assert.equal(probes, 2, 'crossing the range boundary must not restart the probe timer')
    mob.aggroCharacterId = 2
    assert.deepEqual(draw(3000), [])
    assert.equal(probes, 2)
    party.state.value = null
    assert.deepEqual(draw(3010), ['Kobold'])
    mob.aggroOnYou = true
    assert.deepEqual(draw(3020), [])
    mob.nameDisplayTime = 4100
    assert.deepEqual(draw(3200), ['Kobold'])
    mob.aggroOnYou = false
    assert.deepEqual(draw(4000), ['Kobold'])
    assert.equal(probes, 3)
    assert.deepEqual(draw(4010), ['Kobold'])
    behind = false
    assert.deepEqual(draw(5009), ['Kobold'])
    assert.equal(probes, 4)
    assert.deepEqual(draw(5010), ['Kobold'])
    assert.deepEqual(draw(5260), [])
    assert.deepEqual(draw(6009), [])
    assert.equal(probes, 5, 'a clear view is cached for the same interval')
})

test('effect synchronization visits visible entities and ends effects when entities leave view', () => {
    const char = {id: 1, publiclyVisibleAffects: new Map([[6, 1]]), isEffectVisible: () => true}
    const monster = {id: 2, killedTime: 0, publiclyVisibleAffects: new Map([[5, 1]]), isEffectVisible: () => true}
    const CharacterManager = {characters: new Map([[1, char]]), visibleCharacters: new Set([1])}
    const MonsterManager = {monsters: new Map([[2, monster]]), visibleMonsters: new Set([2])}
    for (const manager of [CharacterManager.characters, MonsterManager.monsters]) {
        manager.forEach = () => {throw new Error('scanned all loaded entities')}
    }
    const {GfxManager: gfx} = loadModule('babylon/gfx/gfxManager.ts', {
        '@/babylon/character/characterManager': {CharacterManager},
        '@/babylon/monsters/monsterManager': {MonsterManager},
        '@/data/myPlayer': {MyPlayer: {myChar: null}},
    })
    let starts = 0, updates = 0, ends = 0
    const effect = target => ({target, onStart() {starts++}, onUpdate() {updates++}, onEnd() {ends++}})
    gfx.createAffectEffect = effect
    const keys = [gfx.characterAffectKeys, gfx.monsterAffectKeys]
    gfx.syncCharacterAffects(0); gfx.syncMonsterAffects(0); gfx.syncMonsterPersistentEffects(0)
    assert.equal(starts, 2); assert.equal(updates, 2)
    CharacterManager.visibleCharacters.clear(); MonsterManager.visibleMonsters.clear()
    gfx.syncCharacterAffects(1); gfx.syncMonsterAffects(1)
    assert.equal(ends, 2)
    assert.equal(gfx.activeCharacterAffects.size + gfx.activeMonsterAffects.size, 0)
    assert.equal(gfx.characterAffectKeys, keys[0]); assert.equal(gfx.monsterAffectKeys, keys[1])
})

test('tree camera culling skips offscreen trees and keeps a margin at the edge', async () => {
    const core = await import('@babylonjs/core/index.js')
    const species = loadModule('babylon/world/trees/treeSpecies.ts', {})
    const {TreeVariants} = loadModule('babylon/world/trees/treeGenerator.ts', {'@babylonjs/core': core, './treeSpecies': species})
    const {TreeCameraFrustum, getTreeModelBounds} = loadModule('babylon/world/trees/treeRevealBounds.ts', {'@babylonjs/core': core})
    const model = new TreeVariants(671439, 1).get('spruce', 0).models.HIGH
    const radius = getTreeModelBounds(model).radius
    const projection = core.Matrix.PerspectiveFovLH(Math.PI / 2, 1, .1, 100)
    const frustum = new TreeCameraFrustum()
    const position = new core.Vector3(0, 0, 20)
    frustum.update(projection, 0)
    assert.ok(frustum.intersects(model, position, 1))
    // At a 90-degree field of view the right plane is x = z.
    position.x = 20 + radius * Math.SQRT2 + .5
    assert.equal(frustum.intersects(model, position, 1), false)
    frustum.update(projection, 2)
    assert.ok(frustum.intersects(model, position, 1))
    position.x += 10
    assert.equal(frustum.intersects(model, position, 1), false)
})

test('sun shadow boxes merge per chunk independently of roofs that also shadow local lights', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        new core.FreeCamera('camera', new core.Vector3(0, 2, -6), scene).setTarget(core.Vector3.Zero())
        const sun = new core.DirectionalLight('sun', new core.Vector3(-1, -1, 0), scene)
        const shadow = new core.ShadowGenerator(128, sun)
        const Lights = {
            updateActorStaticShadowCasters() {},
            invalidateStaticShadowMaps() {},
            addShadowCaster(mesh, personal) {
                assert.equal(personal, mesh.name.includes('.all.'))
                shadow.addShadowCaster(mesh)
            },
            removeShadowCaster(mesh) {shadow.removeShadowCaster(mesh)},
        }
        const deps = {'@babylonjs/core': core, '@/babylon/scene/lights': {Lights}}
        const {StaticSunShadowBoxes: boxes, createSunShadowGable} = loadModule('babylon/world/sunShadowProxyBatch.ts', {
            ...deps,
            './mergedSunShadowProxies': loadModule('babylon/world/mergedSunShadowProxies.ts', deps),
        })
        const parent = new core.TransformNode('world', scene)
        boxes.initialize(scene, parent)
        const gables = createSunShadowGable(scene, parent)
        boxes.walls.push(core.Matrix.Translation(-2, 0, 0))
        boxes.walls.push(core.Matrix.Translation(2, 0, 0), core.Matrix.Translation(3, 0, 0))
        boxes.flush()
        gables.add(core.Matrix.Translation(2, 1, 0))
        gables.flush()
        scene.render()
        const casters = shadow.getShadowMap().renderList
        assert.deepEqual(casters.map(mesh => mesh.getTotalIndices() / 3).sort((a, b) => a - b), [8, 12, 24])
        assert.equal(scene.getActiveMeshes().length, 0)
        boxes.walls.length = 0
        boxes.flush()
        scene.render()
        assert.deepEqual(casters.map(mesh => mesh.getTotalIndices() / 3), [8])
        gables.clear()
        gables.flush()
        scene.render()
        assert.equal(casters.length, 0)
    } finally {
        engine.dispose()
    }
})

test('tree visibility is reused within a camera tile and refreshed after a viewport change', async () => {
    const core = await import('@babylonjs/core/index.js')
    const species = loadModule('babylon/world/trees/treeSpecies.ts', {})
    const playerPosition = new core.Vector3(0, 0, 0)
    const viewport = {viewPortInitialized: true, visibilityMatrix: [], isPointInVisibleMatrix: () => false}
    const camera = {globalPosition: core.Vector3.Zero(), getViewMatrix() {}, getProjectionMatrix() {}, getTransformationMatrix() {}}
    let updates = 0, tests = 0
    const {TreeManager: trees} = loadModule('babylon/world/treeManager.ts', {
        '@babylonjs/core': core,
        '@/babylon/world/worldRenderer': {WorldRenderer: {}},
        '@/babylon/scene/renderer': {Renderer: {camera}},
        '@/babylon/scene/lights': {Lights: {indoor: false}},
        '@/data/myPlayer': {MyPlayer: {myChar: {pos: playerPosition}}},
        '@/data/worldAreaManager': {WorldAreaManager: {worldId: -1}},
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => [[{height: 0, totalHeight: 0}]]}},
        '@/settings/settings': {Settings: {isShadowsEnabled: () => false,
            isPhoneOrTablet: () => false, detailLevel: {name: 'LOW'}}},
        '@/utils/viewport': {ViewportManager: viewport},
        './collisionGrid': loadModule('babylon/world/collisionGrid.ts', {}),
        './statics/staticVariation': {createStaticVariation: () => ({unit: () => 0})},
        './trees/treeSpecies': species,
        './trees/treeGenerator': {TreeVariants: class {
            warmUp() {}
            get() {return {height: 3, models: {LOW: {}}}}
        }},
        './trees/treeGroundSurface': {createTreeSnowFootprint: () => ({})},
        './trees/treeRevealBounds': {getTreeModelBounds: () => ({radius: 2}), TreeCameraFrustum: class {
            update() {updates++}
            intersects() {tests++; return true}
        }},
        './trees/greyveinThorn': {GreyveinThornBatch: {reveal: {}}},
        './trees/treeRenderer': {TreeRenderer: class {
            setSurfaceDetail() {}
            setShadowCasting() {}
            rebuild() {}
        }},
    })
    await trees.initialize({onDisposeObservable: {addOnce() {}}}, null)
    trees.addTree({x: 0, z: 0, type: species.WORLD_TREE_TYPES.spruce.ids[0], size: 1})
    trees.renderTrees(false)
    playerPosition.x = .2
    trees.renderTrees(false)
    assert.deepEqual([updates, tests], [1, 1])
    playerPosition.x = 1
    trees.renderTrees(false)
    assert.deepEqual([updates, tests], [2, 2])
    viewport.visibilityMatrix = []
    trees.renderTrees(false)
    assert.deepEqual([updates, tests], [3, 3])
    assert.equal(trees.visibleTrees.length, 1, 'a crown can be visible when its tile is outside the viewport')
    camera.globalPosition.set(30, 0, 30)
    viewport.visibilityMatrix = []
    trees.renderTrees(false)
    assert.equal(trees.visibleTrees.length, 0, 'the near-camera fallback leaves distant trees culled')
    assert.deepEqual([updates, tests], [4, 3])
})

test('lantern stands share one batch with upright tools, with wind only on the suspended models', async t => {
    const core = await import('@babylonjs/core/index.js')
    const {Observable, Vector2, Vector3} = core
    const scene = {onBeforeCameraRenderObservable: new Observable()}
    let wind, swingShader
    const player = {pos: new Vector3(3, 0, 4)}
    const prefab = {matrices: []}
    const {lanternTool} = require('../../../server/darkenlight_server/src/world/handTools.ts')
    const items = new Set()
    const type = {id: lanternTool.modelId, cbData: {matCols: 1, matRows: 1},
        mesh: {isDisposed: () => false, getVerticesData: () => [0, -.513, 0, 0, 0, 0]}}
    const EquipManager = {
        itemTypes: new Map([[type.id, type]]),
        getItemType: id => EquipManager.itemTypes.get(id),
        addThinInstance: item => items.add(item),
        removeThinInstance: item => items.delete(item),
    }
    const add = matrix => prefab.matrices.push(matrix)
    class BaseStaticObject {
        constructor(type, position) {this.position = this.renderPosition = position}
    }
    let lightProfile
    const deps = {
        '@babylonjs/core': core,
        '@/babylon/world/statics/objects/baseStaticObject': {BaseStaticObject},
        '@/babylon/world/masonryBatch': {MasonryBatch: {}},
        '@/babylon/world/statics/masonryPedestal': {addMasonryPedestal() {}},
        '@/babylon/world/staticPrismBatch': {StaticPrisms: {prefab, add, addWeatheredWood: add}},
        '@game/world/handTools': {lanternTool},
        '@/babylon/item/equipManager': {EquipManager},
        '@/babylon/world/statics/staticVariation': loadModule('babylon/world/statics/staticVariation.ts', {}),
        '@/babylon/materials': {MaterialEnum1: {WOOD_3: {uv: Vector2.Zero()}}},
        '@/data/myPlayer': {MyPlayer: {worldId: 1, myChar: player}},
        '@/babylon/scene/renderer': {Renderer: {}},
        '@/babylon/scene/lights': {Lights: {registerStaticLight(id, pos, profile) {lightProfile = profile}, unregisterStaticLight() {}}},
        '@/babylon/scene/lighting/lightConfig': loadModule('babylon/scene/lighting/lightConfig.ts', {'@babylonjs/core': core}),
        '@/babylon/world/statics/staticFireParticleManager': {StaticFireParticleManager: {unregister() {}}},
        '@/settings/settings': {Settings: {isDetalLevelHigh: () => true}},
        '../foliageMotion': loadModule('babylon/world/foliageMotion.ts', {'@babylonjs/core': core}),
    }
    deps['../firelight'] = loadModule('babylon/world/firelight.ts', deps)
    const frame = loadModule('babylon/world/statics/lanternFrame.ts', deps)
    const material = {
        getScene: () => scene, onDisposeObservable: new Observable(),
        CustomParts: {}, AttachAfterBind() {},
        AddAttribute() {}, AddUniform(name, type, value) {if (name === 'lanternWind') wind = value},
        Fragment_Before_FinalColorComposition() {}, Vertex_Definitions() {}, Fragment_Definitions() {},
        Vertex_After_WorldPosComputed(source) {swingShader = this.CustomParts.Vertex_After_WorldPosComputed = source},
    }
    frame.configureLanternMaterial(material)
    const {LanternStand} = loadModule('babylon/world/statics/objects/lanternStand.ts', {
        ...deps, '../lanternFrame': frame,
    })
    const stand = new LanternStand(263, player.pos.clone(), Vector2.Zero())
    stand.render()
    stand.setLightVisible(true)
    assert.equal(lightProfile.shadowMotionInterval, 4)
    assert.equal(prefab.matrices.length, 4) // three beams and a hook
    const [mounted] = items
    assert.equal(mounted.type, type)
    assert.ok(mounted.matVector.x > 0)
    assert.match(swingShader, /uvc\.x > 0\.0/)
    const rest = mounted.position.clone()
    stand.render()
    assert.equal(items.size, 1)
    t.mock.method(performance, 'now', () => 2000)
    scene.onBeforeCameraRenderObservable.notifyObservers({})
    assert.equal(wind.z, 2)
    assert.ok(wind.w > 0)
    let seconds
    const effect = {setFloat(name, value) {if (name === 'firelightTime') seconds = value}}
    material.AttachAfterBind(null, effect)
    assert.equal(seconds, 2)
    deps['@/babylon/scene/lights'].Lights.indoor = true
    scene.onBeforeCameraRenderObservable.notifyObservers({})
    material.AttachAfterBind(null, effect)
    assert.equal(wind.w, 0)
    assert.equal(seconds, 2)
    deps['@/settings/settings'].Settings.isDetalLevelHigh = () => false
    material.AttachAfterBind(null, effect)
    assert.equal(seconds, -1)
    assert.deepEqual(mounted.position, rest)
    stand.onDeleteBounceOffset(.1)
    assert.equal(mounted.position.y, rest.y + .1)
    stand.onDeleteBounceOffset(0)

    const {EquipmentDecorationsManager: decorations} = loadModule('babylon/world/equipmentDecorationsManager.ts', {
        ...deps,
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => []}},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {getFloorHeightAtTile: () => 2}},
    })
    decorations.setPreview({codebookId: lanternTool.id, modelId: type.id, materialId: 1, category: 'TOOL', x: 1, z: 2,
        offset: Vector3.Zero(), rotation: Vector3.Zero()})
    assert.equal(items.size, 2)
    const placed = decorations.decorations.get(-1)
    assert.equal(placed.type, mounted.type)
    assert.equal(placed.matVector.x, 0)
    assert.equal(placed.position.y, 2.513)
    assert.ok(placed.quaternion.equals(core.Quaternion.Identity()))
    stand.onHidden()
    assert.deepEqual([...items], [placed])
    stand.render()
    assert.equal(items.size, 2)
    stand.dispose()
    decorations.clearPreview()
    assert.equal(items.size, 0)
})

test('tree wind, reveal and night lighting follow the player without rebuilding geometry', async () => {
    const core = await import('@babylonjs/core/index.js')
    const player = {getModelHeight: () => 2}
    const target = {getModelHeight: () => 3, getBoxSize: () => 4, pos: new core.Vector3(8, 1, 9),
        getTargetMarkerPosition: () => new core.Vector3(8.5, 1.5, 9)}
    const myPlayer = {myChar: player, myModel: {node: {getAbsolutePosition: () => new core.Vector3(2, 0, 3)}}}
    const targeting = {selectedTarget: target}
    const species = loadModule('babylon/world/trees/treeSpecies.ts', {})
    const casters = []
    const lights = {indoor: false, daylightFactor: 1, addShadowCaster(_mesh, personal, local) {casters.push([personal, local])}}
    let rebuilds = 0
    let reveals, nightFill, windCenter
    const {TreeManager: trees} = loadModule('babylon/world/treeManager.ts', {
        '@babylonjs/core': core,
        '@/babylon/world/worldRenderer': {WorldRenderer: {}},
        './collisionGrid': loadModule('babylon/world/collisionGrid.ts', {}),
        './trees/treeSpecies': species,
        './trees/treeGenerator': {TreeVariants: class { warmUp() {} }},
        './trees/treeRevealBounds': loadModule('babylon/world/trees/treeRevealBounds.ts', {'@babylonjs/core': core}),
        './trees/greyveinThorn': {GreyveinThornBatch: {reveal: {}}},
        './trees/treeRenderer': {TreeRenderer: class {
            constructor(_scene, _parent, addCaster, _removeCaster, _setLighting, fill) {
                nightFill = fill
                addCaster({}, 'wood3', true)
                addCaster({}, 'wood6', true)
                addCaster({}, 'needlesShadow', true)
                addCaster({}, 'foliageCard', false)
            }
            setWindCenter(center) {windCenter = center}
            setRevealTargets(...args) {reveals = args}
            rebuild() {rebuilds++}
        }},
        '@/data/myPlayer': {MyPlayer: myPlayer},
        '@/babylon/scene/lights': {Lights: lights},
        '@/gui/targettingManager': {TargetingManager: targeting},
        '@/settings/settings': {Settings: {detailLevel: {name: 'LOW'}}},
    })
    await trees.initialize({onDisposeObservable: {addOnce() {}}}, null)
    trees.onFrame()
    assert.deepEqual(casters, [[false, false], [true, true], [true, true]])
    assert.deepEqual(nightFill.asArray(), [0, .05])
    assert.deepEqual(reveals[0].asArray(), [2, 1.1, 3])
    assert.equal(windCenter, reveals[0])
    assert.deepEqual(reveals[1].asArray(), [8.5, 1.5 + 3 * .55, 9])
    assert.equal(reveals[3], 4 * .8)
    targeting.selectedTarget = player
    lights.daylightFactor = 0
    trees.onFrame()
    assert.deepEqual(nightFill.asArray(), [1, .05])
    assert.equal(reveals[1], null)
    myPlayer.myModel = null
    lights.indoor = true
    trees.onFrame()
    assert.deepEqual(nightFill.asArray(), [0, .05])
    assert.deepEqual(reveals, [null])
    assert.equal(windCenter, null)
    assert.equal(rebuilds, 0)
})

test('idle preparation discards stale work on movement, respects frame budget and deduplicates across stops', ({mock}) => {
    const {IdlePreparation} = loadModule('babylon/scene/idlePreparation.ts', {})
    const queue = new IdlePreparation()
    let now = 0
    mock.method(performance, 'now', () => now)
    const calls = []
    const shared = {}
    function frame(at, moving = false, spent = 0) {
        now = at + spent
        queue.update(at, moving, q => {
            q.add(shared, () => calls.push('shared'))
            q.add(shared, () => calls.push('duplicate'))
            q.add({}, () => calls.push(at))
        })
    }
    frame(0)
    frame(150)
    frame(400)
    frame(420, false, 25)
    assert.deepEqual(calls, [])
    frame(450)
    frame(460)
    frame(480, true)
    frame(1000)
    frame(1400)
    frame(1430)
    assert.deepEqual(calls, ['shared', 1400])
})

test('idle preparation bounds pending async jobs and never chains another job during movement', async ({mock}) => {
    const {IdlePreparation} = loadModule('babylon/scene/idlePreparation.ts', {})
    const queue = new IdlePreparation()
    mock.method(performance, 'now', () => 0)
    const keys = [{id: 1}, {id: 2}, {id: 3}]
    const started = [], finish = []
    function collect(q) {
        for (const key of keys) q.add(key, () => new Promise(resolve => {
            started.push(key)
            finish.push(resolve)
        }))
    }
    for (const at of [0, 400, 420, 600, 800]) queue.update(at, false, collect)
    assert.deepEqual(started, keys.slice(0, 2))
    queue.update(900, true, collect)
    finish[0]()
    await Promise.resolve()
    queue.update(1100, true, collect)
    queue.update(1300, false, collect)
    assert.equal(started.length, 2)
    queue.update(1700, false, collect)
    queue.update(1720, false, collect)
    assert.deepEqual(started, keys)
    finish[1]()
    finish[2]()
})

test('idle preparation only borrows a hidden batch synchronously and skips a batch activated before its turn', ({mock}) => {
    const {IdlePreparation} = loadModule('babylon/scene/idlePreparation.ts', { '@babylonjs/core': require('babylonjs') })
    const queue = new IdlePreparation()
    mock.method(performance, 'now', () => 0)
    const calls = []
    function batch() {
        return {
            enabled: false, isDisposed: () => false, isEnabled() { return this.enabled },
            doNotSyncBoundingInfo: false, thinInstanceCount: 0, subMeshes: [{}],
            getVertexBuffer: () => null,
            thinInstanceSetBuffer(kind, data) {
                this.thinInstanceCount = data ? 1 : 0
                calls.push([kind, this.thinInstanceCount])
            },
            material: {isReadyForSubMesh(mesh, sub, instanced) { calls.push([mesh.thinInstanceCount, instanced]); return false }},
        }
    }
    const hidden = batch(), activated = batch()
    const collect = q => { q.addInstances(hidden); q.addInstances(activated) }
    queue.update(0, false, collect)
    queue.update(400, false, collect)
    queue.update(420, false, collect)
    activated.enabled = true
    queue.update(600, false, collect)
    assert.deepEqual(calls, [['matrix', 1], [1, true], ['matrix', 0]])
    assert.equal(hidden.thinInstanceCount, 0)
    assert.equal(hidden.doNotSyncBoundingInfo, false)
})

test('idle monster preparation combines nearby live entities and current world spawn groups by distance', () => {
    const types = [1, 2, 3, 4].map(id => ({id, templateId: id, group: {id: id < 3 ? 10 : 20}}))
    const localWorldMaps = new Map([[1, {}], [2, {}]])
    const localMonsterSpawns = new WeakMap([
        [localWorldMaps.get(1), [{x: 40, z: 50, grp: 10}, {x: 49, z: 50, grp: 20, mobs: [{type: 3, count: 2}]}, {x: 500, z: 100, mtp: 4}]],
        [localWorldMaps.get(2), [{x: 49, z: 50, mtp: 4}]],
    ])
    const calls = []
    const {MonsterManager} = loadModule('babylon/monsters/monsterManager.ts', {
        '@/babylon/monsters/codebook/monsterCodebook': {MonsterTypes: types},
        '@/babylon/monsters/monsterLoader': {MonsterLoader: {queueTemplate(q, id) { calls.push(id) }}},
        '@/data/myPlayer': {MyPlayer: {worldId: 1, myChar: {pos: {x: 50, z: 50}}}},
        '@/local/worldBundle': {localMonsterSpawns, localWorldMaps},
    })
    MonsterManager.monsters.set(1, {mobType: types[2], pos: {x: 48, z: 50}})
    MonsterManager.monsters.set(2, {mobType: types[1], pos: {x: 55, z: 50}})
    MonsterManager.queueNearbyModels({})
    assert.deepEqual(calls, [3, 2, 1])
})

test('outdoor pile stones need one rock texture and no movable-stone UVs, indoor mixtures retain all biomes', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {PBRCustomMaterial} = await import('@babylonjs/materials/custom/pbrCustomMaterial.js')
    const files = []
    class Texture {
        constructor(url) { files.push(url) }
    }
    const {createCavernRockMaterial} = loadModule('babylon/world/rockyCavern.ts', {
        '@babylonjs/core': {...core, Texture},
        '@babylonjs/materials': {PBRCustomMaterial},
        './cavernBiomes': loadModule('babylon/world/cavernBiomes.ts', {}),
    })
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        const outdoor = createCavernRockMaterial(scene, 8, 'simple')
        assert.deepEqual(files, ['/images/indoor/rocky-cavern-albedo.png'])
        assert.doesNotMatch(outdoor.CustomParts.Vertex_Definitions, /#define CAVERN_STONE_INSTANCES|attribute vec3 cavernBiome/)
        const indoor = createCavernRockMaterial(scene, 15, 'simple')
        assert.equal(files.length, 3)
        assert.match(indoor.CustomParts.Vertex_Definitions, /attribute vec3 cavernBiome/)
        const rock = createCavernRockMaterial(scene, 1, 'HIGH')
        assert.match(rock.CustomParts.Vertex_Definitions, /#define CAVERN_STONE_INSTANCES/)
    } finally {
        scene.dispose()
        engine.dispose()
    }
})
