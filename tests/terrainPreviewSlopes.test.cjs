const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {test} = require('node:test')
const ts = require('typescript')

async function loadSlopes() {
    const babylon = await import('@babylonjs/core')
    const path = join(__dirname, '../src/adminUtils/terrainPreviewSlopes.ts')
    const {outputText} = ts.transpileModule(readFileSync(path, 'utf8'), {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    })
    const exports = {}
    new Function('exports', 'require', outputText)(exports, name => name === '@babylonjs/core' ? babylon : {WATER_BLOCK_TYPE: 50})
    return exports.createTerrainPreviewSlopes
}

const mapWith = (tileAt) => Array.from({length: 9}, (_, x) => Array.from({length: 9}, (_, z) => tileAt(x, z)))
const build = (create, map, detail, wide, protect = () => false) =>
    create(map, (x, z) => map[x]?.[z]?.height, {detail, wide, protect}, 0, 0)

test('the two sides of a ramp share the same geometry and normals at every detail', async () => {
    const create = await loadSlopes()
    const map = mapWith(x => ({type: 1, height: x < 4 ? 0 : 1}))
    for (const detail of [2, 3, 4]) {
        const slopes = build(create, map, detail, false)
        const edge = x => slopes.roof(x, 4).flatMap(({points, vertexNormals}) => points.map((p, i) => [p, vertexNormals[i]]))
            .filter(([p]) => p.x === 3.5).sort(([a], [b]) => a.z - b.z)
        const west = edge(3), east = edge(4)
        assert.ok(west.length > 2)
        assert.equal(slopes.roof(3, 4).length, 2 * detail)
        for (const [p, n] of west) {
            const [other, otherNormal] = east.find(([candidate]) => candidate.z === p.z)
            assert.ok(Math.abs(p.y - other.y) < 1e-9)
            assert.ok(n.subtract(otherNormal).length() < 1e-9)
            assert.ok(Math.abs(slopes.sample(p.x, p.z) - p.y) < 1e-9)
        }
        assert.deepEqual(slopes.wall(4, 4, -1, 0), [])
        assert.equal(slopes.roof(2, 4), undefined)
        assert.ok(build(create, map, detail, true).sample(3, 4) > slopes.sample(3, 4))
    }
})

test('the uphill and downhill shoulders vary along a straight contour without increasing tessellation', async () => {
    const create = await loadSlopes()
    for (const alongX of [false, true]) {
        const map = mapWith((x, z) => ({type: 1, height: (alongX ? z : x) < 4 ? 0 : 1}))
        const slopes = build(create, map, 2, false)
        const heights = surface => [2.5, 3.5, 4.5, 5.5, 6.5].flatMap(t => [3, 4]
            .map(s => alongX ? surface.sample(t, s) : surface.sample(s, t)))
        const shoulders = heights(slopes)
        assert.ok(shoulders.some((height, index) => Math.abs(height - (index % 2)) > 0.03))
        assert.deepEqual(shoulders, heights(build(create, map, 2, false)))
        assert.equal(slopes.roof(4, 4).length, 4)
    }
})

test('a straight paved road climbs with the terrain at all detail levels', async () => {
    const create = await loadSlopes()
    const map = mapWith((x, z) => ({type: 1, height: x < 4 ? 0 : 1, stonePath: z === 4}))
    for (const detail of [2, 3, 4]) {
        const slopes = build(create, map, detail, true)
        assert.equal(slopes.smooths(3, 4, 1, 0), true)
        assert.deepEqual(slopes.wall(4, 4, -1, 0), [])
        assert.ok(slopes.sample(3.25, 4) < slopes.sample(3.75, 4))
        assert.ok(slopes.sample(3.25, 4) > 0 && slopes.sample(3.75, 4) < 1)
    }
})

test('a ramp reaches the flat bank and neighboring higher steps keep their own grade', async () => {
    const create = await loadSlopes()
    const map = mapWith((x, z) => ({type: x === 3 && z === 6 ? 50 : 1,
        height: x < 4 ? 0 : x < 7 ? 1 : 3}))
    const slopes = build(create, map, 4, true, (x, z) => x === 3 && z === 5)
    assert.equal(slopes.roof(3, 6), undefined)
    assert.equal(slopes.roof(3, 5), undefined)
    assert.equal(slopes.smooths(3, 5, 1, 0), true)
    assert.ok(Math.abs(slopes.sample(3.5, 5)) < 1e-9)
    assert.equal(slopes.smooths(3, 6, 1, 0), false)
    assert.equal(slopes.smooths(6, 4, 1, 0), false)
    assert.equal(slopes.wall(7, 4, -1, 0), undefined)
})

test('a neighboring higher diagonal does not leave a wall on a one-step ramp', async () => {
    const create = await loadSlopes()
    const map = mapWith((x, z) => ({type: 1, height: Number(x >= 4) + Number(z >= 4)}))
    const slopes = build(create, map, 4, true)
    assert.equal(slopes.smooths(3, 3, 1, 0), true)
    assert.equal(slopes.smooths(3, 4, 1, 0), true)
    assert.deepEqual(slopes.wall(4, 4, -1, 0), [])
    assert.deepEqual(slopes.wall(4, 4, 0, -1), [])
})
