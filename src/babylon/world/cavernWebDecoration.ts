import {
    LinesMesh, Mesh, MeshBuilder, PointLight, ShaderMaterial, ShadowGenerator, SpotLight, TransformNode, Vector3, Vector4,
} from '@babylonjs/core'
import type {CavernLayout} from '@/babylon/world/rockyCavernSurface'
import {terrainNoiseShader} from './terrainNoiseShader'
import {createWebRemnantMesh, sampleCavernWebRemnants, submitWebRemnants, type WebRemnantInstances} from './cavernWebRemnants'
import {
    appendCavernWebCluster, cavernWebRandom, type CavernWebHeightAt, type CavernWebPoint,
} from './cavernWebGeometry'

export interface CavernWebPreviewOptions {
    clusters: number
    scale: number
    strandDensity: number
}

type Candidate = {x: number; z: number; wallX: number; wallZ: number; score: number}

const directions = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const
const isFloor = (tile: CavernLayout['tiles'][number][number] | undefined) => typeof tile === 'number'
const WEB_LIGHT_COUNT = 4

export function createCavernWebMaterial(parent: TransformNode, priorityLight?: PointLight | SpotLight, ribbons = false) {
    const scene = parent.getScene()
    const generator = priorityLight?.getShadowGenerator()
    const shadow = generator instanceof ShadowGenerator && generator.usePercentageCloserFiltering ? generator : undefined
    const material = new ShaderMaterial('cavernWebMaterial', scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            uniform mat4 world;
            uniform mat4 worldViewProjection;
            varying vec3 vPositionW;
            varying float vWebDust;
            ${ribbons ? 'attribute vec2 webCoverage; attribute vec4 webSediment; varying vec2 vWebCoverage; varying vec4 vWebSediment;' : ''}
            void main() {
                ${ribbons ? 'vWebCoverage = webCoverage; vWebSediment = webSediment;' : ''}
                vPositionW = (world * vec4(position, 1.0)).xyz;
                // Stable patches of dust across neighboring strands, with finer variation along them.
                float warp = sin(dot(position, vec3(-2.2, 4.0, 3.1)));
                float patches = sin(dot(position, vec3(5.1, 3.7, -4.6)) + 0.8 * warp);
                float fibers = sin(dot(position, vec3(17.3, -11.9, 15.7)));
                vWebDust = smoothstep(0.19, 0.77, 0.53 + 0.34 * patches + 0.13 * fibers);
                gl_Position = worldViewProjection * vec4(position, 1.0);
            }
        `,
        fragmentSource: `
            precision highp float;
            varying vec3 vPositionW;
            varying float vWebDust;
            ${ribbons ? `varying vec2 vWebCoverage; varying vec4 vWebSediment; ${terrainNoiseShader}` : ''}
            ${Array.from({length: WEB_LIGHT_COUNT}, (_, i) => `
                uniform vec4 webLight${i};
                uniform vec4 webLightColor${i};
                uniform vec4 webCone${i};`).join('')}
            ${shadow ? `
            uniform mat4 lightMatrix0;
            uniform highp sampler2DShadow shadowTexture0;
            uniform float webShadowDarkness;
            float personalVisibility() {
                if (webShadowDarkness >= 1.0) return 1.0;
                vec4 projected = lightMatrix0 * vec4(vPositionW, 1.0);
                if (projected.w <= 0.0) return 0.0;
                vec3 uv = projected.xyz / projected.w * 0.5 + 0.5;
                #ifdef IS_NDC_HALF_ZRANGE
                    uv.z = projected.z / projected.w;
                #endif
                return mix(webShadowDarkness, 1.0, texture(shadowTexture0, uv));
            }` : ''}
            // Match the cavern's standard distance and spotlight falloff.
            vec3 webLightAt(vec4 source, vec4 color, vec4 cone, inout float nearby) {
                vec3 delta = vPositionW - source.xyz;
                float dist = length(delta);
                if (dist >= source.w) return vec3(0.0);
                float falloff = 1.0 - dist / source.w;
                if (color.a > 0.0) {
                    // Nearby rock scatters some light even when the beam turns away.
                    // Let the strongest local source set the floor so it never stacks.
                    float spill = 1.0 - smoothstep(0.29, 0.57, dist / source.w);
                    nearby = max(nearby, spill * max(color.r, max(color.g, color.b)));
                    float cosine = dot(delta / max(dist, 0.0001), cone.xyz);
                    if (cosine < cone.w) return vec3(0.0);
                    falloff *= pow(max(0.0, cosine), color.a);
                }
                return color.rgb * falloff;
            }
            void main() {
                vec3 coloredLighting = vec3(0.0);
                float nearby = 0.0;
                ${Array.from({length: WEB_LIGHT_COUNT}, (_, i) =>
                    `coloredLighting += webLightAt(webLight${i}, webLightColor${i}, webCone${i}, nearby)${shadow && i === 0 ? ' * personalVisibility()' : ''};`).join('\n')}
                float luminance = dot(coloredLighting, vec3(0.2126, 0.7152, 0.0722));
                float illumination = smoothstep(0.01, 0.50, luminance);
                // In indirect light retain the silk colour at lower opacity.
                float indirect = clamp(nearby, 0.0, 1.0) * (1.0 - illumination);
                float brightness = illumination + 0.68 * indirect;
                float visibility = illumination + 0.35 * indirect;
                ${ribbons ? `
                    if (vWebCoverage.x < 0.0) {
                        gl_FragColor = vec4(0.018, 0.013, 0.011, -vWebCoverage.x);
                    } else {
                        vec2 silkSurface = vPositionW.xz + vPositionW.y * vec2(0.61, 0.73)
                            + vWebSediment.a * vec2(43.1, 21.7);
                        float grit = terrainProceduralNoise(silkSurface * 48.0);
                        float clumps = terrainProceduralNoise(silkSurface * 11.0);
                        float dirtPatch = terrainProceduralNoise(silkSurface * 3.2 + vec2(clumps * 0.83, vWebDust * 0.4));
                        float grime = smoothstep(0.32, 0.70, dirtPatch * 0.72 + clumps * 0.21 + grit * 0.07);
                        vec3 thread = mix(vec3(0.71, 0.65, 0.55), vWebSediment.rgb * (0.50 + grit * 0.42),
                            0.38 + grime * 0.60);
                        vec3 dustySilk = thread * (0.21 + brightness * 0.98) * (0.77 + grit * 0.44);
                        float tears = smoothstep(0.09, 0.69, clumps * 0.55 + grit * 0.45);
                        float coverage = vWebCoverage.x * (1.0 - abs(vWebCoverage.y));
                        gl_FragColor = vec4(dustySilk,
                            coverage * (0.12 + visibility * 0.64) * (0.38 + tears * 0.45 + grime * 0.17));
                    }` : `
                    vec3 silk = mix(vec3(0.66, 0.64, 0.60), vec3(0.53, 0.51, 0.47), vWebDust);
                    vec3 tint = mix(vec3(1.0), coloredLighting / max(0.01, luminance), 0.18 * illumination);
                    vec3 webColor = mix(vec3(0.065, 0.058, 0.050), silk * tint, brightness);
                    float opacity = (0.04 + visibility * 0.33) * mix(0.90, 0.77, vWebDust);
                    gl_FragColor = vec4(webColor, opacity);`}
            }
        `,
    }, {
        attributes: ribbons ? ['position', 'webCoverage', 'webSediment'] : ['position'],
        uniforms: ['world', 'worldViewProjection',
            ...(shadow ? ['lightMatrix0', 'webShadowDarkness'] : []),
            ...Array.from({length: WEB_LIGHT_COUNT}, (_, i) => [`webLight${i}`, `webLightColor${i}`, `webCone${i}`]).flat()],
        samplers: shadow ? ['shadowTexture0'] : [],
        needAlphaBlending: true,
    })
    material.backFaceCulling = false
    material.disableDepthWrite = true
    const lightData = Array.from({length: WEB_LIGHT_COUNT}, () => new Vector4())
    const lightColor = Array.from({length: WEB_LIGHT_COUNT}, () => new Vector4())
    const cones = Array.from({length: WEB_LIGHT_COUNT}, () => new Vector4())
    const direction = new Vector3()
    const lights: Array<PointLight | SpotLight> = []
    const distances: number[] = []
    material.onBindObservable.add(mesh => {
        lights.length = distances.length = 0
        const center = mesh.getBoundingInfo().boundingSphere.centerWorld
        if (priorityLight?.isEnabled() && priorityLight.range > 0) {
            priorityLight.computeTransformedInformation()
            lights.push(priorityLight)
            distances.push(Vector3.DistanceSquared(center, priorityLight.getAbsolutePosition()))
        }
        for (const light of scene.lights) {
            if (light === priorityLight || !light.isEnabled()
                || !(light instanceof PointLight || light instanceof SpotLight) || light.range <= 0 || light.intensity <= 0) continue
            light.computeTransformedInformation()
            const distance = Vector3.DistanceSquared(center, light.getAbsolutePosition())
            let index = lights[0] === priorityLight ? 1 : 0
            while (index < distances.length && distances[index] <= distance) index++
            if (index >= WEB_LIGHT_COUNT) continue
            distances.splice(index, 0, distance)
            lights.splice(index, 0, light)
            if (lights.length > WEB_LIGHT_COUNT) { lights.pop(); distances.pop() }
        }
        const effect = material.getEffect()
        if (shadow && effect) {
            shadow.bindShadowLight('0', effect)
            const active = lights[0] === priorityLight && priorityLight?.shadowEnabled && scene.shadowsEnabled
            effect.setFloat('webShadowDarkness', active ? shadow.getDarkness() : 1)
        }
        for (let i = 0; i < WEB_LIGHT_COUNT; i++) {
            const light = lights[i]
            if (light) {
                const position = light.getAbsolutePosition()
                const strength = Math.min(1, light.intensity / (light instanceof PointLight ? 20 : 3.5))
                lightData[i].set(position.x, position.y, position.z, light.range)
                const spot = light instanceof SpotLight
                if (spot) {
                    Vector3.NormalizeToRef(light.getShadowDirection(), direction)
                    cones[i].set(direction.x, direction.y, direction.z, Math.cos(light.angle / 2))
                }
                lightColor[i].set(light.diffuse.r * strength, light.diffuse.g * strength, light.diffuse.b * strength,
                    spot ? Math.max(0.0001, light.exponent) : 0)
            } else {
                lightData[i].set(0, 0, 0, 0)
                lightColor[i].set(0, 0, 0, 0)
            }
            effect?.setVector4(`webLight${i}`, lightData[i])
            effect?.setVector4(`webLightColor${i}`, lightColor[i])
            effect?.setVector4(`webCone${i}`, cones[i])
        }
    })
    return material
}

function findCandidates(layout: CavernLayout, count: number) {
    const candidates: Candidate[] = []
    for (let x = 1; x < layout.tiles.length - 1; x++) for (let z = 1; z < layout.tiles[x].length - 1; z++) {
        if (!isFloor(layout.tiles[x][z])) continue
        let wallX = 0, wallZ = 0, walls = 0
        for (const [dx, dz] of directions) {
            if (layout.tiles[x + dx]?.[z + dz] !== 'VOID') continue
            wallX += dx
            wallZ += dz
            walls++
        }
        const length = Math.hypot(wallX, wallZ)
        if (!length) continue
        candidates.push({
            x, z, wallX: wallX / length, wallZ: wallZ / length,
            score: walls * 0.32 + cavernWebRandom(layout.seed, x, z),
        })
    }
    candidates.sort((a, b) => b.score - a.score)
    const selected: Candidate[] = []
    for (const candidate of candidates) {
        if (selected.some(other => Math.hypot(candidate.x - other.x, candidate.z - other.z) < 3.15)) continue
        selected.push(candidate)
        if (selected.length >= count) break
    }
    return selected
}

const toVectorLines = (lines: CavernWebPoint[][]) => lines.map(line => line.map(point => new Vector3(point.x, point.y, point.z)))

export class CavernWebDecorationPreview {
    private mesh?: LinesMesh
    private remnants?: Mesh
    private readonly material: ShaderMaterial

    constructor(private readonly parent: TransformNode) {
        this.material = createCavernWebMaterial(parent)
    }

    render(layout: CavernLayout, heightAt: CavernWebHeightAt, options: CavernWebPreviewOptions) {
        this.mesh?.dispose(false, false, true)
        this.mesh = undefined
        this.remnants?.setEnabled(false)
        if (options.clusters <= 0) return 0
        const lines: CavernWebPoint[][] = []
        const remnants: WebRemnantInstances = {matrices: [], colors: []}
        const candidates = findCandidates(layout, options.clusters)
        let rendered = 0
        for (const [index, candidate] of candidates.entries()) {
            const floorY = heightAt(candidate.x - candidate.wallX * 0.28, candidate.z - candidate.wallZ * 0.28)
                ?? heightAt(candidate.x, candidate.z)
            if (floorY === undefined) continue
            const firstLine = lines.length
            appendCavernWebCluster(lines, heightAt, {
                x: candidate.x, y: floorY + 0.04, z: candidate.z, yaw: Math.atan2(candidate.wallZ, candidate.wallX),
                scale: options.scale, density: options.strandDensity, seed: layout.seed, salt: index,
            })
            if (lines.length === firstLine) continue
            rendered++
            const salt = Math.floor(cavernWebRandom(layout.seed, candidate.x, candidate.z) * 0x7fffffff)
            sampleCavernWebRemnants(lines, firstLine, lines.length, layout.seed, salt, remnants)
        }
        if (!lines.length) return 0
        const mesh = this.mesh = MeshBuilder.CreateLineSystem('cavernWebPreview',
            {lines: toVectorLines(lines), material: this.material}, this.parent.getScene())
        mesh.parent = this.parent
        mesh.isPickable = false
        mesh.alphaIndex = 8
        mesh.alwaysSelectAsActiveMesh = true
        if (remnants.matrices.length && !this.remnants) {
            this.remnants = createWebRemnantMesh(this.parent.getScene(), 'cavernWebPreviewRemnants')
            this.remnants.parent = this.parent
        }
        if (this.remnants) submitWebRemnants(this.remnants, remnants)
        return rendered
    }

    setEnabled(enabled: boolean) {
        this.mesh?.setEnabled(enabled)
        if (this.remnants) this.remnants.setEnabled(enabled && this.mesh !== undefined && this.remnants.thinInstanceCount > 0)
    }

    dispose() {
        this.mesh?.dispose(false, false, true)
        this.remnants?.dispose(false, false)
        this.mesh = this.remnants = undefined
        this.material.dispose()
    }
}
