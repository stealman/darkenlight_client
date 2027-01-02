import { Engine } from '@babylonjs/core'
import { defaults, makeShot, shots } from './shots'

export function createDirector(canvas: HTMLCanvasElement) {
    const engine = new Engine(canvas, true)
    // Prepare the three short shots before playback so the first recording needs no loading cuts.
    const ready = Promise.allSettled(shots.map((shot) => makeShot(engine, shot)))
    const resize = new ResizeObserver(() => engine.resize())
    resize.observe(canvas)
    return {
        engine,
        ready,
        dispose() {
            resize.disconnect()
            engine.dispose()
        },
    }
}

export const controls = [
    {
        key: 'hour',
        label: 'Denní doba',
        min: 0,
        max: 23.75,
        step: 0.25,
        format: (v: number) => String(Math.floor(v)).padStart(2, '0') + ':' + String((v % 1) * 60).padStart(2, '0'),
    },
    { key: 'light', label: 'Intenzita světla', min: 10, max: 200, step: 5, format: (v: number) => v + ' %' },
    { key: 'fog', label: 'Hustota mlhy', min: 0, max: 80, step: 1, format: (v: number) => String(v) },
    { key: 'fov', label: 'Zorný úhel', min: 32, max: 80, step: 1, format: (v: number) => v + '°' },
    { key: 'speed', label: 'Rychlost pohybu', min: 0.25, max: 3, step: 0.25, format: (v: number) => v + '×' },
] as const

export function loadSettings() {
    const settings = shots.map(defaults)
    try {
        const saved = JSON.parse(localStorage.getItem('darkenlight.cinematics') ?? '{}')
        shots.forEach(({ id }, index) => {
            for (const { key, min, max } of controls) {
                const value = saved?.[id]?.[key]
                if (Number.isFinite(value) && value >= min && value <= max) settings[index][key] = value
            }
        })
    } catch {
        /* Storage may be disabled in a private browser. */
    }
    return settings
}
