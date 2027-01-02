const assert = require('node:assert/strict')
const {mkdtemp, rm} = require('node:fs/promises')
const {join} = require('node:path')
const {tmpdir} = require('node:os')
const {chromium} = require('playwright-core')
const {createServer} = require('vite')

async function main() {
    let server, browser
    const cacheDir = await mkdtemp(join(tmpdir(), 'darkenlight-admin-body-'))
    try {
        server = await createServer({cacheDir, server: {host: '127.0.0.1', port: 0, strictPort: false}, logLevel: 'warn'})
        await server.listen()
        browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader']})
        const page = await browser.newPage({viewport: {width: 1440, height: 1000}})
        page.setDefaultTimeout(90000)
        const errors = [], sockets = [], writes = []
        page.on('request', request => {
            if (request.method() === 'PUT' || request.method() === 'POST') writes.push(request.url())
        })
        page.on('pageerror', error => errors.push(String(error)))
        page.on('console', message => {if (message.type() === 'error') errors.push(message.text())})
        page.on('websocket', socket => {if (/:3000(?:\/|$)|\/ws(?:\?|$)/.test(socket.url())) sockets.push(socket.url())})
        page.on('dialog', dialog => dialog.accept())
        await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/adminUtils`)
        const variant = page.locator('#adminUtilsBodyVariant')
        const waitForBody = () => page.locator('#adminUtilsBodyVariant:enabled').waitFor()
        await waitForBody()
        const snapshot = () => page.evaluate(async () => {
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const items = [...EquipManager.equippedItems.values()].flatMap(set => [...set])
            const owners = [...new Set(items.map(item => item.parent))].filter(owner => owner.node?.isEnabled())
            return owners.map(owner => ({
                texture: owner.model.getChildMeshes().find(mesh => mesh.skeleton)?.material.albedoTexture.name,
                normalTexture: owner.model.getChildMeshes().find(mesh => mesh.skeleton)?.material.bumpTexture?.name,
                bodyUnlit: owner.model.getChildMeshes().find(mesh => mesh.skeleton)?.material.unlit,
                bodyLights: owner.model.getChildMeshes().find(mesh => mesh.skeleton)?.lightSources.map(light => [light.name, light.intensity]),
                slots: [...owner.equipSet.keys()],
                animation: owner.actualAnim?.name,
                bodyAtlas: owner.equipSet.get('BODY')?.type.mesh.material.albedoTexture.name,
                material: owner.model.getChildMeshes().find(mesh => mesh.skeleton)?.material.name,
                bodyTile: owner.equipSet.get('BODY')?.matVector.asArray(),
                shoulderTiles: ['LEFT_PAULDRON', 'RIGHT_PAULDRON'].map(slot => owner.equipSet.get(slot)?.matVector.asArray()),
                allBonesPresent: [...owner.equipSet.values()].every(item => !!item.bone),
                head: owner.equipSet.has('FACE') ? {
                    texture: owner.equipSet.get('FACE').type.mesh.material.albedoTexture.name,
                    unlit: owner.equipSet.get('FACE').type.mesh.material.unlit,
                    lights: owner.equipSet.get('FACE').type.mesh.lightSources.map(light => [light.name, light.intensity]),
                    bone: owner.equipSet.get('FACE').bone.name,
                    x: owner.equipSet.get('FACE').attachmentLocalMatrix.getTranslation().x,
                } : null,
            }))
        })
        const male = await snapshot()
        assert.equal(male.length, 1)
        assert.match(male[0].texture, /plate-male-wardrobe\.jpg/)
        assert.equal(male[0].bodyAtlas, male[0].texture)
        assert.match(male[0].normalTexture, /plate-male_normal\.png/)
        assert.match(male[0].head.texture, /human_male_head_1\.png/)
        assert.equal(male[0].head.bone, 'Head')
        assert.ok(!male[0].slots.includes('HAIR'))
        assert.ok(male[0].bodyLights.some(([name, intensity]) => name === 'adminUtilsFillLight' && intensity === 0.85))
        assert.ok(male[0].bodyLights.some(([name, intensity]) => name === 'adminUtilsBackLight' && intensity === 1.4))
        assert.ok(male[0].slots.includes('HEAD'), 'adminUtils shows selected helmet')
        const maleAppearance = page.locator('[data-appearance-gender="M"]')
        assert.equal(await maleAppearance.locator('[data-clothing]:visible').count(), 2)
        const maleStyle = maleAppearance.locator('select').first()
        const maleColor = maleAppearance.locator('select').nth(1)
        const morph = () => page.evaluate(async () => {
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const {getCharacterHeadType, loadHeadGeometry} = await import('/src/babylon/character/characterHead.ts')
            const {characterHairPresets} = await import('/src/babylon/character/characterHeadHair.ts')
            const preview = [...EquipManager.equippedItems.values()].flatMap(set => [...set]).find(item => item.parent.node?.isEnabled()).parent
            const face = preview.equipSet.get('FACE')
            const mesh = face.type.mesh
            const gender = preview.parent.gender
            const style = Math.floor(face.matVector.x)
            const original = await loadHeadGeometry(mesh.getScene(), getCharacterHeadType(1, gender).file)
            const hair = await loadHeadGeometry(mesh.getScene(), gender === 'F' ? 'human_female_hair_1.glb' : 'human_male_hair_1.glb')
            const headCount = original.positions.length / 3
            const same = (source, combined) => source.every((value, i) => value === combined[i])
            const base = mesh.getVerticesData('position')
            const deltas = mesh.getVerticesData('hairPositionDeltas')
            return {
                name: characterHairPresets[style - 1]?.id,
                sameFace: same(original.positions, base) &&
                    same(original.normals, mesh.getVerticesData('normal')) &&
                    same(original.uvs, mesh.getVerticesData('uv')) &&
                    deltas.slice(0, headCount * 4).every(value => value === 0),
                changes: style > 1 && deltas.slice(headCount * 4).some((value, i) => i % 4 === style - 2 && value !== 0x808080),
                covered: face.matVector.y >= 1,
                oneBatch: mesh.subMeshes.length === 1 && mesh.getTotalVertices() === headCount + hair.positions.length / 3,
            }
        })
        assert.equal(await maleStyle.locator('option').count(), 5)
        assert.equal(await maleColor.locator('option').count(), 16)
        assert.ok((await morph()).covered)
        await page.evaluate(async () => {
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const {CharacterModel} = await import('/src/babylon/character/characterModel.ts')
            const {default: Character} = await import('/src/babylon/character/character.ts')
            const {Npc, Guard} = await import('/src/babylon/npc/npc.ts')
            const preview = [...EquipManager.equippedItems.values()].flatMap(set => [...set]).find(item => item.parent.node?.isEnabled()).parent
            for (const modelId of [1100, 2100]) {
                const owner = {...preview.parent, id: -2, equipSet: new Map([['HEAD', {modelId, materialId: 1}]])}
                const model = await CharacterModel.create(owner, true)
                try {
                    const check = () => {
                        if (model.equipSet.has('HEAD')) throw new Error('A game character renders a helmet')
                        if (!owner.equipSet.has('HEAD')) throw new Error('Helmet disappeared from equipment data')
                        if (Math.floor(model.equipSet.get('FACE').matVector.x) !== 1) throw new Error('Hidden helmet changes hair')
                    }
                    check()
                    model.clearAllEquippedItems()
                    model.assignEquippedItems()
                    model.assignHelmet(modelId, 0)
                    await model.refreshHairAppearance()
                    check()
                } finally {
                    model.removeFromScene()
                }
            }
            for (const gender of ['M', 'F']) {
                for (const modelId of [1100, 2100]) {
                    for (const role of ['player', 'bot', 'npc', 'guard']) {
                        const data = {id: -3, name: 'Helmet test', gender, x: 1, z: 1, cls: 'FIGHTER', bsz: 0.8,
                            bot: role === 'bot', type: 'common', bodyType: 'steve',
                            equipment: {head: {modelId, materialId: 1}},
                            equipSet: {head: {id: -4, cb: 10, tp: 'A', mId: modelId, matId: 1, img: '', atts: {}}}}
                        const character = role === 'npc' ? new Npc(data) : role === 'guard'
                            ? new Guard({...data, guard: {...data, definitionId: 1, hairTypeId: 5, hairColorId: 12,
                                metadata: {kind: modelId === 1100 ? 'fighter' : 'archer', materialId: 1},
                                equipment: {weapon: {modelId: modelId === 1100 ? 10 : 510, materialId: 1}}}})
                            : new Character(data, false, preview.parent.pos)
                        character.insideView = true
                        await character.createModel(true)
                        try {
                            if (role === 'guard') {
                                const slots = character.model.equipSet
                                const body = character.model.model.getChildMeshes().find(mesh => mesh.skeleton)
                                const archer = modelId === 2100
                                if (character.equipSet.size !== 1 || character.isWeaponRanged() !== archer ||
                                    slots.get('HEAD')?.type.id !== modelId ||
                                    slots.get('FACE').matVector.x !== 5.75 || slots.get('FACE').matVector.y !== (archer ? 2.5 : 1.5) ||
                                    body.material.name !== (archer ? 'wardrobe-mail' : 'wardrobe-plate')) {
                                    throw new Error('Wrong guard uniform, weapon or hair visibility')
                                }
                                await character.updateAppearance({...data, equipment: character.equipment,
                                    metadata: {...character.guardMetadata, materialId: 4}})
                                if (slots.get('FACE').matVector.x !== 1 || slots.get('FACE').matVector.y !== (archer ? 2 : 1)) {
                                    throw new Error('Updating guard hair lost the helmet fit')
                                }
                                for (const slot of ['HEAD', 'BODY', 'LEFT_PAULDRON', 'RIGHT_PAULDRON']) {
                                    if (slots.get(slot)?.matVector.x !== 3) throw new Error('Guard material missed ' + slot)
                                }
                                continue
                            }
                            const visibleHelmet = role === 'npc'
                            if (character.model.equipSet.has('HEAD') !== visibleHelmet) throw new Error(`${gender} ${role}: wrong helmet visibility`)
                            if (!character.equipSet.has('HEAD')) throw new Error(`${role}: helmet lost from equipment`)
                            const hair = character.model.equipSet.get('FACE').matVector
                            const fit = visibleHelmet ? (modelId === 2100 ? 2 : 1) : 0
                            if (hair.x !== 1 || hair.y !== fit) throw new Error(`${gender} ${role}: wrong helmet hair fit`)
                            if (visibleHelmet) {
                                const model = character.model
                                if (modelId === 1100) {
                                    for (const id of [801, 802, 803, 804, 805, 806, 807, 808]) {
                                        character.changeAppearance('tunic', {weapon: {modelId: id, materialId: 1}})
                                        await EquipManager.requestModel(id)
                                        const held = model.weaponEquipItem
                                        if (character.getWeapon() || held?.type.id !== id || !held.type.mesh ||
                                            held.bone.name !== 'Hand.R' || !held.attachmentWorldMatrix) {
                                            throw new Error(`${gender} NPC failed to hold decorative tool ${id}`)
                                        }
                                    }
                                    character.changeAppearance('steve', data.equipment)
                                    if (model.weaponEquipItem) throw new Error('NPC retained a removed tool')
                                }
                                const body = model.model.getChildMeshes().find(mesh => mesh.skeleton)
                                const original = body.geometry
                                const skeleton = body.skeleton
                                const equipment = {body: {modelId: 2000, materialId: 2}, head: {modelId: 3100, materialId: 1}}
                                for (const [id, style] of [[2300, 'mail'], [1300, 'plate'], [3300, 'leather']]) {
                                    character.changeAppearance('steve', {...equipment, legs: {modelId: id, materialId: 1}})
                                    if (body.material.name !== 'wardrobe-' + style || body.skeleton !== skeleton ||
                                        body.geometry === original || body.subMeshes[0].indexCount !== body.getTotalIndices() ||
                                        model.equipSet.get('BODY').type.id !== 2000 || hair.x !== 1 || hair.y !== 3 ||
                                        [...model.equipSet.keys()].some(slot => slot.endsWith('_LEG'))) {
                                        throw new Error(`${gender} NPC failed to equip animated ${style} trousers`)
                                    }
                                }
                                const face = model.equipSet.get('FACE')
                                for (const outfit of ['sun-robe', 'tunic']) {
                                    character.changeAppearance(outfit, {...equipment, legs: {modelId: 2300, materialId: 1}})
                                    const expected = gender === 'M' && outfit === 'sun-robe' ? 'wardrobe-sun-robe-male' : 'wardrobe'
                                    if (body.material.name !== expected || model.equipSet.has('BODY')) throw new Error('NPC outfit retained armor')
                                    if (model.equipSet.get('FACE') !== face) throw new Error('Changing outfits replaced the head')
                                }
                                character.changeAppearance('steve', {})
                                if (body.geometry !== original || hair.y !== 0) throw new Error('NPC equipment did not reset')
                                if (character.model.equipSet.has('HEAD')) throw new Error(`${role}: removed helmet still visible`)
                                character.changeAppearance('steve', data.equipment)
                                await character.model.refreshHairAppearance()
                                if (!character.model.equipSet.has('HEAD')) throw new Error(`${role}: equipped helmet missing`)
                                await character.changeCharacterAppearance({gender: gender === 'F' ? 'M' : 'F'})
                                if (!character.model.equipSet.has('HEAD')) throw new Error(`${role}: gender change hid the helmet`)
                            }
                        } finally {
                            character.model.removeFromScene()
                        }
                    }
                }
            }
        })
        const armorGeometry = (modelId = 2000) => page.evaluate(async modelId => {
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const item = [...EquipManager.equippedItems.values()].flatMap(set => [...set])
                .find(item => item.type.id === modelId && item.parent.node?.isEnabled())
            return {positions: Array.from(item.type.mesh.getVerticesData('position')), material: item.type.mesh.material.uniqueId}
        }, modelId)
        const checkArmorGeometry = (modelId, file) => page.evaluate(async ([modelId, file]) => {
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const {loadRawArmorGeometry} = await import('/src/babylon/character/characterEquipmentFitting.ts')
            const item = [...EquipManager.equippedItems.values()].flatMap(set => [...set])
                .find(item => item.type.id === modelId && item.parent.node?.isEnabled())
            const {Lights} = await import('/src/babylon/scene/lights.ts')
            const torso = item.parent.equipSet.get('BODY') === item
            const mesh = item.type.mesh
            if (item.type.castsShadows !== torso || Lights.shadow.getShadowMap().renderList.includes(mesh) !== torso ||
                Lights.actorStaticShadowCasters.has(mesh) !== torso || Lights.filteredPersonalShadowCasters.has(mesh) !== torso) {
                throw new Error(`Unexpected shadow registration for ${file}`)
            }
            const expected = await loadRawArmorGeometry(mesh.getScene(), file)
            const actual = item.type.mesh.getVerticesData('position')
            if (actual.length !== expected.positions.length || actual.some((v, i) => Math.abs(v - expected.positions[i]) > 1e-6)) {
                throw new Error(`Preview does not use ${file}`)
            }
        }, [modelId, file])
        const checkLeatherMaterial = (modelId, file) => page.waitForFunction(async ([modelId, file]) => {
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const {type: {mesh}} = [...EquipManager.equippedItems.values()].flatMap(set => [...set])
                .find(item => item.type.id === modelId && item.parent.node?.isEnabled())
            const material = mesh.material
            const orientation = material.sideOrientation ?? mesh.sideOrientation
            const rawMeshOrientation = mesh.getScene().useRightHandedSystem ? 0 : 1
            if (orientation !== rawMeshOrientation) throw new Error(`Reversed front faces on ${mesh.name}`)
            const texture = material.bumpTexture
            if (file == null ? texture != null : !texture?.url.includes('/' + file + '?') || texture.gammaSpace) {
                throw new Error(`Unexpected normal map on ${mesh.name}: ${texture?.url}`)
            }
            return mesh.subMeshes[0].effect?.isReady() && (file == null || texture.isReady())
        }, [Number(modelId), file], {timeout: 10000})
        const malePlateGeometry = await armorGeometry(1000)
        await checkArmorGeometry(1000, 'plate-male-cuirass.glb')
        await checkArmorGeometry(1100, 'plate-male-helmet.glb')
        await checkArmorGeometry(1200, 'plate-male-pauldron.glb')
        await page.locator('#adminUtilsArmorSet').selectOption('chain')
        await checkArmorGeometry(2100, 'mail-male-helmet.glb')
        await checkArmorGeometry(2200, 'pauldron-chain.glb')
        const [maleMail] = await snapshot()
        assert.match(maleMail.bodyAtlas, /mail-male-wardrobe\.jpg/)
        assert.match(maleMail.texture, /mail-male-wardrobe\.jpg/)
        assert.match(maleMail.normalTexture, /mail-male_normal\.png/)
        await page.locator('#adminUtilsArmorSet').selectOption('plate')
        await page.getByRole('button', {name: 'Sundat pokrývku hlavy'}).click()
        assert.equal(await page.locator('[data-slot="head"]').inputValue(), '')
        const checkStyles = async style => {
            for (const id of ['original', 'cropped', 'slicked', 'sidePart', 'quiff']) {
                await style.selectOption(id)
                const appearance = await morph()
                assert.deepEqual(appearance, {name: id, sameFace: true, changes: id !== 'original', covered: false, oneBatch: true})
            }
        }
        await checkStyles(maleStyle)
        await maleColor.selectOption('10')
        await page.locator('[data-slot="body"]').selectOption('2000')
        const maleChainGeometry = await armorGeometry()
        await checkArmorGeometry(2000, 'mail-male-cuirass.glb')
        await variant.selectOption('female')
        await waitForBody()
        let female = await snapshot()
        assert.equal(female.length, 1)
        assert.match(female[0].texture, /plate-female-wardrobe\.jpg/)
        assert.deepEqual(female[0].head.lights, male[0].head.lights)
        assert.deepEqual(female[0].head.lights, female[0].bodyLights)
        assert.ok(female[0].slots.includes('FACE') && !female[0].slots.includes('HAIR'))
        const femaleAppearance = page.locator('[data-appearance-gender="F"]')
        assert.equal(await femaleAppearance.locator('[data-clothing]:visible').count(), 2)
        assert.equal(await maleAppearance.locator('[data-clothing]:visible').count(), 0)
        const femaleStyle = femaleAppearance.locator('select').first()
        assert.equal(await femaleStyle.inputValue(), 'original')
        assert.equal(await femaleStyle.locator('option').count(), 5)
        assert.equal(await femaleAppearance.locator('select').nth(1).locator('option').count(), 16)
        await checkStyles(femaleStyle)
        await page.evaluate(async () => {
            const {CharacterModel} = await import('/src/babylon/character/characterModel.ts')
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const preview = [...EquipManager.equippedItems.values()].flatMap(set => [...set]).find(item => item.parent.node?.isEnabled()).parent
            const owner = {...preview.parent, id: -20, hairTypeId: 2, equipSet: new Map()}
            const model = await CharacterModel.create(owner, true)
            try {
                const face = model.equipSet.get('FACE')
                for (const id of [2, 3, 4, 5, 1]) {
                    owner.hairTypeId = id
                    model.refreshHairAppearance()
                    if (model.equipSet.get('FACE') !== face || Math.floor(face.matVector.x) !== id) {
                        throw new Error(`Runtime female hairstyle ${id} did not use the same head instance`)
                    }
                }
            } finally { model.removeFromScene() }
        })
        await femaleStyle.selectOption('original')
        assert.match(female[0].head.texture, /human_female_head_1\.png/)
        assert.equal(female[0].head.bone, 'Head')
        assert.equal(female[0].bodyUnlit, false)
        assert.equal(female[0].head.unlit, false)
        const set = page.locator('#adminUtilsArmorSet')
        const material = page.locator('#adminUtilsArmorMaterial')
        const legs = page.locator('[data-slot="legs"]')
        const legMaterial = page.locator('[data-material-slot="legs"]')
        assert.equal(await page.locator('[data-modifier-editor], [data-export-atlas], [data-confirm-atlas-material]').count(), 0)
        assert.ok(female[0].allBonesPresent)
        assert.notDeepEqual((await armorGeometry()).positions, maleChainGeometry.positions)
        await set.selectOption('plate')
        await checkArmorGeometry(1000, 'plate-female-cuirass.glb')
        await checkArmorGeometry(1100, 'plate-female-helmet.glb')
        await checkArmorGeometry(1200, 'plate-female-pauldron.glb')
        assert.notDeepEqual((await armorGeometry(1000)).positions, malePlateGeometry.positions)
        for (const animation of await page.locator('#adminUtilsAnimation option').evaluateAll(options => options.map(option => option.value))) {
            await page.locator('#adminUtilsAnimation').selectOption(animation)
        }
        await page.locator('#adminUtilsAnimation').selectOption('run')
        const metalTiles = [['1',[0,0]], ['3',[1,0]], ['2',[2,0]], ['4',[3,0]], ['5',[0,1]], ['6',[1,1]], ['8',[2,1]]]
        for (const [id, tile] of metalTiles) {
            await material.selectOption(id)
            const [actor] = await snapshot()
            assert.equal(actor.material, 'wardrobe-plate')
            assert.match(actor.bodyAtlas, /plate-female-wardrobe\.jpg/)
            assert.equal(actor.texture, actor.bodyAtlas)
            assert.match(actor.normalTexture, /plate-female_normal\.png/)
            assert.deepEqual(actor.bodyTile, tile)
            assert.equal(await legMaterial.inputValue(), id)
            assert.equal(actor.animation, 'Run')
            assert.ok(!actor.slots.some(slot => slot.endsWith('_LEG')))
        }
        await legMaterial.selectOption('4')
        assert.equal(await material.inputValue(), '')
        await legs.selectOption('2300')
        assert.equal(await set.inputValue(), '')
        const [mail] = await snapshot()
        assert.equal(mail.material, 'wardrobe-mail')
        assert.match(mail.normalTexture, /mail-female_normal\.png/)
        await set.selectOption('chain')
        for (const [id, tile] of metalTiles) {
            await material.selectOption(id)
            const [actor] = await snapshot()
            assert.match(actor.bodyAtlas, /mail-female-wardrobe\.jpg/)
            assert.equal(actor.texture, actor.bodyAtlas)
            assert.deepEqual(actor.bodyTile, tile)
            assert.deepEqual(actor.shoulderTiles, [tile, tile])
            assert.equal(await legMaterial.inputValue(), id)
        }
        await checkArmorGeometry(2000, 'mail-female-cuirass.glb')
        await checkArmorGeometry(2100, 'mail-female-helmet.glb')
        await checkArmorGeometry(2200, 'pauldron-chain.glb')
        await set.selectOption('leather')
        await material.selectOption({label: 'Dragon Leather'})
        await checkArmorGeometry(3000, 'female-armor-leather.glb')
        await checkLeatherMaterial(3000, 'leather_armor_female_normal.png')
        const [leather] = await snapshot()
        assert.equal(leather.material, 'wardrobe-leather')
        assert.match(leather.normalTexture, /leather_normal\.png/)
        assert.ok(!leather.slots.some(slot => slot.endsWith('_LEG')))
        assert.match(leather.bodyAtlas, /leather_armor_female\.jpg/)
        await legs.selectOption('1300')
        assert.equal(await material.isDisabled(), true)
        assert.equal((await snapshot())[0].material, 'wardrobe-plate')
        await set.selectOption('none')
        assert.match((await snapshot())[0].texture, /human_female\.png/)
        assert.ok((await snapshot())[0].slots.includes('WEAPON'))
        await variant.selectOption('male')
        await waitForBody()
        assert.equal(await maleColor.inputValue(), '10')
        await set.selectOption('plate')
        await material.selectOption('4')
        assert.deepEqual((await armorGeometry(1000)).positions, malePlateGeometry.positions)
        await page.reload()
        await waitForBody()
        assert.equal(await set.inputValue(), 'plate')
        assert.equal(await material.inputValue(), '4')
        assert.equal(await legMaterial.inputValue(), '4')
        assert.equal((await snapshot())[0].material, 'wardrobe-plate')
        assert.equal(await maleColor.inputValue(), '10')
        await page.waitForFunction(async () => {
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const items = [...EquipManager.equippedItems.values()].flatMap(set => [...set])
            const shoulders = items.filter(item => item.type.id === 1200 && item.parent.node.isEnabled())
            return shoulders.length === 2 && shoulders.every(({type}) =>
                type.mesh.isEnabled() && type.mesh.thinInstanceCount === 2 && type.mesh.subMeshes[0].effect?.isReady())
        }, undefined, {timeout: 10000})
        if (process.env.ADMIN_PREVIEW_SCREENSHOT) {
            await page.locator('#adminUtilsStatus.admin-utils__status--hidden').waitFor({state: 'attached'})
            await page.screenshot({path: process.env.ADMIN_PREVIEW_SCREENSHOT})
        }
        await page.evaluate(async () => {
            const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
            const {GroundItemsManager: ground} = await import('/src/babylon/world/groundItemsManager.ts')
            const {Utils} = await import('/src/utils/utils.ts')
            const ids = [1300, 2300, 3300]
            const terrainHeight = Utils.calculateWalkYPos
            ground.scene = EquipManager.getItemType(ids[0]).mesh.getScene()
            try {
                Utils.calculateWalkYPos = () => 0
                ground.addItems(ids.flatMap((mId, column) => [1, 5].map((matId, row) => ({
                    pos: {x: column, z: row},
                    item: {id: -mId - matId, tp: 'A', cb: 1, mId, matId, img: '', atts: {}},
                }))))
                ground.visibleItems.push(...ground.items)
                ground.renderItems()
                await ground.scene.whenReadyAsync()
                for (const id of ids) {
                    const batch = ground.itemTypes.get(EquipManager.getItemType(id))
                    const mesh = batch.mesh
                    const clearance = mesh.getBoundingInfo().boundingBox.minimum.y
                    if (mesh.skeleton || mesh.material.pluginManager.getPlugin('ArmorWeathering') ||
                        mesh.thinInstanceCount !== 2 || !mesh.isVerticesDataPresent('uv2') ||
                        !mesh.material.albedoTexture.name.endsWith('wardrobe.jpg') ||
                        batch.uvBuffer.join(',') !== '0,0,0,1' || clearance < -0.001 || clearance > 0.025) {
                        throw new Error(`Invalid dropped greaves ${id}: clearance ${clearance}, tiles ${batch.uvBuffer}`)
                    }
                }
            } finally {
                Utils.calculateWalkYPos = terrainHeight
            }
        })
        assert.deepEqual(writes, [], 'changing preview equipment must not write back to the project')
        assert.deepEqual(sockets, [], 'adminUtils must remain offline')
        assert.deepEqual(errors, [])
        console.log('PASS: preview head and hair batches, original face geometry, armor, animations and remembered selection')
    } finally {
        await browser?.close()
        await server?.close()
        await rm(cacheDir, {recursive: true, force: true})
    }
}

main().catch(error => {console.error(error); process.exitCode = 1})
