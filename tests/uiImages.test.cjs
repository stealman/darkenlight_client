const assert = require('node:assert/strict')
const {test} = require('node:test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {createCanvas, loadImage} = require('@napi-rs/canvas')
const {collectUiImages} = require('../build/uiImages.cjs')

test('build emits deterministic smooth PNGs, retaining transparency and original HUD, armor and gem colors', async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'darkenlight-ui-images-'))
    t.after(() => {
        assert.ok(path.resolve(directory).startsWith(path.join(os.tmpdir(), 'darkenlight-ui-images-')))
        fs.rmSync(directory, {recursive: true})
    })
    const canvas = createCanvas(12, 12)
    const context = canvas.getContext('2d')
    context.fillStyle = '#ff0000'
    context.fillRect(3, 3, 6, 6)
    const entries = ['/images/icons/test.png', '/images/icons/buttons/test.png', '/images/icons/affects/test.png',
        '/images/icons/attributes/test.png', '/images/items/armor/test.png', '/images/items/resources/essences/test.png']
        .map(imagePath => ({imagePath}))
    for (const {imagePath} of entries) {
        const target = path.join(directory, imagePath.slice(1))
        fs.mkdirSync(path.dirname(target), {recursive: true})
        fs.writeFileSync(target, canvas.toBuffer('image/png'))
    }
    const weaponPath = '/images/items/weapons/test.png'
    const weaponFile = path.join(directory, weaponPath.slice(1))
    fs.mkdirSync(path.dirname(weaponFile), {recursive: true})
    fs.writeFileSync(weaponFile, canvas.toBuffer('image/png'))
    const originals = [{imagePath: weaponPath}]
    const versioned = await collectUiImages(directory, [], originals)
    const weaponUrl = versioned.urls[weaponPath]
    assert.deepEqual(versioned.files[0].source, fs.readFileSync(weaponFile))
    context.fillStyle = '#00ff00'
    context.fillRect(0, 0, 1, 1)
    fs.writeFileSync(weaponFile, canvas.toBuffer('image/png'))
    assert.notEqual((await collectUiImages(directory, [], originals)).urls[weaponPath], weaponUrl)
    const result = await collectUiImages(directory, entries)
    assert.deepEqual((await collectUiImages(directory, entries)).urls, result.urls)
    for (const {imagePath} of entries) {
        const urls = result.urls[imagePath]
        assert.equal(typeof urls, 'string')
        for (const url of [urls]) {
            assert.match(url, /^\/assets\/ui-images\/[a-f0-9]{64}\.png$/)
            const file = result.files.find(file => `/${file.fileName}` === url)
            const image = await loadImage(file.source)
            assert.equal(image.width, 12)
            context.clearRect(0, 0, 12, 12)
            context.drawImage(image, 0, 0)
            assert.equal(context.getImageData(0, 0, 1, 1).data[3], 0)
        }
        const smooth = result.files.find(file => `/${file.fileName}` === urls)
        context.clearRect(0, 0, 12, 12)
        context.drawImage(await loadImage(smooth.source), 0, 0)
        assert.deepEqual([...context.getImageData(5, 5, 1, 1).data], imagePath === '/images/icons/test.png' ? [195, 16, 16, 255] : [255, 0, 0, 255])
    }
    await assert.rejects(collectUiImages(directory, [{imagePath: '/missing.png'}]))
})

test('all essence icons have clear edges and an opaque motif in the inventory and on the ground', async () => {
    const root = path.resolve(__dirname, '../public')
    const prefix = '/images/items/resources/essences/'
    const entries = fs.readdirSync(path.join(root, prefix)).filter(name => name.endsWith('.png'))
        .map(name => ({imagePath: prefix + name}))
    const {files} = await collectUiImages(root, entries)
    assert.equal(files.length, 108)
    for (const {source, fileName} of files) {
        const image = await loadImage(source)
        const {width, height} = image
        const ctx = createCanvas(width, height).getContext('2d')
        ctx.drawImage(image, 0, 0)
        const {data} = ctx.getImageData(0, 0, width, height)
        let opaque = 0
        for (let i = 0; i < width * height; i++) {
            if (!data[i * 4 + 3]) continue
            opaque++
            if (i < width || i >= (height - 1) * width || i % width === 0 || i % width === width - 1) {
                assert.fail('Opaque border in ' + fileName)
            }
        }
        assert.ok(opaque > width * height * 0.1 && opaque < width * height * 0.9, fileName)
    }
})

test('production startup maps smooth URLs without converting images', async t => {
    const source = fs.readFileSync(path.join(__dirname, '../src/gui/uiIconManager.ts'), 'utf8')
        .replaceAll('import.meta.env.PROD', 'true').replaceAll('import.meta.env.BASE_URL', "'/game/'")
    const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText
    const exports = {}
    const originalWindow = global.window
    global.window = {location: {href: 'https://example.test/game/'}}
    t.after(() => { global.window = originalWindow })
    const url = '/assets/ui-images/smooth.png'
    const bowUrl = '/assets/ui-images/bow.png'
    const essencePath = 'images/items/resources/essences/essence-fireDamage-1.png'
    const essenceUrl = '/assets/ui-images/transparent-shard.png'
    const pixels = await import('../src/gui/uiImagePixels.mjs')
    new Function('exports', 'require', '__UI_IMAGE_URLS__', '__UI_IMAGE_PATHS__', code)(exports, () => pixels, {
        '/images/icons/test.png': url,
        '/images/items/bows/wooden-hunting-bow.png': bowUrl,
        '/images/monsters/80.png': '/assets/ui-images/spider.png',
        ['/' + essencePath]: essenceUrl,
    }, ['/images/icons/test.png'])
    const manager = exports.UiIconManager
    manager.applyToSubtree = () => {}
    manager.startDomObserver = () => {}
    manager.createProcessedPngUrls = () => assert.fail('Production must not convert images')
    global.document = {documentElement: {}}
    t.after(() => { delete global.document })
    await manager.initialize()
    assert.equal(manager.getUrl('/images/icons/test.png'), url)
    assert.equal(manager.getUrl(`https://example.test/images/icons/test.png`), url)
    assert.equal(manager.getUrl('images/items/bows/wooden-hunting-bow.png'), bowUrl)
    assert.equal(manager.getUrl('/images/monsters/80.png'), '/assets/ui-images/spider.png')
    assert.equal(manager.getUrl(url), url)
    // Babylon receives a relative path, while the inventory can supply an absolute one.
    for (const prefix of ['', '/', '/game/', 'https://example.test/game/']) {
        assert.equal(manager.getUrl(prefix + essencePath), essenceUrl)
    }
    assert.equal(manager.getUrl(essenceUrl), essenceUrl)
})
