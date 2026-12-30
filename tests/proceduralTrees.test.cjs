const assert = require('node:assert/strict')
const {test} = require('node:test')
const {withModuleServer} = require('./withModuleServer.cjs')

test('snow reaches into the fir canopy in stable, uneven pockets while the roots stay clear', async () => {
    await withModuleServer(async server => {
        const {createTreeSnowFootprint, treeSnowDistance} = await server.ssrLoadModule('/src/babylon/world/trees/treeGroundSurface.ts')
        const ring = phase => {
            const fir = createTreeSnowFootprint('fir', 9, 7, 0, .5, .5, .5, phase)
            return Array.from({length: 48}, (_, i) => {
                const angle = i * Math.PI / 24
                const sample = r => treeSnowDistance(r * Math.cos(angle), r * Math.sin(angle), fir)
                assert.ok(sample(.45) < -1.75)
                assert.ok(sample(fir.reach) >= 1.8)
                return sample(2.4) > 0
            })
        }
        const edge = ring(.13)
        assert.ok(edge.some(Boolean) && edge.some(snow => !snow))
        assert.deepEqual(ring(.13), edge)
        assert.notDeepEqual(ring(.68), edge)
    })
})

test('shrub prefabs retain the single shrub and per-tile thicket budgets at every detail', async () => {
    await withModuleServer(async server => {
        const {shrubClumps, SHRUB_VARIANT_COUNT} = await server.ssrLoadModule('/src/babylon/world/statics/objects/shrubVariants.ts')
        const {createStaticVariation} = await server.ssrLoadModule('/src/babylon/world/statics/staticVariation.ts')
        const {TREE_SHAPE_FACES} = await server.ssrLoadModule('/src/babylon/world/trees/treeSpecies.ts')
        const budgets = [[101, 491, 731, 971], [121, 348, 516, 708], [141, 253, 349, 469],
            [161, 1105, 1645, 2185], [181, 1105, 1645, 2185]]
        for (const [first, ...limits] of budgets) for (let i = 0; i < SHRUB_VARIANT_COUNT; i++) {
            for (let colour = 0; colour < 4; colour++) {
                const type = first + colour
                const parts = shrubClumps(type, i, createStaticVariation(1, {x: 4, z: 3}, type))
                assert.equal(parts.length, first >= 161 ? 7 : 1)
                const shadowCost = parts.reduce((sum, p) => sum + p.variant.models.SHADOW.triangles, 0)
                assert.ok(shadowCost > 0 && shadowCost <= (first >= 161 ? 295 : 131))
                let last = 0
                for (const [level, detail] of ['LOW', 'MEDIUM', 'HIGH'].entries()) {
                    let triangles = 0
                    for (const {variant} of parts) {
                        const model = variant.models[detail]
                        assert.ok(model.shapes.get('shrubCard').every(p => p.palette === 8 + colour))
                        for (const [shape, pieces] of model.shapes) {
                            triangles += TREE_SHAPE_FACES[shape] * pieces.length
                            assert.ok(pieces.every(p => p.matrix.m.every(Number.isFinite)))
                        }
                    }
                    assert.ok(triangles > last && triangles <= limits[level], type + ' ' + detail + ' ' + triangles)
                    last = triangles
                }
            }
        }
    })
})

test('even the smallest blocking shrub has a distinctly taller crown than walkable foliage', async () => {
    await withModuleServer(async server => {
        const {shrubClumps, SHRUB_VARIANT_COUNT} = await server.ssrLoadModule('/src/babylon/world/statics/objects/shrubVariants.ts')
        const {createStaticVariation} = await server.ssrLoadModule('/src/babylon/world/statics/staticVariation.ts')
        const {getTreeModelBounds} = await server.ssrLoadModule('/src/babylon/world/trees/treeRevealBounds.ts')
        // Same-colour pair near 875/826, and the other shapes the placement picker can choose.
        const variations = Array.from({length: SHRUB_VARIANT_COUNT}, (_, i) =>
            [124, 144, 104].map(type => shrubClumps(type, i, createStaticVariation(1, {x: 875, z: 826}, type))[0].variant))
        for (const detail of ['LOW', 'MEDIUM', 'HIGH']) {
            const top = variant => getTreeModelBounds(variant.models[detail]).max.y
            const lowestBlocker = Math.min(...variations.flatMap(([tall, , wide]) => [top(tall), top(wide)]))
            const tallestSmall = Math.max(...variations.map(([, small]) => top(small)))
            assert.ok(lowestBlocker > 1.5 * tallestSmall, detail + ' ' + lowestBlocker + ' vs ' + tallestSmall)
        }
    })
})

test('rare trees keep their crowns on snow and share all four prefab LODs across rotations', async () => {
    await withModuleServer(async server => {
        const {treePrefab, worldTreePrefab, TREE_PREFAB_COUNT} = await server.ssrLoadModule('/src/babylon/world/trees/treePrefabs.ts')
        const {TREE_SPECIES_BY_TYPE, TREE_DEFAULT_SEED, TREE_SHAPE_FACES, RARE_TREE_SPECIES} =
            await server.ssrLoadModule('/src/babylon/world/trees/treeSpecies.ts')
        for (const [i, kind] of ['cherry', 'mahogany', 'ebony', 'elven', 'ethereal'].entries()) {
            assert.equal(TREE_SPECIES_BY_TYPE.get(19 + i), kind)
            for (let slot = 0; slot < TREE_PREFAB_COUNT; slot++) {
                const tree = worldTreePrefab(kind, slot, 0, false, 'HIGH')
                assert.equal(worldTreePrefab(kind, slot, 1, true, 'HIGH').models, tree.models)
                const sparse = treePrefab(kind, slot, TREE_DEFAULT_SEED, false, 'LOW')
                const bare = treePrefab(kind, slot, TREE_DEFAULT_SEED, false, 'NONE')
                let previous = 0
                for (const detail of ['SHADOW', 'LOW', 'MEDIUM', 'HIGH']) {
                    const {triangles, shapes} = tree.models[detail]
                    assert.ok(triangles > previous, kind + ' ' + detail)
                    previous = triangles
                    assert.equal(triangles, [...shapes].reduce((n, [shape, parts]) => n + TREE_SHAPE_FACES[shape] * parts.length, 0))
                    assert.ok(shapes.get('rareCard').some(p => p.palette === RARE_TREE_SPECIES[kind].foliage))
                    if (kind === 'cherry' && detail === 'HIGH') {
                        const sprays = shapes.get('rareCard')
                        assert.ok(sprays.length <= 432)
                        assert.deepEqual(new Set(sprays.map(p => p.palette)), new Set([0, 5]))
                    }
                    assert.ok(!bare.models[detail].shapes.has('rareCard'))
                    if (detail !== 'SHADOW') assert.ok(sparse.models[detail].triangles < triangles)
                    for (const [shape, parts] of shapes) {
                        assert.ok(parts.every(p => p.length > 0 && p.matrix.m.every(Number.isFinite)))
                        if (shape.startsWith('wood')) assert.ok(parts.every(p => p.palette === RARE_TREE_SPECIES[kind].bark))
                    }
                }
            }
        }
    })
})

test('tree prefabs keep wood, foliage and snow within the shared mesh budgets', async () => {
    await withModuleServer(async server => {
        const {treePrefab, TREE_PREFAB_COUNT} = await server.ssrLoadModule('/src/babylon/world/trees/treePrefabs.ts')
        const {TREE_SHAPE_FACES, TREE_SPECIES, TREE_SPECIES_BY_TYPE, isRareTree, requiresTreePrefab, TREE_PROTOTYPE_FACE_BUDGET} =
            await server.ssrLoadModule('/src/babylon/world/trees/treeSpecies.ts')
        assert.equal(TREE_PREFAB_COUNT, 6)
        assert.equal(TREE_SPECIES_BY_TYPE.get(24), 'willow')
        assert.ok(requiresTreePrefab('willow') && !isRareTree('willow'))
        for (const kind of Object.keys(TREE_SPECIES).filter(k => !isRareTree(k))) {
            const tiered = kind === 'fir' || kind === 'spruce'
            const needles = tiered || kind === 'evergreen'
            const card = needles ? 'coniferCard' : kind === 'autumn' ? 'foliageCard' : 'birchCard'
            const limits = tiered ? {LOW: 1800, MEDIUM: 3100, HIGH: 4900, SHADOW: 660}
                : {...TREE_PROTOTYPE_FACE_BUDGET, SHADOW: 880}
            const silhouettes = new Set()
            for (let slot = 0; slot < TREE_PREFAB_COUNT; slot++) {
                const build = (snow, density) => treePrefab(kind, slot, 671439, snow, density)
                const dry = build(false, 'HIGH')
                silhouettes.add(dry.height)
                for (const snow of [false, true]) {
                    const full = build(snow, 'HIGH')
                    for (const density of ['HIGH', 'LOW', 'NONE']) {
                        const variant = density === 'HIGH' ? full : build(snow, density)
                        const hasFoliage = density !== 'NONE' && (needles || !snow)
                        assert.equal(variant.yaw, dry.yaw)
                        for (const [detail, limit] of Object.entries(limits)) {
                            const {shapes, triangles} = variant.models[detail]
                            const shadow = detail === 'SHADOW'
                            assert.ok(triangles <= limit && triangles > 0)
                            assert.ok(shapes.size <= (shadow ? 3 : 5))
                            assert.equal(shapes.has('snowCap'), snow && needles && hasFoliage && !shadow)
                            assert.equal(shapes.has(card), (!shadow || !needles) && hasFoliage)
                            assert.equal(shapes.has('boughShadow'), shadow && needles && hasFoliage)
                            if (shadow && hasFoliage) assert.ok(shapes.get(needles ? 'boughShadow' : card).length >= 15)
                            if (!hasFoliage) assert.ok([...shapes.keys()].every(shape => shape.startsWith('wood')))
                            if (!shadow && hasFoliage && density === 'LOW') {
                                assert.ok(shapes.get(card).length < full.models[detail].shapes.get(card).length)
                            }
                            let faces = 0
                            for (const [shape, parts] of shapes) {
                                faces += parts.length * TREE_SHAPE_FACES[shape]
                                assert.ok(parts.every(p => p.length > 0 && p.matrix.m.every(Number.isFinite)))
                                if ((!shadow && shape.startsWith('wood')) || (shadow && density === 'HIGH' && hasFoliage)) {
                                    assert.deepEqual(parts.map(p => p.matrix.m), dry.models[detail].shapes.get(shape).map(p => p.matrix.m))
                                }
                            }
                            assert.equal(triangles, faces)
                        }
                    }
                }
            }
            assert.equal(silhouettes.size, TREE_PREFAB_COUNT)
        }
    })
})

test('Greyvein uses separate sparse crowns and dark bark without recolouring other Frostmere trees', async () => {
    await withModuleServer(async server => {
        const {worldTreePrefab} = await server.ssrLoadModule('/src/babylon/world/trees/treePrefabs.ts')
        const {DARK_BARK, TREE_SPECIES} = await server.ssrLoadModule('/src/babylon/world/trees/treeSpecies.ts')
        for (const kind of ['twisted', 'autumn']) {
            const normal = worldTreePrefab(kind, 0, 0, false, 'LOW')
            const dark = worldTreePrefab(kind, 0, 0, false, 'LOW', true)
            assert.notEqual(normal.models, dark.models)
            assert.ok(dark.height > normal.height)
            assert.ok(dark.rootRadius < normal.rootRadius)
            assert.ok(dark.spread < normal.spread)
            assert.equal(normal, worldTreePrefab(kind, 0, 0, false, 'LOW'))
            assert.equal(dark.models, worldTreePrefab(kind, 0, 1, false, 'LOW', true).models)
            const card = kind === 'twisted' ? 'birchCard' : 'foliageCard'
            for (const [detail, {shapes}] of Object.entries(dark.models)) {
                assert.ok(shapes.get(card).length > 0)
                for (const [shape, parts] of shapes) {
                    if (!shape.startsWith('wood')) continue
                    assert.ok(parts.every(part => part.palette === DARK_BARK))
                    assert.ok(normal.models[detail].shapes.get(shape).every(part => part.palette === TREE_SPECIES[kind].bark))
                }
            }
        }
    })
})

test('ordinary birch, willow and twisted trees use their own leaf tints on every visible LOD', async () => {
    await withModuleServer(async server => {
        const {TreeVariants} = await server.ssrLoadModule('/src/babylon/world/trees/treeGenerator.ts')
        const {worldTreePrefab} = await server.ssrLoadModule('/src/babylon/world/trees/treePrefabs.ts')
        const {TREE_SPECIES} = await server.ssrLoadModule('/src/babylon/world/trees/treeSpecies.ts')
        const variants = new TreeVariants(undefined, undefined, true)
        const kinds = ['birch', 'willow', 'twisted']
        assert.equal(new Set(kinds.map(kind => TREE_SPECIES[kind].foliage)).size, kinds.length)
        for (const kind of kinds) {
            const trees = [worldTreePrefab(kind, 0, 0, false, 'HIGH')]
            if (kind !== 'willow') trees.push(variants.get(kind, 0, 'HIGH'))
            for (const detail of ['LOW', 'MEDIUM', 'HIGH']) {
                for (const tree of trees) {
                    const leaves = tree.models[detail].shapes.get('birchCard')
                    assert.ok(leaves.length > 0 && leaves.every(p => p.palette === TREE_SPECIES[kind].foliage))
                }
            }
        }
    })
})

test('tree wind gives sparse leaves more travel and tapers shrubs towards the ground', async () => {
    await withModuleServer(async server => {
        const {TREE_SPECIES} = await server.ssrLoadModule('/src/babylon/world/trees/treeSpecies.ts')
        const {getTreeInstanceTemplates} = await server.ssrLoadModule('/src/babylon/world/trees/treeInstanceTemplates.ts')
        const {getTreeModelBounds} = await server.ssrLoadModule('/src/babylon/world/trees/treeRevealBounds.ts')
        const {Matrix} = await import('@babylonjs/core')
        function bend(shape, palette, height = 1) {
            const card = {shape, palette, matrix: Matrix.Translation(0, height, 0), length: 1, taper: 1, radius: 0, tint: 1, grain: 0}
            const model = {shapes: new Map([[shape, [card]]])}
            const variant = {yaw: 0, models: {HIGH: model}}
            const travel = getTreeInstanceTemplates(variant, 'HIGH').get(shape).treeShape[3]
            assert.ok(Math.abs(getTreeModelBounds(model).max.z - 1.25 - travel) < 1e-6)
            return travel
        }
        const spruce = bend('coniferCard', 4)
        assert.equal(spruce, Math.fround(.09))
        const birch = bend('birchCard', TREE_SPECIES.birch.foliage)
        const autumn = bend('foliageCard', 2)
        assert.equal(birch, Math.fround(.195))
        assert.ok(autumn > 1.35 * birch)
        assert.equal(bend('birchCard', 7), autumn)
        assert.equal(bend('shrubCard', 8, 0), 0)
        const lower = bend('shrubCard', 8, .25)
        const upper = bend('shrubCard', 8, 1)
        assert.ok(lower > 0 && lower < upper)
        assert.ok(upper > autumn)
    })
})

test('Frostmere trees share geometry but pack the selected rotation for both passes', async () => {
    await withModuleServer(async server => {
        const {worldTreePrefab} = await server.ssrLoadModule('/src/babylon/world/trees/treePrefabs.ts')
        const {getTreeInstanceTemplates} = await server.ssrLoadModule('/src/babylon/world/trees/treeInstanceTemplates.ts')
        const a = worldTreePrefab('fir', 0, 0, true, 'HIGH')
        const b = worldTreePrefab('fir', 0, 1, true, 'HIGH')
        assert.equal(a.models, b.models)
        assert.equal(b, worldTreePrefab('fir', 0, 1, true, 'HIGH'))
        assert.equal(b.yaw - a.yaw, Math.PI / 2)
        for (const [detail, shape] of [['MEDIUM', 'coniferCard'], ['SHADOW', 'boughShadow']]) {
            const first = getTreeInstanceTemplates(a, detail).get(shape).matrix
            const second = getTreeInstanceTemplates(b, detail).get(shape).matrix
            assert.notDeepEqual(first, second)
            assert.equal(first, getTreeInstanceTemplates(a, detail).get(shape).matrix)
        }
        assert.equal(worldTreePrefab('birch', 2, 1, true, 'HIGH'), worldTreePrefab('birch', 2, 1, false, 'NONE'))
        for (const kind of ['fir', 'spruce', 'evergreen']) {
            const winter = worldTreePrefab(kind, 0, 0, true, 'HIGH')
            assert.equal(winter, worldTreePrefab(kind, 0, 0, false, 'HIGH'))
            for (const detail of ['LOW', 'MEDIUM', 'HIGH']) {
                assert.ok(winter.models[detail].shapes.has('coniferCard'))
                assert.ok(!winter.models[detail].shapes.has('snowCap'))
            }
        }
    })
})

test('tree reveal feathers only the padded depth behind the target in either depth direction', async () => {
    await withModuleServer(async server => {
        const {projectScreenReveal} = await server.ssrLoadModule('/src/babylon/world/screenReveal.ts')
        const {Camera, Matrix, Vector3, Vector4} = await import('@babylonjs/core')
        for (const reverse of [false, true]) for (const halfZ of [false, true]) {
            const engine = {useReverseDepthBuffer: reverse, isNDCHalfZRange: halfZ,
                getRenderWidth: () => 800, getRenderHeight: () => 600}
            const projection = Matrix.PerspectiveFovLH(1, 4 / 3, reverse ? 100 : .1, reverse ? .1 : 100, halfZ)
            const camera = {minZ: .1, maxZ: 100, mode: Camera.PERSPECTIVE_CAMERA,
                viewport: {x: 0, y: 0, width: 1, height: 1}, getViewMatrix: () => Matrix.Identity(),
                getProjectionMatrix: () => projection, getScene: () => ({getEngine: () => engine})}
            const center = new Vector3(0, 0, 10), tmp = Vector3.Zero()
            const exact = Vector4.Zero(), padded = Vector4.Zero()
            projectScreenReveal(camera, center, 2, exact, tmp)
            const feather = projectScreenReveal(camera, center, 2, padded, tmp, .9)
            assert.ok(feather > 0 && Math.abs(padded.w - exact.w - feather) < 1e-7)
            assert.deepEqual(padded.asArray().slice(0, 3), exact.asArray().slice(0, 3))
        }
    })
})

test('procedural trees reuse a deterministic pool within each mesh budget', async () => {
    await withModuleServer(async server => {
        const {TreeVariants} = await server.ssrLoadModule('/src/babylon/world/trees/treeGenerator.ts')
        const {PROCEDURAL_TREE_SPECIES, TREE_VARIANT_COUNT, TREE_SHAPE_FACES, TREE_FACE_BUDGET, TREE_BUDGET_MULTIPLIER,
            TREE_PROTOTYPE_FACE_BUDGET, ROUNDED_CONIFER_FACE_INCREASE} =
            await server.ssrLoadModule('/src/babylon/world/trees/treeSpecies.ts')
        const {createTreeGeometry} = await server.ssrLoadModule('/src/babylon/world/trees/treeGeometry.ts')
        const {getTreeInstanceTemplates, placeTreeShape} =
            await server.ssrLoadModule('/src/babylon/world/trees/treeInstanceTemplates.ts')
        const {createTreeSnowFootprint, createShrubSnowFootprint, hasSnowNearTree, treeSnowDistance, newTreeSnowBands} =
            await server.ssrLoadModule('/src/babylon/world/trees/treeGroundSurface.ts')
        const smallShrub = createShrubSnowFootprint(2, 2, 1, .5, .3)
        const wideShrub = createShrubSnowFootprint(2.5, 2.5, 2, .5, .3)
        assert.equal(wideShrub.radius, smallShrub.radius * 2)
        for (const [dx, dz] of [[.3, .3], [-.3, .3], [.3, -.3], [-.3, -.3]]) {
            assert.ok(treeSnowDistance(dx, dz, wideShrub) < 0)
        }
        const dry = {type: 4, height: 0, snowed: false, stonePath: false, beigeStonePath: false}
        const map = Array.from({length: 6}, () => Array.from({length: 6}, () => dry))
        assert.equal(hasSnowNearTree(map, wideShrub, false), false)
        map[3][3] = {...dry, snowed: true}
        assert.equal(hasSnowNearTree(map, wideShrub, false), true)
        assert.equal(hasSnowNearTree(map, wideShrub, false, new Set([3 * map.length + 3])), false)
        map[3][3] = {...dry, height: 1, snowed: true}
        assert.equal(hasSnowNearTree(map, wideShrub, false), false)
        assert.equal(hasSnowNearTree(map, wideShrub, false, undefined, true), true)
        const {createOutdoorRampLookup} = await server.ssrLoadModule('/src/babylon/world/terrainSlopeProfiles.ts')
        map[4][3] = {...dry, height: 4, snowed: true}
        const rampAt = createOutdoorRampLookup(map)
        assert.equal(rampAt(2, 3, 1, 0), true)
        assert.equal(rampAt(3, 3, 1, 0), false)
        const previousRegion = {left: 16.5, top: 22.5, width: 12, depth: 10}
        for (const dx of [-12, -4, 0, 4, 12]) for (const dz of [-10, -3, 0, 3, 10]) {
            const next = {...previousRegion, left: previousRegion.left + dx, top: previousRegion.top + dz}
            const contains = (region, x, z) => x >= region.left && x < region.left + region.width
                && z >= region.top && z < region.top + region.depth
            const bands = newTreeSnowBands(next, previousRegion)
            for (let x = next.left + .5; x < next.left + next.width; x++) {
                for (let z = next.top + .5; z < next.top + next.depth; z++) {
                    assert.equal(bands.filter(band => contains(band, x, z)).length, contains(previousRegion, x, z) ? 0 : 1)
                }
            }
        }
        for (const phase of [0, .16, .32, .72, .88]) {
            const near = createTreeSnowFootprint('spruce', 9, 7, 0, .5, .2, .2, phase)
            const wide = createTreeSnowFootprint('spruce', 9, 7, 0, .5, .9, .8, phase)
            const fir = createTreeSnowFootprint('fir', 9, 7, 0, .5, .9, .8, phase)
            assert.ok(wide.radius > near.radius && wide.strength > near.strength)
            assert.ok(treeSnowDistance(0, 0, wide) < -1.75)
            assert.ok(treeSnowDistance(.45, 0, wide) < -1.75)
            assert.ok(treeSnowDistance(.72 * wide.radius, 0, wide) < treeSnowDistance(-.72 * wide.radius, 0, wide))
            assert.ok(fir.radius > wide.radius)
            assert.ok(treeSnowDistance(-.45, 0, fir) < -1.75)
            assert.ok(treeSnowDistance(-.43 * wide.radius, 0, wide) > 0)
            assert.ok(treeSnowDistance(-.43 * near.radius, 0, near) < 0)
            assert.ok(treeSnowDistance(wide.reach, 0, wide) >= 1.8)
            for (const species of ['autumn', 'twisted']) {
                const bare = createTreeSnowFootprint(species, 9, 7, 0, .5, .9, .8, phase)
                assert.equal(treeSnowDistance(0, 0, bare), 1.8)
                assert.equal(bare.rootSnow, 1)
            }
        }
        const {buildTreeRevealIndex, collectTreeRevealCandidates, overlapsTreeReveal, projectTreeBounds} =
            await server.ssrLoadModule('/src/babylon/world/trees/treeRevealBounds.ts')
        const {ScreenRevealQuery} = await server.ssrLoadModule('/src/babylon/world/screenRevealQuery.ts')
        const {MobReveals} = await server.ssrLoadModule('/src/babylon/world/screenReveal.ts')
        const {Matrix, Mesh, NullEngine, Quaternion, Scene, Vector3, Vector4} = await import('@babylonjs/core')
        const projected = {min: Vector3.Zero(), max: Vector3.Zero()}
        const bounds = {min: new Vector3(-.2, -.2, .2), max: new Vector3(.2, .2, .4)}
        const reveal = new Vector4(0, 0, 1, .5)
        assert.ok(projectTreeBounds(bounds, Matrix.Identity(), Vector3.Zero(), projected))
        assert.ok(overlapsTreeReveal(projected, reveal, .2, .2, false))
        assert.equal(overlapsTreeReveal(projected, reveal, .2, .2, true), false)
        reveal.x = .8
        assert.equal(overlapsTreeReveal(projected, reveal, .2, .2, false), false)
        const perspective = Matrix.PerspectiveFovLH(Math.PI / 2, 1, .1, 100)
        const target = Vector3.TransformCoordinates(new Vector3(0, 0, 8), perspective)
        const entry = (id, x, z) => ({placement: {id}, bounds: {min: new Vector3(x - .2, -.2, z - .2),
            max: new Vector3(x + .2, .2, z + .2)}})
        const index = buildTreeRevealIndex([entry(1, 0, 4), entry(2, 3, 4), entry(3, 0, 9), entry(4, -3, 4)])
        const candidates = []
        const query = new ScreenRevealQuery(), mobs = new MobReveals()
        const camera = {getEngine: () => ({getRenderWidth: () => 200, getRenderHeight: () => 200, useReverseDepthBuffer: false}),
            viewport: {x: 0, y: 0, width: 1, height: 1}, getViewMatrix: () => Matrix.Identity(), getProjectionMatrix: () => perspective}
        const circle = x => new Vector4(x, 100, 1 / 225, (target.z + 1) / 2)
        const player = circle(100), selection = circle(175)
        query.update(camera, player, selection, mobs)
        collectTreeRevealCandidates(index, query, candidates)
        assert.deepEqual(candidates.map(({placement}) => placement.id).sort(), [1, 2])
        candidates.length = 0
        mobs.setCount(2)
        mobs.set(0, circle(25))
        mobs.set(1, circle(175))
        assert.ok(query.update(camera, player, selection, mobs))
        assert.equal(query.update(camera, player, selection, mobs), false)
        collectTreeRevealCandidates(index, query, candidates)
        assert.deepEqual(candidates.map(({placement}) => placement.id).sort(), [1, 2, 4])
        candidates.length = 0
        mobs.setCount(0)
        query.update(camera, circle(60), Vector4.Zero(), mobs)
        collectTreeRevealCandidates(index, query, candidates)
        assert.deepEqual(candidates, [])
        const engine = new NullEngine()
        try {
            const scene = new Scene(engine)
            for (const [shape, triangles] of Object.entries(TREE_SHAPE_FACES)) {
                const mesh = new Mesh(shape, scene)
                createTreeGeometry(mesh, shape)
                assert.equal(mesh.getTotalIndices(), triangles * 3)
                if (['foliageCard', 'birchCard', 'shrubCard', 'coniferCard'].includes(shape)) assert.equal(mesh.getTotalVertices(), 9)
                if (shape === 'roundedFoliageCard') assert.equal(mesh.getTotalVertices(), 15)
                if (shape === 'boughShadow') {
                    const uv = mesh.getVerticesData('treeSurface')
                    for (let i = 0; i < uv.length; i += 3) {
                        assert.ok(Math.abs(uv[i]) <= .881 && uv[i + 1] >= 0 && uv[i + 1] <= 1.25)
                    }
                }
                if (shape === 'snowCap') {
                    const surface = mesh.getVerticesData('treeSurface')
                    for (let i = 2; i < surface.length; i += 9) {
                        const triangle = [surface[i], surface[i + 3], surface[i + 6]]
                        assert.ok(triangle.includes(1) && triangle.includes(2))
                    }
                }
                if (!['leaf', 'needles', 'foliageCard', 'birchCard', 'roundedFoliageCard', 'coniferCard', 'snowCap'].includes(shape)) continue
                const positions = mesh.getVerticesData('position')
                const surface = mesh.getVerticesData('treeSurface')
                for (let i = 0; i < positions.length; i += 3) {
                    assert.equal(surface[i], positions[i])
                    assert.equal(surface[i + 1], positions[i + 2])
                }
            }
        } finally { engine.dispose() }

        const pool = new TreeVariants(671439, 1)
        pool.warmUp()
        const expandedPool = new TreeVariants(671439)
        expandedPool.warmUp()
        const smallerPool = new TreeVariants(671439, 0.5)
        const largerPool = new TreeVariants(671439, 4)
        const sameSeed = new TreeVariants(671439, 1)
        const otherSeed = new TreeVariants(42, 1)
        const prototypePool = new TreeVariants(671439, 2, true)
        const foliagePieces = variant => [...variant.models.HIGH.shapes]
            .filter(([shape]) => !shape.startsWith('wood'))
            .reduce((count, [, pieces]) => count + pieces.length, 0)
        assert.equal(foliagePieces(prototypePool.get('fir', 0, 'NONE')), 0)
        assert.equal(foliagePieces(prototypePool.get('birch', 0, 'NONE')), 0)
        assert.ok(foliagePieces(prototypePool.get('birch', 0, 'LOW')) < foliagePieces(prototypePool.get('birch', 0)))
        assert.ok(foliagePieces(prototypePool.get('twisted', 0, 'HIGH')) > 0)
        assert.ok(foliagePieces(prototypePool.get('evergreen', 0, 'HIGH')) > foliagePieces(prototypePool.get('evergreen', 0)))
        for (const kind of Object.keys(PROCEDURAL_TREE_SPECIES)) {
            const variant = prototypePool.get(kind, 3)
            const position = new Vector3(957, 14.45, 917)
            const size = .73
            const style = 4.365
            const transform = Matrix.Compose(new Vector3(size, size, size), Quaternion.RotationYawPitchRoll(variant.yaw, 0, 0), position)
            for (const detail of ['LOW', 'MEDIUM', 'HIGH', 'SHADOW']) {
                const shapes = getTreeInstanceTemplates(variant, detail)
                assert.equal(getTreeInstanceTemplates(variant, detail), shapes)
                for (const [shape, template] of shapes) {
                    const packed = placeTreeShape(template, position, size, style, false, 1.5)
                    assert.equal(packed.buffers.treeShape, template.treeShape)
                    assert.equal(packed.buffers.treeJointA, template.treeJointA)
                    assert.equal(packed.buffers.treeJointB, template.treeJointB)
                    variant.models[detail].shapes.get(shape).forEach((piece, i) => {
                        const expected = piece.matrix.multiply(transform).m
                        for (let j = 0; j < 16; j++) assert.ok(Math.abs(packed.buffers.matrix[i * 16 + j] - expected[j]) < .00013)
                        assert.equal(packed.buffers.treeStyle[i * 4 + 2], Math.fround(style))
                        assert.equal(packed.buffers.treeStyle[i * 4 + 3], Math.fround(position.y))
                        assert.equal(packed.buffers.treeBarkLimit[i], piece.trunk ? 1.5 : 0)
                    })
                }
            }
        }
        const largestPiece = Math.max(...Object.values(TREE_SHAPE_FACES))
        const geometry = ({shapes}) => [...shapes].map(([shape, parts]) => [shape, parts.map(part => part.matrix.m)])
        const trunk = ({shapes}) => [...shapes.values()].flat().find(({matrix}) =>
            matrix.m[12] === 0 && matrix.m[13] < -0.09 && matrix.m[14] === 0).matrix.m
        for (const kind of Object.keys(PROCEDURAL_TREE_SPECIES)) {
            assert.equal(pool.get(kind, 0), pool.get(kind, TREE_VARIANT_COUNT))
            assert.equal(pool.get(kind, 0).yaw, sameSeed.get(kind, 0).yaw)
            assert.notEqual(pool.get(kind, 0).yaw, otherSeed.get(kind, 0).yaw)
            const yaws = new Set()
            for (let i = 0; i < TREE_VARIANT_COUNT; i++) {
                const variant = pool.get(kind, i)
                const expanded = expandedPool.get(kind, i)
                assert.equal(expanded.yaw, variant.yaw)
                assert.equal(expanded.height, variant.height)
                assert.equal(expanded.spread, variant.spread)
                assert.deepEqual(geometry(expanded.models.SHADOW), geometry(variant.models.SHADOW))
                yaws.add(variant.yaw)
                for (const [detail, model] of Object.entries(variant.models)) {
                    const max = TREE_FACE_BUDGET[detail]
                    const min = detail === 'SHADOW' ? 1 : max - largestPiece + 1
                    assert.ok(model.triangles >= min && model.triangles <= max,
                        `${kind} ${detail} variant ${i}: ${model.triangles}`)
                    assert.equal(model.triangles, [...model.shapes].reduce((total, [shape, parts]) =>
                        total + TREE_SHAPE_FACES[shape] * parts.length, 0))
                    assert.ok(model.shapes.size <= (detail === 'SHADOW' ? 3 : 4))
                    for (const parts of model.shapes.values()) {
                        assert.ok(parts.every(part => part.matrix.m.every(Number.isFinite) && part.length > 0))
                    }
                    if (detail === 'SHADOW') continue
                    const upgraded = expanded.models[detail]
                    const budget = TREE_FACE_BUDGET[detail] * TREE_BUDGET_MULTIPLIER.default
                    assert.ok(upgraded.triangles > budget - largestPiece && upgraded.triangles <= budget,
                        `${kind} ${detail} variant ${i} at ${TREE_BUDGET_MULTIPLIER.default}×: ${upgraded.triangles}`)
                    assert.equal(upgraded.triangles, [...upgraded.shapes].reduce((total, [shape, parts]) =>
                        total + TREE_SHAPE_FACES[shape] * parts.length, 0))
                    assert.ok(upgraded.shapes.size <= 4)
                    assert.deepEqual(trunk(upgraded), trunk(model))
                }
            }
            assert.equal(yaws.size, TREE_VARIANT_COUNT)
            for (let i = 0; i < TREE_VARIANT_COUNT; i++) {
                const prototype = prototypePool.get(kind, i)
                const legacy = expandedPool.get(kind, i)
                const cardShape = kind === 'birch' ? 'birchCard' : 'foliageCard'
                for (const [detail, budget] of Object.entries(TREE_PROTOTYPE_FACE_BUDGET)) {
                    const model = prototype.models[detail]
                    const roundedCards = model.shapes.get('roundedFoliageCard')?.length ?? 0
                    const extraPerCard = TREE_SHAPE_FACES.roundedFoliageCard - TREE_SHAPE_FACES.foliageCard
                    const baseFaces = model.triangles - roundedCards * extraPerCard
                    assert.ok(baseFaces <= budget && baseFaces > budget - largestPiece, `${kind} ${detail}: ${baseFaces}`)
                    const plainCards = model.shapes.get(cardShape)?.length ?? 0
                    assert.equal(plainCards + roundedCards > 0, kind !== 'twisted')
                    assert.equal(roundedCards, kind === 'fir' || kind === 'spruce'
                        ? Math.min(plainCards + roundedCards, Math.floor(baseFaces * ROUNDED_CONIFER_FACE_INCREASE / extraPerCard)) : 0)
                    assert.ok(!model.shapes.has('needles') && !model.shapes.has('leaf'))
                    assert.equal(model.triangles, [...model.shapes].reduce((total, [shape, parts]) =>
                        total + TREE_SHAPE_FACES[shape] * parts.length, 0))
                    assert.deepEqual(trunk(model), trunk(legacy.models[detail]))
                }
                const shadow = prototype.models.SHADOW
                assert.ok(shadow.triangles <= TREE_FACE_BUDGET.SHADOW)
                assert.ok(!shadow.shapes.has('foliageCard') && !shadow.shapes.has('birchCard'))
                if (kind === 'birch') assert.ok(shadow.shapes.has('needlesShadow'))
                else assert.deepEqual(geometry(shadow), geometry(legacy.models.SHADOW))
            }
            for (const detail of ['LOW', 'MEDIUM', 'HIGH']) {
                const base = TREE_FACE_BUDGET[detail]
                assert.ok(smallerPool.get(kind, 0).models[detail].triangles <= base * 0.5)
                const larger = largerPool.get(kind, 0).models[detail].triangles
                assert.ok(larger > base * 4 - largestPiece && larger <= base * 4)
            }
        }
    })
})
