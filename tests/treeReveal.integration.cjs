const assert = require('node:assert/strict')
const {resolve} = require('node:path')
const {build} = require('esbuild')
const {chromium} = require('playwright-core')

// A white backdrop makes missing branches and lost alpha-test textures detectable
// even on a single frame. Keep the actual tree shaders, geometry and texture atlases.
async function main() {
    const root = resolve(__dirname, '..')
    const bundle = await build({
        stdin: {resolveDir: root, contents: `
            import {Engine, FreeCamera, Scene, Color4, Vector3, HemisphericLight, TransformNode} from '@babylonjs/core'
            import {TreeRenderer} from './src/babylon/world/trees/treeRenderer'
            import {treePrefab} from './src/babylon/world/trees/treePrefabs'
            import {ActiveMeshFreezer} from './src/babylon/scene/activeMeshFreezer'
            window.fixture = {Engine, FreeCamera, Scene, Color4, Vector3, HemisphericLight, TransformNode,
                TreeRenderer, treePrefab, ActiveMeshFreezer}
        `},
        bundle: true, write: false, minify: true,
        plugins: [{name: 'tree-settings', setup(builder) {
            builder.onLoad({filter: /settings[\\/]settings\.ts$/}, () => ({contents: 'export const Settings={detailLevel:{level:2}}'}))
        }}],
    })
    const browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader']})
    try {
        const page = await browser.newPage()
        await page.route('http://localhost/**', route => {
            const path = new URL(route.request().url()).pathname
            if (path === '/') return route.fulfill({contentType: 'text/html', body: '<canvas width="640" height="320"></canvas>'})
            if (!/^\/(textures|images\/terrain)\/[\w-]+\.(png|webp)$/.test(path)) return route.abort()
            return route.fulfill({path: resolve(root, 'public' + path)})
        })
        await page.goto('http://localhost/')
        await page.addScriptTag({content: bundle.outputFiles[0].text})
        const frames = await page.evaluate(async () => {
            const {Engine, FreeCamera, Scene, Color4, Vector3, HemisphericLight, TransformNode,
                TreeRenderer, treePrefab, ActiveMeshFreezer} = window.fixture
            const engine = new Engine(document.querySelector('canvas'), false, {preserveDrawingBuffer: true})
            const scene = new Scene(engine)
            const camera = new FreeCamera('view', new Vector3(0, 8, -14), scene)
            camera.setTarget(new Vector3(0, 2, 0))
            scene.clearColor = new Color4(1, 1, 1, 1)
            new HemisphericLight('day', Vector3.Up(), scene)
            const renderer = new TreeRenderer(scene, new TransformNode('root', scene), () => {}, () => {})
            renderer.setSurfaceDetail('MEDIUM')
            const player = new Vector3(0, 1, 40)
            renderer.setRevealTargets(player)
            renderer.rebuild(['birch', 'fir', 'fir', 'fir', 'autumn'].map((kind, id) => ({
                id, variant: treePrefab(kind, 0, 671439, false, 'HIGH'), size: .65,
                position: new Vector3(4 * (id - 2), 0, 0), snow: 0, detail: 'MEDIUM',
            })))
            ActiveMeshFreezer.initialize(scene)
            ActiveMeshFreezer.start()
            await scene.whenReadyAsync()
            await Promise.all(scene.textures.map(t => t.isReady() ? null : new Promise(r => t.onLoadObservable.addOnce(r))))
            const frames = []
            let baseline
            async function draw(...positions) {
                renderer.setRevealTargets(player, null, undefined, 0, positions.map(x => ({
                    pos: new Vector3(x, 0, 4), getModelHeight: () => 1.7, getBoxSize: () => .5,
                })))
                scene.render()
                const pixels = await engine.readPixels(0, 0, 640, 320)
                baseline ??= pixels
                let silhouette = 0, changed = 0
                for (let i = 0; i < pixels.length; i += 4) {
                    if ((baseline[i] < 253) !== (pixels[i] < 253)) silhouette++
                    if (Math.abs(baseline[i] - pixels[i]) > 50) changed++
                }
                frames.push({silhouette, changed})
                return changed
            }
            await draw()
            for (let i = 0; i < 100 && !await draw(-4); i++) await new Promise(requestAnimationFrame)
            await draw(-4, 1)
            await draw(-4, 1, 4)
            await draw()
            return frames
        })
        assert.ok(frames.at(-4).changed > 100, 'an attacker behind the tree must be revealed')
        assert.equal(frames.at(-1).changed, 0, 'losing aggro restores the original image')
        for (const [i, frame] of frames.entries()) {
            assert.ok(frame.silhouette < 10, 'tree silhouette changed on frame ' + i + ': ' + JSON.stringify(frame))
        }
    } finally { await browser.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
