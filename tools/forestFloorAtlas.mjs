// Run with Node. Rows from the top: needles, leaves, broken wood, loose litter and fern fronds.
import {createCanvas} from '@napi-rs/canvas'
import {writeFileSync} from 'node:fs'

const canvas = createCanvas(1024, 1024)
const ctx = canvas.getContext('2d')
let seed = 29432
function rand(min, max) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return min + (max - min) * seed / 4294967296
}
const pick = colors => colors[Math.floor(rand(0, colors.length))]
const amber = ['#725943', '#88745b', '#a18660', '#825c40', '#604e3e', '#a99473']
const umber = ['#352d28', '#493e35', '#635643', '#473d33', '#40362e']
const olive = ['#938649', '#ad995b', '#5a623b', '#82804b', '#a88b53']
const shrubLeaves = ['#635e48', '#80765c', '#51533f', '#696949', '#706048']
const angle = () => rand(0, 2 * Math.PI)

function line(x, y, u, v, width, color) {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(u, v)
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.stroke()
}

function leaf(x, y, rotation, length, width, color, shadow = true) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rotation)
    const bend = rand(-.36, .36) * width
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.bezierCurveTo(length * .28, -width, length * .73, -width * .34, length, bend)
    ctx.bezierCurveTo(length * .61, width * .23, length * .34, width, 0, 0)
    if (shadow) {
        ctx.shadowColor = '#180e0acc'
        ctx.shadowBlur = 3
        ctx.shadowOffsetY = 2
    }
    ctx.fillStyle = color
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.clip()
    ctx.fillStyle = '#21101965'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(length, bend)
    ctx.lineTo(0, width * 2)
    ctx.fill()
    line(0, 0, length, bend, 1.2, '#ffeeaf96')
    for (let t = .16; t < .8; t += .17) {
        for (const sign of [-1, 1]) line(t * length, bend * t, (t + .17) * length, bend * t + sign * .5 * width, .8, '#f8cc8855')
    }
    ctx.restore()
}

function twig(x, y, rotation, length, width) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rotation)
    let u = 0, v = 0
    for (let i = 0; i < 6; i++) {
        const a = u + length / 6, b = v + rand(-.055, .055) * length
        const w = width * (1 - .13 * i)
        line(u, v + 3, a, b + 3, w + 3, '#25151255')
        line(u, v, a, b, w + 1, '#312a25')
        line(u, v - .2 * w, a, b - .2 * w, w * .55, pick(umber))
        line(u, v - .34 * w, a, b - .34 * w, .15 * w, '#b39e80')
        if (width > 4 && (i === 1 || i === 3)) twig(a, b, (i - 2) * rand(.46, 1), length * rand(.23, .36), width * .4)
        u = a
        v = b
    }
    ctx.restore()
}

function litter(cell) {
    const needles = cell < 4, bark = cell >= 8
    const colors = cell === 7 ? shrubLeaves : amber
    // Several offset lobes break up the snow line. Preserve gaps between detached leaves.
    const lobes = [[0, 0, 61], [-50, rand(-32, 24), 37], [55, rand(-28, 32), 42],
        [rand(-32, 32), rand(45, 70), 28], [rand(-52, 48), -57, 24]]
    for (const [x, y, r] of lobes) {
        const gradient = ctx.createRadialGradient(x, y, 0, x, y, r * 1.43)
        gradient.addColorStop(0, '#302b26ea')
        gradient.addColorStop(.52, '#453d33b0')
        gradient.addColorStop(1, '#483f3700')
        ctx.fillStyle = gradient
        ctx.fillRect(x - 2*r, y - 2*r, 4*r, 4*r)
    }
    for (let i = 0; i < 1400; i++) {
        const [cx, cy, radius] = pick(lobes)
        const a = angle(), r = rand(0, radius)
        const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a)
        const d = angle(), length = rand(3, needles ? 23 : 12)
        line(x, y, x + Math.cos(d) * length, y + Math.sin(d) * length,
            rand(.7, needles ? 2.3 : 4), pick(rand(0, 1) < .68 ? umber : colors))
    }
    for (let i = 0; i < (needles ? 7 : bark ? 33 : 68); i++) {
        const a = angle(), r = rand(12, 97)
        const length = rand(12, needles ? 18 : cell === 7 ? 23 : 29)
        leaf(Math.cos(a) * r, Math.sin(a) * r * .88, a + rand(0, 5), length, length * rand(.32, .76), pick(colors))
    }
    for (let i = 0; i < (bark ? 7 : 2); i++) {
        twig(rand(-50, 20), rand(-53, 52), rand(-1, 1), rand(38, 89), rand(3, bark ? 10 : 6))
    }
    if (needles) {
        for (let i = 0; i < 2; i++) {
            ctx.save()
            ctx.translate(rand(-67, 67), rand(-65, 65))
            ctx.rotate(angle())
            ctx.scale(.68, .84)
            for (let j = 0; j < 20; j++) {
                const x = 4 * (j % 4) + (j & 4 ? 2 : 0), y = Math.floor(j/4) * 4
                line(x, y, x + 1, y + 4, 5, '#302821')
                line(x, y, x + 2, y + 2, 2, pick(amber))
            }
            ctx.restore()
        }
    }
}

function fern(dry) {
    ctx.scale(2.4, 1)
    const spine = y => Math.sin(y * .019) * 3
    for (let i = 0; i < 16; i++) {
        const y = 93 - i * 13
        const span = (6 + 37 * Math.sin((i + 2) / 18 * Math.PI) ** .68) * (1 - i * .023)
        for (const side of [-1, 1]) {
            const heading = side < 0 ? Math.PI + .32 : -.32
            leaf(spine(y), y + side * 2, heading - side * .025 * i, span * rand(.87, 1.07),
                rand(10, 15) * (1 - i * .024), pick(dry ? amber : olive), false)
        }
    }
    leaf(spine(-100), -100, -Math.PI / 2, 21, 7, pick(dry ? amber : olive), false)
    for (let y = -104; y < 120; y += 4) {
        line(spine(y), y, spine(y+4), y+4, 3.1, '#46331e')
        line(spine(y)-.45, y, spine(y+4)-.45, y+4, 1.7, '#dbc37c')
    }
}

ctx.lineCap = 'round'
for (let cell = 0; cell < 16; cell++) {
    ctx.save()
    ctx.translate(128 + cell % 4 * 256, 128 + (cell >> 2) * 256)
    ctx.beginPath()
    ctx.rect(-123, -123, 246, 246)
    ctx.clip()
    if (cell < 10) litter(cell)
    else if (cell < 14) {
        if (cell < 12) twig(-102, 14, -.13, 208, cell === 10 ? 8 : 5)
        for (let i = 0; i < (cell < 12 ? 4 : 15); i++) {
            leaf(rand(-81, 81), rand(-55, 55), angle(), rand(18, 38), rand(8, 21), pick(cell === 13 ? shrubLeaves : amber))
        }
    } else fern(cell === 15)
    ctx.restore()
}
writeFileSync(new URL('../src/adminUtils/assets/forest-floor.webp', import.meta.url), canvas.toBuffer('image/webp', 94))
