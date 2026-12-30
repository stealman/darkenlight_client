const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {test} = require('node:test')
const ts = require('typescript')

async function loadTerrain() {
    const babylon = await import('@babylonjs/core')
    const load = (path, dependencies = {}) => {
        const {outputText} = ts.transpileModule(readFileSync(join(__dirname, '../src', path), 'utf8'), {
            compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
        })
        const exports = {}
        new Function('exports', 'require', outputText)(exports, name => dependencies[name])
        return exports
    }
    const roofShape = {WATER_BLOCK_TYPE: 50}
    const cliff = load('babylon/world/terrainCliffPanel.ts', {'@babylonjs/core': babylon})
    const profiles = load('babylon/world/terrainSlopeProfiles.ts', {'./terrainRoofShape': roofShape})
    const slopes = load('adminUtils/terrainPreviewSlopes.ts', {
        '@babylonjs/core': babylon,
        '@/babylon/world/terrainSlopeProfiles': profiles,
        '@/babylon/world/terrainCliffPanel': cliff,
        './terrainSlopeProfiles': profiles,
        '@/babylon/world/terrainRoofShape': roofShape,
        '@/babylon/world/terrainManager': roofShape,
    })
    return {...cliff, ...slopes}
}

async function loadSlopes() {
    return (await loadTerrain()).createTerrainPreviewSlopes
}

const mapWith = (tileAt, size = 9) => Array.from({length: size}, (_, x) => Array.from({length: size}, (_, z) => tileAt(x, z)))
const build = (create, map, detail, wide, protect = () => false, occupied) =>
    create(map, (x, z) => map[x]?.[z]?.height, {detail, wide, protect, occupied}, 0, 0)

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
        assert.ok(slopes.sample(2.75, 4) < slopes.sample(3.25, 4))
        assert.ok(slopes.sample(2.75, 4) > 0 && slopes.sample(3.25, 4) < 1)
        assert.equal(slopes.roof(4, 4), undefined)
    }
})

test('the lower approach uses two full tiles and joins the remaining flat ground', async () => {
    const create = await loadSlopes()
    for (const swap of [false, true]) {
        for (const uphill of [-1, 1]) {
            const map = mapWith((x, z) => ({type: 1, height: uphill * ((swap ? z : x) - 5.5) > 0 ? 1 : 0}), 12)
            const at = (slopes, distance) => {
                const x = 5.5 - uphill * distance
                return (swap ? slopes.sample(5, x) : slopes.sample(x, 5)) ?? Number(distance <= 0)
            }
            const narrow = build(create, map, 4, false)
            for (const detail of [2, 3, 4]) {
                const wide = build(create, map, detail, true)
                assert.equal(at(narrow, 1.75), 0)
                assert.equal(at(wide, 2.25), 0)
                assert.equal(at(wide, 2), 0)
                assert.ok(at(wide, 1.75) > 0)
                assert.equal(at(wide, 1), 0.5)
                assert.equal(at(wide, 0), 1)
            }
        }
    }
})

test('a two-tile approach can lead into a continuing grade without occupying a short valley', async () => {
    const create = await loadSlopes()
    const map = mapWith(x => ({type: 1, height: x < 6 ? 0 : x === 6 ? 1 : 2}), 13)
    const slopes = build(create, map, 4, true)
    const short = build(create, map, 4, false)
    assert.ok(slopes.sample(4, 5) > 0)
    assert.ok(slopes.sample(5.5, 5) - slopes.sample(5.25, 5) < short.sample(5.75, 5) - short.sample(5.5, 5))
    assert.ok(slopes.sample(6.25, 5) > slopes.sample(5.5, 5))
    const valley = mapWith(x => ({type: 1, height: x >= 4 && x <= 6 ? 0 : 1}))
    assert.equal(build(create, valley, 4, true).roof(5, 4), undefined)
})

test('static occupancy blocks only the second tile of a wide approach', async () => {
    const create = await loadSlopes()
    const map = mapWith(x => ({type: 1, height: x < 6 ? 0 : 1}), 12)
    for (const detail of [2, 3, 4]) {
        const withStatics = (...tiles) =>
            build(create, map, detail, true, () => false, (x, z) => z === 5 && tiles.includes(x))
        const clear = withStatics(), far = withStatics(4), near = withStatics(5), both = withStatics(4, 5)
        assert.ok(clear.sample(4.25, 5) > 0)
        assert.equal(far.roof(4, 5), undefined)
        assert.equal(far.sample(4.5, 5), 0)
        assert.ok(far.sample(5, 5) > 0)
        assert.ok(far.sample(5, 5) < 1)
        assert.ok(far.sample(4.75, 5) > 0)
        assert.equal(near.sample(4.25, 5), clear.sample(4.25, 5))
        assert.equal(near.sample(5, 5), clear.sample(5, 5))
        assert.ok(near.sample(5, 5) > 0)
        assert.equal(both.roof(4, 5), undefined)
        assert.equal(both.sample(5, 5), far.sample(5, 5))
        assert.deepEqual(both.wall(6, 5, -1, 0), [])
        assert.ok(far.sample(4.25, 3) > 0)
    }
})

test('regular staircases form a continuous grade across successive tiles', async () => {
    const create = await loadSlopes()
    const sections = [1, 2, 3].map(span => ({terrain: x => Math.floor(x / span), dz: 0, rise: 1 / span}))
    sections.push({terrain: (x, z) => Math.floor((x + z) / 2), dz: 1, rise: 1})
    for (const {terrain, dz, rise} of sections) {
        const map = mapWith((x, z) => ({type: 1, height: terrain(x, z)}), 24)
        for (const detail of [2, 3, 4]) {
            for (const wide of [false, true]) {
                const slopes = build(create, map, detail, wide)
                let previous = slopes.sample(8, 8)
                for (let offset = 0.25; offset <= 4; offset += 0.25) {
                    const height = slopes.sample(8 + offset, 8 + offset * dz)
                    assert.ok(Math.abs((height - previous) / 0.25 - rise) < 0.12,
                        `detail ${detail}, step at ${8 + offset}: ${previous} to ${height}, expected grade ${rise}`)
                    previous = height
                }
            }
        }
    }
})

test('a wide plateau keeps its level center between rises', async () => {
    const create = await loadSlopes()
    const map = mapWith(x => ({type: 1, height: Math.floor(x / 5)}), 26)
    const slopes = build(create, map, 4, true)
    assert.equal(slopes.roof(12, 12), undefined)
    assert.equal(slopes.sample(12, 12), undefined)
})

test('a ramp reaches the flat bank and a two-level edge becomes a steep ramp', async () => {
    const create = await loadSlopes()
    const map = mapWith((x, z) => ({type: x === 3 && z === 6 ? 50 : 1,
        height: x < 4 ? 0 : x < 7 ? 1 : 3}))
    const slopes = build(create, map, 4, true, (x, z) => x === 3 && z === 5)
    assert.equal(slopes.roof(3, 6), undefined)
    assert.equal(slopes.roof(3, 5), undefined)
    assert.equal(slopes.smooths(3, 5, 1, 0), true)
    assert.ok(Math.abs(slopes.sample(3.5, 5)) < 1e-9)
    assert.equal(slopes.smooths(3, 6, 1, 0), false)
    assert.equal(slopes.smooths(6, 4, 1, 0), true)
    assert.deepEqual(slopes.wall(7, 4, -1, 0), [])
    assert.ok(slopes.sample(6.75, 4) - slopes.sample(6.25, 4) > 0.5)
    assert.equal(slopes.touchesDoubleStep(6, 4), true)
    assert.equal(slopes.touchesDoubleStep(7, 4), true)
    assert.equal(slopes.touchesDoubleStep(4, 4), false)
    const cliff = build(create, mapWith(x => ({type: 1, height: x < 4 ? 0 : 3})), 4, true)
    assert.equal(cliff.touchesDoubleStep(3, 4), false)
    assert.equal(cliff.touchesDoubleStep(4, 4), false)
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


test('connected slope roofs have no gaps where levels, sharp shoulders and a paved road meet', async () => {
    const create = await loadSlopes()
    const map = mapWith((x, z) => ({type: 1, stonePath: z === 5,
        height: Number(x >= 5) + 2 * Number(x >= 7 || (x >= 6 && z >= 6)) + Number(z >= 7)}), 14)
    const occupied = (x, z) => (x === 4 && z === 4) || (x === 7 && z === 7)
    const edgeY = (triangles, axis, edge, position, base) => {
        if (!triangles) return base
        const along = axis === 'x' ? 'z' : 'x'
        for (const {points} of triangles) for (let i = 0; i < 3; i++) {
            const a = points[i], b = points[(i + 1) % 3]
            if (a[axis] !== edge || b[axis] !== edge || a[along] === b[along]) continue
            const ratio = (position - a[along]) / (b[along] - a[along])
            if (ratio >= 0 && ratio <= 1) return a.y + (b.y - a.y) * ratio
        }
        assert.fail(`Missing roof edge at ${axis}=${edge}, along ${position}`)
    }
    for (const detail of [2, 3, 4]) {
        const slopes = build(create, map, detail, true, () => false, occupied)
        for (let x = 2; x < 11; x++) for (let z = 2; z < 11; z++) {
            for (const [dx, dz] of [[1, 0], [0, 1]]) {
                const from = map[x][z].height, to = map[x + dx][z + dz].height
                if (from !== to && !slopes.smooths(x, z, dx, dz)) continue
                const a = slopes.roof(x, z), b = slopes.roof(x + dx, z + dz)
                if (!a && !b) continue
                const axis = dx ? 'x' : 'z'
                const edge = (dx ? x : z) + 0.5
                const along = dx ? z : x
                for (let i = -8; i <= 8; i++) {
                    const t = along + i / 16
                    const ya = edgeY(a, axis, edge, t, from), yb = edgeY(b, axis, edge, t, to)
                    assert.ok(Math.abs(ya - yb) < 1e-6, `detail ${detail}, ${x},${z}, ${axis}, ${t}, ${ya} != ${yb}`)
                }
            }
        }
    }
})


test('cliff relief keeps joins and winding on tall walls beside neighboring slopes', async () => {
    const create = await loadSlopes()
    for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const x = 6, z = 6
        const map = mapWith((tx, tz) => ({
            type: 3,
            height: ((tx - x) * dx + (tz - z) * dz) > 0
                ? Number((-dz * (tx - x) + dx * (tz - z)) >= 1) : 4,
        }), 14)
        const slopes = build(create, map, 4, false)
        const flat = slopes.wall(x, z, dx, dz)
        const rough = slopes.wall(x, z, dx, dz, true)
        assert.ok(flat?.length >= 2)
        assert.equal(rough.length, flat.length * 2 * 3)
        assert.deepEqual(slopeWallCoordinates(rough), slopeWallCoordinates(slopes.wall(x, z, dx, dz, true)))
        const coordinate = p => dx ? p.x : p.z
        const plane = dx ? x + dx / 2 : z + dz / 2
        const edge = faces => new Set(faces.flatMap(({points}) => points)
            .filter(p => coordinate(p) === plane).map(p => [p.x, p.y, p.z].join(',')))
        const roughEdge = edge(rough)
        assert.ok([...edge(flat)].every(point => roughEdge.has(point)))
        assert.ok(rough.some(({points}) => points.some(p => Math.abs(coordinate(p) - plane) > 0.03)))
        assert.ok(rough.every(({normal}) => normal.x * dx + normal.z * dz > 0.7))
        const rock = slopes.wall(x, z, dx, dz, true, true)
        const boundary = edge(rock)
        assert.ok([...edge(flat)].every(point => boundary.has(point)))
        for (const {points, normal, cliff} of rock) {
            assert.ok(normal.x * dx + normal.z * dz > 0)
            assert.equal(cliff.shelf, false)
            for (const [i, p] of points.entries()) {
                const h = cliff.heights[i]
                assert.ok(p.y >= h.y - 1e-6 && p.y <= h.x + 1e-6)
            }
        }
    }
})

function slopeWallCoordinates(faces) {
    return faces.flatMap(({points}) => points.map(p => [p.x, p.y, p.z]))
}

test('rock relief matches the sampled surface, neighboring regions and untouched ground', async () => {
    const create = await loadSlopes()
    for (const detail of [3, 4]) {
        const buildRegion = offset => {
            const map = mapWith(x => ({type: x + offset < 4 ? 1 : 3, height: x + offset < 6 ? 2 : 3}), 12)
            return create(map, (x, z) => map[x]?.[z]?.height, {detail, wide: true, protect: () => false},
                923 + offset, 997, undefined, (x, z) => map[x][z].type === 3)
        }
        const left = buildRegion(0), right = buildRegion(1)
        const edge = (region, x, side) => new Map(region.roof(x, 5).flatMap(({points}) => points)
            .filter(p => p.x === x + side).map(p => [p.z, p.y]))
        assert.deepEqual(edge(left, 5, .5), edge(right, 5, -.5))
        assert.deepEqual(edge(left, 5, .5), edge(left, 6, -.5))
        for (const y of edge(left, 4, -.5).values()) assert.equal(y, 2)
        assert.equal(left.roof(2, 5), undefined)
        const flat = left.roof(8, 5)
        assert.ok(flat.some(({points}) => points.some(p => Math.abs(p.y - 3) > .01)))
        for (const {points: [a, b, c]} of [...flat, ...left.roof(5, 5)]) {
            const p = a.add(b).add(c).scale(1 / 3)
            assert.ok(Math.abs(left.sample(p.x, p.z) - p.y) < 1e-6)
            assert.ok(Math.abs(right.sample(p.x - 1, p.z) - p.y) < 1e-6)
        }
    }
})

test('cliff outcrops meet across tiles with outward faces and preserve both snow contact heights', async () => {
    const {createBedrockWall: wall} = await loadTerrain()
    for (const detail of [2, 3, 4]) for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const profile = [{u: 0, top: 8, foot: 4}, {u: 1, top: 8, foot: 4}]
        const first = wall(0, 0, dx, dz, 947, 1013, detail, profile, false, true)
        const next = wall(0, 0, dx, dz, 947 - dz, 1013 + dx, detail, profile, true, false)
        const seam = (faces, side) => new Map(faces.flatMap(({points}) => points)
            .filter(p => -dz * p.x + dx * p.z === side).map(p => [p.y, p.x * dx + p.z * dz]))
        const shared = seam(first, .5)
        assert.deepEqual(shared, seam(next, -.5))
        assert.ok([...shared.values()].some(d => d > .55))
        assert.ok([...seam(first, -.5).values()].every(d => d === .5))
        for (const {normal, points, cliff} of [...first, ...next]) {
            assert.ok(normal.x * dx + normal.z * dz > 0)
            for (const [i, p] of points.entries()) {
                const h = cliff.heights[i]
                if (cliff.shelf) assert.ok(4 < h.x && h.x < h.y && h.y < 8)
                else assert.deepEqual([h.x, h.y], [8, 4])
                if (p.y === 4 || p.y === 8) assert.equal(p.x * dx + p.z * dz, .5)
            }
        }
    }
})
