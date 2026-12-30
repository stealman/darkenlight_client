// node tools/rareFoliageAtlas.mjs. Three columns, lower row first in Babylon UVs.
import {createCanvas} from '@napi-rs/canvas'
import {writeFileSync} from 'node:fs'

const size = 384
const canvas = createCanvas(3 * size, 2 * size)
const ctx = canvas.getContext('2d')
// Independent streams keep the other species stable when a single spray changes.
const seeds = [49181, 2400357662, 167243196, 468992682, 1661130600, 768895862]
let seed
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

function blossom(r, shaded) {
    ctx.rotate(random() * 6)
    ctx.scale(1, .52 + random() * .48)
    const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, r)
    grad.addColorStop(0, '#8e314e')
    grad.addColorStop(.42, shaded ? '#b65372' : '#e87c96')
    grad.addColorStop(.83, shaded ? '#e396a9' : '#ffccda')
    grad.addColorStop(1, shaded ? '#f6b8bf' : '#fff1ed')
    for (let i = 0; i < 5; i++) {
        ctx.rotate(Math.PI * .4)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.bezierCurveTo(.65*r, -.85*r, 1.38*r, -.25*r, .88*r, 0)
        ctx.bezierCurveTo(1.38*r, .25*r, .65*r, .85*r, 0, 0)
        ctx.fillStyle = grad
        ctx.fill()
        stem(0, 0, r*.39, 0, 1.5, '#ffda94')
    }
}

function cherrySpray(shaded, leaves) {
    // Forks end in small umbels. Leave open sky between the flower heads, even at smaller mip levels.
    const forks = shaded
        ? [[60,-67], [80,61], [128,-120], [165,115], [200,-44], [242,53], [274,-94], [321,-25], [330,48]]
        : [[55,56], [99,-85], [136,86], [154,-19], [193,-125], [217,130], [253,37], [275,-76], [314,83], [335,-10]]
    const spine = x => 192 + (shaded ? -1 : 1) * 18 * Math.sin(x / 60)
    for (let x = 0; x < 325; x += 8) stem(x, spine(x), x+8, spine(x+8), 8 - x*.014, '#60363c')
    for (const [x, dy] of forks) {
        const base = Math.max(0, x - 49 - random()*38), y = 192 + dy
        stem(base, spine(base), x, y, 4.8, '#793b43')
        ctx.save()
        ctx.translate((x+base)/2, (y+spine(base))/2)
        ctx.rotate(Math.atan2(y-spine(base), x-base) + (random() < .5 ? -.8 : .8))
        leaf(36+random()*30, 21+random()*8, leaves)
        ctx.restore()
        const count = 3 + Math.floor(random()*3)
        for (let j = 0; j < count; j++) {
            const a = 2.4*j + x, d = j ? 14 + random()*20 : 0
            const u = x + d*Math.cos(a), v = y + d*Math.sin(a)
            stem(x, y, u, v, 2.6, '#a35164')
            ctx.save()
            ctx.translate(u, v)
            blossom(14 + random()*13, random() < (shaded ? .73 : .25))
            ctx.restore()
        }
        const tip = y + Math.sign(dy)*27
        stem(x, y, x+20, tip, 2.4, '#a95260')
        ctx.beginPath()
        ctx.ellipse(x+20, tip, 7, 11, Math.sign(dy)*-.6, 0, 2*Math.PI)
        ctx.fillStyle = '#d46284'
        ctx.fill()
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

// Cherry, mahogany, ebony, elven, ethereal and a shaded cherry spray.
const colors = [
    ['#5b353b', '#a3545c', '#d99985'], ['#80510e', '#f4c432', '#fff48a'],
    ['#14121c', '#362c42', '#8e7398'], ['#287956', '#94da8d', '#efffc4'],
    ['#375198', '#74cffa', '#efffff'], ['#503134', '#733e49', '#b5686a'],
]
for (const [tile, palette] of colors.entries()) {
    seed = seeds[tile]
    ctx.save()
    ctx.translate(tile % 3 * size, tile < 3 ? size : 0)
    ctx.beginPath()
    ctx.rect(3, 3, size-6, size-6)
    ctx.clip()
    if (tile === 0 || tile === 5) {
        cherrySpray(tile === 5, palette)
        ctx.restore()
        continue
    }
    const willow = tile === 3
    const twig = ['#865016', '#312237', '#a2c579', '#9feaff'][tile-1]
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
            ctx.restore()
        }
    }
    ctx.restore()
}
writeFileSync(new URL('../public/textures/rare-foliage-atlas.png', import.meta.url), canvas.toBuffer('image/png'))
