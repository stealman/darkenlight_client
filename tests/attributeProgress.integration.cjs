const assert = require('node:assert/strict')
const {chromium} = require('playwright-core')
const {join, resolve} = require('node:path')

// Mount the actual dialog with private combat snapshots, without opening a save.
const fixture = `
import './gameMain.js'
import {createApp} from 'vue'
import CharacterDialog from './vue/views/character/CharacterDialog.vue'
import AreaAnnouncement from './vue/views/AreaAnnouncement.vue'
import {ActivityLogManager} from './data/activityLogManager'
import {MyPlayer} from './data/myPlayer'
import {MyCombatData} from './data/myCombatData'
import {TooltipOverlayManager} from './gui/tooltipOverlayManager'
import {setLocale} from './i18n'
import {attributeProgress, trainAttributes} from '@game/character/attributeTraining'
import {GameClasses} from '@game/character/classes/gameClass'
import {SkillSet, SkillSetTO, SkillProgress} from '@game/character/skills/skillSet'
const gameClass = GameClasses.FIGHTER
const state = {}
const skills = new SkillSet()
skills.axes = new SkillProgress(3, 35625)
MyPlayer.myCharRef.value = {
    id: 1, name: 'Eldric', hp: 91, maxHp: 122, gameClass, skillCaps: gameClass.skillCaps,
    skillSet: new SkillSetTO(skills, gameClass.skillCaps), getWeapon: () => ({damageTypes: ['PHYSICAL_SLASH']}),
}
window.train = xp => {
    trainAttributes(gameClass, state, 'axes', xp)
    const training = attributeProgress(gameClass, state)
    MyCombatData.consumeData({id: 1, training, str: training.str.base, agi: training.agi.base, int: 12, wis: 12,
        patk: 24, aaCd: 1500, armor: 32, magicDefense: 5.6, precision: 22, defense: 19})
}
window.train(18000)
ActivityLogManager.initialize(1, 'training-test')
window.logEntries = () => ActivityLogManager.state.entries.map(entry => entry.text)
window.advanceSkill = () => {
    const character = MyPlayer.myCharRef.value
    character.skillSet = {...character.skillSet, swords: {rank: 1, experience: 0}}
    character.skillSet = {...character.skillSet, swords: {rank: 1, experience: 100}}
}
window.setLocale = setLocale
setLocale('cs')
TooltipOverlayManager.initialize()
createApp(CharacterDialog).mount('#appWrapper')
createApp(AreaAnnouncement, {questAnnouncement: null}).mount(document.body.appendChild(document.createElement('div')))
`

async function main() {
    const root = resolve(__dirname, '..')
    const {createServer} = await import('vite')
    const vite = await createServer({
        root, cacheDir: join(root, 'node_modules/.vite-training-test'),
        plugins: [{name: 'dialog-fixture', enforce: 'pre', transform(code, id) {
            if (id.endsWith('/src/main.js')) return fixture
        }}],
        server: {host: '127.0.0.1', port: 0}, logLevel: 'error',
    })
    let browser
    try {
        await vite.listen()
        browser = await chromium.launch({channel: 'chrome', headless: true})
        const page = await browser.newPage({viewport: {width: 1280, height: 800}})
        page.setDefaultTimeout(20000)
        const errors = []
        page.on('pageerror', e => {errors.push(e.message); console.error(e.message)})
        await page.route('https://**', route => route.abort())
        await page.goto('http://127.0.0.1:' + vite.httpServer.address().port)
        const values = page.locator('.attribute-progress')
        await values.first().waitFor()
        await page.evaluate(() => document.fonts.ready)
        assert.deepEqual(await values.allInnerTexts(), ['25', '22', '12', '12'])
        const magicDefense = page.locator('.character-overview-attribute--wis .character-overview-derived-stat')
        assert.equal(await magicDefense.locator('.character-overview-derived-label').textContent(), 'Magická obrana')
        assert.equal(await magicDefense.locator('.character-overview-derived-value').innerText(), '6')
        const fill = () => values.locator('.attribute-number').evaluateAll(nodes =>
            nodes.map(node => parseFloat(node.style.backgroundSize.split(' ')[1])))
        assert.deepEqual((await fill()).map(Math.floor), [73, 32, 0, 0])
        await values.first().click()
        if (process.env.TRAINING_PREVIEW) await page.screenshot({path: 'node_modules/.vite-training-test/attributes.png'})
        const tooltip = page.locator('#uiTooltipOverlay')
        const tooltipText = async () => (await tooltip.innerText()).replace(/\s/g, '')
        assert.equal(await tooltipText(), '73%3375/4575XP')
        assert.deepEqual(await page.evaluate(() => window.logEntries()), [])
        await page.evaluate(() => window.train(17625))
        const announcement = page.locator('.area-announcement .quest-announcement')
        assert.equal(await announcement.locator('small').innerText(), 'Atribut zvýšen')
        assert.equal((await announcement.locator('span').textContent()).trim(), 'Síla – 28')
        assert.equal(await page.evaluate(() => window.logEntries()[0]), 'Atribut zvýšen: Síla 25 → 28')
        assert.equal(await values.first().innerText(), '28')
        assert.equal((await fill())[0], 0)
        assert.equal(await tooltipText(), '0%0/14250XP')
        await page.keyboard.press('Escape')
        await page.evaluate(() => window.setLocale('en'))
        await page.setViewportSize({width: 620, height: 500})
        assert.equal(await magicDefense.locator('.character-overview-derived-label').textContent(), 'Magic defense')
        assert.ok(await values.evaluateAll(items => items.every(el => el.scrollWidth <= el.clientWidth)))
        await page.getByRole('button', {name: 'Skills', exact: true}).click()
        if (process.env.TRAINING_PREVIEW) await page.screenshot({path: 'node_modules/.vite-training-test/skills.png'})
        const row = page.locator('.skill-row').filter({has: page.locator('.pi-lock')})
        assert.match(await row.innerText(), /100%/)
        await row.locator('.skill-progress-stack').click()
        assert.match(await tooltip.innerText(), /promotion/)
        assert.match(await tooltip.innerText(), /22,500 \/ 22,500/)
        const gains = await page.evaluate(() => {
            const before = window.logEntries().length
            window.advanceSkill()
            return window.logEntries().slice(before)
        })
        assert.deepEqual(gains, ['Skill increased: Swords 0 → 1 (Novice)'])
        assert.deepEqual(errors, [])
        console.log('PASS attribute progress, pinned updates, narrow layout and locked Expert progress')
    } finally {
        await browser?.close()
        await vite.close()
    }
}
main().catch(error => {console.error(error); process.exitCode = 1})
