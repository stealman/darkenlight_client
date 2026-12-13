import { Constants, Mesh, MeshBuilder, ShaderMaterial, Vector3, type Scene } from '@babylonjs/core'
import { LightningRibbons, lightningNoise as noise, lightningTransverseAxes } from './lightningRibbons'
import { LIGHTNING_GROUND_SPARK_COUNT, LightningGroundSparks, type GroundHeight } from './lightningGroundSparks'
import { createImpactFlash } from '@/babylon/scene/lighting/impactLighting'
import { createLightningScorchMarks } from './lightningScorchMarks'
import { trackSpellGlowMesh, untrackSpellGlowMesh } from './spellGlowLayer'

const joined = {joinStart: true, joinEnd: true}
const clamp = (value: number) => Math.min(1, Math.max(0, value))
const smooth = (value: number) => {
    const t = clamp(value)
    return t * t * (3 - 2 * t)
}

const DISCHARGE_MS = 110
const FLASH_MS = 180
const GROUND_ARC_COUNT = 8
const GROUND_ARC_SEGMENTS = 7
const STRIKE_CAPACITY = 8 + 3 * 3
const GROUND_CAPACITY = GROUND_ARC_COUNT * GROUND_ARC_SEGMENTS + LIGHTNING_GROUND_SPARK_COUNT

type GroundArc = {
    start: Vector3
    end: Vector3
    floor: number
    sideX: number
    sideZ: number
    startsAt: number
    duration: number
    strength: number
    seed: number
}

export class LightningImpact {
    private readonly ribbons: LightningRibbons
    private readonly sprite: Mesh
    private readonly material: ShaderMaterial
    private readonly axis = Vector3.Zero()
    private readonly side = Vector3.Zero()
    private readonly up = Vector3.Zero()
    private readonly previous = Vector3.Zero()
    private readonly next = Vector3.Zero()
    private readonly channel = Array.from({length: 9}, () => Vector3.Zero())
    private readonly seed = Math.floor(Math.random() * 4096)
    private readonly groundSparks?: LightningGroundSparks
    private readonly groundArcs: GroundArc[] = []
    private readonly scorchMarks?: ReturnType<typeof createLightningScorchMarks>
    private readonly light: ReturnType<typeof createImpactFlash>
    private endTime = FLASH_MS

    constructor(scene: Scene, private readonly contact: Vector3, targetCenter: Vector3, private readonly power: number,
                groundHeight?: GroundHeight, private readonly origin?: Vector3) {
        this.light = createImpactFlash(scene, contact, power)
        if (groundHeight) {
            this.groundSparks = new LightningGroundSparks(contact, this.seed, groundHeight, this.power, targetCenter)
            this.endTime = Math.max(this.endTime, this.groundSparks.durationMs)
            this.prepareGroundArcs(targetCenter, groundHeight)
            this.scorchMarks = createLightningScorchMarks(scene, this.groundArcs, this.power, groundHeight)
            this.endTime = Math.max(this.endTime, this.scorchMarks?.endTime ?? 0)
        }
        const capacity = (origin ? STRIKE_CAPACITY : 0) + (groundHeight ? GROUND_CAPACITY : 0)
        this.ribbons = new LightningRibbons(scene, 'lightningDischarge', Math.max(1, capacity))
        this.sprite = MeshBuilder.CreatePlane('lightningImpactFlash', {size: 1}, scene)
        this.sprite.position.copyFrom(contact)
        if (scene.activeCamera) {
            scene.activeCamera.globalPosition.subtractToRef(contact, this.axis).normalize()
            this.sprite.position.addInPlaceFromFloats(this.axis.x * 0.16, this.axis.y * 0.16, this.axis.z * 0.16)
        }
        this.sprite.billboardMode = Mesh.BILLBOARDMODE_ALL
        this.sprite.isPickable = false
        this.material = new ShaderMaterial('lightningImpactFlash', scene, {
            vertexSource: `
                precision highp float;
                attribute vec3 position;
                attribute vec2 uv;
                uniform mat4 worldViewProjection;
                varying vec2 offset;
                void main() {
                    offset = uv * 2.0 - 1.0;
                    gl_Position = worldViewProjection * vec4(position, 1.0);
                }`,
            fragmentSource: `
                precision mediump float;
                varying vec2 offset;
                uniform float flash;
                void main() {
                    float d = dot(offset, offset);
                    float halo = exp(-7.0 * d) * (1.0 - smoothstep(.5, 1.0, d));
                    float core = exp(-46.0 * d);
                    vec2 p = vec2(offset.x + .68 * offset.y, offset.y - .68 * offset.x);
                    float flare = exp(-abs(p.y) * 28.0 - abs(p.x) * 4.4) * halo;
                    vec3 tint = mix(vec3(.24, .43, .97), vec3(.90, .96, 1.0), core);
                    gl_FragColor = vec4(tint, flash * min(1.0, .34 * halo + .93 * core + .49 * flare));
                }`,
        }, {attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'flash'], needAlphaBlending: true})
        this.material.alphaMode = Constants.ALPHA_ADD
        this.material.disableDepthWrite = true
        this.material.backFaceCulling = false
        this.sprite.material = this.material
        trackSpellGlowMesh(this.sprite)
        if (origin) {
            contact.subtractToRef(origin, this.axis).normalize()
            lightningTransverseAxes(this.axis, this.side, this.up)
        }
        this.update(0)
    }

    private prepareGroundArcs(targetCenter: Vector3, groundHeight: GroundHeight) {
        const rotation = noise(this.seed + 11) * 2 * Math.PI
        const contactRadius = Math.hypot(this.contact.x - targetCenter.x, this.contact.z - targetCenter.z)
        const contactHeight = this.contact.y - targetCenter.y
        for (let i = 0; i < GROUND_ARC_COUNT; i++) {
            const seed = this.seed + 157 * (i + 1)
            const angle = rotation + (i + 0.15 + noise(seed) * 0.7) * 2 * Math.PI / GROUND_ARC_COUNT
            const reach = contactRadius + 0.25 + noise(seed + 1) * 0.45
            const x = targetCenter.x + Math.cos(angle) * reach
            const z = targetCenter.z + Math.sin(angle) * reach
            const startY = targetCenter.y + contactHeight * (0.66 + noise(seed + 5) * 0.55)
            const floor = groundHeight(x, z)
            if (floor === undefined || floor + 0.045 >= startY) continue
            const startAngle = angle + (noise(seed + 6) - 0.5) * 0.48
            const startRadius = contactRadius + (noise(seed + 7) - 0.5) * 0.14
            const start = new Vector3(targetCenter.x + Math.cos(startAngle) * startRadius, startY,
                targetCenter.z + Math.sin(startAngle) * startRadius)
            // Stagger the strikes across the ring so successive arcs appear on different sides.
            const startsAt = 35 + (i * 3 % GROUND_ARC_COUNT) * 40 + noise(seed + 2) * 42
            const duration = 155 + noise(seed + 3) * 110
            this.groundArcs.push({
                start, end: new Vector3(x, floor + 0.045, z), floor, sideX: -Math.sin(angle), sideZ: Math.cos(angle),
                startsAt, duration, strength: 0.52 + noise(seed + 4) * 0.48, seed,
            })
            this.endTime = Math.max(this.endTime, startsAt + duration)
        }
    }

    update(age: number) {
        this.ribbons.clear()
        if (this.origin && age < DISCHARGE_MS && Vector3.DistanceSquared(this.origin, this.contact) > 0.0036) {
            const fade = (1 - age / DISCHARGE_MS) ** 1.25
            const seed = this.seed + Math.floor(age / 35) * 131
            const length = Math.min(1.5, Vector3.Distance(this.origin, this.contact))
            this.channel[0].copyFrom(this.origin)
            for (let i = 1; i <= 8; i++) {
                const t = i / 8
                const envelope = Math.sin(t * Math.PI) * this.power * length
                const lateral = (noise(seed + i) - 0.5) * 0.48 * envelope
                const rise = (noise(seed + 12 + i) - 0.5) * 0.42 * envelope
                const point = this.channel[i]
                Vector3.LerpToRef(this.origin, this.contact, t, point)
                point.addInPlaceFromFloats(this.side.x * lateral + this.up.x * rise,
                    this.side.y * lateral + this.up.y * rise, this.side.z * lateral + this.up.z * rise)
                this.ribbons.segment(this.channel[i - 1], point, 0.037 + this.power * 0.054, 0.91 * this.power * fade, joined)
            }
            for (let branch = 0; branch < 3; branch++) {
                const fork = this.channel[2 + branch * 2]
                this.previous.copyFrom(fork)
                const direction = branch % 2 === 0 ? 1 : -1
                for (let i = 1; i <= 3; i++) {
                    const t = i / 3
                    const spread = direction * t * (0.19 + noise(seed + branch * 3 + i) * 0.34) * length * this.power
                    const rise = (noise(seed + branch * 13 + i) - 0.45) * t * 0.62 * length * this.power
                    this.next.copyFrom(fork).addInPlaceFromFloats(
                        this.axis.x * t * length * 0.26 + this.side.x * spread + this.up.x * rise,
                        this.axis.y * t * length * 0.26 + this.side.y * spread + this.up.y * rise,
                        this.axis.z * t * length * 0.26 + this.side.z * spread + this.up.z * rise,
                    )
                    this.ribbons.segment(this.previous, this.next, (0.018 + this.power * 0.034) * (1 - t * 0.45),
                        fade * (0.47 - t * 0.28) * this.power, joined)
                    this.previous.copyFrom(this.next)
                }
            }
        }

        this.renderGroundArcs(age)
        this.groundSparks?.render(this.ribbons, age)
        this.ribbons.upload()
        if (age < FLASH_MS) {
            this.sprite.scaling.setAll((0.72 + this.power * 0.83) * (1 + 0.75 * age / FLASH_MS))
            this.material.setFloat('flash', 1.27 * this.power * Math.exp(-age / 38))
        } else if (this.sprite.isEnabled()) {
            this.sprite.setEnabled(false)
            untrackSpellGlowMesh(this.sprite)
        }
        this.light.update(age)
        this.scorchMarks?.update(age)
    }

    private renderGroundArcs(age: number) {
        for (const arc of this.groundArcs) {
            const elapsed = age - arc.startsAt
            if (elapsed < 0 || elapsed >= arc.duration) continue
            const fade = smooth((elapsed + 5) / 23) * (1 - smooth((elapsed - 38) / (arc.duration - 38)))
            const seed = arc.seed + Math.floor(elapsed / 39) * 73
            const brightness = fade * this.power * arc.strength * (0.76 + noise(seed) * 0.24)
            this.previous.copyFrom(arc.start)
            for (let i = 1; i <= GROUND_ARC_SEGMENTS; i++) {
                const t = i / GROUND_ARC_SEGMENTS
                const envelope = Math.sin(t * Math.PI)
                Vector3.LerpToRef(arc.start, arc.end, t, this.next)
                const bend = (noise(seed + i) - 0.5) * envelope * 0.46
                this.next.addInPlaceFromFloats(arc.sideX * bend, (noise(seed + i + 12) - 0.32) * envelope * 0.42, arc.sideZ * bend)
                const width = (0.027 + 0.037 * arc.strength * this.power) * (1 - 0.23 * t)
                this.ribbons.segment(this.previous, this.next, width, brightness, joined)
                this.previous.copyFrom(this.next)
            }
        }
    }

    isFinished(age: number) {
        return age >= this.endTime
    }

    dispose() {
        this.ribbons.dispose()
        untrackSpellGlowMesh(this.sprite)
        this.sprite.dispose()
        this.material.dispose()
        this.light.dispose()
        this.scorchMarks?.dispose()
    }
}
