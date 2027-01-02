import { Color3, PointLight, Vector3 } from '@babylonjs/core'
import { Finish, gold, iron, oak, Point, randomSequence, Scenery, sides, wine } from './scenery'

const ashlar = 0xc3b19a,
    trim = 0xead5ae,
    slate = 0x435268,
    dark = 0x342530
const wood = Finish.Wood,
    blocks = Finish.Blocks

function banner(s: Scenery, x: number, y: number, z: number, w: number) {
    const at = (u: number, v: number): Point => [x + u * w, y - v * w, z + Math.cos(u * 14) * w * 0.035]
    s.rod([x - w * 0.65, y, z], [x + w * 0.65, y, z], w * 0.043, gold)
    for (let i = -6; i < 6; i++) {
        const a = i / 12,
            b = (i + 1) / 12
        s.face([at(a, 2.7 - Math.abs(a)), at(b, 2.7 - Math.abs(b)), at(b, 0), at(a, 0)], wine)
    }
    for (const sign of sides) {
        s.box(x + w * sign * 0.43, y - w * 1.12, z - w * 0.045, 0.026 * w, 2.23 * w, 0.015, gold)
    }
    // Eight-pointed royal star repeated in the paving and the court.
    for (let i = 0; i < 8; i++) {
        const p = (a: number, r: number): Point => [x + Math.sin(a) * r * w, y - w + Math.cos(a) * r * w, z - w * 0.055]
        const a = (i * Math.PI) / 4
        s.face([p(a - 0.4, 0.11), p(a, i % 2 ? 0.23 : 0.36), p(a + 0.4, 0.11), p(a, 0)], gold)
    }
}

function windowArch(s: Scenery, x: number, y: number, z: number, r: number, h: number, lit: boolean) {
    const glass = lit ? 0xffcb78 : 0x314254
    const finish = lit ? Finish.Glow : Finish.Stone
    s.box(x, y + h / 2, z, 2 * r, h, 0.09, glass, finish)
    for (const side of sides) s.box(x + side * r, y + h / 2, z - 0.04, 0.15 * r, h, 0.18, trim)
    const p = (i: number, d: number, depth: number): Point => [
        x + Math.cos((i * Math.PI) / 12) * d,
        y + h + Math.sin((i * Math.PI) / 12) * d,
        z - depth,
    ]
    for (let i = 0; i < 12; i++) {
        s.face([[x, y + h, z - 0.045], p(i, r, 0.045), p(i + 1, r, 0.045)], glass, finish)
        s.face([p(i, r * 0.91, 0.12), p(i, r * 1.16, 0.12), p(i + 1, r * 1.16, 0.12), p(i + 1, r * 0.91, 0.12)], i % 2 ? trim : ashlar)
        if (i % 3 === 0) s.rod([x, y + h, z - 0.08], p(i, r, 0.08), r * 0.046, iron)
    }
    for (const u of [-0.48, 0, 0.48]) s.box(x + r * u, y + h / 2, z - 0.08, 0.075 * r, h, 0.075, iron)
    for (const v of [0.5, 1]) s.box(x, y + h * v, z - 0.09, r * 2, 0.09 * r, 0.07, iron)
    s.box(x, y, z - 0.1, r * 2.52, 0.17, 0.34, trim)
}

function house(s: Scenery, seed: number) {
    const rng = randomSequence(seed + 17039)
    const roof = [0xa34b36, 0x6a5250, slate, 0x914936][seed % 4]
    const plaster = [0xe9c291, 0xd99067, 0xd3c2a2, 0xa6b3ac, 0xe6b376][seed % 5]
    const h = seed % 3 === 0 ? 6.6 : 9.1,
        ridge = h + 3.4 + rng() * 1.7
    s.box(0, 1.8, 4, 7.85, 3.6, 8, ashlar, blocks)
    s.box(0, (h + 3.6) / 2, 3.85, 7.96, h - 3.6, 8.35, plaster)
    for (const z of [-0.34, 8])
        s.face(
            [
                [-3.97, h, z],
                [3.97, h, z],
                [0, ridge, z],
            ],
            plaster,
        )
    for (const side of sides) {
        const x = side * 4.38
        s.face(
            [
                [x, h - 0.38, -0.88],
                [x, h - 0.38, 8.6],
                [0, ridge, 8.6],
                [0, ridge, -0.88],
            ],
            roof,
            Finish.Tiles,
        )
        s.rod([x, h - 0.38, -0.88], [0, ridge, -0.88], 0.18, oak)
        s.rod([x, h - 0.38, -0.88], [x, h - 0.38, 8.6], 0.15, oak)
        s.rod([side * 3.8, h, -0.4], [0, ridge, -0.4], 0.13, oak)
        s.rod([side * 3.3, h, -0.43], [side * 1.2, h + 1.5, -0.43], 0.095, oak)
        s.box(side * 3.71, 1.8, -0.12, 0.4, 3.6, 0.38, ashlar, blocks)
        windowArch(s, side * 2.28, 0.97, -0.06, 0.65, 1.24, rng() < 0.22)
        for (let i = 0; i < 3; i++) s.box(side * 3.72, 0.24 + i * 0.44, -0.22, 0.7, 0.39, 0.41, trim)
    }
    s.box(0, (ridge + h) / 2, -0.41, 0.2, ridge - h, 0.21, oak, wood)
    for (const y of [3.51, h]) s.box(0, y, -0.4, 8.19, 0.33, 0.41, oak, wood)
    for (let y = 3.68; y < h - 2; y += 2.55) {
        s.box(0, y, -0.45, 8, 0.14, 0.29, oak, wood)
        for (const x of [-3.8, -2.55, 0, 2.55, 3.8]) s.box(x, y + 1.28, -0.43, 0.17, 2.56, 0.23, oak, wood)
        for (const side of sides) {
            s.rod([side * 3.8, y, -0.42], [side * 2.55, y + 2.54, -0.42], 0.105, oak)
            windowArch(s, side * 1.29, y + 0.33, -0.43, 0.58, 1.12, rng() < 0.26)
            for (const sign of sides)
                s.box(side * 1.29 + sign * 0.89, y + 0.96, -0.54, 0.38, 1.33, 0.16, seed % 2 ? 0x405655 : 0x894834, wood)
        }
    }
    windowArch(s, 0, 0.1, -0.12, 0.88, 1.99, false)
    s.box(0, 1.05, -0.28, 1.68, 2, 0.19, oak, wood)
    for (const side of sides) s.box(0, 1 + side * 0.61, -0.39, 1.68, 0.105, 0.05, iron)
    s.box(0, 0.1, -0.45, 2.36, 0.2, 0.9, ashlar)
    s.box(1.63, ridge - 1.42, 5, 0.95, 4, 1.13, 0x975e49, blocks)
    s.box(1.63, ridge + 0.59, 5, 1.19, 0.27, 1.36, trim)
    if (seed % 3 === 1) banner(s, -3.15, 5.6, -0.87, 1)
    if (seed % 2 === 0) {
        for (let i = 0; i < 10; i++) {
            const l = -3 + i * 0.6
            const color = i % 2 ? trim : seed % 4 ? 0x416667 : wine
            s.face(
                [
                    [l, 2.67, -2.38],
                    [l + 0.6, 2.67, -2.38],
                    [l + 0.6, 3.4, -0.54],
                    [l, 3.4, -0.54],
                ],
                color,
            )
            s.box(l + 0.3, 2.55, -2.38, 0.6, 0.26, 0.05, color)
        }
        for (const side of sides) s.rod([2.94 * side, 0, -2.32], [2.94 * side, 2.7, -2.32], 0.066, oak)
    }
}

function hall(s: Scenery) {
    s.box(0, 6, 23, 19, 12, 8, ashlar, blocks)
    for (let i = 0; i < 8; i++) s.box(0, 0.1 + i * 0.2, 16 + i * 0.43, 15 - i * 0.35, 0.2, 7 - i * 0.43, trim)
    for (const side of sides) {
        const x = side * 9.15
        s.box(x, 8.6, 20, 4.5, 17.2, 5.5, ashlar, blocks)
        for (const y of [1.1, 10.8, 14, 17.2]) s.box(x, y, 20, 5, 0.45, 6, trim)
        s.rod([x, 17.4, 20], [x, 25, 20], 3.98, slate, 0.08, 4, Finish.Tiles)
        s.rod([x, 24.5, 20], [x, 26, 20], 0.105, gold)
        windowArch(s, x, 11.55, 17.18, 0.74, 1.3, false)
        banner(s, x, 9.95, 16.98, 2.35)
        for (const u of [3.45, 6.12]) {
            const col = side * u
            s.rod([col, 1.55, 17.8], [col, 10.6, 17.8], 0.53, trim, 0.4, 12)
            for (const y of [1.7, 2.18, 10, 10.5]) s.box(col, y, 17.8, 1.35, 0.37, 1.38, ashlar)
        }
        windowArch(s, side * 4.8, 3.1, 18.86, 0.94, 4.4, false)
    }
    windowArch(s, 0, 1.6, 18.87, 2.35, 5.2, false)
    for (const side of sides) {
        s.box(side * 1.1, 4.16, 18.64, 2.12, 5, 0.29, oak, wood)
        for (const y of [2.4, 4.2, 6]) s.box(side * 1.1, y, 18.46, 2.12, 0.14, 0.09, gold)
    }
    s.box(0, 11.2, 18.7, 15, 1, 3.4, trim)
    s.face(
        [
            [-7.6, 11.7, 17],
            [7.6, 11.7, 17],
            [0, 16.2, 17],
        ],
        ashlar,
        blocks,
    )
    for (const side of sides) s.rod([7.7 * side, 11.7, 16.9], [0, 16.2, 16.9], 0.31, trim)
    banner(s, 0, 14.4, 16.76, 1.2)
}

export function square(s: Scenery) {
    s.box(0, -0.17, 0, 105, 0.34, 105, 0xc0ad99, Finish.Paving)
    for (const side of sides) {
        for (let i = -3; i <= 2; i++) {
            s.at([side * 20, 0, i * 8], (side * Math.PI) / 2, () => house(s, i + 6 + side))
            if (i < 0) s.at([side * (16 + (i + 3) * 8), 0, 29], 0, () => house(s, 12 + i + side))
        }
        for (const x of [13, 17]) s.box(side * x, 0.01, 0, 0.45, 0.02, 42, slate)
        for (const z of [-12, 11]) {
            const x = side * 11
            s.rod([x, 0, z], [x, 5.8, z], 0.085, iron)
            s.rod([x, 0, z], [x, 0.75, z], 0.48, ashlar, 0.29)
            banner(s, x, 5.6, z - 0.16, 1.32)
        }
    }
    for (const z of [-13, 10]) s.box(0, 0.014, z, 34, 0.02, 0.46, slate)
    for (let i = 0; i < 48; i++) {
        const a = (i * Math.PI) / 24
        const at = (d: number, offset: number, y: number): Point => [d * Math.sin(a + offset), y, d * Math.cos(a + offset)]
        for (const [r, w, tint] of [
            [6, 0.45, slate],
            [5.41, 0.14, slate],
            [4.9, 0.26, 0x9b6946],
        ]) {
            s.face([at(r, 0, 0.021), at(r, 0.131, 0.021), at(r + w, 0.131, 0.021), at(r + w, 0, 0.021)], tint, Finish.Paving)
        }
        if (i % 3 === 0)
            s.face([at(0, 0, 0.02), at(1.65, -0.21, 0.02), at(i % 6 ? 3 : 4.7, 0, 0.02), at(1.65, 0.21, 0.02)], slate, Finish.Paving)
    }
    for (let i = -4; i <= 4; i++) {
        s.at([i * 8, 0, 39], 0, () => house(s, i + 9))
    }
    hall(s)
}

function candles(s: Scenery, x: number, y: number, z: number) {
    s.rod([x, y, z], [x, y + 1.4, z], 0.115, gold, 0.06)
    s.rod([x - 0.38, y + 1.3, z], [x + 0.38, y + 1.3, z], 0.06, gold)
    for (const dx of [-0.36, 0, 0.36]) {
        const base = y + 1.3 + (dx === 0 ? 0.19 : 0)
        s.rod([x + dx, y + 1.27, z], [x + dx, base + 0.29, z], 0.07, trim)
        s.rod([x + dx, base + 0.29, z], [x + dx, base + 0.49, z], 0.062, 0xffeb9c, 0.002, 6, Finish.Glow)
    }
    const glow = new PointLight('candlelight', new Vector3(x, y + 1.9, z), s.scene)
    glow.diffuse = Color3.FromHexString('#ffae60')
    glow.intensity = 1.38
    glow.range = 5.7
}

export function court(s: Scenery, shell: Scenery) {
    s.box(0, -0.2, 0, 20, 0.4, 32, 0x908582, blocks)
    s.box(0, 7, 13, 20, 14, 0.7, 0x948679, blocks)
    shell.box(0, 13, 0, 20, 0.35, 32, oak, wood)
    s.box(0, 0.016, -4, 3.2, 0.03, 24, wine)
    for (let i = 0; i < 5; i++) s.box(0, 0.13 + i * 0.26, 9 + i * 0.41, 17, 0.26, 8 - i * 0.8, ashlar)
    for (const side of sides) {
        s.box(side * 1.43, 0.037, -4, 0.06, 0.02, 24, gold)
        // Keep the glazing out of the shadow pass. The piers cast the window pattern.
        shell.at([side * 9, 0, 0], (side * Math.PI) / 2, () => {
            shell.box(0, 6.5, 0.4, 32, 13, 0.75, 0x81766e, blocks)
            for (let i = -3; i < 3; i++) windowArch(shell, i * 4 + 2, 3.3, -0.08, 1.23, 5.04, true)
        })
        s.at([side * 9, 0, 0], (side * Math.PI) / 2, () => {
            s.box(0, 1.22, -0.13, 32, 2.44, 0.36, oak, wood)
            for (let i = -3; i <= 3; i++) s.box(i * 4, 6.5, 0.3, 1.57, 13, 0.34, ashlar)
            s.box(0, 11.23, 0.3, 32, 3.54, 0.34, ashlar)
        })
        for (let z = -12; z <= 12; z += 4) {
            const x = side * 6.92
            s.rod([x, 0, z], [x, 8.3, z], 0.54, ashlar, 0.44, 12, blocks)
            for (const y of [0.23, 0.7, 7.54, 8.11]) {
                s.box(x, y, z, 1.38, 0.37, 1.38, trim)
                s.box(x, y + 0.21, z, 1.44, 0.06, 1.44, gold)
            }
            s.rod([x, 8.19, z], [0, 12.76, z], 0.34, oak)
            s.rod([x, 8.19, z], [side * 3.7, 11.68, z], 0.16, trim)
            s.box(side * 4.5, 12.47, z, 9, 0.43, 0.48, oak)
            if (z % 8 === 0) banner(s, x, 7.45, z - 0.67, 1.32)
        }
        for (let z = -9; z < 1; z += 1.75) {
            const x = side * 4
            s.box(x, 0.6, z, 3.7, 0.18, 0.81, oak, wood)
            s.box(x, 1, z - 0.38, 3.7, 0.85, 0.16, oak, wood)
            s.box(x, 1.44, z - 0.38, 3.85, 0.1, 0.23, 0xba814a)
            for (const u of sides) s.box(x + u * 1.65, 0.38, z, 0.18, 0.76, 0.8, oak)
        }
        banner(s, side * 4.5, 10.7, 12.25, 2.66)
        windowArch(s, side * 2.12, 4.7, 12.53, 0.81, 4.2, true)
        candles(s, side * 4.53, 1.3, 7.5)
        candles(s, side * 2.35, 0, 1.65)
    }
    // Prisoner's rail and the raised bench.
    for (let i = -6; i <= 6; i++) s.rod([i * 0.27, 0, 1.6], [i * 0.27, 1.03, 1.6], 0.057, oak)
    s.box(0, 1.05, 1.6, 3.58, 0.17, 0.27, oak, wood)
    s.box(0, 2.11, 9.3, 8.1, 1.62, 1.54, oak, wood)
    for (const y of [1.48, 2.75, 2.98]) s.box(0, y, 9.3, 8.33, 0.12, 1.81, y === 2.75 ? gold : dark)
    for (let i = -3; i <= 3; i++) s.box(i * 1.09, 2.12, 8.48, 0.93, 1.02, 0.16, 0x80462e, wood)
    for (const x of [-2.5, 0, 2.5]) {
        const h = x === 0 ? 3.9 : 3.18
        s.box(x, 1.3 + h / 2, 10.8, 1.54, h, 0.32, oak, wood)
        s.box(x, 1.12 + h / 2, 10.6, 1.25, h, 0.25, wine)
        for (const side of sides) s.rod([x + side * 0.74, 1.3, 10.57], [x + side * 0.74, 1.65 + h, 10.57], 0.075, gold)
    }
    banner(s, 0, 10.78, 12, 1.84)
    // Suspended scales above the judge.
    for (const side of sides) s.rod([0, 8.46, 10.14], [side * 0.75, 12.7, 10.14], 0.032, gold)
    s.rod([0, 5.42, 10.14], [0, 8.46, 10.14], 0.09, gold)
    s.rod([-1.85, 7.67, 10.14], [1.85, 7.67, 10.14], 0.085, gold)
    for (const side of sides) {
        const x = 1.54 * side
        for (const u of sides) s.rod([x, 7.68, 10.14], [x + 0.56 * u, 6.51, 10.14], 0.025, gold)
        s.rod([x, 6.24, 10.14], [x, 6.54, 10.14], 0.19, gold, 0.6, 12)
    }
}
