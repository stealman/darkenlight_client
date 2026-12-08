import {
    LinesMesh, Mesh, MeshBuilder, PointLight, ShaderMaterial, SpotLight, TransformNode, Vector3, Vector4,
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
    const material = new ShaderMaterial('cavernWebMaterial', scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            uniform mat4 world;
            uniform mat4 worldViewProjection;
            varying vec3 vPositionW;
            varying float vWebDust;
            ${ribbons ? 'attribute float webCoverage; attribute vec4 webSediment; varying float vWebCoverage; varying vec4 vWebSediment;' : ''}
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
            ${ribbons ? `varying float vWebCoverage; varying vec4 vWebSediment; ${terrainNoiseShader}` : ''}
            ${Array.from({length: WEB_LIGHT_COUNT}, (_, i) => `
                uniform vec4 webLight${i};
                uniform vec4 webLightColor${i};`).join('')}
            float webLightFalloff(vec4 lightData) {
                if (lightData.w <= 0.0) return 0.0;
                float distanceToLight = distance(vPositionW, lightData.xyz);
                float falloff = 1.0 - smoothstep(lightData.w * 0.18, lightData.w, distanceToLight);
                return falloff * falloff;
            }
            void main() {
                vec3 coloredLighting = vec3(0.0);
                ${Array.from({length: WEB_LIGHT_COUNT}, (_, i) =>
                    `coloredLighting += webLightColor${i}.rgb * webLightColor${i}.a * webLightFalloff(webLight${i});`).join('\n')}
                float luminance = dot(coloredLighting, vec3(0.2126, 0.7152, 0.0722));
                float illumination = clamp(luminance * 1.38, 0.0, 1.0);
                vec3 darkWeb = mix(vec3(0.050, 0.047, 0.042), vec3(0.034, 0.032, 0.029), vWebDust);
                vec3 litWeb = mix(vec3(0.55, 0.54, 0.52), vec3(0.47, 0.445, 0.415), vWebDust);
                vec3 warmTint = mix(vec3(illumination), coloredLighting, 0.08);
                vec3 webColor = mix(darkWeb, litWeb * (vec3(0.76) + warmTint * 0.14), smoothstep(0.05, 0.88, illumination));
                float opacity = clamp(0.028 + illumination * 0.31, 0.025, 0.34) * mix(0.90, 0.77, vWebDust);
                ${ribbons ? `
                    if (vWebCoverage < 0.0) {
                        gl_FragColor = vec4(0.018, 0.013, 0.011, -vWebCoverage);
                    } else {
                        vec2 silkSurface = vPositionW.xz + vPositionW.y * vec2(0.61, 0.73)
                            + vWebSediment.a * vec2(43.1, 21.7);
                        float grit = terrainProceduralNoise(silkSurface * 48.0);
                        float clumps = terrainProceduralNoise(silkSurface * 11.0);
                        float dirtPatch = terrainProceduralNoise(silkSurface * 3.2 + vec2(clumps * 0.83, vWebDust * 0.4));
                        float grime = smoothstep(0.32, 0.70, dirtPatch * 0.72 + clumps * 0.21 + grit * 0.07);
                        vec3 thread = mix(vec3(0.71, 0.65, 0.55), vWebSediment.rgb * (0.50 + grit * 0.42),
                            0.38 + grime * 0.60);
                        vec3 dustySilk = thread * (0.47 + illumination * 0.72) * (0.77 + grit * 0.44);
                        float tears = smoothstep(0.09, 0.69, clumps * 0.55 + grit * 0.45);
                        gl_FragColor = vec4(dustySilk,
                            vWebCoverage * (0.27 + illumination * 0.49) * (0.38 + tears * 0.45 + grime * 0.17));
                    }` : 'gl_FragColor = vec4(webColor, opacity);'}
            }
        `,
    }, {
        attributes: ribbons ? ['position', 'webCoverage', 'webSediment'] : ['position'],
        uniforms: ['world', 'worldViewProjection',
            ...Array.from({length: WEB_LIGHT_COUNT}, (_, i) => [`webLight${i}`, `webLightColor${i}`]).flat()],
        needAlphaBlending: true,
    })
    material.backFaceCulling = false
    material.disableDepthWrite = true
    const lightData = Array.from({length: WEB_LIGHT_COUNT}, () => new Vector4())
    const lightColor = Array.from({length: WEB_LIGHT_COUNT}, () => new Vector4())
    const lights: Array<PointLight | SpotLight> = []
    const distances: number[] = []
    material.onBindObservable.add(mesh => {
        lights.length = distances.length = 0
        const center = mesh.getBoundingInfo().boundingSphere.centerWorld
        if (priorityLight?.isEnabled() && priorityLight.range > 0) {
            lights.push(priorityLight)
            distances.push(Vector3.DistanceSquared(center, priorityLight.getAbsolutePosition()))
        }
        for (const light of scene.lights) {
            if (light === priorityLight || !light.isEnabled()
                || !(light instanceof PointLight || light instanceof SpotLight) || light.range <= 0) continue
            const distance = Vector3.DistanceSquared(center, light.getAbsolutePosition())
            let index = lights[0] === priorityLight ? 1 : 0
            while (index < distances.length && distances[index] <= distance) index++
            if (index >= WEB_LIGHT_COUNT) continue
            distances.splice(index, 0, distance)
            lights.splice(index, 0, light)
            if (lights.length > WEB_LIGHT_COUNT) { lights.pop(); distances.pop() }
        }
        const effect = material.getEffect()
        for (let i = 0; i < WEB_LIGHT_COUNT; i++) {
            const light = lights[i]
            if (light) {
                const position = light.getAbsolutePosition()
                const strength = Math.min(1, light.intensity / (light instanceof PointLight ? 20 : 3.5))
                lightData[i].set(position.x, position.y, position.z, light.range)
                lightColor[i].set(light.diffuse.r, light.diffuse.g, light.diffuse.b, strength * 0.82)
            } else {
                lightData[i].set(0, 0, 0, 0)
                lightColor[i].set(0, 0, 0, 0)
            }
            effect?.setVector4(`webLight${i}`, lightData[i])
            effect?.setVector4(`webLightColor${i}`, lightColor[i])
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
        for (const [index, candidate] of candidates.entries()) {
            const floorY = heightAt(candidate.x - candidate.wallX * 0.28, candidate.z - candidate.wallZ * 0.28)
                ?? heightAt(candidate.x, candidate.z)
            if (floorY === undefined) continue
            const firstLine = lines.length
            appendCavernWebCluster(lines, heightAt, {
                x: candidate.x, y: floorY + 0.04, z: candidate.z, yaw: Math.atan2(candidate.wallZ, candidate.wallX),
                scale: options.scale, density: options.strandDensity, seed: layout.seed, salt: index,
            })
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
        return candidates.length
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
