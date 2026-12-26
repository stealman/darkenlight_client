const assert = require('node:assert/strict')
const {chromium} = require('playwright-core')
const {createServer} = require('vite')

async function main() {
    process.env.VITE_GM_MODE = 'false'
    const server = await createServer({server: {host: '127.0.0.1', port: 0, hmr: false}, logLevel: 'warn'})
    let browser
    try {
        await server.listen()
        browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader']})
        const page = await browser.newPage({viewport: {width: 1280, height: 900}})
        page.setDefaultTimeout(90000)
        const errors = []
        page.on('pageerror', error => {errors.push(error.message); console.error(error)})
        await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
        await page.locator('#local-character-name').fill('TestMystic')
        await page.locator('form summary').click()
        const gm = page.locator('label[for="local-character-gm"]')
        await gm.click()
        assert.ok(await page.locator('#local-character-godmode').isDisabled())
        await gm.click()
        if (!await page.locator('form details').evaluate(details => details.open)) await page.locator('form summary').click()
        await page.locator('label[for="local-character-godmode"]').click()
        assert.ok(await page.locator('#local-character-gm').isDisabled())
        await page.locator('form button').click()
        await page.locator('.guest-character-class-option button').nth(1).click()
        await page.locator('.guest-character-creation-continue-action').click()
        await page.locator('.awakening-prompt button').click()
        const button = page.getByRole('button', {name: 'God Panel'})
        await button.waitFor()
        await page.keyboard.press('g')
        const panel = page.locator('#gmPanel')
        await panel.waitFor()
        assert.equal(await panel.locator('nav').count(), 0)
        const option = name => panel.getByRole('checkbox', {name})
        assert.ok(await option('Do not aggro').isChecked())
        assert.ok(!await option('One-shot').isChecked())
        assert.ok(await option('Weak hits').isChecked())
        const speed = await page.evaluate(async () => (await import('/src/data/myPlayer.ts')).MyPlayer.myChar.runSpeed)
        await option('Fast mode').check()
        await page.waitForFunction(async speed => (await import('/src/data/myPlayer.ts')).MyPlayer.myChar.runSpeed === 3 * speed, speed)
        await panel.getByRole('button', {name: 'Night', exact: true}).click()
        await page.waitForFunction(async () => (await import('/src/babylon/scene/lights.ts')).Lights.getGameTimeInfo().time === '00:00')
        await panel.getByRole('button', {name: 'Natural cycle'}).click()
        await option('Do not aggro').uncheck()
        await page.evaluate(async () => {
            const {Connector} = await import('/src/network/connector.ts')
            const send = Connector.sendMessage
            Connector.sendMessage = function(message) {
                if (message.t === 1030) window.oneShotEnabled = message.d.enabled
                if (message.t === 1031) window.weakHitsEnabled = message.d.enabled
                return send.call(this, message)
            }
        })
        await option('One-shot').check()
        assert.equal(await page.evaluate(() => window.oneShotEnabled), true)
        await option('Weak hits').uncheck()
        assert.equal(await page.evaluate(() => window.weakHitsEnabled), false)
        await page.keyboard.press('g')
        await panel.waitFor({state: 'hidden'})
        await page.evaluate(() => window.dispatchEvent(new Event('game:session-ended')))
        await page.locator('.camp-new').waitFor()
        await page.locator('.camp-play').click()
        await button.click()
        await panel.waitFor()
        assert.equal(await page.evaluate(async () => (await import('/src/data/myPlayer.ts')).MyPlayer.myChar.className), 'MYSTIC')
        for (const name of ['Do not aggro', 'Fast mode', 'One-shot']) assert.ok(!await option(name).isChecked())
        assert.ok(await option('Weak hits').isChecked())
        assert.deepEqual(errors, [])
        console.log('PASS GODMODE character creation, panel controls and reload')
    } finally {
        await browser?.close()
        await server.close()
    }
}

require('./saveDatabase.cjs')(main).catch(error => {console.error(error); process.exitCode = 1})
