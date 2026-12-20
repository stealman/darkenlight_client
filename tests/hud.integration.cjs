const assert = require('node:assert/strict')
const {join, resolve} = require('node:path')
const {chromium} = require('playwright-core')

async function main() {
    const root = resolve(__dirname, '..')
    const fighter = process.argv.includes('--fighter')
    process.env.VITE_GM_MODE = 'false'
    const {createServer} = await import('vite')
    const vite = await createServer({root, cacheDir: join(root, 'node_modules/.vite-hud-test'),
        configFile: join(root, 'vite.config.js'), server: {host: '127.0.0.1', port: 0, hmr: false}, logLevel: 'warn'})
    let browser
    try {
        await vite.listen()
        browser = await chromium.launch({channel: 'chrome', headless: true,
            ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--enable-unsafe-swiftshader']})
        const page = await browser.newPage({viewport: {width: 1280, height: 800}, hasTouch: !fighter})
        await page.addInitScript(() => {
            // A saved desktop choice must win on a touchscreen with a four-slot touch layout.
            localStorage.setItem('DARKENLIGHT_STORED_SETTINGS', JSON.stringify({
                deviceType: 'DESKTOP', actionButtonCount: 4, actionButtonsLayout: 'CORNER',
                actionButtonsYOffset: 120, actionButtonSize: 64, detailLevelName: 'MEDIUM',
                joystickSize: 100, joystickLeft: 30, joystickBottom: 100, volume: 0, ambientVolume: 0,
            }))
        })
        const errors = []
        page.setDefaultTimeout(90000)
        page.on('pageerror', error => {errors.push(error.message); console.error(error.stack)})
        page.on('console', message => {if (message.type() === 'error') console.error(message.text().slice(0, 300))})
        await page.goto('http://127.0.0.1:' + vite.httpServer.address().port)
        await page.locator('#local-character-name').fill('HudTester')
        await page.locator('form button').click()
        await page.locator('.guest-character-class-option button').nth(fighter ? 0 : 1).click()
        await page.locator('.guest-character-creation-continue-action').click()
        await page.locator('.awakening-prompt button').click()
        await page.locator('#system-buttons').waitFor()
        const shot = async name => {
            const viewport = page.viewportSize()
            const layout = await page.evaluate(() => {
                const root = document.documentElement
                return {
                    visible: {width: root.clientWidth, height: root.clientHeight},
                    content: {width: root.scrollWidth, height: root.scrollHeight},
                    opacity: ['.game-hud', '#miniMapCanvas', '#overlayCanvas', '#renderCanvas']
                        .map(selector => getComputedStyle(document.querySelector(selector)).opacity),
                }
            })
            assert.deepEqual(layout.visible, viewport, name + ' scrollbars')
            assert.deepEqual(layout.content, viewport, name + ' overflow')
            assert.deepEqual(layout.opacity, ['0.85', '0.85', '0.85', '1'], name + ' opacity')
            if (process.env.HUD_SCREENSHOTS) {
                const file = (fighter ? 'fighter-' : '') + name + '.png'
                await page.screenshot({path: join(process.env.HUD_SCREENSHOTS, file)})
            }
        }
        const checkDesktop = async () => {
            assert.equal(await page.locator('#app').getAttribute('data-device'), 'DESKTOP')
            await page.waitForFunction(() => {
                const app = document.getElementById('app')
                return app.clientWidth === innerWidth && app.clientHeight === innerHeight
            })
            assert.equal(await page.locator('#joystick-zone').isVisible(), false)
            assert.equal(await page.locator('#btn-target-lock').isVisible(), false)
            assert.equal(await page.locator('#action-buttons-2').isVisible(), false)
            assert.deepEqual(await page.locator('#action-buttons-1 kbd:visible').allTextContents(),
                Array.from({length: 10}, (_, i) => 'F' + (i + 1)))
            const boxes = await page.locator('#action-buttons-1 .action-button').evaluateAll(nodes =>
                nodes.map(el => el.getBoundingClientRect().toJSON()))
            assert.ok(boxes.every((box, i) => box.y === boxes[0].y && (!i || box.x >= boxes[i - 1].right)))
            assert.ok(Math.abs((boxes[0].left + boxes[9].right) / 2 - page.viewportSize().width / 2) < 1)
            assert.equal(await page.locator('#hud-mp').isVisible(), !fighter)
            assert.equal(await page.locator('#hud-st svg').isVisible(), fighter)
            assert.equal(await page.locator('.hud-resource').evaluateAll(nodes => nodes.every(node => !node.textContent.trim())), true)
            assert.equal(await page.locator('#hud-hp').isVisible(), true)
        }
        await page.locator('#hud-hp .hud-liquid').waitFor()
        await page.locator('#hud-hp').hover()
        await page.locator('.ui-tooltip-row--health').waitFor()
        assert.match(await page.locator('.ui-tooltip-row--health').textContent(), /\d+ \/ \d+/)
        await page.mouse.move(1, 1)
        await page.locator('.area-announcement-name').waitFor({state: 'hidden'})
        await shot('desktop')
        await checkDesktop()
        const glass = await page.locator('.hud-glass:visible').evaluateAll(nodes =>
            nodes.map(node => Number(getComputedStyle(node).opacity) * Number(getComputedStyle(node.closest('.game-hud')).opacity)))
        assert.deepEqual(glass.map(value => value.toFixed(2)), fighter ? ['0.75', '0.75'] : ['0.75', '0.75', '0.85'])
        const hp = page.locator('#hud-hp')
        const initial = await hp.evaluate(node => node.style.getPropertyValue('--hud-level'))
        const checkFill = async selector => {
            const levels = await page.locator(selector).evaluate(node => {
                const liquid = node.querySelector('.hud-liquid')
                const height = () => liquid.getBoundingClientRect().height
                const property = '--hud-level'
                const original = node.style.getPropertyValue(property)
                const transition = () => node.getAnimations().find(animation => animation.transitionProperty === property)
                transition()?.finish()
                const full = height()
                node.style.setProperty(property, '0%')
                const drain = transition()
                drain.pause()
                drain.currentTime = drain.effect.getTiming().duration / 2
                const middle = height()
                node.style.setProperty(property, original)
                const start = height()
                const refill = transition()
                refill.pause()
                refill.currentTime = refill.effect.getTiming().duration / 2
                const rising = height()
                refill.finish()
                return {full, middle, start, rising, end: height()}
            })
            assert.ok(levels.middle > 0 && levels.middle < levels.full)
            assert.ok(Math.abs(levels.start - levels.middle) < 1)
            assert.ok(levels.rising > levels.start && levels.rising < levels.full)
            assert.equal(levels.end, levels.full)
        }
        await checkFill('#hud-hp')
        await checkFill(fighter ? '#hud-st' : '#hud-mp')
        for (const [level, lit] of [[100, 6], [88, 5], [55, 3], [15, 1], [0, 0], [100, 6]]) {
            const count = await hp.evaluate((node, level) => {
                node.style.setProperty('--hud-level', level + '%')
                for (const animation of node.getAnimations()) animation.finish()
                const gems = Array.from(node.querySelectorAll('.hud-facets'))
                return gems.filter(gem => getComputedStyle(gem).opacity === '1').length
            }, level)
            assert.equal(count, lit, 'lit HP gems at ' + level + '%')
            if (level === 55) await shot('half')
        }
        await hp.evaluate((node, value) => node.style.setProperty('--hud-level', value), initial)
        await page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {PartyManager} = await import('/src/data/partyManager.ts')
            const {TargetingManager} = await import('/src/gui/targettingManager.ts')
            TargetingManager.setSelectedTarget(MyPlayer.myChar, false)
            PartyManager.receiveState({leaderId: 101, members: ['Eira', 'Borek', 'Veles', 'Freya', 'Radovan'].map((name, i) => ({
                id: 101 + i, name, hp: 91 - i * 13, maxHp: 100, st: 55, maxSt: 100, mp: 30, maxMp: i % 2 ? 0 : 50,
            }))})
        })
        await page.locator('#selectedTargetPanel .target-health').waitFor()
        assert.equal(await page.locator('.party-member:visible').count(), 5)
        const player = await page.locator('.myStatusPanelBody').boundingBox()
        const target = await page.locator('#selectedTargetPanel').boundingBox()
        assert.ok(player.x + player.width < target.x - 85)
        await shot('party')
        const gemColor = () => page.locator('#target-stone stop').nth(2).evaluate(stop => getComputedStyle(stop).stopColor)
        const colors = new Set([await gemColor()])
        await page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {MessageProcessor} = await import('/src/network/messageProcessor.ts')
            const {MonsterManager} = await import('/src/babylon/monsters/monsterManager.ts')
            const {TargetingManager} = await import('/src/gui/targettingManager.ts')
            const {x, z} = MyPlayer.myChar.pos
            MessageProcessor.addMonster({id: -123, tp: 1, x: x + 1, z, alignment: 'neutral', hpp: 80,
                hasAggro: true, aggroOnYou: true})
            MonsterManager.visibleMonsters.add(-123)
            TargetingManager.setSelectedTarget(MonsterManager.monsters.get(-123), false)
        })
        await page.locator('#selectedTargetPanel.neutral').waitFor()
        assert.equal(await page.locator('#selectedTargetPanel.aggro-on-you').count(), 0)
        colors.add(await gemColor())
        await shot('neutral')
        await page.evaluate(async () => {
            const {TargetingManager} = await import('/src/gui/targettingManager.ts')
            TargetingManager.selectedTarget.aggroOnYou = false
            TargetingManager.selectedTarget.alignment = 'evil'
        })
        await page.locator('#selectedTargetPanel.enemy').waitFor()
        colors.add(await gemColor())
        await shot('enemy')
        const aggro = aggroOnYou => page.evaluate(async aggroOnYou => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {MessageProcessor} = await import('/src/network/messageProcessor.ts')
            MessageProcessor.processMonsterAggroChanged({worldId: MyPlayer.worldId, id: -123, hasAggro: true, aggroOnYou})
        }, aggroOnYou)
        await aggro(true)
        await page.locator('#selectedTargetPanel.aggro-on-you').waitFor()
        const animations = () => page.locator('.target-gem').evaluateAll(gems => gems.map(gem => getComputedStyle(gem).animationName))
        assert.deepEqual(await animations(), ['target-aggro-pulse', 'target-aggro-pulse'])
        const changeDetail = level => page.evaluate(async level => {
            const {Settings} = await import('/src/settings/settings.ts')
            const {ViewportManager} = await import('/src/utils/viewport.ts')
            Settings.setDetailLevel(level)
            ViewportManager.updateHudProfile()
        }, level)
        const checkCurrents = async enabled => {
            assert.equal(await page.locator('.hud-current canvas:visible').count(), enabled ? 2 : 0)
            const draws = await page.evaluate(async () => {
                const {MyStatusPanel: panel} = await import('/src/gui/myStatusPanel.ts')
                const contexts = Array.from(document.querySelectorAll('.hud-current canvas'), canvas => canvas.getContext('2d'))
                const counts = [0, 0, 0]
                contexts.forEach((ctx, i) => {
                    ctx.drawImage = (image, x, y, width, height) => {
                        if (!image.complete || width !== 140 || height !== 108 || y + height > image.naturalHeight) {
                            throw new Error('Invalid flask frame')
                        }
                        counts[i]++
                    }
                })
                try {
                    const start = Math.ceil(Date.now() / 100) * 100 + 100
                    for (const ms of [0, 16, 50, 99, 100, 500]) panel.onFrame(start + ms)
                } finally {
                    for (const ctx of contexts) delete ctx.drawImage
                }
                return counts
            })
            assert.deepEqual(draws, enabled ? (fighter ? [3, 0, 3] : [3, 3, 0]) : [0, 0, 0])
        }
        await checkCurrents(true)
        await changeDetail('HIGH')
        await checkCurrents(true)
        await changeDetail('LOW')
        await checkCurrents(false)
        await checkFill('#hud-hp')
        assert.equal(await page.locator('#selectedTargetPanel.aggro-on-you').count(), 1)
        assert.deepEqual(await animations(), ['none', 'none'])
        await changeDetail('MEDIUM')
        await checkCurrents(true)
        assert.deepEqual(await animations(), ['target-aggro-pulse', 'target-aggro-pulse'])
        await page.evaluate(async () => {
            const {TargetingManager} = await import('/src/gui/targettingManager.ts')
            TargetingManager.selectedTarget.skulls = 1
        })
        await page.locator('#selectedTargetPanel.has-skulls').waitFor()
        colors.add(await gemColor())
        assert.equal(colors.size, 4)
        // Capture the bright phase consistently, including on slow software renderers.
        await page.locator('.target-gem').evaluateAll(gems => {
            for (const gem of gems) {
                const [pulse] = gem.getAnimations()
                pulse.pause()
                pulse.currentTime = pulse.effect.getTiming().duration / 2
            }
        })
        await shot('danger')
        await aggro(false)
        await page.locator('#selectedTargetPanel:not(.aggro-on-you)').waitFor()
        assert.deepEqual(await animations(), ['none', 'none'])
        await page.evaluate(async () => {
            const {MonsterManager} = await import('/src/babylon/monsters/monsterManager.ts')
            const {PartyManager} = await import('/src/data/partyManager.ts')
            PartyManager.reset()
            MonsterManager.removeMonster(-123, false)
        })
        await page.evaluate(async () => {
            const {ActionButtonsManager: actions} = await import('/src/gui/actionButtonsManager.ts')
            actions.startActionButtonCapture(index => {
                actions.setConsumableBindingForIndex(index, 351)
                actions.stopActionButtonCapture()
            })
        })
        await page.keyboard.press('F10')
        await page.locator('#act-btn-10 img').waitFor()
        await page.mouse.move(1, 1)
        await page.setViewportSize({width: 844, height: 390})
        await checkDesktop()
        assert.ok((await page.locator('#hud-dock').boundingBox()).x > 0)
        await shot('narrow')
        await page.locator('#system-buttons button').click()
        const tabs = page.locator('#setting-dialog-backdrop .dialog-header .tab-item')
        await tabs.nth(2).click()
        assert.equal(await page.locator('#setting-dialog-backdrop input[type=range]').count(), 2)
        await tabs.first().click()
        const modes = page.locator('#setting-dialog-backdrop .dialog-actions').first().locator('button')
        for (const [index, device] of [[2, 'PHONE'], [1, 'TABLET'], [0, 'DESKTOP']]) {
            await modes.nth(index).click()
            assert.equal(await page.locator('#app').getAttribute('data-device'), device)
            if (device === 'DESKTOP') break
            assert.equal(await page.locator('#joystick-zone').isVisible(), true)
            assert.equal(await page.locator('#btn-target-lock').isVisible(), true)
            assert.equal(await page.locator('.hud-resource:visible').count(), 0)
            assert.equal(await page.locator('#act-btn-10').count(), 0)
            await tabs.nth(2).click()
            assert.equal(await page.locator('#setting-dialog-backdrop input[type=range]').count(), 4)
            await tabs.first().click()
            const size = await page.locator('#miniMapCanvas').boundingBox()
            await page.setViewportSize({width: 1366, height: 768})
            assert.equal((await page.locator('#miniMapCanvas').boundingBox()).width, size.width)
            await page.setViewportSize({width: 844, height: 390})
        }
        await checkDesktop()
        await page.keyboard.press('Escape')
        await page.locator('#setting-dialog-backdrop').waitFor({state: 'hidden'})
        await page.setViewportSize({width: 1920, height: 1080})
        await page.locator('#act-btn-10 img').waitFor()
        await checkDesktop()
        await page.locator('.area-announcement-name').waitFor({state: 'hidden'})
        await shot('restored')
        assert.deepEqual(errors, [])
    } finally {
        await browser?.close()
        await vite.close()
    }
}
main().catch(error => {console.error(error); process.exitCode = 1})
