const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {resolve} = require('node:path')
const ts = require('typescript')

function load(path, dependencies = {}) {
    const source = readFileSync(resolve(__dirname, '..', path), 'utf8')
    const {outputText} = ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    })
    const exports = {}
    new Function('exports', 'require', outputText)(exports, name => {
        assert.ok(Object.hasOwn(dependencies, name), 'Missing dependency ' + name)
        return dependencies[name]
    })
    return exports
}

const appearanceModule = '@game/world/buildings/buildingAppearance'
const appearance = load('../../server/darkenlight_server/src/world/buildings/buildingAppearance.ts', {
    './primitiveDwelling': load('../../server/darkenlight_server/src/world/buildings/primitiveDwelling.ts'),
})

test('building appearance accepts the editable fields and clamps the stored ranges', () => {
    const {normalizeBuildingAppearance} = appearance
    assert.equal(normalizeBuildingAppearance(1, undefined), undefined)
    assert.equal(normalizeBuildingAppearance(3, {precision: 1}), undefined)
    assert.deepEqual(normalizeBuildingAppearance(1, {
        precision: -2, damage: 8.7, seed: NaN, chimney: false, porch: true, height: 3, roofSnow: 1.6, roofTone: 'smokedClay',
    }), {precision: 1, damage: 9, roofSnow: 1, roofTone: 'smokedClay', chimney: false, porch: true})
    assert.deepEqual(normalizeBuildingAppearance(2, {
        precision: 5, damage: -6, roofPitch: 58, height: 1, postSize: 0.25, overhang: 0.45,
        chimney: true, stoneFeet: false, roofSnow: 'auto', roofTone: 'black', seed: 24,
    }), {precision: 5, damage: 0, seed: 24, roofSnow: 'auto', height: 1.45,
        roofPitch: 30, overhang: 0.45, postSize: 0.25, stoneFeet: false})
})

test('human houses and shelters retain their default shape and generate deterministic skew and debris', async () => {
    const {Matrix, Vector2, Vector3} = await import('@babylonjs/core/index.js')
    const dependencies = {
        '@babylonjs/core': {Matrix, Vector2, Vector3},
        '@/babylon/materials': {MaterialEnum1: Object.fromEntries(
            ['WOOD_2', 'WOOD_3', 'ROOF_TILE', 'STEEL_1'].map((name, i) => [name, {uv: new Vector2(i, 0)}]))},
        [appearanceModule]: appearance,
        '../statics/staticVariation': load('src/babylon/world/statics/staticVariation.ts'),
    }
    const layouts = 'src/babylon/world/buildings/'
    dependencies['./buildingWear'] = load(layouts + 'buildingWear.ts', dependencies)
    const {HOUSE_PART} = dependencies['./buildingWear']
    const {createHumanHouse} = load(layouts + 'humanHouseLayout.ts', dependencies)
    const {createHumanShelter} = load(layouts + 'humanShelterLayout.ts', dependencies)
    const preset = {seed: 37, facing: '-X', porch: false, sideFills: {'+Z': 'CAMP_FENCE'}}
    const matrices = parts => parts.map(({matrix}) => [...matrix.m])
    const skewed = matrix => {
        const m = matrix.m
        return Math.abs(m[0] * m[4] + m[1] * m[5] + m[2] * m[6]) > 0.0001
    }
    for (const create of [createHumanHouse, createHumanShelter]) {
        const original = create(preset)
        const unchanged = create({...preset, precision: 10, damage: 0})
        assert.deepEqual(matrices(unchanged.shell), matrices(original.shell))
        assert.deepEqual(matrices(unchanged.masonry), matrices(original.masonry))
        const rough = create({...preset, precision: 2})
        assert(rough.shell.length > original.shell.length, 'long beams can split into several pieces')
        assert(rough.shell.some(({matrix}) => skewed(matrix)))
        assert(rough.masonry.some(({matrix}) => skewed(matrix)))
        const roughTiles = rough.shell.filter(part => part.kind === HOUSE_PART.tile)
        const oldTiles = original.shell.filter(part => part.kind === HOUSE_PART.tile)
        assert.equal(roughTiles.length, oldTiles.length)
        for (const [index, tile] of roughTiles.entries()) {
            const before = oldTiles[index].matrix.m, after = tile.matrix.m
            assert(Math.hypot(...after.slice(12, 15).map((value, i) => value - before[12 + i])) < 0.025,
                'imprecise tiles tilt close to their intended rows')
            assert(Math.hypot(...after.slice(0, 3)) > Math.hypot(...before.slice(0, 3)))
            assert(Math.hypot(...after.slice(8, 11)) > Math.hypot(...before.slice(8, 11)))
        }
        const oldDecks = original.shell.filter(part => part.wearProfile === 'roofDeck')
        const roughDecks = rough.shell.filter(part => part.wearProfile === 'roofDeck')
        assert(oldDecks.length > 0)
        assert.equal(roughDecks.length, oldDecks.length)
        for (const [index, deck] of roughDecks.entries()) {
            const before = oldDecks[index].matrix.m, after = deck.matrix.m
            assert.deepEqual(after.slice(0, 13), before.slice(0, 13))
            assert(after[13] < before[13], 'the roof backing stays below crooked tiles')
        }
        assert.equal(create({...preset, roofTone: 'paleClay'}).roofTone, 3)
        if (original.doorParts) {
            const roofPlaneY = (m, x, z) => m[13] + 0.045
                + ((x - m[12]) * m[8] + (z - m[14]) * m[10]) * m[9] / (m[8] ** 2 + m[10] ** 2)
            for (const part of rough.shell.filter(part => part.kind === HOUSE_PART.board)) {
                for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
                    const at = Vector3.TransformCoordinates(new Vector3(x, 0.5 + x * part.detail, z), part.matrix)
                    const roof = Math.min(...oldDecks.slice(0, 2).map(deck => roofPlaneY(deck.matrix.m, at.x, at.z)))
                    assert(at.y < roof - 0.06, 'wall planks cannot pierce the tile surface')
                }
            }
        }
        const damaged = create({...preset, precision: 3, damage: 8})
        assert(damaged.shell.some(part => part.kind === HOUSE_PART.tileDebris && part.matrix.m[13] < 0.5))
        assert.deepEqual(matrices(damaged.shell), matrices(create({...preset, precision: 3, damage: 8}).shell))
        assert.equal(damaged.halfExtentX, original.halfExtentX)
        assert.equal(damaged.halfExtentZ, original.halfExtentZ)
        if (original.chimney) {
            assert(damaged.chimney.height < original.chimney.height)
            assert(damaged.masonry.filter(part => part.roof).length < original.masonry.filter(part => part.roof).length)
        }
    }
    const shelter = createHumanShelter(preset)
    const warpedShelter = createHumanShelter({...preset, precision: 1})
    const endpoint = (m, end) => new Vector3(m[12] + end * m[4], m[13] + end * m[5], m[14] + end * m[6])
    const posts = shelter.shell.filter(part => part.wearProfile === 'post')
    assert.equal(posts.length, 4)
    for (const [index, post] of posts.entries()) {
        const sections = warpedShelter.shell.filter(part => part.wearProfile === 'post' && part.seed === post.seed)
        assert.equal(sections.length, 4)
        assert(Vector3.Distance(endpoint(sections[0].matrix.m, -0.5), endpoint(post.matrix.m, -0.5)) < 0.014)
        assert(Vector3.Distance(endpoint(sections.at(-1).matrix.m, 0.5), endpoint(post.matrix.m, 0.5)) < 0.014)
        for (let i = 1; i < sections.length; i++) {
            assert(Vector3.Distance(endpoint(sections[i-1].matrix.m, 0.5), endpoint(sections[i].matrix.m, -0.5)) < 0.032)
        }
        const footing = warpedShelter.masonry[index].matrix.m
        const foot = endpoint(sections[0].matrix.m, -0.5)
        assert(Math.hypot(foot.x - footing[12], foot.z - footing[14]) < 0.014)
    }
    const slats = shelter.shell.filter(part => part.wearProfile === 'fence')
    assert(slats.length > 2 && slats.every(({matrix}) => skewed(matrix)))
    assert(new Set(slats.map(({matrix:{m}}) => Math.round(Math.hypot(m[4],m[5],m[6])*100))).size > 2)
})
