import { SharedShadowDepthWrapper } from '@/babylon/scene/lighting/sharedShadowDepthWrapper'
import { extractMinAndMax, Matrix, Ray, Texture, Vector2, Vector3, VertexBuffer, VertexData } from '@babylonjs/core'
import type { Mesh } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { createCharacterMaterial } from './characterMaterial'

// Array order is the persisted hairTypeId minus one.
export const characterHairPresets = [
    { id: 'original', label: 'Původní účes', maleLabel: 'Rozcuchané vlasy', sweep: 0, height: 1, part: 0, lift: 0 },
    { id: 'cropped', label: 'Krátký sestřih', maleLabel: 'Krátký sestřih', sweep: -0.06, height: 0.75, part: 0, lift: 0 },
    { id: 'slicked', label: 'Sčesané dozadu', maleLabel: 'Dlouhé vlasy dozadu', sweep: -0.15, height: 0.94, part: 0, lift: -0.06 },
    { id: 'sidePart', label: 'Sčesané na stranu', maleLabel: 'Ofina na stranu', sweep: 0, height: 0.97, part: 0.16, lift: 0 },
    { id: 'quiff', label: 'Zvednutá ofina', maleLabel: 'Číro', sweep: 0.045, height: 1.03, part: -0.08, lift: 0.28 },
] as const

function createMaterial(mesh: Mesh, headPositions: Float32Array, headAlbedo: string, hairAtlas: string, morphStep: Vector2, sharedAlbedo: boolean) {
    const scene = mesh.getScene()
    const material = new PBRCustomMaterial(mesh.name, scene)
    createCharacterMaterial(scene, material.name, headAlbedo, material)
    material.AddAttribute('characterHair')
    material.AddAttribute('uvc')
    material.AddAttribute('hairPositionDeltas')
    material.AddAttribute('hairNormalDeltas')
    const atlas = new Texture(hairAtlas, scene, { invertY: false, noMipmap: sharedAlbedo })
    material.AddUniform('characterHairAtlas', 'sampler2D', atlas)
    material.AddUniform('hairMorphStep', 'vec2', morphStep)
    if (!sharedAlbedo) {
        const { minimum, maximum } = extractMinAndMax(headPositions, 0, headPositions.length / 3)
        material.AddUniform('hairHeadHeight', 'vec2', new Vector2(minimum.y, maximum.y - minimum.y))
        material.AddUniform('characterHairPart', 'vec2', new Vector2(
            minimum.x + (maximum.x - minimum.x) * 0.39,
            minimum.z + (maximum.z - minimum.z) * 0.32,
        ))
    }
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
        #ifdef UV1
            vCharacterHairUV = ${sharedAlbedo ? 'vec2(0.125)' : 'uvUpdated * (239.0 / 1024.0) + vec2(8.5 / 1024.0)'} + fract(uvc);
        #endif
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
                    ${sharedAlbedo ? maleHelmetFit : femaleHelmetFit}
                }
            #endif
        }
        ${sharedAlbedo ? `
        // Fold the tips of the ears under the chain coif.
        if (characterHair < 0.5 && uvc.y >= 2.0 && uvc.y < 3.0) {
            positionUpdated.x = clamp(positionUpdated.x, -0.255, 0.255);
        }` : ''}
    `)
    material.Fragment_Definitions(`
        varying float vCharacterHair;
        varying vec2 vCharacterHairUV;
        varying vec3 vCharacterHairPosition;
        ${sharedAlbedo ? '' : hairStrandFunctions}
    `)
    if (sharedAlbedo) {
        addHairDye(material)
    } else {
        addHairStrands(material)
    }
    finishHairMaterial(material, atlas)
    return material
}

// Keep the loose ends below the back rim. The coif covers the nape too.
const maleHelmetFit = `
    float exposed = (1.0 - smoothstep(-0.21, 0.04, positionUpdated.z))
        * (1.0 - smoothstep(0.61, 0.78, positionUpdated.y));
    if (uvc.y >= 2.0 && uvc.y < 3.0) exposed = 0.0;
    vec3 tucked = vec3(positionUpdated.x * 0.58, 0.55 + (positionUpdated.y - 0.55) * 0.46, positionUpdated.z * 0.54);
    vec3 nape = positionUpdated;
    nape.x = clamp(nape.x, -0.24, 0.24);
    nape.z = max(nape.z, -0.425 + nape.x * nape.x);
    positionUpdated = mix(tucked, nape, exposed);
`

const femaleHelmetFit = `
    // Tuck the crown inside the shell and let the ends fall below the rim.
    float height = (position.y - hairHeadHeight.x) / hairHeadHeight.y;
    float crown = smoothstep(0.34, 0.77, height);
    float leather = step(3.0, uvc.y);
    float coif = step(2.0, uvc.y) - leather;
    float fringe = smoothstep(0.16, 0.35, position.z) * (1.0 - smoothstep(0.62, 0.80, height));
    float nape = (1.0 - smoothstep(-0.28, -0.07, position.z)) * (1.0 - smoothstep(0.46, 0.64, height));
    float brow = smoothstep(0.12, 0.29, position.z) * (1.0 - smoothstep(0.72, 0.85, height));
    positionUpdated = mix(positionUpdated, position, 0.38 + 0.49 * crown);
    positionUpdated.xz *= 1.0 - mix(0.25, 0.35, coif) * crown + mix(0.10, 0.16, coif) * brow;
    float side = mix(0.32, 0.245, leather);
    positionUpdated.x = clamp(positionUpdated.x, -side, side);
    // Follow the curved back of the plate helmet without poking through its sides.
    float back = max(positionUpdated.z * 1.24, -0.42 + positionUpdated.x * positionUpdated.x);
    float plate = mix(positionUpdated.z, back, (1.0 - smoothstep(-0.3, -0.1, position.z)) * (1.0 - smoothstep(0.55, 0.72, height - 0.12 * leather)));
    positionUpdated.z = mix(plate, positionUpdated.z * (1.0 - 0.21 * nape), coif);
    positionUpdated.y -= hairHeadHeight.y * (mix(0.12, 0.06, crown) - 0.068 * fringe);
    // The leather cap has a shallower crown and a higher back rim.
    positionUpdated.y += leather * (0.02 * brow - smoothstep(0.70, 1.05, height) * 0.12);
    positionUpdated.z -= leather * smoothstep(0.70, 0.84, height) * brow * 0.045;
`

function addHairDye(material: PBRCustomMaterial) {
    // The male head and locks share one detailed albedo. Only the dye comes from the 4x4 palette.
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
            float hairline = 0.40 + 0.32 * smoothstep(-0.29, 0.26, p.z);
            surfaceAlbedo *= 1.0 - 0.57 * smoothstep(hairline - 0.06, hairline + 0.08, p.y);
            float neck = (1.0 - smoothstep(0.23, 0.40, p.y)) * (1.0 - smoothstep(-0.2, -0.02, p.z));
            surfaceAlbedo *= 1.0 - 0.23 * neck;
            normalW = normalize(mix(vec3(0.0, 1.0, 0.0), normalW, mix(0.36, 0.85, neck)));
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

const hairStrandFunctions = /* glsl */ `
        vec2 characterHairStrands(vec3 position) {
            // Use the rest pose so the strands travel with a morph or a head turn.
            vec2 fan = position.xz - characterHairPart;
            float radius = length(fan);
            float angle = atan(fan.x, fan.y + 0.00001);
            float flow = angle + 0.29 * sin(3.2 * position.y + 3.1 * radius)
                + 0.075 * sin(angle * 3.0 - position.y * 4.0);
            // Filter in angular space without differentiating across the atan seam.
            float footprint = length(fwidth(fan)) / max(radius, 0.07);
            float atPart = smoothstep(0.025, 0.11, radius);
            float locks = sin(flow * 22.0 + 1.25 * sin(flow * 9.0 + position.y * 4.0));
            float strands = sin(flow * 106.0 + 1.5 * sin(flow * 31.0 - position.y * 3.0));
            return atPart * vec2(
                locks * (1.0 - smoothstep(0.9, 2.8, footprint * 22.0)),
                strands * (1.0 - smoothstep(0.65, 2.4, footprint * 106.0))
            );
        }

        vec3 characterHairRelief(float height, vec3 normal) {
            vec3 dx = dFdx(vPositionW), dy = dFdy(vPositionW);
            vec3 crossX = cross(dy, normal), crossY = cross(normal, dx);
            float det = dot(dx, crossX);
            vec3 gradient = sign(det) * (dFdx(height) * crossX + dFdy(height) * crossY) / max(abs(det), 1e-8);
            return gradient / max(1.0, length(gradient) * 1.65);
        }
`

function addHairStrands(material: PBRCustomMaterial) {
    material.Fragment_Before_Lights(`
        vec3 characterHairColor = surfaceAlbedo;
        if (vCharacterHair > 0.5) {
            vec2 strands = characterHairStrands(vCharacterHairPosition);
            float tone = 1.0 + dot(strands, vec2(0.22, 0.13));
            characterHairColor = toLinearSpace(texture2D(characterHairAtlas, vCharacterHairUV).rgb) * tone;
            surfaceAlbedo = characterHairColor;
            normalW = normalize(normalW - characterHairRelief(dot(strands, vec2(0.00075, 0.00016)), geometricNormalW));
        } else {
            normalW = vec3(0.0, 1.0, 0.0);
        }
    `)
}

function prepareHairShapes(positions: Float32Array) {
    const { minimum, maximum } = extractMinAndMax(positions, 0, positions.length / 3)
    const size = maximum.subtract(minimum)
    const center = Vector3.Center(minimum, maximum)
    return characterHairPresets.map(preset => {
        if (preset.id === 'original') return positions
        const shaped = positions.slice()
        for (let i = 0; i < shaped.length; i += 3) {
            const x = positions[i], y = positions[i + 1], z = positions[i + 2]
            const crown = (y - minimum.y) / size.y
            const front = (z - minimum.z) / size.z
            const flow = crown * crown
            shaped[i] = x + size.x * preset.part * flow
            shaped[i + 1] = center.y + (y - center.y) * preset.height +
                size.y * flow * (preset.lift * front - preset.part * (x - center.x) / size.x)
            shaped[i + 2] = z + size.z * preset.sweep * flow
        }
        return shaped
    })
}

function createScalpFitter(positions: Float32Array, indices: ArrayLike<number>, hairCount: number) {
    // The disabled source can have an empty thin-instance bounding box.
    const { minimum, maximum } = extractMinAndMax(positions, 0, positions.length / 3)
    const center = Vector3.Center(minimum, maximum)
    const height = maximum.y - minimum.y
    center.y += height * 0.12
    const points = Array.from({ length: positions.length / 3 }, (_, i) => Vector3.FromArray(positions, i * 3))
    const ray = new Ray(center, Vector3.Zero())
    const margins = new Float32Array(hairCount)
    return (point: Vector3, vertex: number, original: boolean) => {
        point.subtractToRef(center, ray.direction).normalize()
        let radius = 0
        for (let i = 0; i < indices.length; i += 3) {
            const hit = ray.intersectsTriangle(points[indices[i]], points[indices[i + 1]], points[indices[i + 2]])
            if (hit && hit.distance > radius) radius = hit.distance
        }
        const distance = Vector3.Distance(point, center)
        if (original) {
            // Preserve embedded roots and allow for interpolation between vertices on the crown.
            const clearance = distance - radius
            const margin = clearance <= 0 ? clearance : Math.min(clearance + 0.012, 0.04)
            const crown = Math.max(0, Math.min(1, (point.y - maximum.y + height * 0.22) / (height * 0.18)))
            margins[vertex] = margin + crown * Math.max(0, 0.07 - margin)
        } else if (distance < radius + margins[vertex]) {
            ray.direction.scaleToRef(radius + margins[vertex], point).addInPlace(center)
        }
    }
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
    headAlbedo: string, hairAtlas: string, authoredShapes?: Float32Array[]) {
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
    const shapes = authoredShapes ? [basePositions, ...authoredShapes] : prepareHairShapes(basePositions)
    const fitScalp = authoredShapes ? null : createScalpFitter(headPositions, headIndices, hairCount)
    const inverseHeadFit = Matrix.Invert(headFit)
    const morphStep = new Vector2()
    mesh.material = createMaterial(mesh, headPositions, headAlbedo, hairAtlas, morphStep, !!authoredShapes)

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
            fitScalp?.(point, i / 3, index === 0)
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
