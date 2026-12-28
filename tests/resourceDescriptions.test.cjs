const assert = require('node:assert/strict')
const {test} = require('node:test')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

function loadModule(path, dependencies) {
    const context = {exports: {}, require: name => {
        assert.ok(name in dependencies, `Unexpected dependency: ${name}`)
        return dependencies[name]
    }}
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText, context)
    return context.exports
}

test('only equal essence rolls merge and the strongest roll sorts first', () => {
    const {Item} = loadTsWithStubs('src/data/items/item.ts', {
        '@game/world/equipmentDecorations': loadTsWithStubs('../../server/darkenlight_server/src/world/equipmentDecorations.ts'),
        '@game/character/items/codebook/armorsCodebook': {LeatherArmorModelIds: {}},
    })
    const {InventoryManager: inv} = loadTsWithStubs('src/data/inventoryManager.ts', {
        '@game/character/items/itemContainer': loadTsWithStubs('../../server/darkenlight_server/src/character/items/itemContainer.ts'),
        '@/data/items/consumablesCodebook': {ConsumablesCodebook: {isItemPotion: () => false}},
    })
    const essence = (id, value) => Item.fromData({id, tp: 'R', cb: 2101, atts: {essenceValue: value, qty: 1}})
    const weak = essence(1, 5), strong = essence(2, 7)
    inv.inventory = [weak, strong]
    inv.sortInventory()
    assert.equal(inv.inventory[0], strong)
    assert.equal(inv.canMergeResourceItem(weak), false)
    assert.equal(inv.canMergeResourceItem(weak, [weak, strong, essence(3, 5)]), true)
})

test('every resource has a localized description and potion tooltips show exact recovery amounts', () => {
    const jewels = loadModule('../../server/darkenlight_server/src/character/items/codebook/jewelsCodebook.ts', {})
    const enchantments = loadTsWithStubs('../../server/darkenlight_server/src/character/items/enchantments.ts')
    const drops = loadModule('../../server/darkenlight_server/src/character/items/essenceDrops.ts', {
        './enchantments': enchantments, './equipmentDrops': {},
    })
    const {ResourcesCodebookData} = loadModule('../../server/darkenlight_server/src/character/items/codebook/resourcesCodebook.ts', {})
    const resources = [...ResourcesCodebookData.map(item => item.id), ...jewels.gemstones.keys()]
    for (const locale of ['cs', 'en']) {
        const messages = JSON.parse(fs.readFileSync(`src/i18n/locales/${locale}_items.json`, 'utf8'))
        const t = (key, params = {}) => {
            const value = key.split('.').reduce((value, part) => value?.[part], messages)
            assert.equal(typeof value, 'string', `Missing ${locale} translation: ${key}`)
            return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name]))
        }
        const i18n = {t, getLocale: () => locale}
        const descriptions = loadModule('src/data/items/resourceDescriptions.ts', {'@/i18n': i18n,
            '@game/character/items/codebook/jewelsCodebook': jewels})
        const item = loadModule('src/data/items/item.ts', {
            '@game/world/equipmentDecorations': loadTsWithStubs('../../server/darkenlight_server/src/world/equipmentDecorations.ts'),
            '@/i18n': i18n, './consumablesCodebook': {},
            './weaponEffect': loadModule('src/data/items/weaponEffect.ts', {}),
            '@game/character/items/codebook/armorsCodebook': {LeatherArmorModelIds: {body: 1, head: 2, arms: 3, legs: 4}},
        })
        const tooltip = loadModule('src/vue/views/inventory/itemTooltip.ts', {
            '@/i18n': i18n, '@/data/items/item': item, '@/data/items/resourceDescriptions': descriptions,
            '@game/character/items/codebook/jewelsCodebook': jewels,
            '@/data/items/enchantmentColors': loadModule('src/data/items/enchantmentColors.ts', {}),
            '@/data/items/mealBonuses': loadModule('src/data/items/mealBonuses.ts', {'@/i18n': i18n}),
            '@game/game/mechanics/constants': loadModule('../../server/darkenlight_server/src/game/mechanics/constants.ts', {}),
            '@game/character/items/enchantments': enchantments,
            '@game/character/items/essenceDrops': drops,
            '@game/character/items/codebook/weaponsCodebook': loadModule('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts', {}),
            '@game/game/spells/spellTiming': loadTsWithStubs('../../server/darkenlight_server/src/game/spells/spellTiming.ts'),
        })
        const essences = Object.values(drops.essencePools).flat()
        assert.equal(essences.length, 108)
        for (const {kind, tier, cbId, range} of essences) {
            const key = `essence-${kind}-${tier}`
            const drop = {id: 1, cb: cbId, tp: 'R', name: key, img: 'resources/essences/' + key,
                atts: {essenceKind: kind, essenceValue: 6.5, qty: 1}}
            const resource = item.Item.fromData(drop)
            assert.equal(resource.name, messages.items.resources[key])
            assert.equal(resource.essenceValue, 6.5)
            const info = tooltip.getItemTooltipData(resource)
            assert.equal(info.name, messages.items.resources[key])
            assert.ok(fs.existsSync('public/' + resource.imgUrl), key)
            assert.equal(info.description, messages.items.essenceDescriptions[kind])
            assert.doesNotMatch(info.description, /tier|\bT[1-3]\b|\{.*\}/i)
            assert.equal(info.bonusRows.length, 1)
            assert.equal(info.bonusRows[0].kind, kind)
            const bounds = info.essenceRange
            assert.equal(bounds.label, messages.items.essenceRange)
            assert.equal(tooltip.getItemTooltipData(drop).essenceRange.value, bounds.value)
            for (const limit of range) assert.ok(bounds.value.includes(limit.toLocaleString(locale)), key)
            if (kind === 'fireResistance' && tier === 2) assert.equal(bounds.value, locale === 'cs' ? '+15 až +30\u00a0%' : '+15 to +30%')
            if (kind === 'skillCooldown') assert.equal(bounds.value, locale === 'cs' ? '-20 až -30\u00a0%' : '-20 to -30%')
            if (kind === 'vitality' && tier === 3) assert.equal(bounds.value, locale === 'cs' ? '+12 až +24\u00a0HP' : '+12 to +24\u00a0HP')
            if (kind === 'clumsiness') assert.match(bounds.value, /-10…-20\s*% \/ -1…-2/)
            if (kind === 'fireDamage') assert.equal(info.bonusRows[0].value, locale === 'cs' ? '+6,5\u00a0%' : '+6.5%')
        }
        for (const piece of jewels.JewelsCodebookData) {
            assert.ok(fs.existsSync('public/images/items/' + piece.url + '.png'))
            const gear = item.Item.fromData({id: 1, cb: piece.id, tp: 'J', slot: piece.slot, name: piece.name,
                atts: {mdef: piece.mdef, stones: piece.initialStones().join(',')}})
            assert.equal(gear.name, messages.items.jewels[piece.name])
            const info = tooltip.getItemTooltipData(gear)
            assert.equal(info.essenceRange, null)
            assert.equal(info.bonusRows.length, 0)
            assert.equal(info.jewelStats.defense, piece.mdef)
            assert.equal(info.jewelStats.stones.length, piece.sockets)
            assert.equal(info.jewelStats.stones.filter(s => s.bonus).length, piece.preset.length)
        }
        const percent = locale === 'cs' ? '\u00a0%' : '%'
        for (const [id, stat] of [[1102, 'HP'], [1112, 'MP'], [1122, 'ST']]) {
            const necklace = tooltip.getItemTooltipData({tp: 'J', name: 'Necklace',
                atts: {mdef: 4, stones: `${id},${id}`, fireResistance: 10}})
            assert.equal(necklace.jewelStats.stones.length, 2)
            for (const {bonus} of necklace.jewelStats.stones) {
                assert.equal(bonus.flat, '+4 ' + stat)
                assert.equal(bonus.percent, '+2' + percent + ' ' + stat)
            }
            assert.equal(necklace.bonusRows.length, 1)
            assert.equal(necklace.bonusRows[0].kind, 'fireResistance')
        }
        for (const id of resources) {
            const description = descriptions.getResourceDescription(id)
            assert.ok(description?.length > 10, `${locale} resource ${id}`)
            assert.equal(tooltip.getItemTooltipData({cbType: 'R', cbId: id, name: 'Resource', atts: new Map()}).description, description)
            assert.equal(tooltip.getItemTooltipData({tp: 'R', cb: id, name: 'Resource', atts: {}}).description, description)
        }
        for (const baseId of [1001, 1011, 1021]) {
            for (let tier = 0; tier < 3; tier++) {
                assert.ok(descriptions.getResourceDescription(baseId + tier).includes(String((tier + 1) * 25)))
            }
        }
        assert.equal(descriptions.getResourceDescription(999999), null)
        assert.equal(tooltip.getItemTooltipData({tp: 'W', cb: 101, name: 'Sword', atts: {}}).description, null)
    }
})
