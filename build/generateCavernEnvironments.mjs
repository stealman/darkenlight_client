import { mkdir, writeFile } from 'node:fs/promises'
import { encode } from 'fast-png'
import { CubeMapToSphericalPolynomialTools } from '@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial.js'

const width = 128
const lodGenerationScale = 0.8
const outputDirectory = new URL('../public/environments/', import.meta.url)
const magicBytes = Buffer.from([0x86, 0x16, 0x87, 0x96, 0xf6, 0xd6, 0x96, 0x36])
const faces = {
    right: (u, v) => [1, -v, -u],
    left: (u, v) => [-1, -v, u],
    up: (u, v) => [u, 1, v],
    down: (u, v) => [u, -1, -v],
    front: (u, v) => [u, -v, 1],
    back: (u, v) => [-u, -v, -1],
}

const presets = {
    'rocky-cavern': {
        ambient: [0.062, 0.043, 0.029],
        reflections: [
            [[0.8, 0.36, 0.7], 0.095, [1.50, 0.84, 0.41]],
            [[-0.8, 0.16, -0.5], 0.15, [0.54, 0.31, 0.16]],
            [[-0.5, 0.54, 0.8], 0.18, [0.26, 0.26, 0.24]],
            [[0.7, 0.7, -0.6], 0.075, [0.47, 0.25, 0.10]],
        ],
    },
    'dark-cavern': {
        ambient: [0.025, 0.022, 0.020],
        reflections: [
            [[0.8, 0.32, 0.68], 0.045, [0.67, 0.35, 0.18]],
            [[-0.6, 0.32, -0.8], 0.049, [0.33, 0.17, 0.08]],
            [[-0.65, 0.44, 0.55], 0.17, [0.19, 0.20, 0.22]],
            [[0.92, 0.6, -0.5], 0.065, [0.28, 0.28, 0.24]],
        ],
    },
    'ice-cavern': {
        ambient: [0.045, 0.077, 0.105],
        reflections: [
            [[0.77, 0.45, 0.72], 0.13, [1.19, 1.65, 1.97]],
            [[-0.72, 0.34, -0.75], 0.09, [0.44, 0.85, 1.28]],
            [[-0.6, 0.75, 0.8], 0.066, [0.58, 1.00, 1.25]],
            [[0.82, 0.35, -0.8], 0.050, [0.83, 0.53, 0.27]],
        ],
    },
}

function normalize(x, y, z) {
    const length = Math.hypot(x, y, z)
    return [x / length, y / length, z / length]
}

function createRadianceSampler({ ambient, reflections }) {
    const lights = reflections.map(([axis, width, color]) => [normalize(...axis), width, color])
    return (x, y, z, weight, sum) => {
        // Continuous, irregular bands run through the rock in all six cube faces.
        const folds = Math.sin(17 * x + 7 * y + 3 * z + 2 * Math.sin(11 * z - 7 * x))
        const strata = Math.sin(27 * y + 6 * x + 4 * z + 1.6 * folds)
        const relief = 0.77 + 0.14 * folds + 0.09 * strata
        const wall = 0.30 + 0.70 * (1 - y * y) + 0.1 * y
        for (let channel = 0; channel < 3; channel++) {
            sum[channel] += weight * ambient[channel] * wall * relief
        }
        for (const [[dx, dy, dz], width, color] of lights) {
            const lobe = Math.exp((x * dx + y * dy + z * dz - 1) / width)
            const contribution = weight * lobe * relief
            for (let channel = 0; channel < 3; channel++) {
                sum[channel] += color[channel] * contribution
            }
        }
    }
}

function radicalInverse(value) {
    let result = 0
    for (let place = 0.5; value > 0; place *= 0.5) {
        result += place * (value & 1)
        value >>>= 1
    }
    return result
}

function reflectionSamples(mip) {
    const alpha = Math.min(1, 2 ** (mip / lodGenerationScale) / width)
    const samples = []
    let totalWeight = 0
    const count = 96
    for (let i = 0; i < count; i++) {
        const u = (i + 0.5) / count
        const cosHalfSquared = (1 - u) / (1 + (alpha * alpha - 1) * u)
        const z = 2 * cosHalfSquared - 1
        if (z <= 0) continue
        const r = Math.sqrt(1 - z * z)
        const phi = 2 * Math.PI * radicalInverse(i)
        samples.push([r * Math.cos(phi), r * Math.sin(phi), z])
        totalWeight += z
    }
    return samples.map(([x, y, z]) => [x, y, z, z / totalWeight])
}

function sampleRadiance(sample, [nx, ny, nz], samples, sum) {
    sum.fill(0)
    if (!samples) {
        sample(nx, ny, nz, 1, sum)
        return
    }
    // Choose a tangent away from the pole, then rotate the GGX samples into world space.
    const [tx, ty, tz] = Math.abs(nz) < 0.995 ? normalize(-ny, nx, 0) : normalize(0, -nz, ny)
    const bx = ny * tz - nz * ty
    const by = nz * tx - nx * tz
    const bz = nx * ty - ny * tx
    for (const [x, y, z, weight] of samples) {
        sample(tx * x + bx * y + nx * z, ty * x + by * y + ny * z, tz * x + bz * y + nz * z, weight, sum)
    }
}

function writeRgbd(target, offset, rgb) {
    // Babylon stores HDR as gamma-encoded RGB and an inverse range in the alpha channel.
    const range = Math.max(1, Math.min(255, Math.floor(255 / Math.max(...rgb))))
    for (let channel = 0; channel < 3; channel++) {
        target[offset + channel] = Math.round(255 * Math.min(1, rgb[channel] * range / 255) ** (1 / 2.2))
    }
    target[offset + 3] = range
}

function buildEnvironment(preset) {
    const sample = createRadianceSampler(preset)
    const cube = { size: width, format: 4, type: 1, gammaSpace: false }
    const mipmaps = []
    const images = []
    const rgb = new Float32Array(3)
    let position = 0
    for (let size = width, mip = 0; size >= 1; size /= 2, mip++) {
        const samples = mip === 0 ? undefined : reflectionSamples(mip)
        for (const [face, direction] of Object.entries(faces)) {
            const data = new Uint8Array(size * size * 4)
            const linear = mip === 0 ? new Float32Array(size * size * 3) : undefined
            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    const normal = normalize(...direction((x + 0.5) * 2 / size - 1, (y + 0.5) * 2 / size - 1))
                    sampleRadiance(sample, normal, samples, rgb)
                    const pixel = y * size + x
                    writeRgbd(data, pixel * 4, rgb)
                    linear?.set(rgb, pixel * 3)
                }
            }
            if (linear) cube[face] = linear
            const image = encode({ width: size, height: size, channels: 4, data })
            mipmaps.push({ length: image.byteLength, position })
            images.push(image)
            position += image.byteLength
        }
    }

    const polynomial = CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial(cube)
    const coefficients = ['x', 'y', 'z', 'xx', 'yy', 'zz', 'yz', 'zx', 'xy']
    const irradiance = Object.fromEntries(coefficients.map(key => [key, polynomial[key].asArray()]))
    const manifest = { version: 2, width, imageType: 'image/png', irradiance, specular: { mipmaps, lodGenerationScale } }
    return Buffer.concat([magicBytes, Buffer.from(JSON.stringify(manifest) + '\0'), ...images])
}

await mkdir(outputDirectory, { recursive: true })
for (const [id, preset] of Object.entries(presets)) {
    const file = buildEnvironment(preset)
    await writeFile(new URL(id + '.env', outputDirectory), file)
    console.log(id, file.byteLength, 'bytes')
}
