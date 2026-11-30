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

test('baked cavern chunks share terrain heights, collision and lighting normals across their border', () => {
    const surface = load('rockyCavernSurface')
    const chunks = load('cavernChunks')
    const messages = [], tasks = []
    const worker = {self: {postMessage: message => messages.push(message)}, setTimeout: callback => tasks.push(callback)}
    load('cavernBake.worker', {'./rockyCavernSurface': surface, './cavernChunks': chunks}, worker)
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

    const edge = (chunk) => {
        const vertices = new Map()
        const {positions, normals, surface} = chunk.rock
        for (let i = 0; i < positions.length; i += 3) {
            if (positions[i] !== 11.5 || surface[i / 3 * 4 + 2] !== 0) continue
            vertices.set(positions[i + 2], [positions[i + 1], ...normals.slice(i, i + 3)])
        }
        return vertices
    }
    const leftEdge = edge(left), rightEdge = edge(right)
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
