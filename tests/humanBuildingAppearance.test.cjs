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

test('name probes ignore hidden roofs and leave the house cutout selection untouched', () => {
    const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
    const core = require('babylonjs')
    const {Matrix, Vector3, Ray} = core
    const base = 'src/babylon/world/buildings/'
    const deps = {'@babylonjs/core': core, '../screenRevealQuery': {ScreenRevealQuery: class {intersects() { return true }}}}
    deps['@/babylon/geometryUtils'] = loadTsWithStubs('src/babylon/geometryUtils.ts', deps)
    const {HouseCutoutQuery} = loadTsWithStubs(base + 'houseCutoutQuery.ts', deps)
    const {HOUSE_PART} = deps['./buildingWear'] = loadTsWithStubs(base + 'buildingWear.ts', deps)
    const {HumanHouseBatch} = loadTsWithStubs(base + 'humanHouseBatch.ts', deps)
    const batch = Object.create(HumanHouseBatch.prototype)
    const view = {x: 0}
    Object.assign(batch, {
        cutoutQuery: new HouseCutoutQuery(), visibility: {wallsFor: () => undefined, view},
        timber: {matrices: [Matrix.Translation(0, 4, 0)]}, surface: [HOUSE_PART.roof, 0, 0, 0],
        stone: {}, timberCutout: {candidates: []},
        instances: [{slot: 0, origin: Vector3.Zero(), timberStart: 0, doorStart: 1, stoneStart: 0, panelStart: 0,
            layout: {halfExtentX: 3, halfExtentZ: 3, ridgeY: 4, panels: [], masonry: []}}],
    })
    const ray = new Ray(new Vector3(0, 9, 0), new Vector3(0, -1, 0), 8)
    assert.equal(batch.findOccluders(ray), true)
    view.x = 1
    assert.equal(batch.findOccluders(ray), false)
    view.x = 0
    ray.length = 1
    assert.equal(batch.findOccluders(ray), false)
    assert.deepEqual(batch.timberCutout.candidates, [])
    batch.findOccluders()
    assert.deepEqual(batch.timberCutout.candidates, [0])
})

async function loadBuildingLayouts() {
    const {Matrix, Vector2, Vector3, VertexBuffer} = await import('@babylonjs/core/index.js')
    const dependencies = {
        '@babylonjs/core': {Matrix, Vector2, Vector3, VertexBuffer},
        '@/babylon/materials': {MaterialEnum1: Object.fromEntries(
            ['WOOD_2', 'WOOD_3', 'ROOF_TILE', 'STEEL_1'].map((name, i) => [name, {uv: new Vector2(i, 0)}]))},
        [appearanceModule]: appearance,
        '../statics/staticVariation': load('src/babylon/world/statics/staticVariation.ts'),
    }
    const layouts = 'src/babylon/world/buildings/'
    dependencies['./buildingWear'] = load(layouts + 'buildingWear.ts', dependencies)
    dependencies['./slateRoof'] = load(layouts + 'slateRoof.ts', dependencies)
    dependencies['./humanHouseLayout'] = load(layouts + 'humanHouseLayout.ts', dependencies)
    dependencies['../stonePathLayout'] = load('src/babylon/world/stonePathLayout.ts')
    dependencies['../stonePathRenderer'] = {pavingStoneMatrix: () => Matrix.Identity()}
    dependencies['../terrainContactShadow'] = {contactShadowFalloff: () => 0, CONTACT_SHADOW_STRENGTH: 0}
    dependencies['./buildingGeometry'] = load(layouts + 'buildingGeometry.ts', dependencies)
    return {Matrix, Vector3, ...dependencies['./buildingWear'], ...dependencies['./slateRoof'],
        ...dependencies['./humanHouseLayout'], ...dependencies['./buildingGeometry'],
        ...load(layouts + 'humanShelterLayout.ts', dependencies), ...load(layouts + 'mausoleumLayout.ts', dependencies)}
}

test('building details reduce geometry without moving the footprint, roof, windows or hinges', async () => {
    const {createHumanHouse, createHumanShelter, createMausoleum, createBuildingFloor, slatePanelGeometry, HOUSE_PART, Vector3, Matrix}
        = await loadBuildingLayouts()
    const source = require('../src/babylon/world/buildings/slatePanel.json')
    const levels = ['high', 'medium', 'low']
    const panels = levels.map(level => slatePanelGeometry(source, level))
    assert.equal(panels[0], source)
    assert.deepEqual(panels.map(p => p.indices.length / 3), [168, 56, 28])
    for (const panel of panels) {
        assert.equal(panel.positions.length, panel.exposure.length * 3)
        assert.equal(panel.uvs.length, panel.exposure.length * 2)
        for (let i = 0; i < panel.indices.length; i += 3) {
            const [a, b, c] = panel.indices.slice(i, i + 3).map(n => Vector3.FromArray(panel.positions, n * 3))
            assert(Vector3.Cross(b.subtract(a), c.subtract(a)).lengthSquared() > 1e-10)
        }
    }
    const floors = levels.map(level => createBuildingFloor(4, 4, .24, .56, level))
    assert(floors[0].paving.length > floors[1].paving.length && floors[1].paving.length > floors[2].paving.length)
    for (const floor of floors) {
        const area = floor.paving.reduce((sum, {stone: s}) => sum + (s.right - s.left) * (s.back - s.front), 0)
        assert(area > 4.8 ** 2 * .94 && area <= 4.8 ** 2)
        assert.deepEqual(floor.shadows, floors[0].shadows)
    }
    for (const facing of ['+X', '-X', '+Z', '-Z']) {
        const options = {seed: 37, facing, precision: 5, porch: false}
        const variants = [
            level => createHumanHouse(options, level),
            level => createHumanHouse({...options, logWalls: true, width: 4}, level),
            level => createHumanShelter({...options, width: 3, depth: 2}, level),
            level => createMausoleum(facing, 37, level),
        ]
        for (const generate of variants) {
            const original = generate('high')
            let previous = Infinity
            for (const [i, level] of levels.entries()) {
                const layout = generate(level)
                for (const key of ['halfExtentX', 'halfExtentZ', 'ridgeY', 'doorHinge', 'secondHinge', 'door', 'win', 'roofSnow']) {
                    assert.deepEqual(layout[key], original[key])
                }
                assert.deepEqual(layout.panels.map(m => [...m.m]), original.panels.map(m => [...m.m]))
                const parts = [...layout.shell, ...(layout.doorParts ?? [])]
                if (level !== 'high') assert(!parts.some(p => p.kind === HOUSE_PART.log && p.detail !== 0))
                if (layout.win && level === 'low' && layout.shell.some(p => p.kind === HOUSE_PART.log)) {
                    const local = Matrix.RotationY(-layout.yaw)
                    for (const part of layout.shell.filter(p => p.kind === HOUSE_PART.log)) {
                        const {m} = part.matrix.multiply(local)
                        if (Math.abs(m[14] - layout.depth / 2) > 1e-4) continue
                        for (const opening of [layout.win, layout.door]) {
                            const x = Math.abs(m[12] - opening.x), y = m[13] - opening.y
                            assert(x + 1e-5 >= (Math.abs(m[4]) + opening.width) / 2
                                || y + Math.abs(m[1]) / 2 <= 1e-5 || y - Math.abs(m[1]) / 2 >= opening.height - 1e-5)
                        }
                    }
                }
                const faces = parts.length * 12 + layout.masonry.length * (i === 0 ? 28 : 12)
                    + layout.panels.length * panels[i].indices.length / 3 + (layout.windows?.length ?? 0) * 2
                    + (layout.secondHinge ? floors[i].paving.length * 24 : 0)
                assert(faces < previous, level + ' should reduce the triangle count')
                previous = faces
            }
        }
    }
})

test('human houses and shelters retain their default shape and generate deterministic skew and debris', async () => {
    const {Matrix, Vector3, HOUSE_PART, createHumanHouse, createHumanShelter} = await loadBuildingLayouts()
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
        assert.equal(create({...preset, roofTone: 'paleClay'}).roofTone, 3)
        assert.deepEqual(original.panels.map(m => [...m.m]), rough.panels.map(m => [...m.m]))
        assert.equal(original.shell.filter(p => p.kind === HOUSE_PART.floor).length, create === createHumanHouse ? 2 : 0)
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
    for (const facing of ['+X', '-X', '+Z', '-Z']) {
        const cabin = createHumanHouse({...preset, facing, width: 4, logWalls: true, roofTone: 'slateGray'})
        assert.equal(cabin.width, 4)
        assert.equal(cabin.depth, 3)
        assert.equal(cabin.door.x, 0)
        assert(cabin.chimney && cabin.windows.length && cabin.panels.length)
        const logs = cabin.shell.filter(part => part.kind === HOUSE_PART.log)
        assert(logs.length > 0)
        for (let i = 0; i < logs.length; i += 2) {
            assert.equal(logs[i].seed, logs[i + 1].seed)
            assert.equal(logs[i].detail, -logs[i + 1].detail)
            assert(logs[i].matrix.determinant() > 0)
            for (const part of [logs[i], logs[i + 1]]) {
                for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
                    const v = Vector3.TransformCoordinates(new Vector3(x, y, z), part.matrix)
                    const run = Math.abs(facing.endsWith('X') ? v.x : v.z)
                    const roof = cabin.ridgeY - run * (cabin.ridgeY - cabin.eaveY) / (cabin.depth / 2)
                    assert(v.y < roof, 'log corners must stay under the roof')
                }
            }
        }
    }
    const panel = require('../src/babylon/world/buildings/slatePanel.json')
    assert.equal(panel.positions.length, panel.exposure.length * 3)
    assert.equal(panel.uvs.length, panel.exposure.length * 2)
    assert(Math.max(...panel.indices) < panel.exposure.length)
    const styles = new Set()
    for (let seed = 1; seed <= 4; seed++) {
        const house = createHumanHouse({seed})
        styles.add(house.style)
        // Include the underside of the entrance hood and the projecting rafter ends.
        for (const part of house.shell.filter(p => p.kind === HOUSE_PART.roof)) {
            const m = part.matrix.m
            const radius = axis => (Math.abs(m[axis]) + Math.abs(m[axis + 4]) + Math.abs(m[axis + 8])) / 2
            if (Math.abs(m[12]) - radius(0) >= house.door.width / 2 || m[14] + radius(2) <= house.depth / 2) continue
            assert(m[13] - radius(1) > house.door.y + house.door.height, 'the open door must clear the eaves')
        }
        const slope = house.panels[0].m
        const rise = slope[9] / slope[10]
        const ridgeZ = slope[14] - slope[10] / 2
        for (const p of house.shell) {
            if (![HOUSE_PART.planks, HOUSE_PART.plaster, HOUSE_PART.fieldstone, HOUSE_PART.timber].includes(p.kind)) continue
            for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) {
                const v = Vector3.TransformCoordinates(new Vector3(x, y + (y > 0 ? x * p.detail : 0), z), p.matrix)
                if (Math.abs(v.x) > house.roofLength / 2) continue
                assert(v.y < house.ridgeY - Math.abs(v.z - ridgeZ) * rise + 0.012, 'walls must fit under both slopes')
            }
        }
        const triangles = house.panels.length * panel.indices.length / 3 + house.masonry.length * 28
            + (house.shell.length + house.doorParts.length) * 12 + house.windows.length * 2
        assert(triangles < 6000, 'house with porch, floor and chimney stays within the geometry budget')
        for (const facing of ['+X', '-X', '+Z', '-Z']) {
            const turned = createHumanHouse({seed, facing, precision: 1, damage: 5})
            assert.equal(turned.panels.length, house.panels.length)
            assert(turned.panels.every(m => m.determinant() > 0))
            for (const side of [0, 2]) {
                const right = Vector3.TransformCoordinates(new Vector3(0.5, 0, 0), turned.panels[side])
                const left = Vector3.TransformCoordinates(new Vector3(-0.5, 0, 0), turned.panels[side + 1])
                assert(Vector3.Distance(right, left) < 1e-6, 'adjacent slate panels must meet without overlap')
            }
            const decks = turned.panels.slice(4).map(matrix => Matrix.Invert(matrix))
            for (const p of turned.shell.filter(part => part.kind === HOUSE_PART.roofPlaster)) {
                for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
                    const top = Vector3.TransformCoordinates(new Vector3(x, 0.5 + x * p.detail, z), p.matrix)
                    assert(decks.some(inverse => {
                        const local = Vector3.TransformCoordinates(top, inverse)
                        // The panel origin sits 0.255 deck thicknesses above the deck.
                        return Math.abs(local.x) <= 0.5 && Math.abs(local.z) <= 0.5 && local.y < -0.26 && local.y > -1.25
                    }), 'dormer plaster must end within its roof deck')
                }
            }
            assert.equal(turned.door.width, 1.30)
            assert.equal(turned.door.x, 0)
        }
    }
    assert.equal(styles.size, 4)
    for (const [facing, dx, dz] of [['+X', 1, 0], ['-X', -1, 0], ['+Z', 0, 1], ['-Z', 0, -1]]) {
        for (const [width, depth, roofPitch, overhang] of [[3, 2, 4, 0.12], [2, 3, 11, 0.32], [18, 14, 30, 0.7]]) {
            const shed = createHumanShelter({width, depth, facing, roofPitch, overhang, precision: 4, damage: 3})
            assert.equal(shed.damage, 3)
            assert.equal(shed.halfExtentX, width / 2)
            assert.equal(shed.halfExtentZ, depth / 2)
            if (width <= 3) assert.equal(shed.panels.length, 1)
            const pitch = roofPitch * Math.PI / 180
            const span = (dx ? depth : width) + overhang * 2
            const run = ((dx ? width : depth) + overhang * 2) / Math.cos(pitch)
            const columns = Math.ceil(span / 4)
            assert.equal(shed.panels.length, columns * Math.ceil(run / 4))
            const edge = (matrix, x, z) => Vector3.TransformCoordinates(new Vector3(x, 0, z), matrix)
            for (const [i, matrix] of shed.panels.entries()) {
                const m = matrix.m
                assert(m[9] < 0 && dx * m[8] + dz * m[10] < 0, 'slate lips point away from the high side')
                assert(Math.abs(Math.atan2(-m[9], Math.hypot(m[8], m[10])) - pitch) < 1e-6)
                if (i % columns) assert(Vector3.Distance(edge(shed.panels[i-1], 0.5, 0), edge(matrix, -0.5, 0)) < 1e-6)
                if (i >= columns) assert(Vector3.Distance(edge(shed.panels[i-columns], 0, 0.5), edge(matrix, 0, -0.5)) < 1e-6)
            }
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

async function loadCampGeometry() {
    const core = await import('@babylonjs/core/index.js')
    const server = '../../server/darkenlight_server/src/world/'
    const dwellings = load(server + 'buildings/primitiveDwelling.ts')
    const geometry = load('src/babylon/world/statics/primitiveCampGeometry.ts', {
        '@babylonjs/core': core,
        '@game/world/buildings/primitiveDwelling': dwellings,
        '@game/world/statics/primitiveCamp': load(server + 'statics/primitiveCamp.ts', {'../buildings/buildingAppearance': appearance}),
        './lanternFrame': {},
        './campProps': load('src/babylon/world/statics/campProps.ts', {
            '@babylonjs/core': core,
            './campProps.json': {default: require('../src/babylon/world/statics/campProps.json')},
        }),
    })
    return {...geometry, core, dwellings}
}

test('camp props have aligned vertex attributes, valid faces and a bounded cost per instance', async () => {
    const {buildPrimitiveCampGeometry, CAMP_CERAMIC_SURFACE, core} = await loadCampGeometry()
    for (const [type, budget] of [[361, 800], [362, 500], [363, 300], [364, 500], [365, 160], [367, 650], [368, 2000],
        [369, 1750], [370, 1950], [371, 210], [372, 370]]) {
        const {data, colors, uvs, parts} = buildPrimitiveCampGeometry(type, 0, 9, false, type >= 369)
        assert(data.indices.length > 0 && data.indices.length <= 3 * budget)
        assert.equal(data.positions.length, parts.length * 3)
        assert.equal(uvs.length, parts.length * 2)
        assert.equal(colors.length, parts.length * 4)
        assert(data.normals.every(Number.isFinite) && uvs.every(Number.isFinite) && colors.every(Number.isFinite))
        if (type === 367) assert(colors.some((value, i) => i % 4 === 3 && value === CAMP_CERAMIC_SURFACE))
        for (let i = 0; i < data.indices.length; i += 3) {
            const [a, b, c] = data.indices.slice(i, i + 3).map(index => core.Vector3.FromArray(data.positions, 3 * index))
            assert(core.Vector3.Cross(b.subtract(a), c.subtract(a)).lengthSquared() > 1e-14)
        }
    }
})

test('fern thatch and ground cover share the camp vertex layout at every detail level', async () => {
    const {buildPrimitiveCampGeometry} = await loadCampGeometry()
    for (const [type, variant, budgets] of [[355,0,[3900,2800,1800]], [360,0,[2600,1800,950]],
        [372,0,[370,300,180]], [372,1,[240,185,90]]]) {
        let triangles = Infinity
        for (const [level, sides] of [9,6,4].entries()) {
            const {data, colors, parts, uvs} = buildPrimitiveCampGeometry(type, variant, sides, false, true)
            assert(data.indices.length > 0 && data.indices.length / 3 < triangles)
            triangles = data.indices.length / 3
            assert(triangles <= budgets[level], `camp ${type} variant ${variant}, ${sides} sides: ${triangles} triangles`)
            assert(data.positions.every(Number.isFinite) && data.normals.every(Number.isFinite))
            assert.equal(data.positions.length, parts.length * 3)
            assert.equal(colors.length, parts.length * 4)
            assert.equal(uvs.length, parts.length * 2)
        }
    }
})

test('camp skins stay in their cutout groups and use less geometry at lower detail', async () => {
    const {buildPrimitiveDwellingGeometry, CAMP_PAINTED_LEATHER, core, dwellings} = await loadCampGeometry()
    for (const woodland of [false, true]) for (const type of [dwellings.PRIMITIVE_LODGE, dwellings.PRIMITIVE_TENT, dwellings.PRIMITIVE_TEEPEE]) {
        let budget = type === dwellings.PRIMITIVE_TEEPEE ? 3500 : 10500
        for (const sides of [9, 6, 4]) {
            const {data, parts, colors, uvs} = buildPrimitiveDwellingGeometry(type, sides, true, woodland)
            assert.equal(colors.some((value, i) => i % 4 === 3 && value === 7), woodland)
            assert(data.indices.length / 3 < budget)
            budget = data.indices.length / 3
            assert.equal(data.positions.length, parts.length * 3)
            assert.equal(colors.length, parts.length * 4)
            assert.equal(uvs.length, parts.length * 2)
            assert(data.normals.every(Number.isFinite))
            assert(parts.includes(0) && parts.includes(8) && parts.includes(16))
            assert(parts.some((part, i) => part >= 16 && colors[i*4+3] === CAMP_PAINTED_LEATHER))
            for (let i = 0; i < data.indices.length; i += 3) {
                const [a, b, c] = data.indices.slice(i, i + 3)
                assert(parts[a] >= 0 && parts[a] < 32 && parts[a] === parts[b] && parts[a] === parts[c])
                const p = core.Vector3.FromArray(data.positions, 3*a)
                const u = core.Vector3.FromArray(data.positions, 3*b).subtractInPlace(p)
                const v = core.Vector3.FromArray(data.positions, 3*c).subtractInPlace(p)
                assert(core.Vector3.Cross(u, v).lengthSquared() > 1e-14, 'degenerate dwelling triangle')
            }
        }
    }
})
