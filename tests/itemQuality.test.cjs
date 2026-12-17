const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

const messages = JSON.parse(readFileSync(join(__dirname, '../src/i18n/locales/en_items.json'), 'utf8'))
const t = key => key.split('.').reduce((value, part) => value?.[part], messages) ?? key
const {Item, magicWeaponModels} = loadTsWithStubs('src/data/items/item.ts', {
    '@/i18n': {t},
    '@game/character/items/codebook/armorsCodebook': loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/armorsCodebook.ts'),
})

const fromWire = (quality, attributes = {}) => Item.fromData(JSON.parse(JSON.stringify({
    id: 1, cb: 100, tp: 'W', mId: 0, matId: 1, name: 'steel-longsword', img: '', slot: 'weapon',
    atts: {qual: quality, dur: 10, durM: 150, ...attributes},
})))

test('all four schools have localized resistance and enchant labels and reach the weapon effects', () => {
    const {ELEMENTAL_RESISTANCE_KEYS} = loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts')
    for (const element of ELEMENTAL_RESISTANCE_KEYS) {
        const item = fromWire(100, {elementalDamageElement: element, elementalDamagePercent: 15})
        assert.deepEqual(item.elementalEnchant, {element, percent: 15})
        for (const lang of ['cs', 'en']) {
            const labels = require(`../src/i18n/locales/${lang}.json`).character.resistances
            const enchants = require(`../src/i18n/locales/${lang}_items.json`).items.enchantments
            assert.ok(labels[element] && labels.coverage[element])
            assert.ok(enchants[element + 'Damage'] && enchants[element + 'Resistance'])
        }
    }
})

test('inventory and vendor list power and wand speed first, with only elemental specialization as a bonus', () => {
    const {WeaponsCodebookData, getWeaponMagicAttributes} = loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts')
    for (const locale of ['cs', 'en']) {
        const labels = require(`../src/i18n/locales/${locale}.json`)
        const {getWeaponMagicStats, getItemBonusRows, getItemTooltipData} = loadTsWithStubs('src/vue/views/inventory/itemTooltip.ts', {
            '@/data/items/item': {getItemRarity: () => null},
            '@/i18n': {getLocale: () => locale, t: key => key.split('.').reduce((value, part) => value[part], labels)},
            '@game/game/mechanics/constants': loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts'),
            '@game/game/spells/spellTiming': {WAND_CASTING_SPEED_BONUS: 20},
        })
        assert.deepEqual(getWeaponMagicStats({atts: {}, wCat: 'MACE'}), [])
        for (const cb of WeaponsCodebookData.filter(cb => cb.magicPower)) {
            const atts = getWeaponMagicAttributes(cb)
            const vendor = {atts, wCat: cb.category}
            const inventory = getItemTooltipData({cbType: 'W', name: cb.name, atts: new Map(Object.entries(atts)), weaponCategory: cb.category})
            const stats = [{label: labels.character.magicPower, value: String(cb.magicPower)}]
            const percent = locale === 'cs' ? '+20\u00a0%' : '+20%'
            if (cb.category === 'WAND') stats.push({label: labels.character.magicSpeed, value: percent})
            assert.deepEqual(inventory.weaponMagicStats, stats)
            assert.deepEqual(getWeaponMagicStats(vendor), stats)
            const rows = getItemBonusRows(vendor, 'W')
            assert.deepEqual(inventory.bonusRows, rows)
            if (cb.magicPowerSchool === 'arcane') {
                assert.deepEqual(rows, [])
            } else {
                assert.equal(rows.length, 1)
                assert.equal(rows[0].label, labels.character.schoolPower[cb.magicPowerSchool])
                assert.equal(rows[0].value, percent)
            }
        }
    }
})

test('every wand and staff has an inventory icon, localized names and the matching equipment model', () => {
    const {WeaponsCodebookData, isSpellWeapon} = loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts')
    const cs = require('../src/i18n/locales/cs_items.json')
    const variants = WeaponsCodebookData.filter(cb => isSpellWeapon(cb.category))
    assert.equal(variants.length, 60)
    assert.equal(new Set(variants.map(cb => cb.name)).size, 60)
    const schoolNames = {fire: 'Ohně', air: 'Vzduchu', water: 'Vody', nature: 'Přírody'}
    for (const cb of variants) {
        const model = magicWeaponModels.find(model => model.modelId === cb.modelId)
        assert.equal(model.category, cb.category)
        assert.equal(model.label.split(' ')[0].toLowerCase(), cb.magicPowerSchool)
        assert.ok(cb.name.endsWith('-' + model.key.toLowerCase()), cb.name)
        const item = Item.fromData({id: 1, cb: cb.id, tp: 'W', mId: cb.modelId, matId: cb.materialId,
            name: cb.name, img: cb.url, wCat: cb.category, hReq: cb.handsRequired, atts: {qual: 100}})
        assert.equal(item.slotInfo.modelId, cb.modelId)
        assert.ok(cs.items.weapons[cb.name] && messages.items.weapons[cb.name], cb.name)
        const type = cb.category === 'WAND' ? 'Hůlka' : 'Hůl'
        const name = cb.magicPowerSchool === 'arcane' ? 'Kouzelná ' + type : type + ' ' + schoolNames[cb.magicPowerSchool]
        assert.ok(cs.items.weapons[cb.name].endsWith(' ' + name), cb.name)
        assert.equal(item.name, 'Perfect ' + messages.items.weapons[cb.name])
        assert.ok(readFileSync(join(__dirname, '../public', item.imgUrl)).length > 0)
    }
})

test('wire JSON attributes support every quality tier and repair name sorting', () => {
    const cases = [[25, ''], [89, ''], [90, 'Fine '], [94, 'Fine '],
        [95, 'Superior '], [97, 'Superior '], [98, 'Perfect '], [100, 'Perfect ']]
    const items = cases.map(([quality, prefix]) => {
        const item = fromWire(quality)
        assert.equal(item.name, `${prefix}Steel Longsword`)
        return item
    })
    assert.doesNotThrow(() => items.sort((first, second) => (first.name ?? '').localeCompare(second.name ?? '')))
})

test('Map attributes still work and missing or invalid quality has no prefix', () => {
    const item = fromWire(100)
    item.atts = new Map([['qual', 98]])
    assert.equal(item.name, 'Perfect Steel Longsword')
    for (const quality of [undefined, null, 'invalid']) assert.equal(fromWire(quality).name, 'Steel Longsword')
    item.atts = new Map()
    assert.equal(item.name, 'Steel Longsword')
})
