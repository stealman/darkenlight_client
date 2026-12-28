const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')
const {ref, computed} = require('vue')
const {parse, compileScript, compileTemplate, compileStyle} = require('@vue/compiler-sfc')
const armorsModule = {exports: {}}
const armorSource = readFileSync(join(__dirname, '../../../server/darkenlight_server/src/character/items/codebook/armorsCodebook.ts'), 'utf8')
new Function('exports', ts.transpileModule(armorSource, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText)(armorsModule.exports)
const {ArmorsCodebookData, ArmorCategories} = armorsModule.exports
const {WeaponsCodebookData, WeaponCategories, metalWeaponMaterials, isSpellWeapon} = loadTsWithStubs('../../server/darkenlight_server/src/character/items/codebook/weaponsCodebook.ts')
const hairPalette = require('../src/babylon/character/hairPalette.json')
const {NpcRobeBodyTypes, isNpcRobeBodyType} = loadTsWithStubs('../../server/darkenlight_server/src/npc/npcRobe.ts')

const filename = 'src/vue/views/gm/NpcDetailsDialog.vue'
const {descriptor} = parse(readFileSync(join(__dirname, '..', filename), 'utf8'))
const messagesAst = ts.createSourceFile('messages.ts', readFileSync(join(__dirname, '../src/network/messages.ts'), 'utf8'), ts.ScriptTarget.Latest, true)
const messageClass = messagesAst.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'GMNpcAction')
const GMNpcAction = new Function(ts.transpileModule(messageClass.getText(messagesAst).replace(/^export /, ''),
    {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText + ';return GMNpcAction')()

test('GM artisan editor compiles with a shared tier selector', () => {
    compileScript(descriptor, {id: 'npc-crafting-levels'})
    assert.deepEqual(compileTemplate({source: descriptor.template.content, filename, id: 'npc-crafting-levels'}).errors, [])
    for (const style of descriptor.styles) assert.deepEqual(compileStyle({source: style.content, filename, id: 'npc-crafting-levels'}).errors, [])
})

function createNpcEditor() {
    let saved
    const {gmEntityCommands: manager} = loadTsWithStubs('src/gm/gmEntityCommands.ts', {
        vue: {ref},
        '@/network/messages': {GMNpcAction},
        '@/network/connector': {Connector: {sendMessage(message) {
            // Match the worker boundary: Vue proxies must not reach postMessage.
            const cloned = structuredClone(message)
            assert.equal(cloned.t, 1007)
            assert.equal(cloned.d.action, 'UPDATE')
            saved = cloned.d.data
        }}},
    })
    const models = new Proxy({}, {get: () => ({modelId: 1})})
    const editor = new Function('ref', 'computed', 'useI18n', 'GMManager', 'EquipSlotModelsCb', 'ArmorsCodebookData', 'ArmorCategories', 'WeaponsCodebookData', 'WeaponCategories', 'weaponMetals', 'isSpellWeapon', 'hairPalette', 'defineExpose',
        'NpcRobeBodyTypes', 'isNpcRobeBodyType',
        descriptor.scriptSetup.content.replace(/^import .*$/gm, '') + '\nreturn {openDialog, saveDetails, features, artisanTier, createFeature, npcGender, hairTypeId, hairColorId, vendorIndividualItemOptions, guardEquipment}')(
        ref, computed, () => ({t: key => key}), manager, models, ArmorsCodebookData, ArmorCategories, WeaponsCodebookData, WeaponCategories, metalWeaponMaterials, isSpellWeapon, hairPalette, () => {},
        NpcRobeBodyTypes, isNpcRobeBodyType)
    return {manager, editor, save() { editor.saveDetails(); return saved }}
}

test('changing a guard uniform keeps the patrol, saves only the weapon and reopens with the selected metal', () => {
    const {manager, editor, save} = createNpcEditor()
    const patrolPoints = [{x: 4, z: 7}]
    manager.selectNpcForEditing({id: 2, name: 'Guard', type: 'guard', spawn: {x: 5, z: 5},
        equipment: {body: {modelId: 1000, materialId: 1}, weapon: {modelId: 10, materialId: 1}},
        guard: {kind: 'fighter', materialId: 1, level: 2, patrolPoints}})
    editor.openDialog()
    const weapon = {modelId: 520, materialId: 3}
    editor.guardEquipment.value = {kind: 'archer', materialId: 4, weapon}
    editor.hairTypeId.value = 5
    editor.hairColorId.value = 10
    const saved = save()
    assert.deepEqual(saved.equipment, {weapon})
    assert.deepEqual(saved.guard.patrolPoints, patrolPoints)
    assert.equal(saved.guard.level, 2)
    manager.selectNpcForEditing(saved)
    editor.openDialog()
    assert.deepEqual(editor.guardEquipment.value, {kind: 'archer', materialId: 4, weapon})
    assert.equal(editor.hairTypeId.value, 5)
    assert.equal(editor.hairColorId.value, 10)
})

test('GM selection, dialog editing, save and reopening retain the artisan tier and default missing tiers to one', () => {
    const {manager, editor, save} = createNpcEditor()
    const magic = editor.vendorIndividualItemOptions.stavesAndWands
    assert.equal(new Set(magic.map(option => option.value)).size, 60)
    const arcaneStaff = magic.find(option => option.label === 'items.weapons.ebony-arcanestaff')
    assert.equal(arcaneStaff.value, '549:4')
    assert.equal(arcaneStaff.codebookId, 725)
    assert.equal(editor.vendorIndividualItemOptions.leatherArmor.length, 20)
    assert.ok(editor.vendorIndividualItemOptions.metalArmor.every(option => !option.isLeather))
    const original = {id: 1, name: 'Artisan', spawn: {x: 5, z: 5}, type: 'common', artisanTier: 3,
        features: [
            {type: 'crafting', settings: {itemCategories: ['weapons', 'potions']}},
            {type: 'vendor', settings: {itemCategories: ['leatherArmor'], leatherArmorMaterials: ['wolf-leather']}},
            {type: 'repairer', settings: {itemCategories: ['leatherArmor']}},
        ]}
    manager.selectNpcForEditing(original)
    editor.openDialog()
    assert.equal(editor.npcGender.value, 'M')
    assert.equal(editor.hairTypeId.value, 1)
    assert.equal(editor.hairColorId.value, 1)
    editor.npcGender.value = 'F'
    editor.hairTypeId.value = 4
    editor.hairColorId.value = 8
    const settings = editor.features.value[0].settings
    assert.equal(editor.artisanTier.value, 3)
    assert.deepEqual(settings, {itemCategories: ['weapons', 'potions']})
    assert.deepEqual(editor.features.value[1].settings.leatherArmorMaterials, ['wolf-leather'])
    assert.deepEqual(editor.features.value[2].settings, {itemCategories: ['leatherArmor']})
    editor.features.value[1].settings.leatherArmorMaterials.push('common-leather')
    editor.features.value[0].settings.itemCategories.push('jewels')
    editor.features.value[1].settings.itemCategories.push('stavesAndWands', 'jewels')
    editor.features.value[1].settings.individualItems.stavesAndWands.push(arcaneStaff.codebookId)
    editor.features.value[2].settings.itemCategories.push('bows')
    editor.artisanTier.value = 4
    assert.deepEqual(original.features[2].settings.itemCategories, ['leatherArmor'])
    const saved = save()
    assert.equal(saved.gender, 'F')
    assert.equal(saved.hairTypeId, 4)
    assert.equal(saved.hairColorId, 8)
    assert.equal(saved.artisanTier, 4)
    assert.deepEqual(saved.features[0].settings, {itemCategories: ['weapons', 'potions', 'jewels']})
    assert.ok(saved.features[1].settings.itemCategories.includes('jewels'))
    assert.deepEqual(saved.features[1].settings.leatherArmorMaterials, ['wolf-leather', 'common-leather'])
    assert.deepEqual(saved.features[2].settings, {itemCategories: ['leatherArmor', 'bows']})
    manager.selectNpcForEditing(saved)
    editor.openDialog()
    assert.equal(editor.npcGender.value, 'F')
    assert.equal(editor.hairTypeId.value, 4)
    assert.equal(editor.hairColorId.value, 8)
    assert.equal(editor.artisanTier.value, 4)
    assert.deepEqual(editor.features.value[1].settings.individualItems.stavesAndWands, [725])
    assert.deepEqual(editor.features.value[2].settings, {itemCategories: ['leatherArmor', 'bows']})
    delete original.artisanTier
    manager.selectNpcForEditing(original)
    editor.openDialog()
    assert.equal(editor.artisanTier.value, 1)
    assert.deepEqual(editor.createFeature('crafting').settings, {itemCategories: []})
})

test('NPC commands snapshot nested reactive data before it is sent to the worker', () => {
    const source = ref({id: 7, name: 'Renamed', equipment: {head: {modelId: 1, materialId: 2}},
        features: [{type: 'crafting', settings: {itemCategories: ['bows']}}],
        guard: {patrolPoints: [{x: 5, z: 6}]}})
    const command = new GMNpcAction('UPDATE', source.value)
    const snapshot = structuredClone(command)
    source.value.name = 'Later edit'
    source.value.features[0].settings.itemCategories.push('potions')
    assert.equal(snapshot.d.data.name, 'Renamed')
    assert.deepEqual(snapshot.d.data.features[0].settings.itemCategories, ['bows'])
    assert.equal(command.d.data.name, 'Renamed')
    assert.deepEqual(snapshot.d.data.guard.patrolPoints, [{x: 5, z: 6}])
})
