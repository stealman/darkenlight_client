import { Texture } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { Materials } from '@/babylon/materials'
import { configureTerrainNoiseTexture, terrainContactMossShader, terrainContactSnowShader, terrainNoiseShader } from '../terrainSurfaceShader'
import { terrainTextureUrls } from '../terrainTextureUrls'
import { woodPatinaShader } from '../woodPatina'
import { HOUSE_PART } from './buildingWear'
import { configureHouseReveal } from './houseVisibility'

export const HOUSE_SURFACE = 'houseSurface'

export function createHouseMaterial(scene: Scene, blended = false) {
    const atlas = Materials.blockMat1!
    const material = new PBRCustomMaterial(blended ? 'houseTimberAndTilesCutout' : 'houseTimberAndTiles', scene)
    material.albedoTexture = atlas.albedoTexture
    material.bumpTexture = atlas.bumpTexture
    material.maxSimultaneousLights = atlas.maxSimultaneousLights
    material.directIntensity = atlas.directIntensity
    material.usePhysicalLightFalloff = false
    material.metallic = 0
    material.roughness = 0.88
    const snow = new Texture(terrainTextureUrls.snow, scene)
    snow.wrapU = snow.wrapV = Texture.CLAMP_ADDRESSMODE
    material.onDisposeObservable.addOnce(() => snow.dispose())
    material.AddUniform('houseSnowColor', 'sampler2D', snow)
    material.AddAttribute('uvc')
    material.AddAttribute(HOUSE_SURFACE)
    const varyings = 'varying vec4 vHouseSurface; varying vec3 vHouseLocal; varying vec3 vHouseNormal; varying vec2 vHousePlacement;'
    material.Vertex_Definitions(`attribute vec2 uvc; attribute vec4 ${HOUSE_SURFACE}; ${varyings}`)
    material.Vertex_Before_PositionUpdated(`
        vHouseSurface = ${HOUSE_SURFACE};
        vHouseLocal = position;
        vHouseNormal = normal;
        // Whole-atlas offsets carry the house placement and its reference ground height.
        vec2 placement = floor(uvc / 16.0);
        vHousePlacement = vec2(placement.x, placement.y / 256.0);
        if (abs(vHouseSurface.x - ${HOUSE_PART.tile}.0) < 0.5 && abs(normal.y) > 0.5) {
            float mirror = vHouseSurface.y < 0.5 ? -1.0 : 1.0;
            uvUpdated = position.xz * vec2(mirror, sign(vHouseSurface.z)) + 0.5;
        }
        uvUpdated += uvc - placement * 16.0;
        if (vHouseSurface.x < 0.5 && position.y > 0.0) positionUpdated.y += position.x * vHouseSurface.z;
    `)
    material.Vertex_After_WorldPosComputed('vAlbedoUV = uvUpdated;')
    material.Fragment_Definitions(`
        ${varyings}
        ${terrainNoiseShader}
        ${terrainContactSnowShader}
        ${terrainContactMossShader}
        ${woodPatinaShader}
        float houseTileChip(vec2 uv, float seed) {
            // Use the same footprint on the roof surface and cut faces.
            vec2 corner = abs(uv);
            float cut = dot(corner, vec2(0.56, 0.44)) - mix(0.472, 0.491, seed);
            float nick = max(0.0, 0.045 - abs(uv.x - (seed - 0.5) * 0.84) * 0.7);
            cut = max(cut, uv.y - 0.5 + nick);
            return cut;
        }
    `)
    configureTerrainNoiseTexture(material, 3)
    // A subpixel allowance retains the unchipped vertical edge at local z = 0.5.
    material.Fragment_MainBegin(`
        if ((abs(vHouseSurface.x - ${HOUSE_PART.tile}.0) < 0.5 || abs(vHouseSurface.x - ${HOUSE_PART.tileDebris}.0) < 0.5)
            && houseTileChip(vec2(vHouseLocal.x, vHouseLocal.z * sign(vHouseSurface.z)), vHouseSurface.y) > 0.001) discard;
    `)
    configureHouseReveal(material, 'vHousePlacement.x', `vHouseSurface.x > 0.5 && vHouseSurface.x < ${HOUSE_PART.hardware - 0.5}`, blended)
    material.Fragment_Before_Lights(`
        float kind = vHouseSurface.x;
        float seed = vHouseSurface.y;
        if (abs(kind - ${HOUSE_PART.hardware}.0) > 0.5) {
            vec3 p = vPositionW;
            vec2 grainUV = vec2((p.x + p.z) * 0.74, p.y);
            bool roofTile = abs(kind - ${HOUSE_PART.tile}.0) < 0.5;
            bool tile = roofTile || abs(kind - ${HOUSE_PART.tileDebris}.0) < 0.5;
            if (tile) {
                surfaceAlbedo *= mix(0.75, 1.24, seed) * (vHouseNormal.y > 0.5 ? 1.0 : 0.79);
            } else {
                surfaceAlbedo *= (0.77 + seed * 0.55) * vec3(1.24, 1.09, 0.90);
                surfaceAlbedo = applyWoodPatina(surfaceAlbedo, grainUV + seed * 0.44, 0.90);
                if (kind < 0.5 && abs(vHouseNormal.z) > 0.5) {
                    float edgeWear = terrainNoise(vec2(p.y * 15.0, seed * 127.0));
                    float edge = abs(vHouseLocal.x) + (edgeWear - 0.5) * 0.05;
                    float bevel = smoothstep(0.30, 0.47, edge);
                    float joint = smoothstep(0.43, 0.50, edge);
                    surfaceAlbedo *= 1.0 + bevel * (vHouseLocal.x > 0.0 ? 0.13 : 0.03) - joint * 0.48;
                }
                if ((kind < 0.5 || kind > ${HOUSE_PART.hardware + 0.5}) && abs(geometricNormalW.y) < 0.55) {
                    float north = smoothstep(0.12, 0.95, -geometricNormalW.x);
                    float growth = terrainNoise(grainUV * vec2(3.4, 2.5) + vec2(19.3, 2.1));
                    float scatter = terrainNoise(grainUV * 24.0);
                    float lowWood = 1.0 - smoothstep(0.45, 1.29, p.y - vHousePlacement.y + 0.32 * growth);
                    float moss = smoothstep(0.55, 0.77, growth + scatter * 0.18 + north * 0.15);
                    moss *= (0.08 + lowWood * 0.68 + north * 0.31) * (0.28 + north * 0.72);
                    surfaceAlbedo = mix(surfaceAlbedo, terrainContactMossColor(scatter), moss);
                }
            }
            float amount = vHouseSurface.w;
            bool roofTrim = abs(kind - ${HOUSE_PART.roofTimber}.0) < 0.5;
            bool tileLip = tile && abs(vHouseNormal.z) > 0.5 && vHouseLocal.z * vHouseSurface.z > 0.0;
            if (amount > 0.0 && (roofTile || roofTrim) && (geometricNormalW.y > 0.44 || tileLip)) {
                vec2 roofXZ = mod(p.xz, 64.0);
                float broad = terrainNoise(roofXZ * 1.55 + 13.1);
                float speckle = terrainNoise(roofXZ * 11.2 - 3.7);
                float down = abs(vHouseSurface.z);
                float drift = max(smoothstep(0.58, 1.0, down) * 0.18, (1.0 - smoothstep(0.02, 0.22, down)) * 0.14);
                float bank = broad * 0.60 + speckle * 0.17 + drift + max(-geometricNormalW.x, 0.0) * 0.08;
                float snowLine = mix(0.87, 0.31, amount);
                float cover = smoothstep(snowLine - 0.035, snowLine + 0.045, bank) * smoothstep(0.0, 0.19, amount);
                if (tileLip) cover *= smoothstep(0.04 + speckle * 0.24, 0.46, vHouseLocal.y);
                surfaceAlbedo *= 1.0 - smoothstep(snowLine - 0.15, snowLine, bank) * (1.0 - cover) * amount * 0.22;
                if (cover > 0.0) {
                    vec3 texel = texture2D(houseSnowColor, terrainContactSnowUV(p.xz, 0.0)).rgb;
                    surfaceAlbedo = mix(surfaceAlbedo, masonrySnowAlbedo(texel) * mix(0.83, 1.02, speckle), cover);
                    normalW = normalize(mix(normalW, geometricNormalW, cover * 0.89));
                }
            }
        }
    `)
    return material
}
