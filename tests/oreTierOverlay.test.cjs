const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')
const vm = require('node:vm')

test('ore labels follow movement and world changes without viewport recalculation', () => {
    let position = {x: 950, z: 990}
    let map = []
    const labels = []
    const hoveredCavernTile = {worldId: null, x: 11, z: 20}
    class Vector3 { set(x,y,z) { Object.assign(this,{x,y,z}) } }
    const viewport = {visibleTileOffsets: [{x:0,z:0},{x:1,z:0}], getPositionOnScreen: p => ({x:p.x,y:p.z})}
    const deps = {
        '@babylonjs/core': {Vector3},
        '@/i18n': {t: key => key},
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => map}},
        '@/data/storyManager': {StoryManager: {oreMiningAvailable: true}},
        '@/gm/GM': {GMManager: {indoorTerrain: {value:true}}, GmTabs: {}},
        '@/data/myPlayer': {MyPlayer: {worldId: 1, myChar: {getWeapon: () => ({hasWeaponTag: () => true}), getPositionRounded: () => position}}},
        '@/controlls/controller': {Controller: {hoveredCavernTile}},
        '@/utils/viewport': {ViewportManager: viewport},
        '@/data/items/item': {WeaponTags: {PICKAXE:'pickaxe'}},
    }
    const exports = {}
    vm.runInNewContext(ts.transpileModule(readFileSync(join(__dirname,'../src/gui/overlay/worldObjectLabels.ts'),'utf8'), {
        compilerOptions: {module:ts.ModuleKind.CommonJS},
    }).outputText, {exports,require: name => deps[name]})
    const ctx = {save(){},restore(){},strokeText(){},fillText:(...args)=>labels.push(args)}
    exports.WorldObjectLabels.onFrame(ctx)
    assert.equal(labels.length,0)
    position = {x:10,z:20}
    map = [];map[11]=[];map[11][20]={deposit:{key:'ore-gold',name:'Gold'},totalHeight:0};map[10]=[];map[10][20]={deposit:{key:'ore-iron',name:'Iron'},totalHeight:0}
    deps['@/data/storyManager'].StoryManager.oreMiningAvailable = false
    exports.WorldObjectLabels.onFrame(ctx)
    assert.equal(labels.length,0)
    deps['@/data/storyManager'].StoryManager.oreMiningAvailable = true
    exports.WorldObjectLabels.onFrame(ctx)
    assert.equal(labels.length,1)
    assert.deepEqual(labels.pop(),['items.resources.ore-iron',10,20])
    hoveredCavernTile.worldId = 1
    exports.WorldObjectLabels.onFrame(ctx)
    assert.deepEqual(labels.splice(0), [['items.resources.ore-iron',10,20], ['items.resources.ore-gold',11,20]])
    position = {x:11,z:20}
    exports.WorldObjectLabels.onFrame(ctx)
    assert.equal(labels.length,1)
    assert.deepEqual(labels.pop(),['items.resources.ore-gold',11,20])
    position = {x:10,z:20}
    const player = deps['@/data/myPlayer'].MyPlayer
    player.myChar.getWeapon = () => undefined
    exports.WorldObjectLabels.onFrame(ctx)
    assert.equal(ctx.fillStyle, '#ffd45a')
    assert.deepEqual(labels.splice(0), [['items.resources.ore-gold',11,20]])
    player.worldId = 2
    exports.WorldObjectLabels.onFrame(ctx)
    assert.equal(labels.length, 0)
    player.worldId = 1
    const gold = map[11][20].deposit
    map[11][20].deposit = undefined
    exports.WorldObjectLabels.onFrame(ctx)
    assert.equal(labels.length, 0)
    map[11][20].deposit = gold
    deps['@/data/myPlayer'].MyPlayer.myChar.className = 'GM'
    deps['@/gm/GM'].GMManager.gmPanelVisible = {value:true}
    exports.WorldObjectLabels.onFrame(ctx)
    assert.deepEqual(labels, [['Iron',10,20], ['Gold',11,20]])
})
