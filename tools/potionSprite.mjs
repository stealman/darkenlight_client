import {createCanvas} from '@napi-rs/canvas'
import {writeFileSync} from 'node:fs'

// Each frame fills a flask from below. The HUD clips it at the current surface.
const width = 140, height = 108, frames = 36
const canvas = createCanvas(width, height * frames)
const ctx = canvas.getContext('2d')
const frame = ctx.createImageData(width, height)
const {sin, cos, exp, PI} = Math
const circle = 2 * PI

for (let i = 0; i < frames; i++) {
    const phase = circle * i / frames
    // Warp bands of light around two slowly circulating eddies. Half grey is
    // neutral under hard-light blending, so all three potions share this strip.
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const u = x + 7 * sin(y * .09 + phase) + 4 * sin(x * .06 - phase)
            const v = y + 6 * cos(u * .054 + phase) + 3 * sin(u * .12 - y * .08 - phase)
            const wave = v * .22 + 1.3 * sin(u * .05 + v * .12 + phase) + .4 * cos(u * .17 - phase)
            const ridge = sin(wave)
            const strength = .5 + .5 * cos(u * .073 - v * .08 + phase)
            const light = 125 + 7 * cos(wave - phase) + strength * (23 * exp(-55 * ridge * ridge) - 6 * ridge)
            const index = (y * width + x) * 4
            frame.data[index] = frame.data[index + 1] = frame.data[index + 2] = light
            frame.data[index + 3] = 255
        }
    }
    const bottom = (i + 1) * height
    ctx.putImageData(frame, 0, bottom - height)
    for (let j = 0; j < 12; j++) {
        const age = (i / frames + j * .38197) % 1
        const x = 22 + (j * 37 % 97) + 3 * sin(phase + j)
        const y = bottom - 5 - (j * 17 % 42) - 52 * age
        const radius = (.8 + (j % 4) * .43) * (.6 + age * .6)
        ctx.globalAlpha = sin(PI * age)
        ctx.strokeStyle = '#bdbdbd'
        ctx.lineWidth = .75
        ctx.beginPath()
        ctx.arc(x, y, radius, 0, circle)
        ctx.stroke()
        ctx.fillStyle = '#eeeeee'
        ctx.beginPath()
        ctx.arc(x - radius * .4, y - radius * .45, .55, 0, circle)
        ctx.fill()
    }
    ctx.globalAlpha = 1
}

// Bake monochrome hard-light into black or white with alpha. A normal drawImage
// now gives the same result over each liquid without a live backdrop blend.
const strip = ctx.getImageData(0, 0, canvas.width, canvas.height)
for (let i = 0; i < strip.data.length; i += 4) {
    const light = 2 * strip.data[i] - 255
    strip.data[i] = strip.data[i + 1] = strip.data[i + 2] = light > 0 ? 255 : 0
    strip.data[i + 3] = Math.round(Math.abs(light) / 4) * 4
}
ctx.putImageData(strip, 0, 0)
writeFileSync(new URL('../public/images/gui/potion-current.webp', import.meta.url), canvas.toBuffer('image/webp', 93))
