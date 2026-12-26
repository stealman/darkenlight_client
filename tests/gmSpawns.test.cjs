const assert = require('node:assert/strict')
const {test} = require('node:test')
const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

test('GM can repeat Create on a new tile with the last submitted spawn settings', () => {
    const messages = []
    const {GMSpawns} = loadTsWithStubs('src/gm/GmSpawns.ts', {
        vue: require('vue'),
        '@/network/connector': {Connector: {sendMessage: message => messages.push(message.d)}},
        '@/network/messages': loadTsWithStubs('src/network/messages.ts'),
    })
    const settings = {
        mobGrpId: 60, mobTypeId: 81, maxCount: 2, respawnDays: 1, respawnHours: 6,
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
