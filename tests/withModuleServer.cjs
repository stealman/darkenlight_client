const {mkdtemp, rm} = require('node:fs/promises')
const {tmpdir} = require('node:os')
const {join, resolve} = require('node:path')

// SSR module checks need aliases, but no app plugins, browser dependency
// pre-bundling or access to a running development server's cache.
async function withModuleServer(check) {
    const {createServer} = await import('vite')
    const cacheDir = await mkdtemp(join(tmpdir(), 'darkenlight-module-test-'))
    try {
        const server = await createServer({
            configFile: false,
            root: resolve(__dirname, '..'),
            resolve: {alias: {
                '@': resolve(__dirname, '../src'),
                '@game': resolve(__dirname, '../../../server/darkenlight_server/src'),
            }},
            cacheDir,
            optimizeDeps: {noDiscovery: true, include: []},
            server: {middlewareMode: true},
            appType: 'custom',
        })
        try {
            await check(server)
        } finally {
            await server.close()
        }
    } finally {
        await rm(cacheDir, {recursive: true, force: true})
    }
}

module.exports = {withModuleServer}
