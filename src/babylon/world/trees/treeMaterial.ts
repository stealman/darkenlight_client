import { SharedShadowDepthWrapper } from '@/babylon/scene/lighting/sharedShadowDepthWrapper'
import { Color3, Scene, ShaderStore, Texture } from '@babylonjs/core'
import type { Material, Vector2, Vector4 } from '@babylonjs/core'
import { CustomMaterial, PBRCustomMaterial } from '@babylonjs/materials'
import { GameShadowGenerator } from '../../scene/lighting/gameShadowGenerator'
import { terrainNoiseShader } from '../terrainNoiseShader'
import { configureTerrainNoiseTexture, terrainContactMossShader } from '../terrainSurfaceShader'
import { woodPatinaShader } from '../woodPatina'
import { SHRUB_MAX_BEND, SHRUB_TRAIL_SECONDS, WIND_FULL_RADIUS_SQUARED, WIND_RADIUS_SQUARED } from '../foliageMotion'
import type { shrubMotion } from '../foliageMotion'
import { getTreeGroundSurface, treeGroundContourShader, treeRootGroundShader } from './treeGroundSurface'
import { DARK_BARK, TREE_SHADER, TREE_SPECIES } from './treeSpecies'
import { TREE_BARK_SAMPLE, treeBarkTextures } from './treeBark'
import { configureTreeReveal, TREE_REVEAL_COVERAGE } from './treeReveal'
import type { TreeSurfaceDetail } from './treeSpecies'

const PALETTE = ['#695741', '#ded1b5', '#cc933a', '#71503a', '#626b46', '#566348', '#677148', '#403530',
    '#753d39', '#dca32e', '#352630', '#d1d49a', '#a6cafb']
type FoliageAtlas = 'standard' | 'birch' | 'conifer' | 'rare' | 'shrub'
const foliageAtlases = new WeakMap<Scene, Partial<Record<FoliageAtlas, Texture>>>()
const CARD_COLOR = 'clamp(treeFoliageSample.rgb * vTreeColor, 0.0, 1.0)'
const BIRCH_BARK = `abs(vTreeWeather.z - ${TREE_SPECIES.birch.bark}.0) < .5`
const SHAPE_ATTRIBUTES = ['treeSurface', 'treeStyle', 'treeShape', 'treeJointA', 'treeJointB']
const SHAPE_DEFINITIONS = `
    attribute vec3 treeSurface;
    attribute vec4 treeStyle, treeShape, treeJointA, treeJointB;
    vec3 treeRotate(vec3 v, vec4 q) {
        return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
    }
    vec3 treeDeformNormal(vec3 n, vec4 joint, vec3 point) {
        if (treeSurface.z < 0.5) {
            if (treeSurface.y >= 0.0) {
                #ifdef TREE_MAPPED_BARK
                // The connected rings use the same radial normal at the joint.
                n = vec3(point.x, 0.0, point.z);
                #else
                n.y = (1.0 - treeShape.x) * treeShape.w;
                #endif
            }
            n = treeRotate(n, joint);
            n.y /= treeShape.w;
        }
        return n;
    }
`
const DEFORM_VERTEX = `
    vec4 treeJoint = position.y < 0.5 ? treeJointA : treeJointB;
    if (treeSurface.z < 0.5) {
        vec3 ring = treeRotate(vec3(position.x, 0.0, position.z), treeJoint)
            * mix(1.0, treeShape.x, position.y);
        positionUpdated = vec3(ring.x, position.y + ring.y * treeShape.w, ring.z);
    } else {
        positionUpdated.x *= treeShape.x;
        positionUpdated.y += position.z * position.z * (treeShape.x - 1.0) * 0.6;
    }
`
const DEFORM_NORMAL = `
    #ifdef NORMAL
    normalUpdated = treeDeformNormal(normalUpdated, treeJoint, position);
    #endif
`

const SHRUB_CONTACT_VERTEX = `
    float shrubSegment(vec3 root, vec4 start, vec4 end) {
        if (end.w <= start.w || shrubMotionClock.x - end.w >= ${SHRUB_TRAIL_SECONDS}) return 0.0;
        if (any(lessThan(root.xz, min(start.xz, end.xz) - 0.75))
            || any(greaterThan(root.xz, max(start.xz, end.xz) + 0.75))) return 0.0;
        vec2 travel = end.xz - start.xz;
        float t = clamp(dot(root.xz - start.xz, travel) / max(dot(travel, travel), 0.0001), 0.0, 1.0);
        vec3 point = mix(start.xyz, end.xyz, t);
        vec2 away = root.xz - point.xz;
        float distanceSq = dot(away, away);
        float height = abs(root.y - point.y);
        if (distanceSq >= 0.56 || height >= 0.9) return 0.0;
        float age = shrubMotionClock.x - mix(start.w, end.w, t);
        float influence = (1.0 - smoothstep(0.03, 0.56, distanceSq)) * (1.0 - smoothstep(0.3, 0.9, height));
        float openingTime = clamp(age / 0.24, 0.0, 1.0);
        // Ease both acceleration and braking before the return takes over.
        float open = openingTime * openingTime * openingTime * (openingTime * (6.0 * openingTime - 15.0) + 10.0);
        float close = 1.0 - smoothstep(0.18, ${SHRUB_TRAIL_SECONDS}, age);
        return influence * open * close;
    }
    float shrubContact(vec3 root, vec4 start, vec4 middle, vec4 end) {
        if (end.w < 0.0) return 0.0;
        return max(shrubSegment(root, start, middle), shrubSegment(root, middle, end));
    }
`

function skipUnlitTreeSpotlights(material: PBRCustomMaterial) {
    // Shared light slots stay bound at zero intensity to avoid recompiling shaders during light fades.
    // Both PBR contributions use the intensity-scaled diffuse color. Keep Babylon's shadow
    // paths and its light counts, including the unshadowed slot in the average.
    const includes = ShaderStore.IncludesShadersStore
    includes.treePbrLightFragment ??= `
        #if defined(LIGHT{X}) && defined(SPOTLIGHT{X}) && !defined(SHADOW{X})
        if (any(notEqual(light{X}.vLightDiffuse.rgb, vec3(0.0)))) {
        #endif
        ${includes.lightFragment}
        #if defined(LIGHT{X}) && defined(SPOTLIGHT{X}) && !defined(SHADOW{X})
        } else {
            aggShadow += 1.0;
            numLights += 1.0;
        }
        #endif
    `
    material.FragmentShader = material.FragmentShader.replace('#include<lightFragment>[0..maxSimultaneousLights]',
        '#include<treePbrLightFragment>[0..maxSimultaneousLights]')
}

function paletteShader(linear: boolean) {
    return `vec3 treePalette(float index) {
        ${PALETTE.map((hex, i) => {
            const color = Color3.FromHexString(hex)
            const rgb = linear ? color.toLinearSpace() : color
            return `if (index < ${i + .5}) return vec3(${rgb.asArray().map(c => c.toFixed(5)).join(', ')});`
        }).join('\n')}
        return vec3(0.1);
    }`
}

function addShadowDepth(material: Material, scene: Scene) {
    const shadowDepth = new SharedShadowDepthWrapper(material, scene, {standalone: true})
    material.shadowDepthWrapper = shadowDepth
    material.onDisposeObservable.addOnce(() => shadowDepth.dispose())
}

export function createTreeMaterial(scene: Scene, detail: TreeSurfaceDetail, features: number, reveal: Vector4, targetReveal: Vector4,
    revealFeather: Vector2, foliageAtlas?: FoliageAtlas, wood = false, nightFill?: Vector2, movement?: typeof shrubMotion,
    snowCap = false, wind?: Vector4) {
    const lighting = (features & TREE_SHADER.lighting) !== 0
    const cutout = lighting && (features & TREE_SHADER.reveal) !== 0
    const cards = foliageAtlas !== undefined
    const bark = !cards && (features & TREE_SHADER.bark) !== 0
    const relief = !cards && (features & TREE_SHADER.relief) !== 0
    const snow = wood && (features & TREE_SHADER.snow) !== 0
    const weathering = wood && detail !== 'LOW' && (features & TREE_SHADER.patina) !== 0
    const mappedRelief = wood && relief
    const foliageGrain = !wood && (bark || relief)
    const detailedGrain = detail !== 'LOW' && foliageGrain
    const high = detail === 'HIGH'
    const hasSurface = wood || foliageGrain || snowCap
    const name = 'proceduralTreeSurface:' + (features ? `${detail}:${features}` : 'SIMPLE')
        + (snowCap ? ':snowCap' : foliageAtlas ? ':' + foliageAtlas + '-card' : wood ? ':wood' : '')
    const material = lighting ? new PBRCustomMaterial(name, scene) : new CustomMaterial(name, scene)
    if (material instanceof PBRCustomMaterial) {
        material.metallic = 0
        material.roughness = wood ? 1 : .94
        material.usePhysicalLightFalloff = false
        material.environmentIntensity = .92
        material.maxSimultaneousLights = 4
        skipUnlitTreeSpotlights(material)
    } else {
        material.disableLighting = true
        material.fogEnabled = false
    }
    if (foliageAtlas) {
        let atlases = foliageAtlases.get(scene)
        if (!atlases) foliageAtlases.set(scene, atlases = {})
        let atlas = atlases[foliageAtlas]
        if (!atlas) {
            const file = (foliageAtlas === 'standard' ? 'tree' : foliageAtlas) + '-foliage-atlas.png'
            atlas = new Texture('/textures/' + file, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE)
            atlas.wrapU = atlas.wrapV = Texture.CLAMP_ADDRESSMODE
            atlases[foliageAtlas] = atlas
        }
        material.backFaceCulling = false
        if (!lighting) GameShadowGenerator.twoSidedCasters.add(material)
        material.twoSidedLighting = true
        material.AddUniform('treeFoliageAtlas', 'sampler2D', atlas)
        material.Fragment_MainBegin(`
            vec4 treeFoliageSample = texture2D(treeFoliageAtlas, vTreeFoliage.xy);
            if (treeFoliageSample.a < vTreeFoliage.z) discard;
            ${lighting && foliageAtlas === 'conifer' ? `
            // Compress pale needle highlights before both PBR lighting and the night fill.
            float needleGreen = treeFoliageSample.g * vTreeColor.g;
            treeFoliageSample.rgb *= .95 - .20 * smoothstep(.28, .67, needleGreen);
            ` : ''}
        `)
    }
    if (wood) {
        const textures = treeBarkTextures(scene, mappedRelief)
        material.AddUniform('treeBarkTexture', 'sampler2D', textures.color)
        if (mappedRelief) material.AddUniform('treeBarkNormal', 'sampler2D', textures.normal!)
    }
    const limitBark = wood && (bark || relief || weathering)
    if (limitBark) material.AddAttribute('treeBarkLimit')
    if (cutout && material instanceof PBRCustomMaterial) {
        configureTreeReveal(material, reveal, targetReveal, revealFeather, 'vTreeOpacity')
        material.AddAttribute('treeOpacity')
    }
    for (const attribute of SHAPE_ATTRIBUTES) material.AddAttribute(attribute)
    let worldMotion = ''
    if (movement) {
        material.AddUniform('shrubMotionClock', 'vec2', movement.clock)
        material.AddUniform('shrubImpact', 'vec4', movement.impact)
        material.AddUniform('shrubImpactDirection', 'vec2', movement.impactDirection)
        movement.contacts.forEach(({start, middle, end}, index) => {
            material.AddUniform(`shrubContactStart${index}`, 'vec4', start)
            material.AddUniform(`shrubContactMiddle${index}`, 'vec4', middle)
            material.AddUniform(`shrubContactEnd${index}`, 'vec4', end)
        })
        const influence = movement.contacts.map((_, index) =>
            `shrubContact(root, shrubContactStart${index}, shrubContactMiddle${index}, shrubContactEnd${index})`).join(' + ')
        worldMotion = `
            if (treeStyle.z == -1.0 && shrubMotionClock.x < shrubMotionClock.y) {
                vec3 root = vec3(finalWorld[3].x, treeStyle.w, finalWorld[3].z);
                float pressure = min(1.0, ${influence});
                if (pressure > 0.0) {
                    ${cards ? `
                    vec2 outward = root.xz - treeJointA.xz;
                    float tip = clamp(position.z / 1.25, 0.0, 1.0);
                    float lift = smoothstep(0.05, 0.48, finalWorld[3].y - root.y);
                    float bend = mix(0.025, ${SHRUB_MAX_BEND}, tip * tip) * lift;
                    ` : `
                    vec2 outward = finalWorld[1].xz;
                    float bend = 0.035 * position.y * position.y;
                    `}
                    worldPos.xz += outward * inversesqrt(max(dot(outward, outward), 0.0144)) * (bend * pressure);
                    vPositionW = worldPos.xyz;
                }
            } else if (treeStyle.z == -2.0 && shrubImpact.w > 0.0) {
                vec2 center = ${cards ? 'treeJointA.xz' : 'finalWorld[3].xz'};
                vec2 offset = center - shrubImpact.xz;
                if (dot(offset, offset) < 0.001 && abs(treeStyle.w - shrubImpact.y) < 0.025) {
                    float nearSide = smoothstep(0.02, 0.70, -dot(worldPos.xz - center, shrubImpactDirection));
                    ${cards ? `
                    float tip = clamp(position.z / 1.25, 0.0, 1.0);
                    float bend = mix(0.04, ${SHRUB_MAX_BEND}, tip * tip) * smoothstep(0.05, 0.48, worldPos.y - treeStyle.w);
                    ` : `
                    float bend = 0.035 * position.y * position.y;
                    `}
                    worldPos.xz += shrubImpactDirection * (bend * nearSide * shrubImpact.w);
                    vPositionW = worldPos.xyz;
                }
            }
        `
    }
    if (wind) {
        material.AddUniform('treeWind', 'vec4', wind)
        const needle = foliageAtlas === 'conifer' ? '1.0' : foliageAtlas === 'standard' ? 'needleCard' : '0.0'
        // Use the branch attachment for a shared phase and distance across its vertices.
        // The slow gust travels across the canopy, the smaller flutter varies by spray.
        worldMotion += `
            vec3 attachment = finalWorld[3].xyz;
            vec2 toPlayer = attachment.xz - treeWind.xy;
            float distance2 = dot(toPlayer, toPlayer);
            const float windRadius2 = ${WIND_RADIUS_SQUARED.toFixed(2)};
            if (treeWind.w > 0.0 && distance2 < windRadius2 && position.z > 0.0) {
                float strength = treeWind.w * (1.0 - smoothstep(${WIND_FULL_RADIUS_SQUARED.toFixed(2)}, windRadius2, distance2));
                float tip = position.z * .8;
                float phase = treeWind.z * 1.34 - dot(attachment, vec3(.76, -.39, -.36));
                float sway = sin(phase);
                float flutter = sin(treeWind.z * 3.17 + treeShape.z + position.x * 1.7);
                // Broad leaves flex through the middle of the card. The stem stays pinned.
                float flex = tip * mix(mix(.72, 1.0, tip), tip, ${needle});
                float bend = treeShape.w * length(finalWorld[2].xyz) * flex * strength;
                worldPos.xyz += bend * vec3(.68 * sway + .22 * flutter, .25 * flutter, -.35 * sway);
                vPositionW = worldPos.xyz;
            }
        `
    }
    if (worldMotion) material.Vertex_After_WorldPosComputed(worldMotion)
    const varying = `
        varying vec3 vTreeColor;
        ${cards ? 'varying vec3 vTreeFoliage;' : ''}
        ${limitBark ? 'varying float vTreeBarkLimit;' : ''}
        ${mappedRelief ? 'varying vec3 vTreeBarkTangent;' : ''}
        ${hasSurface ? 'varying vec4 vTreeSurface;' : ''}
        ${wood ? 'varying vec3 vTreeWeather;' : ''}
        ${cutout ? 'varying float vTreeOpacity;' : ''}
    `
    material.Vertex_Definitions(`
        ${mappedRelief ? '#define TREE_MAPPED_BARK' : ''}
        ${SHAPE_DEFINITIONS}
        ${limitBark ? 'attribute float treeBarkLimit;' : ''}
        ${cutout ? 'attribute float treeOpacity;' : ''}
        ${varying}
        ${cards || snowCap ? '' : paletteShader(material instanceof PBRCustomMaterial)}
        ${movement ? SHRUB_CONTACT_VERTEX : ''}
    `)
    material.Vertex_Before_PositionUpdated(`
        ${DEFORM_VERTEX}
        ${cards ? `
        vTreeColor = vec3(treeStyle.y);
        // The original atlas is oriented with the stem on the left of each cell.
        ${foliageAtlas === 'conifer' ? `
        vec2 tile = vec2(step(.5, fract(treeShape.z)), step(4.5, treeStyle.x));
        float foliageCutoff = ${lighting ? '.28' : '.18'};
        vTreeColor *= mix(.78, 1.12, smoothstep(.0, 1.14, position.z));
        vTreeColor -= .66 * max(vTreeColor - 1.24, vec3(0.0));
        ` : foliageAtlas === 'rare' ? `
        vec2 tile = vec2(mod(treeStyle.x, 3.0), floor(treeStyle.x / 3.0));
        bool cherry = treeStyle.x < .5 || treeStyle.x > 4.5;
        float foliageCutoff = cherry ? .32 : .39;
        if (cherry) {
            // Pin the stem to the branch and twist opposite edges around the centre rib.
            float twist = (fract(treeShape.z) - .5) * .8;
            float crossSlope = (.55 - position.z) * twist;
            positionUpdated.y += position.x * crossSlope - .12 + .22 * position.z;
            #ifdef NORMAL
                normalUpdated.xz -= normalUpdated.y * vec2(crossSlope, .22 - position.x * twist);
            #endif
        }
        vTreeColor *= mix(.74, 1.12, smoothstep(.0, 1.12, position.z));
        ` : foliageAtlas === 'shrub' ? `
        float tileIndex = treeStyle.x - 8.0;
        vec2 tile = vec2(mod(tileIndex, 2.0), floor(tileIndex * .5));
        float foliageCutoff = .39;
        vTreeColor *= mix(.74, 1.08, smoothstep(.0, 1.12, position.z));
        ` : foliageAtlas === 'birch' ? `
        if (abs(treeStyle.x - ${TREE_SPECIES.birch.foliage}.0) < .5) {
            vTreeColor *= vec3(.34, .36, .51);
        } else if (abs(treeStyle.x - ${TREE_SPECIES.willow.foliage}.0) < .5) {
            vTreeColor *= vec3(.31, .34, .48) * mix(.86, 1.0, position.z * .8);
        } else if (abs(treeStyle.x - ${DARK_BARK}.0) < .5) {
            vTreeColor *= vec3(.63, .41, .47) * mix(.74, 1.0, fract(treeShape.z * .57));
        } else {
            // The ordinary twisted tree uses brighter sprays than the birch.
            vTreeColor *= vec3(.30, .32, .45);
        }
        float tileIndex = floor(fract(treeShape.z * .37) * 4.0);
        vec2 tile = vec2(mod(tileIndex, 2.0), floor(tileIndex * .5));
        float foliageCutoff = 0.51;
        ` : `
        float needleCard = step(3.5, treeStyle.x);
        float foliageCutoff = mix(0.23, 0.31, needleCard);
        vTreeColor *= mix(1.0, 0.75, needleCard);
        bool spruceFiller = treeStyle.x > 3.5 && treeStyle.x < 4.5 && fract(treeShape.z * .37) > .41;
        vec2 tile = vec2(treeStyle.x < 3.0 || (treeStyle.x > 4.5 && treeStyle.x < 5.5) || spruceFiller ? 1.0 : 0.0,
            treeStyle.x > 3.5 && treeStyle.x < 5.5 ? 1.0 : 0.0);
        `}
        vec2 uv = vec2(treeSurface.y * .8, treeSurface.x / 1.76 + .5);
        vTreeFoliage = vec3((tile + mix(vec2(.002), vec2(.998), uv)) / vec2(${foliageAtlas === 'rare' ? '3.0' : '2.0'}, 2.0), foliageCutoff);
        ` : snowCap ? `
        float ripple = sin(treeShape.z + position.z * 12.0 + position.x * 5.0);
        positionUpdated.xz += vec2(.095 * ripple, .061 * sin(treeShape.z * 2.3 + position.x * 7.0 + position.z * 9.0));
        positionUpdated.y += .045 * ripple;
        vTreeColor = treeStyle.y * mix(vec3(.39, .48, .64), vec3(.87, .92, 1.0),
            smoothstep(-.48, .62, normal.y + ripple * .14)) * mix(.65, 1.0, smoothstep(-.28, .18, position.y));
        ` : 'vTreeColor = treePalette(treeStyle.x) * treeStyle.y;'}
        ${limitBark ? 'vTreeBarkLimit = treeBarkLimit;' : ''}
        ${cutout ? 'vTreeOpacity = treeOpacity;' : ''}
        ${wood ? `
            // Use model radius for young birch twigs so their colour is independent of placement scale.
            float radius = treeShape.w * treeShape.y * mix(1.0, treeShape.x, position.y);
            vTreeSurface.xyz = vec3(treeSurface.x, treeSurface.y * treeShape.y + treeShape.z, radius);
            vTreeWeather = vec3(treeStyle.zw, treeStyle.x);
        ` : snowCap ? 'vTreeSurface = vec4(position.x, treeSurface.z - 1.0, position.z, treeShape.z);'
            : foliageGrain ? 'vTreeSurface = vec4(treeSurface, treeShape.z);' : ''}
    `)
    material.Vertex_Before_NormalUpdated(DEFORM_NORMAL)
    material.Vertex_MainEnd(`
        ${wood ? `
            // Weathering uses world radius. Cut ends have no longitudinal grain.
            vTreeSurface.w = treeSurface.y >= 0.0
                ? length(finalWorld[0].xyz) * mix(1.0, treeShape.x, position.y) : 0.0;
        ` : ''}
        ${mappedRelief ? `
            // The ring and its tangent share the same joint frame across neighbouring spans.
            vec3 barkTangent = treeRotate(vec3(-position.z, 0.0, position.x), treeJoint);
            barkTangent.y *= treeShape.w;
            vTreeBarkTangent = normalize(mat3(finalWorld) * barkTangent);
        ` : ''}
    `)
    const fragmentDefinitions = `
        ${varying}
        ${cutout ? TREE_REVEAL_COVERAGE : ''}
        ${hasSurface ? terrainNoiseShader : ''}
        ${snow ? treeGroundContourShader(terrainNoiseShader, detail === 'LOW') : ''}
        ${weathering ? woodPatinaShader + terrainContactMossShader : ''}
        ${foliageGrain ? `
        vec2 treeGrainCoverage(vec2 phase) {
            return 1.0 - smoothstep(0.55, 1.8, fwidth(phase));
        }
        ` : ''}
        ${wood ? TREE_BARK_SAMPLE : ''}
        ${mappedRelief ? `
        vec3 treeBarkNormalW(vec3 normal, vec2 uv, float row, float weight) {
            vec3 n = treeBarkSample(treeBarkNormal, uv, row) * 2.0 - 1.0;
            n.xy *= weight;
            vec3 tangent = normalize(vTreeBarkTangent - normal * dot(normal, vTreeBarkTangent));
            vec3 bitangent = cross(tangent, normal);
            return normalize(normal * n.z + tangent * n.x + bitangent * n.y);
        }
        ` : relief ? `
        vec3 treeReliefNormal(vec3 normal, vec3 positionW, vec2 height, vec2 coverage) {
            vec3 dpX = dFdx(positionW), dpY = dFdy(positionW);
            vec3 alongX = cross(dpY, normal), alongY = cross(normal, dpX);
            float area = dot(dpX, alongX);
            vec3 gradient = alongX * dot(dFdx(height), coverage) + alongY * dot(dFdy(height), coverage);
            // Surface gradient in world space, independent of ring size and projection angle.
            return normalize(normal * max(abs(area), 1e-9) - gradient * sign(area));
        }
        ` : ''}
    `
    const surfaceFunction = hasSurface ? `
        vec3 treeSurfaceColor(vec3 p, vec3 geometricNormalW, inout vec3 normalW, vec3 baseTint) {
        vec3 tint = baseTint;
        ${snowCap ? `
            // Break up the rim without moving the snow relative to its supporting branch.
            vec2 uv = vTreeSurface.xz;
            float clumps = terrainNoise(uv * vec2(5.5, 9.0) + vTreeSurface.w);
            float dust = terrainNoise(uv * 27.0 + vTreeSurface.w);
            float rim = vTreeSurface.y + .43 * clumps + .11 * dust - .39;
            if (rim < 0.0) discard;
            tint *= (.83 + .18 * clumps + .12 * dust) * mix(.72, 1.0, smoothstep(0.0, .22, rim));
        ` : wood ? `
            float y = p.y - vTreeWeather.y;
            bool birch = ${BIRCH_BARK};
            float axial = vTreeSurface.y;
            // Offset successive birch repeats around the trunk without breaking the shared rings.
            vec2 barkUV = birch ? vec2(vTreeSurface.x + .18 * axial, axial * .79)
                                : vec2(vTreeSurface.x * 2.0, axial * .94);
            float barkRow = birch ? .75 : .25;
            vec3 barkTexel = treeBarkSample(treeBarkTexture, barkUV, barkRow);
            float barkLuma = dot(barkTexel, vec3(.22, .71, .07));
            if (birch) {
                float mature = smoothstep(.015, .085, vTreeSurface.z);
                vec3 tone = mix(vec3(.16, .11, .09), vec3(1.0, 1.08, 1.25), mature);
                tint = barkTexel * barkTexel * sqrt(tint) * tone;
            } else if (vTreeWeather.z >= ${TREE_SPECIES.cherry.bark}.0) {
                tint *= .20 + 4.1 * barkLuma * barkLuma;
            } else {
                float treeTone = .72 + .64 * sqrt(dot(tint, vec3(.22, .71, .07)));
                vec3 barkColor = barkTexel * barkTexel * vec3(1.00, 1.08, 1.17);
                tint = mix(tint * (.65 + .5 * barkLuma), barkColor * treeTone, .86);
                if (abs(vTreeWeather.z - ${DARK_BARK}.0) < .5) tint *= vec3(.43, .46, .50);
            }
            float snowWeight = 0.0;
            ${limitBark ? `
            bool fullBarkDetail = vTreeBarkLimit < 0.0;
            bool detailedBarkHere = fullBarkDetail || (vTreeBarkLimit > 0.0 && y < vTreeBarkLimit);
            float barkDetailFade = fullBarkDetail ? 1.0 : detailedBarkHere
                ? 1.0 - smoothstep(vTreeBarkLimit * .81, vTreeBarkLimit, y) : 0.0;
            ` : ''}
            ${bark || weathering ? 'float fiber = sin(vTreeSurface.x * 18.84956 + axial * 1.1);' : ''}
            ${bark ? `
            if (detailedBarkHere) {
                float groove = 1.0 - smoothstep(.17, .49, barkLuma);
                float moss = (1.0 - smoothstep(0.10, 0.64, y + 0.17 * fiber)) * (0.73 - groove * 0.21);
                tint = mix(tint, vec3(0.091, 0.102, 0.039), moss);
            }
            ` : ''}
            ${weathering ? `
                #ifndef SM_NORMALBIAS
                if (vTreeSurface.w > 0.028 && detailedBarkHere) {
                    vec3 unweatheredTint = tint;
                    // World space keeps weathering continuous across joins and on the same side when a tree rotates.
                    // The signposts define north as world +X.
                    float north = smoothstep(0.03, 0.82, geometricNormalW.x);
                    float barkWidth = smoothstep(0.028, 0.15, vTreeSurface.w);
                    vec2 patinaUV = vec2(p.y * 1.17 + p.x * 0.27, p.z * 0.94 + p.x * 0.61 - p.y * 0.20);
                    tint = applyWoodPatina(tint, patinaUV, ${high ? '1.38' : '0.92'} * mix(0.36, 1.0, barkWidth) * (birch ? 0.43 : 1.0));
                    float weatherSpots = terrainNoise(patinaUV * vec2(4.3, 7.6) + vec2(7.8, 2.7));
                    float reach = mix(0.47, ${high ? '1.78' : '1.40'}, north);
                    float damp = 1.0 - smoothstep(0.12, reach, y + 0.73 * (weatherSpots - 0.49));
                    tint *= 1.0 - damp * (0.10 + 0.22 * weatherSpots) * mix(0.40, 1.0, north);
                    ${high ? `
                        float flecks = terrainNoise(patinaUV * vec2(19.0, 24.0) + vec2(3.3, 11.5));
                        float grain = mix(weatherSpots, flecks, 0.27);
                        float lichen = smoothstep(0.64, 0.78, flecks * 0.54 + weatherSpots * 0.46) * barkWidth;
                        tint = mix(tint, terrainContactLichenColor(flecks), lichen * (birch ? 0.12 : 0.46));
                    ` : 'float grain = weatherSpots;'}
                    float colonies = smoothstep(0.34, 0.70, grain + 0.11 * north + 0.035 * fiber);
                    float northMoss = colonies * damp * mix(0.22, ${high ? '0.94' : '0.79'}, north)
                        * mix(0.46, 1.0, barkWidth) * (birch ? 0.66 : 1.0);
                    vec3 mossColor = terrainContactMossColor(grain) * mix(0.90, 1.36, north);
                    tint = mix(tint, mossColor, northMoss);
                    tint = mix(unweatheredTint, tint, barkDetailFade);
                }
                #endif
            ` : ''}
            ${treeRootGroundShader(snow)}
            ${mappedRelief ? `#ifndef SM_NORMALBIAS
            if (vTreeSurface.w > 0.0 && detailedBarkHere) {
                float strength = (birch ? .65 : 1.12) * (1.0 - snowWeight) * barkDetailFade;
                normalW = treeBarkNormalW(normalW, barkUV, barkRow, strength);
            }
            #endif` : ''}
        ` : `
            bool leaf = vTreeSurface.z < 1.5;
            vec2 uv = vTreeSurface.xy;
            float seed = vTreeSurface.w;
            float across = abs(uv.x + 0.065 * sin(uv.y * 5.1 + seed));
            float rib = uv.y + across * (leaf ? .46 : .68);
            vec2 phase = leaf
                ? vec2(rib * 31.0, rib * 59.0 + across * 5.0)
                : vec2(rib * 57.0, rib * 112.0 + across * 9.0);
            phase += vec2(0.6, 1.2) * sin(uv.y * 7.3 + uv.x * 4.8 + seed);
            ${detailedGrain ? `
            float pigment = terrainNoise(vec2(uv.x * ${high ? '26.0' : '15.0'}, rib * ${high ? '38.0' : '22.0'}) + seed);
            phase += (pigment - .5) * (leaf ? vec2(.3, .7) : vec2(1.45, 2.9));
            ` : ''}
            vec2 grainCoverage = treeGrainCoverage(phase);
            vec2 strands = sin(phase);
            float stem = 1.0 - smoothstep(0.015, leaf ? .071 : .095, across);
            ${bark ? `float crownGrain = dot(strands * grainCoverage, vec2(.27, .15));
            ${detailedGrain ? `
            crownGrain += (pigment - .5) * .45;
            ` : ''}
            tint *= (leaf ? 1.04 : .92) + crownGrain * .58 + stem * .13;
            tint *= mix(vec3(.88, .92, .80), vec3(1.12, 1.07, 1.02), smoothstep(-.35, .65, crownGrain));
            ` : ''}
            ${relief ? `#ifndef SM_NORMALBIAS
            vec2 relief = vec2(.007 * strands.x + .005 * stem, .004 * strands.y);
            normalW = treeReliefNormal(normalW, p, relief, grainCoverage);
            #endif` : ''}
        `}
        return tint;
        }
    ` : ''
    material.Fragment_Definitions(fragmentDefinitions + surfaceFunction)
    if (wood) getTreeGroundSurface(scene).configure(material)
    const inputTint = cards ? `(${CARD_COLOR} * ${CARD_COLOR})` : 'vTreeColor'
    if (material instanceof PBRCustomMaterial) {
        if (nightFill) material.AddUniform('treeNightFill', 'vec2', nightFill)
        // Pale bark needs much less night fill than dark wood. Keep direct lighting intact.
        const fill = wood ? `treeNightFill.y * (${BIRCH_BARK} ? .16 : 1.0)`
            : foliageAtlas === 'conifer' ? 'treeNightFill.y * .75' : 'treeNightFill.y'
        const glow = foliageAtlas === 'rare' ? `
            // The silver and blue sprays occupy the first two cells of the upper row.
            if (vTreeFoliage.y > .5 && vTreeFoliage.x < .66667) {
                finalColor.rgb += surfaceAlbedo * (vTreeFoliage.x < .33333 ? .13 : .34);
            }` : wood ? `
            if (abs(vTreeWeather.z - ${TREE_SPECIES.ethereal.bark}.0) < .5) {
                float phase = vTreeSurface.x * 18.84956 + 1.2 * sin(vTreeSurface.y * 3.2)
                    + .45 * sin(vTreeSurface.y * 8.7);
                float vein = smoothstep(.88, 1.0, sin(phase)) * smoothstep(.04, .16, vTreeSurface.z);
                finalColor.rgb += vec3(.05, .49, .85) * (.08 + vein);
            }` : ''
        if (nightFill || glow) material.Fragment_Before_Fog(
            (nightFill ? `finalColor.rgb += surfaceAlbedo * treeNightFill.x * ${fill};` : '') + glow)
        material.Fragment_Before_Lights(hasSurface
            ? `surfaceAlbedo *= treeSurfaceColor(vPositionW, geometricNormalW, normalW, ${inputTint});`
            : `surfaceAlbedo *= ${inputTint};`)
    } else {
        material.Fragment_Before_FragColor('result.rgb = vTreeColor;')
    }
    const surfaceSamplers = wood ? 2 + Number(mappedRelief) : 0 // Bark, ground contact and optional normal map
    if (weathering || detailedGrain || snowCap) configureTerrainNoiseTexture(material, surfaceSamplers + Number(cutout))
    addShadowDepth(material, scene)
    return material
}
