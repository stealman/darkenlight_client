import { Constants, Mesh, ShaderMaterial, VertexBuffer, type Scene, type Vector3 } from '@babylonjs/core'
import { lightningNoise as noise } from './lightningRibbons'
import type { GroundHeight } from './lightningGroundSparks'

const COOLING_MS = 640

type GroundStrike = {end: Vector3, floor: number, startsAt: number, strength: number, seed: number}

export function createLightningScorchMarks(scene: Scene, strikes: readonly GroundStrike[], power: number, groundHeight: GroundHeight) {
    const positions: number[] = []
    const uvs: number[] = []
    const profiles: number[] = []
    const indices: number[] = []
    let endTime = 0

    for (const {end, floor, startsAt, strength, seed} of strikes) {
        const firstVertex = positions.length / 3
        const firstIndex = indices.length
        const angle = noise(seed + 83) * 2 * Math.PI
        const cos = Math.cos(angle), sin = Math.sin(angle)
        const radius = (0.09 + noise(seed + 84) * 0.05) * (0.8 + 0.2 * power)
        const acrossRadius = radius * (0.7 + noise(seed + 85) * 0.25)
        const grainSeed = noise(seed + 86)
        const valid: boolean[] = []
        for (let j = -1; j <= 1; j++) {
            for (let i = -1; i <= 1; i++) {
                const along = i * radius
                const across = j * acrossRadius
                const x = end.x + along * cos - across * sin
                const z = end.z + along * sin + across * cos
                const height = i === 0 && j === 0 ? floor : groundHeight(x, z)
                // Fit the patch to the local slope and drop triangles that would bridge a ledge.
                valid.push(height !== undefined && Math.abs(height - floor) < 0.2)
                positions.push(x, (height ?? floor) + 0.024, z)
                uvs.push(i * 0.5 + 0.5, j * 0.5 + 0.5)
                profiles.push(startsAt, strength * power, grainSeed, 1)
            }
        }
        for (let j = 0; j < 2; j++) {
            for (let i = 0; i < 2; i++) {
                const vertex = j * 3 + i
                if (valid[vertex] && valid[vertex + 3] && valid[vertex + 1]) {
                    indices.push(firstVertex + vertex, firstVertex + vertex + 3, firstVertex + vertex + 1)
                }
                if (valid[vertex + 1] && valid[vertex + 3] && valid[vertex + 4]) {
                    indices.push(firstVertex + vertex + 1, firstVertex + vertex + 3, firstVertex + vertex + 4)
                }
            }
        }
        if (firstIndex !== indices.length) endTime = Math.max(endTime, startsAt + COOLING_MS)
    }
    if (!indices.length) return undefined

    const mesh = new Mesh('lightningGroundEmbers', scene)
    mesh.isPickable = false
    mesh.setVerticesData(VertexBuffer.PositionKind, new Float32Array(positions))
    mesh.setVerticesData(VertexBuffer.UVKind, new Float32Array(uvs))
    mesh.setVerticesData(VertexBuffer.ColorKind, new Float32Array(profiles))
    mesh.setIndices(new Uint16Array(indices))
    const material = new ShaderMaterial('lightningCoolingEmbers', scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            attribute vec2 uv;
            attribute vec4 color;
            uniform mat4 worldViewProjection;
            varying vec2 markUV;
            varying vec3 profile;
            void main() {
                markUV = uv * 2.0 - 1.0;
                profile = color.rgb;
                gl_Position = worldViewProjection * vec4(position, 1.0);
            }`,
        fragmentSource: `
            precision highp float;
            varying vec2 markUV;
            varying vec3 profile;
            uniform float elapsed;

            float emberHash(vec2 p) {
                vec3 h = fract(p.xyx * 0.1031);
                h += dot(h, h.yzx + 33.33);
                return fract((h.x + h.y) * h.z);
            }

            float emberNoise(vec2 p) {
                vec2 cell = floor(p);
                vec2 t = smoothstep(0.0, 1.0, fract(p));
                return mix(mix(emberHash(cell), emberHash(cell + vec2(1.0, 0.0)), t.x),
                    mix(emberHash(cell + vec2(0.0, 1.0)), emberHash(cell + vec2(1.0)), t.x), t.y);
            }

            void main() {
                float age = (elapsed - profile.x) / ${COOLING_MS}.0;
                if (age < 0.0 || age >= 1.0) discard;
                vec2 noiseUV = markUV + vec2(profile.z * 7.0, profile.z * 13.0);
                float shape = emberNoise(noiseUV * 3.2);
                float grain = emberNoise(noiseUV * 14.0);
                float radius = length(markUV);
                float life = 1.0 - smoothstep(0.08, 1.0, age);
                float edge = 1.0 - smoothstep(0.32, 0.94, radius + (shape - 0.5) * 0.3);
                float core = 1.0 - smoothstep(0.04, 0.65, radius);
                float opacity = edge * life * mix(0.45, 1.0, core) * mix(0.72, 1.0, grain) * mix(0.46, 0.95, profile.y);
                gl_FragColor = vec4(0.90, 0.96, 1.0, opacity);
            }`,
    }, {attributes: ['position', 'uv', 'color'], uniforms: ['worldViewProjection', 'elapsed'], needAlphaBlending: true})
    material.alphaMode = Constants.ALPHA_ADD
    material.backFaceCulling = false
    material.disableDepthWrite = true
    material.setFloat('elapsed', 0)
    mesh.material = material

    return {
        endTime,
        update(age: number) { material.setFloat('elapsed', age) },
        dispose() {
            mesh.dispose()
            material.dispose()
        },
    }
}
