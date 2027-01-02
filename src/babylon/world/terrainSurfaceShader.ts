import { RawTexture, Texture } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import type { CustomMaterial, PBRCustomMaterial } from '@babylonjs/materials'
import { STATIC_LIGHT_LIMITS, STATIC_SHADOW_LIGHT_LIMITS } from '@/babylon/scene/lighting/lightConfig'
import { Settings } from '@/settings/settings'
import { TERRAIN_ATLAS_TILES, terrainCoverPatterns } from './terrainAtlasPlacement'
import { TERRAIN_NOISE_SIZE } from './terrainNoiseShader'

export { terrainNoiseShader } from './terrainNoiseShader'

// The bedding runs through atlas, two-way blend and junction batches in one world frame.
export const bedrockShader = `
    const mat2 bedrockGrain = mat2(.894427, -.447214, .447214, .894427);
    vec2 bedrockRoof(vec3 p) {
        return bedrockGrain * (p.xz + p.y * vec2(.13, .24)) / 10.0;
    }
    vec2 bedrockWall(vec3 p, float alongX) {
        float u = mix(p.z, p.x, alongX);
        return vec2(.68 * p.y - .78 * u, .78 * p.y + .68 * u) / 10.0;
    }
`

export const bedrockFragmentShader = `${bedrockShader}
    // The normal's alpha stores the inverse sRGB darkening from bedrock.mjs.
    // Fill cracks before converting to linear light, leaving the stone grain intact.
    vec3 bedrockBlend(vec4 relief, float rockWeight, inout vec3 color) {
        float crack = 1.0 - relief.a;
        float fill = 1.0 - smoothstep(.44, .98, rockWeight);
        color += vec3(crack * fill);
        relief.xy = mix(relief.xy, vec2(.5), fill * smoothstep(.0, .10, crack));
        return relief.xyz;
    }

    vec3 bedrockFacet(vec3 p, vec3 smoothNormal, float weight) {
        vec3 facet = normalize(cross(dFdx(p), dFdy(p)));
        return normalize(mix(smoothNormal, facet * sign(facet.y), .59 * weight));
    }
`

const USE_TERRAIN_NOISE_TEXTURE = true
// Six terrain layers plus the shared marks/shadow mask. Surfaces sampling the snow contour
// must make the same procedural vs texture noise choice even when their own material is cheaper.
export const TERRAIN_SURFACE_SAMPLERS = 7
const noiseTextures = new WeakMap<Scene, RawTexture>()

function createTerrainNoiseTexture(scene: Scene) {
    const values = new Uint8Array(TERRAIN_NOISE_SIZE ** 2)
    let seed = 0x6b842af1
    for (let i = 0; i < values.length; i++) {
        seed ^= seed << 13
        seed ^= seed >>> 17
        seed ^= seed << 5
        values[i] = seed >>> 24
    }
    const texture = RawTexture.CreateLuminanceTexture(values, TERRAIN_NOISE_SIZE, TERRAIN_NOISE_SIZE, scene,
        false, false, Texture.BILINEAR_SAMPLINGMODE)
    texture.name = 'terrainNoise'
    texture.gammaSpace = false
    texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE
    return texture
}

export function configureTerrainNoiseTexture(material: PBRCustomMaterial | CustomMaterial, surfaceSamplers: number) {
    if (!USE_TERRAIN_NOISE_TEXTURE) return
    const scene = material.getScene()
    const caps = scene.getEngine().getCaps()
    const detailIndex = Settings.detailLevel.level - 1
    const staticShadowSamplers = STATIC_SHADOW_LIGHT_LIMITS[detailIndex] ? STATIC_LIGHT_LIMITS[detailIndex] : 0
    // Include environment maps, sun/personal shadow maps, and the new noise sampler.
    const requiredSamplers = surfaceSamplers + (caps.textureLOD ? 3 : 5) + 2 + staticShadowSamplers + 1
    if (caps.maxTexturesImageUnits < requiredSamplers) return
    let texture = noiseTextures.get(scene)
    if (!texture) {
        texture = createTerrainNoiseTexture(scene)
        noiseTextures.set(scene, texture)
    }
    material.AddUniform('terrainNoiseTexture', 'sampler2D', texture)
    material.Fragment_Definitions(`\n#define TERRAIN_NOISE_TEXTURE\n${material.CustomParts.Fragment_Definitions ?? ''}`)
}

// Interpolate two signed fields on the same triangle. The first zero contour
// is the main split, the second makes hairlines ending at the main split.
const soilFractureShader = `
    vec2 soilStress(vec2 cell) {
        vec3 seed = fract(cell.xyx * vec3(.1031, .1030, .0973));
        seed += dot(seed, seed.yzx + 33.33);
        vec2 stress = fract((seed.xx + seed.yz) * seed.zy) - .5;
        return stress + .37 * sign(stress);
    }

    float soilFracture(vec2 p, float opening, float pixelWidth) {
        vec2 cell = floor(p);
        vec2 local = fract(p);
        vec2 corner = local.x > local.y ? vec2(1., 0.) : vec2(0., 1.);
        vec2 stress = soilStress(cell) * (1.0 - max(local.x, local.y))
            + soilStress(cell + corner) * abs(local.x - local.y)
            + soilStress(cell + 1.0) * min(local.x, local.y);
        float branch = smoothstep(.0, .15, stress.x);
        float gap = stress.x > 0.0 ? min(stress.x, abs(stress.y)) : -stress.x;
        float thickness = mix(.020, .009, branch) * opening;
        // A dark crevice, crumbling shoulders and a faint lip in the soil.
        float width = max(thickness, pixelWidth);
        float core = 1.0 - smoothstep(.0, width, gap);
        float shoulder = 1.0 - smoothstep(.0, width * 2.7, gap);
        float lip = smoothstep(.6, 1.3, gap / width) * shoulder;
        return (.68 * core + .31 * shoulder - .60 * lip) * (thickness / width);
    }
`

// Sample in world space so growth and cracks continue through atlas rotations and blended tiles.
export function configureSoilGrowth(material: PBRCustomMaterial, soil: string, mud: string, high: boolean) {
    if (high) material.Fragment_Definitions(`${material.CustomParts.Fragment_Definitions ?? ''}${soilFractureShader}`)
    material.Fragment_Before_Lights(`${material.CustomParts.Fragment_Before_Lights ?? ''}
        {
            // Screen derivatives must stay outside the non-uniform coverage branch.
            ${high ? 'vec2 soilPixel = fwidth(vPositionW.xz);' : ''}
            float exposed = smoothstep(0.42, 0.96, ${soil}) * smoothstep(0.42, 0.84, geometricNormalW.y);
            if (exposed > 0.0) {
                vec2 p = vPositionW.xz;
                float damp = ${mud};
                float colony = terrainNoise(p * 0.64 + vec2(21.3, 5.7));
                vec2 axis = vec2(dot(p, vec2(.8, .6)), dot(p, vec2(-.6, .8)));
                float lobes = terrainNoise(axis * vec2(2.35, 3.6) + colony * 1.15);
                float tufts = terrainNoise(${high ? 'p * 9.7 + lobes * .78' : 'axis * 22.7 + lobes * 1.65'});
                float grain = ${high ? 'terrainNoise(axis * 27.0 + tufts * .6)' : 'mix(lobes, tufts, .68)'};
                float density = .47 * colony + .27 * lobes + .16 * tufts + .10 * grain + .045 * damp;
                float moss = smoothstep(.57, .76, density);
                float crust = smoothstep(.63, .82, grain * .62 + tufts * .38) * smoothstep(.54, .7, density);
                // Retain the soil grain and the darkening from meltwater beneath the growth.
                vec3 tint = mix(vec3(.81, 1.19, .79), vec3(.54, 1.13, .57), damp);
                vec3 bed = surfaceAlbedo * tint * (.68 + .57 * grain);
                vec3 lichen = vec3(.146, .153, .084) * (.8 + .32 * lobes);
                vec3 growth = mix(surfaceAlbedo, bed, moss * exposed);
                growth = mix(growth, lichen, crust * exposed * mix(.54, .34, damp));
                surfaceAlbedo = mix(surfaceAlbedo, growth, .58);
                ${high ? `
                // Soil coverage already excludes snow, grass and rock on blended tiles.
                float dry = 1.0 - smoothstep(.24, .60, .87 * colony + .13 * lobes);
                float visibility = dry * exposed;
                if (visibility > .04) {
                    vec2 fissure = mat2(.85, .12, .48, 1.04) * axis + vec2(colony, lobes) * vec2(.43, .21)
                        + vec2(tufts, grain) * vec2(.086, .039);
                    float opening = (.46 + .54 * dry) * (.43 + .82 * lobes + .66 * grain);
                    float split = soilFracture(fissure, opening, length(soilPixel) * .85);
                    surfaceAlbedo *= 1.0 - split * visibility * mix(.68, .53, damp);
                }` : ''}
            }
        }
    `)
}

export const terrainFringeShader = `
    float terrainFringeCoverage(vec2 terrainXZ, float fromEdge, float edgeHeight, float minReach, float maxReach) {
        // Anchor the fringe to the world so it crosses wall joins.
        vec2 noisePosition = terrainXZ + vec2(edgeHeight * 1.17, -edgeHeight * 0.79);
        float clusters = terrainNoise(noisePosition * 2.55);
        #ifdef TERRAIN_SIMPLIFIED_WALL_FRINGE
        float lobes = 0.5;
        float edge = fromEdge;
        #else
        float lobes = terrainNoise(noisePosition * 8.2 + vec2(4.7, 9.3));
        float grain = terrainNoise(noisePosition * 19.0 + vec2(fromEdge * 11.0, -fromEdge * 13.0)) - 0.5;
        float edge = fromEdge + grain * 0.10;
        #endif
        float shape = smoothstep(0.17, 0.86, clusters) * 0.78 + lobes * 0.22;
        float reach = mix(minReach, maxReach, shape);
        float feather = mix(0.085, 0.15, lobes);
        float thickness = mix(0.68, 1.0, smoothstep(0.18, 0.62, clusters));
        return thickness * (1.0 - smoothstep(max(0.015, reach - feather), reach + feather, edge));
    }
`
export const terrainGroundWickingShader = `
    float terrainGroundWetness(vec2 base, float aboveGround, float patches, float maxReach, float wear) {
        float pockets = terrainNoise((base + aboveGround * vec2(0.18, -0.12)) * 4.6 + vec2(8.2, 2.6));
        float blotches = smoothstep(0.25, 0.72, pockets * 0.74 + patches * 0.26);
        float reach = mix(0.16, maxReach, blotches) * mix(0.68, 1.0, min(wear, 1.0));
        float wetEdge = 1.0 - smoothstep(reach * 0.30, reach, aboveGround);
        return min(0.9, wetEdge * mix(0.26, 1.0, blotches) * wear * 1.3);
    }
    vec3 terrainWetWoodColor(vec3 color, float wetness) {
        return color * mix(vec3(1.0), vec3(0.32, 0.36, 0.38), wetness);
    }
`

const snowPatch = terrainCoverPatterns[0]
const [snowU, snowV] = snowPatch.origins[0]
const snowPatchBottom = TERRAIN_ATLAS_TILES - snowV - snowPatch.size

export const terrainContactMossShader = `
    vec3 terrainContactMossColor(float grain) {
        return toLinearSpace(mix(vec3(0.20, 0.25, 0.14), vec3(0.34, 0.41, 0.24), grain));
    }
    vec3 terrainContactLichenColor(float grain) {
        return toLinearSpace(mix(vec3(0.38, 0.31, 0.20), vec3(0.55, 0.47, 0.34), grain));
    }
`

export const terrainContactSnowShader = `
    vec3 masonrySnowAlbedo(vec3 texel) {
        return toLinearSpace(texel * vec3(0.95, 0.975, 1.0));
    }
    vec2 terrainContactSnowUV(vec2 worldXZ, float aboveSnow) {
        // Project the atlas patch up the face so the grain stays visible on vertical surfaces.
        vec2 patchUV = worldXZ + vec2(0.73, 0.89) * aboveSnow;
        patchUV = ${snowPatch.size}.0 - abs(mod(patchUV, ${2 * snowPatch.size}.0) - ${snowPatch.size}.0);
        return (vec2(${snowU}, ${snowPatchBottom}) + clamp(patchUV, 0.004, ${snowPatch.size - 0.004}))
            / ${TERRAIN_ATLAS_TILES}.0;
    }
`
