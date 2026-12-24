import {Matrix, Vector2, Vector3} from '@babylonjs/core'
import {COMPACT_RUIN_SCALE, intersectsCompactRuinWall, isCompactRuinWall, Ruin, ruinFinish, type RuinFinish, type RuinId} from '@game/world/statics/ruins'
import {MyPlayer} from '@/data/myPlayer'
import {Settings} from '@/settings/settings'
import {FenceMasonry, FragmentBatch, KeeperBatch, MasonryBatch, SentinelBatch} from '../../masonryBatch'
import {createStaticVariationSequence, placeStaticPart} from '../staticVariation'
import {BaseStaticObject} from './baseStaticObject'
import type {CemeteryFacing} from './cemeteryObjects'

export type RuinMetadata = RuinFinish & {facing?: CemeteryFacing}
// The atlas has eight columns. The packed high bits select the stone tone,
// optional growth (+4) or the dark recess at the end of the crypt stairs.
const recess = 8
const figureBatch = (id: RuinId | 'crypt') => id === Ruin.sentinel ? SentinelBatch
    : id === Ruin.keeper ? KeeperBatch : id === Ruin.fragment ? FragmentBatch : undefined
type Part = {matrix: Matrix, seed: number, wear: number, cap: boolean, chipped: boolean, finish: number, batch: typeof MasonryBatch}

// Cache the stones in object space. Only the terrain contact and translation
// need refreshing when a tile changes or the object moves in the GM editor.
export class RuinMasonry {
    private readonly parts: Part[] = []

    constructor(id: RuinId | 'crypt', origin: Vector3, data: RuinMetadata, detailed = Settings.isDetalLevelHigh()) {
        const random = createStaticVariationSequence(MyPlayer.worldId, origin, id === 'crypt' ? 281 : id)
        const jitter = (n: number) => n * (random() * 2 - 1)
        const pi = Math.PI
        const turn = data.facing === '+X' ? pi / 2 : data.facing === '-X' ? -pi / 2 : data.facing === '-Z' ? pi : 0
        // Keep connected walls and the two-tile entrance on their original grid.
        // Freestanding carvings scale uniformly with their plinths.
        const height = data.compactRuin ? COMPACT_RUIN_SCALE : 1
        const freestanding = id === Ruin.column || id === Ruin.stump || id === Ruin.arch || !!figureBatch(id)
        const span = freestanding ? height : 1
        const depth = isCompactRuinWall(id, data) ? COMPACT_RUIN_SCALE : span
        let frame = Matrix.Scaling(span, height, depth).multiply(Matrix.RotationY(turn + (id === 'crypt' ? pi : 0)))
        // The masonry mesh offset is in world units, outside the local scale.
        frame.setTranslationFromFloats(0, .5, 0)
        const body = data.stoneTone === 'limestone' ? 2 : data.stoneTone === 'basalt' ? 3 : 1
        const trim = data.compactRuin ? (body === 1 ? 3 : 1) : (body === 2 ? 1 : 2)
        const block = (x: number, y: number, z: number, w: number, h: number, d: number,
            yaw = 0, roll = 0, tone = body, wear = .12, cap = false, pitch = 0, chipped = false) => {
            const matrix = Matrix.Scaling(w, h, d).multiply(Matrix.RotationYawPitchRoll(yaw, pitch, roll))
                .setTranslationFromFloats(x, y, z).multiply(frame)
            // Thin trim can use the shader bevel. Broken crowns need the extra corners.
            const smallCourse = detailed && (id === Ruin.wall || id === Ruin.window) && h < .36
            const batch = !cap && !chipped && (smallCourse || Math.min(w, h, d) <= .25) ? FenceMasonry : MasonryBatch
            this.parts.push({matrix, seed: random(), wear, cap, chipped, batch, finish: tone + (data.overgrown && tone !== recess ? 4 : 0)})
        }
        // Alternating headers and stretchers with broken ends.
        const course = (left: number, right: number, row: number, depth: number, broken = false, z = 0, rise = .46) => {
            const fine = detailed && id !== 'crypt'
            for (let x = left; x < right - .05;) {
                const span = row % 2 && x === left ? (fine ? .38 : .52) : fine ? .73 + jitter(.24) : 1.03 + jitter(.2)
                const width = right - x < span + (fine ? .31 : .43) ? right - x : span
                const chipped = fine && random() < .28
                block(x + width / 2, (row + .5) * rise - .04, z + jitter(fine ? .052 : .035),
                    width - .016, rise + .007, depth + jitter(.055), jitter(.035), jitter(.022),
                    body, broken ? .44 : chipped ? .26 : .15, broken, 0, chipped)
                x += width
            }
        }
        const pillar = (x: number, z: number, top: number, broken = false) => {
            block(x, .12, z, 1.08, .44, 1.08)
            block(x, .42, z, .94, .18, .94, 0, 0, trim)
            const rings = Math.round((top - .48) / (detailed ? .40 : .54))
            const rise = (top - .48) / rings
            for (let i = 0; i < rings; i++) {
                const cracked = broken && i === rings - 1
                const w = .71 - i * (detailed ? .012 : .017)
                const band = detailed && !broken && (i === 1 || i === rings - 2)
                const width = band ? w + .057 : w
                block(x + jitter(.017), .48 + rise * (i + .5), z, width, rise + .01, width, jitter(.074), 0,
                    band ? trim : body, cracked ? .66 : .11, cracked, 0, detailed && i % 3 === 0)
            }
            if (broken) return
            for (const [lift, width, height] of [[-.19, .76, .10], [.03, .86, .15], [.19, 1.08, .21]]) {
                block(x, top + lift, z, width, height, width, 0, 0, lift === .03 ? body : trim, .075)
            }
        }
        // Voussoirs laid tangent to the arch. A recessed second course forms the reveal.
        const arc = (cx: number, cy: number, z: number, radius: number, thickness: number, depth: number,
            start: number, end: number, count: number, accent = false) => {
            const step = (end - start) / count
            for (let i = 0; i < count; i++) {
                const a = start + (i + .5) * step
                const key = i === Math.floor(count / 2) && count % 2 === 1
                block(cx + radius * Math.cos(a), cy + radius * Math.sin(a), z,
                    2 * (radius + thickness * .41) * Math.tan(step / 2), thickness * (key ? 1.36 : 1), depth + (key ? .14 : 0),
                    0, a - pi / 2, key || accent ? trim : body, .065)
            }
        }
        switch (id) {
            case Ruin.wall: {
                const height = 4 + Math.floor(random() * 3)
                const rows = detailed ? height + 2 : height
                for (let r = 0; r < rows; r++) course(-2 + Math.max(0, r - 3) * .16,
                    2 - (r / (rows - 1)) ** 2 * 2.88, r, .82, r >= rows - 2, 0, height * .46 / rows)
                break
            }
            case Ruin.window:
                for (let i = 0; i < (detailed ? 4 : 3); i++) course(-2, 2, i, .88, false, 0, detailed ? .345 : .46)
                block(0, 1.39, 0, 2.38, .18, 1.07, 0, 0, trim)
                for (const s of [-1, 1]) {
                    for (let i = 3; i < 9; i++) {
                        const edge = 2 - Math.max(0, i - (s > 0 ? 5 : 6)) * .22
                        course(s < 0 ? -edge : .86, s < 0 ? -.86 : edge, i, .83, i === 8)
                    }
                    block(s * .82, 2.40, .41, .19, 1.94, .26, 0, 0, trim)
                    block(s * .84, 3.33, 0, .52, .18, 1.09, 0, 0, trim)
                }
                block(0, 2.49, 0, .19, 2.14, .42, 0, 0, trim)
                for (const s of [-1, 1]) arc(.40 * s, 3.49, 0, .4, .18, .43, 0, pi, 7, true)
                arc(0, 3.43, 0, 1.04, .46, .91, 0, pi, 11)
                arc(0, 3.43, .5, 1.04, .14, .15, 0, pi, 13, true)
                break
            case Ruin.tower: {
                const count = detailed ? 18 : 15, step = 2 * pi / count
                const rise = detailed ? .395 : .48
                const phase = jitter(.6)
                for (let row = 0; row < (detailed ? 17 : 14); row++) {
                    // Batter the lower courses inward from the original five-tile footing.
                    const taper = data.compactRuin ? Math.max(.74, 1 - row * rise * .16) : 1
                    for (let i = 0; i < count; i++) {
                        const a = step * (i + (row % 2) * .5)
                        const crest = (9 + 4 * Math.sin(a + phase) + jitter(.84)) * .48 / rise
                        if (row > crest) continue
                        // Narrow arrow loops widen into the broken crown.
                        if (row * rise >= 1.92 && row * rise < 3.84 && i % (count / 3) === 1) continue
                        const band = row === 2 || row === (detailed ? 11 : 9)
                        const r = (1.98 + (detailed ? jitter(.043) : 0)) * taper
                        const chipped = detailed && random() < .18
                        block(Math.sin(a) * r, (row + .5) * rise - .07, Math.cos(a) * r,
                            (detailed ? .747 + jitter(.025) : .88) * taper, rise + .01, (band ? 1.12 : .86) * taper,
                            a, jitter(.023), band ? trim : body, row + 1 > crest ? .47 : chipped ? .23 : .12, row + 1 > crest, 0, chipped)
                    }
                }
                for (let i = 0; i < 14; i++) block(jitter(1.05), random() * .62, jitter(1.05), .94, .75, .81, jitter(pi), jitter(.56), body, .54, true)
                break
            }
            case Ruin.sentinel:
            case Ruin.keeper:
            case Ruin.fragment: {
                const broken = id === Ruin.fragment
                const lift = broken ? .28 : .54
                // Two prefabs per statue keep the plinth and carving together during GM moves.
                block(0, .08, 0, 1.12, .34, 1.12, 0, 0, body, .11)
                if (!broken) block(0, .36, 0, .94, .27, .94, 0, 0, trim, .04)
                block(0, lift - .05, 0, 1.08, .11, 1.08, 0, 0, body, broken ? .34 : .05, true)
                const matrix = Matrix.Translation(0, lift, 0).multiply(frame)
                this.parts.push({matrix, seed: random(), wear: 0, cap: false, chipped: false,
                    batch: figureBatch(id)!, finish: body + (data.overgrown ? 4 : 0)})
                break
            }
            case Ruin.column: pillar(0, 0, 3.47); break
            case Ruin.stump: pillar(0, 0, 1.43 + jitter(.37), true); break
            case Ruin.arch:
                pillar(0, 0, 3.02)
                arc(-1.23, 3.31, 0, 1.23, .57, .72, 0, 1.13, 5)
                break
            case Ruin.fallen:
                for (let i = 0; i < 5; i++) block((i - 2) * .55, .29 + jitter(.05), jitter(.09), .55, .68, .67,
                    jitter(.13), jitter(.17), body, .23, false, .31 + i * .064)
                block(1.29, .34, .07, .29, .88, .88, -.08, .15, trim, .19, false, .62)
                break
            case Ruin.rubble:
                for (let i = 0; i < 15; i++) {
                    const size = .15 + random() * .44
                    block(jitter(.81), .018, jitter(.8), size, size * .53, size * .69, jitter(pi), jitter(.54), i % 4 ? body : trim, .52, true, jitter(.35))
                }
                break
            case Ruin.altar:
                block(0, .084, 0, 2.94, .29, 1.08)
                for (const s of [-1, 1]) {
                    block(s * .94, .59, 0, .48, .76, .73)
                    block(s * .94, .32, 0, .67, .23, .90, 0, 0, trim)
                    block(s * .94, .93, 0, .71, .18, .9, 0, 0, trim)
                }
                block(0, 1.12, 0, 3, .27, 1.18, 0, 0, body, .09, true)
                for (let i = -3; i <= 3; i++) block(i * .39, 1.12, .60, .115, .115, .06, 0, pi / 4, trim, .04)
                break
            case Ruin.buttress:
                for (let i = 0; i < 7; i++) {
                    const step = Math.floor(i / 2)
                    block(0, .18 + i * .46, -.18 * step, .87, .474, 1.95 - step * .36, 0, 0, i === 6 ? trim : body, .16, i === 6)
                }
                break
            case 'crypt': {
                // Narrow the arch, jambs and sealed backing together, keeping the full stair run.
                const stairFrame = frame
                const ridge = data.compactRuin ? .78 : 1
                const slopeDepth = data.compactRuin ? .85 : 1
                if (data.compactRuin) frame = Matrix.Scaling(1, 1, .78).multiply(stairFrame)
                for (const side of [-1, 1]) {
                    const x = side * 1.52
                    for (let i = 0; i < 6; i++) block(x, i * .51 + .06, 0, .99, .52, 1.82)
                    pillar(x, .68, 2.24)
                    block(x, 2.96, 0, 1.13, .22, 1.98, 0, 0, trim)
                    block(x, 3.37, .11, .73, .68, 1.27, 0, 0, body, .31, true)
                }
                arc(0, 2.06, 0, 1.38, .74, 1.74, 0, pi, 13)
                arc(0, 2.06, .96, 1.17, .23, .23, 0, pi, 15, true)
                arc(0, 2.06, .92, 1.71, .16, .17, 0, pi, 17, true)
                // Broken pediment with a lozenge inset above the keystone.
                for (const s of [-1, 1]) {
                    block(s * .96, 3.89, .02, 2.28, .27, 1.74 * slopeDepth, 0, -s * .44, trim, .09)
                    block(s * .79, 3.69, 0, .8, .42, 1.56 * slopeDepth, 0, -s * .47)
                }
                block(0, 4.24, 0, .86 * ridge, .86 * ridge, 1.97 * ridge, 0, pi / 4, body, .06)
                block(0, 4.24, 1.02 * ridge, .52 * ridge, .52 * ridge, .12 * ridge, 0, pi / 4, trim, .03)
                block(0, 4.24, 1.10 * ridge, .29 * ridge, .29 * ridge, .09 * ridge, 0, pi / 4, 3, .03)
                for (const s of [-1, 1]) {
                    // Paired recessed diamonds repeat the altar motif on the door jambs.
                    for (const y of [.86, 1.35, 1.84]) {
                        block(1.52 * s, y, 1.048, .25, .25, .081, 0, pi / 4, trim, .04)
                        block(1.52 * s, y, 1.10, .125, .125, .04, 0, pi / 4, 3, .04)
                    }
                }
                // Keep the glow inside the arch. A solid backing seals the joints
                // in the exterior courses, including below the lowered stair tiles.
                block(0, 1.14, -.51, 2.16, 4.49, .1, 0, 0, recess, 0)
                block(0, 1.14, -.65, 2.29, 4.66, .23, 0, 0, body, 0)
                for (let row = -2; row < 7; row++) course(-1.11, 1.11, row, .34, false, -.85)
                block(0, 3.28, -.85, 2.28, .34, .42, 0, 0, trim)
                block(0, 2.48, -1.08, .68, .68, .14, 0, pi / 4, trim, .04)
                block(0, 2.48, -1.16, .43, .43, .10, 0, pi / 4, body, .04)
                frame = stairFrame
                for (const side of [-1, 1]) {
                    block(side * .96, -.24, .26, .22, 1.25, 1.54, 0, 0, body, .035, false, -.56)
                }
                for (let i = 0; i < 7; i++) {
                    const y = .155 - i * .105, z = 1.03 - i * .23
                    block(0, y, z, 1.88, .21, .25, 0, 0, 3, .02)
                    block(0, y + .11, z + .065, 1.82, .044, .116, 0, 0, i < 5 ? trim : 1, .01)
                }
                break
            }
        }
    }

    render(origin: Vector3, anchor: Vector3) {
        for (const {matrix, seed, wear, cap, chipped, finish, batch} of this.parts) {
            // Chipped edges below a course stay sheltered from top snow and puddles.
            batch.add(placeStaticPart(matrix, origin), anchor, seed, finish % 4 === 2, wear, cap, cap || chipped, undefined, finish)
        }
    }
}

export class RuinObject extends BaseStaticObject {
    private readonly stones: RuinMasonry

    constructor(id: RuinId, position: Vector3, metadata?: RuinMetadata) {
        super(id, position, 0, Vector2.Zero(), MasonryBatch.prefab)
        this.status = {facing: metadata?.facing ?? '+Z', ...ruinFinish(metadata)}
        this.renderPosition.set(position.x + (this.getSizeX() - 1) / 2, position.y, position.z + (this.getSizeZ() - 1) / 2)
        this.stones = new RuinMasonry(id, position, this.status)
        this.secondaryPrefab = (figureBatch(id) ?? FenceMasonry).prefab ?? undefined
    }

    render() {this.stones.render(this.renderPosition, this.position)}

    override isObjectInCollision(x: number, z: number, size: number) {
        if (!isCompactRuinWall(this.type, this.status)) return super.isObjectInCollision(x, z, size)
        return intersectsCompactRuinWall(x - this.position.x, z - this.position.z, this.getSizeX(), this.getSizeZ(),
            this.getCollisionTolerance(), size / 2)
    }

    getContactShadowSize() {
        const x = this.getSizeX(), z = this.getSizeZ()
        const depth = isCompactRuinWall(this.type, this.status) ? COMPACT_RUIN_SCALE : 1
        return {width: (x === 1 ? depth : x) * .83, depth: (z === 1 ? depth : z) * .83}
    }
}
