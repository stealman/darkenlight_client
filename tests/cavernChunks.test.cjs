const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {test} = require('node:test')
const ts = require('typescript')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

function load(file, dependencies = {}, worker = {}) {
    const source = readFileSync(file.startsWith('../') ? file + '.ts' : `src/babylon/world/${file}.ts`, 'utf8')
    const {outputText} = ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    })
    const exports = {}
    new Function('exports', 'require', 'self', 'setTimeout', outputText)(exports,
        name => dependencies[name], worker.self, worker.setTimeout)
    return exports
}

const terrainDefinitions = load('../../server/darkenlight_server/src/world/cavernTerrain')
const waterLayout = load('cavernWaterLayout', {
    '../../../../../server/darkenlight_server/src/world/cavernTerrain': terrainDefinitions,
})

test('cavern ore follows live tiles without overwriting tree ground or shadows', () => {
    const {deposits} = load('../../server/darkenlight_server/src/world/oreDeposits')
    const Lights = {staticLightFlickerTime: 0}
    const {CavernOreVeins} = load('cavernOreVeins', {
        './terrainNoiseShader': load('terrainNoiseShader'), '@/babylon/scene/lights': {Lights},
    })
    const {TerrainStepField} = load('terrainStepField', {
        './fightSplatShader': load('fightSplatShader'),
        '@babylonjs/core': {
            Texture: {}, Constants: {},
            RawTexture: {CreateRTexture: (data, width, height) => ({
                data, getSize: () => ({width, height}), dispose() {}, getInternalTexture() {},
            })},
        },
    })
    let uploads = 0
    const field = new TerrainStepField({}, {
        getCaps: () => ({maxTextureSize: 4096}), updateTextureData: () => uploads++,
    })
    field.updateTreeGround(new Uint8Array([5, 0, 0, 255]), 1, 1)
    field.updateContactShadow(new Uint8Array([255]), 1, 1)
    const firstOreRow = field.treeGroundStartRow
    const floor = {}
    const veins = new CavernOreVeins({}, new Set([floor]), field)
    const material = {AddUniform() {}, AttachAfterBind() {}, Fragment_Definitions() {}, Fragment_Before_FragColor() {}}
    veins.configureBlocks(material)
    let oreTime
    const windowFor = mesh => {
        let window
        material.AttachAfterBind(mesh, {
            setTexture() {},
            setFloat4: (name, ...values) => { window = values },
            setFloat: (name, value) => { if (name === 'oreTime') oreTime = value },
        })
        return window
    }
    const map = [[{deposit: deposits[0]}], [{deposit: deposits[1]}]]
    const bounds = {minX: -2, minZ: -1, maxX: 3, maxZ: 3}
    veins.update(1001, map, bounds)
    const [left, top, size] = windowFor(floor)
    const stride = field.texture.getSize().width
    const start = firstOreRow * stride - top * size - left
    assert.ok(field.texture.data[start] & 63, 'coal differs from bare rock')
    const iron = field.texture.data[start + 1]
    assert.ok(iron)
    assert.equal(windowFor({})[2], 0, 'unrelated meshes sharing the material stay bare')
    veins.update(1001, undefined, bounds)
    assert.equal(windowFor(floor)[2], 0, 'a locked mine has no visible ore')
    veins.update(1001, map, bounds)
    assert.deepEqual(windowFor(floor), [left, top, size, 1001])
    const before = uploads
    Lights.staticLightFlickerTime = 3.25
    assert.deepEqual(windowFor(floor), [left, top, size, 1001])
    assert.equal(oreTime, Lights.staticLightFlickerTime)
    assert.equal(uploads, before)
    veins.update(1001, map, {...bounds, minX: -1})
    assert.equal(uploads, before)
    assert.deepEqual(windowFor(floor), [left, top, size, 1001])
    delete map[0][0].deposit
    veins.update(1001, map, bounds)
    assert.equal(uploads, before + 1)
    assert.equal(field.texture.data[start], 0)
    assert.equal(field.texture.data[start + 1], iron)
    map[1][0].deposit = deposits[3]
    veins.update(1001, map, bounds)
    assert.notEqual(field.texture.data[start + 1], iron)
    assert.equal(field.texture.data[field.treeGroundStartRow * stride], 5)
    assert.equal(field.texture.data[(field.treeGroundStartRow + 1) * stride], 1)
    delete map[1][0].deposit
    veins.update(1001, map, bounds)
    assert.equal(windowFor(floor)[2], 0)
})

test('cavern entrances open only the middle lanes of the rotated footprint', () => {
    const chunks = load('cavernChunks')
    const {placeCavernEntrances, joinCavernEntranceToWall, buildCavernEntranceRock} = load('cavernEntrances', {
        '@game/world/cavernTerrain': terrainDefinitions,
        './cavernDecoration': load('cavernDecoration', {'./cavernChunks': chunks}),
    })
    const {floor, wall, depths} = terrainDefinitions.cavernTerrainRows[1]
    for (const [facing, dx, dz] of [['+X', 1, 0], ['-X', -1, 0], ['+Z', 0, 1], ['-Z', 0, -1]]) {
        const map = Array.from({length: 10}, () => Array.from({length: 10}, () => ({type: wall.id, height: 0})))
        const position = {x: 4, z: 4}
        const x = position.x + (dx ? 0.5 : 1.5)
        const z = position.z + (dx ? 1.5 : 0.5)
        const tileAt = (side, depth) => [x + side * dz + depth * dx, z - side * dx + depth * dz]
        const [floorX, floorZ] = tileAt(0.5, 1.5)
        map[floorX][floorZ] = {type: floor.id, height: 7}
        const [pitX, pitZ] = tileAt(-0.5, -0.5)
        map[pitX][pitZ] = {type: depths.id, height: 0}
        const {placements, floors} = placeCavernEntrances(map, [{position, facing}])
        assert.deepEqual([...placements.values()], [{x, y: 7, z, dx, dz, biome: 1, approachSign: 1, rearWallDistance: 1.5}])
        const opposite = (facing.startsWith('+') ? '-' : '+') + facing[1]
        const reversed = placeCavernEntrances(map, [{position, facing: opposite}])
        assert.deepEqual([...reversed.placements.values()], [{x, y: 7, z, dx: 0 - dx, dz: 0 - dz, biome: 1, approachSign: -1, rearWallDistance: 1.5}])
        assert.deepEqual(reversed.floors, floors)
        const laneTiles = [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5]].map(([side, depth]) => tileAt(side, depth).join(';'))
        assert.deepEqual(floors, new Map(laneTiles.map(tile => [tile, 7])))
        const [wallX, wallZ] = tileAt(0.5, 0.5)
        assert.deepEqual(map[wallX][wallZ], {type: wall.id, height: 0})

        const rock = buildCavernEntranceRock([...placements.values()], 0, 0)
        assert.ok(rock.normals[0] * dx + rock.normals[2] * dz > 0)
        assert.ok(rock.biomeWeights.every((weight, i) => weight === (i % 3 === 0 ? 255 : 0)))

        // A GM can cut out the full footprint before adding the entrance.
        for (const side of [-1.5, -0.5, 0.5, 1.5]) for (const depth of [0.5, -0.5]) {
            const [tx, tz] = tileAt(side, depth)
            map[tx][tz] = {type: floor.id, height: 7}
        }
        const carved = placeCavernEntrances(map, [{position, facing: opposite}])
        assert.equal(carved.floors.size, 0)
        const wallSurface = (wx, wz) => 9 + 0.07 * (wx * dz - wz * dx)
        const joined = joinCavernEntranceToWall([...carved.placements.values()][0], wallSurface)
        const geometry = buildCavernEntranceRock([joined], 0, 0)
        const ends = []
        for (let i = 0; i < geometry.positions.length; i += 3) {
            const [vx, vy, vz] = geometry.positions.subarray(i, i + 3)
            const depth = (vx - x) * dx + (vz - z) * dz
            assert.ok(depth < 0.25, 'the entrance lip stays inside the cutout')
            if (Math.abs(depth + joined.join.depth) < 0.001) ends.push(vy - wallSurface(vx, vz))
        }
        assert.ok(ends.length > 0)
        assert.ok(ends.every(offset => Math.abs(offset + 0.20) < 1e-5), 'the rear tunnel edge is buried in the sampled wall')
    }
})

test('natural passages slope into a shaded overhang, preserving the original chunk and the approach', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const {placeCavernEntrances, buildCavernEntranceRock} = load('cavernEntrances', {
        '@game/world/cavernTerrain': terrainDefinitions, './cavernDecoration': decoration,
    })
    const {shapeCavernChunk} = load('cavernArchwayBanks', {'./cavernChunks': chunks, './cavernDecoration': decoration})
    const {prepareCavernChunks} = load('cavernChunkBaker', {
        './rockyCavernSurface': loadCavernSurface(chunks, decoration), './cavernChunks': chunks, './cavernDecoration': decoration,
    })
    const tiles = Array.from({length: 32}, () => Array(32).fill(11))
    const original = prepareCavernChunks({tiles, seed: 32})('MEDIUM', {x: 0, z: 0})
    const saved = structuredClone(original)
    for (const [biome, row] of terrainDefinitions.cavernTerrainRows.entries()) {
        const map = tiles.map(col => col.map(height => ({height, type: row.floor.id})))
        for (const passage of ['up', 'down']) {
            const {placements} = placeCavernEntrances(map, [{position: {x: 10, z: 10}, facing: '+X', status: {passage}}])
            const p = placements.get('10;10')
            assert.equal(p.biome, biome)
            const rock = buildCavernEntranceRock([p], 0, 0)
            assert.ok(rock.indices.length && rock.positions.every(Number.isFinite) && rock.normals.every(Number.isFinite))
            const result = shapeCavernChunk(original, 0, 0, [p], () => false)
            const sample = x => chunks.sampleCavernGrid(result.grid, x, p.z)
            assert.equal(sample(14), chunks.sampleCavernGrid(original.grid, 14, p.z))
            assert.ok(passage === 'down' ? sample(11) < 10 : sample(11) > 12)
            assert.ok(result.rock.surface.some((v, i) => i % 4 === 0 && v > original.rock.surface[i] + .5))
            if (passage === 'up') {
                const tunnel = rock.surface.filter((_, i) => i % 4 === 0 &&
                    rock.positions[i / 4 * 3] < p.x - 1.5 && rock.positions[i / 4 * 3 + 1] > p.y + 1.5)
                assert.ok(tunnel.length && tunnel.every(shade => shade > .75))
                for (let i = 0; i < result.rock.positions.length; i += 3) {
                    if (result.rock.positions[i] <= p.x + .5) continue
                    assert.equal(result.rock.surface[i / 3 * 4], original.rock.surface[i / 3 * 4])
                }
            }
        }
    }
    assert.deepEqual(original, saved)
})

test('descent overhang follows the side wall across the full opening in every orientation', () => {
    const {joinCavernEntranceToWall, buildCavernEntranceRock} = load('cavernEntrances', {
        './cavernDecoration': load('cavernDecoration', {'./cavernChunks': load('cavernChunks')}),
    })
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const p = {x: 260.5, y: 11, z: 135.5, dx, dz, approachSign: 1, biome: 2, passage: 'down'}
        const wall = (x, z) => p.y + .84 + .17 * (x - p.x) - .16 * (z - p.z)
        const joined = joinCavernEntranceToWall(p, wall)
        const {positions, normals, surface} = buildCavernEntranceRock([joined], 256, 128)
        const depths = []
        for (let i = 0; i < positions.length; i += 3) {
            const x = positions[i] + 256, z = positions[i + 2] + 128
            // The dark tunnel lining also extends under the wall. Only test the outer roof.
            if (positions[i + 1] < p.y - .2 || (x - p.x) * dz - (z - p.z) * dx > -1.9) continue
            const depth = (x - p.x) * dx + (z - p.z) * dz
            depths.push(depth)
            assert.equal(surface[i / 3 * 4], 0, 'no tunnel darkening at the wall seam')
            assert.ok(positions[i + 1] < wall(x, z))
            if (Math.abs(depth) < 1) assert.ok(positions[i + 1] > wall(x, z) - .3)
            assert.ok(Math.abs(normals[i] / normals[i + 1] + .17) < 1e-5)
            assert.ok(Math.abs(normals[i + 2] / normals[i + 1] - .16) < 1e-5)
        }
        assert.ok(Math.min(...depths) < -1.5 && Math.max(...depths) > 1.5)
        assert.equal(joinCavernEntranceToWall({...p, passage: 'up'}, () => assert.fail()).passage, 'up')
    }
})

test('wall-joined dungeon exits leave floor in front of both jambs walkable', async () => {
    const core = await import('@babylonjs/core')
    const TerrainManager = {currentCavern: undefined}
    const {StoneEntrance} = loadTsWithStubs('src/babylon/world/statics/objects/walls.ts', {
        '@babylonjs/core': core,
        '@/babylon/world/statics/objects/baseStaticObject': {BaseStaticObject: class {}},
        '@/babylon/world/terrainManager': {TerrainManager},
        '@/babylon/world/cavernEntrances': load('cavernEntrances'),
        '@game/world/statics/cavernPassage': load('../../server/darkenlight_server/src/world/statics/cavernPassage'),
    })
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = 4 + (dx ? 0.5 : 1.5), z = 4 + (dx ? 1.5 : 0.5)
        const entrance = Object.assign(Object.create(StoneEntrance.prototype), {
            position: {x: 4, z: 4}, renderPosition: {x, z},
            getSizeX: () => dx ? 2 : 4, getSizeZ: () => dz ? 2 : 4,
        })
        const collides = (side, depth) =>
            entrance.isObjectInCollision(x + side * dz + depth * dx, z - side * dx + depth * dz, 0.8)
        for (const approachSign of [1, -1]) {
            const placement = {x, z, dx, dz, approachSign}
            TerrainManager.currentCavern = {getEntrance: () => placement}
            for (const side of [-1.5, 1.5]) assert.ok(collides(side, 0.5 * approachSign))
            placement.rearWallDistance = 2.5
            for (const side of [-1.5, 1.5]) {
                assert.equal(collides(side, 0.5 * approachSign), false)
                assert.ok(collides(side, -0.5 * approachSign))
            }
            assert.equal(collides(0, 0), false)
        }
        entrance.status = {passage: 'down'}
        entrance.facing = dx ? (dx > 0 ? '+X' : '-X') : (dz > 0 ? '+Z' : '-Z')
        const blocked = (side, depth) =>
            entrance.isObjectInCollision(5.5 + side * dz + depth * dx, 5.5 - side * dx + depth * dz, .64)
        assert.equal(blocked(0, 1.65), false)
        assert.equal(blocked(.5, 1.65), false)
        assert.equal(blocked(.8, 1.65), true)
        assert.equal(blocked(-1.5, 1.65), true)
        assert.equal(blocked(0, 1.2), true)
        assert.equal(blocked(0, -2.1), true)
    }
})

test('cavern archway walls bury both flanks and preserve a tunnel through the full wall', async () => {
    const {Ray, Vector3} = await import('@babylonjs/core')
    const {buildCavernArchwayWall} = load('cavernArchwayWall', {
        './cavernDecoration': load('cavernDecoration', {'./cavernChunks': load('cavernChunks')}),
    })
    for (const span of [1, 2, 3]) for (const alongX of [true, false]) for (const precision of [1, 10]) {
        const sideOf = (x, z) => alongX ? x : -z
        const wallAt = (x, z) => Math.abs(sideOf(x, z)) >= span / 2 + 0.6
        const surfaceAt = (x, z) => wallAt(x, z) ? 2.40 + 0.12 * x - 0.16 * z : 0
        const {positions, indices} = buildCavernArchwayWall({x: 0, z: 0, floor: 0, alongX, biome: 0,
            span, precision, wallAt, surfaceAt})
        const vertex = i => Vector3.FromArray(positions, indices[i] * 3)
        const hitsRock = (side, y, sign) => {
            const ray = alongX ? new Ray(new Vector3(side, y, -2 * sign), new Vector3(0, 0, sign))
                : new Ray(new Vector3(-2 * sign, y, -side), new Vector3(sign, 0, 0))
            for (let i = 0; i < indices.length; i += 3) {
                if (ray.intersectsTriangle(vertex(i), vertex(i + 1), vertex(i + 2))) return true
            }
            return false
        }
        for (const sign of [-1, 1]) {
            for (const side of [-span / 2, 0, span / 2]) assert.equal(hitsRock(side, 1.9, sign), false)
            assert.equal(hitsRock(0, 2.50, sign), false)
            assert.ok(hitsRock(0, 3.40, sign))
            assert.ok(hitsRock(sign * (span / 2 + 0.5), 1.3, sign))
            assert.ok(hitsRock(sign * (span / 2 + 1.2), 1.6, sign))
        }
        const buried = []
        for (let i = 0; i < positions.length; i += 3) {
            const [x, y, z] = positions.subarray(i, i + 3)
            if (Math.abs(sideOf(x, z)) >= span / 2 + 1.7) buried.push(y - surfaceAt(x, z))
        }
        assert.ok(buried.length > 10)
        assert.ok(buried.every(offset => offset < -0.17))
    }
})

function loadCavernSurface(chunks, decoration) {
    const levels = load('../../server/darkenlight_server/src/world/cavernRandomization')
    const worldAreas = load('../../server/darkenlight_server/src/world/worldAreas', {'./cavernRandomization': levels})
    const randomization = load('cavernRandomization', {
        '../../../../../server/darkenlight_server/src/world/cavernRandomization': levels,
        '../../../../../server/darkenlight_server/src/world/worldAreas': worldAreas,
    })
    return load('rockyCavernSurface', {'./cavernChunks': chunks, './cavernDecoration': decoration,
        './cavernBiomes': load('cavernBiomes', {'./cavernDecoration': decoration}),
        './cavernWaterLayout': waterLayout,
        './cavernRandomization': randomization,
        '../../../../../server/darkenlight_server/src/world/cavernTerrain': terrainDefinitions})
}

test('archway banks raise the rock and height grid together across a chunk edge', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const surface = loadCavernSurface(chunks, decoration)
    const {prepareCavernChunks} = load('cavernChunkBaker', {
        './rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration,
    })
    const {shapeCavernChunk} = load('cavernArchwayBanks', {'./cavernChunks': chunks, './cavernDecoration': decoration})
    const wallAt = (x, z) => x >= 30 && x <= 33 && Math.abs(z - 20.5) > 1 && Math.abs(z - 20.5) <= 5
    const bake = prepareCavernChunks({seed: 20182, tiles: Array.from({length: 64}, (_, x) =>
        Array.from({length: 48}, (_, z) => wallAt(x, z) ? 'VOID' : 16))})
    const {sampleCavernGrid} = chunks
    const banks = [{x: 31, z: 20.5, floor: 16, span: 2, alongX: false}]
    for (const detail of ['LOW', 'MEDIUM', 'HIGH']) {
        const left = bake(detail, {x: 0, z: 0})
        const right = bake(detail, {x: 32, z: 0})
        const raisedLeft = shapeCavernChunk(left, 0, 0, banks, wallAt)
        const raisedRight = shapeCavernChunk(right, 0, 0, banks, wallAt)
        assert.deepEqual(edge(raisedLeft, 31.5), edge(raisedRight, 31.5))
        for (const z of [18.5, 22.5]) {
            const base = sampleCavernGrid(left.grid, 31.5, z)
            const raised = sampleCavernGrid(raisedLeft.grid, 31.5, z)
            assert.ok(raised > base + 0.4)
            assert.equal(raised, sampleCavernGrid(raisedRight.grid, 31.5, z))
            assert.equal(edge(raisedLeft, 31.5).get(z)[0], raised)
        }
        assert.deepEqual(raisedLeft.grid.walkable, left.grid.walkable)
        assert.equal(sampleCavernGrid(raisedLeft.grid, 31, 20.5, true), sampleCavernGrid(left.grid, 31, 20.5, true))
        assert.equal(sampleCavernGrid(raisedRight.grid, 32, 15), sampleCavernGrid(right.grid, 32, 15))
        assert.equal(shapeCavernChunk(left, 0, 0, [], wallAt), left)
    }
})

function edge(chunk, atX) {
    const vertices = new Map()
    const {positions, normals, surface, biomeWeights} = chunk.rock
    for (let i = 0; i < positions.length; i += 3) {
        if (positions[i] !== atX || surface[i / 3 * 4 + 2] !== 0) continue
        vertices.set(positions[i + 2], [positions[i + 1], ...normals.slice(i, i + 3), ...biomeWeights.slice(i, i + 3)])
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

test('cavern footprint height includes the highest part of a slope away from its center', () => {
    const {sampleCavernGrid, sampleCavernGridRange} = load('cavernChunks')
    const grid = {startX: 2, startZ: 5, columns: 2, row: 2, subdivisions: 1,
        heights: new Float32Array([10, 0, 0, 10]), walkable: new Uint8Array([1, 1, 1, 1])}
    const range = {min: Infinity, max: -Infinity}
    sampleCavernGridRange(grid, 2.25, 5.4, 2.55, 5.7, range)
    assert.equal(range.max, 10)
    assert.ok(Math.abs(range.min - 5.5) < 1e-6)
    assert.ok(sampleCavernGrid(grid, 2.4, 5.55) < range.max)
    const acrossChunk = {min: Infinity, max: -Infinity}
    sampleCavernGridRange(grid, 2.95, 4.9, 3.10, 5.1, acrossChunk)
    assert.ok(Math.abs(acrossChunk.max - 1.5) < 1e-6)
    assert.equal(acrossChunk.min, 0)
})

test('meltwater follows connected stone across chunk seams and fades away from the ice', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const {prepareRockyCavern} = loadCavernSurface(chunks, decoration)
    const tiles = Array.from({length: 48}, (_, x) => Array(20).fill(x === 13 ? 'VOID' : 2))
    for (const stone of [0, 1, 3]) {
        const biomes = tiles.map((column, x) => column.map(() => x >= 14 && x < 30 ? 2 : stone))
        const build = prepareRockyCavern({tiles, biomes, seed: 97035})
        const samples = (minX, maxX) => {
            const {positions, surface} = build('MEDIUM', {minX, maxX, minZ: 5, maxZ: 15}, true)
            const values = new Map()
            for (let i = 0; i < positions.length / 3; i++) {
                if (surface[i * 4 + 2] !== 0) continue
                const x = positions[i * 3]
                if (!values.has(x)) values.set(x, [])
                values.get(x).push(surface[i * 4 + 1])
            }
            return values
        }
        const left = samples(8, 32), right = samples(32, 38)
        assert.deepEqual(left.get(31.5), right.get(31.5))
        assert.equal(Math.max(...left.get(10)), 0, 'wall separates the dry corridor')
        assert.equal(Math.max(...left.get(29)), 0, 'ice keeps its own surface')
        for (const x of [30, 31, 32]) {
            const wet = left.get(x) ?? right.get(x)
            assert.ok(wet.filter(v => v > 1.2).length > wet.length / 2)
        }
        assert.ok(Math.max(...right.get(33)) > Math.max(...right.get(34)))
        assert.ok(Math.max(...right.get(34)) > 0)
        assert.equal(Math.max(...right.get(35)), 0)
    }
})

test('cavern randomization preserves the baseline at 5 and controls all five generated features', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const surface = loadCavernSurface(chunks, decoration)
    const {prepareCavernChunks} = load('cavernChunkBaker', {
        './rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration,
    })
    const {DEFAULT_CAVERN_RANDOMIZATION: defaults} = load('../../server/darkenlight_server/src/world/cavernRandomization')
    const layout = {seed: 97035, tiles: Array.from({length: 64}, (_, x) => Array.from({length: 32}, (_, z) => {
        if (z < 4 || x < 3 || x >= 61) return 'VOID'
        if (z > 20 && z < 30) return 'DEPTHS'
        return 2
    }))}
    const withLevels = (world, areas = []) => prepareCavernChunks({...layout, randomization: {
        config: {world, areas, key: ''}, originX: 64, originZ: 32,
    }})
    const left = bake => bake('MEDIUM', {x: 0, z: 0})
    const baseline = left(prepareCavernChunks(layout))
    assert.deepEqual(left(withLevels(defaults)), baseline)
    const measure = (key, value) => left(withLevels({...defaults, [key]: value}))
    const floorVariation = chunk => {
        const samples = Array.from({length: 16}, (_, i) => chunks.sampleCavernGrid(chunk.grid, i + 8, 12))
        return Math.max(...samples) - Math.min(...samples)
    }
    assert.ok(floorVariation(measure('roughness', 10)) > floorVariation(measure('roughness', 1)))
    const damp = chunk => chunk.rock.surface.reduce((count, value, i) => count + Number(i % 4 === 1 && value > 0.3), 0)
    const dry = measure('moisture', 1), wet = measure('moisture', 10)
    assert.ok(damp(wet) > damp(dry))
    assert.deepEqual(wet.grid, dry.grid)
    const wallRunoff = [], floorRunoff = []
    for (let i = 0; i < wet.rock.positions.length / 3; i++) {
        const [x, y, z] = wet.rock.positions.subarray(i * 3, i * 3 + 3)
        if (x < 6 || z > 12 || wet.rock.surface[i * 4 + 2] !== 0 || wet.rock.surface[i * 4 + 1] <= 1) continue
        assert.ok(z < 6.5, 'runoff stays near the wall')
        if (y > 2.4) wallRunoff.push([x, z])
        if (z >= 4.25 && y < 2.2 && chunks.sampleCavernGrid(wet.grid, x, z, true) !== undefined) floorRunoff.push([x, z])
    }
    assert.ok(floorRunoff.length > 0, 'moisture reaches the walkable floor')
    assert.ok(floorRunoff.some(([x, z]) => wallRunoff.some(([wx, wz]) => Math.hypot(x - wx, z - wz) < 1.8)),
        'floor moisture meets a wet patch on the adjacent wall')
    const countMist = chunk => chunk.decorations.mist.reduce((count, value, i) =>
        count + Number(i % decoration.CAVERN_MIST_RECIPE_SIZE === 4 && value >= 0), 0)
    const countWebs = level => baseline.decorations.mist.reduce((count, value, i) =>
        count + Number(i % decoration.CAVERN_MIST_RECIPE_SIZE === 4 && value < 0 && decoration.cavernWebMinimumLevel(value) <= level), 0)
    assert.ok(countWebs(10) > countWebs(1))
    assert.ok(countWebs(7) > countWebs(5))
    assert.deepEqual(measure('webs', 7), baseline)
    assert.ok(countMist(measure('mist', 10)) > countMist(measure('mist', 1)))
    const broadMistCells = new Set()
    for (let i = 0; i < baseline.decorations.mist.length; i += decoration.CAVERN_MIST_RECIPE_SIZE) {
        const [x, , z, , profile] = baseline.decorations.mist.subarray(i, i + decoration.CAVERN_MIST_RECIPE_SIZE)
        if (profile < decoration.CAVERN_MIST_BROAD_PROFILE) continue
        const cell = `${Math.floor(x / 8)}:${Math.floor(z / 8)}`
        assert.ok(!broadMistCells.has(cell))
        broadMistCells.add(cell)
    }
    assert.ok(broadMistCells.size > 0 && broadMistCells.size < countMist(baseline))
    assert.ok(measure('debris', 10).decorations.rocks.length > measure('debris', 1).decorations.rocks.length)

    const adjusted = withLevels(defaults, [{points: [92, 40, 100, 40, 100, 50, 92, 50], levels: {...defaults, roughness: 10}}])
    const modified = left(adjusted)
    const right = adjusted('MEDIUM', {x: 32, z: 0})
    assert.deepEqual(edge(modified, 31.5), edge(right, 31.5))
    assert.equal(chunks.sampleCavernGrid(modified.grid, 12, 12), chunks.sampleCavernGrid(baseline.grid, 12, 12))
    assert.notEqual(chunks.sampleCavernGrid(modified.grid, 30, 12), chunks.sampleCavernGrid(baseline.grid, 30, 12))
})

test('area web intensity follows the innermost override without changing the terrain key', () => {
    const randomization = load('../../server/darkenlight_server/src/world/cavernRandomization')
    const {cavernRandomizationConfig, cavernWebLevelAt, prepareCavernRandomization} = load('cavernRandomization', {
        '../../../../../server/darkenlight_server/src/world/cavernRandomization': randomization,
        '../../../../../server/darkenlight_server/src/world/worldAreas': load('../../server/darkenlight_server/src/world/worldAreas'),
    })
    const {DEFAULT_CAVERN_RANDOMIZATION: defaults} = randomization
    const parent = {id: 1, points: [10, 10, 20, 10, 20, 20, 10, 20], cavernRandomization: {...defaults, moisture: 8, webs: 7}}
    const child = {id: 2, parentId: 1, points: [12, 12, 18, 12, 18, 18, 12, 18], cavernRandomization: {...defaults, webs: 4}}
    const config = cavernRandomizationConfig({...defaults, webs: 6}, [parent, child])
    const updated = cavernRandomizationConfig({...defaults, webs: 7}, [parent, {...child, cavernRandomization: {...defaults, webs: 7}}])
    assert.equal(updated.surfaceKey, config.surfaceKey)
    assert.notEqual(updated.key, config.key)
    for (const [x, z, level] of [[4, 4, 6], [11, 11, 7], [14, 14, 4]]) {
        assert.equal(cavernWebLevelAt(config, x, z), level)
        assert.equal(prepareCavernRandomization(config, 32, 32, 4, 4, 2).at(x - 4, z - 4).webs, level)
    }
    assert.notEqual(cavernRandomizationConfig(defaults, [parent]).surfaceKey, config.surfaceKey)
    assert.equal(cavernRandomizationConfig(defaults, [child]).surfaceKey, undefined)
})

test('spider nests keep all existing webs as intensity increases, even on wet rock', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const surface = loadCavernSurface(chunks, decoration)
    const {prepareCavernChunks} = load('cavernChunkBaker', {
        './rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration,
    })
    const {DEFAULT_CAVERN_RANDOMIZATION: defaults} = load('../../server/darkenlight_server/src/world/cavernRandomization')
    const spawn = {x: 15, z: 15, count: 2, range: 3}
    const tiles = Array.from({length: 32}, (_, x) => Array.from({length: 32}, (_, z) =>
        x >= 8 && x <= 22 && z >= 8 && z <= 22 ? 5 : 'VOID'))
    const layout = {tiles, seed: 97035, spiderSpawns: [spawn]}
    const measure = levels => {
        const level = levels?.webs ?? 5
        const randomization = levels && {config: {world: levels, areas: [], key: ''}, originX: 0, originZ: 0}
        const chunk = prepareCavernChunks({...layout, randomization})('MEDIUM', {x: 0, z: 0})
        const nest = new Map()
        for (let i = 0; i < chunk.decorations.mist.length; i += decoration.CAVERN_MIST_RECIPE_SIZE) {
            const [x, , z, scale, recipe] = chunk.decorations.mist.slice(i, i + decoration.CAVERN_MIST_RECIPE_SIZE)
            if (recipe < 0 && decoration.cavernWebMinimumLevel(recipe) <= level && Math.hypot(x - spawn.x, z - spawn.z) < 9) {
                nest.set(`${x}:${z}`, scale)
            }
        }
        return nest
    }
    const defaultsInNest = measure(defaults)
    assert.deepEqual(defaultsInNest, measure())
    assert.ok(defaultsInNest.size >= 4 && defaultsInNest.size <= 8)
    assert.deepEqual(measure({...defaults, moisture: 10}), defaultsInNest)
    const slightlyReduced = measure({...defaults, moisture: 10, webs: 4})
    const nestSites = [...defaultsInNest].filter(([, size]) => size >= 0.68 && size <= 0.82)
    assert.equal(nestSites.length, 5)
    for (const [site, size] of nestSites) assert.equal(slightlyReduced.get(site), size)
    assert.ok(slightlyReduced.size >= defaultsInNest.size * 0.75)
    const sparse = measure({...defaults, moisture: 10, webs: 1})
    assert.ok(sparse.size > 0 && sparse.size < defaultsInNest.size)
    let previous = sparse
    for (let level = 2; level <= 10; level++) {
        const next = measure({...defaults, moisture: 10, webs: level})
        for (const [site, size] of previous) assert.equal(next.get(site), size, `Web ${site} disappeared at ${level}`)
        if (level === 7) assert.equal(next.size, defaultsInNest.size + 4)
        previous = next
    }
    assert.equal(previous.size, defaultsInNest.size + 7)
})

test('Dark Cavern adds sharper pit and terrace breaks while keeping gradual ramps walkable', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const biomes = load('cavernBiomes', {'./cavernDecoration': decoration})
    const tiles = Array.from({length: 28}, (_, x) => Array.from({length: 24}, (_, z) => {
        if (x >= 5 && x <= 10 && z >= 6 && z <= 11) return 'DEPTHS'
        if (x < 17) return 0
        return z >= 16 && x < 20 ? 1 : 2
    }))
    const layout = {tiles, seed: 97035, biomes: tiles.map(column => column.map(() => 1))}
    const build = profiles => load('rockyCavernSurface', {
        './cavernChunks': chunks, './cavernDecoration': decoration, './cavernBiomes': profiles,
        './cavernWaterLayout': waterLayout,
        '../../../../../server/darkenlight_server/src/world/cavernTerrain': terrainDefinitions,
    }).buildRockyCavern(layout, 'HIGH')
    const original = build({...biomes, cavernBiomes: biomes.cavernBiomes.map(biome => ({...biome, dropRuggedness: 0}))})
    const fractured = build(biomes)
    const curvature = ({heightAt}, minX, maxX, minZ, maxZ) => {
        let total = 0
        for (let x = minX; x <= maxX; x += 0.18) for (let z = minZ; z <= maxZ; z += 0.18) {
            const y = heightAt(x, z)
            total += Math.abs(heightAt(x - 0.14, z) - 2 * y + heightAt(x + 0.14, z))
                + Math.abs(heightAt(x, z - 0.14) - 2 * y + heightAt(x, z + 0.14))
        }
        return total
    }
    for (const bounds of [[4, 6.1, 6, 10.75], [15.7, 17.65, 2.1, 11.8]]) {
        assert.ok(curvature(fractured, ...bounds) > curvature(original, ...bounds) * 1.2)
    }
    for (let x = 14; x <= 23; x++) {
        const height = fractured.walkHeightAt(x, 21)
        assert.ok(Number.isFinite(height))
        assert.equal(height, original.walkHeightAt(x, 21))
    }
    assert.equal(fractured.walkHeightAt(8, 8), undefined)
})

test('GM cavern walls and depths follow the nearby floor across chunks', () => {
    const {createCavernEditHeightField, buildCavernEditBlockChunk} = load('cavernEditBlocks', {
        '@game/world/cavernTerrain': terrainDefinitions,
    })
    const wall = {type: 0, height: 0}, depths = {type: 52, height: 31}
    const low = {type: 51, height: 2}, high = {type: 51, height: 5}
    const pitRow = terrainDefinitions.cavernTerrainRows.map(row => ({type: row.depths.id, height: 23}))
    const map = [[wall, wall, wall], [low, low, wall], [wall, high, wall], [high, depths, wall], pitRow]
    const heightAt = createCavernEditHeightField(map)
    assert.equal(heightAt(0, 0), 3, 'outer wall follows the low floor')
    assert.equal(heightAt(2, 0), 6, 'wall beside two floor levels follows the higher floor')
    assert.equal(heightAt(3, 2), 6, 'depths does not lower a nearby wall')
    assert.equal(heightAt(3, 1), 4, 'depths sits one level under the nearby floor')
    assert.deepEqual(pitRow.map((_, z) => heightAt(4, z)), pitRow.map(() => 4), 'all cavern types follow the floor beyond the rim')
    assert.equal(createCavernEditHeightField([[depths]])(0, 0), terrainDefinitions.CAVERN_DEFAULT_HEIGHT - 1,
        'a pit without a floor uses the default indoor level as its rim')

    const {transforms, colors} = buildCavernEditBlockChunk(map, {minX: 2, minZ: 0, maxX: 3, maxZ: 3}, heightAt)
    const instances = []
    for (let i = 0; i < transforms.length; i += 16) {
        const height = transforms[i + 5], y = transforms[i + 13]
        instances.push({z: transforms[i + 14], width: transforms[i], bottom: y - height / 2, top: y + height / 2,
            red: colors[i / 4]})
    }
    const cap = instances.find(block => block.z === 0 && block.width < 1)
    const side = instances.find(block => block.z === 0 && block.width === 1)
    assertWithin([cap.bottom, cap.top, side.bottom, side.top], [5, 6, 2, 5.945], 0.00001)
    assert.ok(side.red < cap.red, 'the connecting wall is darker than its tile')

    const pitChunk = buildCavernEditBlockChunk(map, {minX: 3, minZ: 1, maxX: 4, maxZ: 2}, heightAt)
    assertWithin([pitChunk.transforms[13] + pitChunk.transforms[5] / 2], [4], 0.00001)
})

test('cavern pools share the lowest shore level across chunks and have nonwalkable submerged beds', () => {
    const {CAVERN_WATER} = terrainDefinitions
    const tiles = Array.from({length: 40}, (_, x) => Array.from({length: 16}, (_, z) => {
        if (x >= 29 && x <= 34 && z >= 5 && z <= 9) return 'WATER'
        if (x === 19 && z === 7) return 'WATER'
        if (x === 35 && z === 6) return 'DEPTHS'
        return x === 28 && z === 4 ? 1 : x < 25 ? 8 : 10
    }))
    const {levelAt, rectangles, surfaceLevelAt} = waterLayout.getCavernWaterLayout(tiles.length, tiles[0].length, (x, z) => tiles[x]?.[z])
    assert.equal(levelAt(29, 5), 0.5, 'the low corner tile counts as shore')
    assert.equal(levelAt(34, 9), 0.5, 'the water level extends across a chunk boundary')
    assert.equal(levelAt(19, 7), 7.5, 'a separate pool has a separate level')
    assert.equal(levelAt(35, 6), undefined)
    assert.ok(rectangles.every(r => r.maxX <= 34.5 || r.minX >= 35.5 || r.maxZ <= 5.5 || r.minZ >= 6.5),
        'the surface fringe never covers adjacent depths')
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const cave = loadCavernSurface(chunks, decoration).buildRockyCavern({tiles, seed: 56}, 'HIGH')
    assert.ok(cave.heightAt(32, 7) < 0.5, 'the bed falls below the water even below a higher shore')
    assert.equal(cave.walkHeightAt(32, 7), undefined)
    const water = waterLayout.buildCavernWaterGeometry(cave, surfaceLevelAt)
    assert.ok(water.depths.some(depth => depth < 0) && water.depths.some(depth => depth > 0),
        'the water mesh carries signed depths across the shoreline')
    assert.ok(water.positions.some((value, i) => i % 3 === 1 && value === 0.5))
    assert.ok(cave.surface.some((damp, i) => {
        const vertex = (i - 1) / 4
        const height = cave.positions[vertex * 3 + 1]
        return i % 4 === 1 && damp > 1 && height > 0.5 && height < 1
            && cave.positions[vertex * 3] > 28
    }), 'the rock just above the waterline receives extra dampness')

    const {createCavernEditHeightField} = load('cavernEditBlocks', {'@game/world/cavernTerrain': terrainDefinitions})
    const edit = createCavernEditHeightField(tiles.map(column => column.map(tile => ({
        type: tile === 'WATER' ? CAVERN_WATER : tile === 'DEPTHS' ? 52 : 3,
        height: typeof tile === 'number' ? tile : 16,
    }))), levelAt)
    assert.equal(edit(32, 7), 0.5, 'the GM block preview shows the same derived level')
})

test('low lake mist follows patches of ice shore and stays above the water', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const {prepareCavernChunks} = load('cavernChunkBaker', {
        './rockyCavernSurface': loadCavernSurface(chunks, decoration),
        './cavernChunks': chunks, './cavernDecoration': decoration,
    })
    const tiles = Array.from({length: 32}, (_, x) => Array.from({length: 32}, (_, z) =>
        x >= 5 && x <= 26 && z >= 5 && z <= 26 ? 'WATER' : 10))
    // Water itself has no ice biome. Only the western half of the shore is frozen.
    const biomes = tiles.map((col, x) => col.map(tile => tile !== 'WATER' && x < 16 ? 2 : 1))
    const bake = prepareCavernChunks({tiles, biomes, seed: 97035})
    const plain = prepareCavernChunks({tiles, seed: 97035})
    const waterSites = ({decorations: {mist}}) => {
        const sites = new Map()
        for (let i = 0; i < mist.length; i += decoration.CAVERN_MIST_RECIPE_SIZE) {
            const [x, y, z, , profile] = mist.subarray(i, i + decoration.CAVERN_MIST_RECIPE_SIZE)
            if (profile > 0 && tiles[x]?.[z] === 'WATER') sites.set(`${x}:${z}`, {x, y, z, profile})
        }
        return sites
    }
    for (const detail of ['LOW', 'MEDIUM', 'HIGH']) {
        const ambient = waterSites(plain(detail, {x: 0, z: 0}))
        let sites = 0
        for (const [key, {x, y, z, profile}] of waterSites(bake(detail, {x: 0, z: 0}))) {
            if (ambient.has(key)) continue
            assert.ok(x < 16 && (x === 5 || z === 5 || z === 26))
            assert.ok(y > 9.5 && y <= 10.1)
            assert.equal(profile, decoration.CAVERN_MIST_BROAD_PROFILE + (detail === 'LOW' ? 1 : 2))
            sites++
        }
        assert.ok(sites > 8 && sites < 42, `${detail} has ${sites} mist sites on 42 frozen shore tiles`)
    }
})

test('water meets a sculpted wall without exposed underwater edges along the shore', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const surface = loadCavernSurface(chunks, decoration)
    const tiles = Array.from({length: 24}, (_, x) => Array.from({length: 24}, (_, z) => {
        if (x < 7) return 'VOID'
        if (x < 18 && z >= 4 && z < 20) return 'WATER'
        return 11
    }))
    const {surfaceLevelAt} = waterLayout.getCavernWaterLayout(24, 24, (x, z) => tiles[x]?.[z])
    const lake = surface.buildRockyCavern({tiles, seed: 56}, 'HIGH')
    const {indices, depths} = waterLayout.buildCavernWaterGeometry(lake, surfaceLevelAt)
    const edges = new Set()
    for (let i = 0; i < indices.length; i += 3) {
        for (let j = 0; j < 3; j++) {
            const a = indices[i + j], b = indices[i + (j + 1) % 3]
            if (depths[a] <= 0 && depths[b] <= 0) continue
            // An edge touching submerged ground must have water on both sides.
            if (!edges.delete(`${b}:${a}`)) edges.add(`${a}:${b}`)
        }
    }
    assert.ok(indices.length > 0)
    assert.equal(edges.size, 0)
})

test('wide cavern lakes retain a continuous surface far from shore across a chunk seam', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const {prepareCavernChunks} = load('cavernChunkBaker', {
        './rockyCavernSurface': loadCavernSurface(chunks, decoration),
        './cavernChunks': chunks, './cavernDecoration': decoration,
    })
    const tiles = Array.from({length: 48}, (_, x) => Array.from({length: 22}, (_, z) => {
        if (z >= 3 && z < 19 && x >= 24 && x < 40) return 'WATER'
        return 12
    }))
    const {surfaceLevelAt} = waterLayout.getCavernWaterLayout(48, 22, (x, z) => tiles[x]?.[z])
    const bake = prepareCavernChunks({tiles, seed: 56})
    for (const x of [0, 32]) {
        const {rock} = bake('HIGH', {x, z: 0})
        const {positions, indices, depths} = waterLayout.buildCavernWaterGeometry(rock, surfaceLevelAt)
        let area = 0
        for (let i = 0; i < indices.length; i += 3) {
            const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
            const cx = (positions[a] + positions[b] + positions[c]) / 3
            const cz = (positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3
            if (Math.abs(cx - 31.5) > 4 || Math.abs(cz - 10.5) > 4) continue
            assert.ok(depths[a / 3] > 0 && depths[b / 3] > 0 && depths[c / 3] > 0)
            area += Math.abs((positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2])
                - (positions[c] - positions[a]) * (positions[b + 2] - positions[a + 2])) / 2
        }
        assert.ok(Math.abs(area - 4 * 8) < 0.001, `submerged area on chunk ${x} was ${area}`)
    }
})

test('baked cavern chunks share terrain heights, collision and lighting normals across their border', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': load('cavernChunks')})
    const surface = loadCavernSurface(chunks, decoration)
    const messages = [], tasks = []
    const worker = {self: {postMessage: message => messages.push(message)}, setTimeout: callback => tasks.push(callback)}
    const baker = load('cavernChunkBaker', {'./rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration})
    load('cavernBake.worker', {'./cavernChunkBaker': baker, './cavernChunks': chunks}, worker)
    const tiles = Array.from({length: 64}, (_, x) => Array.from({length: 12}, (_, z) => {
        if (x >= 31 && x <= 33 && z >= 8) return 'DEPTHS'
        return x < 32 ? 2 : 3
    }))
    const biomes = tiles.map((column, x) => column.map((_, z) => x + Math.sin(z * 0.41) > 31.5 ? 2 : 1))
    worker.self.onmessage({data: {type: 'bake', layout: {tiles, biomes, seed: 183}, x: 30, z: 4, detail: 'HIGH'}})
    while (tasks.length) tasks.shift()()
    assert.equal(messages.at(-1).type, 'complete')
    const baked = messages.filter(message => message.type === 'chunk').map(message => message.chunk)
    const left = baked.find(chunk => chunk.x === 0 && chunk.z === 0)
    const right = baked.find(chunk => chunk.x === 32 && chunk.z === 0)
    assert.ok(left && right)

    const leftEdge = edge(left, 31.5), rightEdge = edge(right, 31.5)
    assert.ok(leftEdge.size > 20)
    assert.ok([...leftEdge.values()].some(vertex => vertex[4] > 12 && vertex[5] > 12), 'blend weights cross the seam')
    assert.equal(leftEdge.size, rightEdge.size)
    for (const [z, vertex] of leftEdge) assert.deepEqual(rightEdge.get(z), vertex)
    for (const z of [1, 2, 3, 4, 5]) {
        assert.equal(chunks.sampleCavernGrid(left.grid, 31.5, z, true), chunks.sampleCavernGrid(right.grid, 31.5, z, true))
    }
    assert.ok(chunks.sampleCavernGrid(right.grid, 34, 4, true) - chunks.sampleCavernGrid(left.grid, 29, 4, true) > 0.8)
    assert.equal(chunks.sampleCavernGrid(right.grid, 32, 9, true), undefined)
})

test('cavern walls occlude low views from outside without adding walls along chunk seams', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': load('cavernChunks')})
    const surface = loadCavernSurface(chunks, decoration)
    const baker = load('cavernChunkBaker', {'./rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration})
    const tiles = Array.from({length: 64}, () => Array(14).fill(0))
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
        const outer = bake(detail, {x: -32, z: 0}).rock
        const left = bake(detail, {x: 0, z: 0}).rock
        const right = bake(detail, {x: 32, z: 0}).rock
        for (const z of [2.41, 5.79, 10.37]) {
            assert.ok(firstFaceAt(outer, 1, z) < -2, `${detail}: the camera sees through the exterior wall`)
        }
        for (const rock of [left, right]) {
            for (let i = 0; i < rock.positions.length; i += 3) {
                const [x, y, z] = rock.positions.subarray(i, i + 3)
                assert.ok(x !== 31.5 || z < 1 || z > 10 || y > -5, `${detail}: a wall crosses the room at the chunk seam`)
            }
        }
    }
})

test('non-blocking cavern spires stay within wall tiles even when leaning', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const {prepareRockyCavern} = loadCavernSurface(chunks, decoration)
    const tiles = Array.from({length: 16}, (_, x) => Array.from({length: 16}, (_, z) =>
        x < 3 || x > 12 || z < 3 || z > 12 ? 'VOID' : 0))
    const build = prepareRockyCavern({tiles, seed: 15})
    for (const detail of ['LOW', 'MEDIUM', 'HIGH']) {
        // Baking separates floor rubble into a recipe, leaving only spires as loose rocks in the terrain mesh.
        const {positions, surface} = build(detail, {minX: 0, maxX: 16, minZ: 0, maxZ: 16}, true)
        let vertices = 0
        for (let i = 0; i < positions.length / 3; i++) {
            if (surface[i * 4 + 2] !== 1) continue
            const x = Math.round(positions[i * 3]), z = Math.round(positions[i * 3 + 2])
            assert.equal(tiles[x][z], 'VOID', `${detail}: spire reaches floor at ${x},${z}`)
            vertices++
        }
        assert.ok(vertices > 0, `${detail}: wall spires are still present`)
    }
})

test('cavern walls on the camera side are lower in narrow passages and detached pillars stay tall', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': load('cavernChunks')})
    const {buildRockyCavern} = loadCavernSurface(chunks, decoration)
    const build = corridorEnd => {
        const tiles = Array.from({length: 42}, (_, x) => Array.from({length: 28}, (_, z) => {
            if (x >= 8 && x <= 26) {
                if (z >= 6 && z <= 10) return 'VOID'
                if (z > corridorEnd) return 'VOID'
            }
            if (x === 34 && z === 13) return 'VOID'
            return 0
        }))
        return buildRockyCavern({tiles, seed: 183}, 'LOW')
    }
    const narrow = build(13), wide = build(21)
    const averageHeight = (cavern, z) => {
        let total = 0
        for (let x = 12; x < 23; x++) total += cavern.heightAt(x, z)
        return total / 11
    }
    assert.ok(averageHeight(narrow, 9) < averageHeight(wide, 9) - 0.9, 'the near side of the wall lowers in the narrow corridor')
    assert.ok(averageHeight(narrow, 7) > averageHeight(wide, 7) * 0.9, 'the far side retains most of its height')
    assert.ok(averageHeight(narrow, 7) > averageHeight(narrow, 9) + 0.9, 'the far side retains its high silhouette')
    const pillarHeight = ({positions}) => {
        let height = 0
        for (let i = 0; i < positions.length; i += 3) {
            if (Math.hypot(positions[i] - 34, positions[i + 2] - 13) < 0.75) height = Math.max(height, positions[i + 1])
        }
        return height
    }
    assert.ok(pillarHeight(narrow) > 2, 'the detached pillar remains above the floor')
    assert.equal(pillarHeight(narrow), pillarHeight(wide))
    for (let x = 12; x < 23; x++) {
        const y = narrow.walkHeightAt(x, 12)
        assert.ok(Number.isFinite(y))
        assert.equal(y, wide.walkHeightAt(x, 12))
    }
})

test('cavern batches draw only visible ranges and merge adjacent quadrants without uploading indices', async () => {
    const babylon = await import('@babylonjs/core')
    const chunks = load('cavernChunks')
    const {Mesh, NullEngine, Plane, Scene, VertexData} = babylon
    const {CavernDrawBatch} = load('cavernDrawBatch', {
        '@babylonjs/core': babylon, './cavernChunks': chunks,
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {invalidate() {}}},
    })
    const engine = new NullEngine()
    try {
        const mesh = new Mesh('cave', new Scene(engine))
        const positions = [[4, 4], [4, 20], [20, 4], [20, 20]].flatMap(([x, z]) => [x, 0, z, x + 1, 0, z, x, 1, z])
        const indices = [0, 1, 2, ...Array.from({length: 27000}, (_, i) => 3 + i % 3), 6, 7, 8, 9, 10, 11]
        const rock = chunks.prepareCavernFaces(positions, indices, 0, 0)
        const vertices = new VertexData()
        vertices.positions = rock.positions
        vertices.indices = rock.indices
        vertices.applyToMesh(mesh)
        const batch = new CavernDrawBatch(mesh, rock.ranges)
        mesh.updateIndices = () => assert.fail('Culling should keep the existing index buffer')
        const drawRanges = () => mesh.subMeshes.map(({indexStart, indexCount}) => [indexStart, indexCount])
        const planes = (x, z) => [new Plane(-1, 0, 0, x), new Plane(0, 0, -1, z),
            new Plane(1, 0, 0, 1), new Plane(0, 0, 1, 1), new Plane(0, 1, 0, 1), new Plane(0, -1, 0, 5)]
        batch.update(planes(32, 32))
        assert.deepEqual(drawRanges(), [[0, 27009]])
        batch.update(planes(12, 32))
        assert.deepEqual(drawRanges(), [[0, 27003]])
        batch.update(planes(32, 12))
        assert.deepEqual(drawRanges(), [[0, 3], [27003, 3]])
        batch.update(planes(2, 32))
        assert.deepEqual(drawRanges(), [])
        batch.update(planes(32, 32))
        assert.deepEqual(drawRanges(), [[0, 27009]])
    } finally { engine.dispose() }
})

test('cavern shadows simplify floors, retain wall relief and select patches separately for each light', async () => {
    const core = await import('@babylonjs/core')
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks})
    const deps = {'./cavernChunks': chunks, './cavernDecoration': decoration}
    const {prepareCavernChunks} = load('cavernChunkBaker', {...deps, './rockyCavernSurface': loadCavernSurface(chunks, decoration)})
    const regions = load('cavernRegionData', deps)
    const {CavernDrawBatch} = load('cavernDrawBatch', {
        ...deps, '@babylonjs/core': core, './cavernShadow': load('cavernShadow', deps),
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {invalidate() { assert.fail('shadow draws changed the camera batch') }}},
    })
    const bake = prepareCavernChunks({seed: 183, tiles: Array.from({length: 32}, () =>
        Array.from({length: 32}, (_, z) => z < 6 ? 'VOID' : 0))})
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    try {
        new core.FreeCamera('camera', core.Vector3.Zero(), scene)
        const origin = new core.TransformNode('origin', scene)
        origin.position.set(64, 0, 96)
        const generator = (x, z, range) => {
            const light = new core.SpotLight('spot', new core.Vector3(x, 3.5, z), core.Vector3.Down(), 2, 3, scene)
            light.parent = origin
            light.range = range
            return new core.ShadowGenerator(64, light)
        }
        const player = generator(8, 9, 15), fire = generator(28, 27, 6)
        for (const detail of ['MEDIUM', 'HIGH']) {
            const source = bake(detail, {x: 0, z: 0})
            const chunk = regions.decodeCavernRegion(regions.encodeCavernRegion(source), '0:0')
            const {rock} = chunk
            const mesh = new core.Mesh('rock', scene)
            mesh.parent = origin
            mesh.setVerticesData('position', rock.positions)
            mesh.setIndices(rock.indices, null, true)
            mesh.freezeWorldMatrix()
            const batch = new CavernDrawBatch(mesh, rock.ranges)
            const caster = batch.createShadowCaster(scene.defaultMaterial, chunk, player, [fire])
            assert.equal(caster.getVertexBuffer('position'), mesh.getVertexBuffer('position'))
            assert.equal(caster.layerMask, 0)
            assert.equal(caster.isPickable, false)
            assert.ok(caster.getTotalIndices() < rock.indices.length / 2)
            const original = caster.getIndices().slice()
            const boundary = indices => {
                // Interior edges cancel in pairs. A crack would add unmatched edges.
                const edges = new Set()
                const edge = (a, b) => {
                    if (!edges.delete(b * mesh.getTotalVertices() + a)) edges.add(a * mesh.getTotalVertices() + b)
                }
                for (let i = 0; i < indices.length; i += 3) {
                    const a = indices[i], b = indices[i + 1], c = indices[i + 2]
                    if (rock.surface[a * 4 + 2] !== 0) continue
                    edge(a, b)
                    edge(b, c)
                    edge(c, a)
                }
                return edges
            }
            assert.deepEqual(boundary(original), boundary(rock.indices))
            mesh.updateIndices(rock.indices.slice().reverse(), 0)
            assert.deepEqual(caster.getIndices(), original, 'reveal cannot reorder the shadow patches')
            const draw = generator => {
                const map = generator.getShadowMap()
                map.renderList = [caster]
                map.onBeforeRenderObservable.notifyObservers(0)
                assert.ok(caster.subMeshes.length <= 3)
                return caster.subMeshes.flatMap(part => [...original.subarray(part.indexStart, part.indexStart + part.indexCount)])
            }
            const near = draw(player), far = draw(fire)
            assert.ok(near.length > far.length && far.length > 0)
            assert.ok(far.every(i => rock.positions[3 * i + 2] > 15))
            assert.deepEqual(draw(player), near)
            const light = player.getLight().getAbsolutePosition()
            const ray = new core.Ray(light, new core.Vector3(0, -0.5, -5.5).normalize(), 10)
            const hit = ray.intersectsMesh(caster)
            assert.ok(hit.hit && hit.distance > 4 && hit.distance < 7, 'the wall still blocks the player light')
            player.removeShadowCaster(caster)
            fire.removeShadowCaster(caster)
            caster.dispose()
            mesh.dispose()
        }
    } finally { scene.dispose(); engine.dispose() }
})

test('cavern reveal blends foreground faces back to front and keeps the background opaque', async () => {
    const babylon = await import('@babylonjs/core')
    const {Mesh, NullEngine, Ray, Scene, Vector3, Vector4, VertexData} = babylon
    const chunks = load('cavernChunks')
    const {CavernRevealChunk} = load('cavernReveal', {'@babylonjs/core': babylon, './cavernChunks': chunks})
    const {CavernDrawBatch} = load('cavernDrawBatch', {
        '@babylonjs/core': babylon, './cavernChunks': chunks,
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
        const rock = chunks.prepareCavernFaces(positions, indices, 0, 0, 4)
        mesh.setIndices(rock.indices, null, true)
        let ready = false
        const chunk = new CavernRevealChunk(mesh, rock, new CavernDrawBatch(mesh, rock.ranges), {isReadyForSubMesh: () => ready})
        const toward = new Ray(new Vector3(0.25, 0.25, -2), new Vector3(0, 0, 1), 3)
        const away = new Ray(new Vector3(0.25, 0.25, 2), new Vector3(0, 0, -1), 3)
        assert.ok(chunk.occludes(toward))
        assert.ok(!chunk.occludes(away), 'the back face is culled')
        toward.length = 1.99
        assert.ok(!chunk.occludes(toward), 'the rock is behind the player')

        const frustum = {intersects: ({min}) => min.x < 3}
        const plane = new Vector4(0, -1, 0.5, -0.1)
        const viewDepth = new Vector3(0, 0, 1)
        assert.equal(chunk.apply([{frustum, plane, viewDepth}]), false)
        assert.equal(mesh.subMeshes.length, 1, 'keep the original draw while the shader compiles')
        ready = true
        const reveal = {frustum, plane, viewDepth}
        assert.equal(chunk.apply([reveal, reveal]), true)
        assert.deepEqual(mesh.subMeshes.map(part => [part.materialIndex, part.indexStart, part.indexCount]), [[0, 0, 9], [1, 9, 6]])
        const revealOrder = mesh.subMeshes[1].getMesh().alphaIndex
        assert.ok(revealOrder > 5 && revealOrder < 8, 'blended rock must write depth after water and before both silk batches')
        assert.deepEqual([...mesh.getIndices()], [3, 4, 5, 6, 7, 8, 12, 13, 14, 9, 10, 11, 0, 1, 2])
        viewDepth.z = -1
        chunk.apply([reveal])
        assert.deepEqual([...mesh.getIndices().slice(9)], [0, 1, 2, 9, 10, 11])
        chunk.apply()
        assert.deepEqual(mesh.subMeshes.map(part => [part.materialIndex, part.indexStart, part.indexCount]), [[0, 0, 15]])
        assert.deepEqual(mesh.getIndices(), indices)
    } finally { engine.dispose() }
})

test('archway cutouts track the target and player independently and start at the arch lip', async () => {
    const core = await import('@babylonjs/core')
    const {Vector3, NullEngine, Scene, FreeCamera, TransformNode, Mesh} = core
    const chunks = load('cavernChunks')
    const deps = {'@babylonjs/core': core, './cavernChunks': chunks}
    const {CavernReveal, CavernRevealChunk} = load('cavernReveal', {
        ...deps, './screenReveal': load('screenReveal', deps), './trees/treeRevealBounds': load('trees/treeRevealBounds', deps),
    })
    const {CavernDrawBatch} = load('cavernDrawBatch', {
        ...deps, '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {invalidate() {}}},
    })
    const {buildCavernArchwayWall} = load('cavernArchwayWall', {'./cavernDecoration': load('cavernDecoration', deps)})
    const engine = new NullEngine()
    try {
        const scene = new Scene(engine)
        const origin = new TransformNode('origin', scene)
        origin.position.set(32, 0, 64)
        const camera = new FreeCamera('camera', new Vector3(32, 11, 56), scene)
        camera.setTarget(new Vector3(32, 1.3, 64))
        camera.getViewMatrix(true)
        const rock = buildCavernArchwayWall({x: 0, z: 0, floor: 0, span: 3, precision: 10, alongX: true, biome: 0,
            wallAt: () => true, surfaceAt: x => Math.abs(x) > 1.65 ? 2.45 : 0})
        rock.ranges = new Float32Array([0, rock.indices.length, ...rock.bounds])
        const mesh = new Mesh('archway', scene)
        mesh.parent = origin
        mesh.setVerticesData('position', rock.positions)
        mesh.setIndices(rock.indices, null, true)
        mesh.computeWorldMatrix(true)
        const chunk = new CavernRevealChunk(mesh, rock, new CavernDrawBatch(mesh, rock.ranges), {isReadyForSubMesh: () => true})
        const arch = new CavernReveal(origin, true)
        arch.setActive(chunk, true)
        const player = new Vector3(32, 0, 62)
        const marker = new Vector3(32.68, 0, 65.35)
        const target = {pos: player, getTargetMarkerPosition: () => marker, getModelHeight: () => 1.75, getBoxSize: () => .6}
        const update = (selected, dt = .4) => {
            arch.nextQuery = 0
            arch.update(camera, player, 1.75, dt, selected)
        }
        update(target)
        assert.equal(arch.player.screen.w, 0)
        assert.ok(arch.target.screen.w > 0)
        assert.equal(mesh.subMeshes.length, 2)
        arch.update(camera, player, 1.75, .016, {...target, getTargetMarkerPosition: undefined})
        assert.equal(arch.target.screen.w, 0, 'switching to an unobstructed target clears the last cutout')
        assert.equal(mesh.subMeshes.length, 1)
        update(target)
        player.z = 64.22
        update(target)
        assert.ok(arch.player.screen.w > 0 && arch.target.screen.w > 0)
        assert.equal(mesh.subMeshes[0].indexCount + mesh.subMeshes[1].indexCount, rock.indices.length)
        const strength = arch.player.screen.w
        update(null, .1)
        assert.ok(arch.target.screen.w > 0 && arch.target.screen.w < strength)
        update(null)
        assert.equal(arch.target.screen.w, 0)
        assert.equal(arch.player.screen.w, strength)
        assert.equal(mesh.subMeshes.length, 2)
        player.z = 62
        update(null)
        assert.equal(mesh.subMeshes.length, 1)
        assert.deepEqual(mesh.getIndices(), rock.indices)
        const mobs = [{...target}, {...target}]
        arch.update(camera, player, 1.75, .4, null, mobs)
        assert.equal(arch.mobs.count, 2)
        assert.equal(mesh.subMeshes.length, 2)
        assert.equal(mesh.subMeshes[0].indexCount + mesh.subMeshes[1].indexCount, rock.indices.length)
        arch.update(camera, player, 1.75, .016, mobs[0], [mobs[1]])
        assert.equal(arch.target.screen.w, strength, 'selecting an attacker preserves the open cutout')
        assert.equal(arch.mobs.count, 1)
        update(null)
        assert.equal(mesh.subMeshes.length, 1, 'losing party aggro restores the archway')
        update(target)
        arch.update(camera, null, 0, .016, target)
        assert.equal(mesh.subMeshes.length, 1, 'a world transition clears both cutouts')
        const terrain = new CavernReveal(origin)
        terrain.setActive(chunk, true)
        player.z = 64.22
        terrain.update(camera, player, 1.75, .4, target)
        assert.equal(terrain.player.screen.w, 0, 'ordinary terrain keeps the original probe tolerance')
        assert.equal(mesh.subMeshes.length, 1)
    } finally { engine.dispose() }
})

test('Limestone keeps Rocky relief and its own material through baking and loose rock recipes', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks, './cavernWebGeometry': load('cavernWebGeometry')})
    const {cavernBiomes, cavernBiomeMask} = load('cavernBiomes', {'./cavernDecoration': decoration})
    const surface = loadCavernSurface(chunks, decoration)
    const baker = load('cavernChunkBaker', {'./rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration})
    const regions = load('cavernRegionData', {'./cavernChunks': chunks, './cavernDecoration': decoration})
    assert.deepEqual(cavernBiomes.map(b => b.name), terrainDefinitions.cavernTerrainRows.map(row => row.name))
    const tiles = Array.from({length: 12}, (_, x) => Array(12).fill(x < 2 ? 'VOID' : 1))
    const bake = biome => baker.prepareCavernChunks({tiles, seed: 183, biomes: tiles.map(col => col.map(() => biome))})('HIGH', {x: 0, z: 0})
    const limestone = bake(3)
    assert.deepEqual(limestone.rock.positions, bake(0).rock.positions)
    const restored = regions.decodeCavernRegion(regions.encodeCavernRegion(limestone), '0:0')
    assert.equal(cavernBiomeMask(restored.rock.biomeWeights), 8)
    const loose = decoration.buildCavernDecorations(restored.decorations, 0, 0, restored.grid)
    assert.equal(cavernBiomeMask(loose.rocks.biomeWeights), 8)

    const dark = bake(1)
    const legacy = dark.rock.biomeWeights.filter((_, i) => i % 3 !== 2)
    const oldRegion = regions.encodeCavernRegion({...dark, rock: {...dark.rock, biomeWeights: legacy}})
    assert.deepEqual(regions.decodeCavernRegion(oldRegion, '0:0').rock.biomeWeights, dark.rock.biomeWeights)
})

test('packed regions preserve seams, walkability and rock geometry at each detail', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': load('cavernChunks')})
    const surface = loadCavernSurface(chunks, decoration)
    const baker = load('cavernChunkBaker', {'./rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration})
    const regions = load('cavernRegionData', {'./cavernChunks': chunks, './cavernDecoration': decoration})
    const {x, z, layout} = chunks.getCavernLayout(80, 55, 2, (x, z) =>
        x < 35 || z < 36 ? 'VOID' : z > 49 ? 'DEPTHS' : x < 63 ? 1 : 2,
        (x, z) => x > 62 && z > 37 ? 2 : 0)
    const index = regions.createCavernIndex(x, z)
    const key = regions.cavernRegionKey(0, 0)
    const bake = baker.prepareCavernChunks(layout)
    assert.deepEqual([x, z], [32, 32])
    assert.equal(chunks.CAVERN_CHUNK_SIZE, 32)
    for (const [i, detail] of regions.CAVERN_DETAILS.entries()) {
        const source = bake(detail, {x: 0, z: 0})
        const encoded = regions.encodeCavernRegion(source)
        const restored = regions.decodeCavernRegion(encoded, key)
        assertWithin(restored.rock.positions, source.rock.positions, 0.00501)
        assert.deepEqual(restored.rock.indices, source.rock.indices)
        assertWithin(restored.rock.normals, source.rock.normals, 0.004)
        assertWithin(restored.rock.surface, source.rock.surface, 0.00501)
        assertWithin(restored.grid.heights, source.grid.heights, 0.00501)
        assert.deepEqual(restored.grid.walkable, source.grid.walkable)
        assert.deepEqual(restored.decorations, source.decorations)
        assert.deepEqual(restored.rock.ranges, source.rock.ranges)
        assert.deepEqual(restored.rock.biomeWeights, source.rock.biomeWeights)
        const left = restored
        const rightKey = regions.cavernRegionKey(32, 0)
        const right = regions.decodeCavernRegion(regions.encodeCavernRegion(bake(detail, {x: 32, z: 0})), rightKey)
        assert.ok(edge(left, 31.5).size > 10)
        assert.deepEqual(edge(left, 31.5), edge(right, 31.5))
        assert.equal(chunks.sampleCavernGrid(left.grid, 31.5, 14, true), chunks.sampleCavernGrid(right.grid, 31.5, 14, true))
        assert.deepEqual(regions.decodeCavernRegion(encoded, key), restored)
        assert.equal(restored.grid.subdivisions, chunks.CAVERN_GAME_SUBDIVISIONS[detail])
        assert.throws(() => regions.decodeCavernRegion(encoded, '24:24'))
        assert.throws(() => regions.decodeCavernRegion(encoded.slice(0, -4), key))
        index.regions[detail][key] = `${String(i).repeat(32)}.dlc`
    }
    const selected = regions.decodeCavernIndex(index, 'MEDIUM')
    assert.deepEqual([...selected.regions], [[key, `${'1'.repeat(32)}.dlc`]])
    const large = bake('HIGH', {x: 0, z: 0})
    large.rock = {
        positions: new Float32Array(65537 * 3),
        indices: new Uint32Array([0, 65536, 1, 1, 65536, 0]),
        ranges: new Float32Array([0, 6, 0, 0, 0, 0, 0, 0]),
        normals: new Float32Array(65537 * 3),
        biomeWeights: new Uint8Array(0),
        surface: new Float32Array(65537 * 4),
    }
    assert.deepEqual(regions.decodeCavernRegion(regions.encodeCavernRegion(large), key).rock.indices, large.rock.indices)
})

test('stone texture origin survives a slide and stays off debris reusing the same instance slot', async () => {
    const babylon = await import('@babylonjs/core')
    const {Vector3, Matrix, NullEngine, Scene, TransformNode} = babylon
    const core = {'@babylonjs/core': babylon}
    const buffers = load('worldInstanceBuffers', core)
    const {StoneObstacle, StoneObstacleBatches} = loadTsWithStubs('src/babylon/world/statics/objects/stoneObstacle.ts', {
        ...core,
        '@game/world/cavernTerrain': terrainDefinitions,
        '@game/world/statics/stoneObstacle': load('../../server/darkenlight_server/src/world/statics/stoneObstacle'),
        '@/babylon/scene/lights': {Lights: {registerSharedLightMesh() {}, unregisterSharedLightMesh() {},
            addShadowCaster() {}, removeShadowCaster() {}}},
        '@/babylon/audio/audioManager': {AudioManager: {playStoneSlideSound() {}}},
        '@/babylon/world/statics/staticsCodebook': {StaticObjectsCodebook: new Map()},
        '../../worldRenderer': load('worldRenderer', {...core, '@/babylon/world/worldInstanceBuffers': buffers}),
        '../../worldInstanceBuffers': buffers,
        '../../cavernDecoration': load('cavernDecoration'),
    }, ['./baseStaticObject'])
    const engine = new NullEngine()
    try {
        const scene = new Scene(engine)
        const batches = new StoneObstacleBatches(new TransformNode('stones', scene))
        const terrain = {sampleSurface: x => 0.02 * x, getRockMaterial: () => null}
        const map = Array.from({length: 10}, () => Array(10).fill({type: terrainDefinitions.CAVERN_FLOOR}))
        const stone = new StoneObstacle(new Vector3(3, 0, 4), {length: 2, orientation: 'X'})
        const render = (object, debrisFirst = false) => {
            batches.clear()
            object.prepare(batches, terrain, map)
            if (debrisFirst) object.prefab.matrices.push(Matrix.Identity())
            object.render()
            batches.flush()
        }
        render(stone)
        const uv = () => [...stone.prefab.mesh.getVertexBuffer('uvc').getData().slice(0, 4)]
        const start = uv()
        assert.deepEqual(start, [4, 4.5, 0, 0])
        stone.moveTo(4, 0, 4, true)
        render(stone)
        for (const time of [0, 240, 480]) {
            stone.updateSlide(time, {emit() {}})
            assert.equal(stone.bodyMatrix.m[12], 3.5 + time / 480)
            assert.deepEqual(uv(), start)
        }
        const restored = new StoneObstacle(stone.position.clone(), {...stone.status, rubbleOrigin: stone.rubbleOrigin})
        render(restored, true)
        assert.deepEqual(uv(), [0, 0, 4, 4.5])
    } finally { engine.dispose() }
})

test('each orb and corner sheet hangs from its highest tip with a second separate rock anchor', () => {
    const {appendCavernWebCluster, cavernWebRandom} = load('cavernWebGeometry')
    const variants = new Set()
    const rock = (x, z) => 2 + Math.max(0, x - 0.3) * 1.8 + 0.12 * Math.sin(z * 4)
    const site = {x: 0, y: 2, z: 0, yaw: 0, scale: 0.65, density: 1.4, salt: 0, fixedScale: true}
    for (let seed = 0; seed < 24; seed++) {
        const variant = Math.floor(cavernWebRandom(seed, site.salt, 45) * 4)
        variants.add(variant)
        const lines = []
        appendCavernWebCluster(lines, rock, {...site, seed, nest: seed % 2 === 0})
        const hubs = new Map()
        const contacts = new Set()
        for (const line of lines) {
            const touches = p => p.y === rock(p.x, p.z)
            const body = line.slice(touches(line[0]) ? 3 : 0, touches(line.at(-1)) ? -3 : undefined)
            // Spokes share their hub, including the fan whose apex extends to rock.
            const hub = body[0]
            const key = [hub.x, hub.y, hub.z].join(',')
            if (!hubs.has(key)) hubs.set(key, {count: 0, anchors: [], highest: -Infinity})
            const group = hubs.get(key)
            // Count the spokes without their rock extensions or the long drapes between webs.
            if (body.length === 4 || body.length === 6) {
                group.count++
                group.highest = Math.max(group.highest, body[0].y, body.at(-1).y)
            }
            for (const [i, p] of line.entries()) {
                if (touches(p)) {
                    assert.ok(i === 0 || i === line.length - 1)
                    const contact = [p.x, p.y, p.z].join(',')
                    assert.ok(!contacts.has(contact), 'only one strand should run to each rock contact')
                    contacts.add(contact)
                    group.anchors.push({rock: p, tip: i === 0 ? body[0] : body.at(-1)})
                } else {
                    assert.ok(p.y >= rock(p.x, p.z) + 0.029)
                }
            }
        }
        const webs = [...hubs.values()].filter(group => group.count >= 5)
        assert.equal(webs.length, variant === 3 ? 3 : 2)
        for (const {anchors, highest} of webs) {
            for (const {rock, tip} of anchors) {
                assert.ok(Math.hypot(rock.x - tip.x, rock.y - tip.y, rock.z - tip.z) <= 1.4)
            }
            const upper = anchors.find(a => a.tip.y === highest && a.rock.y > highest + 0.05)
            assert.ok(upper, `Missing upward support at seed ${seed}`)
            assert.ok(anchors.some(a => Math.hypot(a.rock.x - upper.rock.x, a.rock.z - upper.rock.z) > 0.2))
        }
    }
    assert.equal(variants.size, 4)
    const clipped = []
    const withinNest = p => p.y < 3.2 && Math.hypot(p.x, p.z) <= 1.24
    appendCavernWebCluster(clipped, rock, {...site, seed: 1, nest: true, withinNest})
    assert.ok(clipped.length > 0)
    for (const line of clipped) {
        if (line.every(withinNest)) continue
        // Only a support running up to the wall may leave the nest.
        const end = withinNest(line[0]) ? line.at(-1) : line[0]
        assert.equal(end.y, rock(end.x, end.z))
        assert.ok(end.y > line[Math.floor(line.length / 2)].y)
    }
    const contacts = clipped.flat().filter(p => p.y === rock(p.x, p.z))
    assert.ok(contacts.length >= 2)

    // At a chunk boundary a single tiny patch of known terrain cannot support a web.
    const unsupported = []
    const patch = (x, z) => Math.hypot(x - contacts[0].x, z - contacts[0].z) < 0.05 ? rock(x, z) : undefined
    appendCavernWebCluster(unsupported, patch, {...site, seed: 1, nest: true})
    assert.equal(unsupported.length, 0)
    appendCavernWebCluster(unsupported, () => 2, {...site, seed: 1})
    assert.equal(unsupported.length, 0, 'floor contacts alone cannot support the upper edge')
})

test('ordinary and nest silk stay against the rock from the lowest thread up, including inside corners', () => {
    const {appendCavernWebCluster} = load('cavernWebGeometry')
    for (const nest of [false, true]) for (const corner of [false, true]) {
        const rock = (x, z) => 2 + 1.8 * Math.max(0, x - 0.5, corner ? z - 0.5 : 0)
        const yaw = corner ? Math.PI / 4 : 0
        for (let seed = 0; seed < 24; seed++) {
            const lines = []
            appendCavernWebCluster(lines, rock, {x: 0, y: 2, z: 0, yaw, scale: 0.82,
                density: 1.55, seed, salt: 0, fixedScale: true, nest})
            assert.ok(lines.length > 10)
            for (const line of lines) for (let i = 1; i < line.length; i++) {
                const a = line[i - 1], b = line[i]
                for (const t of [0, 0.25, 0.5, 0.75, 1]) {
                    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t
                    const y = a.y + (b.y - a.y) * t
                    assert.ok(rock(x, z) > 2, 'silk extends over the corridor floor')
                    assert.ok(rock(x + 0.3 * Math.cos(yaw), z + 0.3 * Math.sin(yaw)) >= y - 0.05)
                }
            }
        }
    }
})

test('baked web strands leave the walkable path clear at bends and narrow passages', () => {
    const chunks = load('cavernChunks')
    const decoration = load('cavernDecoration', {'./cavernChunks': chunks, './cavernWebGeometry': load('cavernWebGeometry')})
    const surface = loadCavernSurface(chunks, decoration)
    const {prepareCavernChunks} = load('cavernChunkBaker', {
        './rockyCavernSurface': surface, './cavernChunks': chunks, './cavernDecoration': decoration,
    })
    const tiles = Array.from({length: 32}, (_, x) => Array.from({length: 32}, (_, z) =>
        x >= 6 && x <= 25 && z >= 5 && z <= 27 && (x < 12 || x > 18 || Math.abs(z - 16) <= 1) ? 5 : 'VOID'))
    const spiderSpawns = [{x: 9, z: 8}, {x: 22, z: 20}, {x: 15, z: 16}].map(s => ({...s, count: 2, range: 3}))
    const bake = prepareCavernChunks({tiles, seed: 97035, spiderSpawns})
    for (const detail of ['LOW', 'MEDIUM', 'HIGH']) {
        const {grid, decorations} = bake(detail, {x: 0, z: 0})
        const {positions, groups, lineLengths} = decoration.buildCavernDecorations(decorations, 0, 0, grid).webs
        assert.ok(groups.length / decoration.CAVERN_WEB_GROUP_SIZE >= 8)
        let offset = 0
        for (const length of lineLengths) {
            for (let i = 1; i < length; i++, offset += 3) {
                const x = positions[offset], z = positions[offset + 2]
                const dx = positions[offset + 3] - x, dz = positions[offset + 5] - z
                const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) * 32))
                for (let j = 0; j <= steps; j++) {
                    assert.equal(chunks.sampleCavernGrid(grid, x + dx * j / steps, z + dz * j / steps, true), undefined)
                }
            }
            offset += 3
        }
    }
})

test('decoration worker expands rock, mist and web recipes into deterministic meshes', () => {
    const decoration = load('cavernDecoration', {
        './cavernChunks': load('cavernChunks'), './cavernWebGeometry': load('cavernWebGeometry'),
    })
    const outputs = []
    const worker = {self: {postMessage: (result, transfer) => outputs.push({result, transfer})}}
    load('cavernDecoration.worker', {'./cavernDecoration': decoration}, worker)
    const recipe = {seed: 2, rocks: new Float32Array([4.07, 2, 8, 0.3, 0.2, 77, 255 * 256]),
        mist: new Float32Array([5, 2, 9, 0.8, 2, 4, 2, 4, 0.5, decoration.encodeCavernWeb(0, 0, 5),
            7, 2, 4, 0.6, decoration.encodeCavernWeb(0.7, 2, 7)])}
    const grid = {startX: 0, startZ: 0, row: 12, columns: 12, subdivisions: 1,
        heights: Float32Array.from({length: 144}, (_, i) => 2 + Math.floor(i / 12) * 0.8), walkable: new Uint8Array(144)}
    worker.self.onmessage({data: {recipe, x: 0, z: 0, grid}})
    worker.self.onmessage({data: {recipe, x: 0, z: 0, grid}})
    assert.deepEqual(outputs[0], outputs[1])
    const {result, transfer} = outputs[0]
    assert.ok(result.rocks.indices.length > 0)
    assert.equal(result.mist.indices.length, 12)
    assert.equal(result.mist.uvs.length, 16)
    assert.equal(result.mist.opacity.length, result.mist.positions.length / 3)
    assert.ok(transfer.includes(result.mist.opacity.buffer))
    const broadRecord = recipe.mist.slice(0, decoration.CAVERN_MIST_RECIPE_SIZE)
    broadRecord[4] += decoration.CAVERN_MIST_BROAD_PROFILE
    const broadMist = decoration.buildCavernDecorations({...recipe, mist: broadRecord}, 0, 0).mist
    const mistWidth = positions => Math.hypot(positions[3] - positions[0], positions[5] - positions[2])
    assert.ok(mistWidth(broadMist.positions) > 2 * mistWidth(result.mist.positions))
    assert.ok(Math.max(...broadMist.opacity) < Math.min(...result.mist.opacity) * 0.6)
    assert.ok(result.webs.lineLengths.length > 0)
    assert.ok(result.webs.positions.every(Number.isFinite))
    const gaps = []
    for (let i = 0; i < result.webs.positions.length; i += 3) {
        gaps.push(result.webs.positions[i + 1] - (2 + 0.8 * result.webs.positions[i]))
    }
    assert.ok(gaps.some(gap => Math.abs(gap) < 1e-5))
    assert.ok(gaps.every(gap => gap >= -1e-5))
    assert.ok(gaps.some(gap => gap > 0.1))
    const withoutMist = {...recipe, mist: recipe.mist.slice(decoration.CAVERN_MIST_RECIPE_SIZE)}
    assert.equal(decoration.buildCavernDecorations(withoutMist, 0, 0).webs.groups.length, 0)
    assert.deepEqual(decoration.buildCavernDecorations(withoutMist, 0, 0, grid).webs, result.webs)
    assert.equal(result.webs.lineLengths.reduce((sum, length) => sum + length, 0) * 3, result.webs.positions.length)
    assert.deepEqual([...result.webs.groups.slice(0, 3)], [4, 4, 5])
    assert.deepEqual([...result.webs.groups.slice(4, 7)], [7, 4, 7])
    assert.ok(result.webs.groups[3] < result.webs.groups[7])
    assert.equal(result.webs.groups[7], 2 * result.webs.lineLengths.reduce((sum, length) => sum + length - 1, 0))
    withoutMist.mist[4] = decoration.encodeCavernWeb(0, 0, 5, true)
    const nestWebs = decoration.buildCavernDecorations(withoutMist, 0, 0, grid).webs
    // A wide nest can lose its optional third support to the length limit.
    assert.deepEqual(nestWebs.groups.filter((_, i) => i % 4 !== 3), result.webs.groups.filter((_, i) => i % 4 !== 3))
    assert.equal(nestWebs.groups[7], 2 * nestWebs.lineLengths.reduce((sum, length) => sum + length - 1, 0))
    assert.equal(nestWebs.lineLengths.length, result.webs.lineLengths.length)
    for (const {positions} of [nestWebs, result.webs]) {
        for (let i = 0; i < positions.length; i += 3) {
            assert.ok(positions[i + 1] <= 2 + 0.8 * (positions[i] + 0.3))
        }
    }
    assert.ok(transfer.includes(result.webs.positions.buffer))
    assert.ok(transfer.includes(result.webs.lineLengths.buffer))
    assert.ok(transfer.includes(result.webs.groups.buffer))
})

test('cavern silk follows the spotlight cone in world space and preserves point lights', async () => {
    const babylon = await import('@babylonjs/core')
    const {createCavernWebMaterial} = load('cavernWebDecoration', {
        '@babylonjs/core': babylon, './terrainNoiseShader': load('terrainNoiseShader'),
    })
    const engine = new babylon.NullEngine()
    try {
        const scene = new babylon.Scene(engine)
        const parent = new babylon.TransformNode('player', scene)
        const mesh = new babylon.Mesh('silk', scene)
        const spot = new babylon.SpotLight('personal', babylon.Vector3.Up(), babylon.Vector3.Right(), Math.PI / 2, 3, scene)
        spot.parent = parent
        spot.range = 15
        new babylon.PointLight('torch', babylon.Vector3.Zero(), scene)
        const uniforms = {}
        const material = createCavernWebMaterial(parent, spot)
        material.getEffect = () => ({setVector4(name, v) { uniforms[name] = v.asArray() }})
        material.onBindObservable.notifyObservers(mesh)
        assert.deepEqual(uniforms.webCone0, [1, 0, 0, Math.cos(Math.PI / 4)])
        assert.equal(uniforms.webLightColor0[3], 3)
        assert.equal(uniforms.webLightColor1[3], 0)
        parent.rotation.y = Math.PI
        parent.computeWorldMatrix(true)
        material.onBindObservable.notifyObservers(mesh)
        assert.ok(uniforms.webCone0[0] < -0.99)
    } finally {
        engine.dispose()
    }
})

test('cavern web previews retain their shared material when lines are rebuilt', async () => {
    const babylon = await import('@babylonjs/core')
    const geometry = load('cavernWebGeometry')
    const {CavernWebDecorationPreview} = load('cavernWebDecoration', {
        '@babylonjs/core': babylon, './cavernWebGeometry': geometry,
        './cavernWebRemnants': load('cavernWebRemnants', {'@babylonjs/core': babylon, './cavernWebGeometry': geometry}),
    })
    const engine = new babylon.NullEngine()
    const scene = new babylon.Scene(engine)
    const preview = new CavernWebDecorationPreview(new babylon.TransformNode('preview', scene))
    const tiles = Array.from({length: 8}, (_, x) => Array.from({length: 8}, (_, z) =>
        x === 0 || z === 0 || x === 7 || z === 7 ? 'VOID' : 2))
    const options = {clusters: 1, scale: 0.6, strandDensity: 1.4}
    const wall = (x, z) => 2 + Math.max(0, 1 - x, 1 - z, x - 6, z - 6)
    try {
        assert.equal(preview.render({tiles, seed: 2}, wall, options), 1)
        const material = scene.getMeshByName('cavernWebPreview').material
        const remnants = scene.getMeshByName('cavernWebPreviewRemnants')
        assert.ok(remnants.thinInstanceCount > 0)
        const matrices = remnants.thinInstanceGetWorldMatrices().map(matrix => Array.from(matrix.m))
        assert.equal(preview.render({tiles, seed: 2}, wall, options), 1)
        assert.equal(scene.getMeshByName('cavernWebPreview').material, material)
        assert.deepEqual(remnants.thinInstanceGetWorldMatrices().map(matrix => Array.from(matrix.m)), matrices)
        preview.setEnabled(false)
        assert.equal(remnants.isEnabled(), false)
        preview.setEnabled(true)
        assert.equal(remnants.isEnabled(), true)
        preview.render({tiles, seed: 2}, wall, {...options, clusters: 0})
        preview.setEnabled(true)
        assert.equal(remnants.isEnabled(), false)
        assert.ok(scene.materials.includes(material))
        assert.ok(material.onBindObservable.hasObservers())
        preview.dispose()
        assert.ok(!scene.materials.includes(material))
        assert.equal(remnants.isDisposed(), true)
    } finally {
        engine.dispose()
    }
})

function loadNestPrefabs(babylon) {
    return load('nestPrefabs', {
        '@babylonjs/core': babylon,
        './nestPrefabs.json': {default: require('../src/babylon/world/nestPrefabs.json')},
    })
}

test('spider nest silk draws the current indices after rebuilding a frozen batch', async () => {
    const babylon = await import('@babylonjs/core')
    const {ActiveMeshFreezer} = loadTsWithStubs('src/babylon/scene/activeMeshFreezer.ts', {'@babylonjs/core': babylon})
    const geometry = load('cavernWebGeometry')
    const remnants = load('cavernWebRemnants', {'@babylonjs/core': babylon, './cavernWebGeometry': geometry})
    const {SpiderNestBatches} = load('spiderNestBatches', {
        '@babylonjs/core': babylon,
        '@game/world/statics/spiderNest': load('../../server/darkenlight_server/src/world/statics/spiderNest'),
        '../scene/activeMeshFreezer': {ActiveMeshFreezer},
        '../scene/lights': {Lights: {addShadowCaster() {}, removeShadowCaster() {}}},
        './cavernWebDecoration': load('cavernWebDecoration', {
            '@babylonjs/core': babylon, './terrainNoiseShader': load('terrainNoiseShader'),
        }),
        './cavernWebGeometry': geometry,
        './cavernWebRemnants': remnants,
        './nestPrefabs': loadNestPrefabs(babylon),
        './spiderEggMaterial': load('spiderEggMaterial', {
            '@babylonjs/core': babylon,
            '@babylonjs/materials': await import('@babylonjs/materials'),
            '@game/world/statics/spiderNest': load('../../server/darkenlight_server/src/world/statics/spiderNest'),
            './terrainNoiseShader': load('terrainNoiseShader'),
        }),
    })
    const engine = new babylon.NullEngine()
    const scene = new babylon.Scene(engine)
    const camera = new babylon.FreeCamera('camera', new babylon.Vector3(2, 8, -8), scene)
    camera.setTarget(babylon.Vector3.Zero())
    const batch = new SpiderNestBatches(new babylon.TransformNode('nests', scene))
    const nest = {x: 0, z: 0, metadata: {nestSize: 5, nestSeed: 7}}
    const ledge = (x, z) => Math.hypot(x - Math.round(x / 2) * 2, z) < 0.19 ? 0 : undefined
    const render = nests => batch.render(nests, ledge, ledge, () => false, () => 0)
    try {
        render([nest, {...nest, x: 2}])
        ActiveMeshFreezer.initialize(scene)
        ActiveMeshFreezer.start()
        ActiveMeshFreezer.lastChangeAt = -Infinity
        scene.render()
        assert.ok(ActiveMeshFreezer.frozen)

        const silk = scene.getMeshByName('spiderNestSilk')
        const draws = []
        const draw = silk.render.bind(silk)
        silk.render = (submesh, ...args) => {
            draws.push(submesh.indexCount)
            return draw(submesh, ...args)
        }
        const previousCount = silk.getTotalIndices()
        render([nest])
        assert.ok(silk.getTotalIndices() < previousCount)
        scene.render()
        assert.deepEqual(draws, [silk.getTotalIndices()])

        const eggs = scene.getMeshByName('spiderNest-cocoon')
        const closed = scene.getMeshByName('spiderNest-closed')
        const intactCount = eggs.thinInstanceCount + (closed?.isEnabled() ? closed.thinInstanceCount : 0)
        assert.ok(intactCount > 0)
        assert.equal(scene.getMeshByName('spiderNest-broken'), null)
        render([{...nest, destroyed: true}])
        const shells = scene.getMeshByName('spiderNest-broken')
        assert.equal(eggs.isEnabled(), false)
        assert.ok(!closed?.isEnabled())
        assert.ok(shells.isEnabled())
        assert.equal(eggs.material, shells.material)
        assert.equal(shells.thinInstanceCount, intactCount)
        const crushedStyles = Array.from(shells.getVertexBuffer('eggStyle').getData())
        assert.ok(crushedStyles.filter((_, i) => i % 4 === 3).every(seed => seed <= -1))
        render([{...nest, destroyed: true}])
        assert.deepEqual(Array.from(shells.getVertexBuffer('eggStyle').getData()), crushedStyles)
        batch.render([nest], () => 0, () => 0, () => false, () => 0)
        const sealed = scene.getMeshByName('spiderNest-closed')
        assert.ok(sealed.isEnabled())
        assert.equal(sealed.material, eggs.material)
        assert.ok(sealed.getTotalIndices() < eggs.getTotalIndices())
        for (const mesh of [eggs, sealed, shells]) {
            assert.equal(mesh.getVertexBuffer('eggSurface').getSize(), 2)
            assert.ok(mesh.getVerticesData('normal').every(Number.isFinite))
        }
        batch.render([{...nest, metadata: {nestSize: 5, nestSeed: 4213}}], () => 0, () => 0, () => false, () => 0)
        const coverage = silk.getVerticesData('webCoverage')
        assert.equal(coverage.length, silk.getTotalVertices() * 2)
        assert.ok(coverage.includes(-1) && coverage.includes(1))
        const triangles = scene.meshes.filter(mesh => mesh.isEnabled()).reduce((sum, mesh) =>
            sum + mesh.getTotalIndices() / 3 * (mesh.thinInstanceCount || 1), 0)
        assert.ok(triangles < 6000, `large open-floor nest drew ${triangles} triangles`)
    } finally {
        batch.dispose()
        engine.dispose()
    }
})

function loadTrashPileBatches(babylon, lights) {
    const webGeometry = load('cavernWebGeometry')
    const decoration = load('cavernDecoration', {'./cavernChunks': load('cavernChunks'), './cavernWebGeometry': webGeometry})
    const material = scene => new babylon.PBRMaterial('pile', scene)
    return load('trashPileBatches', {
        '@babylonjs/core': babylon,
        '@game/world/statics/trashPile': load('../../server/darkenlight_server/src/world/statics/trashPile'),
        '../materials': {MaterialEnum1: Object.fromEntries(['WOOD_1', 'WOOD_3', 'WOOD_PLANKS_DARK', 'STEEL_1']
            .map(key => [key, {uv: {x: 0, y: 0}}]))},
        '../scene/lights': {Lights: {addShadowCaster() {}, removeShadowCaster() {}, ...lights}},
        './cavernDecoration': decoration,
        './cavernBiomes': load('cavernBiomes', {'./cavernDecoration': decoration}),
        './cavernWebGeometry': webGeometry,
        './rockyCavern': {createCavernRockMaterial: material},
        './nestPrefabs': loadNestPrefabs(babylon),
        './trashPileMaterials': {createTrashPileMaterial: material, createBeddingMaterial: material, configureTrashPileWeather: mat => mat},
    }).TrashPileBatches
}

test('rat nest batches share torch lighting in game and keep scene lights in the indoor preview', async () => {
    const babylon = await import('@babylonjs/core')
    const shared = new Set()
    const TrashPileBatches = loadTrashPileBatches(babylon, {
        registerSharedLightMesh(mesh) {
            assert.ok(mesh.material)
            assert.ok(!shared.has(mesh))
            shared.add(mesh)
        },
        unregisterSharedLightMesh(mesh) { assert.ok(shared.delete(mesh)) },
    })
    const engine = new babylon.NullEngine()
    try {
        const scene = new babylon.Scene(engine)
        const parent = new babylon.TransformNode('mine', scene)
        const render = batch => batch.render([{x: 0, z: 0, metadata: {trashSize: 5, trashSeed: 4213}}], () => 0, () => 0, 'HIGH')
        const game = new TrashPileBatches(parent)
        render(game)
        render(game)
        assert.ok(scene.meshes.length > 0)
        assert.deepEqual(shared, new Set(scene.meshes))
        game.dispose()
        assert.equal(shared.size, 0)
        const preview = new TrashPileBatches(parent, 'scene')
        render(preview)
        assert.equal(shared.size, 0)
        preview.dispose()
    } finally {
        engine.dispose()
    }
})

test('rat nest detail changes preserve placement and replace the old geometry within budget', async () => {
    const babylon = await import('@babylonjs/core')
    const shadows = new Set()
    const TrashPileBatches = loadTrashPileBatches(babylon, {
        addShadowCaster(mesh) { shadows.add(mesh) },
        removeShadowCaster(mesh) { assert.ok(shadows.delete(mesh)) },
    })
    const engine = new babylon.NullEngine()
    const scene = new babylon.Scene(engine)
    const batch = new TrashPileBatches(new babylon.TransformNode('mine', scene), 'scene')
    const limits = {HIGH: 5000, MEDIUM: 2800, LOW: 1900}
    try {
        for (const trashSize of [1, 2, 3, 4, 5]) {
            const pile = {x: 0, z: 0, metadata: {trashSize, trashSeed: 4213}}
            let placement, previous = Infinity
            for (const detail of ['HIGH', 'MEDIUM', 'LOW']) {
                batch.render([pile], () => 0, () => 0, detail, () => true)
                assert.deepEqual(shadows, new Set(scene.meshes))
                const meshes = scene.meshes.filter(mesh => mesh.isEnabled())
                const triangles = meshes.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3 * mesh.thinInstanceCount, 0)
                assert.ok(triangles > 0 && triangles < previous && triangles <= limits[detail], `${detail} size ${trashSize}: ${triangles}`)
                previous = triangles
                const matrices = Object.fromEntries(meshes.map(mesh =>
                    [mesh.name, mesh.thinInstanceGetWorldMatrices().map(matrix => matrix.m)]))
                if (placement) assert.deepEqual(matrices, placement)
                else placement = matrices
            }
        }
    } finally {
        batch.dispose()
        engine.dispose()
    }
    assert.equal(shadows.size, 0)
})

test('trash piles grow in count and spread, with smaller pieces only in the two smallest sizes', async () => {
    const babylon = await import('@babylonjs/core')
    const TrashPileBatches = loadTrashPileBatches(babylon, {registerSharedLightMesh() {}})
    const engine = new babylon.NullEngine()
    const scene = new babylon.Scene(engine)
    const preview = new TrashPileBatches(new babylon.TransformNode('preview', scene))
    const snapshot = () => Object.fromEntries(scene.meshes.filter(mesh => mesh.isEnabled())
        .map(mesh => [mesh.name, mesh.thinInstanceGetWorldMatrices()]))
    let previous = {}
    let previousCount = 0, previousRadius = 0
    try {
        for (const trashSize of [1, 2, 3, 4, 5]) {
            preview.render([{x: 0, z: 0, metadata: {trashSize, trashSeed: 4213}}], () => 0, () => 0, 'HIGH')
            const current = snapshot()
            assert.equal(current['trashPile-burrow']?.length ?? 0, Number(trashSize >= 3))
            assert.ok(current['trashPile-straw'].length > 0)
            assert.ok(current['trashPile-bones'].length > 0)
            const pieces = Object.values(current).flat()
            const radius = Math.max(...pieces.map(({m}) => Math.hypot(m[12], m[14])))
            assert.ok(pieces.length > previousCount)
            assert.ok(radius > previousRadius)
            for (const [part, matrices] of Object.entries(previous)) {
                const growth = trashSize === 2 ? 4 / 3 : trashSize === 3 ? 5 / 4 : 1
                matrices.forEach(({m}, i) => {
                    const next = current[part][i].m
                    for (let k = 0; k < 12; k++) {
                        assert.ok(Math.abs(next[k] - m[k] * growth) < 1e-6, `${part} piece ${i} at size ${trashSize}`)
                    }
                })
            }
            previous = current
            previousCount = pieces.length
            previousRadius = radius
        }
    } finally {
        engine.dispose()
    }
})

test('GM caverns load live spider spawn definitions with the spawn panel closed', () => {
    const chunks = load('cavernChunks')
    const world = {}
    const requests = [], refreshes = []
    const {GMSpawns} = loadTsWithStubs('src/gm/GmSpawns.ts', {
        vue: {ref: value => ({value})},
        '@/network/connector': {Connector: {localGameMode: 'authoring', sendMessage: message => requests.push(message)}},
        '@/network/messages': {GMLoadSpawns: class GMLoadSpawns {}},
        '@/data/myPlayer': {MyPlayer: {worldId: 2, myChar: {className: 'GM'}}},
        '@/data/worldDataManager': {WorldDataManager: {worldDataMap: new Map([[2, world]])}},
        '@/babylon/gm/GmSceneManager': {GMSceneManager: {}},
        '@/babylon/world/terrainManager': {TerrainManager: {usesOutdoorTerrain: () => false,
            cavernTerrain: {isCurrent: id => id === 2}}},
        '@/babylon/world/worldRenderer': {WorldRenderer: {requestStreamingRender: () => refreshes.push(world.cavernSpiderSpawns)}},
        '@/babylon/world/cavernSpiderSpawns': load('cavernSpiderSpawns'),
    })
    GMSpawns.ensureCavernSpawns(world)
    GMSpawns.ensureCavernSpawns(world)
    assert.equal(requests.length, 1)
    const spider = {id: 1, x: 70, z: 42, mobGrpId: 60, mobs: [{type: 81, count: 2}], spawnRange: 2, maxCount: 2, count: 0}
    GMSpawns.consumeAllSpawns(1, [spider])
    assert.equal(refreshes.length, 0)
    GMSpawns.consumeAllSpawns(2, [spider])
    assert.deepEqual(refreshes, [[{x: 70, z: 42, range: 2, count: 2}]])
    const {layout} = chunks.getCavernLayout(96, 64, 2, (x, z) =>
        x >= 65 && x <= 75 && z >= 38 && z <= 47 ? 16 : 'VOID', undefined, world.cavernSpiderSpawns)
    assert.deepEqual(layout.spiderSpawns, [{x: 6, z: 10, range: 2, count: 2}])
    GMSpawns.receiveSpawnStatuses({worldId: 2, spawns: [{...spider, count: 1}]})
    GMSpawns.consumeAllSpawns(2, [{...spider, count: 1}])
    assert.equal(refreshes.length, 1)
    GMSpawns.spawnChange(2, {...spider, x: 72}, false)
    assert.equal(refreshes[1][0].x, 72)
    GMSpawns.spawnChange(2, spider, true)
    assert.deepEqual(refreshes[2], [])
})
