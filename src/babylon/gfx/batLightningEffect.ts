import { Constants, Mesh, ShaderMaterial, Vector3, VertexBuffer, type Scene } from '@babylonjs/core'
import type { MonsterAttackParticles } from './monsterAttackEffect'

const IMPACT = 0.19
const DISCHARGE_END = 0.27
const CHARGE_SPARKS = 48
const DISCHARGE_BOLTS = 3
const DISCHARGE_STEPS = 7
const IMPACT_SPARKS = 42
const IMPACT_SPARK_DURATION = 270
const GROUND_SPARKS = 8
const CAPACITY = Math.max(CHARGE_SPARKS, DISCHARGE_BOLTS * DISCHARGE_STEPS + IMPACT_SPARKS + GROUND_SPARKS)
const TAU = Math.PI * 2
const clamp = (value: number) => Math.min(1, Math.max(0, value))

type GroundSpark = {
    x: number
    y: number
    z: number
    lift: number
    flight: number
    hold: number
    fade: number
    width: number
}

type SegmentStyle = {joinStart?: boolean, joinEnd?: boolean, warm?: boolean}
const BOLT_START = {joinEnd: true}
const BOLT_MIDDLE = {joinStart: true, joinEnd: true}
const BOLT_END = {joinStart: true}
const IMPACT_SPARK = {warm: true}

function noise(seed: number) {
    const value = Math.sin(seed * 127.1 + 31.7) * 43758.5453
    return value - Math.floor(value)
}

export class BatLightningEffect implements MonsterAttackParticles {
    private readonly mesh: Mesh
    private readonly material: ShaderMaterial
    private readonly positions = new Float32Array(CAPACITY * 12)
    private readonly colors = new Float32Array(CAPACITY * 16)
    private readonly start = Vector3.Zero()
    private readonly end = Vector3.Zero()
    private readonly previous = Vector3.Zero()
    private readonly next = Vector3.Zero()
    private readonly up = Vector3.Zero()
    private readonly side = Vector3.Zero()
    private readonly forward = Vector3.Zero()
    private readonly tangent = Vector3.Zero()
    private readonly towardCamera = Vector3.Zero()
    private readonly edge = Vector3.Zero()
    private readonly impact = Vector3.Zero()
    private readonly groundSparks: GroundSpark[] = []
    private readonly seed = Math.floor(Math.random() * 4096)
    private dischargeDuration = 0
    private hit = false
    private segmentCount = 0

    constructor(private readonly scene: Scene, private readonly groundHeight?: (x: number, z: number) => number | undefined) {
        this.mesh = new Mesh('batLightning', scene)
        this.mesh.isPickable = false
        this.mesh.alwaysSelectAsActiveMesh = true
        this.material = new ShaderMaterial('batLightning', scene, {
            vertexSource: `
                precision highp float;
                attribute vec3 position;
                attribute vec2 uv;
                attribute vec4 color;
                uniform mat4 worldViewProjection;
                varying float across;
                varying float along;
                varying float brightness;
                varying vec2 style;
                void main() {
                    across = uv.x * 2.0 - 1.0;
                    along = uv.y;
                    brightness = color.a;
                    style = color.rg;
                    gl_Position = worldViewProjection * vec4(position, 1.0);
                }`,
            fragmentSource: `
                precision mediump float;
                varying float across;
                varying float along;
                varying float brightness;
                varying vec2 style;
                void main() {
                    float joined = style.x * style.x;
                    float profile = mix(.38 + .62 * sin(along * 3.141593), 1.0, joined);
                    float edge = abs(across) / profile;
                    float core = 1.0 - smoothstep(.13, .33, edge);
                    float halo = pow(max(0.0, 1.0 - edge), 1.6);
                    float taper = smoothstep(0.0, .30, along) * (1.0 - smoothstep(.76, 1.0, along));
                    vec3 glowColor = mix(vec3(.24, .52, 1.0), vec3(.50, .65, .95), style.y);
                    vec3 coreColor = mix(vec3(.85, .92, 1.0), vec3(1.0, .97, .80), style.y);
                    vec3 tint = mix(glowColor, coreColor, core);
                    gl_FragColor = vec4(tint, brightness * mix(taper, 1.0, joined) * max(core, .84 * halo));
                }`,
        }, {attributes: ['position', 'uv', 'color'], uniforms: ['worldViewProjection'], needAlphaBlending: true})
        this.material.alphaMode = Constants.ALPHA_ADD
        this.material.backFaceCulling = false
        this.material.disableDepthWrite = true
        const uvs = new Float32Array(CAPACITY * 8)
        const indices = new Uint16Array(CAPACITY * 6)
        for (let i = 0; i < CAPACITY; i++) {
            const v = i * 4
            uvs.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8)
            indices.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6)
        }
        this.mesh.setVerticesData(VertexBuffer.PositionKind, this.positions, true)
        this.mesh.setVerticesData(VertexBuffer.UVKind, uvs)
        this.mesh.setVerticesData(VertexBuffer.ColorKind, this.colors, true)
        this.mesh.setIndices(indices)
        this.mesh.material = this.material
    }

    charge(origin: Vector3, progress: number) {
        this.segmentCount = 0
        for (let i = 0; i < CHARGE_SPARKS; i++) {
            const seed = this.seed + i * 29
            // Births cluster toward release but each spark keeps its original heading.
            const birth = (i / (CHARGE_SPARKS - 1)) ** .64 * .97 - .075
            const lifespan = .24 + noise(seed + 1) * .13
            const age = (progress - birth) / lifespan
            if (age <= 0 || age >= 1) continue

            const angle = noise(seed + 2) * TAU
            const dy = noise(seed + 3) * 2 - 1
            const radial = Math.sqrt(1 - dy * dy)
            const dx = Math.cos(angle) * radial, dz = Math.sin(angle) * radial
            const originRadius = .12 + noise(seed + 4) * .17
            const reach = .43 + noise(seed + 5) * .58
            const offset = (noise(seed + 6) - .5) * .18
            const front = originRadius + reach * age
            const back = Math.max(originRadius, front - .14 - noise(seed + 7) * .24)
            this.start.set(origin.x + dx * back, origin.y + offset + dy * back * .78, origin.z + dz * back)
            this.end.set(origin.x + dx * front, origin.y + offset + dy * front * .78, origin.z + dz * front)
            const fade = clamp(age * 5) * (1 - age) ** .76
            this.segment(this.start, this.end, .062 + noise(seed + 8) * .046, fade * (.84 + .47 * progress))
        }
        this.upload()
    }

    launch(origin: Vector3, target: Vector3, duration: number) {
        this.dischargeDuration = duration
        this.emit(0, origin, target)
    }

    emit(progress: number, origin: Vector3, target: Vector3) {
        this.segmentCount = 0
        if (progress >= IMPACT && !this.hit) {
            this.impact.copyFrom(target)
            this.hit = true
            if (this.groundHeight) this.prepareGroundSparks(this.groundHeight)
        }
        const fade = 1 - clamp((progress - .11) / (DISCHARGE_END - .11))
        const destination = this.hit ? this.impact : target
        if (fade > 0) {
            destination.subtractToRef(origin, this.forward)
            if (this.forward.lengthSquared() < .0001) this.forward.set(1, 0, 0)
            this.forward.normalize()
            Vector3.CrossToRef(Vector3.UpReadOnly, this.forward, this.side)
            if (this.side.lengthSquared() < .0001) this.side.set(1, 0, 0)
            this.side.normalize()
            Vector3.CrossToRef(this.forward, this.side, this.up)
            this.discharge(origin, destination, progress, fade)
        }
        if (this.hit) {
            const age = (progress - IMPACT) * this.dischargeDuration
            this.renderImpactSparks(age)
            this.renderGroundSparks(age / 1000)
        }
        this.upload()
    }

    private discharge(origin: Vector3, target: Vector3, progress: number, fade: number) {
        const flash = Math.floor(progress * 21)
        for (let bolt = 0; bolt < DISCHARGE_BOLTS; bolt++) {
            const seed = this.seed + flash * 193 + bolt * 67
            const outer = bolt - 1
            const width = outer === 0 ? .057 : .039
            const opacity = fade * (outer === 0 ? .86 : .52 + noise(seed) * .17)
            this.start.copyFrom(origin).addInPlaceFromFloats(
                this.side.x * outer * .18, outer * .073, this.side.z * outer * .18,
            )
            this.previous.copyFrom(this.start)
            for (let i = 1; i <= DISCHARGE_STEPS; i++) {
                const t = i / DISCHARGE_STEPS
                const envelope = i === DISCHARGE_STEPS ? 0 : Math.sin(t * Math.PI)
                const offshoot = outer * envelope * .057
                const lateral = envelope * (noise(seed + i) - .5) * .21 + offshoot
                const lift = envelope * (noise(seed + 29 + i) - .5) * .13
                Vector3.LerpToRef(this.start, target, t, this.next)
                this.next.addInPlaceFromFloats(this.side.x * lateral + this.up.x * lift,
                    this.side.y * lateral + this.up.y * lift, this.side.z * lateral + this.up.z * lift)
                const style = i === 1 ? BOLT_START : i === DISCHARGE_STEPS ? BOLT_END : BOLT_MIDDLE
                this.segment(this.previous, this.next, width * (1 - .16 * t), opacity, style)
                this.previous.copyFrom(this.next)
            }
        }
    }

    private renderImpactSparks(age: number) {
        const progress = age / IMPACT_SPARK_DURATION
        let visible = false
        for (let i = 0; i < IMPACT_SPARKS; i++) {
            const seed = this.seed + i * 19
            const life = .61 + noise(seed + 11) * .39
            if (progress >= life) continue
            visible = true
            const angle = i * 2.4 + noise(seed + 12) * .56
            const height = noise(seed + 4) * 1.05 - .22
            const speed = .66 + noise(seed + 7) * .94
            const dx = Math.cos(angle) * speed, dz = Math.sin(angle) * speed
            const front = .065 + noise(seed + 2) * .085 + progress
            const back = Math.max(0, front - .16 - noise(seed + 9) * .20)
            this.start.set(this.impact.x + dx * back, this.impact.y + height * back - .34 * back * back, this.impact.z + dz * back)
            this.end.set(this.impact.x + dx * front, this.impact.y + height * front - .34 * front * front, this.impact.z + dz * front)
            this.segment(this.start, this.end, .058 + noise(seed + 6) * .050,
                .94 * (1 - progress / life) ** 1.33, IMPACT_SPARK)
        }
        return visible
    }

    private prepareGroundSparks(groundHeight: (x: number, z: number) => number | undefined) {
        for (let i = 0; i < GROUND_SPARKS; i++) {
            const seed = this.seed + 53 * i
            const angle = i * TAU / GROUND_SPARKS + (noise(seed + 9) - .5) * .72
            const reach = .24 + noise(seed + 10) * .54
            const x = this.impact.x + Math.cos(angle) * reach
            const z = this.impact.z + Math.sin(angle) * reach
            const floor = groundHeight(x, z)
            if (floor === undefined || floor > this.impact.y + .12) continue
            const drop = Math.max(0, this.impact.y - floor)
            this.groundSparks.push({
                x, y: floor + .035, z,
                lift: .55 + noise(seed + 11) * .85,
                flight: Math.min(.72, .24 + Math.sqrt(drop) * .2 + noise(seed + 12) * .19),
                hold: .10 + noise(seed + 13) * .08,
                fade: .20 + noise(seed + 14) * .13,
                width: .045 + noise(seed + 15) * .031,
            })
        }
    }

    private renderGroundSparks(age: number) {
        let visible = false
        for (const spark of this.groundSparks) {
            const rest = age - spark.flight
            const fade = 1 - clamp((rest - spark.hold) / spark.fade)
            if (fade <= 0) continue
            visible = true

            const front = clamp(age / spark.flight)
            const back = Math.max(0, front - .16)
            this.groundSparkPosition(spark, front, this.end)
            this.groundSparkPosition(spark, back, this.start)
            if (rest >= 0) {
                const settle = clamp(rest / .07)
                this.start.x += (spark.x - this.start.x) * settle
                this.start.y += (spark.y + .09 - this.start.y) * settle
                this.start.z += (spark.z - this.start.z) * settle
            }
            const brightness = .8 * fade * clamp(age / .025) * (1 - .25 * front)
            this.segment(this.start, this.end, spark.width * (.65 + .35 * fade), brightness, IMPACT_SPARK)
        }
        return visible
    }

    private groundSparkPosition(spark: GroundSpark, t: number, position: Vector3) {
        position.set(
            this.impact.x + (spark.x - this.impact.x) * t,
            this.impact.y + (spark.y - this.impact.y) * t + spark.lift * t * (1 - t),
            this.impact.z + (spark.z - this.impact.z) * t,
        )
    }

    private segment(a: Vector3, b: Vector3, width: number, opacity: number, style?: SegmentStyle) {
        const camera = this.scene.activeCamera
        if (!camera) return
        b.subtractToRef(a, this.tangent)
        camera.globalPosition.subtractToRef(a, this.towardCamera)
        Vector3.CrossToRef(this.tangent, this.towardCamera, this.edge)
        if (this.edge.lengthSquared() < 1e-8) return
        this.edge.normalize().scaleInPlace(width)
        const vertex = this.segmentCount++ * 4
        const {x, y, z} = this.edge
        for (let i = 0; i < 2; i++) {
            const point = i === 0 ? a : b
            const index = vertex + i * 2
            const position = index * 3
            this.positions[position] = point.x - x
            this.positions[position + 1] = point.y - y
            this.positions[position + 2] = point.z - z
            this.positions[position + 3] = point.x + x
            this.positions[position + 4] = point.y + y
            this.positions[position + 5] = point.z + z
            const joined = Number((i === 0 ? style?.joinStart : style?.joinEnd) ?? false)
            const warm = Number(style?.warm ?? false)
            this.colors[index * 4] = joined
            this.colors[index * 4 + 4] = joined
            this.colors[index * 4 + 1] = warm
            this.colors[index * 4 + 5] = warm
            this.colors[index * 4 + 3] = opacity
            this.colors[index * 4 + 7] = opacity
        }
    }

    private upload() {
        this.colors.fill(0, this.segmentCount * 16)
        this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions)
        this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.colors)
    }

    finish() {
        if (!this.hit) this.mesh.setEnabled(false)
    }

    updateTail(elapsedSinceLaunch: number) {
        if (!this.hit) return false
        this.segmentCount = 0
        const age = elapsedSinceLaunch - IMPACT * this.dischargeDuration
        const airborne = this.renderImpactSparks(age)
        const grounded = this.renderGroundSparks(age / 1000)
        if (!airborne && !grounded) return false
        this.upload()
        return true
    }

    dispose() {
        this.mesh.dispose()
        this.material.dispose()
    }
}
