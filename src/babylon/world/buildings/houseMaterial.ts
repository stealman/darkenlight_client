import { Texture } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { Materials } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { configureFirelight } from '../firelight'
import { configureTerrainNoiseTexture, terrainContactMossShader, terrainContactSnowShader, terrainNoiseShader } from '../terrainSurfaceShader'
import { terrainTextureUrls } from '../terrainTextureUrls'
import { HOUSE_PART as part } from './buildingWear'
import { HOUSE_GROUND_HEIGHT_STEPS, houseGroundWeatheringShader } from './houseGroundWeathering'
import { configureHouseReveal } from './houseVisibility'

export const HOUSE_SURFACE = 'houseSurface'

function baseMaterial(scene: Scene, name: string, blended: boolean) {
    const source = Materials.blockMat1!
    const material = new PBRCustomMaterial(name + (blended ? 'Cutout' : ''), scene)
    const atlas = new Texture(terrainTextureUrls.house, scene)
    atlas.wrapU = atlas.wrapV = Texture.CLAMP_ADDRESSMODE
    material.albedoTexture = atlas
    material.maxSimultaneousLights = source.maxSimultaneousLights
    material.directIntensity = source.directIntensity
    material.usePhysicalLightFalloff = false
    material.metallic = 0
    material.roughness = 0.88
    const snow = new Texture(terrainTextureUrls.snow, scene)
    snow.wrapU = snow.wrapV = Texture.CLAMP_ADDRESSMODE
    material.onDisposeObservable.addOnce(() => { snow.dispose(); atlas.dispose() })
    material.AddUniform('houseSnowColor', 'sampler2D', snow)
    material.AddAttribute('uvc')
    return material
}

const weather = `
    ${terrainNoiseShader}
    ${terrainContactSnowShader}
    ${terrainContactMossShader}
    vec3 slateColor(vec3 color, float tone) {
        float gray = dot(color, vec3(0.30, 0.56, 0.14));
        vec3 tint = tone < 0.5 ? vec3(1.72, 0.58, 0.36)
            : tone < 1.5 ? vec3(1.32, 0.77, 0.56)
            : tone < 2.5 ? vec3(0.78, 0.54, 0.46)
            : tone < 3.5 ? vec3(1.48, 1.20, 0.90)
            : tone < 4.5 ? vec3(0.57, 0.63, 0.65)
            : tone < 5.5 ? vec3(0.46, 0.50, 0.61) : vec3(0.27, 0.36, 0.48);
        return mix(color, vec3(gray), 0.82) * tint;
    }
    void roofSnow(inout vec3 color, inout vec3 n, vec3 face, vec3 p, float amount, float down) {
        if (amount < 0.001 || face.y < 0.38) return;
        vec2 uv = mod(p.xz, 64.0);
        float bank = terrainNoise(uv * 1.55 + 13.1) * 0.6 + terrainNoise(uv * 11.2 - 3.7) * 0.17
            + smoothstep(0.65, 1.0, down) * 0.17 + max(-face.x, 0.0) * 0.08;
        float line = mix(0.87, 0.31, amount);
        float cover = smoothstep(line - 0.04, line + 0.045, bank) * smoothstep(0.0, 0.19, amount);
        if (cover > 0.0) {
            vec3 texel = texture2D(houseSnowColor, terrainContactSnowUV(p.xz, 0.0)).rgb;
            color = mix(color, masonrySnowAlbedo(texel), cover);
            n = normalize(mix(n, face, cover * 0.89));
        }
    }
`

export function createSlateMaterial(scene: Scene, blended = false) {
    const material = baseMaterial(scene, 'houseSlate', blended)
    const varying = 'varying vec4 vSlate;'
    material.AddAttribute('uv2')
    material.Vertex_Definitions(`attribute vec2 uvc;
        #ifndef UV2
        attribute vec2 uv2;
        #endif
        ${varying}`)
    material.Vertex_Before_PositionUpdated(`
        float damage = floor(uvc.y / 32.0);
        vSlate = vec4(uvc.x, uvc.y - damage * 32.0, uv2);
        // Matching vertices on both strips share a chip. Leave panel seams seated.
        if (damage > 0.0 && abs(position.x) < 0.49 && (position.y > 0.0 || uv2.x < 0.5)) {
            vec2 grid = floor(vec2(position.x * 6.0, uv2.y * 7.0) + 0.5);
            float chip = fract(dot(grid, vec2(0.75488, 0.56984)) + mod(uvc.x, 16.0) * 0.347);
            if (chip < damage * 0.038) {
                // Fill the recess above the timber as snow settles. Tone and
                // dampness occupy even multiples of two in the packed value.
                float snow = mod(vSlate.y, 2.0);
                positionUpdated.y -= mix(0.76, 0.24, smoothstep(0.0, 0.19, snow));
            }
        }
    `)
    material.Fragment_Definitions(varying + weather)
    configureTerrainNoiseTexture(material, 3)
    configureHouseReveal(material, 'vSlate.x', 'true', blended)
    material.Fragment_Before_Lights(`
        float palette = vSlate.y - 16.0 * step(15.5, vSlate.y);
        float tone = floor((palette + 0.25) * 0.5);
        surfaceAlbedo = slateColor(surfaceAlbedo, tone);
        if (vSlate.y >= 15.5) {
            vec2 uv = vPositionW.xz;
            float grain = terrainNoise(uv * 21.0);
            float moss = smoothstep(0.52, 0.83, terrainNoise(uv * 1.47) * 0.74 + grain * 0.26 + vSlate.w * 0.09);
            surfaceAlbedo = mix(surfaceAlbedo, terrainContactMossColor(grain), moss * 0.78);
        }
        roofSnow(surfaceAlbedo, normalW, geometricNormalW, vPositionW, max(0.0, palette - 2.0 * tone), vSlate.w);
        surfaceAlbedo *= vSlate.z;
    `)
    return material
}

export function createHouseMaterial(scene: Scene, blended = false) {
    const material = baseMaterial(scene, 'houseTimberAndTiles', blended)
    material.AddUniform('houseNight', 'float', null)
    const attach = material.AttachAfterBind.bind(material)
    material.AttachAfterBind = (mesh, effect) => {
        attach(mesh, effect)
        effect.setFloat('houseNight', Lights.localLightFactor)
    }
    material.AddAttribute(HOUSE_SURFACE)
    const varyings = 'varying vec4 vHouseSurface; varying vec3 vHouseLocal; varying vec3 vHousePlacement;'
    material.Vertex_Definitions(`attribute vec2 uvc; attribute vec4 ${HOUSE_SURFACE}; ${varyings}`)
    material.Vertex_Before_PositionUpdated(`
        vHouseSurface = ${HOUSE_SURFACE};
        vHouseLocal = position;
        vec2 placement = floor(uvc / 16.0);
        float wood = uvc.x - placement.x * 16.0;
        vHousePlacement = vec3(placement.x, placement.y / ${HOUSE_GROUND_HEIGHT_STEPS}.0, wood);
        float surface = vHouseSurface.x;
        bool panel = surface >= ${part.plaster}.0 && surface <= ${part.planks}.0 || surface == ${part.roofPlaster}.0;
        if (panel && position.y > 0.0) positionUpdated.y += position.x * vHouseSurface.z;

        // Local face coordinates keep the grain aligned on tilted timbers and shutters.
        vec2 face = abs(normal.y) > 0.5 ? position.xz : (abs(normal.x) > 0.5 ? position.zy : position.xy);
        vec2 cell = vec2(0.0, 1.0);
        vec2 sampleUV = face + 0.5;
        if (surface == ${part.log}.0) {
            float halfSign = vHouseSurface.z;
            float across = halfSign == 0.0 ? position.x : (position.x + halfSign * 0.5) * 0.5;
            if (halfSign != 0.0) positionUpdated.z *= 1.0 - 0.82 * abs(across);
            vHouseLocal = vec3(across, position.y, positionUpdated.z);
            sampleUV = vec2(0.1 + vHouseSurface.y * 0.8 + across * 0.14, position.y + 0.5);
        } else if (surface == ${part.plaster}.0 || surface == ${part.roofPlaster}.0) {
            cell = vec2(1.0, 1.0);
        } else if (surface == ${part.fieldstone}.0 || surface == ${part.foundation}.0) {
            cell = vec2(1.0, 0.0);
            if (surface == ${part.foundation}.0) sampleUV.y *= 0.29;
        } else if (surface == ${part.tileDebris}.0 || surface == ${part.ridge}.0) {
            cell = vec2(0.0);
            if (surface == ${part.ridge}.0) {
                sampleUV = vec2(sampleUV.x, 0.27 + sampleUV.y * 0.048);
            } else {
                vec2 patchIndex = floor(vec2(vHouseSurface.y, fract(vHouseSurface.y * 7.0)) * vec2(9.0, 8.0));
                sampleUV = (patchIndex + 0.12 + sampleUV * 0.75) / vec2(11.0, 9.0);
            }
        } else if (surface != ${part.planks}.0 && surface != ${part.floor}.0) {
            float span = surface == ${part.shutter}.0 ? 0.38 : 0.091;
            sampleUV.x = sampleUV.x * span + vHouseSurface.y * (1.0 - span);
        }
        uvUpdated = (cell + 0.017 + sampleUV * 0.966) * 0.5;
    `)
    material.Fragment_Definitions(varyings + weather + houseGroundWeatheringShader)
    configureFirelight(material, `houseNight > 0.0 && vHouseSurface.x == ${part.roofWindow}.0`)
    configureTerrainNoiseTexture(material, 3)
    configureHouseReveal(material, 'vHousePlacement.x',
        `(vHouseSurface.x > 0.5 && vHouseSurface.x < ${part.hardware - 0.5}) || vHouseSurface.x > ${part.roofPlaster - 0.5}`, blended)
    material.Fragment_Before_Lights(`
        float kind = floor(vHouseSurface.x + 0.5);
        float seed = vHouseSurface.y;
        vec3 p = vPositionW;
        float tone = floor((vHouseSurface.w + 0.25) * 0.5);
        if (kind == ${part.log}.0) {
            vec2 cut = vHouseLocal.xz;
            if (abs(vHouseLocal.y) > 0.4999) {
                float radius = length(cut + vec2(seed - 0.5, 0.3 - seed) * 0.11);
                float rings = sin(radius * 65.0 + seed * 6.28);
                surfaceAlbedo = mix(surfaceAlbedo, vec3(0.43, 0.235, 0.10), 0.65)
                    * (0.87 + rings * 0.13) * (1.0 - 0.56 * smoothstep(0.425, 0.51, radius));
            } else {
                float bevel = 1.0 - smoothstep(0.16, 0.53, abs(cut.x));
                surfaceAlbedo *= vec3(1.09, 1.0, 0.92) * (0.7 + seed * 0.46) * (0.51 + bevel * 0.49);
                normalW = normalize(normalW + vec3(0.0, cut.x * 1.45, 0.0));
            }
        } else if (kind == ${part.hardware}.0) {
            if (vHouseSurface.z > 0.5) {
                float edge = smoothstep(0.37, 0.49, min(abs(vHouseLocal.x), abs(vHouseLocal.z)));
                surfaceAlbedo = mix(vec3(0.057, 0.065, 0.079), vec3(0.18, 0.14, 0.093), step(1.5, vHouseSurface.z))
                    * (0.78 + seed * 0.37 + edge * 0.45);
            } else surfaceAlbedo = vec3(0.026, 0.021, 0.016);
        } else if (kind == ${part.roofWindow}.0) {
            surfaceAlbedo = vec3(0.052, 0.136, 0.154) * (1.0 + vHouseLocal.y * 0.7);
        } else if (kind == ${part.tileDebris}.0 || kind == ${part.ridge}.0) {
            surfaceAlbedo = slateColor(surfaceAlbedo, tone) * (0.78 + seed * 0.38);
        } else if (kind == ${part.plaster}.0 || kind == ${part.roofPlaster}.0) {
            surfaceAlbedo *= vec3(0.99, 1.18, 1.35);
            surfaceAlbedo *= 1.0 - 0.40 * smoothstep(0.34, 0.5, max(abs(vHouseLocal.x), abs(vHouseLocal.y)));
        } else if (kind == ${part.fieldstone}.0 || kind == ${part.foundation}.0) {
            surfaceAlbedo *= vec3(0.85, 0.94, 1.0);
        } else {
            float wood = vHousePlacement.z;
            float value = wood < 1.0 ? 1.32 : wood < 3.0 ? 0.9 : wood < 6.0 ? 0.53 : 0.39;
            if (kind == ${part.shutter}.0) {
                surfaceAlbedo = dot(surfaceAlbedo, vec3(0.4, 0.5, 0.1)) * vec3(0.24, 0.88, 0.92);
            } else {
                surfaceAlbedo *= vec3(0.90, 1.06, 1.24) * value * (0.82 + seed * 0.4);
            }
            if (kind == ${part.board}.0) surfaceAlbedo *= 1.0 - 0.48 * smoothstep(0.39, 0.5, abs(vHouseLocal.x));
        }
        if (kind == ${part.roofTimber}.0 || kind == ${part.ridge}.0) {
            roofSnow(surfaceAlbedo, normalW, geometricNormalW, p, vHouseSurface.w - tone * 2.0, abs(vHouseSurface.z));
        } else if (kind == ${part.floor}.0) {
            surfaceAlbedo *= 1.0 - 0.6 * smoothstep(0.34, 0.5, abs(vHouseLocal.z));
        } else {
            surfaceAlbedo = houseGroundWeathering(surfaceAlbedo, p, geometricNormalW, vHousePlacement.y);
        }
    `)
    material.Fragment_Before_FinalColorComposition(`
        if (abs(vHouseSurface.x - ${part.roofWindow}.0) < 0.5) {
            float edge = max(abs(vHouseLocal.x), abs(vHouseLocal.y));
            float glow = (0.46 + vHouseSurface.y * 0.37) * (1.0 - smoothstep(0.23, 0.55, edge));
            finalEmissive += vec3(1.0, 0.46, 0.11) * glow * houseNight * vFirelightTint;
        }
    `)
    return material
}
