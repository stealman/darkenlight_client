import { Constants, Mesh, ShaderMaterial, Vector3, VertexBuffer, type Scene } from '@babylonjs/core'
import type { MonsterAttackParticles } from './monsterAttackEffect'

const CAPACITY = 48
const IMPACT = 0.19
const DISCHARGE_END = 0.27
const CHARGE_SPARKS = 38
const TAU = Math.PI * 2
const clamp = (value: number) => Math.min(1, Math.max(0, value))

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
    private readonly seed = Math.floor(Math.random() * 4096)
    private hit = false
    private segmentCount = 0

    constructor(private readonly scene: Scene) {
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
                    float edge = abs(across);
                    float core = 1.0 - smoothstep(.12, .29, edge);
                    float halo = pow(max(0.0, 1.0 - edge), 2.0);
                    float taper = smoothstep(0.0, .40, along) * (1.0 - smoothstep(.80, 1.0, along));
                    vec3 glowColor = mix(vec3(.25, .48, .96), vec3(.99, .86, .56), style.y);
                    vec3 coreColor = mix(vec3(.77, .87, 1.0), vec3(1.0, .96, .80), style.y);
                    vec3 tint = mix(glowColor, coreColor, core);
                    gl_FragColor = vec4(tint, brightness * mix(taper, 1.0, style.x * style.x) * max(core, .72 * halo));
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
            const birth = (i / (CHARGE_SPARKS - 1)) ** .52 * .99 - .05
            const lifespan = .21 + noise(seed + 1) * .13
            const age = (progress - birth) / lifespan
            if (age <= 0 || age >= 1) continue

            const angle = noise(seed + 2) * TAU
            const dy = noise(seed + 3) * 2 - 1
            const radial = Math.sqrt(1 - dy * dy)
            const dx = Math.cos(angle) * radial, dz = Math.sin(angle) * radial
            const originRadius = .09 + noise(seed + 4) * .14
            const reach = .26 + noise(seed + 5) * .42
            const offset = (noise(seed + 6) - .5) * .18
            const front = originRadius + reach * age
            const back = Math.max(originRadius, front - .065 - noise(seed + 7) * .11)
            this.start.set(origin.x + dx * back, origin.y + offset + dy * back * .78, origin.z + dz * back)
            this.end.set(origin.x + dx * front, origin.y + offset + dy * front * .78, origin.z + dz * front)
            const fade = clamp(age * 5) * (1 - age) ** .76
            this.segment(this.start, this.end, .024 + noise(seed + 8) * .022, fade * (.56 + .48 * progress))
        }
        this.upload()
    }

    launch(origin: Vector3, target: Vector3) {
        this.emit(0, origin, target)
    }

    emit(progress: number, origin: Vector3, target: Vector3) {
        this.segmentCount = 0
        if (progress >= IMPACT && !this.hit) {
            this.impact.copyFrom(target)
            this.hit = true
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
        if (this.hit) this.sparks(clamp((progress - IMPACT) / .66))
        this.upload()
    }

    private discharge(origin: Vector3, target: Vector3, progress: number, fade: number) {
        const flash = Math.floor(progress * 21)
        const steps = 7
        for (let bolt = 0; bolt < 3; bolt++) {
            const seed = this.seed + flash * 193 + bolt * 67
            const outer = bolt - 1
            const width = outer === 0 ? .042 : .027
            const opacity = fade * (outer === 0 ? .86 : .52 + noise(seed) * .17)
            this.start.copyFrom(origin).addInPlaceFromFloats(
                this.side.x * outer * .18, outer * .073, this.side.z * outer * .18,
            )
            this.previous.copyFrom(this.start)
            for (let i = 1; i <= steps; i++) {
                const t = i / steps
                const envelope = i === steps ? 0 : Math.sin(t * Math.PI)
                const offshoot = outer * envelope * .057
                const lateral = envelope * (noise(seed + i) - .5) * .21 + offshoot
                const lift = envelope * (noise(seed + 29 + i) - .5) * .13
                Vector3.LerpToRef(this.start, target, t, this.next)
                this.next.addInPlaceFromFloats(this.side.x * lateral + this.up.x * lift,
                    this.side.y * lateral + this.up.y * lift, this.side.z * lateral + this.up.z * lift)
                const style = i === 1 ? BOLT_START : i === steps ? BOLT_END : BOLT_MIDDLE
                this.segment(this.previous, this.next, width * (1 - .16 * t), opacity, style)
                this.previous.copyFrom(this.next)
            }
        }
    }

    private sparks(progress: number) {
        for (let i = 0; i < 22; i++) {
            const seed = this.seed + i * 19
            const life = .56 + noise(seed + 11) * .44
            if (progress >= life) continue
            const angle = i * 2.4 + noise(seed + 12) * .56
            const height = noise(seed + 4) * .88 - .23
            const speed = .37 + noise(seed + 7) * .53
            const dx = Math.cos(angle) * speed, dz = Math.sin(angle) * speed
            const front = .033 + progress
            const back = Math.max(0, front - .068 - noise(seed + 9) * .094)
            this.start.set(this.impact.x + dx * back, this.impact.y + height * back - .34 * back * back, this.impact.z + dz * back)
            this.end.set(this.impact.x + dx * front, this.impact.y + height * front - .34 * front * front, this.impact.z + dz * front)
            this.segment(this.start, this.end, .022 + noise(seed + 6) * .024,
                .79 * (1 - progress / life) ** 1.52, IMPACT_SPARK)
        }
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
        this.mesh.setEnabled(false)
    }

    dispose() {
        this.mesh.dispose()
        this.material.dispose()
    }
}
