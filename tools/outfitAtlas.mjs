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

function tile(style, source) {
    const plate = style === 'watchSteel' || style === 'watch'
    const sample = () => {
        c.drawImage(source, 73, 75, 1, 1, 0, 0, 1, 1)
        const m = c.getTransform()
        return c.getImageData(m.e, m.f, 1, 1).data
    }
    const tone = plate && sample()
    const rgb = (k) => 'rgb(' + [0, 1, 2].map((i) => Math.min(255, Math.round(tone[i] * k))).join(',') + ')'
    const colors =
        style === 'robe'
            ? ['#20505d', '#4d9696', '#2f7782', '#143747']
            : style === 'tunic'
              ? ['#51261e', '#ac5834', '#873f22', '#38191a']
              : [0.66, 1.07, 1.54, 1.12, 0.77].map(rgb)
    for (let x = 0; x < 256; x += 32) fill(x, 0, 32, 256, gradient(x, 0, x + 32, 0, colors))
    if (plate) {
        for (let y of [36, 74, 114, 148, 185]) {
            for (let x = 0; x < 256; x++) {
                const v = y + Math.round(6 * Math.cos((x * Math.PI) / 32))
                fill(x, v - 10, 1, 12, gradient(0, v - 10, 0, v + 2, ['#00000000', '#151424ab', '#17111b']))
                fill(x, v + 2, 1, 2, '#fffae7bb')
            }
        }
    } else {
        for (let x = 0; x < 256; x += 16) {
            diamond(x, 134, 8, 11, ink)
            diamond(x, 134, 7, 10, gold)
            diamond(x, 134, 5, 8, colors[0])
            diamond(x, 134, 2, 3, '#fce5a2')
        }
        for (const y of [120, 145]) band(y, 4, true)
    }
    if (style === 'tunic') {
        for (let x = 0; x < 256; x += 32) {
            fill(x, 0, 2, 256, '#130708a0')
            for (let y = 0; y < 256; y += 6) fill(x + 2, y, 1, 3, '#ffd8999c')
        }
    }
    // Shared UV strips for boot shafts, welt, buckle, visor and soles.
    for (const y of [7, 62, 162]) band(y, 7, true)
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

// Compact the upper part of the Tripo texture to make room for the weave.
// The belt island at the right edge straddles the cut and stays in place.
const mailBootLimit = 0.56
const mailBootScale = 0.72
const mailStrip = [2, 106, 216, 123]

export function mailUV(u, v, panel, y, height, female) {
    if (!panel) {
        const packed = v < mailBootLimit && (v < 0.52 || y < 0.45)
        return [u, packed ? v * mailBootScale : v]
    }
    // The leg islands are a quarter turn apart. Use fitted height for
    // the repeat so shorter thighs keep the same gauge as the hauberk.
    const around = panel > 0 ? v - 0.75 : u - 0.705
    const row = 49 + (3.34 - height) * (female ? 53 : 51)
    const column = 167 + around * (female ? 201 : 207)
    return [row / 256, column / 256]
}

// Use the same three-by-three link repeat for colour and normals.
function mailWeave(ctx, source, x = 0, y = 0) {
    const [left, top, width, height] = mailStrip
    ctx.save()
    ctx.translate(x, y)
    ctx.beginPath()
    ctx.rect(...mailStrip)
    ctx.clip()
    for (let u = left; u < left + width; u += 42)
        for (let v = top; v < top + height; v += 33)
            ctx.drawImage(source, x + 47, y + 162, 42, 47, u, v, 42, 33)
    ctx.restore()
}

// Lift supple leather toward the cuirass midtones. Keep the deeper folds,
// raised stitching and burnished edges outside the compressed range.
function leatherTone(red, row) {
    // The boots are packed above the trousers. Retain the full contrast
    // between their crossed straps and the leather beneath them.
    const boot = Math.min(205, red * 1.12 + 23)
    const pants = Math.min(red * 2.25, 53 + red * 0.79)
    const blend = Math.min(1, Math.max(0, (row - 120) / 16))
    return Math.round(boot + (pants - boot) * blend)
}

// Matching texels in each cuirass atlas carry the same shading across variants.
async function armorTiles(material, style, [tx, ty]) {
    const mail = style === 'mail'
    const leather = style === 'leather'
    const load = async (texture) => {
        const src = await loadImage(Buffer.from(texture.getImage()))
        if (!mail) return src
        const packed = createCanvas(src.width, src.height)
        const g = packed.getContext('2d')
        g.drawImage(src, 0, 0)
        const h = src.height * mailBootLimit
        g.drawImage(src, 0, 0, src.width, h, 0, 0, src.width, h * mailBootScale)
        return packed
    }
    const base = await load(material.getBaseColorTexture())
    const normal = await load(material.getNormalTexture())
    const properties = await load(material.getMetallicRoughnessTexture())
    const map = createCanvas(512, 512)
    const ctx = map.getContext('2d')
    ctx.fillStyle = '#8080ff'
    ctx.fillRect(0, 0, 512, 512)
    ctx.drawImage(normal, 0, 16, 512, 496)
    if (mail) {
        ctx.save()
        ctx.translate(0, 16)
        ctx.scale(2, 496 / 256)
        mailWeave(ctx, await image('equip/armors/chain_mail_normal.png'))
        ctx.restore()
    }
    await writeFile(dir + 'human/' + style + '_normal.png', map.toBuffer('image/png'))
    ctx.fillStyle = '#ffff00'
    ctx.fillRect(0, 0, 512, 512)
    ctx.drawImage(properties, 0, 16, 512, 496)
    const mr = ctx.getImageData(0, 0, 512, 512)
    // Match the finish of the cuirass, preserving local variations and the leather mask.
    for (let i = 16 * 512 * 4; i < mr.data.length; i += 4) {
        if (leather) {
            mr.data[i + 1] = 155 + mr.data[i + 1] * 0.55
        } else {
            mr.data[i + 1] = (mail ? 215 : 192) + mr.data[i + 1] * 0.47
            mr.data[i + 2] = mail ? mr.data[i + 2] * 2 : (mr.data[i + 2] - 48) * 1.4
        }
    }
    ctx.putImageData(mr, 0, 0)
    if (mail) {
        ctx.save()
        ctx.translate(0, 16)
        ctx.scale(2, 496 / 256)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(...mailStrip)
        ctx.restore()
    }
    await writeFile(dir + 'human/' + style + '_mr.png', map.toBuffer('image/png'))

    ctx.drawImage(properties, 0, 0, 256, 256)
    const mask = ctx.getImageData(0, 0, 256, 256).data
    ctx.drawImage(base, 0, 0, 256, 256)
    const source = ctx.getImageData(0, 0, 256, 256).data
    const chest = await image('equip/armors/' + (leather ? 'leather_armor_male.jpg' : mail ? 'chain_mail.jpg' : 'plate_armor.jpg'))
    ctx.drawImage(chest, 0, 0, 256, 256, 0, 0, 256, 256)
    // Exclude the fixed leather trim from the chain mail colour samples.
    const sample = mail ? [32, 36, 66, 53] : [0, 0, 256, 256]
    const reference = ctx.getImageData(...sample).data
    const tile = ctx.createImageData(256, 256)
    for (let t = 0; t < 16; t++) {
        const x = t % 4 * 256, y = Math.floor(t / 4) * 256
        ctx.drawImage(chest, x, y, 256, 256, 0, 0, 256, 256)
        const variant = ctx.getImageData(...sample).data
        const ramp = Array.from({ length: 256 }, () => [0, 0, 0, 0])
        for (let i = 0; i < reference.length; i += 4) {
            const bin = ramp[reference[i]]
            for (let k = 0; k < 3; k++) bin[k] += variant[i + k]
            bin[3]++
        }
        // Fill missing shades from the nearest painted part of the ramp.
        // The source has brighter specular accents than the chest texture.
        for (let j = 1; j < ramp.length; j++) if (!ramp[j][3]) ramp[j] = ramp[j - 1]
        for (let j = ramp.length - 2; j >= 0; j--) if (!ramp[j][3]) ramp[j] = ramp[j + 1]
        for (let i = 0; i < source.length; i += 4) {
            // Dye the hide, leaving the buckle and rivets their original brass.
            const tint = leather ? 1 - mask[i + 2] / 255
                : mail ? Math.min(1, mask[i + 2] / 85) : Math.min(1, Math.max(0, (mask[i + 2] - 48) / 170))
            const tone = leather ? leatherTone(source[i], Math.floor(i / (256 * 4)))
                : mail ? source[i] : Math.min(228, Math.round(source[i + 1] * 0.75 + 70))
            const bin = ramp[tone]
            for (let k = 0; k < 3; k++) {
                const tinted = bin[k] / bin[3]
                const trim = leather ? source[i + k] * 1.45 : source[i + k]
                tile.data[i + k] = trim * (1 - tint) + tinted * tint
            }
            tile.data[i + 3] = 255
        }
        c.putImageData(tile, tx + x, ty + y)
        if (mail) {
            c.save()
            c.translate(tx, ty)
            mailWeave(c, chest, x, y)
            c.restore()
        }
    }
}

export async function makeAtlas(armor, tiles) {
    c.drawImage(await image('human/human_male.jpg'), 0, 0, 512, 512)
    c.drawImage(await image('human/human_female.png'), 512, 0, 512, 512)
    for (const [style, primitive] of Object.entries(armor)) await armorTiles(primitive.getMaterial(), style, tiles[style])
    const plate = await image('equip/armors/plate_leg.jpg')
    for (const [i, style] of ['watch', 'robe', 'tunic', 'watchSteel'].entries()) {
        c.save()
        c.translate(i * 256, 512)
        tile(style, plate)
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
