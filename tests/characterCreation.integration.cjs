const assert = require('node:assert/strict')
const {join, resolve} = require('node:path')
const {chromium} = require('playwright-core')
const {mkdtemp, rm} = require('node:fs/promises')

async function main() {
    const root = resolve(__dirname, '..')
    const coldStart = process.argv.includes('--cold-start')
    const touch = process.argv.includes('--touch')
    const cacheDir = await mkdtemp(join(root, 'node_modules/.vite-character-test-'))
    process.env.VITE_GM_MODE = 'false'
    const {createServer} = await import('vite')
    const vite = await createServer({root, cacheDir, configFile: join(root, 'vite.config.js'), server: {host: '127.0.0.1', port: 0}, logLevel: coldStart ? 'info' : 'warn'})
    let browser
    try {
        await vite.listen()
        browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader']})
        const page = await browser.newPage(touch
            ? {viewport: {width: 844, height: 390}, isMobile: true, hasTouch: true,
                userAgent: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'}
            : {viewport: {width: 1280, height: 800}})
        page.setDefaultTimeout(90000)
        await page.addInitScript(() => {
            window.__webglContexts = []
            const getContext = HTMLCanvasElement.prototype.getContext
            HTMLCanvasElement.prototype.getContext = function(type, ...args) {
                const context = getContext.call(this, type, ...args)
                if (context && ['webgl', 'webgl2', 'experimental-webgl'].includes(type)
                    && !window.__webglContexts.includes(context)) window.__webglContexts.push(context)
                return context
            }
        })
        const errors = []
        const mapRequests = []
        page.on('request', request => { if (/\/world\/assets\/maps\/.*\.png/.test(request.url())) mapRequests.push(request.url()) })
        const reloads = []
        page.on('websocket', socket => socket.on('framereceived', frame => {
            try {
                const message = JSON.parse(String(frame.payload))
                if (message.type === 'full-reload') { reloads.push(message); console.error('Unexpected Vite reload:', message) }
            } catch {}
        }))
        page.on('console', message => {
            if (message.type() === 'error') console.error(message.text())
            if (/updateRawTexture|Failed to process game response/.test(message.text())) errors.push(message.text())
        })
        page.on('pageerror', error => { errors.push(error.stack); console.error(error.stack) })
        await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/`)
        await page.locator('#local-character-name').waitFor()
        await page.evaluate(async () => {
            const {WorkerTransport} = await import('/src/local/workerTransport.ts')
            const send = WorkerTransport.prototype.send
            window.__mapRequests = []
            WorkerTransport.prototype.send = function(frame) {
                if (frame.t === 2) window.__mapRequests.push(frame)
                return send.call(this, frame)
            }
        })
        const renderedFrames = async () => {
            const start = await page.evaluate(async () => {
                const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                window.__renderer = Renderer
                return Renderer.frame
            })
            await page.waitForFunction(start => window.__renderer.frame >= start + 30, start)
            // Menu music still fades out after gameplay starts. The menu
            // render loop must already be stopped while its context drains.
            assert.equal(await page.evaluate(async () => {
                const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                return Renderer.engine.constructor.Instances.every(engine => engine === Renderer.engine || !engine.activeRenderLoops.length)
            }), true)
            await page.waitForFunction(() => {
                return window.__renderer.engine.constructor.Instances.length === 1
                    && window.__webglContexts.filter(context => !context.isContextLost()).length === 1
            })
            const resources = await page.evaluate(async () => {
                const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                const engines = Renderer.engine.constructor.Instances
                return {engines: engines.length,
                    loops: engines.reduce((sum, engine) => sum + engine.activeRenderLoops.length, 0),
                    liveContexts: window.__webglContexts.filter(context => !context.isContextLost()).length,
                    menuCanvases: document.querySelectorAll('.menu-atmosphere canvas, .guest-character-preview canvas').length,
                    menuParticles: engines.some(engine => engine.scenes.some(scene => scene.particleSystems.some(system => system.name === 'menuSmoke')))}
            })
            console.log('Gameplay rendering resources:', resources)
            assert.deepEqual(resources, {engines: 1, loops: 1, liveContexts: 1, menuCanvases: 0, menuParticles: false},
                'Menu GPU contexts or render loops survived game entry')
            assert.deepEqual(errors, [], 'Character rendering raised an error')
            assert.deepEqual(reloads, [], 'Creating or switching characters triggered a development server reload')
            assert.deepEqual(mapRequests, [], 'Ordinary play decoded authoring PNG maps')
            assert.deepEqual(await page.evaluate(() => window.__mapRequests ?? []), [], 'Local play requested terrain chunks from the simulation')
            const cavern = await page.evaluate(async () => {
                const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                const {Lights} = await import('/src/babylon/scene/lights.ts')
                const {TerrainManager} = await import('/src/babylon/world/terrainManager.ts')
                const {MyPlayer} = await import('/src/data/myPlayer.ts')
                return {
                    environment: Renderer.environmentType,
                    indoorLighting: Lights.indoor,
                    terrainReady: TerrainManager.cavernTerrain?.isReadyAt(MyPlayer.myChar.pos.x, MyPlayer.myChar.pos.z),
                    hasRock: Renderer.scene.meshes.some(mesh => mesh.name === 'rockyCavernChunk' && mesh.isEnabled()),
                }
            })
            assert.deepEqual(cavern, {environment: 'indoor', indoorLighting: true, terrainReady: true, hasRock: true},
                'The starter cavern must use indoor lighting and rocky terrain after each login')
            assert.equal(await page.evaluate(async () => {
                const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
                const {WorldDataManager} = await import('/src/data/worldDataManager.ts')
                const {MyPlayer} = await import('/src/data/myPlayer.ts')
                return WorldDataManager.worldDataMap.get(MyPlayer.worldId).allChunksLoaded
                    && [...EquipManager.equippedItems.keys()].every(type => type.mesh.getScene() === Renderer.scene && !type.mesh.isDisposed())
            }), true, 'Equipment from an old scene survived in the registry')
        }
        const logout = async () => {
            await page.evaluate(async () => {
                window.dispatchEvent(new Event('game:session-ended'))
            })
            await page.locator('.camp-new').waitFor()
            await page.locator('.camp-selected-preview canvas.active').waitFor()
            assert.deepEqual(errors, [], 'Logout raised an error')
            assert.equal(await page.evaluate(async () => (await import('/src/network/connector.ts')).Connector.transport === null), true)
        }
        await page.waitForFunction(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            const cameras = Renderer.scene.cameras.filter(camera => camera.name.startsWith('starterPreviewCamera'))
            if (cameras.length !== 2 || Renderer.scene.getFrameId() < 2) return false
            window.__starterCameras = cameras
            return true
        })
        assert.equal(await page.evaluate(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            return Renderer.engine.activeRenderLoops.length
        }), 0, 'Hidden previews must not keep rendering behind the menu')
        await page.locator('#local-character-name').fill('CreationHero')
        await page.locator('form button').click()
        await page.waitForFunction(() => {
            const button = document.querySelector('.guest-character-class-option button')
            return button && !button.disabled
        })
        assert.equal(await page.locator('.guest-character-preview canvas').count(), 2)
        assert.equal(await page.evaluate(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            return window.__starterCameras.every(camera => Renderer.engine.views.some(view => view.camera === camera))
        }), true, 'Class selection must reuse both prepared previews')
        assert.deepEqual(errors, [], 'Starter previews raised an error')
        await page.evaluate(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            window.__previewScene = Renderer.scene
            window.__previewEngine = Renderer.engine
        })
        await page.locator('.guest-character-class-option button').first().click()
        await page.locator('.guest-character-creation-continue-action').click()
        await Promise.race([
            page.locator('#renderCanvas.game-session-canvas--visible').waitFor(),
            page.waitForEvent('framenavigated', {predicate: frame => frame === page.mainFrame()}).then(() => {
                throw new Error('Page reloaded after choosing character class')
            }),
        ])
        await page.evaluate(async () => {
            const {AudioManager} = await import('/src/babylon/audio/audioManager.ts')
            const playNewQuest = AudioManager.playNewQuest.bind(AudioManager)
            window.__questSoundDuringBanner = []
            AudioManager.playNewQuest = () => {
                const banner = document.querySelector('.area-announcement-name')
                window.__questSoundDuringBanner.push(banner?.classList.contains('quest-announcement') ?? false)
                playNewQuest()
            }
        })
        await page.locator('.awakening-prompt button').click()
        await page.locator('#system-buttons').waitFor()
        const areaBanner = page.locator('.area-announcement-name:not(.quest-announcement)')
        const questBanner = page.locator('.quest-announcement')
        await areaBanner.waitFor()
        assert.equal(await questBanner.count(), 0, 'The quest announcement must wait for the location title')
        await questBanner.waitFor()
        assert.equal(await areaBanner.count(), 0)
        const questAlert = page.locator('#gui-buttons.quest-unread #btn-journal')
        assert.equal(await questAlert.count(), 0)
        await questBanner.waitFor({state: 'hidden'})
        assert.deepEqual(await page.evaluate(() => window.__questSoundDuringBanner), [true],
            'The new quest sound must start once, during the quest announcement')
        await questAlert.waitFor()
        const pulsatingButtons = () => page.locator('#gui-buttons .gui-action-button').evaluateAll(buttons =>
            buttons.filter(button => button.getAnimations({subtree: true}).some(a => a.animationName === 'quest-icon-pulse'))
                .map(button => button.id))
        assert.deepEqual(await pulsatingButtons(), ['btn-journal'])
        assert.equal(await page.locator('#minimap-fps').count(), 0)
        await questAlert.click()
        const questTab = page.locator('#story-quests-tab')
        await questTab.waitFor()
        assert.equal(await questTab.getAttribute('aria-selected'), 'true')
        assert.equal(await questTab.locator('.quest-star').textContent(), '★')
        assert.equal(await questAlert.count(), 0)
        assert.deepEqual(await pulsatingButtons(), [])
        const quest = page.locator('.quest-toggle')
        assert.equal(await quest.getAttribute('aria-expanded'), 'false')
        await quest.click()
        assert.equal(await quest.getAttribute('aria-expanded'), 'true')
        await quest.click()
        assert.equal(await quest.getAttribute('aria-expanded'), 'false')
        await page.locator('#story-log-tab').click()
        await page.locator('#journal-dialog-backdrop').evaluate(backdrop => backdrop.click())
        const tracker = page.locator('.quest-tracker')
        await tracker.click()
        await page.locator('#story-quests-tab[aria-selected="true"]').waitFor()
        assert.equal(await quest.getAttribute('aria-expanded'), 'true')
        await page.locator('#journal-dialog-backdrop').evaluate(backdrop => backdrop.click())
        assert.equal(await tracker.evaluate(element => getComputedStyle(element).paddingRight), touch ? '4px' : '8px')
        assert.equal(await tracker.locator('.quest-star').textContent(), '★')
        await page.waitForFunction(async () => {
            const {MiniMap} = await import('/src/utils/minimap.ts')
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {StaticsManager} = await import('/src/babylon/world/statics/staticsManager.ts')
            const exit = [...StaticsManager.dungeonEntrances].find(entrance => entrance.status.destinationWorldId === 1)
            if (!exit) return false
            const canvas = document.querySelector('#miniMapCanvas')
            const scale = canvas.width / (MiniMap.viewSize * 0.68)
            const dx = (exit.renderPosition.z - MyPlayer.myChar.pos.z) * scale
            const dy = (exit.renderPosition.x - MyPlayer.myChar.pos.x) * scale
            const x = Math.round(canvas.width / 2 + (dy - dx) * Math.SQRT1_2)
            const y = Math.round(canvas.height / 2 - (dx + dy) * Math.SQRT1_2)
            const pixels = canvas.getContext('2d').getImageData(x - 5, y - 5, 11, 11).data
            const [red, green, blue] = getComputedStyle(document.querySelector('.quest-tracker .quest-star')).color.match(/\d+/g).map(Number)
            return pixels.some((channel, index) => index % 4 === 0 && channel === red
                && pixels[index + 1] === green && pixels[index + 2] === blue)
        }, undefined, {timeout: 10000})
        if (touch) {
            const joystick = page.locator('#joystick-zone .back')
            await joystick.waitFor({state: 'visible'})
            const cdp = await page.context().newCDPSession(page)
            const input = async (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints})
            await page.evaluate(async () => {
                const {Controller} = await import('/src/controlls/controller.ts')
                const processJoystick = Controller.processJoystick
                window.__joystickMoves = []
                window.__restoreJoystick = () => { Controller.processJoystick = processJoystick }
                Controller.processJoystick = (x, y) => window.__joystickMoves.push({x, y})
            })
            try {
                const checkCenter = async () => {
                    await page.evaluate(() => { window.__joystickMoves.length = 0 })
                    const {x, y, width, height} = await joystick.boundingBox()
                    const center = {x: x + width / 2, y: y + height / 2}
                    await input('touchStart', [center])
                    await input('touchMove', [{x: center.x + width / 4, y: center.y}])
                    await input('touchEnd', [])
                    const moves = await page.evaluate(() => window.__joystickMoves)
                    assert.ok(moves.length >= 3, `Expected a start, move and release, got ${JSON.stringify(moves)}`)
                    assert.ok(Math.hypot(moves[0].x, moves[0].y) < .05, `Joystick center was offset: ${JSON.stringify(moves[0])}`)
                    assert.ok(moves.some(({x, y}) => Math.abs(x - .5) < .08 && Math.abs(y) < .05), `Swipe did not point right: ${JSON.stringify(moves)}`)
                    assert.deepEqual(moves.at(-1), {x: 0, y: 0})
                }
                await checkCenter()
                // A visual layout shift can happen before the browser sends a resize event.
                await page.locator('#touchControllsLayer').evaluate(element => { element.style.top = '-32px' })
                await checkCenter()
            } finally {
                await cdp.detach()
                await page.evaluate(() => {
                    document.getElementById('touchControllsLayer').style.top = ''
                    window.__restoreJoystick()
                })
            }
            console.log('PASS: joystick center and swipe at game entry and after a layout shift')
        }
        await renderedFrames()
        assert.equal(await page.evaluate(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            return window.__previewScene.isDisposed && window.__previewScene !== Renderer.scene
                && window.__previewEngine !== Renderer.engine && !Renderer.menuPreviewSceneUsed
                && !Renderer.scene.lights.some(light => light.name.startsWith('starterPreview'))
        }), true, 'Gameplay must have a fresh engine and scene, independent of menu lighting')
        const origin = await page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {Utils} = await import('/src/utils/utils.ts')
            const char = MyPlayer.myChar
            const origin = char.pos.clone()
            for (let step = 0; step < 8; step++) {
                const angle = step * Math.PI / 4
                const target = origin.clone()
                target.x += Math.cos(angle) * .75
                target.z -= Math.sin(angle) * .75
                if (Utils.isMovementCollision(char.getBoxSize(), origin, target)) continue
                char.startMove('W', angle - Math.PI / 4)
                return {x: origin.x, z: origin.z}
            }
            throw new Error('No clear direction for the movement test')
        })
        const movement = await page.evaluate(async origin => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {Connector} = await import('/src/network/connector.ts')
            const {listProfiles, loadSave} = await import('/src/local/saveStore.ts')
            const deadline = performance.now() + 30000
            const frame = async () => {
                if (performance.now() > deadline) throw new Error('Movement did not settle')
                await new Promise(resolve => requestAnimationFrame(resolve))
            }
            while (Math.hypot(MyPlayer.myChar.pos.x - origin.x, MyPlayer.myChar.pos.z - origin.z) < .25) await frame()
            MyPlayer.stopMove()
            // Wait for the corrected stop message, then capture the position before HTTP I/O.
            const stoppedAt = window.__renderer.frame
            while (window.__renderer.frame < stoppedAt + 5 || Connector.lastMoveMessage?.d[2] !== null
                || Connector.lastMoveMessage !== Connector.lastSentMoveMessage) await frame()
            const {x, z} = MyPlayer.myChar.pos
            const sent = Connector.lastSentMoveMessage.d
            await Connector.save()
            const profile = (await listProfiles()).find(profile => profile.name === 'CreationHero')
            const save = JSON.parse(await loadSave(profile.id))
            return {sent, client: {x, z}, saved: save.collections.characters[0].gameData}
        }, origin)
        assert.ok(Math.hypot(movement.client.x - movement.saved.x, movement.client.z - movement.saved.z) < .1, 'Saved server position differs from the client position ' + JSON.stringify(movement))
        await page.evaluate(async () => {
            const {ActivityLogManager} = await import('/src/data/activityLogManager.ts')
            ActivityLogManager.add('CreationHero history')
        })
        await logout()
        if (process.argv.includes('--movement-only')) {
            console.log('PASS: real renderer/player movement, client collision solver, simulation position update, save and logout')
            return
        }
        await page.locator('.camp-new').click()
        await page.locator('#local-character-name').fill('SecondHero')
        await page.locator('form button').click()
        await page.locator('.guest-character-class-option button').nth(1).click()
        await page.locator('.guest-character-creation-continue-action').click()
        await page.locator('#renderCanvas.game-session-canvas--visible').waitFor()
        await page.locator('.awakening-prompt button').click()
        await page.locator('#system-buttons').waitFor()
        await renderedFrames()
        assert.equal(await page.evaluate(async () => {
            const {ActivityLogManager} = await import('/src/data/activityLogManager.ts')
            return ActivityLogManager.state.entries.some(entry => entry.text === 'CreationHero history')
        }), false, 'Second character inherited the first character’s activity log')
        await logout()
        await page.locator('[data-profile-id]').filter({hasText: 'CreationHero'}).click()
        await page.locator('.camp-play').click()
        await page.locator('#renderCanvas.game-session-canvas--visible').waitFor()
        await renderedFrames()
        assert.equal(await page.evaluate(async () => {
            const {ActivityLogManager} = await import('/src/data/activityLogManager.ts')
            return ActivityLogManager.state.entries.some(entry => entry.text === 'CreationHero history')
        }), true, 'Returning to the first character lost its activity log')
        await logout()
        // An isolated roster fixture exercises saved appearance and enchantments without logging in.
        await page.evaluate(async () => {
            const {createProfile, saveSession} = await import('/src/local/saveStore.ts')
            const weapon = {id: 11, cbId: 200, cbType: 'W', rarity: 'blue',
                enchantments: [{kind: 'airDamage', value: 20, innate: true}]}
            const character = {_id: {$oid: '123456789012345678901234'}, name: 'PreviewHero', gameData: {world: 1}, skillSet: {}, inventory: {}, class: 'FIGHTER', gender: 'F', hairTypeId: 3, hairColorId: 6, equipSet: {weapon}}
            const profile = await createProfile('PreviewHero', false, 'FIGHTER', 'F')
            const session = saveSession(profile.id)
            await session.load()
            await session.write(JSON.stringify({schemaVersion: 2, contentId: 'test', collections: {characters: [character]}}))
        })
        await page.reload()
        await page.locator('[data-profile-id]').filter({hasText: 'PreviewHero'}).click()
        await page.locator('.camp-selected-preview canvas.active').waitFor()
        assert.equal(await page.evaluate(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const weapon = [...EquipManager.equippedItems.values()].flatMap(set => [...set]).find(item => item.weaponEffect)
            const actor = weapon?.parent.parent
            const lightning = Renderer.scene.getMeshByName('weaponLightningCharge')
            return actor?.gender === 'F' && actor.hairTypeId === 3 && actor.hairColorId === 6
                && actor.getWeapon().cbId === 200 && weapon.weaponEffect.element === 'air'
                && Renderer.engine.views.length === 1 && !!(lightning?.layerMask & Renderer.engine.views[0].camera.layerMask)
        }), true, 'The saved model and enchanted weapon must share the selected preview')
        await page.locator('[data-profile-id]').filter({hasText: 'SecondHero'}).click()
        await page.locator('.camp-selected-preview canvas.active').waitFor()
        assert.equal(await page.evaluate(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            return Renderer.engine.views.length === 1 && !Renderer.scene.getMeshByName('weaponLightningCharge')
        }), true, 'The previous weapon effect must disappear on selection change')
        await page.locator('.camp-play').click()
        await page.locator('#renderCanvas.game-session-canvas--visible').waitFor()
        await renderedFrames()
        await page.evaluate(async () => (await import('/src/network/connector.ts')).Connector.closeConnection())
        console.log('PASS: fighter and mystic creation, switching profiles without restart, saved profile resume and page reload render without errors')
    } finally {
        await browser?.close()
        await vite.close()
        if (!cacheDir.startsWith(join(root, 'node_modules/.vite-character-test-'))) throw new Error('Unsafe test cache cleanup')
        await rm(cacheDir, {recursive: true, force: true})
    }
}
require('./saveDatabase.cjs')(main).catch(error => { console.error(error); process.exitCode = 1 })
