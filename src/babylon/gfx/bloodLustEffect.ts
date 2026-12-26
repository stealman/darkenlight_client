import {Color3, DynamicTexture, Mesh, MeshBuilder, ShaderMaterial, StandardMaterial, Vector3, type Scene, type TransformNode} from '@babylonjs/core'
import type {Monster} from '@/babylon/monsters/monster'
import type {MonsterEffect} from './characterEffect'
import {trackSpellGlowMesh, untrackSpellGlowMesh} from './spellGlowLayer'

type BloodLustMark = 'paw' | 'fangs'

// Draw one half and mirror it. The negative space in the middle frames the drop.
const outlines = {
    paw: [
        'M256 213 C220 213 213 257 185 281 C140 321 158 374 208 356 Q237 344 256 354',
        'M232 190 C203 200 178 140 210 86 Q212 111 235 135 Q255 176 232 190 Z',
        'M179 241 C155 267 110 223 113 165 Q121 182 155 193 Q189 209 179 241 Z',
    ],
    fangs: [
        'M256 144 Q213 144 150 111 Q113 139 118 186 Q155 164 198 180 L232 209 L242 181 L256 187',
        'M135 203 Q151 189 185 199 Q166 281 221 357 Q148 319 135 203 Z',
        'M198 204 L223 224 L214 260 Q199 241 198 204 Z',
    ],
}

// The whole pack shares one texture per symbol, owned by the scene.
const marks = new WeakMap<Scene, Partial<Record<BloodLustMark, DynamicTexture>>>()

function markTexture(scene: Scene, mark: BloodLustMark) {
    let cache = marks.get(scene)
    if (!cache) marks.set(scene, cache = {})
    if (cache[mark]) return cache[mark]
    const texture = new DynamicTexture('bloodLustSigil', 512, scene, true)
    texture.hasAlpha = true
    const ctx = texture.getContext() as CanvasRenderingContext2D
    ctx.clearRect(0, 0, 512, 512)
    const symbol = new Path2D()
    const accent = new Path2D('M256 379 l10 21 -10 26 -10 -26 Z')
    for (const sign of [-1, 1]) {
        const transform = new DOMMatrix([sign, 0, 0, 1, sign === 1 ? 0 : 512, 0])
        for (const path of outlines[mark]) symbol.addPath(new Path2D(path), transform)
        accent.addPath(new Path2D('M94 221 Q77 330 194 383 M80 272 l-10 18 15 13 Z M151 125 L143 88 L171 109'), transform)
    }
    const drop = new Path2D('M256 238 C248 266 215 301 256 316 C297 301 264 266 256 238 Z')
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.shadowColor = mark === 'paw' ? '#ff002299' : '#ff0022'
    for (const [width, blur, color] of [[22, 38, '#b30020'], [13, 17, '#ff102b'], [6, 6, '#fff0c8']] as const) {
        ctx.shadowBlur = mark === 'paw' ? blur * .55 : blur
        ctx.strokeStyle = ctx.fillStyle = color
        ctx.lineWidth = width
        ctx.stroke(symbol)
        ctx.fill(drop)
        ctx.lineWidth = width * .52
        ctx.stroke(accent)
    }
    ctx.restore()
    texture.update()
    cache[mark] = texture
    return texture
}

// Two tapering streams weave around the ankles, shedding tiny rising embers.
function createAura(scene: Scene) {
    const material = new ShaderMaterial('bloodLustAura', scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            attribute vec2 uv;
            uniform mat4 worldViewProjection;
            varying vec2 vUV;
            void main() {
                vUV = uv;
                gl_Position = worldViewProjection * vec4(position, 1.);
            }`,
        fragmentSource: `
            precision highp float;
            uniform float time;
            uniform float strength;
            varying vec2 vUV;
            float wisp(float angle, float y, float t) {
                float phase = angle * 2. + t;
                float crest = .19 + .085 * sin(phase * 2. - t) + .06 * cos(angle * 5. + t);
                float tail = pow(.5 + .5 * sin(phase), 2.);
                float d = abs(y - crest - .12 * tail) / (.018 + .048 * tail);
                return tail * (exp(-d*d) + .34 * exp(-.1*d*d));
            }
            void main() {
                float a = vUV.x * 6.283185;
                float y = vUV.y;
                float stream = wisp(a,y,time*3.) + .65*wisp(-a,y*1.6,time*2.2);
                vec2 dust = vec2(vUV.x * 27. + .55 * sin(a * 2. + y * 4. - time), y - time * .83);
                float seed = fract(sin(floor(dust.x) * 31.7) * 425.13);
                vec2 d = (fract(dust + vec2(0., seed)) - .5) * vec2(13., 28.);
                float sparks = exp(-dot(d,d)) * (1.-smoothstep(.2,.65+.35*seed,y));
                float glow = stream + sparks;
                float haze = .32 * exp(-4.*y) * (1. + .55 * sin(a*7. - time*5. - y*8.));
                vec3 tint = mix(vec3(.76,.002,.066),vec3(1.,.045,.085),smoothstep(.0,.45,glow));
                tint += vec3(.3,.54,.32) * smoothstep(.62,1.3,glow);
                gl_FragColor = vec4(tint, strength * smoothstep(0.,.09,y) * min(1., haze + glow));
            }`,
    }, {attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'time', 'strength'], needAlphaBlending: true})
    material.backFaceCulling = false
    return material
}

function smooth(value: number) {
    const t = Math.min(1, Math.max(0, value))
    return t * t * (3 - 2 * t)
}

export function createBloodLustEffect(scene: Scene, targets: {node: TransformNode, height: number, radiusScale?: number}[], mark: BloodLustMark) {
    const sigil = new StandardMaterial('bloodLustSigil', scene)
    sigil.diffuseTexture = markTexture(scene, mark)
    sigil.useAlphaFromDiffuseTexture = true
    sigil.disableLighting = true
    sigil.emissiveColor = Color3.White()
    sigil.backFaceCulling = false
    const aura = createAura(scene)
    const visuals = targets.map(({node, height, radiusScale = 1}) => {
        const icon = MeshBuilder.CreatePlane('bloodLustMark', {size: 1}, scene)
        icon.billboardMode = Mesh.BILLBOARDMODE_ALL
        icon.material = sigil
        const swirl = MeshBuilder.CreateCylinder('bloodLustWisp', {
            diameterTop: 1.08, diameterBottom: .78, height: .68, cap: Mesh.NO_CAP, tessellation: 48,
        }, scene)
        swirl.material = aura
        swirl.rotation.y = node.uniqueId * 2.4
        for (const mesh of [icon, swirl]) {
            mesh.isPickable = false
            trackSpellGlowMesh(mesh)
        }
        return {node, height, icon, swirl, radiusScale}
    })
    return {
        update(seconds: number, remaining: number, symbol: BloodLustMark, atFeet: boolean) {
            if (symbol !== mark) {
                mark = symbol
                sigil.diffuseTexture = markTexture(scene, mark)
            }
            const fade = smooth(remaining / .5)
            const settle = smooth((seconds - 1.25) / .52)
            const pulse = seconds < 1.4 ? Math.sin(Math.PI * seconds / .7) ** 2 : 0
            const breath = Math.sin(seconds * 3.8)
            const size = (.68 + pulse * .36) * (1 - settle) + (.39 + .018 * breath) * settle
            sigil.alpha = fade * smooth(seconds / .1) * (atFeet ? 1 - settle : 1)
                * ((.56 + .44 * pulse) * (1 - settle) + .92 * settle)
            aura.setFloat('time', seconds)
            const rise = smooth((seconds - 1) / .65)
            aura.setFloat('strength', fade * rise * (.89 + .1 * breath))
            for (const {node, height, icon, swirl, radiusScale} of visuals) {
                const position = node.getAbsolutePosition()
                icon.setEnabled(sigil.alpha > 0)
                icon.position.copyFrom(position)
                icon.position.y += height + .33 - settle * .18 + .035 * breath
                icon.scaling.setAll(size)
                swirl.setEnabled(atFeet && rise > 0)
                swirl.position.copyFrom(position)
                swirl.position.y += .34 * rise
                swirl.scaling.set(radiusScale, rise, radiusScale)
            }
        },
        dispose() {
            for (const {icon, swirl} of visuals) {
                untrackSpellGlowMesh(icon)
                untrackSpellGlowMesh(swirl)
                icon.dispose()
                swirl.dispose()
            }
            sigil.dispose()
            aura.dispose()
        },
    }
}

export class BloodLustEffect implements MonsterEffect {
    readonly positionOffset = Vector3.Zero()
    private visual?: ReturnType<typeof createBloodLustEffect>
    private visibleAt = 0

    constructor(readonly target: Monster) {}

    onStart(actualTime: number) {
        const node = this.target.getEffectAnchorNode()
        if (!node) return
        this.visibleAt = actualTime
        // Leave space for the temporary monster name below the pulse.
        this.visual = createBloodLustEffect(node.getScene(), [{
            node, height: this.target.getModelHeight() + .4, radiusScale: Math.max(.7, this.target.getBoxSize() / .6),
        }], 'paw')
    }

    onUpdate(actualTime: number) {
        const start = this.target.bloodLustStartedAt || this.visibleAt - 2000
        // Only the simulation ends the buff, including after a refresh or a pause.
        this.visual?.update(Math.max(0, actualTime - start) / 1000, Infinity, 'paw', true)
    }

    isFinished() { return false }

    onEnd() {
        this.visual?.dispose()
        this.visual = undefined
    }
}
