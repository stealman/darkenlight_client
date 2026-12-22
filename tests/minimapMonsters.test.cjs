const assert = require('node:assert/strict')
const {test} = require('node:test')
const {createCanvas} = require('@napi-rs/canvas')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('minimap tracks known off-camera mobs without revealing terrain while the player stands still', t => {
    const canvas = createCanvas(100, 100)
    global.document = {getElementById: () => canvas}
    t.after(() => { delete global.document })
    const monsters = new Map()
    const combatColors = loadTsWithStubs('src/gui/combatColors.ts')
    const {MiniMap} = loadTsWithStubs('src/utils/minimap.ts', {
        vue: {ref: value => ({value})},
        '@/gui/combatColors': combatColors,
        '@game/world/mapExploration': loadTsWithStubs('../../server/darkenlight_server/src/world/mapExploration.ts'),
        '@/data/myPlayer': {MyPlayer: {worldId: 1, myChar: {pos: {x: 100, z: 100}}}},
        '@/data/worldDataManager': {WorldDataManager: {worldDataMap: new Map([[1, {worldSize: 200}]])}},
        '@/babylon/monsters/monsterManager': {MonsterManager: {monsters, visibleMonsters: new Set()}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {dungeonEntrances: []}},
        '@/babylon/world/terrainManager': {TerrainManager: {seaWaterLevel: 0}},
        '@/data/partyManager': {PartyManager: {state: {value: null}}},
        '@/data/storyManager': {StoryManager: {npcQuestMarkers: new Map(), mineNestTargets: []}},
        '@/settings/settings': {Settings: {hud: {minimap: true}}},
    })
    MiniMap.terrain = {canvas: createCanvas(200, 200), setWorld() {}, paintView() {}, drawWorldEdge() {}}
    const pixel = (x, y) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data]
    MiniMap.updateMiniMap()
    const background = pixel(92, 50)
    const pos = {x: 130, z: 70}
    const enemy = {pos, insideView: false, getRelationToMyPlayer: () => 'ENEMY',
        dangerColor: combatColors.getMonsterDangerColor(0.2)}
    monsters.set(1, enemy)
    monsters.set(2, {pos: {x: 70, z: 130}, getRelationToMyPlayer: () => 'NEUTRAL'})
    MiniMap.updateMiniMap(true)
    assert.deepEqual(pixel(92, 50), [255, 224, 76, 255])
    assert.deepEqual(pixel(7, 50), [170, 170, 170, 255])
    assert.equal(MiniMap.exploration.isRevealed(1, pos.x, pos.z), false)
    enemy.dangerColor = combatColors.getMonsterDangerColor(3)
    MiniMap.updateMiniMap(true)
    assert.deepEqual(pixel(92, 50), [220, 32, 50, 255])
    pos.z = 130
    MiniMap.updateMiniMap(true)
    assert.deepEqual(pixel(92, 50), background)
    assert.deepEqual(pixel(50, 7), [220, 32, 50, 255])
    monsters.clear()
    MiniMap.updateMiniMap(true)
    assert.deepEqual(pixel(50, 7), background)
})
