const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')
const vue = require('vue')
const {parse, compileScript, compileTemplate} = require('@vue/compiler-sfc')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

function openPanel(recycling) {
    const sent = []
    const window = new EventTarget()
    const {NpcInteractionManager} = loadTsWithStubs('src/data/npcInteractionManager.ts', {
        '@/network/connector': {Connector: {sendMessage: msg => sent.push(structuredClone(msg))}},
        '@/network/messages': loadTsWithStubs('src/network/messages.ts'),
    })
    const inventory = [{id: 1}, {id: 2}, {id: 3}, {id: 4}]
    const dependencies = {
        vue: {...vue, onMounted: fn => fn(), onUnmounted: () => {}},
        '@/data/inventoryManager': {InventoryManager: {inventory}},
        '@/data/npcInteractionManager': {NpcInteractionManager},
        '@/gui/goldManager': {GoldManager: {formatGoldAmount: String}},
        '@/vue/views/inventory/itemTooltip': {getItemStackCount: () => null},
        '@/settings/settings': {Settings: {isPhoneOrTablet: () => false}},
    }
    const filename = 'src/vue/views/npc/NpcSellPanel.vue'
    const {descriptor} = parse(readFileSync(join(__dirname, '..', filename), 'utf8'))
    const script = compileScript(descriptor, {id: 'panel'})
    assert.deepEqual(compileTemplate({filename, id: 'panel', source: descriptor.template.content,
        compilerOptions: {bindingMetadata: script.bindings}}).errors, [])
    const {outputText} = ts.transpileModule(script.content, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
    })
    const exports = {}
    new Function('exports', 'require', 'window', outputText)(exports, name => dependencies[name] ?? {}, window)
    const panel = exports.default.setup({npcId: 7, recycling}, {expose() {}, emit() {}})
    panel.saleBag.value = {canAdd: () => true}
    function reply(data) {
        const event = recycling ? 'ui:npc-recycling-result' : 'ui:npc-sell-result'
        window.dispatchEvent(new CustomEvent(event, {detail: {npcId: 7, requestId: sent.at(-1).d.requestId, ...data}}))
    }
    return {panel, sent, reply}
}

test('only offered backpack items move into recycling, with totals by material and a single submission', () => {
    const {panel, sent, reply} = openPanel(true)
    assert.equal(sent[0].t, 90)
    const offers = [101, 101, 201, 201].map((id, i) => ({id: i + 1, material: {id, quantity: i + 1}}))
    reply({offers: offers.slice(0, 3).concat({id: 5, material: offers[3].material}), recycled: false})
    assert.deepEqual(panel.availableItems.value.map(item => item.id), [1, 2, 3])
    for (let i = 0; i < 3; i++) panel.activateSlot('inventory', 0, {})
    assert.deepEqual(panel.materials.value, [{id: 101, quantity: 3}, {id: 201, quantity: 3}])
    panel.activateSlot('sale', 1, {})
    assert.equal(panel.materials.value[0].quantity, 1)
    panel.confirmSelection()
    panel.confirmSelection()
    assert.equal(sent.length, 2)
    assert.deepEqual(sent[1], {t: 90, d: {id: 7, requestId: 2, itemIds: [1, 3]}})
    reply({offers: [offers[1]], recycled: true})
    assert.equal(panel.saleEntries.value.length, 0)
    assert.deepEqual(panel.availableItems.value.map(item => item.id), [2])
    assert.deepEqual(panel.displayedMaterials.value, [{id: 101, quantity: 1}, {id: 201, quantity: 3}])
    panel.activateSlot('inventory', 0, {})
    assert.deepEqual(panel.displayedMaterials.value, [{id: 101, quantity: 2}])
})

test('ordinary sale still confirms quoted gold and quantity', () => {
    const {panel, sent, reply} = openPanel(false)
    const offers = [{id: 1, price: 18, quantity: 1}]
    reply({offers, sold: false})
    assert.equal(panel.availableItems.value.length, 4)
    panel.activateSlot('inventory', 0, {})
    assert.equal(panel.total.value, 18)
    panel.confirmSelection()
    assert.deepEqual(sent[1], {t: 81, d: {id: 7, requestId: 2, items: offers}})
})
