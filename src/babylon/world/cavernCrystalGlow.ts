import {type Color3, type Mesh, type Vector3, VertexBuffer} from '@babylonjs/core'
import type {PBRCustomMaterial} from '@babylonjs/materials'

export type CrystalGlow = {root: Vector3, normal: Vector3, color: Color3, radius: number, strength: number}

// Only affected rock chunks carry a colour buffer. Interpolate the spill on the actual
// triangles so it follows ridges, including the reveal pass, without extra lamp slots.
export function configureCrystalGlow(material: PBRCustomMaterial) {
    const parts = material.CustomParts
    const varying = `
        #ifdef VERTEXCOLOR
            varying vec4 vCrystalGlow;
        #endif
    `
    material.Vertex_Definitions(parts.Vertex_Definitions + varying)
    material.Fragment_Definitions(parts.Fragment_Definitions + varying)
    material.Vertex_MainEnd(`
        #ifdef VERTEXCOLOR
            vCrystalGlow = color;
            vColor = vec4(1.);
        #endif
    `)
    material.Fragment_Before_FragColor(parts.Fragment_Before_FragColor + `
        #ifdef VERTEXCOLOR
            if (vCrystalGlow.a > .001) {
                vec2 seamUV = vPositionW.xy + vPositionW.z * vec2(.71,-.58);
                float fleck = terrainProceduralNoise(seamUV * 13.) + .34 * terrainProceduralNoise(seamUV * 39.);
                float fissure = abs(terrainProceduralNoise(seamUV * 6.7) - .52 + .22 * (fleck - .6));
                float veins = (1. - smoothstep(.005,.056,fissure)) * smoothstep(.42,.93,vCrystalGlow.a);
                float relief = .65 + .35 * dot(normalW, geometricNormalW);
                finalColor.rgb += vCrystalGlow.rgb * ((.048 + rock * (.83 + .36 * fleck)) * relief + veins * .16);
            }
        #endif
    `)
}

type GlowBuffer = {sources: CrystalGlow[], values: Float32Array}
const buffers = new WeakMap<Mesh, GlowBuffer>()

export function updateCrystalGlow(mesh: Mesh, positions: Float32Array, origin: Vector3, lights: readonly CrystalGlow[]) {
    const buffer = buffers.get(mesh)
    if (!lights.length && !buffer) return
    const {minimum, maximum} = mesh.getBoundingInfo().boundingBox
    const sources = lights.filter(({root, radius}) => root.x - origin.x + radius >= minimum.x
        && root.x - origin.x - radius <= maximum.x && root.z - origin.z + radius >= minimum.z
        && root.z - origin.z - radius <= maximum.z)
    if (!sources.length && !buffer) return
    if (buffer && sources.length === buffer.sources.length && sources.every((s, i) => s === buffer.sources[i])) return
    const values = buffer?.values ?? new Float32Array(positions.length / 3 * 4)
    values.fill(0)
    for (const {root, normal, radius, color, strength} of sources) {
        const x = root.x - origin.x, z = root.z - origin.z
        const inv = 1 / (radius * radius)
        for (let i = 0, k = 0; i < positions.length; i += 3, k += 4) {
            const dx = positions[i] - x, dy = positions[i+1] - root.y, dz = positions[i+2] - z
            const d2 = (dx*dx + dy*dy + dz*dz) * inv
            if (d2 >= 1) continue
            // Fade through the rock behind the mounting face, especially on thin pillars.
            const depth = dx * normal.x + dy * normal.y + dz * normal.z
            const falloff = (1 - d2) ** 2 * Math.max(0, Math.min(1, 1.4 + depth * 2))
            const light = strength * falloff / (1 + 4 * d2)
            values[k] += color.r * light
            values[k+1] += color.g * light
            values[k+2] += color.b * light
            values[k+3] = Math.max(values[k+3], falloff)
        }
    }
    if (buffer) {
        buffer.sources = sources
        mesh.updateVerticesData(VertexBuffer.ColorKind, values)
    } else {
        buffers.set(mesh, {sources, values})
        mesh.setVerticesData(VertexBuffer.ColorKind, values, true, 4)
    }
}
