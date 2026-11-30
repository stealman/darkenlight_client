const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {test} = require('node:test')
const ts = require('typescript')

function load(file, dependencies = {}, worker = {}) {
    const source = readFileSync(`src/babylon/world/${file}.ts`, 'utf8')
    const {outputText} = ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    })
    const exports = {}
    new Function('exports', 'require', 'self', 'setTimeout', outputText)(exports,
        name => dependencies[name], worker.self, worker.setTimeout)
    return exports
}

function edge(chunk, atX) {
    const vertices = new Map()
    const {positions, normals, surface} = chunk.rock
    for (let i = 0; i < positions.length; i += 3) {
        if (positions[i] !== atX || surface[i / 3 * 4 + 2] !== 0) continue
        vertices.set(positions[i + 2], [positions[i + 1], ...normals.slice(i, i + 3)])
    }
    return vertices
}

function assertWithin(actual, expected, tolerance) {
    assert.equal(actual.length, expected.length)
    for (let i = 0; i < actual.length; i++) {
        if (Number.isNaN(expected[i])) assert.ok(Number.isNaN(actual[i]))
        else assert.ok(Math.abs(actual[i] - expected[i]) <= tolerance, `Sample ${i}: ${expected[i]} became ${actual[i]}`)
    }
}

test('GM cavern walls follow the nearby floor and taller block sides close gaps across chunks', () => {
    const {createCavernEditHeightField, buildCavernEditBlockChunk} = load('cavernEditBlocks', {
        '@game/world/cavernTerrain': {CAVERN_VOID: 0, CAVERN_DEPTHS: 52},
    })
    const wall = {type: 0, height: 0}, depths = {type: 52, height: 0}
    const low = {type: 51, height: 2}, high = {type: 51, height: 5}
    const map = [[wall, wall, wall], [low, low, wall], [wall, high, wall], [high, depths, wall]]
    const heightAt = createCavernEditHeightField(map)
    assert.equal(heightAt(0, 0), 3, 'outer wall follows the low floor')
    assert.equal(heightAt(2, 0), 6, 'wall beside two floor levels follows the higher floor')
    assert.equal(heightAt(3, 2), 6, 'depths does not lower a nearby wall')
    assert.equal(heightAt(3, 1), -1.2)

    const {transforms, colors} = buildCavernEditBlockChunk(map, {minX: 2, minZ: 0, maxX: 3, maxZ: 3}, heightAt)
    const instances = []
    for (let i = 0; i < transforms.length; i += 16) {
        const height = transforms[i + 5], y = transforms[i + 13]
        instances.push({z: transforms[i + 14], width: transforms[i], bottom: y - height / 2, top: y + height / 2,
            red: colors[i / 4]})
    }
    for (const [z, top, bottom] of [[0, 6, 2], [1, 5, -1.2]]) {
        const cap = instances.find(block => block.z === z && block.width < 1)
        const side = instances.find(block => block.z === z && block.width === 1)
        assertWithin([cap.bottom, cap.top, side.bottom, side.top], [top - 1, top, bottom, top - 0.055], 0.00001)
        assert.ok(side.red < cap.red, 'the connecting wall is darker than its tile')
    }
})

test('baked cavern chunks share terrain heights, collision and lighting normals across their border', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration')
    const surface = load('rockyCavernSurface', {'./cavernChunks': chunks, './cavernDecoration': decoration})
    const messages = [], tasks = []
    const worker = {self: {postMessage: message => messages.push(message)}, setTimeout: callback => tasks.push(callback)}
    const baker = load('cavernChunkBaker', {'./rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration})
    load('cavernBake.worker', {'./cavernChunkBaker': baker, './cavernChunks': chunks}, worker)
    const tiles = Array.from({length: 24}, (_, x) => Array.from({length: 12}, (_, z) => {
        if (x >= 11 && x <= 13 && z >= 8) return 'DEPTHS'
        return x < 12 ? 2 : 3
    }))
    worker.self.onmessage({data: {type: 'bake', layout: {tiles, seed: 183}, x: 10, z: 4, detail: 'HIGH'}})
    while (tasks.length) tasks.shift()()
    assert.equal(messages.at(-1).type, 'complete')
    const baked = messages.filter(message => message.type === 'chunk').map(message => message.chunk)
    const left = baked.find(chunk => chunk.x === 0 && chunk.z === 0)
    const right = baked.find(chunk => chunk.x === 12 && chunk.z === 0)
    assert.ok(left && right)

    const leftEdge = edge(left, 11.5), rightEdge = edge(right, 11.5)
    assert.ok(leftEdge.size > 20)
    assert.equal(leftEdge.size, rightEdge.size)
    for (const [z, vertex] of leftEdge) assert.deepEqual(rightEdge.get(z), vertex)
    for (const z of [1, 2, 3, 4, 5]) {
        assert.equal(chunks.sampleCavernGrid(left.grid, 11.5, z, true), chunks.sampleCavernGrid(right.grid, 11.5, z, true))
    }
    assert.ok(chunks.sampleCavernGrid(right.grid, 14, 4, true) - chunks.sampleCavernGrid(left.grid, 9, 4, true) > 0.8)
    assert.equal(chunks.sampleCavernGrid(right.grid, 12, 9, true), undefined)
    assert.ok(right.shadow.indices.length < right.rock.indices.length / 4)
})

test('cavern walls occlude low views from outside without adding walls along chunk seams', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration')
    const surface = load('rockyCavernSurface', {'./cavernChunks': chunks, './cavernDecoration': decoration})
    const baker = load('cavernChunkBaker', {'./rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration})
    const tiles = Array.from({length: 24}, () => Array(14).fill(0))
    const layout = {tiles, seed: 183}
    const bake = baker.prepareCavernChunks(layout)

    function firstFaceAt({positions, indices}, y, z) {
        // Project front-facing triangles onto the plane of a ray looking along +X.
        let nearest = Infinity
        for (let i = 0; i < indices.length; i += 3) {
            const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
            const uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2]
            const vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2]
            const det = uy * vz - uz * vy
            if (det <= 0) continue
            const dy = y - positions[a + 1], dz = z - positions[a + 2]
            const u = (dy * vz - dz * vy) / det, v = (dz * uy - dy * uz) / det
            if (u < 0 || v < 0 || u + v > 1) continue
            nearest = Math.min(nearest, positions[a] + u * (positions[b] - positions[a]) + v * (positions[c] - positions[a]))
        }
        return nearest
    }

    for (const detail of ['LOW', 'MEDIUM', 'HIGH']) {
        const outer = bake(detail, {x: -12, z: 0}).rock
        const left = bake(detail, {x: 0, z: 0}).rock
        const right = bake(detail, {x: 12, z: 0}).rock
        for (const z of [2.41, 5.79, 10.37]) {
            assert.ok(firstFaceAt(outer, 1, z) < -2, `${detail}: the camera sees through the exterior wall`)
        }
        for (const rock of [left, right]) {
            for (let i = 0; i < rock.positions.length; i += 3) {
                const [x, y, z] = rock.positions.subarray(i, i + 3)
                assert.ok(x !== 11.5 || z < 1 || z > 10 || y > -5, `${detail}: a wall crosses the room at the chunk seam`)
            }
        }
    }
})

test('cavern reveal blends foreground faces back to front and keeps the background opaque', async () => {
    const babylon = await import('@babylonjs/core')
    const {Mesh, NullEngine, Ray, Scene, Vector3, Vector4, VertexData} = babylon
    const {CavernRevealChunk} = load('cavernReveal', {
        '@babylonjs/core': babylon,
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {invalidate() {}}},
    })
    const engine = new NullEngine()
    try {
        const scene = new Scene(engine)
        const mesh = new Mesh('cave', scene)
        const positions = new Float32Array([
            0, 0, 0, 1, 0, 0, 0, 1, 0,
            0, 0, 1, 1, 0, 1, 0, 1, 1,
            0, -0.2, 0, 1, -0.2, 0, 0, -0.2, 1,
            0, 0, 0.35, 1, 0, 0.35, 0, 1, 0.35,
            6, 0, 0, 7, 0, 0, 6, 1, 0,
        ])
        const indices = new Uint16Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
        const vertices = new VertexData()
        vertices.positions = positions
        vertices.indices = indices
        vertices.applyToMesh(mesh)
        const chunk = new CavernRevealChunk(mesh, {positions, indices})
        const toward = new Ray(new Vector3(0.25, 0.25, -2), new Vector3(0, 0, 1), 3)
        const away = new Ray(new Vector3(0.25, 0.25, 2), new Vector3(0, 0, -1), 3)
        assert.ok(chunk.occludes(toward))
        assert.ok(!chunk.occludes(away), 'the back face is culled')
        toward.length = 1.99
        assert.ok(!chunk.occludes(toward), 'the rock is behind the player')

        const frustum = {intersects: ({min}) => min.x < 3}
        const plane = new Vector4(0, -1, 0.5, -0.1)
        const viewDepth = new Vector3(0, 0, 1)
        assert.equal(chunk.apply({frustum, plane, viewDepth, material: {isReadyForSubMesh: () => false}}), false)
        assert.equal(mesh.subMeshes.length, 1, 'keep the original draw while the shader compiles')
        const reveal = {frustum, plane, viewDepth, material: {isReadyForSubMesh: () => true}}
        assert.equal(chunk.apply(reveal), true)
        assert.deepEqual(mesh.subMeshes.map(part => [part.materialIndex, part.indexStart, part.indexCount]), [[0, 0, 9], [1, 9, 6]])
        assert.deepEqual([...mesh.getIndices()], [3, 4, 5, 6, 7, 8, 12, 13, 14, 9, 10, 11, 0, 1, 2])
        viewDepth.z = -1
        chunk.apply(reveal)
        assert.deepEqual([...mesh.getIndices().slice(9)], [0, 1, 2, 9, 10, 11])
        chunk.apply()
        assert.deepEqual(mesh.subMeshes.map(part => [part.materialIndex, part.indexStart, part.indexCount]), [[0, 0, 15]])
        assert.deepEqual(mesh.getIndices(), indices)
    } finally { engine.dispose() }
})

test('packed regions preserve seams and walkability at each detail', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration')
    const surface = load('rockyCavernSurface', {'./cavernChunks': chunks, './cavernDecoration': decoration})
    const baker = load('cavernChunkBaker', {'./rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration})
    const regions = load('cavernRegionData', {'./cavernChunks': chunks, './cavernDecoration': decoration})
    const {x, z, layout} = chunks.getCavernLayout(62, 55, 2, (x, z) =>
        x < 35 || z < 36 ? 'VOID' : z > 49 ? 'DEPTHS' : x < 43 ? 1 : 2)
    const index = regions.createCavernIndex(x, z)
    const key = regions.cavernRegionKey(12, 12)
    const positions = baker.findCavernChunks(layout).filter(({x, z}) => regions.cavernRegionKey(x, z) === key)
    const bake = baker.prepareCavernChunks(layout)
    assert.deepEqual([x, z], [32, 32])
    assert.equal(positions.length, 4)
    for (const [i, detail] of regions.CAVERN_DETAILS.entries()) {
        const original = positions.map(position => bake(detail, position))
        const encoded = regions.encodeCavernRegion(original)
        const restored = regions.decodeCavernRegion(encoded, key)
        for (const [i, chunk] of restored.entries()) {
            const source = original[i]
            for (const name of ['rock', 'shadow']) {
                assertWithin(chunk[name].positions, source[name].positions, 0.00501)
                assert.deepEqual(chunk[name].indices, source[name].indices)
            }
            assertWithin(chunk.rock.normals, source.rock.normals, 0.004)
            assertWithin(chunk.rock.surface, source.rock.surface, 0.00501)
            assertWithin(chunk.grid.heights, source.grid.heights, 0.00501)
            assert.deepEqual(chunk.grid.walkable, source.grid.walkable)
            assert.deepEqual(chunk.decorations, source.decorations)
        }
        const left = restored.find(chunk => chunk.x === 12 && chunk.z === 12)
        const rightKey = regions.cavernRegionKey(24, 12)
        const right = regions.decodeCavernRegion(regions.encodeCavernRegion([bake(detail, {x: 24, z: 12})]), rightKey)[0]
        assert.ok(edge(left, 23.5).size > 10)
        assert.deepEqual(edge(left, 23.5), edge(right, 23.5))
        assert.equal(chunks.sampleCavernGrid(left.grid, 23.5, 14, true), chunks.sampleCavernGrid(right.grid, 23.5, 14, true))
        assert.deepEqual(regions.decodeCavernRegion(encoded, key), restored)
        assert.equal(restored[0].grid.subdivisions, chunks.CAVERN_GAME_SUBDIVISIONS[detail])
        assert.throws(() => regions.decodeCavernRegion(encoded, '24:24'))
        assert.throws(() => regions.decodeCavernRegion(encoded.slice(0, -4), key))
        index.regions[detail][key] = `${String(i).repeat(32)}.dlc`
    }
    const selected = regions.decodeCavernIndex(index, 'MEDIUM')
    assert.deepEqual([...selected.regions], [[key, `${'1'.repeat(32)}.dlc`]])
})

test('decoration worker expands rock and mist recipes into deterministic meshes', () => {
    const decoration = load('cavernDecoration')
    const outputs = []
    const worker = {self: {postMessage: (result, transfer) => outputs.push({result, transfer})}}
    load('cavernDecoration.worker', {'./cavernDecoration': decoration}, worker)
    const recipe = {seed: 2, rocks: new Float32Array([4.07, 2, 8, 0.3, 0.2, 77]), mist: new Float32Array([5, 2, 9, 0.8, 2])}
    worker.self.onmessage({data: recipe})
    worker.self.onmessage({data: recipe})
    assert.deepEqual(outputs[0], outputs[1])
    const {result, transfer} = outputs[0]
    assert.ok(result.rocks.indices.length > 0)
    assert.equal(result.mist.indices.length, 12)
    assert.equal(result.mist.uvs.length, 16)
    assert.equal(transfer.length, 7)
})
