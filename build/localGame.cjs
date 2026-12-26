const path = require('node:path')
const {randomBytes} = require('node:crypto')
const {networkInterfaces} = require('node:os')

function isLocalAddress(address, interfaces = networkInterfaces()) {
    if (!address) return false
    const normalize = value => value.replace(/^::ffff:/i, '').split('%')[0].toLowerCase()
    const peer = normalize(address)
    if (peer === '::1' || /^127\./.test(peer)) return true
    return Object.values(interfaces).flat().some(entry => entry && normalize(entry.address) === peer)
}

function localGamePlugin(serverRoot, authoringEnabled = false) {
    const token = randomBytes(32).toString('hex')
    let io
    return {
        name: 'local-game-authoring',
        config(_, {command}) {
            return {define: {__AUTHORING_TOKEN__: JSON.stringify(command === 'serve' && authoringEnabled ? token : '')}}
        },
        configureServer(server) {
            server.middlewares.use('/__game_io', async (request, response) => {
                response.setHeader('Content-Type', 'application/json')
                if (!authoringEnabled) {
                    response.statusCode = 403
                    response.end(JSON.stringify({error: 'GM mode is disabled. Set VITE_GM_MODE=true in .env.local and restart yarn dev.'}))
                    return
                }
                const address = request.socket.remoteAddress
                if (!isLocalAddress(address)
                    || !['HEAD', 'POST'].includes(request.method) || request.headers['x-darkenlight-authoring'] !== token) {
                    response.statusCode = 403
                    response.end(JSON.stringify({error: 'GM authoring is only available on this PC.'}))
                    return
                }
                if (request.method === 'HEAD') {
                    response.statusCode = 204
                    response.end()
                    return
                }
                try {
                    if (!io) {
                        require(path.join(serverRoot, 'node_modules/ts-node')).register({project: path.join(serverRoot, 'tsconfig.json'), transpileOnly: true})
                        io = require(path.join(serverRoot, 'src/runtime/authoringIO.ts')).createAuthoringIO(
                            process.env.DARKENLIGHT_AUTHORING_ROOT || serverRoot,
                            process.env.DARKENLIGHT_AUTHORING_DB || 'darkenlight',
                        )
                    }
                    const parts = []
                    let length = 0
                    for await (const part of request) {
                        length += part.length
                        if (length > 40 * 1024 * 1024) throw new Error('Authoring request is too large')
                        parts.push(part)
                    }
                    response.end(await (await io).handle(Buffer.concat(parts).toString('utf8')))
                } catch (error) {
                    response.statusCode = 500
                    response.end(JSON.stringify({error: error.message}))
                }
            })
            server.httpServer?.once('close', () => { if (io) void io.then(service => service.close()).catch(console.error) })
        },
    }
}

function savePlugin(serverRoot, gameSaves, limit, authoringEnabled) {
    function install(server, dev) {
        const {MongoClient, BSON} = require(path.join(serverRoot, 'node_modules/mongodb'))
        const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://localhost:27017', {serverSelectionTimeoutMS: 5000})
        const saves = gameSaves(client.db(process.env.DARKENLIGHT_SAVE_DB || 'darkenlight_web'), BSON)
        server.httpServer?.once('close', () => { void client.close() })
        server.middlewares.use('/api/saves', async (request, response) => {
            response.setHeader('Cache-Control', 'private, no-store')
            response.setHeader('Content-Type', 'application/json')
            const send = (status, data) => {
                response.statusCode = status
                response.end(JSON.stringify(data))
            }
            const protocol = request.socket.encrypted ? 'https://' : 'http://'
            if (request.method !== 'POST' || request.headers.origin !== protocol + request.headers.host
                || request.headers['content-type']?.split(';')[0] !== 'application/json') {
                return send(403, {error: 'Expected a same-origin game request'})
            }
            // Browsers on the development PC share a roster. LAN guests get separate rosters.
            const local = isLocalAddress(request.socket.remoteAddress)
            let owner = 'local'
            if (!local) {
                let guest = request.headers.cookie?.match(/(?:^|;\s*)dl-guest=([a-f0-9]{64})(?:;|$)/)?.[1]
                if (!guest) {
                    guest = randomBytes(32).toString('hex')
                    response.setHeader('Set-Cookie', 'dl-guest=' + guest + '; HttpOnly; SameSite=Strict; Path=/api/saves; Max-Age=31536000')
                }
                owner = 'guest-' + guest
            }
            try {
                const parts = []
                let length = 0
                for await (const part of request) {
                    length += part.length
                    if (length > limit) return send(413, {error: 'Save too large'})
                    parts.push(part)
                }
                let body
                try { body = JSON.parse(Buffer.concat(parts).toString('utf8')) }
                catch { return send(400, {error: 'Invalid JSON'}) }
                const result = await saves(owner, body, dev && local && authoringEnabled)
                send(result.status || 200, result)
            } catch (error) {
                console.error('Game save request failed', error)
                send(503, {error: 'Game saves unavailable. Check local MongoDB.'})
            }
        })
    }
    return {
        name: 'game-saves',
        configureServer: server => install(server, true),
        configurePreviewServer: server => install(server, false),
    }
}

module.exports = {localGamePlugin, savePlugin, isLocalAddress}
