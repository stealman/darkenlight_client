const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

async function fixture() {
    const core = await import('@babylonjs/core')
    const detailLevel = {name: 'HIGH'}
    const batch = () => ({
        prefab: {matrices: [], uvData: []},
        add(matrix) { return this.prefab.matrices.push(matrix) - 1 },
    })
    const MasonryBatch = batch(), MasonryWithoutSun = batch(), WheelCrossBatch = batch()
    const block1 = batch().prefab, FenceSpears = batch()
    const deps = {
        '@babylonjs/core': core,
        '@/settings/settings': {Settings: {isDetalLevelLow: () => detailLevel.name === 'LOW',
            isDetailLevelMedium: () => detailLevel.name === 'MEDIUM'}},
        '@/data/myPlayer': {MyPlayer: {worldId: 1}},
        '@/babylon/world/statics/staticVariation': loadTsWithStubs('src/babylon/world/statics/staticVariation.ts'),
        '@/babylon/world/statics/staticsCodebook': {DEFAULT_STONE_WALL_WIDTH: 0.5, DEFAULT_STONE_WALL_PRECISION: 5,
            StaticObjectsCodebook: new Map([208, 210, 322, 335].map(id => [id, {sizeX: 1, sizeZ: 1}]))},
        '@/babylon/world/worldRenderer': {WorldRenderer: {block1}},
        '@game/world/statics/cemeteryFence': loadTsWithStubs('../../server/darkenlight_server/src/world/statics/cemeteryFence.ts'),
        '@/babylon/world/stoneAtlas': loadTsWithStubs('src/babylon/world/stoneAtlas.ts'),
        '@/babylon/world/staticPrismBatch': {FenceSpears},
        '../../sunShadowProxyBatch': {StaticSunShadowBoxes: {walls: []}},
        '@/babylon/world/masonryBatch': {MasonryBatch, FenceMasonry: MasonryBatch, MasonryWithoutSun, WheelCrossBatch},
        '@/babylon/world/statics/masonryPedestal': {addMasonryPedestal() {}},
    }
    const load = name => loadTsWithStubs('src/babylon/world/statics/objects/' + name + '.ts', deps)
    for (const name of ['baseStaticObject', 'orientedWall']) deps['@/babylon/world/statics/objects/' + name] = load(name)
    return {detailLevel, ...load('cemeteryObjects'), ...load('stoneWall'), Vector2: core.Vector2, Vector3: core.Vector3,
        stones: MasonryBatch.prefab.matrices, withoutSun: MasonryWithoutSun.prefab.matrices,
        wheels: WheelCrossBatch.prefab.matrices, rails: block1.matrices, spears: FenceSpears.prefab.matrices}
}

test('detail changes reduce masonry and preserve fence endpoints on flat and stepped terrain', async () => {
    const {detailLevel, CemeteryIronFence, StoneWall, Vector2, Vector3, stones, withoutSun, rails, spears} = await fixture()
    const fence = new CemeteryIronFence(208, Vector3.Zero(), Vector2.Zero(), {orientation: 'X', length: 2})
    const wall = new StoneWall(210, Vector3.Zero(), {orientation: 'X', height: 1, precision: 5})
    for (const rise of [0, 0.25]) {
        fence.prepareFenceLayout(x => x > 0 ? rise : 0)
        let reference
        for (const [level, flat, stepped, wallCount, count] of [
            ['HIGH', 9, 10, 8, 5], ['MEDIUM', 4, 4, 6, 4], ['LOW', 3, 4, 4, 3], ['HIGH', 9, 10, 8, 5],
        ]) {
            detailLevel.name = level
            fence.render()
            wall.render()
            assert.equal(stones.splice(0).length, rise ? stepped : flat)
            assert.equal(withoutSun.splice(0).length, wallCount)
            assert.equal(spears.length, rise ? 2 * Math.floor(count / 2) + 1 : count)
            assert.equal(rails.length, rise ? 4 : 2)
            assert.ok(Math.abs(spears.at(rise ? -2 : -1).m[13] - spears[0].m[13] - rise) < 1e-5)
            spears.length = 0
            const ironwork = rails.splice(0).map(m => Array.from(m.m))
            reference ??= ironwork
            assert.deepEqual(ironwork, reference)
        }
    }
})

test('cross variants are stable by tile and keep fallen parts out of the sun batch', async () => {
    const {CemeteryCross, Vector3, stones, withoutSun, wheels} = await fixture()
    const tile = new Vector3(998, 0, 927)
    new CemeteryCross(322, tile).render()
    new CemeteryCross(322, tile).render()
    new CemeteryCross(322, new Vector3(997, 0, 934)).render()
    new CemeteryCross(335, tile).render()
    assert.equal(wheels.length, 2)
    assert.deepEqual(wheels[0].m, wheels[1].m)
    assert.equal(stones.length, 2)
    assert.equal(withoutSun.length, 2)
})

test('Greyvein Thorn fades progressively with visible wood and recovers independently of frame rate', async () => {
    const core = await import('@babylonjs/core')
    const {Matrix, Vector3} = core
    const {thornOpacity} = loadTsWithStubs('src/babylon/world/trees/greyveinThorn.ts', {
        '@babylonjs/core': core,
        '../statics/greyveinThorn.json': {default: require('../src/babylon/world/statics/greyveinThorn.json')},
    })
    const projection = Matrix.PerspectiveFovLH(.8, 16 / 9, 1, 1000)
    const camera = Matrix.LookAtLH(new Vector3(-12, 12, -12), new Vector3(0, -2, 0), Vector3.Up())
    const view = camera.multiply(projection)
    const near = Matrix.Translation(-5, 0, -5).multiply(view)
    const away = Matrix.Translation(18, 0, -15).multiply(view)
    const behind = Matrix.Translation(-25, 0, -25).multiply(view)
    const opacity = (clip, value = 1, ms = 2000) => thornOpacity(clip, projection, value, ms)
    assert.equal(opacity(away), 1)
    assert.equal(opacity(behind), 1)
    assert.ok(opacity(near) >= .6 && opacity(near) < opacity(view) && opacity(view) < 1)
    const fading = opacity(near, 1, 100)
    assert.ok(fading > opacity(near) && fading < 1)
    assert.ok(Math.abs(fading - opacity(near, opacity(near, 1, 50), 50)) < 1e-6)
    assert.ok(opacity(away, fading, 100) > fading && opacity(away, fading, 100) < 1)
})

test('Greyvein Thorn shares a trunk across the three detail levels', () => {
    const {vertices, indices, counts} = require('../src/babylon/world/statics/greyveinThorn.json')
    assert.equal(vertices.length % 10, 0)
    assert.ok(vertices.every(Number.isFinite))
    assert.ok(indices.every(i => Number.isInteger(i) && i >= 0 && i < vertices.length / 10))
    assert.equal(indices.length, counts[2] * 3)
    for (const [level, budget] of [4500, 7500, 20200].entries()) {
        assert.ok(counts[level] > (counts[level - 1] ?? 0) && counts[level] <= budget)
        const layers = new Set(indices.slice(0, counts[level] * 3).map(i => vertices[i * 10 + 9]))
        assert.deepEqual(layers, new Set([0, 1, 2]))
    }
})

test('Greyvein Thorn wind follows the hanging vines and pins both ends of each loop', () => {
    const {vertices, vines} = require('../src/babylon/world/statics/greyveinThorn.json')
    const groups = new Map(), assigned = new Set()
    for (let i = 0; i < vines.length; i += 4) {
        const [start, count, group, drop] = vines.slice(i, i + 4)
        assert.ok(drop >= 0)
        if (!groups.has(group)) groups.set(group, [])
        groups.get(group).push(drop)
        for (let j = start; j < start + count; j++) {
            assert.equal(vertices[j * 10 + 9], 1)
            assert.ok(!assigned.has(j))
            assigned.add(j)
        }
    }
    assert.equal(assigned.size, vertices.filter((v, i) => i % 10 === 9 && v === 1).length)
    assert.equal(groups.size, 11)
    for (const [group, drops] of groups) {
        assert.equal(drops[0], 0)
        assert.ok(Math.max(...drops) > 1000)
        if (group >= 8) assert.equal(drops.at(-1), 0)
    }
})

test('Greyvein Thorn shares a low-poly shadow across lights and follows the visible instances', async () => {
    const core = await import('@babylonjs/core')
    const model = require('../src/babylon/world/statics/greyveinThorn.json')
    const {positions, indices} = model.shadow
    assert.ok(indices.length > 0 && indices.length <= 1000 * 3)
    assert.equal(indices.length % 3, 0)
    assert.ok(indices.every(i => Number.isInteger(i) && i >= 0 && i < positions.length / 3))
    const casters = new Set()
    const Lights = {
        addShadowCaster(mesh, personal, local) {
            assert.ok(personal && local)
            assert.equal(mesh.layerMask, 0)
            casters.add(mesh)
        },
        removeShadowCaster(mesh) { casters.delete(mesh) },
        updateActorStaticShadowCasters() {},
        invalidateStaticShadowMaps() {},
    }
    const deps = {'@babylonjs/core': core, '@/babylon/scene/lights': {Lights}}
    const load = file => loadTsWithStubs('src/babylon/world/' + file + '.ts', deps)
    deps['@/babylon/world/worldInstanceBuffers'] = load('worldInstanceBuffers')
    deps['../worldRenderer'] = load('worldRenderer')
    const map = Array.from({length: 125}, () => Array.from({length: 7}, () => ({totalHeight: 2, type: 4})))
    deps['@/data/worldDataManager'] = {WorldDataManager: {getBlockMap: () => map}}
    deps['../worldRenderer'].WorldRenderer.getSnowSurfaceHeight = (x, z) => map[x][z].snowed ? 2 : undefined
    deps['./treeGroundSurface'] = {...load('trees/treeGroundSurface'), getTreeGroundSurface: () => ({configure() {}})}
    deps['../terrainSurfaceShader'] = {configureTerrainNoiseTexture() {}}
    deps['../mergedSunShadowProxies'] = load('mergedSunShadowProxies')
    deps['@babylonjs/materials'] = await import('@babylonjs/materials')
    deps['./treeBark'] = {treeBarkTextures: () => ({})}
    deps['../screenReveal'] = load('screenReveal')
    deps['./treeReveal'] = load('trees/treeReveal')
    deps['../foliageMotion'] = load('foliageMotion')
    deps['../statics/greyveinThorn.json'] = {default: model}
    const Settings = {isShadowsEnabled: () => true, detailLevel: {level: 3}}
    deps['@/settings/settings'] = {Settings}
    const {GreyveinThornBatch: tree} = deps['./trees/greyveinThorn'] = load('trees/greyveinThorn')
    const {staticShapeCasters, staticShapeBatches} = load('staticPrismBatch')
    assert.ok(staticShapeBatches.some(({batch}) => batch === tree))
    assert.ok(!staticShapeCasters.some(({batch}) => batch === tree))
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        tree.initialize(scene, new core.TransformNode('world', scene))
        const flush = () => {
            tree.flush()
            scene.onBeforeRenderObservable.notifyObservers(scene)
        }
        for (const level of [3, 2, 1]) {
            Settings.detailLevel.level = level
            tree.clear()
            const x = level * 40
            map[x - 2][2].type = 2
            map[x - 1][3].snowed = true
            map[x][4].stonePath = true
            map[x + 1][5].totalHeight = 1
            map[x + 2][6].type = 5
            tree.add(core.Matrix.RotationY(Math.PI / 2).setTranslationFromFloats(x, 2, 4), {opacity: .6})
            flush()
            // The patch stays in world axes when the tree is rotated.
            const slot = i => (tree.ground[Math.floor(i / 7)] >> (3 * (i % 7))) & 7
            assert.deepEqual([0, 6, 12, 18, 24].map(slot), [2, 6, 0, 0, 5])
            assert.equal(slot(13), 4)
            assert.equal(tree.prefab.mesh.subMeshes[0].indexCount, model.counts[level - 1] * 3)
            assert.equal(casters.size, 1)
            const [shadow] = casters
            assert.equal(shadow.getTotalIndices(), indices.length)
            const bounds = shadow.getBoundingInfo().boundingBox
            assert.ok(bounds.minimum.x < x - 5 && bounds.maximum.x > x + 5)
            assert.ok(bounds.minimum.y < 2 && bounds.maximum.y > 11)
            assert.ok(bounds.minimum.z < 4 - 7 && bounds.maximum.z > 4 + 7)
        }
        tree.clear()
        flush()
        assert.equal(casters.size, 0)
    } finally {
        engine.dispose()
    }
})

test('ruins share opaque masonry and stay within triangle budgets', async () => {
    const core = await import('@babylonjs/core')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const deps = {
        '@babylonjs/core': core, '@babylonjs/materials': await import('@babylonjs/materials'),
        '@/settings/settings': {Settings: {isShadowsEnabled: () => false, isDetalLevelHigh: () => false}},
        '@/data/myPlayer': {MyPlayer: {worldId: 1}},
        '@/babylon/scene/lighting/sharedShadowDepthWrapper': {SharedShadowDepthWrapper: class {dispose() {}}},
        './terrainTextureUrls': {terrainTextureUrls: {stonePath: 'atlas.png'}},
        './baseStaticObject': {BaseStaticObject: class {}},
        '@game/world/statics/ruins': loadTsWithStubs('../../server/darkenlight_server/src/world/statics/ruins.ts'),
    }
    const load = name => loadTsWithStubs('src/babylon/world/' + name + '.ts', deps)
    deps['./worldRenderer'] = load('worldRenderer')
    deps['./stoneAtlas'] = load('stoneAtlas')
    deps['./statics/towerCutouts'] = load('statics/towerCutouts')
    deps['../staticVariation'] = load('statics/staticVariation')
    for (const name of ['vesperSentinel', 'vesperKeeper', 'vesperFragment']) {
        deps['./statics/' + name + '.json'] = {default: require('../src/babylon/world/statics/' + name + '.json')}
    }
    const {MasonryBatch, FenceMasonry, SentinelBatch, KeeperBatch, FragmentBatch} = deps['../../masonryBatch'] = load('masonryBatch')
    const {RuinMasonry} = load('statics/objects/ruins')
    const {ruinProps, Ruin, COMPACT_RUIN_SCALE} = deps['@game/world/statics/ruins']
    try {
        const parent = new core.TransformNode('world', scene)
        const batches = [MasonryBatch, FenceMasonry, SentinelBatch, KeeperBatch, FragmentBatch]
        for (const batch of batches) {
            batch.initialize(scene, parent, false)
            assert.equal(batch.prefab.mesh.material.needAlphaBlending(), false)
            assert.equal(batch.prefab.mesh.material.needDepthPrePass, false)
        }
        const budgets = {[Ruin.column]: 250, [Ruin.altar]: 250, [Ruin.window]: 1600, crypt: 2750}
        deps['./worldRenderer'].WorldRenderer.addWeatheredBlock = (matrix, uv, anchor, wear, {target}) =>
            target.prefab.matrices.push(matrix)
        const highBudgets = {...budgets, [Ruin.column]: 320, [Ruin.window]: 2160, [Ruin.wall]: 1450, [Ruin.tower]: 6400,
            [Ruin.sentinel]: 1030, [Ruin.keeper]: 1350, [Ruin.fragment]: 710, crypt: 2950}
        for (const detailed of [false, true]) for (const id of [...ruinProps.map(p => p.id), 'crypt']) {
            for (const batch of batches) batch.clear()
            const origin = core.Vector3.Zero()
            const stones = new RuinMasonry(id, origin, {}, detailed)
            stones.render(origin, origin)
            let triangles = 0
            for (const {prefab} of batches) {
                if (!prefab.matrices.length) continue
                triangles += prefab.mesh.getTotalIndices() / 3 * prefab.matrices.length
            }
            assert(triangles > 0)
            const limit = (detailed ? highBudgets : budgets)[id]
            if (limit) assert(triangles <= limit, `ruin ${id}: ${triangles} triangles`)

            const compact = new RuinMasonry(id, origin, {compactRuin: true, stoneTone: 'basalt'}, detailed)
            assert.equal(compact.parts.length, stones.parts.length)
            for (const [i, part] of compact.parts.entries()) {
                assert.notEqual(part.finish % 4, 2, 'no limestone trim on basalt')
                const original = stones.parts[i].matrix.m
                const scaled = part.matrix.m
                assert.ok(Math.abs((scaled[13] - .5) - (original[13] - .5) * COMPACT_RUIN_SCALE) < 1e-5)
                if (id === 'crypt') {
                    assert.ok(Math.abs(scaled[12] - original[12]) < 1e-5)
                    // Above the arch the pediment steps back further than the jambs.
                    if (original[13] - .5 > 3.8) assert.ok(Math.abs(scaled[10]) < Math.abs(original[10]) * .7)
                    if (part.finish === 8) assert.ok(Math.abs(scaled[14]) < Math.abs(original[14]))
                    // Both curbs and the seven paired steps retain their original run.
                    if (i >= compact.parts.length - 16) {
                        assert.equal(scaled[14], original[14])
                        assert.equal(scaled[10], original[10])
                    }
                } else if (id === Ruin.wall || id === Ruin.window) {
                    for (const j of [0, 4, 8, 12]) {
                        assert.equal(scaled[j], original[j])
                        assert.ok(Math.abs(scaled[j + 2] - original[j + 2] * COMPACT_RUIN_SCALE) < 1e-5)
                    }
                }
            }
        }
    } finally { engine.dispose() }
})

test('only obstructing tower stones blend and their opaque shadow transforms stay intact', async () => {
    const core = await import('@babylonjs/core')
    const {Vector2, Vector3, Matrix} = core
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const deps = {
        '@babylonjs/core': core,
        '@/babylon/scene/lights': {Lights: {registerSharedLightMesh() {}, unregisterSharedLightMesh() {}}},
    }
    const load = name => loadTsWithStubs('src/babylon/world/' + name + '.ts', deps)
    deps['../worldInstanceBuffers'] = load('worldInstanceBuffers')
    deps['../buildings/houseCutoutBatch'] = load('buildings/houseCutoutBatch')
    const {TowerCutouts, TOWER_CUTOUT_U_OFFSET} = load('statics/towerCutouts')
    try {
        const mesh = core.MeshBuilder.CreateBox('opaque', {}, scene)
        const edges = new Float32Array(mesh.getTotalVertices() * 3)
        edges.set([.25, .75, 1, .5, 0, 0])
        mesh.setVerticesData('masonryEdgeCoords', edges, false, 3)
        const source = {mesh, matrices: [], uvData: []}
        let compiled = false, materials = 0
        const towers = new TowerCutouts(source, () => {
            materials++
            const material = new core.StandardMaterial('cutout', scene)
            material.isReady = () => compiled
            return material
        })
        const camera = new Vector3(0, 5, -12), player = new Vector3(0, 1, 0)
        const query = {intersects: ({min}) => min.y < 3, transform() {}}
        // An unrelated wall, two levels of a tower, then another tower behind the player.
        source.matrices.push(Matrix.Translation(0, 1, -6), Matrix.Translation(0, 1, -5), Matrix.Translation(0, 6, -5))
        towers.add(new Vector3(0, 0, -5), 1)
        source.matrices.push(Matrix.Translation(0, 1, 5))
        towers.add(new Vector3(0, 0, 5), 3)
        source.uvData = source.matrices.map(() => new Vector2(26.5, 1))
        source.matrixBuffer = deps['../worldInstanceBuffers'].updateWorldInstanceBuffers(mesh, source.matrices, source.uvData)
        const original = source.matrixBuffer.slice()
        const uv = () => Array.from(mesh.getVertexBuffer('uvc').getData().slice(0, 8)).filter((_, i) => !(i % 2))
        towers.update(query, true, new Vector3(12, 4, 0), player, null)
        assert.equal(materials, 0)
        towers.update(query, true, camera, player, null)
        assert.equal(towers.enabled, false)
        assert.deepEqual(uv(), [26.5, 26.5, 26.5, 26.5])
        compiled = true
        towers.update(query, false, camera, player, null)
        assert.equal(towers.enabled, true)
        const cutout = scene.getMeshByName('towerCutout')
        assert.equal(cutout.thinInstanceCount, 1)
        assert.deepEqual(cutout.getVerticesData('masonryEdgeCoords'), edges)
        assert.equal(cutout.getVertexBuffer('masonryEdgeCoords').getSize(), 3)
        assert.notEqual(cutout.getVertexBuffer('uvc'), mesh.getVertexBuffer('uvc'))
        assert.deepEqual(uv(), [26.5, 26.5 + TOWER_CUTOUT_U_OFFSET, 26.5, 26.5])
        assert.deepEqual(source.matrixBuffer, original)
        towers.update(query, true, new Vector3(12, 4, 0), player, null)
        assert.equal(towers.enabled, false)
        assert.deepEqual(uv(), [26.5, 26.5, 26.5, 26.5])
        towers.update(query, true, camera, null, null, [{pos: player}])
        assert.equal(towers.enabled, true)
        towers.hide()
        assert.equal(towers.enabled, false)
        towers.reset()
        assert.equal(towers.hasTowers, false)
        assert.equal(materials, 1)
    } finally { engine.dispose() }
})

test('Blender carvings fit their triangle budgets and have complete vertex attributes', () => {
    for (const [asset, limit] of Object.entries({wheelCross: 350, archedHeadstone: 90, sarcophagus: 160, mourner: 550,
        vesperSentinel: 950, vesperKeeper: 1250, vesperFragment: 650})) {
        const {positions, normals, tones, uvs, indices} = require('../src/babylon/world/statics/' + asset + '.json')
        assert.ok(indices.length > 0 && indices.length <= 3 * limit, asset)
        assert.equal(indices.length % 3, 0, asset)
        assert.equal(positions.length, tones.length * 3, asset)
        assert.equal(normals.length, positions.length, asset)
        assert.equal(uvs.length, tones.length * 2, asset)
        assert.ok(indices.every(i => Number.isInteger(i) && i >= 0 && i < tones.length), asset)
        assert.ok([positions, normals, tones, uvs].every(values => values.every(Number.isFinite)), asset)
    }
})
