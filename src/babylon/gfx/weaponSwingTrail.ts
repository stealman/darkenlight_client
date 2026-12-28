import {Color4, Constants, Matrix, Mesh, Scene, ShaderMaterial, Vector3} from '@babylonjs/core'

const SUBDIVISIONS = 4
const TIP_FRACTION = 0.8
const SECTION_FLOATS = 9

export function createSwingMaterial(scene: Scene, name: string, tint: Color4, profile: 'blade' | 'arrow' = 'blade') {
    const arrow = profile === 'arrow'
    const material = new ShaderMaterial(name, scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            attribute vec3 sweep;
            uniform mat4 worldViewProjection;
            varying vec3 vSweep;
            void main() {
                vSweep = sweep;
                gl_Position = worldViewProjection * vec4(position, 1.);
            }`,
        fragmentSource: `
            precision highp float;
            varying vec3 vSweep;
            uniform vec4 tint;

            float softBand(float x, float width) {
                float d = x / width;
                return exp(-d * d);
            }

            void main() {
                float across = vSweep.x;
                float age = vSweep.y;
                float edge = across - ${TIP_FRACTION};
                // Diffuse motion blur under a narrow glint just inside the tip.
                float veil = softBand(across - .58, .34);
                float glint = softBand(edge, .055 + .055 * age);
                float sheen = softBand(edge + .14 + .07 * age, .09);
                float light = .42 * veil + .41 * glint + .17 * sheen;
                float feather = smoothstep(0., .34, across) * (1. - smoothstep(.8, 1., across));
                float fade = (1. - smoothstep(${arrow ? '.2' : '.0'}, 1., age)) * smoothstep(0., ${arrow ? '.008' : '.045'}, age);
                vec3 color = mix(tint.rgb, ${arrow ? 'vec3(1.)' : 'vec3(1., .99, .95)'}, glint * .72 * (1. - age));
                gl_FragColor = vec4(color, tint.a * light * feather * fade * vSweep.z);
            }`,
    }, {attributes: ['position', 'sweep'], uniforms: ['worldViewProjection', 'tint'], needAlphaBlending: true})
    material.setColor4('tint', tint)
    material.alphaMode = Constants.ALPHA_ADD
    material.backFaceCulling = false
    material.disableDepthWrite = true
    return material
}

type Pose = {tip: Vector3, blade: Vector3, time: number, strength: number}

// World-space strip swept out by a blade or projectile, newest cross-section first.
export class WeaponSwingTrail extends Mesh {
    radius = 0.3
    private readonly history: Pose[]
    private count = 0
    private readonly positions: Float32Array
    private readonly sweep: Float32Array
    private readonly point = Vector3.Zero()
    private readonly blade = Vector3.Zero()

    constructor(scene: Scene, samples = 32, private readonly lifetime = 175, name = 'swordTrail') {
        super(name, scene)
        this.isPickable = false
        this.alwaysSelectAsActiveMesh = true
        this.setEnabled(false)
        this.history = Array.from({length: samples}, () => ({
            tip: Vector3.Zero(), blade: Vector3.Zero(), time: 0, strength: 0,
        }))
        const segments = (samples - 1) * SUBDIVISIONS
        this.positions = new Float32Array((segments + 1) * SECTION_FLOATS)
        this.sweep = new Float32Array(this.positions.length)
        this.setVerticesData('position', this.positions, true, 3)
        this.setVerticesData('sweep', this.sweep, true, 3)
        const indices = []
        // The glint gets its own vertex on the tip so it doesn't zigzag across long triangles.
        for (let i = 0; i < segments * 3; i += 3) {
            indices.push(i, i + 1, i + 3, i + 3, i + 1, i + 4)
            indices.push(i + 1, i + 2, i + 4, i + 4, i + 2, i + 5)
        }
        this.setIndices(indices)
    }

    reset() {
        this.count = 0
    }

    sample(now: number, tipInMesh: Vector3, world: Matrix, scale: number) {
        Vector3.TransformCoordinatesToRef(tipInMesh, world, this.point)
        if (Vector3.DistanceSquared(this.point, this.history[0].tip) > 9) this.reset()
        world.getTranslationToRef(this.blade)
        this.point.subtractToRef(this.blade, this.blade)
        this.blade.scaleInPlace(Math.min(.86, 7 * this.radius * scale / Math.max(this.blade.length(), .001)))
        this.recordPose(now)
    }

    sampleProjectile(now: number, tail: Vector3, direction: Vector3, width: number) {
        // A shaft moves along its own axis. Sweep across the camera view instead.
        this.point.copyFrom(tail)
        const camera = this.getScene().activeCamera
        if (camera) camera.globalPosition.subtractToRef(tail, this.blade)
        else this.blade.copyFrom(Vector3.UpReadOnly)
        Vector3.CrossToRef(direction, this.blade, this.blade)
        if (this.blade.lengthSquared() < 1e-8) Vector3.CrossToRef(direction, Vector3.RightReadOnly, this.blade)
        this.blade.normalize().scaleInPlace(width)
        this.recordPose(now, true)
    }

    private recordPose(now: number, centered = false) {
        const poses = this.history
        const elapsed = now - poses[0].time
        if (elapsed < 0 || elapsed >= this.lifetime) {
            this.reset()
        }

        // Keep a live head even at very high refresh rates. Recycle the oldest pose.
        const interval = this.lifetime / (poses.length - 2)
        const keepHead = this.count < 2 || poses[0].time - poses[1].time >= interval
        if (!this.count || (elapsed > 0 && keepHead)) {
            const next = poses[Math.min(this.count, poses.length - 1)]
            this.count = Math.min(poses.length, this.count + 1)
            for (let i = this.count - 1; i > 0; --i) poses[i] = poses[i - 1]
            poses[0] = next
        }
        const head = poses[0]
        head.time = now
        head.tip.copyFrom(this.point)
        head.blade.copyFrom(this.blade)
        const speed = this.count > 1 ? Vector3.Distance(head.tip, poses[1].tip) * 1000 / Math.max(1, now - poses[1].time) : 0
        head.strength = Math.min(1, speed / 10)

        while (this.count > 2 && now - poses[this.count - 2].time >= this.lifetime) --this.count
        const span = Math.max(1, Math.min(this.lifetime, now - poses[this.count - 1].time))
        let offset = 0
        this.writeSection(offset, 0, head.strength, centered)
        for (let i = 0; i < this.count - 1; ++i) {
            const before = poses[Math.max(i - 1, 0)], a = poses[i], b = poses[i + 1], after = poses[Math.min(i + 2, this.count - 1)]
            const dt = a.time - b.time
            const start = dt / (before.time - b.time), end = dt / (a.time - after.time)
            // The oldest segment usually straddles the time cutoff.
            const fraction = Math.min(1, (span - (now - a.time)) / dt)
            for (let j = 1; j <= SUBDIVISIONS; ++j) {
                const t = j / SUBDIVISIONS * fraction, u = 1 - t
                const blend = t * t * (3 - 2 * t)
                const w0 = -t * u * u * start, w3 = -t * t * u * end
                // Estimate the tangent at the live tip from the previous bend.
                const bend = i === 0 && this.count > 2 ? t * u * u * end : 0
                this.point.setAll(0)
                this.blade.setAll(0)
                this.addPose(before, w0)
                this.addPose(a, 1 - blend - w3 - bend)
                this.addPose(b, blend - w0 + 2 * bend)
                this.addPose(after, w3 - bend)
                const age = Math.min(1, (now - a.time + dt * t) / span)
                offset += SECTION_FLOATS
                this.writeSection(offset, age, a.strength + (b.strength - a.strength) * t, centered)
            }
        }
        // Keep one global submesh for Babylon's transparency sorting.
        for (let i = offset + SECTION_FLOATS; i < this.positions.length; i += 3) this.point.toArray(this.positions, i)
        this.updateVerticesData('position', this.positions)
        this.updateVerticesData('sweep', this.sweep)
    }

    // Catmull-Rom weights applied to both ends of a cross-section without allocating vectors.
    private addPose(pose: Pose, weight: number) {
        pose.tip.scaleAndAddToRef(weight, this.point)
        pose.blade.scaleAndAddToRef(weight, this.blade)
    }

    private writeSection(offset: number, age: number, strength: number, centered: boolean) {
        const taper = 1 - age * age
        for (let i = 0; i < 3; ++i) {
            const side = i === 1 ? TIP_FRACTION : i / 2
            const distance = (centered ? (i - 1) * .5 : side - TIP_FRACTION) * taper
            this.positions[offset] = this.point.x + this.blade.x * distance
            this.positions[offset + 1] = this.point.y + this.blade.y * distance
            this.positions[offset + 2] = this.point.z + this.blade.z * distance
            // Mirror the soft part of the blade on both sides of the arrow's central glint.
            this.sweep[offset] = centered && i === 2 ? 0 : side
            this.sweep[offset + 1] = age
            this.sweep[offset + 2] = strength * this.visibility
            offset += 3
        }
    }
}
