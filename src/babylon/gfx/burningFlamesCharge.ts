import { Color3, Constants, Mesh, MeshBuilder, Observer, ParticleSystem, Scene, ShaderMaterial, StandardMaterial, Vector3, VertexBuffer, VertexData } from '@babylonjs/core'
import { BurningFlames } from '@game/game/spells/burningFlames'
import { createElementalBurst, createElementalLayer } from './elementalWeaponParticles'
import { trackSpellGlowMesh, untrackSpellGlowMesh } from './spellGlowLayer'

const FADE_MS = 430
const SAMPLES = 26
const TAU = Math.PI * 2
const CHARGE_TINT = new Color3(1, .34, .075)

export type FireEffectDetail = 'LOW' | 'MEDIUM' | 'HIGH'

export class BurningFlamesCharge {
    private readonly feet = Vector3.Zero()
    private readonly crystal = Vector3.Zero()
    private readonly center = Vector3.Zero()
    private readonly startedAt = performance.now()
    private readonly observer: Observer<Scene>
    private readonly flame: ReturnType<typeof createElementalLayer>
    private readonly embers: ReturnType<typeof createElementalLayer>
    private readonly cinders: ReturnType<typeof createElementalLayer>
    private burst: ReturnType<typeof createElementalBurst> = []
    private readonly core: Mesh
    private readonly coreMaterial: StandardMaterial
    private readonly material: ShaderMaterial
    private readonly ribbons: {mesh: Mesh, positions: Float32Array}[]
    private releasedAt: number | null = null
    isDisposed = false

    constructor(private readonly scene: Scene, private readonly readOrigin: (feet: Vector3, crystal: Vector3) => void,
                private readonly detail: FireEffectDetail, private readonly speed = 1,
                private readonly castDuration: number = BurningFlames.castDuration, layerMask?: number) {
        readOrigin(this.feet, this.crystal)
        this.center.copyFrom(this.crystal)
        const strands = detail === 'LOW' ? 2 : 3
        this.material = new ShaderMaterial('burningFlamesFilament', scene, {
            vertexSource: `
                attribute vec3 position;
                attribute vec2 uv;
                uniform mat4 worldViewProjection;
                varying vec2 vUV;
                void main() {
                    vUV = uv;
                    gl_Position = worldViewProjection * vec4(position, 1.0);
                }`,
            fragmentSource: `
                precision mediump float;
                uniform float strength;
                varying vec2 vUV;
                void main() {
                    float edge = 1.0 - abs(vUV.x * 2.0 - 1.0);
                    float along = smoothstep(0.0, 0.19, vUV.y) * (1.0 - smoothstep(0.77, 1.0, vUV.y));
                    float hot = pow(edge, 4.5) * smoothstep(0.15, 0.85, vUV.y);
                    vec3 tint = mix(vec3(1.0, 0.19, 0.023), vec3(1.0, 0.79, 0.42), hot);
                    gl_FragColor = vec4(tint, pow(edge, 1.4) * along * strength);
                }`,
        }, {attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'strength'], needAlphaBlending: true})
        this.material.backFaceCulling = false
        this.material.disableDepthWrite = true
        this.material.alphaMode = layerMask === undefined ? Constants.ALPHA_ADD : Constants.ALPHA_LAYER_ACCUMULATE
        this.material.setFloat('strength', .0)
        const uvs: number[] = []
        const indices: number[] = []
        for (let i = 0; i < SAMPLES; i++) {
            const u = i / (SAMPLES - 1)
            uvs.push(0, u, 1, u)
            if (i < SAMPLES - 1) {
                const vertex = i * 2
                indices.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2)
            }
        }
        this.ribbons = Array.from({length: strands + 1}, () => {
            const positions = new Float32Array(SAMPLES * 6)
            const mesh = new Mesh('burningFlamesFilament', scene)
            const geometry = new VertexData()
            geometry.positions = positions
            geometry.uvs = uvs
            geometry.indices = indices
            geometry.applyToMesh(mesh, true)
            mesh.material = this.material
            mesh.isPickable = false
            mesh.alwaysSelectAsActiveMesh = true
            trackSpellGlowMesh(mesh)
            return {mesh, positions}
        })

        this.coreMaterial = new StandardMaterial('burningFlamesCore', scene)
        this.coreMaterial.disableLighting = true
        this.coreMaterial.emissiveColor.set(1, .66, .22)
        this.core = MeshBuilder.CreateSphere('burningFlamesCore', {diameter: 1, segments: 8}, scene)
        this.core.material = this.coreMaterial
        this.core.isPickable = false
        trackSpellGlowMesh(this.core, CHARGE_TINT)

        this.flame = createElementalLayer(scene, 'burningFlamesChargeFlame', 'flame', this.center, 55)
        this.flame.minEmitBox.set(-.07, -.06, -.07)
        this.flame.maxEmitBox.set(.07, .04, .07)
        this.flame.direction1.set(-.30, .65, -.30)
        this.flame.direction2.set(.30, 1.05, .30)
        this.flame.minLifeTime = .14
        this.flame.maxLifeTime = .32
        this.flame.emitRate = 0
        this.flame.updateSpeed *= speed

        this.embers = createElementalLayer(scene, 'burningFlamesChargeEmbers', 'ember', this.center, 60)
        this.embers.minEmitBox.setAll(-.08)
        this.embers.maxEmitBox.setAll(.08)
        this.embers.direction1.set(-1.3, .50, -1.3)
        this.embers.direction2.set(1.3, 1.70, 1.3)
        this.embers.minLifeTime = .23
        this.embers.maxLifeTime = .42
        this.embers.minSize = .032
        this.embers.maxSize = .095
        this.embers.emitRate = 0
        this.embers.updateSpeed *= speed
        this.cinders = createElementalLayer(scene, 'burningFlamesCinders', 'ember', this.feet, 36)
        this.cinders.startPositionFunction = (_, position) => {
            const angle = Math.random() * TAU
            const r = .32 + .26 * Math.random()
            position.copyFrom(this.feet).addInPlaceFromFloats(r * Math.cos(angle), .08 + Math.random() * .45, r * Math.sin(angle))
        }
        this.cinders.direction1.set(-.42, 1.25, -.42)
        this.cinders.direction2.set(.42, 2.45, .42)
        this.cinders.minLifeTime = .32
        this.cinders.maxLifeTime = .68
        this.cinders.minSize = .032
        this.cinders.maxSize = .084
        this.cinders.emitRate = 0
        this.cinders.updateSpeed *= speed
        if (layerMask !== undefined) {
            for (const {mesh} of this.ribbons) mesh.layerMask = layerMask
            this.core.layerMask = layerMask
            for (const particles of [this.flame, this.embers, this.cinders]) {
                particles.layerMask = layerMask
                particles.blendMode = ParticleSystem.BLENDMODE_STANDARD
            }
        }
        this.cinders.start()
        this.flame.start()
        this.embers.start()
        this.observer = scene.onBeforeRenderObservable.add(() => this.update(performance.now()))
    }

    finishCharge() {
        if (this.isDisposed || this.releasedAt !== null) return
        this.releasedAt = performance.now()
        this.readOrigin(this.feet, this.crystal)
        this.center.copyFrom(this.crystal).addInPlaceFromFloats(0, .06, 0)
        this.cinders.stop()
        this.embers.stop()
        this.flame.stop()
        const outward = this.center.subtract(this.feet)
        outward.y = 0
        this.burst = createElementalBurst(this.scene, 'fire', this.center, outward.normalize(),
            this.detail === 'LOW' ? .42 : this.detail === 'MEDIUM' ? .66 : .85)
        for (const particles of this.burst) {
            particles.layerMask = this.core.layerMask
            if (this.flame.blendMode === ParticleSystem.BLENDMODE_STANDARD) particles.blendMode = ParticleSystem.BLENDMODE_STANDARD
            particles.updateSpeed *= this.speed
        }
    }

    dispose() {
        if (this.isDisposed) return
        this.isDisposed = true
        this.scene.onBeforeRenderObservable.remove(this.observer)
        for (const particles of this.burst) particles.dispose()
        this.cinders.dispose()
        this.embers.dispose()
        this.flame.dispose()
        for (const {mesh} of this.ribbons) {
            untrackSpellGlowMesh(mesh)
            mesh.dispose()
        }
        untrackSpellGlowMesh(this.core)
        this.core.dispose()
        this.coreMaterial.dispose()
        this.material.dispose()
    }

    private update(now: number) {
        const elapsed = (now - this.startedAt) * this.speed
        const released = this.releasedAt === null ? 0 : (now - this.releasedAt) * this.speed
        const fade = released / FADE_MS
        if (fade >= 1) {
            this.core.setEnabled(false)
            for (const {mesh} of this.ribbons) mesh.setEnabled(false)
            if (released >= 720) this.dispose()
            return
        }
        const progress = Math.min(1, elapsed / this.castDuration)
        const rise = Math.min(1, progress * 4) ** .68
        if (this.releasedAt === null) {
            this.readOrigin(this.feet, this.crystal)
            this.center.copyFrom(this.crystal).addInPlaceFromFloats(0, .04 + .14 * progress, 0)
            this.flame.emitRate = rise * (43 + 34 * progress)
            this.flame.minSize = .20 + progress * .08
            this.flame.maxSize = .32 + progress * .13
            this.embers.emitRate = rise * (22 + 41 * progress)
            this.cinders.emitRate = rise * (this.detail === 'LOW' ? 23 : 47)
        }
        const radius = (.14 + .26 * progress + .31 * fade) * (.96 + .07 * Math.sin(elapsed / 49))
        const spin = TAU * (elapsed / 470 + progress * progress * .38)
        this.core.position.copyFrom(this.center)
        this.core.scaling.setAll((.068 + progress * .068) * rise * (1 - fade) ** 2)
        this.material.setFloat('strength', .76 * rise * (1 - fade) ** 1.7)
        const strands = this.ribbons.length - 1
        for (let strand = 0; strand < strands; strand++) {
            const {positions, mesh} = this.ribbons[strand]
            const phase = spin + strand / strands * TAU
            for (let i = 0; i < SAMPLES; i++) {
                const u = i / (SAMPLES - 1)
                const angle = phase - 3.9 * (1 - u)
                const r = radius * (.86 + .15 * u + .10 * Math.sin(angle * 2 + elapsed / 115))
                const x = this.center.x + r * Math.cos(angle)
                const z = this.center.z + r * Math.sin(angle)
                const y = this.center.y + (.15 + progress * .12) * Math.sin(angle + strand * 1.9) + (u - .5) * .32
                const halfWidth = (.018 + .052 * Math.sin(Math.PI * u) ** .7) * (1 - fade * .4)
                const dx = Math.cos(angle) * halfWidth * .4
                const dz = Math.sin(angle) * halfWidth * .4
                const vertex = i * 6
                positions[vertex] = x - dx
                positions[vertex + 1] = y - halfWidth
                positions[vertex + 2] = z - dz
                positions[vertex + 3] = x + dx
                positions[vertex + 4] = y + halfWidth
                positions[vertex + 5] = z + dz
            }
            mesh.updateVerticesData(VertexBuffer.PositionKind, positions, false)
        }
        // A thin rising spiral draws the eye up from the caster to the staff.
        const {positions, mesh} = this.ribbons[strands]
        for (let i = 0; i < SAMPLES; i++) {
            const u = i / (SAMPLES - 1)
            const angle = spin * .46 + u * TAU * 1.12
            const r = .57 - .16 * u + .04 * Math.sin(3 * angle)
            const x = this.feet.x + r * Math.cos(angle)
            const z = this.feet.z + r * Math.sin(angle)
            const y = this.feet.y + .08 + u * (.54 + progress * .94) + .46 * fade
            const width = .034 * Math.sin(Math.PI * u) * (1 - fade)
            const vertex = i * 6
            positions[vertex] = positions[vertex + 3] = x
            positions[vertex + 1] = y - width
            positions[vertex + 4] = y + width
            positions[vertex + 2] = positions[vertex + 5] = z
        }
        mesh.updateVerticesData(VertexBuffer.PositionKind, positions, false)
    }
}
