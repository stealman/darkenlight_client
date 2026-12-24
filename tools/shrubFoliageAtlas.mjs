// Run with Node. The two bottom cells come first in Babylon UVs.
import {createCanvas} from '@napi-rs/canvas'
import {writeFileSync} from 'node:fs'

const size = 384
const canvas = createCanvas(size * 2, size * 2)
const ctx = canvas.getContext('2d')
let seed = 1938
function random() {
    seed = Math.imul(seed, 1664525) + 1013904223 >>> 0
    return seed / 4294967296
}

function stroke(x, y, tx, ty, width, colour) {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(tx, ty)
    ctx.lineWidth = width
    ctx.strokeStyle = colour
    ctx.stroke()
}

function leaf(x, y, angle, length, width, palette) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    const bend = (random() - .5) * width * .7
    const light = ctx.createLinearGradient(0, 0, length, bend)
    light.addColorStop(0, palette[0])
    light.addColorStop(.58, palette[1])
    light.addColorStop(1, palette[2])
    ctx.fillStyle = light
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.bezierCurveTo(.4*length, -width, .82*length, -.42*width, length, bend)
    ctx.bezierCurveTo(.7*length, width*.54, .32*length, width, 0, 0)
    ctx.fill()
    ctx.clip()
    ctx.fillStyle = '#09140942'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(length, bend)
    ctx.lineTo(length, width)
    ctx.lineTo(0, width)
    ctx.fill()
    stroke(0, 0, length, bend, 1.4, '#e8d89765')
    for (let t=.13; t<.79; t+=.14) {
        for (const sign of [-1, 1]) stroke(length*t, bend*t, length*(t+.25), bend*t+width*sign*.42, .94, '#ffefce33')
    }
    for (let i=0; i<85; i++) {
        ctx.fillStyle = random()<.5 ? '#1f120d1c' : '#f3edc71a'
        ctx.fillRect(length*random(), width*(random()-.5), 1.4, 1.4)
    }
    ctx.restore()
}

const palettes = [
    ['#30361c', '#546438', '#829459'],
    ['#162822', '#344932', '#60764c'],
    ['#3e201b', '#844231', '#c17842'],
    ['#293734', '#475d4c', '#899978'],
]
for (const [tile, palette] of palettes.entries()) {
    ctx.save()
    ctx.translate(tile%2*size, tile<2 ? size : 0)
    ctx.lineCap = 'round'
    const leaves = []
    const berries = []
    // Stagger the shoots and preserve gaps between the clusters.
    let x = 3, y = 192
    for (let i=0; i<8; i++) {
        const ex = x+39, ey = 192+Math.sin(i*.98+tile)*14
        stroke(x, y, ex, ey, 6-i*.61, '#563c29')
        stroke(x, y-1, ex, ey-1, 1.2, '#9e8059')
        const side = i%2 ? 1 : -1
        const reach = 63 + 70*Math.sin(i*.47)
        const length = Math.min(333-ex, 62+random()*32)
        const tx = ex+length, ty = ey+side*reach
        stroke(ex, ey, tx, ty, 2.8, '#674832')
        const a = Math.atan2(ty-ey, tx-ex)
        for (let j=0; j<7; j++) {
            const t = (j+random()*.8)/8
            const px = ex+length*t, py = ey+side*reach*t
            leaves.push([px, py, a+(j%2 ? .82 : -.82)+random()*.45-.24])
            if (tile === 1 && j === 4 && i%3 === 1) berries.push([px, py])
        }
        leaves.push([ex,ey,-side*.75], [tx,ty,a-.5*side])
        x = ex
        y = ey
    }
    for (const [px, py, angle] of leaves) {
        const length = Math.min(377-px, py-6, 378-py, 36+random()*32)
        ctx.globalAlpha = .89+random()*.11
        leaf(px, py, angle, length, length*[.63,.69,.55,.39][tile]*(.74+random()*.4), palette)
    }
    ctx.globalAlpha = 1
    for (const [px,py] of berries) for (const [u,v] of [[0,0],[10,5],[1,11]]) {
        const gradient = ctx.createRadialGradient(px+u-2, py+v-2, 0, px+u, py+v, 7)
        gradient.addColorStop(0, '#ffb578')
        gradient.addColorStop(.36, '#a7382d')
        gradient.addColorStop(1, '#391320')
        ctx.fillStyle = gradient
        ctx.beginPath()
        ctx.arc(px+u, py+v, 6, 0, 2*Math.PI)
        ctx.fill()
    }
    ctx.restore()
}
writeFileSync(new URL('../public/textures/shrub-foliage-atlas.png', import.meta.url), canvas.toBuffer('image/png'))
