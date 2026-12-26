const assert = require('node:assert/strict')
const {resolve} = require('node:path')
const {chromium} = require('playwright-core')

async function main() {
    const root = resolve(__dirname, '..')
    process.env.VITE_GM_MODE = 'false'
    const {createServer} = await import('vite')
    const vite = await createServer({root, server: {host: '127.0.0.1', port: 0}, logLevel: 'error'})
    let browser
    try {
        await vite.listen()
        browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader']})
        const page = await browser.newPage({viewport: {width: 1280, height: 800}})
        page.setDefaultTimeout(90000)
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        page.on('console', message => {
            if (/Failed to process|Cavern terrain bake failed/.test(message.text())) errors.push(message.text())
        })
        await page.goto('http://127.0.0.1:' + vite.httpServer.address().port)
        await page.locator('#local-character-name').fill('MineExitTester')
        await page.locator('form button').click()
        await page.locator('.guest-character-class-label').first().click()
        await page.locator('.guest-character-creation-continue-action').click()
        await page.locator('.awakening-prompt button').click()
        await page.locator('#system-buttons').waitFor()
        await page.evaluate(() => window.dispatchEvent(new Event('game:session-ended')))
        await page.locator('[data-profile-id]').click()
        await page.locator('.camp-play').click()
        await page.locator('#system-buttons').waitFor()
        console.log('Resumed a player in the mine')
        const origin = await page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {TerrainManager} = await import('/src/babylon/world/terrainManager.ts')
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            const {StaticsManager} = await import('/src/babylon/world/statics/staticsManager.ts')
            const {StoneObstacle} = await import('/src/babylon/world/statics/objects/stoneObstacle.ts')
            const {Connector} = await import('/src/network/connector.ts')
            const {worldLoading} = await import('/src/gui/worldLoading.ts')
            window.holdOutdoorDraw = true
            const scene = Renderer.scene
            const engine = scene.getEngine()
            const patched = new WeakSet()
            const renderTerrain = TerrainManager.renderTerrain
            let firstOutdoorDraw = 0
            let revealedAtFrame = 0
            let heldDraws = 0
            let lastReady
            let canTrack = true
            TerrainManager.renderTerrain = function (...args) {
                const outdoor = renderTerrain.apply(this, args)
                if (!outdoor) return outdoor
                if (canTrack) {
                    canTrack = false
                    const track = this.outdoorTerrain.trackViewDraws
                    this.outdoorTerrain.trackViewDraws = function () {
                        const tracker = track.call(this)
                        const isReady = tracker.isReady
                        tracker.isReady = () => {
                            const ready = isReady()
                            lastReady = {ready, frame: scene.getFrameId(), heldDraws,
                                batches: scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length)
                                    .filter(mesh => TerrainManager.outdoorTerrain.isSurfaceMesh(mesh)).map(m => [m.name, m.thinInstanceCount])}
                            return ready
                        }
                        return tracker
                    }
                }
                for (const mesh of scene.meshes) {
                    if (!this.outdoorTerrain.isSurfaceMesh(mesh) || patched.has(mesh)) continue
                    patched.add(mesh)
                    const render = mesh.render
                    mesh.render = function (...args) {
                        if (engine.currentRenderPassId === scene.activeCamera.renderPassId) {
                            if (window.holdOutdoorDraw) { heldDraws++; return this }
                            this.onBeforeDrawObservable.addOnce(() => { firstOutdoorDraw ||= scene.getFrameId() })
                        }
                        return render.apply(this, args)
                    }
                }
                return outdoor
            }
            scene.onAfterRenderObservable.add(() => {
                if (MyPlayer.worldId === 1 && !worldLoading.value) revealedAtFrame ||= scene.getFrameId()
            })
            let stoneDrawFrame
            const trackStoneDraw = mesh => {
                if (!mesh.name.startsWith('cavernStoneObstacles-')) return
                mesh.onBeforeDrawObservable.add(() => {
                    if (MyPlayer.worldId === 2 && engine.currentRenderPassId === scene.activeCamera.renderPassId
                        && engine.getColorWrite()) stoneDrawFrame = scene.getFrameId()
                })
            }
            scene.meshes.forEach(trackStoneDraw)
            scene.onNewMeshAddedObservable.add(trackStoneDraw)
            window.stoneState = () => ({
                frame: scene.getFrameId(), stoneDrawFrame, position: MyPlayer.myChar.pos.asArray(),
                stones: StaticsManager.allStatics.filter(obj => obj instanceof StoneObstacle).map(stone => {
                    const mesh = stone.prefab?.mesh
                    const {x, z} = stone.renderPosition
                    return {anchor: stone.position.asArray(), rendered: stone.bodyMatrix.getTranslation().asArray(),
                        sample: TerrainManager.currentCavern?.sampleSurface(x, z),
                        visible: StaticsManager.isStaticVisible(stone), batched: StaticsManager.stoneObstacles.visible.has(stone),
                        mesh: mesh?.name, instances: mesh?.thinInstanceCount, active: !!mesh && scene.getActiveMeshes().contains(mesh)}
                }),
            })
            window.rightClick = []
            window.addEventListener('contextmenu', event => {
                window.rightClick.push({target: event.target.closest('#world-loading')?.id ?? event.target.id, canceled: event.defaultPrevented})
            })
            window.usePortal = destination => {
                const exit = [...StaticsManager.dungeonEntrances].find(object => object.status.destinationWorldId === destination)
                if (!exit) throw new Error('Portal is outside the simulated chunks')
                const {x, z} = exit.renderPosition
                Connector.transport.send({t: 5, d: [x, z, null, 'N', MyPlayer.worldId]})
            }
            window.snapshot = () => ({
                id: MyPlayer.worldId, worldLoading: worldLoading.value,
                outdoor: !!TerrainManager.outdoorTerrain, firstOutdoorDraw, revealedAtFrame, heldDraws, lastReady,
                active: scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length)
                    .filter(mesh => TerrainManager.outdoorTerrain?.isSurfaceMesh(mesh)).map(mesh => mesh.name),
            })
            return window.snapshot()
        })
        assert.equal(origin.id, 2)
        assert.equal(origin.outdoor, false)
        await page.mouse.move(1100, 660)
        await page.mouse.down({button: 'right'})
        await page.evaluate(() => window.usePortal(1))
        const cover = page.locator('#world-loading')
        await cover.waitFor()
        await page.waitForFunction(() => window.snapshot().id === 1 && window.snapshot().heldDraws > 0, undefined, {timeout: 20000})
        const opaque = await page.evaluate(() => {
            const cover = document.querySelector('#world-loading')
            return {state: window.snapshot(), opacity: cover && getComputedStyle(cover).opacity,
                hit: document.elementFromPoint(1100, 660)?.id}
        })
        assert.ok(opaque.state.worldLoading && opaque.opacity === '1' && opaque.hit === 'world-loading', JSON.stringify(opaque))
        await page.mouse.up({button: 'right'})
        await page.mouse.click(1100, 660, {button: 'right'})
        const events = await page.evaluate(() => ({
            rightClick: window.rightClick,
            canceledOutsideRoot: !document.body.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2})),
        }))
        assert.ok(events.rightClick.some(e => e.target === 'world-loading' && e.canceled), JSON.stringify(events))
        assert.ok(events.canceledOutsideRoot)
        assert.equal(await cover.evaluate(node => getComputedStyle(node).opacity), '1')
        assert.equal(await page.evaluate(() => window.snapshot().firstOutdoorDraw), 0)
        assert.equal(await cover.locator('.ui-area-title').innerText(), 'Greyvein Camp')
        assert.equal(await page.locator('.area-announcement-name').filter({hasText: 'Greyvein Camp'}).count(), 0)
        await page.evaluate(() => { window.holdOutdoorDraw = false })
        try {
            await cover.waitFor({state: 'detached', timeout: 35000})
        } catch (error) {
            console.error(await page.evaluate(() => window.snapshot()), errors)
            throw error
        }
        const arrived = await page.evaluate(() => window.snapshot())
        assert.ok(arrived.firstOutdoorDraw > 0 && arrived.revealedAtFrame >= arrived.firstOutdoorDraw, JSON.stringify(arrived))
        await page.locator('.area-announcement-name').filter({hasText: 'Greyvein Camp'}).waitFor()
        await page.evaluate(() => window.usePortal(2))
        await page.waitForFunction(() => window.snapshot().id === 2 && !window.snapshot().worldLoading)
        const mineReturn = await page.evaluate(() => window.stoneState())
        assert.ok(mineReturn.stoneDrawFrame === mineReturn.frame && mineReturn.stones.some(stone =>
            stone.visible && stone.batched && stone.active && Math.abs(stone.rendered[1] + 0.035 - stone.sample) < 0.005),
        `Expected a stone obstacle seated on the cavern surface and drawn before movement: ${JSON.stringify(mineReturn)}`)
        assert.deepEqual(errors, [])
        console.log('Verified mine exit and return, terrain draw before reveal, captured right clicks and stone obstacle placement')
    } finally {
        await browser?.close()
        await vite.close()
    }
}
require('./saveDatabase.cjs')(main).catch(error => { console.error(error); process.exitCode = 1 })
