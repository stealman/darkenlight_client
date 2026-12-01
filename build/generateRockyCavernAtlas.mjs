import { createCanvas } from '@napi-rs/canvas'
import { mkdir, writeFile } from 'node:fs/promises'

const cell = 512
const gutter = 12
const resolution = cell - 2 * gutter
const width = cell * 4
const height = cell * 2
const output = new URL('../public/images/indoor/', import.meta.url)
const colorCanvas = createCanvas(width, height)
const normalCanvas = createCanvas(width, height)
const color = colorCanvas.getContext('2d')
const normal = normalCanvas.getContext('2d')
const albedo = color.createImageData(width, height)
const normals = normal.createImageData(width, height)
const rocky = [
    [114, 107, 94, 9, 0.66], // Dusty, fissured limestone.
    [100, 100, 98, 6, 0.86], // Cool exposed slate.
    [124, 104, 82, 13, 0.48], // Iron-stained earth over cracked stone.
    [104, 92, 81, 19, 0.75], // Scree and broken flakes.
    [101, 94, 85, 8, 1.07], // Fractured wall.
    [85, 83, 79, 11, 1.02], // Dark, fractured bands.
    [118, 104, 88, 6, 0.94], // Weathered faces and seams.
    [113, 102, 89, 10, 0.82], // Loose stones.
]
const dark = [
    [107, 104, 96, 11, 0.81], [89, 92, 94, 6, 0.91],
    [113, 103, 90, 14, 0.53], [91, 87, 81, 19, 0.88],
    [72, 72, 70, 7, 1.24], [61, 62, 61, 10, 1.15],
    [87, 85, 79, 6, 0.96], [90, 89, 85, 11, 0.91],
]
const ice = [
    [137, 161, 168, 7, 0.59], [78, 123, 142, 5, 0.67],
    [176, 190, 188, 12, 0.37], [134, 168, 180, 17, 0.50],
    [77, 120, 139, 5, 0.68], [58, 95, 119, 8, 0.80],
    [157, 184, 191, 6, 0.42], [126, 158, 169, 11, 0.62],
]
const biome = process.argv[2] ?? 'rocky-cavern'
const palettes = {'rocky-cavern': rocky, 'dark-cavern': dark, 'ice-cavern': ice}[biome]
if (!palettes) throw new Error('Unknown cavern atlas: ' + biome)
const frozen = palettes === ice
const charcoal = palettes === dark
const wrap = (value, period) => ((value % period) + period) % period
const lerp = (a, b, t) => a + (b - a) * t
const smooth = t => t * t * (3 - 2 * t)
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
function hash(x, y, salt) {
    let value = Math.imul(x + 203, 0x9e3779b1) ^ Math.imul(y + 607, 0x85ebca77) ^ Math.imul(salt, 0xc2b2ae3d)
    value = Math.imul(value ^ (value >>> 16), 0x27d4eb2d)
    return (value ^ (value >>> 15)) >>> 0
}
const random = (x, y, salt) => hash(x, y, salt) / 0x100000000

function noise(u, v, n, seed) {
    const x = Math.floor(u * n), y = Math.floor(v * n)
    const sx = smooth(u * n - x), sy = smooth(v * n - y)
    const sample = (dx, dy) => random(wrap(x + dx, n), wrap(y + dy, n), seed)
    return lerp(lerp(sample(0, 0), sample(1, 0), sx), lerp(sample(0, 1), sample(1, 1), sx), sy)
}

for (const [index, [r, g, b, frequency, fracture]] of palettes.entries()) {
    const relief = new Float32Array(resolution * resolution)
    const tones = new Uint8ClampedArray(resolution * resolution * 4)
    const ox = (index % 4) * cell, oy = Math.floor(index / 4) * cell
    const ground = index < 4
    const slate = index === 1
    const dust = index === 2
    for (let y = 0; y < resolution; y++) {
        for (let x = 0; x < resolution; x++) {
            const u = x / resolution, v = y / resolution
            const broad = noise(u, v, 4, index + 25)
            const layers = noise(u + 2 * v, v * 2 - u, 12, 48 + index)
            const warpU = u + (noise(u, v, 9, index + 90) - 0.5) * 0.073
                + (noise(u, v, 34, index + 12) - 0.5) * 0.013
            const warpV = v + (noise(u, v, 9, index + 73) - 0.5) * 0.068
                + (noise(u, v, 39, index + 20) - 0.5) * 0.012
            const px = warpU * frequency, py = warpV * frequency
            let first = 9, second = 9, nearId = 0, farId = 0
            const cx = Math.floor(px), cy = Math.floor(py)
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const ix = wrap(cx + dx, frequency), iy = wrap(cy + dy, frequency)
                    const vx = cx + dx + 0.18 + 0.64 * random(ix, iy, 1 + index) - px
                    const vy = cy + dy + 0.18 + 0.64 * random(ix, iy, 7 + index) - py
                    const across = vx + vy * (frozen && !ground ? 0.28 : slate || charcoal ? 0.43 : 0.16)
                    const distance = across * across + vy * vy * (frozen && !ground ? 0.30 : slate ? 0.49 : 0.78)
                    const id = ix + frequency * iy
                    if (distance < first) {
                        second = first
                        farId = nearId
                        first = distance
                        nearId = id
                    } else if (distance < second) {
                        second = distance
                        farId = id
                    }
                }
            }
            const face = random(nearId, index, 34)
            const breakWidth = random(Math.min(nearId, farId), Math.max(nearId, farId), 307 + index)
            const opening = layers * 0.70 + broad * 0.10 + breakWidth * 0.20 - (dust ? 0.09 : 0)
            const exposure = ground ? smooth(clamp((opening - 0.27) / 0.33, 0, 1)) : 1
            const seam = exposure * (1 - smooth(clamp((second - first) / (0.060 + breakWidth * 0.09), 0, 1)))
            const grain = noise(u, v, 92, index + 7)
            const coarse = noise(u - v, v + u, 26, index + 33)
            const chips = noise(u + v, v, 41, 49 + index)
            const fault = noise(u - 3 * v + broad * 0.09, v + u, 13, 67 + index)
            const strata = 1 - smooth(clamp(Math.abs(fault - 0.48) / 0.088, 0, 1))
            const groove = strata * smooth(clamp((layers - 0.25) / 0.53, 0, 1))
            const grit = Math.max(0, chips - 0.59) * (index === 3 ? 47 : dust ? 31 : 22)
            // Ice alternates dense blue inclusions with fine milky frost and thin bands from refreezing.
            const frost = frozen ? smooth(clamp((broad * 0.55 + coarse * 0.25 + layers * 0.20 - 0.47) / 0.23, 0, 1)) : 0
            const frozenLayers = frozen ? Math.sin((v + u * 2 + fault * 0.085 + broad * 0.022) * Math.PI * 16) : 0
            const shade = (broad - 0.5) * (ground ? 29 : 26) + (layers - 0.5) * 13 + (grain - 0.5) * 9
                + (coarse - 0.5) * 13 + (face - 0.5) * (ground ? 10 : 22) * fracture + grit
                - (seam * (22 + coarse * 14) + groove * (ground ? 11 : 20)) * fracture
                + frost * (17 + grain * 17) + frozenLayers * (2.5 + 6 * (1 - frost))
            const at = y * resolution + x
            relief[at] = broad * 0.20 + coarse * 0.10 + grain * (0.022 + frost * 0.04) + chips * 0.083
                + layers * 0.09 + (face * (ground ? 0.05 : 0.15) - first * 0.09 - seam * 0.18 - groove * 0.10) * fracture
                + (1 - frost) * frozenLayers * 0.018
            tones.set([r + shade + 4 * broad - (frozen ? (1 - frost) * 9 : 0),
                g + shade, b + shade - 3 * broad + (frozen ? (1 - frost) * 6 : 0), 255], at * 4)
        }
    }
    for (let y = 0; y < cell; y++) {
        for (let x = 0; x < cell; x++) {
            const sx = x - gutter, sy = y - gutter
            const h = (dx, dy) => relief[wrap(sy + dy, resolution) * resolution + wrap(sx + dx, resolution)]
            const dx = (h(1, 0) - h(-1, 0)) * 8, dy = (h(0, 1) - h(0, -1)) * 8
            const length = Math.hypot(dx, dy, 1)
            const source = (wrap(sy, resolution) * resolution + wrap(sx, resolution)) * 4
            const dest = ((oy + y) * width + ox + x) * 4
            albedo.data.set(tones.subarray(source, source + 4), dest)
            normals.data.set([127.5 - 127 * dx / length, 127.5 - 127 * dy / length, 127.5 + 127 / length, 255],
                dest)
        }
    }
}
color.putImageData(albedo, 0, 0)
normal.putImageData(normals, 0, 0)
await mkdir(output, {recursive: true})
await Promise.all([
    writeFile(new URL(biome + '-albedo.png', output), colorCanvas.toBuffer('image/png')),
    writeFile(new URL(biome + '-normal.png', output), normalCanvas.toBuffer('image/png')),
])
