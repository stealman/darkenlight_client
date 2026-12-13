import { Constants, Mesh, ShaderMaterial, Vector3, VertexBuffer, type Scene } from '@babylonjs/core'
import { trackSpellGlowMesh, untrackSpellGlowMesh } from './spellGlowLayer'

export type SegmentStyle = {joinStart?: boolean, joinEnd?: boolean, warm?: boolean}

export function lightningNoise(seed: number) {
    const value = Math.sin(seed * 127.1 + 31.7) * 43758.5453
    return value - Math.floor(value)
}

export function lightningTransverseAxes(direction: Vector3, side: Vector3, up: Vector3) {
    Vector3.CrossToRef(Vector3.UpReadOnly, direction, side)
    if (side.lengthSquared() < 0.0001) side.set(1, 0, 0)
    side.normalize()
    Vector3.CrossToRef(direction, side, up)
}

const CHARGE_ARC_STEPS = 5
const joined = {joinStart: true, joinEnd: true}

export class LightningChargeArcs {
    private readonly axis = Vector3.Zero()
    private readonly side = Vector3.Zero()
    private readonly up = Vector3.Zero()
    private readonly previous = Vector3.Zero()
    private readonly next = Vector3.Zero()

    constructor(private readonly seed: number, private readonly radialScale = 1) {}

    render(ribbons: LightningRibbons, base: Vector3, point: Vector3, time: number, power: number, charge: number, distributeAlongAxis = false) {
        point.subtractToRef(base, this.axis).normalize()
        lightningTransverseAxes(this.axis, this.side, this.up)
        const reachScale = 0.65 + 0.35 * power
        const arcCount = charge > 0.68 ? 4 : charge > 0.28 ? 2 : 1
        for (let arc = 0; arc < arcCount; arc++) {
            const tick = time / (110 - 48 * charge) + arc * 0.38
            const seed = this.seed + Math.floor(tick) * 73 + arc * 163
            const flicker = Math.sin((tick % 1) * Math.PI) ** 0.6
            const reach = 0.19 + lightningNoise(seed + 11) * 0.22 + charge * 0.49
            const randomStart = lightningNoise(seed)
            const start = distributeAlongAxis
                ? (arc + randomStart) / arcCount * (1 - 0.55 * reach)
                : charge < 0.22 ? 0.48 + randomStart * 0.27 : randomStart * (0.66 - charge * 0.43)
            const angle = lightningNoise(seed + 28) * Math.PI * 2
            const opacity = flicker * (0.20 + 0.56 * charge) * power / (1 + arc * 0.27)
            for (let i = 0; i <= CHARGE_ARC_STEPS; i++) {
                const t = i / CHARGE_ARC_STEPS
                const along = start + (Math.min(1, start + reach) - start) * t
                const turn = angle + t * (1.3 + lightningNoise(seed + 10) * 1.8) + (lightningNoise(seed + 2 + i) - 0.5) * 0.9
                const radius = (0.04 + (0.06 + charge * 0.23) * reachScale * Math.sin(Math.PI * t))
                    * (0.75 + lightningNoise(seed + 7 + i) * 0.52) * this.radialScale
                Vector3.LerpToRef(base, point, along, this.next)
                const right = Math.cos(turn) * radius, lift = Math.sin(turn) * radius
                this.next.addInPlaceFromFloats(this.side.x * right + this.up.x * lift,
                    this.side.y * right + this.up.y * lift, this.side.z * right + this.up.z * lift)
                if (i > 0) ribbons.segment(this.previous, this.next, 0.022 + charge * (0.012 + 0.024 * power), opacity, joined)
                this.previous.copyFrom(this.next)
            }
        }
    }
}

// Draws a batch of camera-facing streaks with a hot core and a soft halo.
export class LightningRibbons {
    private readonly mesh: Mesh
    private readonly material: ShaderMaterial
    private readonly positions: Float32Array
    private readonly colors: Float32Array
    private readonly tangent = Vector3.Zero()
    private readonly towardCamera = Vector3.Zero()
    private readonly edge = Vector3.Zero()
    private segmentCount = 0

    constructor(private readonly scene: Scene, name: string, private readonly capacity: number, fragmentSource?: string) {
        this.positions = new Float32Array(capacity * 12)
        this.colors = new Float32Array(capacity * 16)
        this.mesh = new Mesh(name, scene)
        this.mesh.isPickable = false
        this.mesh.alwaysSelectAsActiveMesh = true
        this.material = new ShaderMaterial(name, scene, {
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
            fragmentSource: fragmentSource ?? `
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
        const uvs = new Float32Array(capacity * 8)
        const indices = new Uint16Array(capacity * 6)
        for (let i = 0; i < capacity; i++) {
            const v = i * 4
            uvs.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8)
            indices.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6)
        }
        this.mesh.setVerticesData(VertexBuffer.PositionKind, this.positions, true)
        this.mesh.setVerticesData(VertexBuffer.UVKind, uvs)
        this.mesh.setVerticesData(VertexBuffer.ColorKind, this.colors, true)
        this.mesh.setIndices(indices)
        this.mesh.material = this.material
        trackSpellGlowMesh(this.mesh)
    }

    clear() {
        this.segmentCount = 0
    }

    segment(a: Vector3, b: Vector3, width: number, opacity: number, style?: SegmentStyle) {
        const camera = this.scene.activeCamera
        if (!camera || this.segmentCount >= this.capacity || opacity <= 0) return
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

    upload() {
        this.colors.fill(0, this.segmentCount * 16)
        this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions)
        this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.colors)
    }


    hide() {
        if (!this.mesh.isEnabled(false)) return
        this.mesh.setEnabled(false)
        untrackSpellGlowMesh(this.mesh)
    }

    dispose() {
        untrackSpellGlowMesh(this.mesh)
        this.mesh.dispose()
        this.material.dispose()
    }
}
