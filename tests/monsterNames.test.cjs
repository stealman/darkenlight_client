const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const names = require('../src/i18n/locales/cs_monsters.json')

test('bestiary shows only recorded kills, grouped by category with a single guard portrait', () => {
    const {bestiaryRows, bestiaryMonsters} = loadTsWithStubs('src/data/monsterCatalog.ts', {
        vue: require('vue'),
        '@/i18n': {getLocale: () => 'cs', t: key => key.split('.').at(-1)},
        '@/i18n/locales/cs_monsters.json': {default: names},
    })
    const rows = bestiaryRows([
        {category: 'Kobolds', damageBonusPercent: 8, kills: [{type: 70, count: 2, locations: ['Lake'], powerRatio: .5}, {type: 71, count: 0}, {type: 72, count: 1}]},
        {category: 'WOLVES', experience: 100},
        {category: 'Guards', kills: [{type: 2001, count: 3, locations: ['Camp'], maxHp: 100}, {type: 2007, count: 4, locations: ['Camp', 'Abbey'], maxHp: 340}]},
        {category: 'ARACHNIDS', kills: [{type: 80, count: 1}]},
    ])
    assert.deepEqual(rows.map(row => row.category), ['ARACHNIDS', 'Guards', 'Kobolds'])
    assert.deepEqual(rows[1].monsters.map(mob => mob.count), [7])
    assert.deepEqual(rows[1].monsters[0].locations, ['Camp', 'Abbey'])
    assert.equal(rows[1].monsters[0].lowestHp, 100)
    assert.equal(rows[1].monsters[0].maxHp, 340)
    assert.equal(rows[2].damageBonusPercent, 8)
    assert.deepEqual(rows[2].monsters, [
        {type: 70, icon: '70', name: names[70], count: 2, locations: ['Lake'], powerRatio: .5},
        {type: 72, icon: '72', name: names[72], count: 1},
    ])
    const kills = Object.keys(names).map(type => ({type: Number(type), count: 1}))
    const portraits = bestiaryMonsters({kills})
    assert.deepEqual(portraits.filter(mob => [4, 6, 7, 8].includes(mob.type)).map(mob => mob.icon), ['4', '4', '4', '4'])
    for (const icon of [...portraits.map(mob => mob.icon), rows[1].monsters[0].icon]) {
        assert.ok(require('node:fs').existsSync(require('node:path').join(__dirname, '../public/images/monsters', icon + '.png')), icon)
    }
})

test('guard labels and catalog names hide levels and preserve personal names', () => {
    for (const [locale, expected] of [['cs', 'Strážný'], ['en', 'Guard']]) {
        const messages = require(`../src/i18n/locales/${locale}.json`)
        const deps = {
            vue: require('vue'),
            '@/babylon/character/character': {default: class {}},
            '@/i18n/locales/cs_monsters.json': {default: names},
            '@/i18n': {t: key => key.split('.').reduce((value, part) => value[part], messages)},
        }
        const {Guard} = loadTsWithStubs('src/babylon/npc/npc.ts', deps)
        const {MonsterCatalog} = loadTsWithStubs('src/data/monsterCatalog.ts', deps)
        const guard = Object.assign(Object.create(Guard.prototype), {name: 'Guard', guardMetadata: {level: 7}})
        assert.equal(guard.getName(), expected)
        guard.name = 'Bereg Kendall'
        assert.equal(guard.getName(), 'Bereg Kendall')
        MonsterCatalog.receive({entries: [{type: 2007, category: 'Guards', name: 'Guard level 7'}], missing: []})
        assert.equal(MonsterCatalog.getName(2007), expected)
    }
})

test('Czech monster names capitalize every word and keep the chosen zombie and bat names', () => {
    for (const name of Object.values(names)) {
        assert.match(name, /^\p{Lu}\p{L}*( \p{Lu}\p{L}*)*$/u)
    }
    assert.deepEqual([50, 51, 52].map(id => names[id]), ['Hnijící Zombie', 'Zombie', 'Znetvořená Zombie'])
    assert.deepEqual([100, 101, 102].map(id => names[id]), ['Obří Netopýr', 'Upíří Netopýr', 'Bleskopýr'])
})

test('monster names follow the active language without replacing server metadata', async () => {
    const vue = require('vue')
    const locale = vue.ref('cs')
    const {MonsterCatalog} = loadTsWithStubs('src/data/monsterCatalog.ts', {
        vue,
        '@/i18n': {getLocale: () => locale.value},
        '@/i18n/locales/cs_monsters.json': {default: names},
    })
    const requested = []
    MonsterCatalog.reset(types => requested.push(...types))
    const label = vue.computed(() => MonsterCatalog.getName(102))
    assert.equal(label.value, 'Bleskopýr')
    await Promise.resolve()
    assert.deepEqual(requested, [102])
    MonsterCatalog.receive({entries: [{type: 102, name: 'Lightning Bat'}, {type: 9999, name: 'New Beast'}], missing: []})
    assert.equal(label.value, 'Bleskopýr')
    assert.equal(MonsterCatalog.getName(9999), 'New Beast')
    locale.value = 'en'
    assert.equal(label.value, 'Lightning Bat')
    locale.value = 'cs'
    assert.equal(label.value, 'Bleskopýr')
})
