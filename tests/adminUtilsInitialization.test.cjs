const assert = require('node:assert/strict')
const {test} = require('node:test')
const {withModuleServer} = require('./withModuleServer.cjs')

test('adminUtils imports before mounting without entering the runtime equipment/audio cycle', async () => {
    await withModuleServer(async server => {
        const admin = await server.ssrLoadModule('/src/adminUtils/adminUtils.ts')
        assert.equal(typeof admin.mountAdminUtils, 'function')
        // These modules must wait for mountAdminUtils to initialize Renderer.
        const loaded = [...server.moduleGraph.idToModuleMap.entries()]
            .filter(([, module]) => module.ssrModule)
            .map(([id]) => id.replaceAll('\\', '/'))
        for (const file of ['babylon/item/equipManager.ts', 'babylon/audio/audioManager.ts', 'network/connector.ts']) {
            assert.equal(loaded.some(id => id.endsWith('/src/' + file)), false, file)
        }
    })
})
