const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const names = require('../src/i18n/locales/cs_monsters.json')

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
