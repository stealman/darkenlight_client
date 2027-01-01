const assert = require('node:assert/strict')
const {chromium} = require('playwright-core')
const {createServer} = require('vite')

async function main() {
    let server, browser
    process.env.VITE_GM_MODE = 'false'
    try {
        server = await createServer({server: {host: '127.0.0.1', port: 0}, logLevel: 'warn'})
        await server.listen()
        browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader']})
        const page = await browser.newPage(process.argv.includes('--touch')
            ? {viewport: {width: 844, height: 390}, isMobile: true, hasTouch: true}
            : {viewport: {width: 1280, height: 900}})
        page.setDefaultTimeout(90000)
        const errors = []
        page.on('pageerror', error => errors.push(String(error)))
        page.on('console', message => {if (message.type() === 'error') {errors.push(message.text()); console.error(message.text())}})
        await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
        const waitPreviews = async () => {
            await page.waitForFunction(() => {
                const button = document.querySelector('.guest-character-class-label')
                return button && !button.disabled
            })
            await page.evaluate(async () => {
                const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                await Renderer.scene.whenReadyAsync()
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            })
        }
        const previewTextures = () => page.evaluate(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            return Renderer.scene.meshes.filter(mesh => mesh.skeleton && mesh.isEnabled() && mesh.getTotalVertices() > 0)
                .map(mesh => mesh.material.albedoTexture.name)
        })
        const chooseGender = async gender => {
            await page.locator('.guest-character-gender button').nth(gender === 'F' ? 1 : 0).click()
            await waitPreviews()
            const textures = await previewTextures()
            assert.equal(textures.length, 2)
            assert.ok(textures.every(texture => texture.includes('wardrobe.jpg')))
        }
        const waitGame = async () => {
            await page.evaluate(async () => {
                window.__genderRuntime = {MyPlayer: (await import('/src/data/myPlayer.ts')).MyPlayer,
                    GameManager: (await import('/src/GameManager.ts')).GameManager}
            })
            await page.waitForFunction(() => window.__genderRuntime.GameManager.started
                && window.__genderRuntime.MyPlayer.myChar?.model?.initialized === true
                && !!document.querySelector('#renderCanvas.game-session-canvas--visible'))
        }
        const appearance = () => page.evaluate(async () => {
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const character = MyPlayer.myChar
            return {gender: character.gender, slots: [...character.model.equipSet.keys()],
                texture: character.model.model.getChildMeshes().find(mesh => mesh.skeleton).material.albedoTexture.name,
                armor: character.model.equipSet.get('BODY')?.type.id,
                weapon: character.model.equipSet.get('WEAPON')?.type.id}
        })
        const logout = async () => {
            await page.evaluate(() => window.dispatchEvent(new Event('game:session-ended')))
            await page.locator('.camp-new').waitFor()
        }
        await page.locator('#local-character-name').fill('FemaleHero')
        await page.locator('form button').click()
        await waitPreviews()
        await chooseGender('F')
        await chooseGender('M')
        await chooseGender('F')
        const previewGear = await page.evaluate(async () => {
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const owners = [...new Set([...EquipManager.equippedItems.values()].flatMap(set => [...set]).map(item => item.parent))]
                .filter(owner => owner.parent?.id === -9001 || owner.parent?.id === -9002)
            if (owners.length !== 2) throw new Error('Missing class preview models')
            const fighter = owners.find(owner => owner.parent.className === 'FIGHTER')
            const mystic = owners.find(owner => owner.parent.className === 'MYSTIC')
            const attacks = [fighter.slashAnim, fighter.slashAnim2, fighter.leftSlashAnim, fighter.rightSlashAnim].filter(Boolean)
            window.__previewAction = () => {
                if (attacks.includes(fighter.actualAnim)) return 'attack'
                if (mystic.actualAnim === mystic.spellCastingWandAnim) return 'cast'
                return null
            }
            for (const owner of owners) {
                const body = owner.model.getChildMeshes().find(mesh => mesh.skeleton)
                const head = owner.equipSet.get('FACE')?.type.mesh.material
                if (!head?.albedoTexture.name.includes('human_female_head_1.png')) throw new Error('Missing runtime female head in class preview')
                if (owner.equipSet.get('FACE').bone.name !== 'Head' || !owner.equipSet.get('FACE').type.mesh.isVerticesDataPresent('characterHair')) {
                    throw new Error('Missing shared head and hair in preview')
                }
                if (body.material.unlit || head.unlit || body.subMeshes.length !== 1 || body.subMeshes[0].indexCount !== body.getTotalIndices()) {
                    throw new Error('Incomplete wardrobe mesh in preview')
                }
            }
            return Object.fromEntries(owners.map(owner => [owner.parent.className,
                Object.fromEntries([...owner.equipSet].filter(([slot]) => slot !== 'FACE')
                    .map(([slot, item]) => [slot, item.type.id]))]))
        })
        assert.deepEqual(previewGear, {
            FIGHTER: {WEAPON: 110, BODY: 2000},
            MYSTIC: {WEAPON: 549, BODY: 3000, LEFT_PAULDRON: 3200, RIGHT_PAULDRON: 3200},
        })
        const classes = page.locator('.guest-character-class-label')
        const activate = index => process.argv.includes('--touch') ? classes.nth(index).tap() : classes.nth(index).click()
        assert.equal(await page.evaluate(() => window.__previewAction()), null)
        await classes.nth(1).hover()
        await classes.nth(1).focus()
        await waitPreviews()
        assert.equal(await page.evaluate(() => window.__previewAction()), null)
        assert.equal(await page.locator('.guest-character-preview canvas').first().evaluate(canvas => canvas.classList.contains('active')), true)
        await activate(1)
        await page.waitForFunction(() => window.__previewAction() === 'cast', null, {timeout: 5000})
        if (process.env.GENDER_SCREENSHOT) await page.screenshot({path: process.env.GENDER_SCREENSHOT})
        await activate(0)
        await page.waitForFunction(() => window.__previewAction() === 'attack', null, {timeout: 5000})
        await page.evaluate(() => { delete window.__previewAction })
        if (process.argv.includes('--layout-only')) {
            assert.equal(await page.locator('.guest-character-gender button').nth(1).getAttribute('aria-pressed'), 'true')
            assert.ok(await page.locator('.guest-character-creation-continue-action').isVisible())
            assert.deepEqual(errors, [])
            console.log('PASS: touch layout, accessible gender symbols and both live female previews')
            return
        }
        await page.locator('.guest-character-creation-continue-action').click()
        await waitGame()
        await page.locator('.awakening-prompt button').click()
        await page.locator('#system-buttons').waitFor()
        let state = await appearance()
        assert.equal(state.gender, 'F')
        assert.match(state.texture, /human_female\.png/)
        assert.ok(state.slots.includes('FACE') && !state.slots.includes('HEAD'))
        assert.equal(state.armor, undefined)
        assert.equal(state.weapon, 150)
        await page.locator('#btn-character').click()
        const dyes = page.locator('.clothing-row')
        await dyes.nth(0).locator('input[type=color]').fill('#aabbcc')
        const getClothing = () => page.evaluate(() => window.__genderRuntime.MyPlayer.myChar.clothing)
        assert.deepEqual(await getClothing(), {shirt: '#aabbcc', trousers: '#584c40'})
        await page.locator('.clothing-note button').click()
        assert.deepEqual(await getClothing(), {shirt: '#bfa67f', trousers: '#584c40'})
        await dyes.nth(0).locator('.swatches button').nth(4).click()
        await dyes.nth(1).locator('.swatches button').nth(6).click()
        const choice = {shirt: '#556043', trousers: '#465979'}
        assert.deepEqual(await getClothing(), choice)
        assert.equal(await dyes.locator('button[aria-pressed=true]').count(), 2)
        await page.evaluate(() => window.dispatchEvent(new Event('ui:open-character')))
        const saved = await page.evaluate(async () => {
            const {Connector} = await import('/src/network/connector.ts')
            const {listProfiles, loadSave} = await import('/src/local/saveStore.ts')
            await Connector.save()
            const profile = (await listProfiles()).find(profile => profile.name === 'FemaleHero')
            return {profile, character: JSON.parse(await loadSave(profile.id)).collections.characters[0]}
        })
        assert.equal(saved.profile.gender, 'F')
        assert.equal(saved.character.gender, 'F')
        assert.deepEqual(saved.character.clothing, choice)
        assert.deepEqual(saved.character.inventory.items, [])
        assert.deepEqual(Object.keys(saved.character.equipSet), ['weapon'])
        assert.equal(saved.character.equipSet.weapon.cbId, 3)
        // A live bot update exercises both pools in the same scene and stable message 89.
        await page.evaluate(async () => {
            const {CharacterManager} = await import('/src/babylon/character/characterManager.ts')
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const {MessageProcessor} = await import('/src/network/messageProcessor.ts')
            const player = MyPlayer.myChar
            const id = -77001
            await CharacterManager.addCharacter({id, name: 'Test bot', gender: 'F', bot: true, cls: 'FIGHTER',
                x: player.pos.x + 1, z: player.pos.z, bsz: 0.8, hp: 100, mhp: 100, st: 100, mst: 100,
                mp: 0, mmp: 0, equipSet: {}})
            const bot = CharacterManager.characters.get(id)
            bot.insideView = true
            await bot.model.initAsync()
            for (const gender of ['M', 'F', 'M', 'F']) {
                await MessageProcessor.processResponse([{t: 89, d: {id, name: 'Test bot', gender}}])
                const texture = bot.model.model.getChildMeshes().find(mesh => mesh.skeleton).material.albedoTexture.name
                if (!texture.includes(gender === 'F' ? 'human_female.png' : 'human_male.jpg')) throw new Error('Gender pool mixed body meshes')
                if (!bot.model.equipSet.has('FACE')) throw new Error('Wrong detachable head for gender')
            }
            CharacterManager.removeCharacter(id)
        })
        await page.evaluate(async () => {
            const {NpcManager} = await import('/src/babylon/npc/npcManager.ts')
            const {MyPlayer} = await import('/src/data/myPlayer.ts')
            const position = {x: MyPlayer.myChar.pos.x + 1, z: MyPlayer.myChar.pos.z}
            const data = {id: 77002, name: 'Test NPC', gender: 'F', type: 'common', bodyType: 'steve',
                equipment: {}, bsz: 0.8, ...position}
            await NpcManager.addNpc(data)
            const npc = NpcManager.npcs.get(data.id)
            npc.insideView = true
            await npc.model.initAsync()
            if (npc.gender !== 'F' || !npc.model.equipSet.has('FACE')) throw new Error('Female NPC has wrong appearance')
            const body = () => npc.model.model.getChildMeshes().find(mesh => mesh.skeleton)
            const original = body().geometry
            for (const bodyType of ['sun-robe', 'sun-robe-forest', 'tunic', 'steve']) {
                await NpcManager.addNpc({...data, bodyType})
                if ((body().geometry === original) !== (bodyType === 'steve') || body().subMeshes[0].indexCount !== body().getTotalIndices()) {
                    throw new Error('NPC outfit swap left stale geometry')
                }
            }
            await NpcManager.addNpc({...data, gender: 'M'})
            if (npc.gender !== 'M' || !npc.model.equipSet.has('FACE')) throw new Error('NPC gender update did not replace the model')
            NpcManager.removeNpc(data.id)
            const guardData = {id: 77003, tp: 1, hpp: 100, ...position,
                guard: {definitionId: 77003, name: 'Test guard', gender: 'F', type: 'guard', bodyType: 'steve', equipment: {}}}
            await NpcManager.addGuard(guardData)
            const guard = NpcManager.guards.get(guardData.id)
            guard.insideView = true
            await guard.model.initAsync()
            const guardBody = () => guard.model.model.getChildMeshes().find(mesh => mesh.skeleton)
            if (guard.gender !== 'F' || guard.equipSet.size || !guard.model.equipSet.has('FACE')
                || guard.model.equipSet.get('HEAD')?.type.id !== 1100 || guardBody().material.name !== 'wardrobe-plate') {
                throw new Error('Guard must default to the helmeted plate uniform')
            }
            guardData.guard.metadata = {kind: 'archer', materialId: 1}
            guardData.guard.equipment = {weapon: {modelId: 510, materialId: 1}}
            await NpcManager.addGuard(guardData)
            if (guard.equipSet.size !== 1 || !guard.isWeaponRanged() || guardBody().material.name !== 'wardrobe-mail'
                || guard.model.equipSet.get('HEAD')?.type.id !== 2100 || guard.model.equipSet.get('BODY')?.type.id !== 2000) {
                throw new Error('Archer must wear mail and a coif and carry a bow')
            }
            guardData.guard.metadata = {kind: 'archer', materialId: 4}
            await NpcManager.addGuard(guardData)
            if (guard.model.equipSet.get('HEAD').matVector.x !== 3) throw new Error('Guard material update missed the helmet')
            NpcManager.removeGuard(guardData.id, false)
        })
        // Exercise both GM forms without mutating authoring data.
        await page.evaluate(async () => {
            const {Connector} = await import('/src/network/connector.ts')
            const {GMManager} = await import('/src/gm/GM.ts')
            window.__genderMessages = []
            window.__genderOriginalSend = Connector.sendMessage
            Connector.sendMessage = message => window.__genderMessages.push(JSON.parse(JSON.stringify(message)))
            GMManager.processBotDetails({id: -77001, name: 'Test bot', gender: 'M', origin: {worldId: 1, x: 10, z: 10}})
        })
        await page.locator('.bot-details-dialog-window select[aria-label="Gender"]').selectOption('F')
        await page.locator('.bot-details-dialog-window').getByRole('button', {name: 'Save', exact: true}).click()
        assert.equal(await page.evaluate(() => window.__genderMessages.at(-1).d.data.gender), 'F')
        await page.evaluate(async () => {
            const {GMManager} = await import('/src/gm/GM.ts')
            GMManager.processNpcDetails({id: 77001, name: 'Test NPC', gender: 'M', type: 'common',
                bodyType: 'steve', spawn: {x: 10, z: 10}, equipment: {}, features: [], wanderingRange: 0})
        })
        const npcDialog = page.locator('.npc-details-dialog-window')
        const robeColors = npcDialog.getByLabel('Robe color')
        await npcDialog.getByLabel('Body type', {exact: true}).selectOption('F')
        assert.equal(await robeColors.count(), 0)
        const npcOutfit = npcDialog.getByLabel('Outfit', {exact: true})
        assert.equal(await npcOutfit.locator('option[value="robe"]').count(), 0)
        await npcOutfit.selectOption('sun-robe')
        await robeColors.selectOption('sun-robe-forest')
        await npcDialog.getByRole('button', {name: 'Save', exact: true}).click()
        assert.equal(await page.evaluate(() => window.__genderMessages.at(-1).d.data.bodyType), 'sun-robe-forest')
        assert.equal(await page.evaluate(() => window.__genderMessages.at(-1).d.data.gender), 'F')
        await page.evaluate(async () => {
            const {Connector} = await import('/src/network/connector.ts')
            Connector.sendMessage = window.__genderOriginalSend
        })
        await logout()
        await page.locator('.camp-new').click()
        await page.locator('#local-character-name').fill('MaleHero')
        await page.locator('form button').click()
        await waitPreviews()
        await page.locator('.guest-character-class-label').nth(1).click()
        await page.locator('.guest-character-creation-continue-action').click()
        await waitGame()
        await page.locator('.awakening-prompt button').click()
        await page.locator('#system-buttons').waitFor()
        state = await appearance()
        assert.equal(state.gender, 'M')
        assert.match(state.texture, /human_male\.jpg/)
        assert.ok(state.slots.includes('FACE'))
        assert.equal(state.armor, undefined)
        assert.equal(state.weapon, 150)
        await logout()
        await page.locator('[data-profile-id]').filter({hasText: 'FemaleHero'}).click()
        await page.locator('.camp-play').click()
        await waitGame()
        assert.equal((await appearance()).gender, 'F')
        assert.deepEqual(await getClothing(), choice)
        await logout()
        await page.reload()
        await page.locator('[data-profile-id]').filter({hasText: 'FemaleHero'}).click()
        await page.locator('.camp-play').click()
        await waitGame()
        assert.match((await appearance()).texture, /human_female\.png/)
        assert.deepEqual(errors, [])
        console.log('PASS: gender previews, creation, runtime model pools, GM forms, save/resume and reload')
    } finally {
        await browser?.close()
        await server?.close()
    }
}
require('./saveDatabase.cjs')(main).catch(error => {console.error(error); process.exitCode = 1})
