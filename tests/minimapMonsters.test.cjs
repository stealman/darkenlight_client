const assert = require('node:assert/strict')
const {test} = require('node:test')
const {createCanvas} = require('@napi-rs/canvas')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('minimap tracks known off-camera mobs only on explored terrain while the player stands still', t => {
    const canvas = createCanvas(100, 100)
    global.document = {getElementById: () => canvas}
    t.after(() => { delete global.document })
    const monsters = new Map()
    const myChar = {pos: {x: 100, z: 100}, className: 'FIGHTER'}
    const combatColors = loadTsWithStubs('src/gui/combatColors.ts')
    const {MiniMap} = loadTsWithStubs('src/utils/minimap.ts', {
        vue: {ref: value => ({value})},
        '@/gui/combatColors': combatColors,
        '@game/world/mapExploration': loadTsWithStubs('../../server/darkenlight_server/src/world/mapExploration.ts'),
        '@/data/myPlayer': {MyPlayer: {worldId: 1, myChar}},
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
    assert.deepEqual(pixel(50, 50), [86, 170, 255, 255], 'the player marker is blue')
    const background = Buffer.from(canvas.data())
    const unexplored = pixel(92, 50)
    const explored = [16, 18, 22, 255] // #101216 under the transparent test terrain
    const pos = {x: 130, z: 70}
    const enemy = {pos, insideView: false, getRelationToMyPlayer: () => 'ENEMY',
        dangerColor: combatColors.getMonsterDangerColor(0.2)}
    monsters.set(1, enemy)
    monsters.set(2, {pos: {x: 70, z: 130}, getRelationToMyPlayer: () => 'NEUTRAL'})
    MiniMap.updateMiniMap(true)
    assert.deepEqual(canvas.data(), background)
    assert.equal(MiniMap.exploration.isRevealed(1, pos.x, pos.z), false)
    myChar.className = 'GM'
    MiniMap.updateMiniMap(true)
    assert.deepEqual(pixel(92, 50), [255, 224, 76, 255])
    assert.deepEqual(pixel(7, 50), [170, 170, 170, 255])
    myChar.className = 'FIGHTER'
    MiniMap.exploration.reveal(1, 200, pos.x, pos.z)
    MiniMap.updateMiniMap(true)
    assert.deepEqual(pixel(92, 50), [255, 224, 76, 255])
    assert.deepEqual(pixel(7, 50), unexplored)
    enemy.dangerColor = combatColors.getMonsterDangerColor(3)
    MiniMap.updateMiniMap(true)
    assert.deepEqual(pixel(92, 50), [220, 32, 50, 255])
    pos.z = 130
    MiniMap.updateMiniMap(true)
    assert.deepEqual(pixel(92, 50), explored)
    assert.deepEqual(pixel(50, 7), unexplored)
    MiniMap.exploration.reveal(1, 200, pos.x, pos.z)
    MiniMap.updateMiniMap(true)
    assert.deepEqual(pixel(50, 7), [220, 32, 50, 255])
    monsters.clear()
    MiniMap.updateMiniMap(true)
    assert.deepEqual(pixel(50, 7), explored)

    // The boundary between tiles 119 and 120 cuts through the marker.
    const before = Buffer.from(canvas.data())
    pos.x = 119.51
    pos.z = 101
    monsters.set(1, enemy)
    MiniMap.updateMiniMap(true)
    assert.deepEqual(canvas.data(), before, 'a hidden monster leaves no partial dot on explored terrain')
    const fog = pixel(64, 34)
    pos.x = 119.49
    MiniMap.updateMiniMap(true)
    assert.notDeepEqual(canvas.data(), before)
    assert.deepEqual(pixel(64, 34), fog, 'the outline stays inside explored terrain')
})
