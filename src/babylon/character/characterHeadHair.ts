import { SharedShadowDepthWrapper } from '@/babylon/scene/lighting/sharedShadowDepthWrapper'
import { Matrix, Texture, Vector2, Vector3, VertexBuffer, VertexData } from '@babylonjs/core'
import type { Mesh } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { createCharacterMaterial } from './characterMaterial'

// Array order is the persisted hairTypeId minus one.
export const characterHairPresets = [
    { id: 'original', label: 'Vlnité mikádo', maleLabel: 'Rozcuchané vlasy' },
    { id: 'cropped', label: 'Krátký sestřih', maleLabel: 'Krátký sestřih' },
    { id: 'slicked', label: 'Dlouhé vlny', maleLabel: 'Dlouhé vlasy dozadu' },
    { id: 'sidePart', label: 'Asymetrický střih', maleLabel: 'Ofina na stranu' },
    { id: 'quiff', label: 'Vysoký drdol', maleLabel: 'Číro' },
] as const

function createMaterial(mesh: Mesh, headAlbedo: string, morphStep: Vector2, female: boolean) {
    const scene = mesh.getScene()
    const material = new PBRCustomMaterial(mesh.name, scene)
    createCharacterMaterial(scene, headAlbedo, material)
    material.AddAttribute('characterHair')
    material.AddAttribute('uvc')
    material.AddAttribute('hairPositionDeltas')
    material.AddAttribute('hairNormalDeltas')
    const atlas = new Texture('/models/human/hair_palette.png', scene, { invertY: false, noMipmap: true })
    material.AddUniform('characterHairAtlas', 'sampler2D', atlas)
    material.AddUniform('hairMorphStep', 'vec2', morphStep)
    material.Vertex_Definitions(`
        attribute float characterHair;
        attribute vec2 uvc;
        attribute vec4 hairPositionDeltas;
        attribute vec4 hairNormalDeltas;
        varying float vCharacterHair;
        varying vec2 vCharacterHairUV;
        varying vec3 vCharacterHairPosition;

        vec3 unpackHairDelta(float packedDelta) {
            float x = floor(packedDelta / 65536.0);
            float remainder = packedDelta - x * 65536.0;
            float y = floor(remainder / 256.0);
            return vec3(x, y, remainder - y * 256.0) - 128.0;
        }
    `)
    material.Vertex_Before_PositionUpdated(`
        vCharacterHair = characterHair;
        vCharacterHairPosition = position;
        vCharacterHairUV = vec2(0.125) + fract(uvc);
    `)
    material.Vertex_Before_NormalUpdated(`
        if (characterHair > 0.5) {
            int style = int(floor(uvc.x));
            // Only the face casts shadows.
            #ifdef SM_USEDISTANCE
                positionUpdated = vec3(0.0);
            #else
                if (style > 1) {
                    positionUpdated += unpackHairDelta(hairPositionDeltas[style - 2]) * hairMorphStep.x;
                    #ifdef NORMAL
                        normalUpdated = normalize(normalUpdated + unpackHairDelta(hairNormalDeltas[style - 2]) * hairMorphStep.y);
                    #endif
                }
                if (uvc.y >= 1.0) {
                    ${female ? `
                    // Gather the long ends above the collar and keep the coif clear of loose tips.
                    float ends = 1.0 - smoothstep(0.12, 0.52, positionUpdated.y);
                    positionUpdated.xz *= 1.0 - 0.27 * ends;
                    positionUpdated.y += max(0.0, 0.43 - positionUpdated.y) * 0.63;
                    ` : ''}
                    ${helmetFit}
                }
            #endif
        }
        // Fold the tips of the ears under the chain coif.
        if (characterHair < 0.5 && uvc.y >= 2.0 && uvc.y < 3.0) {
            positionUpdated.x = clamp(positionUpdated.x, -0.255, 0.255);
        }
    `)
    material.Fragment_Definitions(`
        varying float vCharacterHair;
        varying vec2 vCharacterHairUV;
        varying vec3 vCharacterHairPosition;
    `)
    addHairDye(material, female)
    finishHairMaterial(material, atlas)
    return material
}

// Keep the loose ends below the back rim. The coif covers the nape too.
const helmetFit = `
    float exposed = (1.0 - smoothstep(-0.21, 0.04, positionUpdated.z))
        * (1.0 - smoothstep(0.61, 0.78, positionUpdated.y));
    if (uvc.y >= 2.0 && uvc.y < 3.0) exposed = 0.0;
    vec3 tucked = vec3(positionUpdated.x * 0.58, 0.55 + (positionUpdated.y - 0.55) * 0.46, positionUpdated.z * 0.54);
    vec3 nape = positionUpdated;
    nape.x = clamp(nape.x, -0.24, 0.24);
    nape.z = max(nape.z, -0.425 + nape.x * nape.x);
    positionUpdated = mix(tucked, nape, exposed);
`

function addHairDye(material: PBRCustomMaterial, female: boolean) {
    // Each head and its locks share an albedo. Only the dye comes from the 4x4 palette.
    material.Fragment_Before_Lights(`
        vec3 characterHairColor = surfaceAlbedo;
        if (vCharacterHair > 0.5) {
            float detail = dot(surfaceAlbedo, vec3(0.3, 0.55, 0.15));
            vec3 dye = toLinearSpace(texture2D(characterHairAtlas, vCharacterHairUV).rgb);
            characterHairColor = dye * clamp(detail * 29.0, 0.14, 2.1);
            surfaceAlbedo = characterHairColor;
        } else {
            // Fade from short roots into the exposed temples and nape.
            vec3 p = vCharacterHairPosition;
            ${female ? `
            // Short roots follow the lower hairline behind the ears, including gaps between locks.
            float hairline = 0.427 + 0.216 * smoothstep(-0.28, -0.04, p.z) + 0.146 * smoothstep(0.07, 0.26, p.z);
            vec3 roots = toLinearSpace(texture2D(characterHairAtlas, vCharacterHairUV).rgb);
            surfaceAlbedo = mix(surfaceAlbedo, roots * 0.55, smoothstep(hairline - 0.065, hairline + 0.013, p.y));
            normalW = normalize(mix(vec3(0.0, 1.0, 0.0), normalW, 0.29 * smoothstep(0.22, 0.38, p.y)));` : `
            float hairline = 0.40 + 0.32 * smoothstep(-0.29, 0.26, p.z);
            surfaceAlbedo *= 1.0 - 0.57 * smoothstep(hairline - 0.06, hairline + 0.08, p.y);
            float neck = (1.0 - smoothstep(0.23, 0.40, p.y)) * (1.0 - smoothstep(-0.2, -0.02, p.z));
            surfaceAlbedo *= 1.0 - 0.23 * neck;
            normalW = normalize(mix(vec3(0.0, 1.0, 0.0), normalW, mix(0.36, 0.85, neck)));`}
        }
    `)
}

function finishHairMaterial(material: PBRCustomMaterial, atlas: Texture) {
    material.Fragment_Before_FinalColorComposition(`
        if (vCharacterHair > 0.5) {
            #if defined(SPECULARTERM) && !defined(UNLIT)
                finalSpecularScaled = vec3(0.0);
            #endif
            #if defined(REFLECTION) && !defined(UNLIT)
                finalRadianceScaled = vec3(0.0);
            #endif
            finalEmissive = characterHairColor * vEmissiveColor * vLightingIntensity.y;
        }
    `)
    const shadows = new SharedShadowDepthWrapper(material, material.getScene(), { standalone: true })
    material.shadowDepthWrapper = shadows
    material.onDisposeObservable.add(() => {
        shadows.dispose()
        atlas.dispose()
    })
}

// Three signed 8-bit components fit exactly in a float attribute. Each vec4
// stores one delta per alternate style, so all styles share the same draw.
function packDeltas(base: Float32Array, alternatives: Float32Array[], headCount: number) {
    let largest = 0
    for (const shape of alternatives) {
        for (let i = 0; i < shape.length; i++) largest = Math.max(largest, Math.abs(shape[i] - base[i]))
    }
    const step = largest / 127 || 1
    const packed = new Float32Array((headCount + base.length / 3) * 4)
    alternatives.forEach((shape, style) => {
        for (let i = 0; i < shape.length; i += 3) {
            const x = Math.round((shape[i] - base[i]) / step) + 128
            const y = Math.round((shape[i + 1] - base[i + 1]) / step) + 128
            const z = Math.round((shape[i + 2] - base[i + 2]) / step) + 128
            packed[(headCount + i / 3) * 4 + style] = x * 65536 + y * 256 + z
        }
    })
    return { packed, step }
}

export function attachHeadHair(mesh: Mesh, head: VertexData, hair: VertexData, headFit: Matrix, fitting: Matrix,
    headAlbedo: string, female: boolean, authoredShapes: Float32Array[]) {
    const headPositions = Float32Array.from(head.positions!)
    const headNormals = Float32Array.from(head.normals!)
    const headIndices = head.indices!
    const headCount = headPositions.length / 3
    const hairCount = hair.positions!.length / 3
    const hairIndices = hair.indices!
    const sourceHairNormals = hair.normals!
    const indices = Uint16Array.from([...headIndices, ...Array.from(hairIndices, index => index + headCount)])
    const uvs = Float32Array.from([...head.uvs!, ...hair.uvs!])
    const hairAttribute = new Float32Array(headCount + hairCount)
    hairAttribute.fill(1, headCount)
    const basePositions = Float32Array.from(hair.positions!)
    const shapes = [basePositions, ...authoredShapes]
    const inverseHeadFit = Matrix.Invert(headFit)
    const morphStep = new Vector2()
    mesh.material = createMaterial(mesh, headAlbedo, morphStep, female)

    // Convert the existing bone-local hair fitting into head-local coordinates.
    const transform = fitting.multiply(inverseHeadFit)
    const normalMatrix = Matrix.Zero()
    transform.toNormalMatrix(normalMatrix)
    const point = new Vector3()
    const normal = new Vector3()
    const baseHairNormals = new Float32Array(sourceHairNormals.length)
    const baseGeometryNormals = new Float32Array(sourceHairNormals.length)
    for (let i = 0; i < baseHairNormals.length; i += 3) {
        normal.copyFromFloats(sourceHairNormals[i], sourceHairNormals[i + 1], sourceHairNormals[i + 2])
        Vector3.TransformNormalToRef(normal, normalMatrix, normal)
        normal.normalize().toArray(baseHairNormals, i)
    }
    const fitted = shapes.map((positions, index) => {
        const fittedHair = new Float32Array(positions.length)
        for (let i = 0; i < positions.length; i += 3) {
            point.copyFromFloats(positions[i], positions[i + 1], positions[i + 2])
            Vector3.TransformCoordinatesToRef(point, transform, point)
            point.toArray(fittedHair, i)
        }
        const fittedNormals = index === 0 ? baseHairNormals : new Float32Array(sourceHairNormals.length)
        if (index === 0) VertexData.ComputeNormals(fittedHair, hairIndices, baseGeometryNormals, { useRightHandedSystem: true })
        else {
            VertexData.ComputeNormals(fittedHair, hairIndices, fittedNormals, { useRightHandedSystem: true })
            // Preserve the authored smoothing while accounting for the new surface.
            for (let i = 0; i < fittedNormals.length; i += 3) {
                normal.set(
                    baseHairNormals[i] + fittedNormals[i] - baseGeometryNormals[i],
                    baseHairNormals[i + 1] + fittedNormals[i + 1] - baseGeometryNormals[i + 1],
                    baseHairNormals[i + 2] + fittedNormals[i + 2] - baseGeometryNormals[i + 2],
                ).normalize().toArray(fittedNormals, i)
            }
        }
        return { positions: fittedHair, normals: fittedNormals }
    })
    const [base, ...alternatives] = fitted
    const positions = packDeltas(base.positions, alternatives.map(shape => shape.positions), headCount)
    const normals = packDeltas(base.normals, alternatives.map(shape => shape.normals), headCount)
    morphStep.set(positions.step, normals.step)
    mesh.setVerticesData(VertexBuffer.PositionKind, Float32Array.from([...headPositions, ...base.positions]))
    mesh.setVerticesData(VertexBuffer.NormalKind, Float32Array.from([...headNormals, ...base.normals]))
    mesh.setVerticesData('hairPositionDeltas', positions.packed, false, 4)
    mesh.setVerticesData('hairNormalDeltas', normals.packed, false, 4)
    mesh.setVerticesData(VertexBuffer.UVKind, uvs)
    mesh.setVerticesData('characterHair', hairAttribute, false, 1)
    mesh.setIndices(indices)
}
