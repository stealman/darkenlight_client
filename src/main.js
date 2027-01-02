import { initializeDiagnostics } from './diagnostics'

initializeDiagnostics()

const showBootError = (label, error) => {
    console.error(`${label} failed to start:`, error)
    const root = document.querySelector('#appWrapper')
    if (root) {
        root.textContent = `${label} se nepodařilo spustit: ${error instanceof Error ? error.stack ?? error.message : String(error)}`
        root.style.cssText = 'padding:24px;background:#160e0e;color:#ffb4a7;font:14px/1.5 monospace;white-space:pre-wrap;min-height:100vh'
    }
}

async function boot() {
    if ('__TAURI_INTERNALS__' in window) {
        const {invoke} = await import('@tauri-apps/api/core')
        if (await invoke('runtime_smoke_test_enabled')) {
            const {runDesktopRuntimeSmoke} = await import('./local/runtimeSmoke')
            await runDesktopRuntimeSmoke()
            return
        }
    }
    if (import.meta.env.DEV) {
        const appPath = window.location.pathname.slice(import.meta.env.BASE_URL.length - 1)
        if (appPath === '/adminUtils/cinematics') {
            return import('./adminUtils/cinematics/index.js')
                .then(({ mountPlayer }) => mountPlayer())
                .catch((error) => showBootError('Filmové scény', error))
        }
        if (appPath === '/adminUtils/gui') {
            return import('./adminUtils/guiPreview')
                .then(({ mountGuiPreview }) => mountGuiPreview())
                .catch((error) => showBootError('GUI preview', error))
        }
        if (appPath === '/adminUtils/spells') {
            return import('./adminUtils/spellPreview')
                .then(({ mountSpellPreview }) => mountSpellPreview())
                .catch((error) => showBootError('Kouzla', error))
        }
        if (appPath === '/adminUtils' || appPath.startsWith('/adminUtils/')) {
            return import('./adminUtils/adminUtils')
                .then(({ mountAdminUtils }) => mountAdminUtils())
                .catch((error) => showBootError('Admin utils', error))
        }
    }
    const {mountGame} = await import('./gameMain')
    return mountGame()
}
boot().catch(error => showBootError('Hru', error))
