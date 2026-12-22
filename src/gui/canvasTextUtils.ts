export interface OverlayCanvasView {
    canvas: HTMLCanvasElement
    ctx: CanvasRenderingContext2D | null
    fontSize: number
}

export function removeExpiredOverlayEntries(entries: Array<{ expiresAt: number }>, time: number) {
    for (let index = entries.length - 1; index >= 0; index--) {
        if (entries[index].expiresAt <= time) {
            entries.splice(index, 1)
        }
    }
}

export function createOverlayRaster(width: number, height: number) {
    const dpr = window.devicePixelRatio || 1
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(width * dpr)
    canvas.height = Math.ceil(height * dpr)
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    return {canvas, ctx}
}

export function getDarkenedColor(color: string, factor: number = 0.72) {
    let hex = color.startsWith('#') ? color.slice(1) : color
    if (/^[0-9a-f]{3}$/i.test(hex)) {
        hex = hex
            .split('')
            .map((part) => part + part)
            .join('')
    }
    if (!/^[0-9a-f]{6}$/i.test(hex)) {
        return color
    }

    const darken = (offset: number) => Math.round(Number.parseInt(hex.slice(offset, offset + 2), 16) * factor)
    return `rgb(${darken(0)}, ${darken(2)}, ${darken(4)})`
}
