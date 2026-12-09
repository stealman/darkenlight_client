import { Color3, ShadowDepthWrapper, type Scene } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { Materials } from '../materials'
import { clothSurfaceShader } from './clothSurfaceShader'
import { terrainGroundWickingShader } from './terrainSurfaceShader'

export function configureTrashPileWeather(material: PBRCustomMaterial, saturation: number) {
    const parts = material.CustomParts
    material.AddAttribute('trashGround')
    material.Vertex_Definitions(`
        ${parts.Vertex_Definitions ?? ''}
        attribute vec2 trashGround;
        varying vec2 vTrashGround;
    `)
    material.Vertex_MainBegin(`${parts.Vertex_MainBegin ?? ''}\nvTrashGround = trashGround;`)
    material.Fragment_Definitions(`
        ${parts.Fragment_Definitions ?? ''}
        ${terrainGroundWickingShader}
        varying vec2 vTrashGround;
    `)
    material.Fragment_Before_Lights(`
        ${parts.Fragment_Before_Lights ?? ''}
        float trashLuma = dot(surfaceAlbedo, vec3(.2126, .7152, .0722));
        surfaceAlbedo = mix(vec3(trashLuma), surfaceAlbedo, ${saturation.toFixed(2)});
        float trashAboveGround = max(0., vPositionW.y - vTrashGround.x);
        if (vTrashGround.y > .5 && trashAboveGround < .27) {
            vec2 ground = mod(vPositionW.xz, 48.);
            float patches = terrainNoise((ground + trashAboveGround * vec2(.67, -.51)) * 5.8 + vec2(3.7, 5.2));
            float wet = terrainGroundWetness(ground, trashAboveGround, patches, .27, 1.);
            vec3 clay = toLinearSpace(mix(vec3(.28,.205,.148), vec3(.39,.30,.22), patches));
            surfaceAlbedo = mix(terrainWetWoodColor(surfaceAlbedo, wet * .29), clay, wet * .84);
        }
    `)
    return material
}

export function createTrashPileMaterial(scene: Scene, cloth: boolean) {
    const material = new PBRCustomMaterial(cloth ? 'trashPileRags' : 'trashPileScrap', scene)
    material.albedoColor = Color3.White()
    material.roughness = 0.94
    material.metallic = 0
    material.specularIntensity = cloth ? 0.31 : 0.69
    material.usePhysicalLightFalloff = false
    material.maxSimultaneousLights = 6
    material.backFaceCulling = !cloth
    material.twoSidedLighting = cloth
    const atlas = cloth ? Materials.staticSurfaceMaterial!.albedoTexture! : Materials.blockMat1!.albedoTexture!
    material.AddUniform('trashAtlas', 'sampler2D', atlas)
    for (const attr of ['pileUv', 'trashTint', 'trashWeather']) material.AddAttribute(attr)
    const varyings = `
        varying vec2 vPileUv;
        varying vec4 vTrashTint;
        varying vec4 vTrashWeather;
        ${cloth ? 'varying float vTrashFoldHeight;' : ''}
    `
    material.Vertex_Definitions(`
        attribute vec2 pileUv;
        attribute vec4 trashTint;
        attribute vec4 trashWeather;
        ${varyings}
    `)
    material.Vertex_MainBegin(`vPileUv = pileUv; vTrashTint = trashTint; vTrashWeather = trashWeather;
        ${cloth ? 'vTrashFoldHeight = position.y;' : ''}`)
    material.Fragment_Definitions(`
        ${varyings}
        ${clothSurfaceShader}
        float trashWetness;
        float trashRust;
    `)
    material.Fragment_Before_Lights(cloth ? /* glsl */ `
        float seed = vTrashTint.a * 71.0;
        vec2 p = vPileUv + vec2(seed, seed * 0.71);
        float broad = terrainProceduralNoise(p * vec2(3.9, 3.2));
        float mottling = terrainProceduralNoise(p * 12.3 + broad * 1.8);
        float grit = terrainProceduralNoise(p * 58.0);
        float dye = terrainProceduralNoise(p * vec2(3.7, 8.5));
        float tide = broad * 0.65 + mottling * 0.35;
        float edge = min(min(vPileUv.x, 1.0 - vPileUv.x), min(vPileUv.y, 1.0 - vPileUv.y));
        float torn = smoothstep(0.64, 0.87, mottling * 0.55 + grit * 0.37 + dye * 0.21);
        if (edge < 0.047 && torn > 0.42 || edge > 0.068 && mottling > 0.87 && broad < 0.42) discard;
        float groundContact = 1.0 - smoothstep(0.035, 0.24, vTrashFoldHeight + (mottling - 0.5) * 0.14);
        float soilLine = tide * 0.84 + groundContact * 0.21 + (1.0 - min(edge * 5.2, 1.0)) * 0.10;
        trashWetness = smoothstep(0.51, 0.86, soilLine + vTrashWeather.a * 0.28) * vTrashWeather.a;
        float mud = smoothstep(0.34, 0.76, soilLine * 0.88 + grit * 0.12);
        float ring = smoothstep(0.40, 0.51, soilLine) * (1.0 - smoothstep(0.52, 0.62, soilLine));

        vec2 bent = p + vec2(mottling * 0.022, dye * 0.031);
        float coarse = clothStrands(bent * vec2(83.0, 17.0));
        float thread = clothStrands(bent.yx * vec2(109.0, 18.0));
        float nap = clothStrands(bent * vec2(39.0, 81.0));
        vec2 fleeceUV = (vec2(1.18, 1.18) + vPileUv * 0.64) * vec2(0.0625, 0.25);
        float fleece = texture2D(trashAtlas, fleeceUV).g;
        vec3 dyed = vTrashTint.rgb * (0.66 + dye * 0.42 + fleece * 0.29);
        float pattern = terrainHash(vec2(seed, 8.7));
        float wear = smoothstep(0.19, 0.65, mottling * 0.48 + dye * 0.52);
        vec2 weave = vPileUv + (bent - p) * 0.73;
        if (pattern > 0.48 && pattern < 0.72) {
            float bands = sin(weave.x * (19.8 + pattern * 22.0) + weave.y * (seed - 28.0) * 0.09);
            float stripes = smoothstep(0.22, 0.66, bands) * wear;
            dyed = mix(dyed, mix(vTrashTint.rgb, vec3(0.56, 0.48, 0.34), 0.60), stripes * 0.64);
        } else if (pattern >= 0.72 && pattern < 0.88) {
            vec2 grid = sin(weave * vec2(27.5, 23.0) + vec2(seed, seed * 0.66));
            float check = smoothstep(-0.15, 0.42, grid.x * grid.y) * wear;
            dyed = mix(dyed, dyed * 0.51 + vec3(0.018, 0.015, 0.012), check * 0.77);
        } else if (pattern >= 0.88) {
            float patchEdge = weave.x + 0.32 * weave.y + (mottling - 0.5) * 0.09;
            float mendedArea = smoothstep(0.57, 0.62, patchEdge);
            float patchSeam = (1.0 - smoothstep(0.009, 0.022, abs(patchEdge - 0.60))) * wear;
            dyed = mix(dyed, dyed * 0.49 + vec3(0.13, 0.095, 0.060), mendedArea * 0.78);
            dyed += patchSeam * vec3(0.072, 0.055, 0.036);
        }
        float seam = (1.0 - smoothstep(0.007, 0.018, abs(edge - 0.035))) * smoothstep(0.30, 0.64, dye);
        float stitching = smoothstep(0.13, 0.62, sin((vPileUv.x + vPileUv.y) * 207.0)) * seam;
        dyed += stitching * vec3(0.062, 0.045, 0.023);
        float caked = smoothstep(0.44, 0.81, mottling * 0.68 + grit * 0.32);
        vec3 sediment = mix(vTrashWeather.rgb, vec3(dot(vTrashWeather.rgb, vec3(0.2126, 0.7152, 0.0722))), 0.24);
        vec3 dirt = sediment * mix(0.32 + grit * 0.40 + mottling * 0.24, 0.19 + grit * 0.21, caked);
        float dirtCover = clamp(0.13 + mud * (0.46 + pattern * 0.24) + groundContact * 0.18 + ring * 0.14, 0.0, 0.97);
        surfaceAlbedo = mix(dyed, dirt, dirtCover);
        surfaceAlbedo *= (0.88 + coarse * 0.48 + thread * 0.51 + nap * 0.32) * (1.0 - trashWetness * 0.57);
        surfaceAlbedo += sediment * smoothstep(0.70, 0.94, grit) * mud * (1.0 - trashWetness) * 0.21;
        float relief = coarse * 0.0016 + thread * 0.0011 + nap * 0.0007 + caked * mud * grit * 0.0012;
        normalW = clothReliefNormal(vPositionW, normalW, relief);
    ` : /* glsl */ `
        float metal = vTrashWeather.z;
        float seed = vTrashTint.a * 59.0;
        vec2 p = vPileUv + vec2(seed, seed * 0.81);
        float coarse = terrainProceduralNoise(p * vec2(6.7, 3.8));
        float crust = terrainProceduralNoise(p * 19.0 + coarse);
        float grit = terrainProceduralNoise(p * 56.0);
        float grain = clothStrands(p * vec2(65.0, 8.8));
        vec2 tile = (vTrashWeather.xy + (vPileUv - 0.5) * 0.85) / 16.0;
        vec3 atlasColor = toLinearSpace(texture2D(trashAtlas, tile).rgb);
        trashRust = metal * smoothstep(0.43, 0.73, coarse * 0.58 + crust * 0.34 + grit * 0.17);
        trashWetness = smoothstep(0.53, 0.79, coarse * 0.74 + crust * 0.26 + vTrashWeather.w * 0.20) * vTrashWeather.w;
        vec3 weathered = atlasColor * vTrashTint.rgb * (0.67 + 0.30 * crust + grain * 0.52);
        weathered = mix(weathered, vec3(0.25, 0.26, 0.25) * (0.48 + 0.43 * crust), metal * 0.40);
        vec3 oxide = vec3(0.31, 0.105, 0.035) * (0.29 + crust * 0.64 + grit * 0.35);
        surfaceAlbedo = mix(weathered, oxide, trashRust) * (1.0 - trashWetness * 0.51);
        float scratch = (1.0 - smoothstep(0.04, 0.25, abs(sin(223.0 * p.x + 24.0 * p.y)))) * smoothstep(0.61, 0.89, grit);
        surfaceAlbedo += vec3(0.18, 0.18, 0.16) * scratch * metal * (1.0 - trashRust);
        normalW = clothReliefNormal(vPositionW, normalW, grain * 0.0013 + grit * 0.0008);
    `)
    material.Fragment_Custom_MetallicRoughness(cloth ? `
        metallicRoughness.g = mix(0.96, 0.42, trashWetness);
    ` : `
        metallicRoughness.r = vTrashWeather.z * mix(0.72, 0.12, trashRust);
        metallicRoughness.g = mix(mix(0.93, 0.53, vTrashWeather.z * (1.0 - trashRust)), 0.34, trashWetness);
    `)
    material.shadowDepthWrapper = new ShadowDepthWrapper(material, scene, {standalone: true})
    return configureTrashPileWeather(material, cloth ? .24 : .44)
}
