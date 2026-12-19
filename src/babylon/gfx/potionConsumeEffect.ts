import { Color3, Color4, Constants, Mesh, MeshBuilder, ParticleSystem, ShaderMaterial, Texture } from '@babylonjs/core'
import { AnchoredEffect, type EffectTarget } from '@/babylon/gfx/characterEffect'
import { trackSpellGlowMesh, untrackSpellGlowMesh } from '@/babylon/gfx/spellGlowLayer'
import { Renderer } from '@/babylon/scene/renderer'

const RISE_MS = 850
const TAIL_MS = 600
// The shader and the particles follow the same pair of helices.
const TWIST = 6.8
const TURN = 1.9
const BASE_RADIUS = 0.74
const TOP_RADIUS = 0.47

function potionColor(attribute: string) {
    switch (attribute) {
        case 'HP': return new Color3(1, 0.075, 0.22)
        case 'MP': return new Color3(0.08, 0.42, 1)
        case 'ST': return new Color3(1, 0.42, 0.035)
        // Nearby characters' potion messages omit the restored attribute.
        default: return new Color3(0.36, 0.88, 1)
    }
}

function createSwirl(emitter: Mesh, tint: Color3) {
    const material = new ShaderMaterial('potionSwirl', emitter.getScene(), {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            uniform mat4 worldViewProjection;
            varying vec3 local;
            void main() {
                local = position;
                gl_Position = worldViewProjection * vec4(position, 1.0);
            }`,
        fragmentSource: `
            precision highp float;
            varying vec3 local;
            uniform float rise;
            uniform vec3 tint;
            void main() {
                float height = local.y * 0.5 + 0.5;
                float behind = rise - height;
                float fade = smoothstep(0.0, 0.10, rise) * (1.0 - smoothstep(0.82, 1.29, rise));
                float trail = smoothstep(-0.06, 0.06, behind) * (1.0 - smoothstep(0.06, 0.53, behind));
                float angle = ${TWIST} * height + ${TURN} * rise;
                float d = dot(normalize(local.xz), vec2(-sin(angle), cos(angle)));
                float core = 1.0 - smoothstep(0.02, 0.13, abs(d));
                float halo = pow(max(0.0, 1.0 - abs(d)), 3.0);
                float strand = 1.0 - smoothstep(0.0, 0.06, abs(d - 0.23 - 0.1 * sin(18.0 * height)));
                float head = 1.0 - smoothstep(0.0, 0.10, abs(behind - 0.055));
                float pulse = (1.0 - smoothstep(0.0, 0.13, abs(height - rise * 0.34)))
                    * (1.0 - smoothstep(0.08, 0.54, rise));
                float light = trail * (0.52 * core + 0.62 * halo + 0.34 * strand + head * halo);
                vec3 color = mix(tint, vec3(1.0), core * (0.36 + 0.54 * head));
                gl_FragColor = vec4(color, fade * (light + 0.45 * pulse));
            }`,
    }, { attributes: ['position'], uniforms: ['worldViewProjection', 'rise', 'tint'], needAlphaBlending: true })
    material.setColor3('tint', tint)
    material.setFloat('rise', 0)
    material.alphaMode = Constants.ALPHA_ADD
    material.disableDepthWrite = true
    material.backFaceCulling = false
    emitter.material = material
    emitter.isPickable = false
    trackSpellGlowMesh(emitter)
    return material
}

export class PotionConsumeEffect extends AnchoredEffect {
    private startTime = 0
    private rise = 0
    private swirl?: Mesh
    private material?: ShaderMaterial
    private readonly particles: ParticleSystem[] = []
    private readonly tint: Color3

    constructor(target: EffectTarget, attribute: string) {
        super(target)
        this.tint = potionColor(attribute)
    }

    onStart(actualTime: number) {
        this.startTime = actualTime
        super.onStart(actualTime)
    }

    isFinished(actualTime: number) {
        return actualTime - this.startTime >= RISE_MS + TAIL_MS
    }

    protected ensureEffect(actualTime: number) {
        const scene = Renderer.scene
        if (this.swirl || !scene || !this.target.isEffectVisible() || actualTime - this.startTime >= RISE_MS) return
        const anchor = this.getOrCreateEmitter('potionAnchor')
        if (!anchor) return

        const swirl = this.swirl = MeshBuilder.CreateCylinder('potionSwirl', {
            height: 2, diameterBottom: BASE_RADIUS * 2, diameterTop: TOP_RADIUS * 2, tessellation: 64, cap: Mesh.NO_CAP,
        }, scene)
        swirl.parent = anchor
        swirl.position.y = 1.04
        this.material = createSwirl(swirl, this.tint)
        for (const star of [false, true]) {
            const sparks = new ParticleSystem(star ? 'potionStars' : 'potionMotes', star ? 24 : 96, scene)
            sparks.emitter = swirl
            sparks.isLocal = true
            sparks.particleTexture = new Texture(star ? 'images/gfx/flare-star.png' : 'images/gfx/flare.png', scene)
            sparks.blendMode = ParticleSystem.BLENDMODE_ADD
            sparks.startPositionFunction = (_, position) => {
                const height = Math.max(0, this.rise - Math.random() * 0.16)
                const angle = TWIST * height + TURN * this.rise + (Math.random() < 0.5 ? Math.PI : 0) + Math.random() - 0.5
                const radius = BASE_RADIUS + (TOP_RADIUS - BASE_RADIUS) * height + Math.random() * 0.18
                position.set(Math.cos(angle) * radius, height * 2 - 1, Math.sin(angle) * radius)
            }
            sparks.direction1.set(-0.36, 0.32, -0.36)
            sparks.direction2.set(0.36, 1.12, 0.36)
            sparks.minLifeTime = 0.31
            sparks.maxLifeTime = TAIL_MS / 1000
            sparks.addSizeGradient(0, 0.02)
            sparks.addSizeGradient(0.23, star ? 0.24 : 0.065, star ? 0.43 : 0.14)
            sparks.addSizeGradient(1, 0)
            sparks.addColorGradient(0, new Color4(1, 1, 1, 1))
            sparks.addColorGradient(0.46, Color4.FromColor3(Color3.Lerp(this.tint, Color3.White(), star ? 0.65 : 0.2)))
            sparks.addColorGradient(1, Color4.FromColor3(this.tint, 0))
            sparks.emitRate = star ? 29 : 135
            sparks.updateSpeed = 1 / 60
            sparks.start()
            this.particles.push(sparks)
        }
    }

    protected afterEffectUpdate(actualTime: number) {
        this.rise = (actualTime - this.startTime) / RISE_MS
        this.material?.setFloat('rise', this.rise)
        if (this.rise >= 1) this.stopParticleSystems()
    }

    protected stopParticleSystems() {
        for (const sparks of this.particles) sparks.stop()
    }

    protected disposeParticleSystems() {
        for (const sparks of this.particles) sparks.dispose()
        this.particles.length = 0
        if (this.swirl) {
            untrackSpellGlowMesh(this.swirl)
            this.swirl.dispose()
            this.swirl = undefined
        }
        this.material?.dispose()
        this.material = undefined
    }
}
