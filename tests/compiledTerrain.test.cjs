const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join, resolve} = require('node:path')
const ts = require('typescript')
const server = resolve(__dirname, '../../../server/darkenlight_server')
require(join(server, 'node_modules/ts-node')).register({project: join(server, 'tsconfig.json'), transpileOnly: true})
const codec = require(join(server, 'src/runtime/compiledMap.ts'))
const {MapData} = require(join(server, 'src/world/mapData.ts'))

test('derived terrain does not change the source version used by existing saves', () => {
    const manifest = JSON.parse(readFileSync(join(__dirname, '../public/world/manifest.json'), 'utf8'))
    const sources = Object.fromEntries(Object.keys(manifest.files).filter(path => !path.endsWith('.dlm') && !path.startsWith('assets/navigation/')).sort().map(path => [path, manifest.files[path]]))
    const hash = require('node:crypto').createHash('sha256').update(JSON.stringify(sources)).digest('hex')
    assert.equal(manifest.contentId, hash)
})

test('baked paving matches live layout across region borders', () => {
    const {compileTerrainRenderData} = require('../build/terrainRenderAssets.ts')
    const {decodeTerrainRenderData, visitBakedPaving} = require('../src/babylon/world/terrainRenderData.ts')
    const {visitPavingStones} = require('../src/babylon/world/stonePathLayout.ts')
    const {stone, beige, snow} = codec.TileFlags
    const width = 26, depth = 15
    const palette = [0, stone, beige | snow].map(flags => ({height: 4, type: 4, flags, ore: 0, originalHeight: 4, originalType: 4}))
    const indices = Uint32Array.from({length: width * depth}, (_, i) => {
        const x = Math.floor(i / depth), z = i % depth
        return x >= 9 && x <= 20 && z >= 10 && z <= 13 ? (x >= 17 ? 2 : 1) : 0
    })
    const tileAt = (x, z) => {
        if (x < 0 || x >= width || z < 0 || z >= depth) return undefined
        const tile = palette[indices[x * depth + z]]
        return {...tile, stonePath: !!(tile.flags & stone), beigeStonePath: !!(tile.flags & beige)}
    }
    const binary = compileTerrainRenderData(codec.encodeCompiledMap({width, depth, palette, indices}))
    const data = decodeTerrainRenderData(binary, width, depth)
    const key = (x, z) => x * depth + z
    const expected = [], actual = []
    visitPavingStones(tileAt, (x, z) => tileAt(x, z)?.height, p => {
        const x = Math.round((p.left + p.right) / 2), z = Math.round((p.front + p.back) / 2)
        for (const field of Object.keys(p)) if (field !== 'beige') p[field] = Math.fround(p[field])
        expected.push({key: key(x, z), stone: p})
    }, {minX: 0, minZ: 0, maxX: width - 1, maxZ: depth - 1})
    for (let x = 0; x < width; x += 12) for (let z = 0; z < depth; z += 12) {
        const bounds = {minX: x, minZ: z, maxX: Math.min(width - 1, x + 11), maxZ: Math.min(depth - 1, z + 11)}
        visitBakedPaving(data, bounds, (p, tx, tz) => actual.push({key: key(tx, tz), stone: p}))
    }
    assert.deepEqual(actual.sort((a, b) => a.key - b.key), expected.sort((a, b) => a.key - b.key))
    assert.ok(actual.some(({stone: p}) => p.beige))
    assert.ok(actual.some(({stone: p}) => p.left < 11.5 && p.right > 11.5))
})

test('flat roads support actors near the rendered stone tops on both paving palettes', async () => {
    const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
    const {MapBlock} = loadTsWithStubs('src/data/worldDataManager.ts')
    const {visitPavingStones} = require('../src/babylon/world/stonePathLayout.ts')
    const {pavingStoneMatrix} = loadTsWithStubs('src/babylon/world/stonePathRenderer.ts', {
        '@babylonjs/core': await import('@babylonjs/core'),
    })
    const map = Array.from({length: 9}, () => Array.from({length: 9}, () => new MapBlock(4, 4)))
    const {Utils} = loadTsWithStubs('src/utils/utils.ts', {
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => map}},
        '@/babylon/scene/lights': {Lights: {indoor: false}},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {getFloorHeightAtTile: () => 0}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {getWalkableHeightAtTile: () => 0}},
        '@game/world/statics/walkableBlock': require(join(server, 'src/world/statics/walkableBlock')),
    })
    for (const beige of [false, true]) {
        map.forEach((row, x) => row.forEach(tile => {
            tile.stonePath = x >= 2 && !beige
            tile.beigeStonePath = x >= 2 && beige
            tile.computeData()
        }))
        const tops = []
        visitPavingStones((x, z) => map[x]?.[z], (x, z) => map[x][z].height, stone => {
            const m = pavingStoneMatrix(stone).m
            tops.push(m[13] + m[5])
        }, {minX: 3, minZ: 2, maxX: 6, maxZ: 6})
        const floor = Utils.calculateCharacterYPos(4, 4, 0.8)
        assert.ok(tops.length > 0 && floor > 4)
        assert.ok(Math.abs(floor - tops.reduce((a, b) => a + b) / tops.length) < 0.015)
        assert.equal(Utils.calculateCharacterYPos(1, 4, 0.8), 4)
    }
})

test('paving samples the terrain snow contour even across two paved tiles and at a hidden roof', () => {
    const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
    const {findTerrainTransitions, hasTerrainTransition} = require('../src/babylon/world/terrainTransitionField.ts')
    const {buildPavingSurfaceField, PAVING_SAMPLES, PAVING_DISTANCE_SCALE} =
        loadTsWithStubs('src/babylon/world/pavingSurfaceField.ts', {
            '@/babylon/materials': {TerrainEnum1: {TERRAIN_ROCK: {index: 3}, TERRAIN_MUDDY_DIRT: {index: 4},
                TERRAIN_GRASS: {index: 2}, TERRAIN_GRASS_WINTER: {index: 5}}},
            './terrainRoofShape': require('../src/babylon/world/terrainRoofShape.ts'),
        })
    const map = Array.from({length: 9}, (_, x) => Array.from({length: 4}, () =>
        ({type: 4, height: 7, snowed: x <= 4, stonePath: x <= 4, beigeStonePath: x > 4})))
    const transitions = findTerrainTransitions(map, hasTerrainTransition)
    const bounds = {minX: 1, minZ: 1, maxX: 7, maxZ: 3}
    const {pixels, width} = buildPavingSurfaceField(map, bounds, x => x === 1,
        (x, z) => transitions[x][z]?.snowmeltOnly ? undefined : transitions[x][z]?.field)
    const corners = x => [0, 1, width, width + 1].map(offset =>
        (pixels[4 * ((x - 1 + width) * PAVING_SAMPLES + offset)] - 128) / PAVING_DISTANCE_SCALE)
    assert.deepEqual(corners(4), [1, 0, 1, 0])
    assert.deepEqual(corners(5), [0, -1, 0, -1])
    assert.ok(corners(1).every(d => d < -1.75))
    assert.ok(corners(7).every(d => d < -1.75))
})

test('snowmelt crosses competing material transitions in live and baked terrain', () => {
    const {compileTerrainRenderData} = require('../build/terrainRenderAssets.ts')
    const {decodeTerrainRenderData, visitBakedTerrainTransitions} = require('../src/babylon/world/terrainRenderData.ts')
    const {findTerrainTransitions, hasTerrainTransition, TERRAIN_SNOW_SURFACE} = require('../src/babylon/world/terrainTransitionField.ts')
    const width = 18, depth = 4, height = 5
    const palette = [[4, codec.TileFlags.snow], [4, 0], [2, 0]].map(([type, flags]) => ({
        height, type, flags, ore: 0, originalHeight: height, originalType: type,
    }))
    const indices = Uint32Array.from({length: width * depth}, (_, i) => i < 10 * depth ? 0 : i < 12 * depth ? 1 : 2)
    const map = Array.from({length: width}, (_, x) => Array.from({length: depth}, (_, z) => {
        const {type, flags} = palette[indices[x * depth + z]]
        return {type, height, snowed: !!flags, stonePath: false, beigeStonePath: false}
    }))
    const live = findTerrainTransitions(map, hasTerrainTransition)
    assert.equal(live[10][1].coverType, TERRAIN_SNOW_SURFACE)
    assert.equal(live[11][1].coverType, 2)
    assert.deepEqual(live[11][1].snowmeltField, [1, 2, 1, 2])
    assert.deepEqual(live[12][1].snowmeltField, [2, 3, 2, 3])
    assert.equal(live[13][1].snowmeltOnly, false)
    assert.equal(live[14][1]?.snowmeltField, undefined)
    const withoutMelt = findTerrainTransitions(map, hasTerrainTransition, false)
    assert.equal(withoutMelt[11][1].coverType, 2)
    assert.equal(withoutMelt[11][1].snowmeltField, undefined)

    const binary = compileTerrainRenderData(codec.encodeCompiledMap({width, depth, palette, indices}))
    const data = decodeTerrainRenderData(binary, width, depth)
    for (const regionX of [0, 12]) {
        const baked = new Map()
        assert.ok(visitBakedTerrainTransitions(data, regionX, 0, (x, z, cover, substrate, field, snowmeltOnly, melt, secondary) => {
            if (z === 1) baked.set(x, {cover, substrate, field, snowmeltOnly, melt, secondary})
        }))
        for (const x of [11, 12]) {
            assert.equal(baked.get(x).cover, 2)
            assert.equal(baked.get(x).substrate, 4)
            assert.equal(baked.get(x).snowmeltOnly, false)
            assert.deepEqual(baked.get(x).melt, live[x][1].snowmeltField)
            assert.deepEqual(baked.get(x).secondary, live[x][1].secondary)
        }
    }
})

test('snow is continuous over mud and paving, including a ramp beside a drift', () => {
    const {findTerrainTransitions, hasTerrainTransition, TERRAIN_SNOW_SURFACE} = require('../src/babylon/world/terrainTransitionField.ts')
    const map = Array.from({length: 8}, (_, x) => Array.from({length: 8}, (_, z) => ({
        type: x < 4 ? 4 : 1, height: 8, snowed: z < 4, stonePath: x >= 4 && z >= 4, beigeStonePath: false,
    })))
    const field = (tile, type) => [tile, tile.secondary].find(layer => layer?.coverType === type).field
    for (const melt of [false, true]) {
        const tiles = findTerrainTransitions(map, hasTerrainTransition, melt)
        for (const type of [TERRAIN_SNOW_SURFACE, 4]) {
            for (const i of [3, 4]) {
                const left = field(tiles[3][i], type), right = field(tiles[4][i], type)
                const top = field(tiles[i][3], type), bottom = field(tiles[i][4], type)
                assert.ok(left[1] === right[0] && left[3] === right[2])
                assert.ok(top[2] === bottom[0] && top[3] === bottom[1])
            }
        }
        assert.ok(field(tiles[3][3], 4)[0] > 0 && field(tiles[4][3], 4)[1] < 0)
    }
    // The drift starts on the upper terrace, one tile from the slope.
    for (const column of map) for (const [z, tile] of column.entries()) {
        tile.height = z < 5 ? 9 : 8
        tile.type = 4
    }
    const ramp = findTerrainTransitions(map, hasTerrainTransition, false, undefined, () => true)
    assert.equal(ramp[3][5].field[0], ramp[3][4].field[2])
    assert.equal(ramp[3][5].field[0], -1)
    const cliff = findTerrainTransitions(map, hasTerrainTransition, false, undefined, () => false)
    assert.equal(cliff[3][5], undefined)
})

test('mud keeps both its grass and rock boundaries when the nearest side changes', () => {
    const {findTerrainTransitions, hasTerrainTransition, sharedTerrainSurface} = require('../src/babylon/world/terrainTransitionField.ts')
    const map = [2, 2, 4, 4, 3, 3].map(type =>
        Array.from({length: 4}, () => ({type, height: 4, snowed: false, stonePath: false, beigeStonePath: false})))
    const transitions = findTerrainTransitions(map, hasTerrainTransition, false)
    const left = transitions[2][1], right = transitions[3][1]
    assert.equal(left.coverType, 2)
    assert.equal(right.substrateType, 3)
    assert.equal(sharedTerrainSurface(left, left.secondary), 4)
    assert.equal(sharedTerrainSurface(right, right.secondary), 4)
    // Each named pair has the same signed distance at the shared tile edge.
    assert.equal(left.field[1], right.secondary.field[0])
    assert.equal(left.secondary.field[1], right.field[0])
    const narrow = findTerrainTransitions([map[0], map[1], map[2], map[4], map[5]], hasTerrainTransition, false)
    assert.equal(narrow[1][1].secondary.substrateType, 3)
    assert.equal(narrow[3][1].secondary.coverType, 2)
})

test('baked atlas patches require every rotated cell within the submitted region', () => {
    const {terrainCoverLayout, visitTerrainAtlasPlacements, visitBakedTerrainAtlasPatches} =
        require('../src/babylon/world/terrainAtlasPlacement.ts')
    for (const size of [2, 3]) {
        const turns = new Set()
        const tiles = new Map(Array.from({length: size * size}, (_, tile) => [tile, 4]))
        for (let originX = 0; originX < 16; originX++) {
            const codes = new Uint16Array(tiles.size)
            const expected = []
            visitTerrainAtlasPlacements(new Map(tiles), size, size, originX, 17, terrainCoverLayout, false, false,
                (tile, x, z, height, code) => {
                    codes[tile] = code
                    expected.push([tile, x, z, height, code])
                })
            turns.add(expected[0][4] & 3)
            const readCode = (x, z) => codes[x * size + z]
            const remaining = new Map(tiles)
            const visited = [], patches = []
            visitBakedTerrainAtlasPatches(remaining, size, size, terrainCoverLayout, () => true, readCode,
                (...tile) => visited.push(tile), (...patch) => patches.push(patch))
            assert.equal(remaining.size, 0)
            assert.deepEqual(visited.sort((a, b) => a[0] - b[0]), expected.sort((a, b) => a[0] - b[0]))
            assert.equal(patches.length, 1)
            assert.deepEqual(patches[0].slice(0, 4), [0, 0, 4, size])

            const clipped = new Map(tiles)
            const unexpectedPatch = () => assert.fail('Accepted an incomplete atlas patch')
            visitBakedTerrainAtlasPatches(clipped, size, size, terrainCoverLayout, x => x > 0, readCode,
                unexpectedPatch, unexpectedPatch)
            assert.deepEqual(clipped, tiles)
            codes[0] = 0
            visitBakedTerrainAtlasPatches(clipped, size, size, terrainCoverLayout, () => true, readCode,
                unexpectedPatch, unexpectedPatch)
            assert.deepEqual(clipped, tiles)
        }
        assert.equal(turns.size, 4)
    }
})

test('direct client terrain matches protocol decoding for all terrain variants', async () => {
    const core = await import('@babylonjs/core/index.js')
    const source = readFileSync(join(__dirname, '../src/data/worldDataManager.ts'), 'utf8')
    const exports = {}
    const dependencies = {
        '@babylonjs/core': core, '@game/runtime/compiledMap': codec,
        '@game/world/oreDeposits': require(join(server, 'src/world/oreDeposits')),
        '@game/world/cavernTerrain': require(join(server, 'src/world/cavernTerrain')),
        '@/local/worldBundle': {localWorldMaps: new Map()},
        '@/data/myPlayer': {MyPlayer: {}},
        '@/babylon/world/worldRenderer': {WorldRenderer: {renderWorld() {}}},
    }
    new Function('exports', 'require', ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText)(exports, name => dependencies[name] || {})
    const {WorldData} = exports
    const map = {width:2, depth:2, indices:[0,0,1,1], palette:[
        {height:16,type:3,ore:10,flags:0}, {height:16,type:53,ore:0,flags:codec.TileFlags.coal},
    ]}
    const cavern = new WorldData(2, map, true)
    assert.equal(cavern.blockMap[0][0].deposit.cbId, 110)
    assert.equal(cavern.blockMap[1][1].deposit.cbId, 119)
    assert.equal(new WorldData(2, map, false).blockMap[0][0].deposit, undefined)
    cavern.consumeMapUpdate([{x:0,z:0,data:'16:3::::'}, {x:1,z:1,data:'16:53::::M2'}])
    assert.equal(cavern.blockMap[0][0].deposit, undefined)
    assert.equal(cavern.blockMap[0][1].deposit.cbId, 110)
    assert.equal(cavern.blockMap[1][1].deposit.cbId, 102)
    assert.equal(cavern.renderRevision, 0, 'painting and depletion keep baked cavern geometry')
    cavern.consumeMapUpdate([{x:1,z:1,data:'16:54::::'}])
    assert.equal(cavern.renderRevision, 1)
    for (const id of [1, 2]) {
        const compiled = codec.decodeCompiledMap(readFileSync(join(__dirname, `../public/world/assets/terrain/${id}.dlm`)))
        const simulation = new MapData(compiled)
        const first = new Map()
        compiled.indices.forEach((value, index) => { if (!first.has(value)) first.set(value, index) })
        const direct = new WorldData(1024, compiled)
        const protocol = new WorldData(1024)
        assert.equal(direct.allChunksLoaded, true)
        assert.equal(direct.hasChunkAt(896, 896), true)
        for (const index of first.values()) {
            const x = Math.floor(index / compiled.depth), z = index % compiled.depth
            const blockMap = simulation.getBlockMapChunk(new core.Vector3(x, 0, z), 1)
            protocol.consumeMapChunk({x, z, blockMap})
            assert.deepEqual(direct.blockMap[x][z], protocol.blockMap[x][z], `World ${id}, ${x},${z}`)
            assert.equal(!!direct.planeBlockMap[x][z], !!protocol.planeBlockMap[x][z])
        }
        const untouched = direct.blockMap[1][1]
        direct.consumeMapUpdate([{x: 0, z: 0, data: '12:51:P:S::M'}])
        assert.equal(direct.blockMap[0][0].deepWater, true)
        assert.equal(direct.blockMap[0][0].height, 12)
        assert.equal(direct.blockMap[1][1], untouched)
    }
})
test('release slope profiles match at export and render-region seams and preserve occupied foothills', () => {
    const {compileTerrainRenderData} = require('../build/terrainRenderAssets.ts')
    const {decodeTerrainRenderData, visitBakedTerrainTransitions, visitBakedPaving} = require('../src/babylon/world/terrainRenderData.ts')
    const {prepareTerrainSlopeField} = require('../src/babylon/world/terrainSlopeProfiles.ts')
    const {isSlopeOccupied} = require('../src/babylon/world/terrainSlopeData.ts')
    const width = 110, depth = 18
    const palette = [1, 2].map((type, i) => ({
        height: 4 + i, type, flags: codec.TileFlags.stone, ore: 0, originalHeight: 4 + i, originalType: type,
    }))
    const map = Array.from({length: width}, (_, x) => Array(depth).fill(palette[Number(x >= 96)]))
    const height = (x, z) => map[x]?.[z]?.height
    const occupied = (x, z) => (x === 93 || x === 94) && (z === 7 || z === 8)
    const bytes = codec.encodeCompiledMap({width, depth, palette,
        indices: Uint32Array.from({length: width * depth}, (_, i) => Number(Math.floor(i / depth) >= 96))})
    const data = decodeTerrainRenderData(compileTerrainRenderData(bytes, {id: 1, staticObjects: ['93;7;104']}), width, depth)
    const baked = data.slopes
    assert.equal(isSlopeOccupied(baked.occupied, 94 * depth + 8), true)
    const read = left => baked.readField({left, top: 0, right: left + 20, bottom: depth}, (x, z) => height(x + left, z))
    const west = read(82), east = read(90)
    assert.deepEqual(west[95 - 82][8], east[95 - 90][8])
    assert.equal(west[94 - 82][8], undefined)
    assert.equal(west[95 - 82][8].widths[2], 1)
    const live = prepareTerrainSlopeField(map, height, {wide: true, protect: () => false, occupied}, 0, 0)
    for (const x of [94, 95, 96, 97]) for (const z of [6, 8, 10]) {
        const profile = east[x - 90][z], expected = live[x][z]
        assert.equal(profile?.ramps, expected?.ramps)
        profile?.corners.forEach((corner, i) => assert.ok(Math.abs(corner - expected.corners[i]) <= 1 / 512))
    }
    const contacts = []
    visitBakedTerrainTransitions(data, 96, 0, (x, z) => contacts.push([x, z]))
    assert.ok(contacts.some(([x, z]) => x === 95 && z === 8))
    assert.ok(contacts.some(([x, z]) => x === 96 && z === 8))
    const stones = []
    visitBakedPaving(data, {minX: 95, minZ: 4, maxX: 96, maxZ: 12}, stone => stones.push(stone))
    assert.ok(stones.some(stone => stone.left < 95.5 && stone.right > 95.5), 'stones span the seam on a connected slope')
})
test('release bakes a steep two-level edge on a map with no one-level steps', () => {
    const {compileTerrainRenderData} = require('../build/terrainRenderAssets.ts')
    const {decodeTerrainRenderData, visitBakedTerrainTransitions} = require('../src/babylon/world/terrainRenderData.ts')
    const {terrainRampAt} = require('../src/babylon/world/terrainSlopeProfiles.ts')
    const width = 24, depth = 14
    const palette = [3, 5].map((height, i) => ({
        height, type: 1 + i, flags: 0, ore: 0, originalHeight: height, originalType: 1 + i,
    }))
    const height = x => x < 12 ? 3 : 5
    const source = codec.encodeCompiledMap({width, depth, palette,
        indices: Uint32Array.from({length: width * depth}, (_, i) => Number(Math.floor(i / depth) >= 12))})
    const data = decodeTerrainRenderData(compileTerrainRenderData(source), width, depth)
    const slopes = data.slopes.readField({left: 0, top: 0, right: width, bottom: depth}, height)
    assert.equal(terrainRampAt(slopes, 11, 7, 1, 0), true)
    assert.equal(terrainRampAt(slopes, 12, 7, -1, 0), true)
    assert.equal(slopes[11][7].corners[1], slopes[12][7].corners[0])
    assert.equal(slopes[11][7].corners[3], slopes[12][7].corners[2])
    const contacts = []
    visitBakedTerrainTransitions(data, 12, 0, (x, z) => contacts.push([x, z]))
    assert.ok(contacts.some(([x, z]) => x === 11 && z === 7))
    assert.ok(contacts.some(([x, z]) => x === 12 && z === 7))
})
