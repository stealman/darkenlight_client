import { Constants, Mesh, ShaderMaterial, Vector3, VertexBuffer, type BoundingBox, type Matrix, type Scene } from '@babylonjs/core'
import { trackSpellGlowMesh, untrackSpellGlowMesh } from './spellGlowLayer'

const WAKE_DURATION = 145
const MAX_POSES = 16
const POSE_INTERVAL = 10
type BladePose = {base: Vector3, tip: Vector3, time: number, heat: number}

export class WeaponFlameWake {
    private readonly mesh: Mesh
    private readonly material: ShaderMaterial
    private readonly poses: BladePose[] = []
    private readonly spare = Array.from({length: MAX_POSES}, () => ({base: Vector3.Zero(), tip: Vector3.Zero(), time: 0, heat: 0}))
    private readonly base = Vector3.Zero()
    private readonly tip = Vector3.Zero()
    private readonly positions = new Float32Array(MAX_POSES * 6)
    private readonly uvs = new Float32Array(MAX_POSES * 4)
    private readonly colors = new Float32Array(MAX_POSES * 8)

    constructor(scene: Scene) {
        this.mesh = new Mesh('elementalWeaponFlameWake', scene)
        this.mesh.isPickable = false
        this.mesh.alwaysSelectAsActiveMesh = true
        this.mesh.setEnabled(false)
        const indices: number[] = []
        for (let i = 0; i < MAX_POSES; i++) {
            this.uvs[i * 4 + 2] = 1
            if (i > 0) {
                const v = i * 2
                indices.push(v - 2, v - 1, v, v, v - 1, v + 1)
            }
        }
        this.mesh.setVerticesData(VertexBuffer.PositionKind, this.positions, true)
        this.mesh.setVerticesData(VertexBuffer.UVKind, this.uvs, true)
        this.mesh.setVerticesData(VertexBuffer.ColorKind, this.colors, true)
        this.mesh.setIndices(indices)
        this.material = new ShaderMaterial(this.mesh.name, scene, {
            vertexSource: `
                precision highp float;
                attribute vec3 position;
                attribute vec2 uv;
                attribute vec4 color;
                uniform mat4 worldViewProjection;
                varying vec2 bladeUV;
                varying float heat;
                void main() {
                    bladeUV = uv;
                    heat = color.a;
                    gl_Position = worldViewProjection * vec4(position, 1.0);
                }`,
            fragmentSource: `
                precision mediump float;
                varying vec2 bladeUV;
                varying float heat;
                uniform float clock;
                void main() {
                    float blade = bladeUV.x;
                    float age = bladeUV.y;
                    float curl = blade * 31.0 - age * 5.0 + clock * 7.0;
                    float tongues = .60 + .22 * sin(curl + sin(blade * 16.0 + clock * 3.0))
                        + .14 * sin(curl * 1.8 + age * 4.0);
                    float flame = 1.0 - smoothstep(tongues * .43, tongues, age);
                    float core = exp(-age * 6.0) * (.78 + .22 * sin(curl * .69));
                    float edge = smoothstep(0.0, .22, blade) * (1.0 - smoothstep(.89, 1.0, blade));
                    vec3 tint = mix(vec3(1.0, .18, .016), vec3(1.0, .81, .38), core);
                    gl_FragColor = vec4(tint, heat * edge * flame * (.48 + .52 * core));
                }`,
        }, {attributes: ['position', 'uv', 'color'], uniforms: ['worldViewProjection', 'clock'], needAlphaBlending: true})
        this.material.alphaMode = Constants.ALPHA_ADD
        this.material.backFaceCulling = false
        this.material.disableDepthWrite = true
        this.mesh.material = this.material
        trackSpellGlowMesh(this.mesh)
    }

    update(now: number, base: Vector3, tip: Vector3, heat: number, bounds?: BoundingBox, world?: Matrix) {
        while (this.poses.length && now - this.poses[this.poses.length - 1].time >= WAKE_DURATION) {
            this.spare.push(this.poses.pop()!)
        }
        if (heat > 0 && (!this.poses.length || now - this.poses[0].time >= POSE_INTERVAL)) {
            this.capture(now, base, tip, heat, bounds, world)
        }
        this.mesh.setEnabled(this.poses.length >= 2)
        if (!this.mesh.isEnabled(false)) return

        for (let i = 0; i < MAX_POSES; i++) {
            const pose = this.poses[Math.min(i, this.poses.length - 1)]
            const age = (now - pose.time) / WAKE_DURATION
            pose.base.toArray(this.positions, i * 6)
            pose.tip.toArray(this.positions, i * 6 + 3)
            this.uvs[i * 4 + 1] = this.uvs[i * 4 + 3] = age
            this.colors[i * 8 + 3] = this.colors[i * 8 + 7] = pose.heat * (1 - age) ** 2
        }
        this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions)
        this.mesh.updateVerticesData(VertexBuffer.UVKind, this.uvs)
        this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.colors)
        this.material.setFloat('clock', (now % 60000) / 1000)
    }

    private capture(now: number, base: Vector3, tip: Vector3, heat: number, bounds?: BoundingBox, world?: Matrix) {
        if (bounds && world) {
            const {x, y, z} = bounds.extendSize
            const length = x > y && x > z ? 'x' : y > z ? 'y' : 'z'
            this.base.copyFrom(bounds.center)
            this.tip.copyFrom(bounds.center)
            this.base[length] = bounds.minimum[length] - .04
            this.tip[length] = bounds.maximum[length] + .07
            Vector3.TransformCoordinatesToRef(this.base, world, this.base)
            Vector3.TransformCoordinatesToRef(this.tip, world, this.tip)
        } else {
            this.base.copyFrom(base)
            this.tip.copyFrom(tip)
        }
        const previous = this.poses[0]
        const travel = previous ? Math.max(Vector3.Distance(this.base, previous.base), Vector3.Distance(this.tip, previous.tip)) : 0
        if (travel > 3) this.spare.push(...this.poses.splice(0))
        const pose = this.spare.pop() ?? this.poses.pop()!
        pose.base.copyFrom(this.base)
        pose.tip.copyFrom(this.tip)
        pose.time = now
        const speed = travel * 1000 / Math.max(POSE_INTERVAL, now - (previous?.time ?? now))
        pose.heat = travel > 3 ? 0 : heat * Math.min(1, Math.max(0, (speed - .60) / 4.4))
        this.poses.unshift(pose)
    }

    dispose() {
        untrackSpellGlowMesh(this.mesh)
        this.mesh.dispose()
        this.material.dispose()
    }
}
