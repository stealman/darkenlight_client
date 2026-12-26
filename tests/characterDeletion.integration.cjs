const assert = require('node:assert/strict')
const {join, resolve} = require('node:path')
const {chromium} = require('playwright-core')
const {mkdtemp, rm} = require('node:fs/promises')

async function main(saves) {
    const root = resolve(__dirname, '..')
    process.env.VITE_GM_MODE = 'true'
    const cacheDir = await mkdtemp(join(root, 'node_modules/.vite-deletion-test-'))
    const {createServer} = await import('vite')
    const vite = await createServer({root, cacheDir, configFile: join(root, 'vite.config.js'), server: {host: '127.0.0.1', port: 0}, logLevel: 'warn'})
    let browser
    try {
        await vite.listen()
        browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader']})
        const page = await browser.newPage({viewport: {width: 1280, height: 800}})
        page.setDefaultTimeout(60000)
        const errors = []
        page.on('pageerror', error => errors.push(error.stack))
        await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/`)
        await page.locator('#local-character-name').waitFor()
        const profiles = await page.evaluate(async () => {
            const store = await import('/src/local/saveStore.ts')
            const hero = await store.createProfile('DeleteHero', false, 'FIGHTER')
            const gm = await store.createProfile('KeepGM', true, 'MYSTIC')
            for (const profile of [hero, gm]) {
                const session = store.saveSession(profile.id)
                await session.load()
                const character = {_id: {$oid: '123456789012345678901234'}, name: profile.name,
                    class: profile.gm ? 'GM' : profile.classKey, gameData: {world: 1}, skillSet: {}, inventory: {}, equipSet: {}}
                await session.write(JSON.stringify({schemaVersion: 2, contentId: 'test', collections: {characters: [character]}}))
            }
            return {hero, gm}
        })
        await page.reload()
        const remove = page.locator(`[data-delete-profile-id="${profiles.hero.id}"]`)
        await remove.click()
        await page.getByText(/DeleteHero.*trvale smazány/).waitFor()
        await page.getByRole('button', {name: 'Zrušit', exact: true}).click()
        assert.equal(await page.locator(`[data-profile-id="${profiles.hero.id}"]`).count(), 1)
        assert.equal((await saves.findOne({_id: profiles.hero.id})).save.collections.characters[0].name, 'DeleteHero')
        await remove.click()
        await page.getByRole('button', {name: 'Smazat', exact: true}).click()
        await page.locator(`[data-profile-id="${profiles.hero.id}"]`).waitFor({state: 'detached'})
        const remaining = await page.evaluate(async ({hero, gm}) => {
            const store = await import('/src/local/saveStore.ts')
            return {profiles: await store.listProfiles(), deletedSave: await store.loadSave(hero.id).then(() => 'unexpected success', error => error.message), retainedSave: await store.loadSave(gm.id)}
        }, profiles)
        assert.deepEqual(remaining.profiles.map(profile => profile.id), [profiles.gm.id])
        assert.equal(remaining.deletedSave, 'Character not found')
        assert.equal(JSON.parse(remaining.retainedSave).collections.characters[0].name, 'KeepGM')
        await page.reload()
        await page.locator(`[data-delete-profile-id="${profiles.gm.id}"]`).click()
        await page.getByRole('button', {name: 'Smazat', exact: true}).click()
        await page.locator('#local-character-name').waitFor()
        assert.equal(await saves.countDocuments(), 0)
        await page.reload()
        await page.locator('#local-character-name').waitFor()
        const nativeCalls = await page.evaluate(async id => {
            const calls = []
            window.__TAURI_INTERNALS__ = {invoke: async (command, args) => { calls.push({command, args}) }}
            try { await (await import('/src/local/saveStore.ts')).deleteProfile(id) }
            finally { delete window.__TAURI_INTERNALS__ }
            return calls
        }, profiles.hero.id)
        assert.deepEqual(nativeCalls, [{command: 'delete_character_profile', args: {id: profiles.hero.id}}])
        assert.deepEqual(errors, [])
        console.log('PASS: cancel preserves save; confirmed player/GM deletion removes profile and save, preserves other characters and survives reload; desktop command dispatch verified')
    } finally {
        await browser?.close()
        await vite.close()
        if (!cacheDir.startsWith(join(root, 'node_modules/.vite-deletion-test-'))) throw new Error('Unsafe test cache cleanup')
        await rm(cacheDir, {recursive: true, force: true})
    }
}
require('./saveDatabase.cjs')(main).catch(error => { console.error(error); process.exitCode = 1 })
