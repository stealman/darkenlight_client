// node tools/rareFoliageAtlas.mjs. Three columns, lower row first in Babylon UVs.
import {createCanvas} from '@napi-rs/canvas'
import {writeFileSync} from 'node:fs'

const size = 384
const canvas = createCanvas(3 * size, 2 * size)
const ctx = canvas.getContext('2d')
let seed = 49181
function random() {
    seed = Math.imul(seed, 1664525) + 1013904223 >>> 0
    return seed / 4294967296
}

function stem(x, y, u, v, w, color) {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(u, v)
    ctx.strokeStyle = color
    ctx.lineWidth = w
    ctx.stroke()
}

function blossom(r) {
    ctx.rotate(random() * 6)
    const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, r)
    grad.addColorStop(0, '#ae2d58')
    grad.addColorStop(.52, '#ff91ad')
    grad.addColorStop(1, random() < .4 ? '#ffcad9' : '#fff3fa')
    for (let i = 0; i < 5; i++) {
        ctx.rotate(Math.PI * .4)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.bezierCurveTo(.65*r, -.85*r, 1.38*r, -.25*r, .88*r, 0)
        ctx.bezierCurveTo(1.38*r, .25*r, .65*r, .85*r, 0, 0)
        ctx.fillStyle = grad
        ctx.fill()
        stem(0, 0, r*.39, 0, 1.6, '#ffd577')
    }
}

function leaf(length, width, colors) {
    const grad = ctx.createLinearGradient(0, 0, length, 0)
    colors.forEach((color, i) => grad.addColorStop(i / 2, color))
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.bezierCurveTo(.38*length, -width, .71*length, -.4*width, length, 0)
    ctx.bezierCurveTo(.68*length, .31*width, .46*length, width, 0, 0)
    ctx.fill()
    ctx.fillStyle = 'rgba(0,10,30,.19)'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.bezierCurveTo(.46*length, width, .68*length, .31*width, length, 0)
    ctx.fill()
    stem(0, 0, length*.92, 0, 1.2, '#fffbd575')
    for (let i = .17; i < .7; i += .13) {
        for (const sign of [-1, 1]) stem(length*i, 0, length*(i+.22), sign*width*.32, .8, '#fffbd540')
    }
}

// Cherry, mahogany, ebony, elven, ethereal and a leafy cherry underlayer.
const colors = [
    ['#97264e', '#ff97b2', '#ffd6da'], ['#80510e', '#f4c432', '#fff48a'],
    ['#14121c', '#362c42', '#8e7398'], ['#287956', '#94da8d', '#efffc4'],
    ['#375198', '#74cffa', '#efffff'], ['#592f45', '#a44867', '#ed95a0'],
]
for (const [tile, palette] of colors.entries()) {
    ctx.save()
    ctx.translate(tile % 3 * size, tile < 3 ? size : 0)
    ctx.beginPath()
    ctx.rect(3, 3, size-6, size-6)
    ctx.clip()
    const willow = tile === 3
    const twig = ['#743036', '#865016', '#312237', '#a2c579', '#9feaff', '#743036'][tile]
    stem(1, 192, 324, 192, 5, twig)
    for (let i = 0; i < 14; i++) {
        const x = 28 + i*21
        const reach = 40 + Math.sin(i*.22)*91
        const side = i%2 ? 1 : -1
        const dx = Math.min(325-x, 45 + random()*38)
        stem(x, 192, x+dx, 192 + reach*side, 2.4, twig)
        for (let j = 0; j < 8; j++) {
            ctx.save()
            const t = j/8
            ctx.translate(x + dx*t, 192 + reach*side*t)
            ctx.rotate(side * (willow ? .42 : .77) + (j%2 ? -.74 : .55) + random()*.58)
            const length = Math.min(362-x-dx*t, 33 + random()*44)
            leaf(length, length*(willow ? .24 : tile === 4 ? .33 : .69), palette)
            if (tile === 0 && random() < .9) {
                ctx.translate(length*.62, 0)
                blossom(17 + random()*17)
            }
            ctx.restore()
        }
    }
    ctx.restore()
}
writeFileSync(new URL('../public/textures/rare-foliage-atlas.png', import.meta.url), canvas.toBuffer('image/png'))
