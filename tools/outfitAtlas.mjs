// Bake the wardrobe atlas from the same material tiles as dropped equipment.
// Run with node tools/outfits.mjs, from the client root.
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { writeFile } from 'node:fs/promises'

const canvas = createCanvas(2048, 2048)
const c = canvas.getContext('2d')
const dir = 'public/models/'
const image = (file) => loadImage(dir + file)
const gold = '#e9b766',
    ink = '#201516'
function fill(x, y, w, h, paint) {
    c.fillStyle = paint
    c.fillRect(x, y, w, h)
}

function gradient(x, y, x2, y2, colors) {
    const g = c.createLinearGradient(x, y, x2, y2)
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v))
    return g
}

function band(y, h, metal = false) {
    const tones = metal ? ['#442c1d', '#fff3b3', '#e5ac54', '#8a5123', '#4c281d'] : ['#1b1111', '#b97747', '#754229', '#442214', '#261412']
    fill(0, y - 1, 256, h + 2, '#170f11')
    fill(0, y, 256, h, gradient(0, y, 0, y + h, tones))
    if (h >= 6)
        for (let x = 4; x < 256; x += 12) {
            fill(x - 1, y + h / 2 - 1, 3, 3, ink)
            fill(x - 1, y + h / 2 - 1, 2, 2, gold)
            fill(x - 1, y + h / 2 - 1, 1, 1, '#fff5b2')
        }
}

function diamond(x, y, w, h, color) {
    c.beginPath()
    c.moveTo(x - w, y)
    c.lineTo(x, y - h)
    c.lineTo(x + w, y)
    c.lineTo(x, y + h)
    c.closePath()
    c.fillStyle = color
    c.fill()
}

function tile(style, source, sx, sy) {
    const plate = style === 'watchSteel' || style === 'watch'
    const cloth = style === 'robe' || style === 'tunic'
    const sample = (x, y) => {
        c.drawImage(source, sx + x, sy + y, 1, 1, 0, 0, 1, 1)
        const m = c.getTransform()
        return c.getImageData(m.e, m.f, 1, 1).data
    }
    const tone = source && (plate ? sample(73, 75) : sample(93, 56))
    const rgb = (k) => 'rgb(' + [0, 1, 2].map((i) => Math.min(255, Math.round(tone[i] * k))).join(',') + ')'
    const colors =
        style === 'robe'
            ? ['#20505d', '#4d9696', '#2f7782', '#143747']
            : style === 'tunic'
              ? ['#51261e', '#ac5834', '#873f22', '#38191a']
              : plate
                ? [0.66, 1.07, 1.54, 1.12, 0.77].map(rgb)
                : [0.75, 1.52, 1.17, 0.82].map(rgb)
    for (let x = 0; x < 256; x += 32) fill(x, 0, 32, 256, gradient(x, 0, x + 32, 0, colors))
    if (style === 'mail') {
        // Keep the high-contrast oversized links from the original artist's tile.
        for (let y = 0; y < 256; y += 50)
            for (let x = 0; x < 256; x += 76) {
                c.drawImage(source, sx + 8, sy + 67, 58, 45, x, y, 76, 50)
            }
    }
    if (plate) {
        for (let y of [36, 74, 114, 148, 185]) {
            for (let x = 0; x < 256; x++) {
                const v = y + Math.round(6 * Math.cos((x * Math.PI) / 32))
                fill(x, v - 10, 1, 12, gradient(0, v - 10, 0, v + 2, ['#00000000', '#151424ab', '#17111b']))
                fill(x, v + 2, 1, 2, '#fffae7bb')
            }
        }
    }
    if (cloth) {
        for (let x = 0; x < 256; x += 16) {
            diamond(x, 134, 8, 11, ink)
            diamond(x, 134, 7, 10, gold)
            diamond(x, 134, 5, 8, colors[0])
            diamond(x, 134, 2, 3, '#fce5a2')
        }
        for (const y of [120, 145]) band(y, 4, true)
    }
    if (style === 'leather' || style === 'tunic') {
        for (let x = 0; x < 256; x += 32) {
            fill(x, 0, 2, 256, '#130708a0')
            for (let y = 0; y < 256; y += 6) fill(x + 2, y, 1, 3, '#ffd8999c')
        }
    }
    // Shared UV strips for boot shafts, welt, buckle, visor and soles.
    for (const y of [7, 62, 162]) band(y, 7, plate || cloth)
    band(17, 13)
    for (let x = 0; x < 256; x += 64) {
        fill(x - 6, 17, 13, 13, ink)
        fill(x - 5, 18, 11, 10, gold)
        fill(x - 3, 20, 7, 6, '#48271b')
        fill(x - 2, 22, 6, 2, '#e1ad62')
    }
    for (let x = 0; x < 256; x += 32) fill(x, 191, 32, 65, gradient(x, 0, x + 32, 0, ['#23161a', '#70402a', '#573120', '#29181a']))
    band(192, 9)
    band(222, 6)
    band(236, 4, true)
    fill(0, 242, 256, 14, '#170f12')
    if (style === 'watch') {
        // Watch colours, brass sunburst, and the slit of the closed helm.
        fill(0, 84, 256, 72, gradient(0, 84, 0, 156, ['#142437', '#22577a', '#163049']))
        for (let x = 64; x < 256; x += 128) {
            diamond(x, 120, 21, 30, gold)
            diamond(x, 120, 18, 25, '#143347')
            diamond(x, 120, 6, 22, '#fff0a8')
            diamond(x, 120, 16, 6, gold)
            diamond(x, 120, 5, 6, '#d88734')
        }
        band(83, 5, true)
        band(153, 5, true)
        fill(0, 171, 256, 17, gradient(0, 171, 0, 188, ['#4a0f1f', '#e04636', '#9f2429', '#3a0d19']))
        for (let x = 0; x < 256; x += 5) fill(x, 171, 2, 17, '#39091350')
        for (let x = 0; x < 256; x += 8) fill(x, 37, 2, 13, '#161829')
    }
}

// Build a colour ramp for each material from the actual breastplate atlas.
// Matching texels in the steel tile and its variants carry the same shading.
async function plateTiles(material) {
    const load = (texture) => loadImage(Buffer.from(texture.getImage()))
    const base = await load(material.getBaseColorTexture())
    const normal = await load(material.getNormalTexture())
    const properties = await load(material.getMetallicRoughnessTexture())
    const map = createCanvas(512, 512)
    const ctx = map.getContext('2d')
    ctx.fillStyle = '#8080ff'
    ctx.fillRect(0, 0, 512, 512)
    ctx.drawImage(normal, 0, 16, 512, 496)
    await writeFile(dir + 'human/plate_normal.png', map.toBuffer('image/png'))
    ctx.fillStyle = '#ffff00'
    ctx.fillRect(0, 0, 512, 512)
    ctx.drawImage(properties, 0, 16, 512, 496)
    const mr = ctx.getImageData(0, 0, 512, 512)
    // Bring polished Tripo metal up to the satin finish of the cuirass
    // (roughness 0.9), preserving local variations and the leather mask.
    for (let i = 16 * 512 * 4; i < mr.data.length; i += 4) {
        mr.data[i + 1] = 192 + mr.data[i + 1] * 0.47
        mr.data[i + 2] = Math.max(0, (mr.data[i + 2] - 48) * 1.4)
    }
    ctx.putImageData(mr, 0, 0)
    await writeFile(dir + 'human/plate_mr.png', map.toBuffer('image/png'))

    ctx.drawImage(properties, 0, 0, 256, 256)
    const mask = ctx.getImageData(0, 0, 256, 256).data
    ctx.drawImage(base, 0, 0, 256, 256)
    const source = ctx.getImageData(0, 0, 256, 256).data
    const chest = await image('equip/armors/plate_armor.jpg')
    ctx.drawImage(chest, 0, 0, 256, 256, 0, 0, 256, 256)
    const steel = ctx.getImageData(0, 0, 256, 256).data
    const tile = ctx.createImageData(256, 256)
    for (let t = 0; t < 16; t++) {
        const x = t % 4 * 256, y = Math.floor(t / 4) * 256
        ctx.drawImage(chest, x, y, 256, 256, 0, 0, 256, 256)
        const variant = ctx.getImageData(0, 0, 256, 256).data
        const ramp = Array.from({ length: 256 }, () => [0, 0, 0, 0])
        for (let i = 0; i < steel.length; i += 4) {
            const bin = ramp[steel[i]]
            for (let k = 0; k < 3; k++) bin[k] += variant[i + k]
            bin[3]++
        }
        // Fill missing shades from the nearest painted part of the ramp.
        // The source has brighter specular accents than the chest texture.
        for (let j = 1; j < ramp.length; j++) if (!ramp[j][3]) ramp[j] = ramp[j - 1]
        for (let j = ramp.length - 2; j >= 0; j--) if (!ramp[j][3]) ramp[j] = ramp[j + 1]
        for (let i = 0; i < source.length; i += 4) {
            const metal = Math.min(1, Math.max(0, (mask[i + 2] - 48) / 170))
            // Neutralise the baked bronze cast before tinting the steel.
            const tone = Math.min(228, Math.round(source[i + 1] * 0.75 + 70))
            const bin = ramp[tone]
            for (let k = 0; k < 3; k++) {
                const tinted = bin[k] / bin[3]
                tile.data[i + k] = source[i + k] * (1 - metal) + tinted * metal
            }
            tile.data[i + 3] = 255
        }
        c.putImageData(tile, x, 1024 + y)
    }
}

export async function makeAtlas(plate) {
    c.drawImage(await image('human/human_male.jpg'), 0, 0, 512, 512)
    c.drawImage(await image('human/human_female.png'), 512, 0, 512, 512)
    for (const [style, file, x, y] of [
        ['mail', 'chain', 1024, 0],
        ['leather', 'leather', 1024, 1024],
    ]) {
        const texture = await image('equip/armors/' + file + '_leg.jpg')
        for (let i = 0; i < 16; i++) {
            const u = (i % 4) * 256,
                v = Math.floor(i / 4) * 256
            c.save()
            c.translate(x + u, y + v)
            c.beginPath()
            c.rect(0, 0, 256, 256)
            c.clip()
            tile(style, texture, u, v)
            c.restore()
        }
    }
    await plateTiles(plate)
    for (const [i, style] of ['watch', 'robe', 'tunic', 'watchSteel'].entries()) {
        c.save()
        c.translate(i * 256, 512)
        tile(style, await image('equip/armors/plate_leg.jpg'), 0, 0)
        c.restore()
    }
    // Subtle mottling keeps broad surfaces from looking like plastic.
    const pixels = c.getImageData(0, 0, 2048, 2048)
    let seed = 812
    for (let i = 0; i < pixels.data.length; i += 4) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        const shade = (seed / 4294967296 - 0.5) * 16
        for (let j = 0; j < 3; j++) pixels.data[i + j] += shade
    }
    c.putImageData(pixels, 0, 0)
    await writeFile(dir + 'human/wardrobe.jpg', canvas.toBuffer('image/jpeg', 90))
}
