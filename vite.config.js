import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import fs from 'node:fs'
import path from 'path'
import { collectDevelopmentModelLodUrls, collectModelAssets } from './build/modelAssets.cjs'
import { adminMonsterNamesPlugin } from './build/adminMonsterNames.cjs'
import { collectUiImages } from './build/uiImages.cjs'
import { localGamePlugin, savePlugin } from './build/localGame.cjs'
import { gameSaves, saveBodyLimit } from '../../web/darkenlight_web/server/lib/gameSaves'
import { terrainRenderAssets } from './build/terrainRenderAssets'

function collectPngEntries(directory, publicPath) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const entryPath = path.join(directory, entry.name)
        const entryPublicPath = `${publicPath}/${entry.name}`

        if (entry.isDirectory()) {
            return collectPngEntries(entryPath, entryPublicPath)
        }
        if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== '.png') {
            return []
        }

        return [{
            imagePath: entryPublicPath,
        }]
    })
}

export default defineConfig(async ({ mode, command }) => {
    const buildId = new Date().toISOString()
    const base = mode === 'production' ? '/game/' : '/'
    const gmAuthoring = command === 'serve' && loadEnv(mode, __dirname, 'VITE_').VITE_GM_MODE === 'true'
    const isTauriBuild = mode === 'tauri'
    const publicDir = path.resolve(__dirname, 'public')
    const worldDir = path.join(publicDir, 'world')
    const modelsDir = path.join(publicDir, 'models')
    const modelAssets = command === 'build'
        ? collectModelAssets(modelsDir)
        : { urls: collectDevelopmentModelLodUrls(modelsDir), files: [] }
    const armorImageEntries = collectPngEntries(
        path.resolve(__dirname, 'public/images/items/armor'),
        '/images/items/armor',
    )
    const uiImageEntries = [
        ...collectPngEntries(path.resolve(__dirname, 'public/images/icons'), '/images/icons'),
        ...collectPngEntries(path.resolve(__dirname, 'public/images/items/resources'), '/images/items/resources'),
        ...armorImageEntries,
    ]
    const uiImagePaths = uiImageEntries.map(({ imagePath }) => imagePath)
    const uiImages = command === 'build'
        ? await collectUiImages(path.resolve(__dirname, 'public'), uiImageEntries, [
            ...collectPngEntries(path.resolve(__dirname, 'public/images/items/weapons'), '/images/items/weapons'),
            ...collectPngEntries(path.resolve(__dirname, 'public/images/items/bows'), '/images/items/bows'),
            ...collectPngEntries(path.resolve(__dirname, 'public/images/monsters'), '/images/monsters'),
        ])
        : {urls: {}, files: []}

    return {
    base,
    build: {copyPublicDir: false},
    define: {
        __CLIENT_BUILD_ID__: JSON.stringify(buildId),
        __MODEL_ASSET_URLS__: JSON.stringify(modelAssets.urls),
        __UI_IMAGE_PATHS__: JSON.stringify(uiImagePaths),
        __UI_IMAGE_URLS__: JSON.stringify(uiImages.urls),
    },
    plugins: [
        !isTauriBuild && savePlugin(path.resolve(__dirname, '../../server/darkenlight_server'), gameSaves, saveBodyLimit, gmAuthoring),
        localGamePlugin(path.resolve(__dirname, '../../server/darkenlight_server'), gmAuthoring),
        {
            name: 'copy-public-game-assets',
            apply: 'build',
            generateBundle({dir}, _bundle, isWrite) {
                // The world plugin emits the assets needed for play from the authoring export.
                if (isWrite) fs.cpSync(publicDir, dir, {recursive: true, dereference: true, filter: source => source !== worldDir})
            },
        },
        terrainRenderAssets(worldDir, buildId),
        adminMonsterNamesPlugin(path.resolve(__dirname, '../../server/darkenlight_server/src/monster/monstersCb.ts')),
        vue(),
        {
            name: 'preview-origin-relative-assets',
            configurePreviewServer(server) {
                if (base === '/') return
                const assetRoots = new Set(['assets', 'model-assets', ...fs.readdirSync(publicDir)])
                server.middlewares.use((request, _response, next) => {
                    const [, root] = request.url.split(/[/?]/, 2)
                    if (assetRoots.has(root)) request.url = base.slice(0, -1) + request.url
                    next()
                })
            },
        },
        {
            name: 'versioned-model-assets',
            generateBundle() {
                for (const asset of uiImages.files) {
                    this.emitFile({type: 'asset', fileName: asset.fileName, source: asset.source})
                }
                for (const asset of modelAssets.files) {
                    this.emitFile({ type: 'asset', fileName: asset.fileName, source: asset.source })
                }
            },
        },
        !isTauriBuild && VitePWA({
            strategies: 'injectManifest',
            srcDir: 'src',
            filename: 'sw.js',
            registerType: 'prompt',
            includeAssets: [
                'icons/darkenlight-64.png',
                'icons/darkenlight-180.png',
                'icons/darkenlight-192.png',
                'icons/darkenlight-512.png',
                'icons/darkenlight-maskable-512.png',
                'images/gui/skins/charcoal/item-icon-surface.png',
            ],
            manifest: {
                name: 'Darkenlight',
                short_name: 'Darkenlight',
                description: 'Darkenlight je online fantasy MMORPG.',
                theme_color: '#0b1523',
                background_color: '#0b1523',
                display: 'standalone',
                id: '/',
                lang: 'cs',
                icons: [
                    { src: 'icons/darkenlight-192.png', sizes: '192x192', type: 'image/png' },
                    { src: 'icons/darkenlight-512.png', sizes: '512x512', type: 'image/png' },
                    { src: 'icons/darkenlight-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
                ],
            },
            injectManifest: {
                globPatterns: ['**/*.{js,css,html,json,woff,woff2,ttf,eot}', 'world/**/*.{dlm,dlr}', 'images/screen/*.webp'],
                globIgnores: ['model-assets/**', 'models/**'],
                // Workbox checks the uncompressed game bundle before adding it to the offline cache.
                maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
            },
        }),
    ].filter(Boolean),
    server: {
        host: true,
        // Revalidate dev modules after the dependency optimizer changes its graph.
        headers: { 'Cache-Control': 'no-cache' },
        fs: {
            allow: [__dirname, path.resolve(__dirname, '../../server/darkenlight_server')],
            deny: ['.env', '.env.*', '*.{crt,pem}', '**/checkpoints/**'],
        },
        historyApiFallback: true,
        watch: {
            // Tauri writes generated Rust files while running; they are not frontend sources.
            ignored: ['**/src-tauri/**'],
        },
    },
    worker: {format: 'es'},
    optimizeDeps: {
        // The worker starts after character selection, outside the HTML import
        // graph. Scan it up front so its first use cannot trigger a page reload.
        entries: ['index.html', 'src/local/game.worker.ts'],
        include: [
            '@babylonjs/core',
            '@babylonjs/loaders/glTF',
            '@babylonjs/core/Shaders/pbr.vertex.js',
            '@babylonjs/core/Shaders/pbr.fragment.js',
        ],
    },
    resolve: {
        dedupe: ['bson', '@babylonjs/core', '@babylonjs/loaders'],
        alias: [
            {
                find: '@/pwa/register',
                replacement: path.resolve(__dirname, isTauriBuild ? './src/pwa/registerDesktop.ts' : './src/pwa/register.ts'),
            },
            { find: '@', replacement: path.resolve(__dirname, './src') },
            { find: '@game', replacement: path.resolve(__dirname, '../../server/darkenlight_server/src') },
        ],
    },
}})
