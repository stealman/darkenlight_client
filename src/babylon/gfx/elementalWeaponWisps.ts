import { Vector3, type BoundingBox, type Matrix, type Scene } from '@babylonjs/core'
import { LightningRibbons, lightningTransverseAxes } from './lightningRibbons'
import type { ParticleElement } from './elementalWeaponParticles'

const STRAND_STEPS = 7
const STRANDS = 3
const styles = {
    fire: {id: 0, width: .083, lift: .16, speed: .38, idleWidth: .43, idleBrightness: .21},
    water: {id: 1, width: .046, lift: .035, speed: 1, idleWidth: .43, idleBrightness: .19},
    nature: {id: 2, width: .054, lift: .046, speed: .32, idleWidth: .27, idleBrightness: .28},
}

function wispShader(style: number) {
    return `
        precision mediump float;
        varying float across;
        varying float along;
        varying float brightness;
        varying vec2 style;
        void main() {
            float edge = abs(across);
            float feather = max(0.0, 1.0 - edge);
            float filament = exp(-12.0 * edge * edge);
            float pulse = .63 + .37 * sin(along * 3.141593);
            vec3 tint;
            float alpha;
            if (${style} == 0) {
                tint = mix(vec3(1.0, .22, .025), vec3(1.0, .81, .36), filament);
                alpha = max(.54 * feather, .89 * filament) * pulse;
            } else if (${style} == 1) {
                float sharp = pow(feather, 3.0);
                tint = mix(vec3(.20, .58, 1.0), vec3(.79, .98, 1.0), sharp);
                alpha = (.30 * feather + .77 * sharp) * pulse;
            } else {
                float sheen = exp(-24.0 * (across - .23) * (across - .23));
                tint = mix(vec3(.025, .61, .32), vec3(.58, 1.0, .53), sheen);
                alpha = (.51 * feather + .48 * sheen) * pulse;
            }
            float tips = mix(pow(max(0.0, sin(along * 3.141593)), .55), 1.0, style.x);
            gl_FragColor = vec4(tint, alpha * brightness * tips);
        }`
}

export class ElementalWeaponWisps {
    private readonly ribbons: LightningRibbons
    private readonly style: (typeof styles)[ParticleElement]
    private readonly previous = Vector3.Zero()
    private readonly point = Vector3.Zero()
    private readonly axis = Vector3.Zero()
    private readonly side = Vector3.Zero()
    private readonly up = Vector3.Zero()
    private readonly restart = {joinStart: false, joinEnd: true}
    private readonly joined = {joinStart: true, joinEnd: true}
    private readonly end = {joinStart: true, joinEnd: false}
    private readonly phase = Math.random() * Math.PI * 2

    constructor(scene: Scene, element: ParticleElement, private readonly projectile: boolean) {
        this.style = styles[element]
        this.ribbons = new LightningRibbons(scene, `elementalWeaponWisps-${element}`, STRAND_STEPS * STRANDS, wispShader(this.style.id))
    }

    update(base: Vector3, tip: Vector3, power: number, charge: number, bounds?: BoundingBox, boundsWorld?: Matrix) {
        this.ribbons.clear()
        const time = (Date.now() % 600000) / 1000
        const {x, y, z} = bounds?.extendSize ?? Vector3.OneReadOnly
        const long = x > y && x > z ? 'x' : y > z ? 'y' : 'z'
        const thin = x <= y && x <= z ? 'x' : y <= z ? 'y' : 'z'
        const broad = long !== 'x' && thin !== 'x' ? 'x' : long !== 'y' && thin !== 'y' ? 'y' : 'z'
        if (!bounds || !boundsWorld) {
            tip.subtractToRef(base, this.axis).normalize()
            lightningTransverseAxes(this.axis, this.side, this.up)
        }
        const idle = this.projectile ? 0 : 1 - charge
        const width = this.style.width * (.52 + .52 * charge + this.style.idleWidth * idle) * (.76 + .24 * power) * (this.projectile ? .72 : 1)
        const brightness = power * (.07 + .54 * charge + this.style.idleBrightness * idle)
        for (let strand = 0; strand < STRANDS; strand++) {
            const wave = this.phase + time * (strand === 1 ? -5.8 : 5.2) * this.style.speed + strand * 2.44
            const first = strand * .18
            const length = .45 + .22 * charge - strand * .02
            for (let step = 0; step <= STRAND_STEPS; step++) {
                const t = step / STRAND_STEPS
                const along = Math.min(.98, .04 + first + t * length)
                const swell = Math.sin(t * Math.PI)
                const turn = wave + 3.6 * t + .34 * Math.sin(wave * 1.3 + step * 2.12)
                const right = Math.cos(turn), lift = Math.sin(turn)
                if (bounds && boundsWorld) {
                    const {minimum: lo, maximum: hi} = bounds
                    this.point[long] = lo[long] + (hi[long] - lo[long]) * along
                    this.point[broad] = bounds.center[broad] + bounds.extendSize[broad] * right * (1.0 + .22 * swell * charge)
                    this.point[thin] = bounds.center[thin] + lift * (bounds.extendSize[thin] + .035 + .065 * charge * swell)
                    Vector3.TransformCoordinatesToRef(this.point, boundsWorld, this.point)
                } else {
                    Vector3.LerpToRef(base, tip, along, this.point)
                    const radius = (.031 + .14 * charge * swell) * (this.projectile ? .58 : 1)
                    this.point.addInPlaceFromFloats((this.side.x * right + this.up.x * lift) * radius,
                        (this.side.y * right + this.up.y * lift) * radius, (this.side.z * right + this.up.z * lift) * radius)
                }
                this.point.y += this.style.lift * charge * swell * (.55 + .45 * right)
                if (step > 0) {
                    const style = step === 1 ? this.restart : step === STRAND_STEPS ? this.end : this.joined
                    const opacity = brightness * (.57 + .43 * swell) * (1 - strand * .14)
                    this.ribbons.segment(this.previous, this.point, width * (.55 + .45 * swell), opacity, style)
                }
                this.previous.copyFrom(this.point)
            }
        }
        this.ribbons.upload()
    }

    dispose() {
        this.ribbons.dispose()
    }
}
