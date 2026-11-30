const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')

function load(file, dependencies) {
    const exports = {}
    const compiled = ts.transpileModule(readFileSync(join(__dirname, '../src', file), 'utf8'), {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText
    new Function('exports', 'require', compiled)(exports, name => dependencies[name] ?? {})
    return exports
}

test('male and female equipment tuning remains independent through switches, saves and reloads', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {loadEquipmentModifierConfig, getPreviewPairedModifiers} = load('adminUtils/equipmentModifierConfig.ts', {'@babylonjs/core': core})
    const maleUrl = '/admin-utils/equipment-modifiers.json'
    const femaleUrl = '/admin-utils/equipment-modifiers-female.json'
    const files = Object.fromEntries([maleUrl, femaleUrl].map(url => [url,
        JSON.parse(readFileSync(join(__dirname, '../public' + url), 'utf8'))]))
    const originalMale = structuredClone(files[maleUrl])
    const originalFetch = global.fetch
    global.fetch = async (url, options) => {
        assert.ok(files[url], url)
        if (options?.method === 'PUT') files[url] = JSON.parse(options.body)
        return {ok: true, json: async () => structuredClone(files[url])}
    }
    try {
        const equipment = new Map(), pauldrons = new Map()
        const male = await loadEquipmentModifierConfig(equipment, pauldrons)
        const female = await loadEquipmentModifierConfig(equipment, pauldrons, 'female')
        equipment.get(1000).position.x = 12
        female.record(1000)
        getPreviewPairedModifiers('legs', 1300).left.position.z = 7
        female.record(1300, 'legs')
        male.activate()
        assert.equal(equipment.get(1000).position.x, originalMale.equipment[1000].position.x)
        assert.notEqual(getPreviewPairedModifiers('legs', 1300).left.position.z, 7)
        female.activate()
        assert.equal(equipment.get(1000).position.x, 12)
        assert.equal(getPreviewPairedModifiers('legs', 1300).left.position.z, 7)
        await female.save()
        assert.deepEqual(files[maleUrl], originalMale)
        await loadEquipmentModifierConfig(equipment, pauldrons, 'female')
        assert.equal(equipment.get(1000).position.x, 12)
        assert.equal(getPreviewPairedModifiers('legs', 1300).left.position.z, 7)
    } finally {
        global.fetch = originalFetch
    }
})

test('base hair fitting survives reload and preserves other saved offsets', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {loadEquipmentModifierConfig} = load('adminUtils/equipmentModifierConfig.ts', {'@babylonjs/core': core})
    const original = JSON.parse(readFileSync(join(__dirname, '../public/admin-utils/equipment-modifiers.json'), 'utf8'))
    let saved = structuredClone(original)
    const originalFetch = global.fetch
    global.fetch = async (_url, options) => {
        if (options?.method === 'PUT') saved = JSON.parse(options.body)
        return {ok: true, json: async () => structuredClone(saved)}
    }
    try {
        const config = await loadEquipmentModifierConfig(new Map(), new Map())
        const first = config.getHair()
        first.position.x += 0.25
        config.recordHair(first)
        config.recordHairColorId(6)
        await config.save()
        const loaded = await loadEquipmentModifierConfig(new Map(), new Map())
        assert.ok(loaded.getHair().position.equals(first.position))
        assert.deepEqual(saved.hair[2], original.hair[2])
        assert.equal(loaded.getHairColorId(), 6)
        const copy = loaded.getHair()
        copy.position.x = 999
        assert.notEqual(loaded.getHair().position.x, 999, 'reading a fitting cannot mutate unsaved config')
        for (const key of ['equipment', 'pauldrons', 'legs', 'weaponAttachment']) assert.deepEqual(saved[key], original[key])
    } finally {
        global.fetch = originalFetch
    }
})
