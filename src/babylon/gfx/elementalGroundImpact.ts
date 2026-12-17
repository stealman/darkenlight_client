import { Constants, Mesh, ShaderMaterial, VertexBuffer, type Scene, type Vector3 } from '@babylonjs/core'
import { createGroundFire, type ParticleElement } from './elementalWeaponParticles'
import type { GroundHeight } from './lightningGroundSparks'

const groundProfiles = {
    fire: {style: 0, reach: 1.08, duration: 620},
    water: {style: 1, reach: 1.04, duration: 820},
    nature: {style: 2, reach: 1.33, duration: 980},
}
const GRID_SIZE = 5

export function createElementalGroundImpact(scene: Scene, element: ParticleElement, center: Vector3, boxSize: number,
                                           power: number, groundHeight: GroundHeight) {
    const floor = groundHeight(center.x, center.z)
    if (floor === undefined || Math.abs(floor - center.y) > 0.7) return undefined
    const profile = groundProfiles[element]
    const extent = profile.reach * (.72 + .28 * power) * (.73 + Math.min(boxSize, 1.4) * .34)
    const positions = new Float32Array(GRID_SIZE * GRID_SIZE * 3)
    const uvs = new Float32Array(GRID_SIZE * GRID_SIZE * 2)
    const valid: boolean[] = []
    const indices: number[] = []
    for (let z = 0; z < GRID_SIZE; z++) {
        for (let x = 0; x < GRID_SIZE; x++) {
            const u = x / (GRID_SIZE - 1), v = z / (GRID_SIZE - 1)
            const worldX = center.x + (u * 2 - 1) * extent
            const worldZ = center.z + (v * 2 - 1) * extent
            const y = groundHeight(worldX, worldZ)
            const point = z * GRID_SIZE + x
            valid.push(y !== undefined && Math.abs(y - floor) < .44)
            positions.set([worldX, (y ?? floor) + .025, worldZ], point * 3)
            uvs.set([u, v], point * 2)
            if (x === 0 || z === 0) continue
            const left = point - 1, above = point - GRID_SIZE, corner = above - 1
            if (valid[corner] && valid[left] && valid[above]) indices.push(corner, left, above)
            if (valid[above] && valid[left] && valid[point]) indices.push(above, left, point)
        }
    }
    if (!indices.length) return undefined

    const mesh = new Mesh(`elementalImpactGround-${element}`, scene)
    mesh.isPickable = false
    mesh.setVerticesData(VertexBuffer.PositionKind, positions)
    mesh.setVerticesData(VertexBuffer.UVKind, uvs)
    mesh.setIndices(new Uint16Array(indices))
    const material = new ShaderMaterial(`elementalImpactGround-${element}`, scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            attribute vec2 uv;
            uniform mat4 worldViewProjection;
            varying vec2 targetUV;
            void main() {
                targetUV = (uv - .5) * 2.0;
                gl_Position = worldViewProjection * vec4(position, 1.0);
            }`,
        fragmentSource: `
            precision highp float;
            varying vec2 targetUV;
            uniform float progress;
            uniform float power;
            uniform float seed;

            float hash(vec2 p) {
                vec3 h = fract(p.xyx * 0.1031);
                h += dot(h, h.yzx + 33.33);
                return fract((h.x + h.y) * h.z);
            }

            float noise(vec2 p) {
                vec2 cell = floor(p);
                vec2 t = smoothstep(0.0, 1.0, fract(p));
                return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), t.x),
                    mix(hash(cell + vec2(0.0, 1.0)), hash(cell + 1.0), t.x), t.y);
            }

            void main() {
                float fade = 1.0 - smoothstep(.18, 1.0, progress);
                float r = length(targetUV);
                vec2 uv = targetUV + vec2(seed, seed * .37);
                float coarse = noise(uv * 5.2);
                float fine = noise(uv * 19.0);
                float a = atan(targetUV.y, targetUV.x + .00001) + seed;
                vec3 color;
                float alpha;
                if (${profile.style} == 0) {
                    float edge = 1.0 - smoothstep(.36, 1.0, r + (coarse - .5) * .32);
                    float patches = smoothstep(.33, .77, coarse) * (.36 + .64 * fine);
                    float heat = patches * (1.0 - smoothstep(.18, .71, progress));
                    color = mix(vec3(.91, .17, .024), vec3(1.0, .61, .20), heat);
                    alpha = (.24 * edge * patches + .08 * exp(-r * 5.3)) * fade * fade;
                } else if (${profile.style} == 1) {
                    float fans = pow(.5 + .5 * cos(a * 13.0 + coarse * 2.4), 11.0);
                    float flecks = smoothstep(.56, .76, fine) * smoothstep(.23, .6, coarse);
                    float edge = 1.0 - smoothstep(.44, .96, r + (coarse - .5) * .32);
                    float crust = edge * (fans * .65 + flecks * .55 + .07);
                    float core = exp(-12.0 * r * r) * (1.0 - smoothstep(0.0, .37, progress));
                    color = mix(vec3(.23, .65, .94), vec3(.82, .97, 1.0), clamp(core + fans * .35, 0.0, 1.0));
                    alpha = (.53 * crust + .46 * core) * fade;
                } else {
                    float reach = .37 + .43 * smoothstep(.0, .50, progress);
                    float liquidEdge = r + (coarse - .5) * .31 + .045 * sin(a * 9.0);
                    float puddle = 1.0 - smoothstep(reach - .14, reach, liquidEdge);
                    float lip = smoothstep(reach - .25, reach - .10, liquidEdge) * puddle;
                    float specks = smoothstep(.59, .82, fine) * (.65 + .35 * sin(coarse * 60.0 + progress * 16.0));
                    color = mix(vec3(.14, .29, .046), vec3(.67, .92, .17), clamp(lip * .60 + specks * .57, 0.0, 1.0));
                    alpha = puddle * (.23 + .20 * lip + .25 * specks) * fade;
                }
                gl_FragColor = vec4(color, alpha * smoothstep(.0, .065, progress) * power);
            }`,
    }, {attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'progress', 'power', 'seed'], needAlphaBlending: true})
    material.alphaMode = element === 'nature' ? Constants.ALPHA_COMBINE : Constants.ALPHA_ADD
    material.backFaceCulling = false
    material.disableDepthWrite = true
    material.setFloat('progress', 0)
    material.setFloat('power', power)
    material.setFloat('seed', Math.random() * 14)
    mesh.material = material
    const flames = element === 'fire' ? createGroundFire(scene, center, floor, extent, power, groundHeight) : undefined
    return {
        duration: profile.duration,
        update(age: number) { material.setFloat('progress', Math.min(1, age / profile.duration)) },
        dispose() {
            flames?.dispose()
            mesh.dispose()
            material.dispose()
        },
    }
}
