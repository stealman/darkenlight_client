// Periodic fractured gneiss. Albedo and relief share a 10-tile repeat.
import {writeFileSync} from 'node:fs'
import {encode} from 'fast-png'

const size = 2048
const color = new Uint8ClampedArray(size * size * 3)
const normal = new Uint8ClampedArray(size * size * 4)
const height = new Float32Array(size * size)
const wrap = (i, n) => (i % n + n) % n
const clamp = t => Math.max(0, Math.min(1, t))
const fade = t => t * t * (3 - 2 * t)
function hash(x, y, seed) {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177)
    n = Math.imul(n ^ n >>> 13, 1597334677)
    return ((n ^ n >>> 16) >>> 0) / 4294967296
}
function noise(u, v, nx, ny = nx) {
    const x = u * nx, y = v * ny, i = Math.floor(x), j = Math.floor(y)
    const s = fade(x - i), t = fade(y - j)
    const a = wrap(i, nx), b = wrap(j, ny), c = (a + 1) % nx, d = (b + 1) % ny
    return (hash(a,b,nx) * (1-s) + hash(c,b,nx) * s) * (1-t)
        + (hash(a,d,nx) * (1-s) + hash(c,d,nx) * s) * t - .5
}

function fracture(u, v, nx, ny) {
    const x = u * nx, y = v * ny
    let first = Infinity, second = Infinity, id = 0, dip = 0
    for (let i = Math.floor(x)-1; i <= Math.floor(x)+1; i++) {
        for (let j = Math.floor(y)-1; j <= Math.floor(y)+1; j++) {
            const a = wrap(i,nx), b = wrap(j,ny)
            const dx = i + .14 + hash(a,b,13) * .72 - x
            const dy = j + .14 + hash(a,b,23) * .72 - y
            const d = dx*dx + dy*dy
            if (d < first) {
                second = first
                first = d
                id = hash(a,b,31)
                dip = dy * .69 + dx * (id - .5)
            } else if (d < second) second = d
        }
    }
    return {edge: Math.sqrt(second) - Math.sqrt(first), id, dip}
}

for (let i = 0; i < height.length; i++) {
    const u = (i % size) / size, v = Math.floor(i / size) / size
    const grain = hash(i, 7, 33) - .5
    const grit = noise(u,v,653) + .74 * grain
    const flake = noise(u,v,112,193) + .67 * noise(u,v,286,443)
    const chip = .008 * noise(u,v,39,52) + .0034 * flake + .0013 * grit
    const x = u + .063 * noise(u,v,4) + .021 * noise(u,v,17) + chip
    const y = v + .048 * noise(u,v,3,5) + .011 * noise(u,v,12,16) + chip
    const plate = fracture(x,y,4,16)
    const cross = fracture(x-y,y,11,6)
    const split = fracture(x+y,y,9,39)
    const seams = fade(clamp(.31 + 1.55 * noise(u,v,8,13) + .68 * noise(u,v,38)))
    const vein = noise(x,y,17,172) + .54 * noise(x,y,47,359)
    const ore = Math.max(0, vein - .26)
    const broken = fade(clamp(.44 + 1.26 * noise(u,v,10,14) + .56 * noise(u,v,43) + flake * .32))
    const edge = plate.edge * (1.13 + .42 * flake)
    const joint = 1 - fade(clamp(edge / .039))
    const chisel = 1 - fade(clamp(edge / .112))
    const shear = fade(clamp(.15 + noise(u,v,9,12) * 1.54 + .46 * flake))
    const fissure = seams * (1 - fade(clamp(split.edge / .08)))
        + shear * (1 - fade(clamp(cross.edge / .041)))
    const lips = chisel * (1 - joint) * (plate.id > .46 ? 1 : -.46)
    const stone = plate.id - .5 + plate.dip * .39
    const marbling = .51 * noise(x,y,15,28) + .27 * vein + .48 * flake + .39 * grit
    const warm = 13 * noise(x,y,7) + 11 * noise(x,y,28,44) + 17 * ore
    const lichen = .63 * fade(clamp(2.6 * noise(x,y,10) + 1.05 * flake + .7 * grit - .46))
    // Keep the crack shading separate so a soil or snow blend can fill the crevices
    // without washing out mineral grain. Opaque alpha denotes undisturbed stone.
    const crack = Math.min(62, broken * (joint * 36 + chisel * 15) + fissure * 32)
    normal[i*4+3] = 255 - crack
    const value = 101 + stone * 20 + 73 * marbling + ore * 54 + lips * 12 - crack
    color[i*3] = value + warm + 3 * lichen
    color[i*3+1] = value + 1 + .43 * warm + 10 * lichen
    color[i*3+2] = value + 3 - .52 * warm - 14 * lichen
    height[i] = stone * 1.1 + marbling * 1.1 + .62 * vein + .34 * lips
        - broken * (joint * .89 + chisel * 1.27) - fissure * .83
}
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x
    const dx = (height[y*size+wrap(x+1,size)] - height[y*size+wrap(x-1,size)]) * .5
    const dy = (height[wrap(y-1,size)*size+x] - height[wrap(y+1,size)*size+x]) * .5
    const k = 127.5 / Math.hypot(dx,dy,1)
    normal[i*4] = 127.5 + dx*k
    normal[i*4+1] = 127.5 + dy*k
    normal[i*4+2] = 127.5 + k
}
for (const [file, data, channels] of [['rock-atlas',color,3], ['rock-normal-atlas',normal,4]]) {
    // Discard sub-grain noise before PNG compression. Leave the crack mask lossless.
    const step = channels === 3 ? 2 : 4
    for (let i = 0; i < data.length; i += channels) {
        for (let c = 0; c < 3; c++) data[i+c] = Math.round(data[i+c] / step) * step
    }
    writeFileSync(new URL('../public/images/terrain/' + file + '.png', import.meta.url),
        encode({width: size, height: size, channels, data: new Uint8Array(data.buffer)}, {zlib: {level: 9}}))
}
