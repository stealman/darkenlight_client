const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

function setupSpawns(usesOutdoorTerrain = () => true) {
    const messages = []
    const {GMSpawns} = loadTsWithStubs('src/gm/GmSpawns.ts', {
        vue: require('vue'),
        '@/babylon/world/terrainManager': {TerrainManager: {usesOutdoorTerrain}},
        '@/network/connector': {Connector: {sendMessage: message => messages.push(structuredClone(message.d))}},
        '@/network/messages': loadTsWithStubs('src/network/messages.ts'),
    })
    return {GMSpawns, messages}
}

test('new spawns default to seven days outdoors and one day indoors', () => {
    let outdoor = true
    const {GMSpawns} = setupSpawns(() => outdoor)
    GMSpawns.onClick(10, 20)
    assert.equal(GMSpawns.selectedSpawn.value.respawnDays, 7)
    assert.equal(GMSpawns.selectedSpawn.value.respawnHours, 0)
    Object.assign(GMSpawns.selectedSpawn.value, {respawnDays: 2, respawnHours: 6})
    GMSpawns.saveCreatedSpawn()

    outdoor = false
    GMSpawns.onClick(30, 40)
    assert.equal(GMSpawns.selectedSpawn.value.respawnDays, 1)
    assert.equal(GMSpawns.selectedSpawn.value.respawnHours, 0)
    GMSpawns.saveCreatedSpawn()

    outdoor = true
    GMSpawns.onClick(50, 60)
    assert.equal(GMSpawns.selectedSpawn.value.respawnDays, 7)
})

test('GM can repeat Create on a new tile with the last submitted spawn settings', () => {
    const {GMSpawns, messages} = setupSpawns()
    const settings = {
        mobGrpId: 60, mobs: [{type: 80, count: 1}, {type: 81, count: 1}], maxCount: 2, respawnDays: 1, respawnHours: 6,
        spawnRange: 3, aggroRange: 0, pursueRange: 18,
    }
    GMSpawns.onClick(10, 20)
    Object.assign(GMSpawns.selectedSpawn.value, settings)
    GMSpawns.saveCreatedSpawn()
    GMSpawns.onClick(30, 40)
    assert.equal(GMSpawns.selectedSpawn.value.id, 0)
    GMSpawns.saveCreatedSpawn()
    assert.deepEqual(messages, [
        {action: 'CREATE', data: {x: 10, z: 20, ...settings}},
        {action: 'CREATE', data: {x: 30, z: 40, ...settings}},
    ])

    GMSpawns.onClick(50, 60)
    GMSpawns.selectedSpawn.value.maxCount = 8
    GMSpawns.selectedSpawn.value = null
    GMSpawns.onClick(70, 80)
    assert.equal(GMSpawns.selectedSpawn.value.maxCount, settings.maxCount)
})

test('editing counts updates the total, copies plain data and clears to random', () => {
    const {GMSpawns, messages} = setupSpawns()
    GMSpawns.onClick(10, 20)
    const spawn = GMSpawns.selectedSpawn.value
    Object.assign(spawn, {id: 5, mobGrpId: 60})
    GMSpawns.setMobCount(80, 2)
    GMSpawns.setMobCount(82, 1)
    GMSpawns.setMobCount(83, 1)
    for (const invalid of [-1, 1.5, 31]) GMSpawns.setMobCount(80, invalid)
    assert.equal(messages.length, 3)
    const mobs = [{type: 80, count: 2}, {type: 82, count: 1}, {type: 83, count: 1}]
    assert.deepEqual(messages[2].data.mobs, mobs)
    assert.equal(messages[2].data.maxCount, 4)
    GMSpawns.startCopy()
    GMSpawns.onClick(11, 25)
    assert.equal(messages[3].action, 'CREATE')
    assert.deepEqual(messages[3].data.mobs, mobs)
    GMSpawns.selectedSpawnAction.value = 'EDIT'
    for (const {type} of mobs) GMSpawns.setMobCount(type, 0)
    assert.deepEqual(messages.at(-1).data.mobs, [])
    assert.equal(messages.at(-1).data.maxCount, 1)
})
