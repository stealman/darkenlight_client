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
        await page.emulateMedia({reducedMotion: 'no-preference'})
        await page.addInitScript(() => {
            // A saved desktop choice must win on a touchscreen with a legacy four-slot touch layout.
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
        assert.ok(await page.evaluate(() => document.dispatchEvent(
            new KeyboardEvent('keydown', {key: 'F1', bubbles: true, cancelable: true}))))
        await page.locator('form button').click()
        await page.locator('.guest-character-class-option button').nth(fighter ? 0 : 1).click()
        await page.locator('.guest-character-creation-continue-action').click()
        await page.locator('.awakening-prompt button').click()
        await page.locator('#system-buttons').waitFor()
        const shortcuts = await page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {worldLoading} = await import('/src/gui/worldLoading.ts')
            const {ActionButtonsManager: actions} = await import('/src/gui/actionButtonsManager.ts')
            const press = actions.externalPressActionButton
            const release = actions.externalReleaseActionButton
            const calls = []
            const input = document.body.appendChild(document.createElement('input'))
            const key = (key, target = document, type = 'keydown', repeat = false) =>
                !target.dispatchEvent(new KeyboardEvent(type, {key, bubbles: true, cancelable: true, repeat}))
            try {
                actions.externalPressActionButton = index => calls.push(index)
                actions.externalReleaseActionButton = index => calls.push(-index)
                const active = key('F1')
                MyPlayer.isDead.value = true
                key('F1', document, 'keyup')
                const dead = Array.from({length: 10}, (_, i) => key('F' + (i + 1)))
                MyPlayer.isDead.value = false
                worldLoading.value = true
                const loading = key('F5')
                worldLoading.value = false
                const editing = key('F1', input)
                input.addEventListener('keydown', event => event.stopPropagation(), {once: true})
                const consumed = key('F5', input)
                const held = key('F1', document, 'keydown', true)
                const revived = key('F1')
                return {active, dead, loading, editing, consumed, held, revived, calls}
            } finally {
                input.remove()
                actions.externalPressActionButton = press
                actions.externalReleaseActionButton = release
            }
        })
        assert.deepEqual(shortcuts, {active: true, dead: Array(10).fill(true), loading: true,
            editing: true, consumed: true, held: true, revived: true, calls: [1, -1, 1]})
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
            assert.equal(await page.locator('#gui-buttons img:visible').count(), 3)
            const [map, bag, character, gear, journal] = await Promise.all(
                ['#miniMapCanvas', '#btn-backpack', '#btn-character', '#system-buttons button', '#btn-journal']
                    .map(selector => page.locator(selector).boundingBox()))
            assert.ok(bag.y >= 0 && bag.y + bag.height < character.y && character.y + character.height < journal.y)
            assert.ok(character.x < bag.x && bag.x === journal.x && bag.x < map.x)
            assert.ok(gear.x > map.x + map.width / 2 && gear.y < map.y)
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
            const bar = await page.locator('#hud-suppression').boundingBox()
            assert.ok(bar.x + bar.width < page.viewportSize().width / 2 && bar.y + bar.height < boxes[0].y)
        }
        await page.locator('#hud-hp .hud-liquid').waitFor()
        await page.locator('#hud-hp').hover()
        await page.locator('.ui-tooltip-row--health').waitFor()
        assert.match(await page.locator('.ui-tooltip-row--health').textContent(), /\d+ \/ \d+/)
        await page.mouse.move(1, 1)
        await page.locator('.area-announcement-name').waitFor({state: 'hidden'})
        await shot('desktop')
        await checkDesktop()
        const pressure = page.locator('#hud-suppression')
        assert.equal(await pressure.evaluate(el => getComputedStyle(el).opacity), '0.75')
        await pressure.hover()
        const pressureTip = page.locator('#uiTooltipOverlay')
        await pressureTip.waitFor()
        assert.match(await pressureTip.innerText(), /Tlak v boji/)
        assert.equal(await pressureTip.locator('.ui-tooltip-description').textContent(),
            'I vykryté rány tě dostávají pod tlak. Se stoupajícím tlakem klesá tvá schopnost aktivní Obrany.')
        const defenseTerm = pressureTip.locator('.ui-tooltip-agility')
        assert.equal(await defenseTerm.textContent(), 'Obrany')
        assert.ok(await defenseTerm.evaluate(el => {
            const style = getComputedStyle(el)
            return style.color === 'rgb(' + style.getPropertyValue('--ui-attribute-agility').trim() + ')'
        }))
        const tipBox = await pressureTip.boundingBox()
        assert.ok(tipBox.y + tipBox.height < (await pressure.boundingBox()).y)
        const suppressionColors = []
        for (const stacks of [1, 3, 8, 13, 15, 0]) {
            const {fraction, color} = await page.evaluate(async suppression => {
                const {MessageProcessor} = await import('/src/network/messageProcessor.ts')
                const {MyPlayer} = await import('/src/data/myPlayer.ts')
                await MessageProcessor.processResponse([{t: 47, d: {id: MyPlayer.myChar.id, suppression, suppressionDecayInMs: 1000}}])
                const bar = document.getElementById('hud-suppression')
                const fill = getComputedStyle(bar.firstElementChild)
                const animations = bar.firstElementChild.getAnimations()
                const drain = animations.find(a => !(a instanceof CSSTransition))
                if (suppression > 0) {
                    if (!drain) throw Error('Suppression fill did not animate')
                    drain.pause()
                    drain.currentTime = 220
                }
                await Promise.all(animations.filter(a => a !== drain).map(a => a.finished))
                if (Math.abs(parseFloat(fill.transformOrigin) - bar.clientWidth) > 1) throw Error('Fill must start by the crystal')
                return {fraction: new DOMMatrix(fill.transform).a, color: fill.backgroundColor}
            }, stacks)
            assert.ok(Math.abs(fraction - stacks / 15) < .005)
            suppressionColors.push(color.match(/\d+/g).map(Number))
            assert.equal(await pressureTip.locator('.ui-tooltip-top-right-text').innerText(), stacks + ' / 15')
            if (stacks === 8) assert.match(await pressureTip.innerText(), /50 %/)
            if (process.env.HUD_SCREENSHOTS && stacks > 1) await shot('suppression-' + stacks)
            if (stacks === 15) {
                const midpoint = await page.evaluate(async () => {
                    const {MessageProcessor} = await import('/src/network/messageProcessor.ts')
                    const {MyPlayer} = await import('/src/data/myPlayer.ts')
                    await MessageProcessor.processResponse([{t: 47, d: {id: MyPlayer.myChar.id, suppression: 14, suppressionDecayInMs: 800}}])
                    const fill = document.querySelector('#hud-suppression > span')
                    const drain = fill.getAnimations().find(a => !(a instanceof CSSTransition))
                    drain.pause()
                    drain.currentTime = 400
                    return new DOMMatrix(getComputedStyle(fill).transform).a * 15
                })
                assert.ok(Math.abs(midpoint - 13.5) < .02)
            }
        }
        await page.mouse.move(1, 1)
        await pressureTip.waitFor({state: 'hidden'})
        const [low, green, yellow, red, full, empty] = suppressionColors
        assert.deepEqual(low, green)
        assert.deepEqual(empty, green)
        assert.deepEqual(full, red)
        assert.ok(green[1] > green[0] && red[0] > red[1])
        assert.ok(yellow[0] > green[0] && yellow[1] > red[1])
        const characterDialog = page.locator('#character-dialog-backdrop')
        const journalDialog = page.locator('#journal-dialog-backdrop')
        const journalTab = journalDialog.locator('#story-quests-tab[aria-selected="true"]')
        await page.evaluate(async () => {
            const {AudioManager} = await import('/src/babylon/audio/audioManager.ts')
            const sound = AudioManager.guiButtonClickSound
            const play = sound.play.bind(sound)
            window.guiClicks = 0
            sound.play = (...args) => {
                window.guiClicks++
                return play(...args)
            }
        })
        const checkClick = async (action, expected = 1) => {
            const before = await page.evaluate(() => window.guiClicks)
            await action()
            assert.equal(await page.evaluate(() => window.guiClicks) - before, expected, String(action))
        }
        await checkClick(() => page.locator('#hud-hp').click())
        await checkClick(() => page.locator('#hud-hp').click())
        await checkClick(() => page.locator('#btn-journal').click())
        await journalTab.waitFor({timeout: 5000})
        assert.equal(await characterDialog.isVisible(), false)
        assert.equal(await journalDialog.locator('.dialog-header .tab-item').count(), 3)
        assert.equal(await journalDialog.locator('#story-log-tab').innerText(), 'Log')
        await checkClick(() => journalDialog.locator('#story-bestiary-tab').click())
        await journalDialog.locator('#story-bestiary .story-empty').waitFor({timeout: 5000})
        await page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const player = MyPlayer.myCharRef.value
            const before = player.monsterKnowledge
            window.restoreKnowledge = () => { player.monsterKnowledge = before }
            player.monsterKnowledge = [{category: 'ARACHNIDS', damageBonusPercent: 12,
                kills: [{type: 86, count: 4, locations: ['Northern Frostmere Caverns'], powerRatio: 1}]}]
        })
        assert.match(await journalDialog.locator('.bestiary-bonus').innerText(), /\+12\s*%/)
        await journalDialog.locator('.bestiary-icon').click()
        const bestiaryTip = page.locator('#uiTooltipOverlay')
        await bestiaryTip.locator('.ui-tooltip-row--monster-resistance img').waitFor({timeout: 5000})
        assert.equal(await bestiaryTip.locator('.ui-tooltip-row--monster-weakness img').count(), 1)
        const resistance = await bestiaryTip.locator('.ui-tooltip-row--monster-resistance').boundingBox()
        const weakness = await bestiaryTip.locator('.ui-tooltip-row--monster-weakness').boundingBox()
        assert.ok(resistance.x + resistance.width <= weakness.x)
        assert.equal(resistance.y, weakness.y)
        assert.ok(await bestiaryTip.locator('.ui-tooltip-row').evaluateAll(rows => rows.every(row =>
            row.querySelector('.ui-tooltip-row-label').getBoundingClientRect().top ===
            row.querySelector('.ui-tooltip-row-value').getBoundingClientRect().top)))
        assert.equal(await bestiaryTip.locator('.ui-tooltip-description').innerText(), 'Northern Frostmere Caverns')
        const bestiaryHp = bestiaryTip.locator('.ui-tooltip-top-right')
        assert.equal(await bestiaryHp.isVisible(), false)
        const titleColor = () => bestiaryTip.locator('.ui-tooltip-title').evaluate(el => el.style.color)
        const captionColor = () => journalDialog.locator('.bestiary figcaption').evaluate(el => getComputedStyle(el).color)
        assert.equal(await titleColor(), 'rgb(240, 143, 86)')
        assert.equal(await captionColor(), await titleColor())
        await page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            Object.assign(MyPlayer.myCharRef.value.monsterKnowledge[0].kills[0], {powerRatio: 3, count: 5, maxHp: 180})
        })
        assert.equal(await bestiaryHp.innerText(), '180 HP')
        assert.equal(await titleColor(), 'rgb(220, 32, 50)')
        assert.equal(await captionColor(), await titleColor())
        await page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            MyPlayer.myCharRef.value.monsterKnowledge[0].kills = [{type: 80, count: 1}]
        })
        await journalDialog.locator('.bestiary-icon').click()
        const onlyWeakness = bestiaryTip.locator('.ui-tooltip-row--monster-weakness')
        await onlyWeakness.waitFor({timeout: 5000})
        assert.equal(await bestiaryTip.locator('.ui-tooltip-row').count(), 1)
        assert.equal((await onlyWeakness.boundingBox()).x, (await bestiaryTip.locator('.ui-tooltip-rows').boundingBox()).x)
        await page.evaluate(() => window.restoreKnowledge())
        await bestiaryTip.waitFor({state: 'hidden', timeout: 5000})
        await page.keyboard.press('c')
        await characterDialog.waitFor({timeout: 5000})
        assert.equal(await characterDialog.locator('.dialog-header .tab-item').count(), 3)
        assert.equal(await journalDialog.isVisible(), false)
        await page.keyboard.press('j')
        await journalTab.waitFor({timeout: 5000})
        await checkClick(() => page.locator('#story-log-tab svg').click())
        await checkClick(() => page.locator('#story-log-tab').click(), 0)
        await checkClick(() => journalDialog.locator('.dialog-title').click(), 0)
        await page.locator('#story-log').waitFor({timeout: 5000})
        await page.keyboard.press('j')
        await journalDialog.waitFor({state: 'hidden', timeout: 5000})
        await page.keyboard.press('c')
        await checkClick(() => characterDialog.locator('.tab-item').first().click({timeout: 5000}), 0)
        await page.keyboard.press('c')
        await characterDialog.waitFor({state: 'hidden', timeout: 5000})
        await page.keyboard.press('j')
        await journalTab.waitFor({timeout: 5000})
        await page.keyboard.press('Escape')
        await journalDialog.waitFor({state: 'hidden', timeout: 5000})
        await checkClick(() => page.locator('#btn-backpack').click())
        const inventory = page.locator('#inventory-dialog-backdrop')
        await checkClick(() => inventory.locator('.bag-footer button').click())
        await checkClick(() => inventory.locator('.dialog-close').click())
        const glass = await page.locator('.hud-glass:visible').evaluateAll(nodes =>
            nodes.map(node => Number(getComputedStyle(node).opacity) * Number(getComputedStyle(node.closest('.game-hud')).opacity)))
        assert.deepEqual(glass.map(value => value.toFixed(2)), fighter ? ['0.75', '0.75'] : ['0.75', '0.75', '0.85'])
        const hp = page.locator('#hud-hp')
        const initial = await hp.evaluate(node => node.style.getPropertyValue('--hud-level'))
        const checkFill = async (selector, dimension = 'height') => {
            const levels = await page.locator(selector).evaluate(async (node, dimension) => {
                const targetBar = node.classList.contains('hpFill')
                const liquid = targetBar ? node : node.querySelector('.hud-liquid')
                const size = () => liquid.getBoundingClientRect()[dimension]
                const property = targetBar ? 'width' : '--hud-level'
                const original = node.style.getPropertyValue(property)
                let change = value => node.style.setProperty(property, value)
                if (targetBar) {
                    const {TargetingManager} = await import('/src/gui/targettingManager.ts')
                    const {SelectedTargetPanel} = await import('/src/gui/selectedTargetPanel.ts')
                    change = value => {
                        TargetingManager.selectedTarget.hpPercent = parseFloat(value)
                        SelectedTargetPanel.onFrame(Date.now())
                    }
                }
                const transition = () => node.getAnimations().find(animation => animation.transitionProperty === property)
                transition()?.finish()
                const full = size()
                change('0%')
                const drain = transition()
                drain.pause()
                drain.currentTime = drain.effect.getTiming().duration / 2
                const middle = size()
                change(original)
                const start = size()
                const refill = transition()
                refill.pause()
                refill.currentTime = refill.effect.getTiming().duration / 2
                const rising = size()
                refill.finish()
                return {full, middle, start, rising, end: size()}
            }, dimension)
            assert.ok(levels.middle > 0 && levels.middle < levels.full)
            assert.ok(Math.abs(levels.start - levels.middle) < 1)
            assert.ok(levels.rising > levels.start && levels.rising < levels.full)
            assert.equal(levels.end, levels.full)
        }
        await checkFill('#hud-hp')
        await checkFill(fighter ? '#hud-st' : '#hud-mp')
        if (!fighter) await checkFill('#hud-st', 'width')
        const timings = await hp.evaluate(async node => {
            const {MyStatusPanel} = await import('/src/gui/myStatusPanel.ts')
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const hp = MyStatusPanel.resources.hp
            const change = (current, now) => {
                hp.update(current, 200, now)
                return getComputedStyle(node).transitionTimingFunction
            }
            try {
                change(100, 1000)
                return [
                    change(101, 2000), // Half a percent after a quiet second.
                    change(80, 3000),  // Hit.
                    change(81, 3100),  // Still animating the hit.
                    change(150, 4100), // Large heal.
                    change(149, 5100), // Even small damage keeps its smooth transition.
                ]
            } finally {
                hp.update(MyPlayer.myChar.hp, MyPlayer.myChar.maxHp, Date.now())
            }
        })
        assert.deepEqual(timings, ['steps(4)', 'ease-out', 'ease-out', 'ease-out', 'ease-out'])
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
            const {TargetingManager} = await import('/src/gui/targettingManager.ts')
            TargetingManager.setSelectedTarget(MyPlayer.myChar, false)
        })
        const showParty = () => page.evaluate(async () => {
            const {PartyManager} = await import('/src/data/partyManager.ts')
            PartyManager.receiveState({leaderId: 101, members: ['Eira', 'Borek', 'Veles', 'Freya', 'Radovan'].map((name, i) => ({
                id: 101 + i, name, hp: 91 - i * 13, maxHp: 100, st: 55, maxSt: 100, mp: 30, maxMp: i % 2 ? 0 : 50,
            }))})
        })
        await showParty()
        const targetBar = page.locator('#selectedTargetPanel .hpBlocks')
        await targetBar.waitFor()
        assert.doesNotMatch(await page.locator('#selectedTargetPanel .targetName').innerText(), /%/)
        const hasTexture = locator => locator.evaluate(el => getComputedStyle(el).backgroundImage.includes('url('))
        assert.ok(await hasTexture(targetBar.locator('.hpFill')))
        if (!fighter) assert.ok(await hasTexture(page.locator('#hud-st .hud-liquid')))
        assert.equal(await page.locator('.party-member:visible').count(), 5)
        const player = await page.locator('.myStatusPanelBody').boundingBox()
        const target = await page.locator('#selectedTargetPanel').boundingBox()
        assert.ok(player.x + player.width < target.x - 85)
        await shot('party')
        // Two equally close actions should retain the existing spacebar priority.
        const campfire = enabled => page.evaluate(async enabled => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {GuiButtonsManager: gui} = await import('/src/gui/guiButtonsManager.ts')
            const {x, z} = MyPlayer.myChar.pos
            MyPlayer.nearFireplace = enabled ? {x, z} : null
            gui.nextOpportunityUpdateAt = 0
            gui.onFrame()
        }, enabled)
        const rest = page.locator('#btn-opportunity-resting')
        const cook = page.locator('#btn-opportunity-cooking')
        const checkOpportunitySize = async () => {
            const icon = await rest.locator('img').boundingBox()
            const main = await page.locator('#action-buttons-1 .action-icon').first().boundingBox()
            assert.ok(Math.abs(icon.width - main.width) < 1 && Math.abs(icon.height - main.height) < 1,
                JSON.stringify({icon, main}))
        }
        await campfire(true)
        assert.equal(await rest.locator('.opportunity-caption').innerText(), 'Odpočívat')
        assert.equal(await cook.locator('.opportunity-caption').innerText(), 'Vařit')
        assert.equal(await page.locator('#opportunity-action-buttons kbd').count(), 0)
        assert.equal(await rest.getAttribute('data-primary'), 'true')
        const stroke = button => button.locator('.opportunity-caption').evaluate(el =>
            parseFloat(getComputedStyle(el).webkitTextStrokeWidth))
        assert.ok(await stroke(rest) > await stroke(cook))
        await checkOpportunitySize()
        await shot('opportunities')
        const setLanguage = language => page.evaluate(async language => (await import('/src/i18n/index.ts')).setLocale(language), language)
        await setLanguage('en')
        assert.equal(await rest.locator('.opportunity-caption').innerText(), 'Rest')
        await pressure.hover()
        assert.match(await pressureTip.innerText(), /Combat Pressure/)
        assert.equal(await defenseTerm.textContent(), 'Defense')
        await page.mouse.move(1, 1)
        await setLanguage('cs')
        const resizeActions = size => page.evaluate(async size =>
            (await import('/src/gui/actionButtonsManager.ts')).ActionButtonsManager.updateLayout(size), size)
        const mapControls = page.locator('#gui-buttons .gui-action-button, #system-buttons button')
        const controlSizes = () => mapControls.evaluateAll(nodes => nodes.map(node => node.offsetWidth))
        assert.deepEqual(await controlSizes(), [50, 50, 50, 50])
        await resizeActions(40)
        assert.deepEqual(await controlSizes(), [38, 38, 38, 38])
        await checkOpportunitySize()
        await resizeActions(64)
        assert.deepEqual(await controlSizes(), [50, 50, 50, 50])
        await campfire(false)
        const tabs = page.locator('#setting-dialog-backdrop .dialog-header .tab-item')
        const toggle = key => page.locator('label[for="hud-toggle-' + key + '"]').click({timeout: 5000})
        const closeSettings = async () => {
            const backdrop = page.locator('#setting-dialog-backdrop')
            const phone = await page.locator('#app').getAttribute('data-device') === 'PHONE'
            await checkClick(() => phone ? backdrop.locator('.dialog-close').click({timeout: 5000})
                : backdrop.click({position: {x: 10, y: 10}, timeout: 5000}))
            await backdrop.waitFor({state: 'hidden', timeout: 5000})
        }
        await checkClick(() => page.locator('#system-buttons button').click())
        await checkClick(() => tabs.nth(2).click())
        await checkClick(() => tabs.nth(2).click(), 0)
        await checkClick(() => toggle('fps'))
        await toggle('flow')
        await checkCurrents(false)
        assert.equal(await hp.isVisible(), true)
        await shot('settings')
        await toggle('flow')
        await toggle('hp')
        assert.equal(await hp.isVisible(), false)
        assert.equal(await page.locator('.hud-current canvas:visible').count(), 1)
        await toggle('player')
        assert.equal(await page.locator('.myStatusPanelBody').isVisible(), false)
        assert.equal(await page.locator('.party-member:visible').count(), 5)
        await page.locator('.hud-settings-header button').first().click()
        const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('DARKENLIGHT_STORED_SETTINGS')))
        assert.equal(stored.hud.minimap, false)
        assert.equal(stored.showFps, true)
        await closeSettings()
        for (const selector of ['#miniMapCanvas', '#overlayCanvas', '#selectedTargetPanel', '.party-panel',
            '#gui-buttons', '#action-buttons-1', '#hud-hp', '#hud-st', '#hud-mp', '.quest-tracker']) {
            assert.equal(await page.locator(selector).isVisible(), false, selector)
        }
        assert.equal(await page.locator('#minimap-fps').isVisible(), true)
        await shot('hidden')
        await page.locator('#system-buttons button').click()
        await tabs.nth(2).click()
        await page.locator('.hud-settings-header button').last().click()
        await toggle('fps')
        await closeSettings()
        await checkDesktop()
        assert.equal(await page.locator('.party-member:visible').count(), 5)
        await targetBar.waitFor({timeout: 5000})
        const gemColor = () => page.locator('#target-stone stop').nth(2).evaluate(stop => getComputedStyle(stop).stopColor)
        const colors = new Set([await gemColor()])
        const selectMonster = () => page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {MessageProcessor} = await import('/src/network/messageProcessor.ts')
            const {MonsterManager} = await import('/src/babylon/monsters/monsterManager.ts')
            const {TargetingManager} = await import('/src/gui/targettingManager.ts')
            const {x, z} = MyPlayer.myChar.pos
            MessageProcessor.addMonster({id: -123, tp: 70, x: x + 1, z, alignment: 'neutral', hpp: 80,
                hasAggro: true, aggroOnYou: true})
            MonsterManager.visibleMonsters.add(-123)
            TargetingManager.setSelectedTarget(MonsterManager.monsters.get(-123), false)
        })
        await selectMonster()
        await page.locator('#selectedTargetPanel.neutral').waitFor()
        assert.ok(await hasTexture(targetBar.locator('.hpFill')))
        assert.equal(await targetBar.locator('.hpFill').evaluate(node => node.getAnimations().length), 0)
        await checkFill('#selectedTargetPanel .hpFill', 'width')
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
        const changeDanger = async (powerRatio, skulls, expected) => {
            await page.evaluate(async ({powerRatio, skulls}) => {
                const {MyPlayer} = await import('/src/data/myPlayer.ts')
                const {MessageProcessor} = await import('/src/network/messageProcessor.ts')
                const {TargetingManager} = await import('/src/gui/targettingManager.ts')
                TargetingManager.selectedTarget.nameDisplayTime = Date.now() + 2000
                MessageProcessor.processMonsterDangerChanged({worldId: MyPlayer.worldId,
                    monsters: [{id: -123, skulls, powerRatio}]})
            }, {powerRatio, skulls})
            await page.waitForFunction(expected => {
                const name = document.querySelector('#selectedTargetPanel .targetName > .ui-text-gradient')
                return getComputedStyle(name).backgroundImage.includes(expected)
            }, expected, {timeout: 3000})
            assert.equal(await gemColor(), expected)
        }
        await changeDanger(0.2, 0, 'rgb(255, 224, 76)')
        await page.waitForFunction(async () => {
            const {TargetingManager} = await import('/src/gui/targettingManager.ts')
            return TargetingManager.selectedTarget.model.initialized
        }, null, {timeout: 5000})
        await shot('weak')
        await changeDanger(0.6, 0, 'rgb(248, 184, 81)')
        await changeDanger(1, 0, 'rgb(240, 143, 86)')
        const attributes = page.locator('#selectedTargetPanel .targetAttributes .affectIcon')
        await attributes.nth(1).waitFor({timeout: 5000})
        assert.equal(await attributes.first().evaluate(el => el.offsetWidth), 42)
        const showEffects = enabled => page.evaluate(async enabled => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {MyStatusPanel} = await import('/src/gui/myStatusPanel.ts')
            const {AffectGroups, ClientAffectGroup} = await import('/src/data/affects.ts')
            MyPlayer.affectGroups = enabled ? Object.values(AffectGroups).map(({id}) =>
                new ClientAffectGroup({id, p: 2, af: []})) : []
            MyStatusPanel.refreshAffectGroups()
            return Object.keys(AffectGroups).length
        }, enabled)
        const effectCount = await showEffects(true)
        const effects = page.locator('#myStatusPanel .affectIconImage')
        await effects.evaluateAll(images => Promise.all(images.map(image => image.decode())))
        assert.equal(await effects.evaluateAll(images => new Set(images.map(image => image.src)).size), effectCount)
        assert.equal(await effects.first().evaluate(el => el.parentElement.offsetWidth), 48)
        await shot('enemy')
        await showEffects(false)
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
        async function checkCurrents(enabled) {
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
        await changeDanger(2, 1, 'rgb(230, 88, 68)')
        await page.locator('#selectedTargetPanel.has-skulls').waitFor()
        await changeDanger(3, 2, 'rgb(220, 32, 50)')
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
        await checkClick(() => page.keyboard.press('F10'))
        await page.locator('#act-btn-10 img').waitFor()
        await page.mouse.move(1, 1)
        await page.setViewportSize({width: 844, height: 390})
        await checkDesktop()
        assert.ok((await page.locator('#hud-dock').boundingBox()).x > 0)
        await campfire(true)
        await checkOpportunitySize()
        const prompt = await rest.boundingBox()
        assert.ok(prompt.y + prompt.height < (await page.locator('#hud-dock').boundingBox()).y)
        await shot('narrow-opportunities')
        await campfire(false)
        await shot('narrow')
        await page.locator('#system-buttons button').click()
        await tabs.nth(2).click()
        assert.equal(await page.locator('#setting-dialog-backdrop input[type=range]:visible').count(), 2)
        await tabs.first().click()
        const modes = page.locator('#setting-dialog-backdrop .dialog-actions').first().locator('button')
        for (const [index, device] of [[2, 'PHONE'], [1, 'TABLET'], [0, 'DESKTOP']]) {
            if (device === 'TABLET') await page.setViewportSize({width: 1180, height: 820})
            const profile = device.toLowerCase()
            await checkClick(() => fighter ? modes.nth(index).click() : modes.nth(index).tap())
            assert.equal(await page.locator('#app').getAttribute('data-device'), device)
            const assertWindowSize = async selector => {
                const box = await page.locator(selector + ' > .dialog-window').boundingBox()
                if (device === 'PHONE') assert.deepEqual(box, {x: 0, y: 0, ...page.viewportSize()})
                else assert.ok(box.width < page.viewportSize().width && box.height < page.viewportSize().height)
            }
            await assertWindowSize('#setting-dialog-backdrop')
            if (device === 'DESKTOP') break
            assert.equal(await page.locator('#btn-journal').isVisible(), true)
            assert.equal(await page.locator('#gui-buttons img:visible').count(), 3)
            assert.equal(await page.locator('#joystick-zone').isVisible(), true)
            assert.equal(await page.locator('#btn-target-lock').isVisible(), true)
            assert.equal(await page.locator('.hud-resource:visible').count(), fighter ? 2 : 3)
            assert.equal(await page.locator('#act-btn-10').count(), 1)
            assert.equal(await page.locator('#action-buttons-1 .action-button').count(), 5)
            assert.equal(await page.locator('#hud-suppression').count(), 0)
            assert.equal(await page.locator('#action-buttons-2 .action-button').count(), 5)
            assert.equal(await page.locator('#hud-dock #gui-buttons img').count(), 3)
            assert.equal(await page.locator('#hud-st svg').isVisible(), fighter)
            assert.equal(await page.locator('.action-button kbd:visible').count(), 0)
            const [hp, menu, other] = await Promise.all(['#hud-hp', '#gui-buttons', fighter ? '#hud-st' : '#hud-mp']
                .map(selector => page.locator(selector).boundingBox()))
            assert.ok(hp.x < menu.x && menu.x < other.x && hp.width < 115)
            await campfire(true)
            assert.equal(await rest.isVisible(), true)
            assert.equal(await rest.locator('.opportunity-caption').isVisible(), false)
            await campfire(false)
            await closeSettings()
            await page.mouse.move(1, 1)
            await shot(profile + '-idle')
            const vendor = await page.evaluate(async () => {
                const {GuiButtonsManager: gui} = await import('/src/gui/guiButtonsManager.ts')
                const talk = document.querySelector('#btn-opportunity-npc_use')
                const original = gui.clickOnNpcUseButton
                let opens = 0
                gui.clickOnNpcUseButton = () => {
                    opens++
                    window.dispatchEvent(new CustomEvent('ui:open-npc-use', {detail: {
                        id: -101, name: 'Test vendor', initialFeature: 'vendor',
                        features: [{type: 'vendor', categories: {resources: [{tp: 'R', cb: 1, name: 'Wood', price: 1}]}}],
                    }}))
                }
                try {
                    talk.dispatchEvent(new PointerEvent('pointerdown', {pointerType: 'touch', cancelable: true}))
                    const onPress = opens
                    talk.dispatchEvent(new PointerEvent('pointerup', {pointerType: 'touch', cancelable: true}))
                    talk.click()
                    await new Promise(requestAnimationFrame)
                    const buy = document.querySelector('.npc-vendor-buy-button')
                    const rect = buy.getBoundingClientRect()
                    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
                    hit.click()
                    return {onPress, opens, intercepted: hit.matches('.dialog-backdrop')}
                } finally {
                    gui.clickOnNpcUseButton = original
                }
            })
            const phone = device === 'PHONE'
            assert.deepEqual(vendor, {onPress: phone ? 0 : 1, opens: 1, intercepted: phone})
            // The test vendor is out of range, so any attempted purchase produces an error.
            const purchase = page.locator('.npc-purchase-effect-error')
            if (phone) {
                assert.equal(await purchase.count(), 0)
                const buy = page.locator('.npc-use-dialog-window:not([inert]) .npc-vendor-buy-button')
                await buy.waitFor({timeout: 2000})
                await (fighter ? buy.click() : buy.tap())
            }
            await purchase.waitFor({timeout: 2000})
            await page.locator('.npc-use-dialog-window .dialog-close').click()
            if (phone) {
                // Bereg's active quest has a single reply, which ends the conversation.
                const cdp = await page.context().newCDPSession(page)
                const point = await page.evaluate(async () => {
                    const name = 'Bereg Kendall'
                    const conversation = {speaker: name, text: 'story.actOne.mineCleanup.reminder',
                        replies: [{id: 'leave', text: 'story.actOne.mineCleanup.leave'}]}
                    window.dispatchEvent(new CustomEvent('ui:open-npc-use', {detail: {
                        id: 3, name, features: [{type: 'quests', conversation}, {type: 'trainer'}],
                    }}))
                    await new Promise(requestAnimationFrame)
                    const rect = document.querySelector('.npc-use-dialog-window[inert] .conversation-reply').getBoundingClientRect()
                    return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2}
                })
                await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point]})
                await page.locator('.npc-use-dialog-window:not([inert])').waitFor({timeout: 2000})
                await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []})
                await cdp.detach()
                const reply = page.locator('.npc-use-dialog-window .conversation-reply')
                assert.equal(await reply.isVisible(), true, 'releasing a guarded touch must not dismiss Bereg')
                assert.equal(await reply.isEnabled(), true, 'releasing a guarded touch must not send leave')
                const training = page.locator('.npc-use-feature-tabs button').last()
                await (fighter ? training.click() : training.tap())
                await page.locator('.npc-trainer-tabs').waitFor({timeout: 2000})
                await page.locator('.npc-use-dialog-window .dialog-close').click()
            }
            if (!fighter) {
                await checkClick(() => page.locator('#hud-dock #btn-journal').tap())
                await journalTab.waitFor({timeout: 5000})
                await assertWindowSize('#journal-dialog-backdrop')
                await page.keyboard.press('Escape')
                await journalDialog.waitFor({state: 'hidden', timeout: 5000})
            }
            await selectMonster()
            await showEffects(true)
            await attributes.nth(1).waitFor({timeout: 5000})
            const iconSize = 38
            assert.equal(await effects.first().evaluate(el => el.parentElement.offsetWidth), iconSize)
            assert.equal(await attributes.first().evaluate(el => el.offsetWidth), iconSize)
            const badge = await attributes.last().locator('.affectIconCount').boundingBox()
            const bar = await targetBar.boundingBox()
            if (device === 'PHONE') {
                const panel = await page.locator('#selectedTargetPanel').boundingBox()
                const dock = await page.locator('#hud-dock').boundingBox()
                assert.equal(panel.y, 0)
                assert.equal(await page.locator('#selectedTargetPanel .target-vines').isVisible(), false)
                assert.ok(Math.abs(dock.y + dock.height - page.viewportSize().height) < 1)
                assert.ok((await attributes.first().boundingBox()).x > bar.x + bar.width)
                assert.ok(badge.y + badge.height <= panel.y + panel.height)
                await showParty()
                const last = await page.locator('.party-member').nth(4).boundingBox()
                assert.ok(last.y + last.height <= (await page.locator('#joystick-zone').boundingBox()).y)
            } else {
                assert.ok(badge.y >= bar.y + bar.height)
            }
            const row = page.locator('.affectsIcons--adverse')
            assert.ok(await row.evaluate(el => el.clientWidth % (el.children[1].offsetLeft - el.children[0].offsetLeft) === 0))
            await shot(profile)
            if (device === 'PHONE') {
                await page.evaluate(async () => {
                    const {PartyManager} = await import('/src/data/partyManager.ts')
                    PartyManager.reset()
                    const craftingCategories = ['weapons', 'bows', 'stavesAndWands', 'metalArmor', 'leatherArmor', 'jewels']
                    window.dispatchEvent(new CustomEvent('ui:open-npc-use', {detail: {
                        id: 101, name: 'Harlan Forge', titleCZ: 'Řemeslník', initialFeature: 'crafting',
                        features: [{type: 'sell'}, {type: 'crafting', craftingCategories}, {type: 'repairer'}],
                    }}))
                })
                const categories = page.locator('.npc-crafting-categories')
                await categories.waitFor({timeout: 5000})
                assert.ok(await categories.evaluate(el => el.scrollHeight === el.clientHeight &&
                    new Set(Array.from(el.children, button => button.offsetTop)).size === 2))
                await shot('phone-categories')
                await page.locator('.npc-use-dialog-window .dialog-close').click()
            }
            await showEffects(false)
            await page.evaluate(async () => (await import('/src/babylon/monsters/monsterManager.ts')).MonsterManager.removeMonster(-123, false))
            await page.locator('#system-buttons button').click()
            await tabs.nth(2).click()
            assert.equal(await page.locator('#setting-dialog-backdrop input[type=range]:visible').count(), 3)
            assert.equal(await page.locator('#hud-toggle-hp').count(), 1)
            const slider = page.locator('#setting-dialog-backdrop input[type=range]:visible').first()
            if (device === 'PHONE') {
                const fraction = await slider.evaluate(input => (input.valueAsNumber - input.min) / (input.max - input.min))
                assert.ok(Math.abs(fraction - 0.3) < 0.001)
                const map = await page.locator('#miniMapCanvas').boundingBox()
                const rail = await page.locator('#action-buttons-1').boundingBox()
                assert.ok(map.y + map.height < rail.y && map.x + map.width > rail.x)
            }
            await campfire(true)
            const layouts = page.locator('#setting-dialog-backdrop .dialog-actions:visible').first().locator('button')
            for (const [tab, columns, rows] of [[0, 1, 10], [2, 5, 6], [1, 2, 5]]) {
                await layouts.nth(tab).click({timeout: 5000})
                const widths = await slider.evaluate(input => {
                    const set = value => {
                        input.value = value
                        input.dispatchEvent(new Event('input', {bubbles: true}))
                        return document.getElementById('act-btn-1').getBoundingClientRect().width
                    }
                    return [input.min, '48', input.max].map(set)
                })
                assert.ok(widths[0] < widths[1] && widths[2] >= widths[1] * 1.25, profile + ' slider ' + widths)
                if (tab === 1) {
                    const previousMaximum = device === 'PHONE' ? 48 : 66
                    assert.ok(Math.abs(widths[1] - previousMaximum) < 1, profile + ' midpoint ' + widths)
                }
                const slots = await page.locator('.action-button:visible').evaluateAll(nodes =>
                    nodes.map(el => el.getBoundingClientRect().toJSON()))
                assert.equal(slots.length, 10)
                assert.equal(new Set(slots.map(r => r.x)).size, columns)
                assert.equal(new Set(slots.map(r => r.y)).size, rows)
                const opportunities = await page.locator('#opportunity-action-buttons .gui-action-button:visible')
                    .evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().toJSON()))
                assert.equal(opportunities.length, 2)
                const controls = [...slots, ...opportunities]
                assert.ok(controls.every(r => r.width > 0 && r.y >= 0 && r.bottom <= page.viewportSize().height))
                for (const selector of ['#btn-target-lock', '#hud-dock', '#miniMapCanvas', '#system-buttons button']) {
                    const box = await page.locator(selector).boundingBox()
                    assert.ok(controls.every(r => r.x >= box.x + box.width || r.right <= box.x ||
                        r.y >= box.y + box.height || r.bottom <= box.y), selector + ' overlaps ' + profile + ' actions')
                }
                if (tab !== 1) {
                    await closeSettings()
                    await shot(profile + (tab === 0 ? '-column' : '-corner'))
                    await page.locator('#system-buttons button').click()
                    await tabs.nth(2).click()
                }
            }
            await campfire(false)
            await toggle('aim')
            assert.equal(await page.locator('#btn-target-lock').isVisible(), false)
            await toggle('aim')
            assert.equal(await page.locator('#btn-target-lock').isVisible(), true)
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

        // A skills link opens the requested monster, even after a previous visit to Quests.
        await page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {StoryManager} = await import('/src/data/storyManager.ts')
            StoryManager.initializeQuests('completed')
            MyPlayer.myCharRef.value.monsterKnowledge = [{
                category: 'ARACHNIDS', level: 3, damageBonusPercent: 12, progressPercent: 5,
                experience: 7400, nextExperienceRequired: 15000,
                kills: [{type: 80, count: 31}, {type: 86, count: 2}],
            }]
        })
        await page.keyboard.press('c')
        await characterDialog.locator('.tab-item').last().click({timeout: 5000})
        await characterDialog.locator('.monster-knowledge-row .skill-name').click()
        const spider = characterDialog.locator('.monster-link').last()
        const spiderName = await spider.innerText()
        await spider.click()
        await journalDialog.locator('#story-bestiary-tab[aria-selected="true"]').waitFor({timeout: 5000})
        assert.equal(await journalDialog.locator('#story-quests').isVisible(), false)
        await page.mouse.move(0, 0)
        assert.equal(await bestiaryTip.locator('.ui-tooltip-title').innerText(), spiderName)
        assert.ok(await page.evaluate(async () => {
            const {TooltipOverlayManager} = await import('/src/gui/tooltipOverlayManager.ts')
            return TooltipOverlayManager.isPinnedFor('bestiary-86')
        }))
        await page.keyboard.press('j')
        await journalDialog.waitFor({state: 'hidden', timeout: 5000})
        await page.keyboard.press('j')
        await journalTab.waitFor({timeout: 5000})
        assert.deepEqual(errors, [])
    } finally {
        await browser?.close()
        await vite.close()
    }
}
require('./saveDatabase.cjs')(main).catch(error => {console.error(error); process.exitCode = 1})
