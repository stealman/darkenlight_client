const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {createCanvas, loadImage} = require('@napi-rs/canvas')
const settings = require('../src/gui/uiImageSettings.json')

async function collectUiImages(publicDirectory, entries, originalEntries = []) {
    const {prepareUiIcon} = await import('../src/gui/uiImagePixels.mjs')
    if (!Number.isFinite(settings.saturation) || settings.saturation < 0) throw new Error('UI saturation must be zero or greater')
    const urls = {}
    const files = new Map()
    function emit(buffer) {
        const hash = createHash('sha256').update(buffer).digest('hex')
        const fileName = `assets/ui-images/${hash}.png`
        files.set(fileName, {fileName, source: buffer})
        return `/${fileName}`
    }
    // Keep memory bounded: source icons can be much larger than their UI size.
    for (const {imagePath} of entries) {
        const image = await loadImage(fs.readFileSync(path.join(publicDirectory, imagePath.slice(1))))
        const canvas = createCanvas(image.width, image.height)
        const context = canvas.getContext('2d')
        context.drawImage(image, 0, 0)
        prepareUiIcon(context, imagePath, settings.saturation)
        urls[imagePath] = emit(await canvas.encode('png'))
    }
    for (const {imagePath} of originalEntries) {
        const url = emit(fs.readFileSync(path.join(publicDirectory, imagePath.slice(1))))
        urls[imagePath] = url
    }
    return {urls, files: [...files.values()]}
}

module.exports = {collectUiImages}
