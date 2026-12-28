const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const enchantmentColors = loadTsWithStubs('src/data/items/enchantmentColors.ts')

const messages = JSON.parse(readFileSync(join(__dirname, '../src/i18n/locales/en_items.json'), 'utf8'))
const t = key => key.split('.').reduce((value, part) => value?.[part], messages) ?? key
const {Item, getOpenEnchantSlots, magicWeaponModels} = loadTsWithStubs('src/data/items/item.ts', {
    '@game/world/equipmentDecorations': loadTsWithStubs('../../server/darkenlight_server/src/world/equipmentDecorations.ts'),
    '@/i18n': {t},
    './weaponEffect': loadTsWithStubs('src/data/items/weaponEffect.ts'),
    '@game/character/items/codebook/armorsCodebook': loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/armorsCodebook.ts'),
})

const fromWire = (quality, attributes = {}) => Item.fromData(JSON.parse(JSON.stringify({
    id: 1, cb: 100, tp: 'W', mId: 0, matId: 1, name: 'steel-longsword', img: '', slot: 'weapon',
    atts: {qual: quality, dur: 10, durM: 150, ...attributes},
})))

test('item icons can read open enchantment slots from wire data and live items', () => {
    const item = fromWire(25, {openEnchantSlots: 2, customEnchantments: 'fireDamage,piercing'})
    assert.equal(item.openEnchantSlots, 2)
    assert.deepEqual(item.customEnchantments, ['fireDamage', 'piercing'])
    item.atts = new Map([['openEnchantSlots', 3], ['customEnchantments', 'lifeDrain']])
    assert.equal(item.openEnchantSlots, 3)
    assert.deepEqual(item.customEnchantments, ['lifeDrain'])
    assert.equal(fromWire(25).openEnchantSlots, 0)
    assert.deepEqual(fromWire(25).customEnchantments, [])
    assert.equal(getOpenEnchantSlots({openEnchantSlots: 'invalid'}), 0)
})

test('elements take priority, then visible effects compete by relative strength with stable ties', () => {
    const fire = {elementalDamageElement: 'fire', elementalDamagePercent: 15}
    const silent = {enchant_weaponDurability: 60, enchant_skillCooldown: 35, enchant_manaEfficiency: 15}
    const effect = atts => fromWire(100, atts).weaponEffect
    assert.equal(effect(silent), undefined)
    assert.deepEqual(effect({...silent, enchant_lifeDrain: 1}), {kind: 'lifeDrain', ratio: .25})
    assert.deepEqual(effect({...fire, enchant_precision: 3}), {element: 'fire', percent: 15})
    assert.deepEqual(effect({...fire, elementalDamagePercent: 0, enchant_lifeDrain: 4, enchant_piercing: 40}), {kind: 'lifeDrain', ratio: 1})
    assert.deepEqual(effect({...fire, elementalDamagePercent: 5, enchant_precision: 9}), {element: 'fire', percent: 5})
    assert.deepEqual(effect({enchant_perfectHitDamage: 105, enchant_precision: 9}), {kind: 'precision', ratio: 2.25})
    assert.deepEqual(effect({...fire, enchant_highGround: 105}), {element: 'fire', percent: 15})
    const map = new Map([['enchant_defense', 3], ['enchant_bleeding', 16]])
    assert.deepEqual(new Item(1, 100, 'W', 0, 1, null, null, map, null, null, [], [], 'weapon').weaponEffect, {kind: 'defense', ratio: 1})
})

test('all four schools have localized resistance and enchant labels and reach the weapon effects', () => {
    const {ELEMENTAL_RESISTANCE_KEYS} = loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts')
    for (const element of ELEMENTAL_RESISTANCE_KEYS) {
        const item = fromWire(100, {elementalDamageElement: element, elementalDamagePercent: 15, enchant_lifeDrain: 4})
        assert.deepEqual(item.weaponEffect, {element, percent: 15})
        for (const lang of ['cs', 'en']) {
            const labels = require(`../src/i18n/locales/${lang}.json`).character.resistances
            const enchants = require(`../src/i18n/locales/${lang}_items.json`).items.enchantments
            assert.ok(labels[element] && labels.coverage[element])
            assert.ok(enchants[element + 'Damage'] && enchants[element + 'Resistance'])
        }
    }
})

test('wand and staff spell enchantments show localized bonuses for wire and inventory items', () => {
    const weapons = loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts')
    const atts = {enchant_skillCooldown: 35, enchant_manaEfficiency: 12, enchant_healingPower: 25, enchant_manaDrain: 2.5,
        enchant_magicPenetration: 12.5}
    assert.equal(fromWire(100, atts).skillCooldownReduction, 35)
    assert.equal(fromWire(100, atts).manaEfficiency, 12)
    for (const locale of ['cs', 'en']) {
        const labels = require(`../src/i18n/locales/${locale}_items.json`)
        const {getItemBonusRows} = loadTsWithStubs('src/vue/views/inventory/itemTooltip.ts', {
            '@game/character/items/essenceDrops': {essencePools: {}},
            '@/data/items/enchantmentColors': enchantmentColors,
            '@/i18n': {getLocale: () => locale, t: key => key.split('.').reduce((value, part) => value[part], labels)},
            '@game/game/mechanics/constants': loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts'),
            '@game/character/items/codebook/weaponsCodebook': weapons,
        })
        const [reduction] = getItemBonusRows({wCat: 'STAFF', atts: {enchant_interferenceReduction: 10}}, 'W')
        assert.equal(reduction.label, 'Interference')
        assert.equal(reduction.value, '-10')
        const [armorReduction] = getItemBonusRows({aCat: 'PLATE', atts: {enchant_interferenceReduction: 3}}, 'A')
        assert.equal(armorReduction.label, 'Interference')
        assert.equal(armorReduction.value, '-3')
        for (const wCat of ['STAFF', 'WAND', 'AXE']) {
            const [bonus, ...spells] = getItemBonusRows({wCat, atts: wCat === 'AXE' ? {enchant_skillCooldown: 35} : atts}, 'W')
            assert.equal(bonus.label, labels.items.enchantments[wCat === 'AXE' ? 'skillCooldown' : 'spellCooldown'])
            assert.equal(bonus.value, locale === 'cs' ? '-35\u00a0%' : '-35%')
            if (wCat === 'AXE') continue
            assert.deepEqual(spells.map(row => row.label), ['manaEfficiency', 'healingPower', 'manaDrain', 'magicPenetration']
                .map(key => labels.items.enchantments[key]))
            assert.deepEqual(spells.map(row => row.value), locale === 'cs'
                ? ['+12\u00a0%', '+25\u00a0%', '+2,5\u00a0%', '+12,5\u00a0%'] : ['+12%', '+25%', '+2.5%', '+12.5%'])
        }
    }
})

test('inventory and vendor list power and wand speed first, with only elemental specialization as a bonus', () => {
    const {WeaponsCodebookData, getWeaponMagicAttributes} = loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts')
    for (const locale of ['cs', 'en']) {
        const labels = require(`../src/i18n/locales/${locale}.json`)
        const {getWeaponMagicStats, getItemTooltipData} = loadTsWithStubs('src/vue/views/inventory/itemTooltip.ts', {
            '@game/character/items/essenceDrops': {essencePools: {}},
            '@/data/items/enchantmentColors': enchantmentColors,
            '@/data/items/item': {getItemRarity: () => null},
            '@/i18n': {getLocale: () => locale, t: key => key.split('.').reduce((value, part) => value[part], labels)},
            '@game/game/mechanics/constants': loadTsWithStubs('../../server/darkenlight_server/src/game/mechanics/constants.ts'),
            '@game/game/spells/spellTiming': loadTsWithStubs('../../server/darkenlight_server/src/game/spells/spellTiming.ts'),
        })
        assert.deepEqual(getWeaponMagicStats({atts: {}, wCat: 'MACE'}), [])
        const perfect = {atts: {matk: 12 * 1.15, qual: 98}, wCat: 'WAND'}
        const power = locale === 'cs' ? '13,8' : '13.8'
        assert.equal(getWeaponMagicStats(perfect)[0].value, power)
        assert.equal(getWeaponMagicStats({atts: new Map(Object.entries(perfect.atts)), weaponCategory: 'WAND'})[0].value, power)
        if (locale === 'cs') assert.equal(getWeaponMagicStats(perfect)[1].label, 'Rychlost čarování')
        const armor = {qual: 90, pdef: 3.566666666666667}
        const rating = locale === 'cs' ? '3,6' : '3.6'
        assert.equal(getItemTooltipData({tp: 'A', name: 'armor', atts: armor}).armorStats.pdef, rating)
        assert.equal(getItemTooltipData({cbType: 'A', name: 'armor', atts: new Map(Object.entries(armor))}).armorStats.pdef, rating)
        assert.equal(getItemTooltipData({tp: 'W', name: 'sword', atts: {qual: 90, patk: 8 * 1.05}}).weaponAttack,
            locale === 'cs' ? '8,4' : '8.4')
        for (const cb of WeaponsCodebookData.filter(cb => cb.magicPower)) {
            const atts = {...getWeaponMagicAttributes(cb), speed: cb.speed}
            const vendor = getItemTooltipData({tp: 'W', name: cb.name, atts, wCat: cb.category})
            const inventory = getItemTooltipData({cbType: 'W', name: cb.name, atts: new Map(Object.entries(atts)), weaponCategory: cb.category})
            const stats = [{label: labels.character.magicPower, value: String(cb.magicPower)}]
            const percent = locale === 'cs' ? '+20\u00a0%' : '+20%'
            if (cb.category === 'WAND') stats.push({label: labels.character.magicSpeed, value: locale === 'cs' ? '+30\u00a0%' : '+30%'})
            assert.deepEqual(inventory.weaponMagicStats, stats)
            assert.equal(inventory.weaponSpeed, 900)
            assert.deepEqual(vendor, inventory)
            const rows = vendor.bonusRows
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

test('physical weapons have matching slots, icons and Czech and English names in all materials', () => {
    const {WeaponsCodebookData, isSpellWeapon} = loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts')
    const cs = require('../src/i18n/locales/cs_items.json')
    const weapons = WeaponsCodebookData.filter(cb => !isSpellWeapon(cb.category))
    assert.equal(new Set(weapons.map(cb => cb.modelId)).size, 24)
    assert.equal(new Set(weapons.map(cb => cb.url)).size, 24 * 6)
    for (const cb of weapons) {
        const item = Item.fromData({id: 1, cb: cb.id, tp: 'W', mId: cb.modelId, matId: cb.materialId,
            name: cb.name, img: cb.url, wCat: cb.category, hReq: cb.handsRequired, atts: {qual: 100}})
        assert.equal(item.slotInfo.modelId, cb.modelId)
        assert.equal(item.isTwoHanded(), cb.handsRequired === 2, cb.name)
        assert.ok(cs.items.weapons[cb.name] && messages.items.weapons[cb.name], cb.name)
        assert.equal(item.name, 'Perfect ' + messages.items.weapons[cb.name])
        assert.ok(readFileSync(join(__dirname, '../public', item.imgUrl)).length > 0)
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
