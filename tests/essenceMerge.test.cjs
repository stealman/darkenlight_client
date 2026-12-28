const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const vue = require('vue')

test('fusion previews affordable quantities and updates the confirmation after inventory changes', () => {
    const {useEssenceMerge} = loadTsWithStubs('src/vue/views/npc/useEssenceMerge.ts', {
        vue,
        '@/babylon/audio/audioManager': {AudioManager: {playBackpackHandle2() {}}},
        '@/data/inventoryManager': {InventoryManager: {
            getResourceItemsByType: id => [{cbId: id}],
            getTotalResourceItemCountByType: () => 4,
        }},
        '../inventory/itemTooltip': {formatEnchantment: (kind, value) => ({label: kind, value})},
    })
    const merge = vue.reactive(useEssenceMerge())
    const group = {
        cbId: 2112, kind: 'guarding', tier: 1, base: 0.6, maximum: 1, available: 4, gold: 100,
        material: {id: 51, name: 'purity-powder', img: 'resources/purity/purity_powder'},
        options: [
            {quantity: 2, value: 0.625, materialQuantity: 2},
            {quantity: 3, value: 0.65, materialQuantity: 4},
            {quantity: 4, value: 0.675, materialQuantity: 6},
        ],
    }
    merge.receive({quoteId: 5, groups: [group]})
    assert.equal(merge.quote, undefined)
    merge.select(group.cbId)
    assert.equal(merge.result.value, 0.65)
    assert.equal(merge.quote.material.quantity, 4)
    assert.deepEqual(merge.quote.attempt, {quoteId: 5, cbId: 2112, quantity: 3})
    merge.adjust(1)
    assert.equal(merge.quote.material.quantity, 6)
    merge.receive({quoteId: 6, groups: [{...group, available: 2, options: group.options.slice(0, 1)}]})
    assert.equal(merge.result.value, 0.625)
    assert.deepEqual(merge.quote.attempt, {quoteId: 6, cbId: 2112, quantity: 2})
    merge.receive({quoteId: 7, groups: [], merged: {kind: 'guarding', value: 0.625}})
    assert.equal(merge.quote, undefined)
    assert.equal(merge.success.value, 0.625)
})
