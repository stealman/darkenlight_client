const assert = require('node:assert/strict')
const {chromium} = require('playwright-core')
const {createServer} = require('vite')
const {join} = require('node:path')
const {mkdtemp, rm} = require('node:fs/promises')
const {tmpdir} = require('node:os')

async function main() {
    const cacheDir = await mkdtemp(join(tmpdir(), 'darkenlight-weapons-'))
    let server, browser
    const errors = []
    try {
        server = await createServer({cacheDir, server: {host: '127.0.0.1', port: 0}, logLevel: 'warn'})
        await server.listen()
        browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader']})
        const page = await browser.newPage({viewport: {width: 1140, height: 760}})
        page.setDefaultTimeout(90000)
        page.on('pageerror', e => errors.push(String(e)))
        page.on('console', m => {if (m.type() === 'error') errors.push(m.text())})
        await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/adminUtils`)
        await page.getByRole('button', {name: 'Weapon Effects', exact: true}).click()
        const weapon = page.locator('#weaponEffectsWeaponSelect')
        const effect = page.locator('#weaponEffectsElement')
        await weapon.selectOption({label: 'Longsword'})
        const view = page.locator('#weaponEffectsCamera')
        await view.selectOption('detail')
        await view.selectOption('game')
        await page.waitForFunction(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            const {cameraPosition, cameraViewY} = Renderer.getCameraSetup()
            cameraPosition.y -= cameraViewY
            return Math.abs(Renderer.scene.activeCamera.radius - cameraPosition.length()) < .001
        })
        await page.waitForFunction(() => !document.querySelector('#weaponEffectsAttack').disabled)
        const options = await effect.locator('option').evaluateAll(nodes => nodes.map(n => n.value).filter(Boolean))
        assert.equal(options.length, 18)
        for (const kind of options) {
            if (kind === 'highGround') await weapon.selectOption({label: 'Hunting bow'})
            if (kind === 'lifeDrain') await weapon.selectOption({label: 'Longsword'})
            if (kind === 'healingPower') await weapon.selectOption({label: 'Water staff'})
            await effect.selectOption(kind)
            await page.locator('#weaponEffectsStrength').press('End')
            await page.waitForFunction(async kind => {
                const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                const {EquipManager} = await import('/src/babylon/item/equipManager.ts')
                const item = [...EquipManager.equippedItems.values()].flatMap(set => [...set])
                    .find(item => item.parent.weaponEquipItem === item && item.parent.node.isEnabled())
                if (!item?.type.mesh?.isReady(true) || !item.type.mesh.isEnabled()) return false
                const name = kind === 'air' ? 'weaponLightningCharge' :
                    ['fire', 'water', 'nature'].includes(kind) ? 'elementalWeaponWisps-' + kind : 'weaponAura-' + kind
                const meshes = Renderer.scene.meshes.filter(m => /^(weaponAura-|weaponLightningCharge|elementalWeaponWisps-)/.test(m.name))
                return meshes.length === 1 && meshes[0].name === name && meshes[0].isReady(true) &&
                    meshes[0].getVerticesData('color').some((v, i) => i % 4 === 3 && v > 0)
            }, kind, {timeout: 15000})
            console.log(kind, await page.locator('#weaponEffectsStrengthValue').textContent())
            if (process.env.WEAPON_PREVIEWS) {
                // Wait for the software renderer to present the new shader before capture.
                await page.evaluate(async () => {
                    const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                    for (let i = 0; i < 4; i++) await new Promise(done => Renderer.scene.onAfterRenderObservable.addOnce(() => done()))
                    await Renderer.scene.getEngine().readPixels(0, 0, 1, 1)
                })
                await page.screenshot({path: join(process.env.WEAPON_PREVIEWS, kind + '.png')})
            }
            if (['nature', 'defense', 'highGround', 'lifeDrain', 'bleeding', 'manaDrain'].includes(kind)) {
                await page.locator('#weaponEffectsAttack').click()
                if (kind !== 'highGround') {
                    await page.waitForFunction(async () => {
                        const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                        return Renderer.scene.getMeshByName('swordTrail')?.isEnabled()
                    }, undefined, {timeout: 5000})
                }
                await page.waitForFunction(async () => {
                    const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                    return Renderer.scene.getNodeByName('weaponEffectsTarget')?.rotation.z < -.001
                }, undefined, {timeout: 10000})
                await page.waitForFunction(async () => {
                    const {Renderer} = await import('/src/babylon/scene/renderer.ts')
                    return !Renderer.scene.animationGroups.some(clip => clip.isPlaying && clip.name ===
                        document.querySelector('#weaponEffectsAnimation').value) &&
                        !Renderer.scene.meshes.some(m => m.name.startsWith('elementalImpactGround-')) &&
                        Renderer.scene.meshes.filter(m => m.name.startsWith('weaponAura-')).length <= 1
                }, undefined, {timeout: 10000})
            }
        }
        await view.selectOption('detail')
        await page.waitForFunction(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            const camera = Renderer.scene.activeCamera
            return camera.radius < 4 && camera.upperRadiusLimit === 9
        })
        await effect.selectOption('')
        await page.waitForFunction(async () => {
            const {Renderer} = await import('/src/babylon/scene/renderer.ts')
            return !Renderer.scene.meshes.some(m => m.name.startsWith('weaponAura-'))
        })
        assert.deepEqual(errors, [])
    } finally {
        if (errors.length) console.error(errors.slice(0, 4))
        await browser?.close()
        await server?.close()
        await rm(cacheDir, {recursive: true, force: true})
    }
}

main().catch(error => {console.error(error); process.exitCode = 1})
