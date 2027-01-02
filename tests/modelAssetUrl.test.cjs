const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { createHash } = require('node:crypto')
const { test } = require('node:test')
const ts = require('typescript')
const { collectDevelopmentModelLodUrls, collectModelAssets } = require('../build/modelAssets.cjs')
const root = path.resolve(__dirname, '..')
const assets = collectModelAssets(path.join(root, 'public/models'))
const context = { exports: {}, __MODEL_ASSET_URLS__: assets.urls, location: { origin: 'https://darkenlight.net' } }
const compile = file => ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText
vm.runInNewContext(compile('src/babylon/modelAssetUrl.ts'), context)

test('all model resources use content-hashed URLs, replacing manual dates without changing external URLs', () => {
    for (const url of ['/models/monsters/skeletons/skeleton-warrior.gltf', '/models/human/human_male.glb', '/models/equip/armors/plate_armor.jpg', '/models/draco/draco_decoder_gltf.wasm']) {
        const target = context.exports.modelAssetUrl(url)
        assert.match(target, /^\/model-assets\/.*\.[a-f0-9]{16}\.[a-z0-9]+$/)
        assert.equal(context.exports.modelAssetUrl(url + '?v=old'), target)
        assert.equal(context.exports.modelAssetUrl('https://darkenlight.net' + url), target)
        assert.equal(context.exports.modelAssetUrl(target), target)
        assert.equal(context.exports.modelAssetUrl('https://other.example' + url), 'https://other.example' + url)
    }
    for (const url of ['data:abc', 'blob:abc', '/missing.glb']) assert.equal(context.exports.modelAssetUrl(url), url)
    for (const asset of assets.files) {
        const hash = createHash('sha256').update(asset.source).digest('hex').slice(0, 16)
        assert.ok(asset.fileName.includes(`.${hash}.`))
    }
})

test('model LOD is scoped to its scene and uses available variants in development and release', () => {
    const original = '/models/monsters/kobolds/kobold-leader.gltf'
    const lod2 = '/models/monsters/kobolds/kobold-leader_lod2.gltf'
    const lod3 = '/models/monsters/kobolds/kobold-leader_lod3.gltf'
    const texture = '/models/monsters/kobolds/kobold-leader.jpg'
    const developmentUrls = collectDevelopmentModelLodUrls(path.join(root, 'public/models'))
    assert.equal(developmentUrls[lod2], lod2)
    assert.equal(developmentUrls[lod3], lod3)
    assert.equal(developmentUrls[original], undefined)

    for (const manifest of [developmentUrls, assets.urls]) {
        const urls = {...manifest}
        const scope = {exports: {}, __MODEL_ASSET_URLS__: urls, location: context.location}
        vm.runInNewContext(compile('src/babylon/modelAssetUrl.ts'), scope)
        const {modelAssetUrl, setSceneModelLod} = scope.exports
        const game = {}, preview = {}
        const base = manifest[original] ?? original
        assert.equal(modelAssetUrl(original, game), base)
        setSceneModelLod(game, 2)
        assert.equal(modelAssetUrl(original + '?v=old', game), manifest[lod2])
        assert.equal(modelAssetUrl(original, preview), base)
        assert.equal(modelAssetUrl(texture, game), manifest[texture] ?? texture)
        setSceneModelLod(game, 3)
        assert.equal(modelAssetUrl(original, game), manifest[lod3])
        assert.equal(modelAssetUrl('/models/human/human_male.glb', game), manifest['/models/human/human_male_lod3.glb'])
        for (const lod of [2, 3]) {
            setSceneModelLod(game, lod)
            for (const model of ['human/human_male_hair_1', 'human/human_male_head_1',
                'human/human_female_hair_1', 'human/human_female_head_1', 'equip/armors/plate-male-cuirass',
                'equip/armors/plate-male-pauldron', 'equip/armors/plate-male-helmet',
                'equip/armors/plate-female-cuirass', 'equip/armors/plate-female-pauldron', 'equip/armors/plate-female-helmet',
                'equip/armors/mail-male-cuirass', 'equip/armors/mail-male-helmet',
                'equip/armors/mail-female-cuirass', 'equip/armors/mail-female-helmet', 'equip/armors/pauldron-chain',
                'equip/armors/male-armor-leather', 'equip/armors/female-armor-leather', 'equip/armors/pauldron-leather']) {
                const file = `/models/${model}`
                const variant = manifest[`${file}_lod${lod}.glb`]
                assert.ok(variant, file)
                assert.equal(modelAssetUrl(`${file}.glb`, game), variant)
            }
        }
        for (const item of ['armors/helmet-leather', 'armors/male-leg-leather', 'armors/male-armor-plate',
            'weapons/swords/medieval-swords', 'weapons/axes/medieval-axes', 'weapons/maces/medieval-maces',
            'weapons/polearms/medieval-polearms', 'weapons/bows/medieval-bows', 'weapons/magic/medieval-magic']) {
            const equipment = `/models/equip/${item}`
            assert.ok(manifest[`${equipment}_lod2.glb`])
            assert.equal(modelAssetUrl(`${equipment}.glb?v=old`, game), manifest[`${equipment}_lod2.glb`])
        }
        assert.equal(modelAssetUrl(lod2, game), manifest[lod2])
        delete urls[lod3]
        assert.equal(modelAssetUrl(original, game), base)
        setSceneModelLod(game, 1)
        assert.equal(modelAssetUrl(original, game), base)
    }
})

for (const set of ['plate-male', 'plate-female', 'mail-male', 'mail-female']) test(`${set} stays within the per-piece triangle limits at each detail level`, () => {
    for (const [piece, limits] of Object.entries({
        cuirass: [1500, 950, 560], pauldron: [750, 475, 280],
        helmet: set.startsWith('plate-') ? [552, 354, 205] : [700, 440, 260],
    })) {
        for (const [level, suffix] of ['', '_lod2', '_lod3'].entries()) {
            const model = piece === 'pauldron' && set.startsWith('mail-') ? 'pauldron-chain' : `${set}-${piece}`
            const file = `${model}${suffix}.glb`
            const data = fs.readFileSync(path.join(root, 'public/models/equip/armors', file))
            const gltf = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)))
            const triangles = gltf.meshes.flatMap(mesh => mesh.primitives)
                .reduce((sum, p) => sum + gltf.accessors[p.indices].count / 3, 0)
            assert.ok(triangles > 0 && triangles <= limits[level], `${file}: ${triangles}`)
        }
    }
})

for (const [set, names] of Object.entries({
    swords: ['broadsword', 'falchion', 'greatsword', 'longsword', 'saber', 'two-handed-sword'],
    axes: ['battleaxe', 'bearded-hand-axe', 'double-bit-hand-axe', 'greataxe', 'handaxe', 'large-battleaxe'],
    maces: ['lightmace', 'priest-crown-mace', 'priest-flanged-mace', 'priest-warhammer', 'warhammer', 'warmace'],
    polearms: ['bardiche', 'guard-spear', 'halberd', 'huntingspear'],
    magic: ['airstaff', 'airwand', 'crystalstaff', 'crystalwand', 'earthstaff', 'earthwand', 'firestaff', 'firewand', 'lightstaff', 'lightwand'],
    bows: ['battlebow', 'huntingbow', 'rangerbow', 'recurvebow'],
})) test(`medieval ${set} keep ${names.length} individually usable meshes within the triangle budget`, () => {
    const directory = `/models/equip/weapons/${set}/`
    const wooden = set === 'bows' || set === 'magic'
    const materials = wooden
        ? ['wooden', 'cherrywood', 'mahogany', 'ebony', 'elven', 'ethereal']
        : ['steel', 'pyroxide', 'geonite', 'mythril', 'chaotite', 'silver']
    for (const material of materials) {
        assert.ok(assets.urls[`${directory}${material}.jpg`])
    }
    for (const [suffix, budget] of [['', 1000], ['_lod2', 560]]) {
        const url = assets.urls[`${directory}medieval-${set}${suffix}.glb`]
        const {source} = assets.files.find(asset => asset.url === url)
        const gltf = JSON.parse(source.subarray(20, 20 + source.readUInt32LE(12)))
        assert.deepEqual(gltf.nodes.map(node => node.name).sort(), names)
        const material = gltf.materials[0]
        const pbr = material.pbrMetallicRoughness
        const textures = [
            [pbr.baseColorTexture, materials[0] + '.jpg'],
            [material.normalTexture, 'normal.jpg'],
        ]
        if (wooden) {
            assert.equal(assets.urls[directory + 'metallic-roughness.jpg'], undefined)
            assert.equal(pbr.metallicRoughnessTexture, undefined)
            assert.equal(pbr.metallicFactor, 0)
            assert.equal(pbr.roughnessFactor, 1)
            assert.equal(gltf.textures.length, 2)
        } else {
            textures.push([pbr.metallicRoughnessTexture, 'metallic-roughness.jpg'])
        }
        for (const [texture, filename] of textures) {
            const image = gltf.images[gltf.textures[texture.index].source]
            assert.equal(new URL(image.uri, `https://assets.test${url}`).pathname, assets.urls[directory + filename])
        }
        for (const node of gltf.nodes) {
            const mesh = gltf.meshes[node.mesh]
            assert.equal(mesh.primitives.length, 1, node.name)
            const [primitive] = mesh.primitives
            const count = gltf.accessors[primitive.indices].count
            assert.ok(count > 0 && count % 3 === 0 && count / 3 <= budget, node.name)
            assert.ok(gltf.accessors[primitive.attributes.TEXCOORD_0], node.name)
        }
    }
})

test('only changed files change URLs, and glTF references follow changed textures and buffers', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darkenlight-assets-test-'))
    try {
        fs.writeFileSync(path.join(dir, 'mesh.bin'), 'mesh')
        fs.writeFileSync(path.join(dir, 'tex.png'), 'texture-v1')
        fs.writeFileSync(path.join(dir, 'model.gltf'), JSON.stringify({ buffers: [{ uri: 'mesh.bin' }], images: [{ uri: 'tex.png' }, { uri: 'data:abc' }] }))
        const first = collectModelAssets(dir)
        fs.utimesSync(path.join(dir, 'mesh.bin'), new Date(), new Date())
        assert.deepEqual(collectModelAssets(dir).urls, first.urls)
        fs.writeFileSync(path.join(dir, 'tex.png'), 'texture-v2')
        const second = collectModelAssets(dir)
        assert.equal(first.urls['/models/mesh.bin'], second.urls['/models/mesh.bin'])
        assert.notEqual(first.urls['/models/tex.png'], second.urls['/models/tex.png'])
        assert.notEqual(first.urls['/models/model.gltf'], second.urls['/models/model.gltf'])
        const model = JSON.parse(second.files.find(f => f.url === second.urls['/models/model.gltf']).source)
        const modelUrl = 'https://assets.test' + second.urls['/models/model.gltf']
        assert.equal(new URL(model.images[0].uri, modelUrl).pathname, second.urls['/models/tex.png'])
        assert.equal(new URL(model.buffers[0].uri, modelUrl).pathname, second.urls['/models/mesh.bin'])
        assert.ok(!model.images[0].uri.startsWith('/'), 'Babylon concatenates dependency URIs to the model directory')
        assert.equal(model.images[1].uri, 'data:abc')
        fs.unlinkSync(path.join(dir, 'mesh.bin'))
        assert.throws(() => collectModelAssets(dir), /Missing model dependency/)
    } finally { fs.rmSync(dir, { recursive: true }) }
})

test('rewriting GLB references preserves chunk lengths, alignment and binary payload', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darkenlight-glb-test-'))
    try {
        const json = Buffer.from(JSON.stringify({ images: [{ uri: 'tex.png' }] }))
        const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20)
        json.copy(padded)
        const header = Buffer.alloc(20)
        header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4)
        header.writeUInt32LE(20 + padded.length + 12, 8)
        header.writeUInt32LE(padded.length, 12); header.writeUInt32LE(0x4e4f534a, 16)
        const tail = Buffer.from([4, 0, 0, 0, 0x42, 0x49, 0x4e, 0, 1, 2, 3, 4])
        fs.writeFileSync(path.join(dir, 'model.glb'), Buffer.concat([header, padded, tail]))
        fs.writeFileSync(path.join(dir, 'tex.png'), 'texture')
        const result = collectModelAssets(dir)
        const out = result.files.find(f => f.url === result.urls['/models/model.glb']).source
        assert.equal(out.readUInt32LE(8), out.length)
        const length = out.readUInt32LE(12)
        assert.equal(length % 4, 0)
        assert.deepEqual(out.subarray(20 + length), tail)
        const uri = JSON.parse(out.subarray(20, 20 + length)).images[0].uri
        assert.equal(new URL(uri, 'https://assets.test' + result.urls['/models/model.glb']).pathname, result.urls['/models/tex.png'])
    } finally { fs.rmSync(dir, { recursive: true }) }
})

test('Babylon hooks cover implicitly loaded textures and scripts', () => {
    const Tools = { PreprocessUrl: url => url, ScriptPreprocessUrl: url => url }
    const DracoCompression = {}
    vm.runInNewContext(compile('src/babylon/installModelAssetUrls.ts'), {
        exports: {},
        require: name => ({
            '@babylonjs/core/Misc/tools': { Tools },
            '@babylonjs/core/Meshes/Compression/dracoCompression': { DracoCompression },
            './modelAssetUrl': context.exports,
        })[name],
    })
    assert.equal(Tools.PreprocessUrl('/models/monsters/skeletons/skeleton-warrior.jpg'), assets.urls['/models/monsters/skeletons/skeleton-warrior.jpg'])
    const {wasmUrl, wasmBinaryUrl} = DracoCompression.Configuration.decoder
    assert.equal(Tools.ScriptPreprocessUrl(wasmUrl), assets.urls['/models/draco/draco_decoder_gltf.js'])
    assert.equal(Tools.ScriptPreprocessUrl(wasmBinaryUrl), assets.urls['/models/draco/draco_decoder_gltf.wasm'])
})
