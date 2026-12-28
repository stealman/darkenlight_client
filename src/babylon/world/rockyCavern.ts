import { Color3, Mesh, PBRMaterial, PBRMaterialDefines, ShaderMaterial, Texture, TransformNode, VertexData } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { buildRockyCavern, type CavernDetail, type CavernLayout } from './rockyCavernSurface'
import { terrainNoiseShader } from './terrainNoiseShader'
import { terrainContactMossShader } from './terrainSurfaceShader'
import { cavernBiomes, cavernBiomeMask } from './cavernBiomes'
import { configureMobReveals, forEachMobReveal } from './screenReveal'

const cavernAtlases = new WeakMap<Scene, Map<string, Texture>>()
// Shader channels are limestone, shared Rocky/Dark stone and ice.
const profiles = [cavernBiomes[3], cavernBiomes[1], cavernBiomes[2]]
const profileMasks = profiles.map(profile => cavernBiomes.reduce((mask, biome, i) =>
    biome.atlas === profile.atlas ? mask | (1 << i) : mask, 0))

function cavernAtlas(scene: Scene, file: string, normal: boolean) {
    let textures = cavernAtlases.get(scene)
    if (!textures) { textures = new Map(); cavernAtlases.set(scene, textures) }
    let texture = textures.get(file)
    if (!texture) {
        texture = new Texture('/images/indoor/' + file + '.png', scene, false, false)
        texture.gammaSpace = !normal
        texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE
        texture.anisotropicFilteringLevel = 8
        textures.set(file, texture)
    }
    return texture
}

export function createCavernRockMaterial(scene: Scene, mask: number, detail: CavernDetail | 'simple', reveal = false) {
    const material = new PBRCustomMaterial(reveal ? 'rockyCavernReveal' : 'rockyCavern', scene)
    material.albedoColor = Color3.White()
    material.metallic = 0
    material.roughness = 0.94
    material.directIntensity = 0.93
    material.usePhysicalLightFalloff = false
    material.maxSimultaneousLights = 6
    const active = [0, 1, 2].filter(i => mask & profileMasks[i])
    const mixed = (mask & (mask - 1)) !== 0
    const lowDetail = detail === 'LOW'
    const mediumDetail = detail === 'MEDIUM'
    const hasRelief = mediumDetail || detail === 'HIGH'
    const hasMoss = active.some(i => i !== 2)
    for (const i of active) {
        material.AddUniform('cavernColor' + i, 'sampler2D', cavernAtlas(scene, profiles[i].atlas + '-albedo', false))
        if (hasRelief) {
            material.AddUniform('cavernNormal' + i, 'sampler2D', cavernAtlas(scene, profiles[i].atlas + '-normal', true))
        }
    }
    const sampler = (name: string, kind: string) => `vec3 ${name}(vec2 p, vec2 cell) {
        vec2 dx = vec2(0.0), dy = vec2(0.0);
        #ifdef WEBGL2
            // Use the unwrapped gradients so crossing a repeat boundary doesn't inflate the mip level.
            dx = dFdx(p); dy = dFdy(p);
        #endif
        ${active.length === 1 ? `return rockySample(cavern${kind}${active[0]}, p, cell, dx, dy);` : `
            vec3 result = vec3(0.0);
            ${active.map(i => `if (biomeWeights[${i}] > 0.0) result += biomeWeights[${i}] * rockySample(cavern${kind}${i}, p, cell, dx, dy);`).join('\n')}
            return result;`}
    }`
    if (reveal) {
        // Keep the opaque lighting calculation and blend the final colour like the house cutout.
        material.customShaderNameResolve = (...args) => {
            const defines = args[4]
            if (defines instanceof PBRMaterialDefines) defines.ALPHABLEND = false
            return material.Builder(...args)
        }
        material.useSpecularOverAlpha = false
        material.useRadianceOverAlpha = false
        material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND
        material.alpha = 0.999
        material.forceDepthWrite = true
        material.AddUniform('cavernReveal', 'vec4', null)
        material.AddUniform('cavernRevealPlane', 'vec4', null)
        material.AddUniform('cavernTargetReveal', 'vec4', null)
        material.AddUniform('cavernTargetPlane', 'vec4', null)
        configureMobReveals(material)
    }
    material.AddAttribute('cavernSurface')
    if (mixed) material.AddAttribute('cavernBiome')
    // Only the single-biome material is shared with the movable stone batches.
    const movableStones = !mixed && detail !== 'simple'
    const stoneVaryings = movableStones ? `
        #ifdef THIN_INSTANCES
            #define CAVERN_STONE_INSTANCES
            varying vec3 vStonePosition;
            varying mat3 vStoneAxes;
        #endif
    ` : ''
    if (movableStones) {
        material.AddAttribute('uvc')
        material.Vertex_After_WorldPosComputed(`
            #ifdef CAVERN_STONE_INSTANCES
                vStonePosition = worldPos.xyz;
                vStoneAxes = mat3(1.0);
                if (any(notEqual(uvc, vec2(0.0)))) {
                    vec3 size = vec3(length(finalWorld[0].xyz), length(finalWorld[1].xyz), length(finalWorld[2].xyz));
                    vStonePosition = position * size + vec3(uvc.x, 0.0, uvc.y);
                    vStoneAxes = mat3(finalWorld[0].xyz / size.x, finalWorld[1].xyz / size.y, finalWorld[2].xyz / size.z);
                }
            #endif
        `)
    }
    material.Vertex_Definitions(`attribute vec4 cavernSurface; varying vec4 vCavernSurface;
        ${stoneVaryings}
        #ifdef CAVERN_STONE_INSTANCES
            attribute vec2 uvc;
        #endif
        ${mixed ? 'attribute vec3 cavernBiome; varying vec3 vCavernBiome;' : ''}`)
    material.Vertex_MainBegin(`vCavernSurface = cavernSurface; ${mixed ? 'vCavernBiome = cavernBiome;' : ''}`)
    material.Fragment_Definitions(`
        ${reveal ? `
            float cavernCutout(vec4 circle, vec4 plane, vec3 position) {
                if (circle.z <= 0.0 || circle.w <= 0.0) return 0.0;
                vec2 offset = gl_FragCoord.xy - circle.xy;
                float radiusSquared = dot(offset, offset) * circle.z;
                if (radiusSquared >= 1.0) return 0.0;
                float towardCamera = dot(plane.xy, position.xz) + plane.z;
                float foreground = smoothstep(0.0, 0.82, towardCamera) * smoothstep(0.0, 0.56, position.y - plane.w);
                return circle.w * foreground * (1.0 - smoothstep(0.5, 1.0, sqrt(radiusSquared)));
            }
        ` : ''}
        const float rockyDetail = ${detail === 'HIGH' ? '2.0' : hasRelief ? '1.0' : '0.0'};
        ${terrainNoiseShader}
        ${hasMoss ? terrainContactMossShader : ''}
        varying vec4 vCavernSurface;
        ${stoneVaryings}
        ${mixed ? 'varying vec3 vCavernBiome;' : ''}
        vec3 biomeWeights;
        float cavernWet;
        float cavernMoss;
        float cavernIce;
        float frostRoughness;
        vec3 rockySample(sampler2D atlas, vec2 p, vec2 cell, vec2 dx, vec2 dy) {
            // The opposite edges are copied into each cell's gutters.
            const vec2 grid = vec2(0.25, 0.5);
            const float gutter = 12.0 / 512.0;
            const vec2 scale = (1.0 - 2.0 * gutter) * grid;
            vec2 uv = (cell + gutter) * grid + fract(p) * scale;
            #ifdef WEBGL2
                return textureGrad(atlas, uv, dx * scale, dy * scale).rgb;
            #else
                return texture2D(atlas, uv).rgb;
            #endif
        }
        ${sampler('rockyColor', 'Color')}
        ${hasRelief ? `
        ${sampler('rockyNormal', 'Normal')}
        vec2 rockySlope(vec2 p, vec2 cell) {
            vec3 normal = rockyNormal(p, cell) * 2.0 - 1.0;
            return normal.xy / max(normal.z, 0.3);
        }
        vec2 rockyWorldSlope(vec2 slope, mat2 rotation) {
            return vec2(dot(slope, rotation[0]), dot(slope, rotation[1]));
        }
        ` : ''}
    `)
    material.Fragment_Before_Lights(`
        #ifdef CAVERN_STONE_INSTANCES
            vec3 p = vStonePosition;
            vec3 projectionNormal = geometricNormalW * vStoneAxes;
        #else
            vec3 p = vPositionW;
            vec3 projectionNormal = geometricNormalW;
        #endif
        ${!mixed ? `biomeWeights = vec3(${[0, 1, 2].map(i => i === active[0] ? '1.0' : '0.0').join(', ')});` : `
            float rockyWeight = max(0.0, 1.0 - dot(vCavernBiome, vec3(1.0)));
            biomeWeights = vec3(vCavernBiome.z, rockyWeight + vCavernBiome.x, vCavernBiome.y);
            float blendNoise = terrainProceduralNoise(p.xz * 1.31 + p.y * vec2(0.51, 0.43));
            biomeWeights *= vec3(0.56 + blendNoise, 1.56 - blendNoise, 0.65 + blendNoise * 0.73);
            biomeWeights /= max(dot(biomeWeights, vec3(1.0)), 0.001);`}
        cavernIce = biomeWeights.z;
        float darkFaceting = 0.0;
        ${active.includes(1) ? `
            #ifdef WEBGL2
                // Keep the steep Dark Cavern fractures crisp under moving lights.
                vec3 facet = cross(dFdx(vPositionW), dFdy(vPositionW));
                facet *= inversesqrt(max(dot(facet, facet), 1e-16));
                facet *= dot(facet, geometricNormalW) < 0.0 ? -1.0 : 1.0;
                darkFaceting = biomeWeights.y * smoothstep(0.18, 0.58, 1.0 - abs(facet.y));
                normalW = normalize(mix(normalW, facet, darkFaceting * 0.84));
            #endif
        ` : ''}
        float floorCracks = dot(biomeWeights, vec3(${profiles.map(biome => biome.floorCracks.toFixed(2)).join(', ')}));
        vec3 weights = pow(abs(projectionNormal), vec3(4.0));
        weights /= max(dot(weights, vec3(1.0)), 0.001);
        vec2 grain = vec2(p.x + p.z * 0.57, p.z - p.x * 0.48);
        float broad = terrainProceduralNoise(grain * 0.27);
        float mottling = terrainProceduralNoise(grain * 0.47 + vec2(17.1, -8.5));
        float faults = terrainProceduralNoise(p.xz * 0.96 + p.y * vec2(0.34, -0.44));
        float exposed = 1.0 - weights.y;
        bool slab = vCavernSurface.z > 1.5;
        bool loose = vCavernSurface.z > 0.5 && !slab;
        vec2 wall = loose ? vec2(3.0, 1.0) : vec2(0.0, 1.0);
        vec2 floorCell = slab ? vec2(2.0, 1.0) : loose ? wall : vec2(0.0);
        float rockScale = slab ? 1.64 : 1.0;
        vec2 uvX = p.zy * vec2(0.29, 0.38) * rockScale;
        vec2 uvZ = p.xy * vec2(0.31, 0.35) * rockScale + 0.28;
        vec2 uvFloor = p.xz * 0.182 * rockScale;
        const mat2 slateRotation = mat2(0.68, -0.73, 0.73, 0.68);
        vec2 uvSlate = slateRotation * p.xz * 0.199 + vec2(0.31, 0.71);
        float bedrock = smoothstep(0.40, 0.76, broad + (mottling - 0.5) * 0.26);
        ${lowDetail ? `
        vec3 floorColor = mix(rockyColor(uvFloor, floorCell), rockyColor(uvSlate, vec2(1.0, 0.0)),
            loose || slab ? 0.0 : bedrock);
        ` : `
        const mat2 ochreRotation = mat2(0.83, 0.56, -0.56, 0.83);
        vec2 uvOchre = ochreRotation * p.xz * 0.154 - vec2(0.41, 0.28);
        ${mediumDetail ? '' : `
        const mat2 screeRotation = mat2(-0.24, 0.97, -0.97, -0.24);
        vec2 uvScree = screeRotation * p.xz * 0.215 + vec2(0.76, 0.42);
        `}
        float dust = smoothstep(0.38, 0.75, mottling * 0.74 + (1.0 - broad) * 0.40);
        float scree = smoothstep(0.62, 0.94, faults * 0.70 + vCavernSurface.w * 0.44) * 0.81 * floorCracks;
        vec4 floorLayers = vec4(1.0, 0.0, 0.0, 0.0);
        // MEDIUM keeps the scree pattern by giving its weight to the slate sample.
        if (!loose && !slab) floorLayers = vec4((1.0 - bedrock) * (1.0 - dust), bedrock * (1.0 - dust), dust, 0.0)
            * (1.0 - scree) + ${mediumDetail ? 'vec4(0.0, scree, 0.0, 0.0)' : 'vec4(0.0, 0.0, 0.0, scree)'};
        vec3 floorColor = rockyColor(uvFloor, floorCell) * floorLayers.x
            + rockyColor(uvSlate, vec2(1.0, 0.0)) * floorLayers.y
            + rockyColor(uvOchre, vec2(2.0, 0.0)) * floorLayers.z${mediumDetail ? '' : `
            + rockyColor(uvScree, vec2(3.0, 0.0)) * floorLayers.w`};
        `}
        vec3 rock = rockyColor(uvX, wall) * weights.x + floorColor * weights.y
            + rockyColor(uvZ, wall) * weights.z;
        vec2 split = vec2((p.x + p.z * 0.69) * 0.24, p.y * 0.36 + p.x * 0.11) * rockScale;
        vec2 mantle = vec2((p.z - p.x * 0.56) * 0.21, p.y * 0.27 - p.z * 0.07) * rockScale;
        float cracksMask = (loose ? 0.0 : 0.64) * smoothstep(0.40, 0.76, faults) * exposed;
        float weathering = (loose ? 0.0 : 0.55) * smoothstep(0.39, 0.78, mottling - broad * 0.23 + 0.12) * exposed;
        if (rockyDetail > 0.5) rock = mix(rock, rockyColor(split, vec2(1.0, 1.0)), cracksMask);
        if (rockyDetail > 1.5) rock = mix(rock, rockyColor(mantle, vec2(2.0, 1.0)), weathering);
        float trickles = terrainProceduralNoise(vec2((p.x - p.z * 0.78) * 3.1, p.y * 0.58));
        float wetness = dot(biomeWeights, vec3(${profiles.map(biome => biome.wetness.toFixed(2)).join(', ')}));
        float dampExposure = vCavernSurface.y * 0.74 * wetness + trickles * 0.33;
        float soakedFloor = smoothstep(0.92, 1.47, vCavernSurface.y) * (1.0 - exposed);
        float wetRock = smoothstep(0.56, 0.91, dampExposure) * mix(0.27, 1.0, exposed);
        cavernWet = step(0.5, rockyDetail) * max(wetRock, soakedFloor * 0.67);
        frostRoughness = 0.94;
        if (cavernIce > 0.0) {
            float melt = terrainProceduralNoise(vec2(p.x + p.z * 0.61, p.y + p.z * 0.63) * 0.91);
            float frostMidpoint = 1.0 - ${cavernBiomes[2].iceGloss.toFixed(2)};
            float frost = smoothstep(frostMidpoint - 0.16, frostMidpoint + 0.16,
                melt * 0.66 + broad * 0.25 + trickles * 0.09);
            float glaze = (1.0 - frost) * smoothstep(0.20, 0.73, 0.38 + vCavernSurface.y * 0.45 + melt * 0.35);
            frostRoughness = mix(0.24, 0.84, frost);
            cavernWet = mix(cavernWet, max(cavernWet * 0.45, glaze * 0.92), cavernIce);
            vec3 frozen = mix(rock * vec3(0.87, 0.97, 1.06), rock * 0.84 + vec3(0.105, 0.12, 0.125), frost * 0.78);
            rock = mix(rock, frozen, cavernIce);
        }
        float contact = vCavernSurface.w * mix(0.16, 0.46, broad);
        float shading = mix(0.87 + broad * 0.24 + mottling * 0.07, 0.82 + broad * 0.30, exposed);
        surfaceAlbedo *= toLinearSpace(rock) * (shading - contact)
            * mix(vec3(1.0), mix(vec3(0.64, 0.76, 0.80), vec3(0.73, 0.88, 0.94), cavernIce), cavernWet);
        cavernMoss = 0.0;
        ${hasMoss ? `
            // Colonies spread around damp rock and leave the wettest cores exposed.
            float wallFace = smoothstep(0.18, 0.72, exposed);
            float wallFoot = smoothstep(0.12, 0.58, vCavernSurface.w);
            float rockyShelter = max(wallFace, wallFoot);
            float rockySpread = biomeWeights.x * rockyShelter;
            float mossExposure = ${lowDetail ? 'vCavernSurface.y * 0.74 * wetness + broad * 0.33' : 'dampExposure'};
            float mossDamp = mossExposure + rockySpread * 0.10;
            if (!loose && !slab && cavernIce < 1.0 && mossDamp > 0.39) {
                vec2 mossPosition = p.xz + p.y * vec2(0.59, 0.73);
                float clusters = terrainProceduralNoise(mossPosition * 2.45 + vec2(14.1, 6.7));
                float tufts = ${lowDetail ? 'mottling' : mediumDetail ? 'faults' : 'terrainProceduralNoise(mossPosition * 17.0 + vec2(2.4, 17.9))'};
                float habitat = smoothstep(0.39, 0.66, mossDamp)
                    * (1.0 - 0.78 * smoothstep(0.69, 0.97, mossExposure))
                    * (1.0 - smoothstep(1.03, 1.46, vCavernSurface.y));
                float spread = rockySpread * 0.05;
                float colonies = smoothstep(mix(0.46, 0.41, exposed) - spread, 0.70 - spread,
                    clusters * 0.69 + tufts * 0.31);
                float rockyCoverage = mix(0.62, 1.30, rockyShelter);
                cavernMoss = clamp(colonies * habitat * (1.0 - cavernIce) * mix(1.0, rockyCoverage, biomeWeights.x), 0.0, 1.0);
                vec3 moss = terrainContactMossColor(smoothstep(0.28, 0.75, tufts)) * mix(vec3(0.92, 0.92, 0.71),
                    vec3(0.60, 0.68, 0.51), biomeWeights.y);
                moss *= 1.0 - 0.23 * biomeWeights.x;
                surfaceAlbedo = mix(surfaceAlbedo, moss * (shading - contact * 0.50), cavernMoss * 0.89);
            }
        ` : ''}
        ${mask & 2 ? `surfaceAlbedo *= mix(1.0, 0.52, ${mixed ? 'vCavernBiome.x' : '1.0'});` : ''}
        ${hasRelief ? `{
            vec2 sx = rockySlope(uvX, wall), sz = rockySlope(uvZ, wall);
            vec2 sy = rockySlope(uvFloor, floorCell) * floorLayers.x
                + rockyWorldSlope(rockySlope(uvSlate, vec2(1.0, 0.0)), slateRotation) * floorLayers.y
                + rockyWorldSlope(rockySlope(uvOchre, vec2(2.0, 0.0)), ochreRotation) * floorLayers.z${mediumDetail ? '' : `
                + rockyWorldSlope(rockySlope(uvScree, vec2(3.0, 0.0)), screeRotation) * floorLayers.w`};
            float wallStrength = mix(1.29, 1.88, step(1.5, rockyDetail));
            vec3 relief = (vec3(0.0, sx.y, sx.x) * weights.x + vec3(sz.x, sz.y, 0.0) * weights.z) * wallStrength
                + vec3(sy.x, 0.0, sy.y) * weights.y * (loose || slab ? 1.24 : 0.77 * floorCracks);
            vec2 fracture = rockySlope(split, vec2(1.0, 1.0));
            relief = mix(relief, vec3(fracture.x * 0.82 + fracture.y * 0.31, fracture.y, fracture.x * 0.56) * wallStrength, cracksMask);
            if (rockyDetail > 1.5) {
                vec2 weather = rockySlope(mantle, vec2(2.0, 1.0));
                relief = mix(relief, vec3(-weather.x * 0.49, weather.y, weather.x * 0.87 - weather.y * 0.26) * wallStrength, weathering);
            }
            #ifdef CAVERN_STONE_INSTANCES
                relief = vStoneAxes * relief;
            #endif
            relief -= normalW * dot(relief, normalW);
            relief /= max(1.0, length(relief) / 1.12);
            normalW = normalize(normalW + relief * (slab ? 0.89 : 1.0) * mix(1.0, 0.65, cavernWet)
                * mix(1.0, 0.69, cavernIce) * mix(1.0, 0.65, darkFaceting) * (1.0 - cavernMoss * 0.49));
        }` : ''}
    `)
    material.Fragment_Custom_MetallicRoughness(`
        metallicRoughness.g = mix(metallicRoughness.g, frostRoughness, cavernIce);
        metallicRoughness.g = mix(metallicRoughness.g, mix(0.36, 0.17, cavernIce), cavernWet);
        metallicRoughness.g = mix(metallicRoughness.g, 0.92, cavernMoss);
    `)
    material.Fragment_Before_FragColor(`
        ${reveal ? `
        float cutout = max(cavernCutout(cavernReveal, cavernRevealPlane, vPositionW.xyz),
            cavernCutout(cavernTargetReveal, cavernTargetPlane, vPositionW.xyz));
        ${forEachMobReveal('cutout = max(cutout, cavernCutout(mobCircle, mobInfo, vPositionW.xyz));')}
        finalColor.a = 1.0 - cutout;
        ` : ''}
        finalColor.rgb = mix(finalColor.rgb, vec3(0.014, 0.013, 0.014),
            smoothstep(0.02, 0.97, vCavernSurface.x));
        // Negative depth fades into reflected light at the top of an ascending passage.
        if (vCavernSurface.x < 0.0) {
            vec3 haze = mix(vec3(0.79, 0.73, 0.63), vec3(0.54, 0.82, 0.99), cavernIce);
            finalColor.rgb = mix(finalColor.rgb, haze, smoothstep(0.0, 1.0, -vCavernSurface.x));
        }
    `)
    return material
}

export function createCavernMistMaterial(scene: Scene) {
    const material = new ShaderMaterial('rockyCavernMist', scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            attribute vec2 uv;
            attribute float mistOpacity;
            uniform mat4 worldViewProjection;
            varying vec2 vUV, vFloor;
            varying float vOpacity;
            void main() {
                vUV = uv;
                vFloor = position.xz;
                vOpacity = mistOpacity;
                gl_Position = worldViewProjection * vec4(position, 1.0);
            }
        `,
        fragmentSource: `
            precision highp float;
            uniform float time;
            uniform float cavernDecorationFade;
            varying vec2 vUV, vFloor;
            varying float vOpacity;
            ${terrainNoiseShader}
            void main() {
                float edge = 1.0 - smoothstep(0.02, 1.0, length(vUV * 2.0 - 1.0));
                vec2 flow = vFloor * vec2(0.87, 1.42) + time * vec2(0.095, -0.074);
                float bands = terrainProceduralNoise(flow * 0.64 + 15.0);
                float wisps = terrainProceduralNoise(flow + bands * 0.82 - time * 0.017);
                float alpha = edge * smoothstep(0.18, 0.87, wisps * 0.75 + bands * 0.25);
                gl_FragColor = vec4(0.22, 0.33, 0.40, alpha * 0.36 * vOpacity * cavernDecorationFade);
            }
        `,
    }, {attributes: ['position', 'uv', 'mistOpacity'], uniforms: ['worldViewProjection', 'time', 'cavernDecorationFade'], needAlphaBlending: true})
    material.backFaceCulling = false
    material.disableDepthWrite = true
    material.setFloat('cavernDecorationFade', 1)
    material.onBindObservable.add(() => material.getEffect()?.setFloat('time', performance.now() * 0.001))
    return material
}

export class RockyCavern {
    readonly rock: Mesh
    private readonly materials = new Map<string, PBRMaterial>()
    private readonly mist: Mesh

    constructor(parent: TransformNode) {
        this.rock = new Mesh('rockyCavernSurface', parent.getScene())
        this.rock.parent = parent
        this.rock.receiveShadows = true
        this.mist = new Mesh('rockyCavernMist', parent.getScene())
        this.mist.parent = parent
        this.mist.isPickable = false
        this.mist.alphaIndex = 10
        this.mist.material = createCavernMistMaterial(parent.getScene())
        this.mist.setEnabled(false)
    }

    render(layout: CavernLayout, detail: CavernDetail) {
        return this.applySurface(buildRockyCavern(layout, detail), detail)
    }

    hide() {
        this.rock.setEnabled(false)
        this.mist.setEnabled(false)
    }

    applySurface(surfaceData: ReturnType<typeof buildRockyCavern>, detail: CavernDetail) {
        const {positions, indices, surface, biomeWeights, mistPositions, mistUvs, mistIndices, mistOpacity, heightAt, walkHeightAt} = surfaceData
        const mask = cavernBiomeMask(biomeWeights)
        const key = `${detail}:${mask}`
        let material = this.materials.get(key)
        if (!material) {
            material = createCavernRockMaterial(this.rock.getScene(), mask, detail)
            this.materials.set(key, material)
        }
        this.rock.material = material
        const data = new VertexData()
        data.positions = positions
        data.indices = indices
        const normals: number[] = []
        VertexData.ComputeNormals(positions, indices, normals)
        data.normals = normals
        data.applyToMesh(this.rock)
        this.rock.setVerticesData('cavernSurface', surface, false, 4)
        if (mask & (mask - 1)) this.rock.setVerticesData('cavernBiome', Float32Array.from(biomeWeights, value => value / 255), false, 3)
        this.rock.setEnabled(indices.length > 0)
        this.mist.setEnabled(mistIndices.length > 0)
        if (mistIndices.length) {
            const mist = new VertexData()
            mist.positions = mistPositions
            mist.uvs = mistUvs
            mist.indices = mistIndices
            mist.applyToMesh(this.mist)
            this.mist.setVerticesData('mistOpacity', mistOpacity, false, 1)
        }
        return {heightAt, walkHeightAt}
    }
}
