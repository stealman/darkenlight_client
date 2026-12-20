import { Vector3, type BoundingBox, type Matrix, type ParticleSystem, type Scene } from '@babylonjs/core'
import type { WeaponAuraKind } from '@/data/items/weaponEffect'
import { LightningRibbons, lightningTransverseAxes } from './lightningRibbons'
import { createElementalLayer } from './elementalWeaponParticles'

const TAU = Math.PI * 2
const joined = { joinStart: true, joinEnd: true }

// Fine strokes drop below one pixel between the equipment close-up and gameplay.
// Cap the compensation so distant characters still recede with the scenery.
export function auraDistanceFactor(scene: Scene, point: Vector3) {
    const camera = scene.activeCamera
    if (!camera) return 0
    return Math.max(0, Math.min(1, (Vector3.Distance(camera.globalPosition, point) - 4) / 16))
}

const palette = {
    piercing: ['ff370e', 'ffb65c'],
    precision: ['ffa32b', 'fff9c4'],
    defense: ['268aff', 'aefaff'],
    perfectHitDamage: ['ff7408', 'ffe676'],
    flanking: ['601ac6', 'c389ff'],
    highGround: ['e78c24', 'fff2b7'],
    lifeDrain: ['a50022', 'ff254c'],
    poisonOnHit: ['55b310', 'd4ff33'],
    bleeding: ['b0000b', 'ff3923'],
    clumsiness: ['8728dd', 'f899ff'],
    healingPower: ['1ccd85', 'ffffa0'],
    manaDrain: ['8820fa', '46caff'],
    magicPenetration: ['ad22f6', 'ffc4ff'],
    interferenceReduction: ['735cff', 'd7edff'],
} satisfies Record<WeaponAuraKind, string[]>

function tint(hex: string) {
    return (
        'vec3(' +
        hex
            .match(/../g)!
            .map((pair) => (parseInt(pair, 16) / 255).toFixed(3))
            .join(',') +
        ')'
    )
}

export function enchantRibbons(scene: Scene, kind: WeaponAuraKind, capacity: number) {
    const [rim, hot] = palette[kind]
    return new LightningRibbons(
        scene,
        'weaponAura-' + kind,
        capacity,
        `
        precision mediump float;
        varying float across;
        varying float along;
        varying float brightness;
        varying vec2 style;
        void main() {
            float d = abs(across);
            float cap = mix(sin(3.141593 * along), 1.0, style.x);
            float core = exp(-36.0 * d * d);
            float bloom = max(0.0, 1.0 - d);
            vec3 tint = mix(${tint(rim)}, ${tint(hot)}, core * .93);
            gl_FragColor = vec4(tint, brightness * cap * (.6 * core + .6 * bloom * bloom));
        }`,
    )
}

// One ribbon batch per active effect. Coordinates follow the same authored
// bounds as the elemental layers, including the rotated polearm heads.
export class WeaponAura {
    private readonly lines: LightningRibbons
    private readonly base = Vector3.Zero()
    private readonly tip = Vector3.Zero()
    private readonly side = Vector3.Zero()
    private readonly face = Vector3.Zero()
    private readonly axis = Vector3.Zero()
    private readonly a = Vector3.Zero()
    private readonly b = Vector3.Zero()
    private readonly phase = Math.random() * 5
    private readonly history = Array.from({ length: 6 }, () => ({ time: -Infinity, base: Vector3.Zero(), tip: Vector3.Zero() }))
    private readonly poison?: ParticleSystem[]
    private parryTime = -Infinity
    private next = 0
    private scale = 1
    private intensity = 1
    private depth = 0.04

    constructor(
        private readonly scene: Scene,
        readonly kind: WeaponAuraKind,
        private readonly projectile = false,
    ) {
        this.lines = enchantRibbons(scene, kind, projectile ? 16 : 64)
        if (kind === 'poisonOnHit') {
            this.poison = (['venom', 'mist'] as const).map((style) => {
                const drops = style === 'venom'
                const layer = createElementalLayer(scene, 'weaponPoison-' + style, style, this.base, 32)
                layer.minLifeTime = 0.23
                layer.maxLifeTime = 0.43
                layer.startPositionFunction = (_, pos) =>
                    this.point(pos, 0.15 + Math.random() * 0.84, (Math.random() - 0.5) * 0.09, Math.random() < 0.5 ? this.depth : -this.depth)
                layer.startDirectionFunction = (_, v) => v.set((Math.random() - 0.5) * 0.22, drops ? -0.08 : 0.27, (Math.random() - 0.5) * 0.22)
                layer.emitRate = 0
                layer.start()
                return layer
            })
        }
    }

    private point(out: Vector3, along: number, x: number, z: number) {
        const { side, face } = this
        Vector3.LerpToRef(this.base, this.tip, along, out)
        out.addInPlaceFromFloats(side.x * x + face.x * z, side.y * x + face.y * z, side.z * x + face.z * z)
    }

    private stroke(y: number, x: number, z: number, end: number, dx: number, dz: number, width: number, light: number, continuous = false) {
        this.point(this.a, y, x, z)
        this.point(this.b, end, dx, dz)
        this.lines.segment(this.a, this.b, width * this.scale, light * this.intensity, continuous ? joined : undefined)
    }

    private star(y: number, x: number, z: number, size: number, light: number) {
        const h = size / Math.max(0.25, Vector3.Distance(this.base, this.tip))
        this.stroke(y - h, x, z, y + h, x, z, size * 0.37, light)
        this.stroke(y, x - size, z, y, x + size, z, size * 0.25, light)
        this.stroke(y, x, z - size, y, x, z + size, size * 0.25, light)
    }

    private ring(y: number, r: number, tilt: number, spin: number, steps: number, light: number) {
        for (let i = 0; i < steps; i++) {
            const a = spin + (i * TAU) / steps,
                b = a + TAU / steps
            this.stroke(
                y + tilt * Math.cos(a),
                r * Math.cos(a),
                r * Math.sin(a),
                y + tilt * Math.cos(b),
                r * Math.cos(b),
                r * Math.sin(b),
                0.018,
                light * (0.74 + 0.26 * Math.sin(a + spin)),
                true,
            )
        }
    }

    onParry() {
        if (this.kind === 'defense') this.parryTime = Date.now()
    }

    update(base: Vector3, tip: Vector3, time: number, power: number, charge: number, bounds?: BoundingBox, world?: Matrix) {
        this.lines.clear()
        if (bounds && world) {
            const { center, minimum, maximum, extendSize } = bounds
            Vector3.TransformCoordinatesFromFloatsToRef(center.x, minimum.y, center.z, world, this.base)
            Vector3.TransformCoordinatesFromFloatsToRef(center.x, maximum.y, center.z, world, this.tip)
            Vector3.TransformNormalFromFloatsToRef(1, 0, 0, world, this.side).normalize()
            Vector3.TransformNormalFromFloatsToRef(0, 0, extendSize.z, world, this.face)
            this.depth = this.face.length() + 0.009
            this.face.normalize()
        } else {
            this.base.copyFrom(base)
            this.tip.copyFrom(tip)
            tip.subtractToRef(base, this.axis).normalize()
            lightningTransverseAxes(this.axis, this.side, this.face)
            this.depth = 0.024
        }
        const distance = auraDistanceFactor(this.scene, this.tip)
        const spread = 1.06 + 0.26 * distance
        this.side.scaleInPlace(spread)
        this.face.scaleInPlace(spread)
        this.scale = (0.72 + 0.28 * power) * (this.projectile ? 0.78 : 1) * (1.12 + 0.88 * distance)
        this.intensity = power * (0.48 + 0.53 * charge) * (1 + 0.36 * distance)
        const t = (time % 600000) / 1000 + this.phase
        const d = this.depth
        if (this.poison) {
            const [drops, mist] = this.poison
            drops.minSize = 0.07 * spread
            drops.maxSize = 0.16 * spread
            mist.minSize = 0.17 * spread
            mist.maxSize = 0.34 * spread
            drops.emitRate = mist.emitRate = (9 + 31 * charge) * power
        }
        if (this.projectile) {
            this.stroke(0.14, 0, 0, 1.1, 0, 0, 0.083, 0.83)
            this.star(0.98, 0, 0, 0.093, 0.83)
        } else {
            this.draw(t, d, charge)
        }
        if (time - this.parryTime < 320) {
            const age = (time - this.parryTime) / 320
            this.ring(0.55, 0.13 + 0.25 * Math.sqrt(age), 0.28, age * 1.8, 12, 2.5 * (1 - age))
        }
        this.trail(time, charge)
        this.lines.upload()
    }

    private draw(t: number, d: number, charge: number) {
        const wave = 0.5 + 0.5 * Math.sin(t * 3)
        switch (this.kind) {
            case 'piercing':
                for (let s = -1; s <= 1; s += 2) {
                    for (let i = 0; i < 9; i++) {
                        const x = 0.039 * Math.sin(i * 4.1 + s)
                        const y = 0.09 + i * 0.1
                        const glow = 0.45 + 0.45 * Math.cos(9 * y - 6 * t)
                        this.stroke(y, x, d * s, y + 0.1, 0.039 * Math.sin((i + 1) * 4.1 + s), d * s, 0.035, 0.25 + glow, true)
                        if (i % 3 === 1) this.stroke(y, x, d * s, y + 0.11, x * 2, d * s, 0.023, 0.7)
                    }
                }
                this.star(0.99, 0, 0, 0.07 + 0.12 * charge, 0.48 + charge)
                break
            case 'precision': {
                const y = 0.1 + 0.89 * Math.max(charge, 0.5 - 0.5 * Math.cos(t * 2.8))
                for (let s = -1; s <= 1; s += 2) {
                    this.stroke(0.04, 0.035 * s, d * s, 1, 0, d * s, 0.039, 0.64)
                    this.star(y, 0.035 * s * (1 - y), d * s, 0.128 + 0.055 * charge, 1)
                }
                break
            }
            case 'defense':
                for (let i = 0; i < 3; i++) {
                    const a = t * 1.3 + (i * TAU) / 3
                    const x = 0.14 * Math.cos(a),
                        z = 0.14 * Math.sin(a)
                    const y = 0.52 + 0.16 * Math.sin(a + t)
                    for (let s = -1; s <= 1; s += 2) {
                        const u = x - z * 0.5 * s,
                            v = z + x * 0.5 * s
                        this.stroke(y + 0.21, x, z, y + 0.15, u, v, 0.023, 0.82, true)
                        this.stroke(y + 0.15, u, v, y - 0.05, u, v, 0.023, 0.68, true)
                        this.stroke(y - 0.05, u, v, y - 0.23, x, z, 0.025, 0.78, true)
                    }
                    this.stroke(y - 0.25, x, z, y + 0.23, x, z, 0.11, 0.31)
                }
                break
            case 'perfectHitDamage':
                for (let i = 0; i < 10; i++) {
                    const age = (t * 0.7 + i * 0.37) % 1,
                        angle = i * 2.4 + t
                    const r = 0.24 * (1 - age) + d
                    const y = 0.16 + 0.76 * ((i * 0.71) % 1)
                    this.star(y, r * Math.cos(angle), r * Math.sin(angle), 0.058, Math.sin(age * Math.PI))
                }
                this.star(0.78, 0, 0, 0.14 + wave * 0.08, 0.68 + wave * 0.5)
                break
            case 'flanking':
            case 'clumsiness':
                for (let i = 0; i < 3; i++) {
                    const ghost = this.kind === 'flanking'
                    const a = t * 2 + i * 2.1
                    const x = (ghost ? 0.09 : 0.145) * Math.sin(ghost ? a : Math.floor(a * 4) * 2.7)
                    const z = (d + 0.05) * Math.cos(a)
                    const y = ghost ? 0.02 : 0.31 * i
                    if (ghost) {
                        this.stroke(y, x, z, y + 0.98, x * 0.54, z * 1.25, 0.102, 0.51)
                    } else {
                        this.stroke(y, x, z, y + 0.32, x * 0.54, z * 1.25, 0.081, 0.88)
                        this.stroke(y + 0.32, x * 0.54, z * 1.25, y + 0.32, -x, z, 0.035, 0.96)
                        this.stroke(y + 0.06, -x, -z, y + 0.25, -x, -z, 0.046, 0.54)
                    }
                }
                break
            case 'lifeDrain':
            case 'poisonOnHit':
            case 'bleeding':
                for (let s = -1; s <= 1; s += 2) {
                    if (this.kind === 'bleeding') {
                        for (let i = 0; i < 7; i++) {
                            const y = 0.16 + i * 0.12
                            this.stroke(y, 0.052 * s, d * s, y + 0.14, 0.03 * s, d * s, 0.032, 0.8, true)
                            this.stroke(y, 0.052 * s, d * s, y - 0.055, 0.114 * s, d * s, 0.033, 0.88)
                        }
                    } else {
                        const drain = this.kind === 'lifeDrain'
                        const pulse = drain ? Math.pow(Math.max(0, Math.cos(t * 6)), 5) : wave
                        this.stroke(0.01, 0, d * s, 1, 0, d * s, 0.074, 0.26 + 0.43 * pulse)
                        for (let i = 0; i < 5; i++) {
                            const y = 1 - ((t * (drain ? 0.63 : 0.17) + i * 0.2) % 1)
                            const x = 0.064 * Math.sin(10 * y + s * t)
                            this.stroke(y, x, d * s, y - 0.15, x * 0.38, d * s, drain ? 0.065 : 0.032, 0.91)
                        }
                    }
                }
                break
            case 'highGround':
                for (let s = -1; s <= 1; s += 2) {
                    const span = 0.23 + 0.22 * charge
                    for (let i = 0; i < 6; i++) {
                        const f = i / 6
                        this.stroke(0.54 + 0.47 * f, span * f * s, 0, 0.24 + 0.83 * f, span * (f + 0.38) * s, 0.04 * s, 0.043, 0.88 - f * 0.36)
                    }
                    this.stroke(0.5, 0, 0, 1.14, span * 1.26 * s, 0.03 * s, 0.048, 0.8)
                }
                break
            case 'healingPower':
                for (let i = 0; i < 6; i++) {
                    const a = (i * TAU) / 6 + t * 0.6
                    const r = 0.12 + 0.065 * wave + 0.08 * charge
                    for (let s = -1; s <= 1; s += 2) {
                        const x = r * Math.cos(a + s * 0.29),
                            z = r * Math.sin(a + s * 0.29)
                        this.stroke(0.4, 0, 0, 0.76, x, z, 0.04, 0.57, true)
                        this.stroke(0.76, x, z, 1.08, r * 0.69 * Math.cos(a), r * 0.69 * Math.sin(a), 0.039, 0.72, true)
                    }
                    this.star(1 + ((t * 0.53 + i * 0.38) % 1) * 0.52, r * Math.cos(a), r * Math.sin(a), 0.046, 0.67)
                }
                this.star(0.9, 0, 0, 0.16, 0.9)
                break
            case 'manaDrain':
                for (let i = 0; i < 3; i++) {
                    for (let j = 0; j < 12; j++) {
                        const f = j / 12,
                            a = t * 3 + (i * TAU) / 3 - 4 * f,
                            r = 0.23 - 0.16 * f
                        this.stroke(
                            0.98 - 0.44 * f,
                            r * Math.cos(a),
                            r * Math.sin(a),
                            0.98 - 0.44 * (f + 1 / 12),
                            (r - 0.16 / 12) * Math.cos(a - 4 / 12),
                            (r - 0.16 / 12) * Math.sin(a - 4 / 12),
                            0.043,
                            0.18 + 0.78 * f,
                            true,
                        )
                    }
                }
                this.star(0.58, 0, 0, 0.17, 0.97)
                break
            case 'magicPenetration':
                for (let i = 0; i < 5; i++) {
                    const a = t * 1.7 + (i * TAU) / 5,
                        r = 0.18 - 0.07 * charge
                    const x = r * Math.cos(a),
                        z = r * Math.sin(a),
                        y = 0.55 + 0.15 * Math.sin(3 * t + i) + 0.36 * charge
                    this.stroke(y - 0.16, x, z, y + 0.27, x * 0.78, z * 0.78, 0.065, 0.97)
                    for (let s = -1; s <= 1; s += 2) {
                        const u = x - z * 0.2 * s,
                            v = z + x * 0.2 * s
                        this.stroke(y - 0.16, x, z, y, u, v, 0.018, 0.72, true)
                        this.stroke(y, u, v, y + 0.27, x * 0.78, z * 0.78, 0.019, 0.78, true)
                    }
                }
                break
            case 'interferenceReduction':
                this.ring(0.67, 0.2, 0.33 * (1 - charge), t, 20, 0.81)
                this.ring(0.67, 0.165, -0.33 * (1 - charge), -t, 20, 0.95)
                this.ring(0.67, 0.135, 0, t * 0.5, 6, 0.84)
                break
        }
    }

    private trail(time: number, charge: number) {
        const samples = this.history
        const ghost = this.kind === 'flanking'
        const cuts = this.kind === 'bleeding' && !this.projectile ? 3 : 1
        for (let j = 0; j < cuts; j++) {
            Vector3.LerpToRef(this.base, this.tip, 1 - j * 0.16, this.a)
            for (let i = 1; i <= samples.length && charge > 0.2; i++) {
                const old = samples[(this.next + samples.length - i) % samples.length]
                const age = (time - old.time) / (ghost ? 165 : 116)
                if (age >= 1) break
                Vector3.LerpToRef(old.base, old.tip, 1 - j * 0.16, this.b)
                if (Vector3.DistanceSquared(this.a, this.b) > 2.25) break
                const light = (1 - age) * this.intensity * charge
                if (ghost && !this.projectile) this.lines.segment(old.base, old.tip, 0.09 * this.scale, 0.64 * light)
                this.lines.segment(this.a, this.b, (this.kind === 'precision' ? 0.025 : 0.049) * this.scale, 0.82 * light, joined)
                this.a.copyFrom(this.b)
            }
        }
        if (time - samples[(this.next + samples.length - 1) % samples.length].time >= 17) {
            const sample = samples[this.next]
            sample.time = time
            sample.base.copyFrom(this.base)
            sample.tip.copyFrom(this.tip)
            this.next = (this.next + 1) % samples.length
        }
    }

    dispose() {
        this.lines.dispose()
        if (this.poison) for (const layer of this.poison) layer.dispose()
    }
}
