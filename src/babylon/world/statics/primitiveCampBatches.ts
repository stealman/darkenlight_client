import { SharedShadowDepthWrapper } from '@/babylon/scene/lighting/sharedShadowDepthWrapper'
import { Matrix, Mesh, Texture, Vector2, Vector3, type Camera, type Ray, type Scene, type TransformNode, type VertexData } from '@babylonjs/core'
import { CustomMaterial, PBRCustomMaterial } from '@babylonjs/materials'
import { primitiveDwellings, PRIMITIVE_TEEPEE, type PrimitiveDwellingType } from '@game/world/buildings/primitiveDwelling'
import { hasPrimitiveCampRoof, primitiveCampInfo, primitiveCampScale, PrimitiveCamp, type PrimitiveCampId, type PrimitiveCampMetadata } from '@game/world/statics/primitiveCamp'
import { clothSurfaceShader } from '../clothSurfaceShader'
import { boneWeatherShader, decorationSurfaceFinish, decorationFrostShader } from '../cavernFrost'
import { buildMountedLanternGeometry, buildPrimitiveCampGeometry, buildPrimitiveDwellingGeometry,
    buildPrimitiveDwellingShadowGeometry, buildPrimitiveRoofedPropShadowGeometry, campFenceVariants, CAMP_CERAMIC_SURFACE, CAMP_LEATHER_SURFACE,
    CAMP_PAINTED_LEATHER, FALLEN_FENCE_WOOD_PART, FIRST_FENCE_POST_PART,
    LEAN_TO_ROOF_PART, TEEPEE_LANTERN_MOUNT, WIND_CLOTH_PART } from './primitiveCampGeometry'
import { configureHouseReveal, getHouseVisibility } from '../buildings/houseVisibility'
import { HouseCutoutQuery } from '../buildings/houseCutoutQuery'
import { CAMP_CUTOUT_MASK, PrimitiveDwellingCutout } from '../buildings/primitiveDwellingCutout'
import { SunShadowProxyBatch } from '../sunShadowProxyBatch'
import { configureTerrainNoiseTexture, terrainContactMossShader, terrainContactSnowShader, terrainFringeShader,
    terrainGroundWickingShader, terrainNoiseShader } from '../terrainSurfaceShader'
import { woodPatinaShader } from '../woodPatina'
import { terrainTextureUrls } from '../terrainTextureUrls'
import { Lights } from '@/babylon/scene/lights'
import { MyPlayer } from '@/data/myPlayer'
import { createStaticVariation } from './staticVariation'
import { LANTERN_FIRE_DROP, LANTERN_LIGHT_COLOR, registerLanternFlame } from './lanternFrame'
import { StaticFireParticleManager } from './staticFireParticleManager'
import { campGroundContactShader, isPrimitiveCampBone, NO_CAMP_GROUND_CONTACT, type CampGroundContact } from './primitiveCampGround'

const FENCE_WEATHER_PROFILE = -3
const ROOFED_WEATHER_PROFILE = -1
const RACK_WEATHER_PROFILE = -2.25
const BONE_WEATHER_PROFILE = -.25
const CAMP_CONTACT_SNOW_LIMIT = .079
const FENCE_POST_MAX_RISE = .28
const FENCE_POST_BOUNDS_MARGIN = .30
export const HIGH_DETAIL_WOOD_SIDES = 9
const CAMP_ALBEDO_URL = '/textures/statics/primitive-camp-albedo.webp?v=2'
const testWithoutCampLighting = import.meta.env.DEV && typeof location !== 'undefined'
    && new URLSearchParams(location.search).get('campTest') === 'unlit'
type CampWeather = readonly [roofSnow: number, baseSnow: number, ground?: CampGroundContact]
type CampMaterialKind = 'prop' | 'roofedProp' | 'fence' | 'dwelling' | 'maskedDwelling' | 'dwellingCutout' | 'lantern'

const campSurfaceAtlasShader = /* glsl */ `
    vec3 campAtlasColor(vec2 origin, vec2 size, vec2 uv) {
        // Every tile has twelve pixels of edge padding for the mipmaps.
        vec2 atlasUV = (origin + 12.5 + clamp(uv, 0., 1.) * (size - 25.)) / 1024.;
        return texture2D(campAlbedoAtlas, atlasUV).rgb;
    }
    vec3 campTimberSample(vec2 uv, bool silveryWood) {
        // Mirror the grain along the beam so each repeat joins continuously.
        vec2 offset = silveryWood ? vec2(.19,.28) : vec2(.67,.52);
        vec2 grainUV = 1. - abs(mod(uv * vec2(1.7,.74) + offset, 2.) - 1.);
        return campAtlasColor(vec2(0.,0.), vec2(512.), grainUV);
    }
    vec3 campCutTimberSample(vec2 uv) {
        return campAtlasColor(vec2(512.,0.), vec2(256.,512.), .06 + uv * .88);
    }
    vec3 campTintedWood(vec3 texel, vec3 tint) {
        return toLinearSpace(texel) * (.58 + tint * 1.72);
    }
    vec3 campHideSample(vec2 uv, vec3 tint, bool leather) {
        float seed = fract(dot(tint, vec3(7.23,11.31,3.54)));
        vec2 hideUV = vec2(mix(uv.x, 1. - uv.x, step(.5, seed)), uv.y);
        hideUV = hideUV * .826 + vec2(.04 + seed * .084, .048 + fract(seed * 3.13) * .076);
        return campAtlasColor(vec2(leather ? 512. : 0., 512.), vec2(512.), hideUV);
    }
    vec3 campTintedHide(vec3 texel, vec3 tint, bool leather) {
        vec3 neutral = leather ? vec3(.198,.128,.081) : vec3(.127,.087,.055);
        return toLinearSpace(texel) * mix(vec3(1.), tint / neutral, .7);
    }
    // Iron oxide and chalk follow the cut of each pelt. Use the existing hide grain
    // to wear through the paint without sampling a second texture.
    vec3 campPaint(vec3 hide, vec2 uv, float grain) {
        float y = uv.y + (grain - .44) * .046;
        float band = abs(y - .76);
        float x = abs(fract(uv.x * 3.) - .5);
        float diamond = x + band * 3.6;
        float border = 1. - smoothstep(.124, .143, band);
        float chalk = 1. - smoothstep(.025, .060, abs(diamond - .31));
        chalk = max(chalk, 1. - smoothstep(.005, .014, abs(band - .111)));
        chalk = max(chalk, 1. - smoothstep(.065, .11, diamond));
        vec3 pigment = mix(vec3(.145, .025, .012), vec3(.71, .55, .33), chalk);
        pigment *= .37 + grain * 1.18;
        return mix(hide, pigment, border * (.30 + .55 * smoothstep(.29, .51, grain)));
    }
    vec3 campCeramicSample(vec2 uv) {
        // Mirrored coordinates keep the color continuous where the clay wraps around.
        vec2 clayUV = vec2(1. - abs(2. * uv.x - 1.), uv.y) * .88 + .06;
        return campAtlasColor(vec2(768.,0.), vec2(256.,512.), clayUV);
    }
    vec3 campCeramicColor(vec3 texel, vec3 tint, vec2 uv) {
        // The clay grain breaks up the slip along the shoulder and around the rim.
        float y = uv.y + (texel.g - .32) * .034;
        float band = abs(y - .465);
        float lozenge = abs(fract(uv.x * 10.) - .5) + band * 4.1;
        float chalk = 1. - smoothstep(.04, .095, abs(lozenge - .31));
        chalk = max(chalk, 1. - smoothstep(.008, .016, abs(band - .111)));
        float slip = max(1. - smoothstep(.12, .13, band), smoothstep(.87,.89,y));
        vec3 pigment = mix(vec3(.061,.024,.016), vec3(.79,.58,.32), chalk);
        float grain = .43 + texel.g * 1.53;
        vec3 clay = toLinearSpace(texel) * vec3(2.9,6.6,14.);
        return tint * mix(clay, pigment * vec3(2.8,7.2,17.) * grain, slip * .85);
    }
    float campOval(vec2 p, vec2 center, vec2 size) {
        return 1. - smoothstep(0.82, 1.12, length((p-center)/size));
    }
    float campPaw(vec2 uv) {
        float paw = campOval(uv,vec2(.51,.55),vec2(.19,.132));
        paw += campOval(uv,vec2(.29,.40),vec2(.059,.080));
        paw += campOval(uv,vec2(.425,.32),vec2(.064,.090));
        paw += campOval(uv,vec2(.568,.31),vec2(.063,.088));
        paw += campOval(uv,vec2(.705,.38),vec2(.057,.080));
        return paw;
    }
`

const woodlandBarkShader = /* glsl */ `
    if (kind > 6.5) {
        vec2 barkUV = mod(vPositionW.xz, 48.) + vPositionW.y * vec2(.63,-.82);
        float mat = terrainNoise(barkUV * 3.6) * .68 + terrainNoise(barkUV * 26.) * .32;
        float cover = mat + .14 * abs(normalW.y) + .13 * (1.-smoothstep(.0,.68,vCampLocal.y));
        base = mix(base * vec3(.76,.88,.67), mix(vec3(.033,.046,.014),vec3(.18,.22,.059),mat),
            .91 * smoothstep(.44,.67,cover));
    }
`

const campSimpleSurfaceShader = (topSnow: boolean, dwelling: boolean) => /* glsl */ `
    vec2 uv = vCampUv;
    float kind = vCampColor.a;
    float profile = vCampWeather.z;
    vec3 base = vCampColor.rgb;
    bool silveryWood = kind > 5.5;
    bool timberFace = kind < .5 || silveryWood;
    bool wood = kind < 1.5 || silveryWood;
    bool cloth = kind > 1.5 && kind < 3.5;
    if (timberFace) {
        base = campTintedWood(campTimberSample(uv, silveryWood), base);
    } else if (wood) {
        base = campTintedWood(campCutTimberSample(uv), base);
    } else if (cloth) {
        bool leather = kind >= ${CAMP_LEATHER_SURFACE};
        float edge = min(min(uv.x, 1. - uv.x), min(uv.y, 1. - uv.y));
        base = campTintedHide(campHideSample(uv, base, leather), base, leather) * mix(.76, 1., smoothstep(.015,.13,edge));
        ${dwelling ? `if (abs(kind - ${CAMP_PAINTED_LEATHER}) < .05) base = campPaint(base, uv, sqrt(base.g));` : ''}
        if (kind > 2.5) base = mix(base, vec3(.69,.53,.34), clamp(campPaw(uv) * .88, 0., .92));
    } else if (abs(kind - ${CAMP_CERAMIC_SURFACE}) < .1) {
        base = campCeramicColor(campCeramicSample(uv), base, uv);
    }

    bool fence = profile < ${FENCE_WEATHER_PROFILE + .5};
    bool rack = abs(profile - ${RACK_WEATHER_PROFILE}) < .1;
    bool bone = abs(profile - ${BONE_WEATHER_PROFILE}) < .1;
    bool roofedProp = abs(profile - ${ROOFED_WEATHER_PROFILE}.) < .5;
    bool exterior = profile < 0. || vCampPart > .5;
    bool roofOnly = roofedProp || profile >= 0.;
    vec2 world = mod(vPositionW.xz, 48.);
    float y = max(vCampLocal.y, 0.);
    float snow = 0.;
    ${topSnow ? `
    float snowAmount = vCampWeather.x;
    if (!fence && snowAmount > 0. && y > .18 && (wood || cloth)) {
        float snowPattern = terrainNoise(world * 4.1 + vPositionW.y * vec2(.88, -.61));
        float spread = (snowAmount - .83) * .57;
        snow = smoothstep(.41,.65,snowPattern + spread) * smoothstep(.29,.79,abs(normalW.y)) * min(1., snowAmount * 1.32);
    }
    ` : ''}

    ${woodlandBarkShader}
    float contactHeight = vCampGroundPosition.y;
    float boneSnow = 0.;
    bool fallenWood = wood && fence && vCampPart < ${FALLEN_FENCE_WOOD_PART + .5};
    bool wetWood = wood && roofOnly && exterior && y < .75 && campTouchesGround(vCampGroundPosition.xz, vCampGround);
    if ((wood && exterior && (y < .27 || contactHeight < ${CAMP_CONTACT_SNOW_LIMIT} || fallenWood || wetWood))
        || bone) {
        vec2 ground = bone ? campBoneGround(vCampGroundPosition.xz, vCampGround.xy) : vec2(0.);
        float groundPattern = terrainNoise((world + y * vec2(.27, -.19)) * 12. + vec2(3.1, 7.3));
        boneSnow = ground.x;
        if (!bone && (contactHeight < ${CAMP_CONTACT_SNOW_LIMIT} || fallenWood)) {
            float snowStrength = vCampWeather.y;
            if (rack) snowStrength = campTouchesGround(vCampGroundPosition.xz, vCampGround) ? 1. : 0.;
            if (snowStrength > 0.) {
                float edge = mix(.010, .064, groundPattern);
                snow = max(snow, campContactSnowCoverage(contactHeight, edge, snowStrength));
                if (fallenWood) snow = max(snow, smoothstep(.08,.70,normalW.y) * mix(.43,.88,groundPattern));
            }
        }
        if (wetWood) {
            float wet = 1. - smoothstep(.015, mix(.15,.55,groundPattern), y);
            base *= mix(vec3(1.), vec3(.46,.50,.51), wet);
        } else if (bone && ground.y > .5) {
            float mud = (1. - smoothstep(.008,mix(.07,.15,groundPattern),contactHeight)) * groundPattern;
            base = mix(base, vec3(.135,.083,.055), mud);
        } else if (wood) {
            float moss = smoothstep(.49,.81,groundPattern) * (1. - smoothstep(.04,.26,y));
            base = mix(base, vec3(.058,.071,.034), moss * .73);
        }
    }
    surfaceAlbedo = mix(base, vec3(.65,.73,.85), snow);
`

function createCampMaterial(scene: Scene, albedoAtlas: Texture, snowAtlas: Texture | undefined, kind: CampMaterialKind, simpleSurface: boolean) {
    const fence = kind === 'fence'
    const blended = kind === 'dwellingCutout'
    const masked = kind === 'maskedDwelling' || blended
    const dwelling = kind === 'dwelling' || masked
    const material = new PBRCustomMaterial('primitiveCampMaterials', scene)
    material.roughness = 0.96
    material.metallic = 0
    material.specularIntensity = 0.36
    material.environmentIntensity = 0.73
    material.usePhysicalLightFalloff = false
    material.maxSimultaneousLights = 8
    material.backFaceCulling = false
    material.twoSidedLighting = true
    if (kind === 'lantern') {
        const color = 'varying vec3 vLanternColor;'
        material.AddAttribute('campColor')
        material.Vertex_Definitions(`attribute vec4 campColor; ${color}`)
        material.Vertex_MainBegin('vLanternColor = campColor.rgb;')
        material.Fragment_Definitions(color)
        material.Fragment_Before_Lights('surfaceAlbedo = vLanternColor;')
        return material
    }
    // Isolate surface lighting on mobile without changing geometry, textures or shadow casters.
    if (simpleSurface && testWithoutCampLighting) {
        material.unlit = true
        material.disableLighting = true
    }
    for (const attr of ['campColor', 'campUv', 'campWeather', 'campPart', 'campGround']) material.AddAttribute(attr)
    material.AddUniform('campAlbedoAtlas', 'sampler2D', albedoAtlas)
    if (snowAtlas) material.AddUniform('campSnowAtlas', 'sampler2D', snowAtlas)
    const varying = `
        varying vec4 vCampColor;
        varying vec2 vCampUv;
        varying vec3 vCampLocal;
        varying vec3 vCampWeather;
        varying float vCampPart;
        varying vec4 vCampGround;
        varying vec3 vCampGroundPosition;
    `
    material.Vertex_Definitions(`
        attribute vec4 campColor;
        attribute vec2 campUv;
        attribute vec3 campWeather;
        attribute float campPart;
        attribute vec4 campGround;
        ${masked ? `attribute vec2 ${CAMP_CUTOUT_MASK};` : ''}
        ${varying}
    `)
    material.Vertex_MainBegin(`vCampColor = campColor; vCampUv = campUv; vCampLocal = position; vCampWeather = campWeather; vCampPart = campPart;`)
    if (fence) {
        const bendPosts = `
            if (campPart >= ${FIRST_FENCE_POST_PART}.) {
                float tileSeed = ${FENCE_WEATHER_PROFILE}. - campWeather.z;
                float post = campPart - ${FIRST_FENCE_POST_PART}.;
                float pick = fract(tileSeed * (11.27 + post * 7.13) + post * .43);
                float rise = clamp((position.y - .96) / .35, 0., 1.);
                positionUpdated.y += rise * rise * (3. - 2. * rise) * pick * ${FENCE_POST_MAX_RISE};
                vec2 lean = fract(tileSeed * vec2(29.71, 41.53) + post * vec2(.37, .61) + vec2(.24, .81));
                lean = (lean * 2. - 1.) * vec2(.29, .13);
                // Pivot between the rails so the stakes lean without pulling far away from their joints.
                float lever = position.y - .73;
                positionUpdated.xz += lean * clamp(lever, -.96, .96);
                #ifdef NORMAL
                    if (abs(lever) < .96) normalUpdated.y -= dot(normal.xz, lean);
                    normalUpdated.y /= 1. + 6. * rise * (1. - rise) * pick * ${FENCE_POST_MAX_RISE} / .35;
                #endif
            }
        `
        material.Vertex_Before_PositionUpdated(bendPosts)
        // The opaque fence only needs the post silhouette in the depth pass.
        // Leave the camp atlas, snow and lighting out of every fence variant.
        const depth = new CustomMaterial('primitiveFenceDepth', scene)
        depth.disableLighting = true
        depth.fogEnabled = false
        depth.backFaceCulling = material.backFaceCulling
        depth.AddAttribute('campPart')
        depth.AddAttribute('campWeather')
        depth.Vertex_Definitions('attribute float campPart; attribute vec3 campWeather;')
        depth.Vertex_Before_PositionUpdated(bendPosts)
        const wrapper = new SharedShadowDepthWrapper(depth, scene, {standalone: true})
        material.shadowDepthWrapper = wrapper
        material.onDisposeObservable.addOnce(() => {
            wrapper.dispose()
            depth.dispose()
        })
    } else if (!dwelling) {
        material.AddUniform('campWindTime', 'float', undefined)
        material.onBindObservable.add(() => material.getEffect()?.setFloat('campWindTime', performance.now() * .001))
        material.Vertex_Before_PositionUpdated(`
            if (campPart < ${WIND_CLOTH_PART + .5}) {
                float hang = campUv.y * campUv.y;
                float phase = campWindTime * 1.94 + campUv.x * 2.8 - campUv.y * 1.75 + position.x * 3.1;
                float gust = sin(campWindTime * .79) * .29 + .71;
                float flap = .135 * sin(phase) + .043 * sin(phase * 2.1);
                // The banner billows away from its pole. The drying hides can swing on both sides of their rail.
                positionUpdated.z += hang * gust * (campColor.a > 2.5 ? .153 + flap * .85 : flap);
                positionUpdated.x += hang * .049 * gust * sin(phase - 1.2);
                positionUpdated.y += hang * .034 * gust * sin(phase + .5);
            }
        `)
    }
    material.Vertex_After_WorldPosComputed(`
        vCampGround = campGround;
        vCampGroundPosition = worldPos.xyz - vec3(floor(finalWorld[3].x), finalWorld[3].y, floor(finalWorld[3].z));
        // Bone instances store their buried depth instead of the wood snow strength.
        if (abs(campWeather.z - ${BONE_WEATHER_PROFILE}) < .1) vCampGroundPosition.y -= campWeather.y;
    `)
    material.Fragment_Definitions(`
        ${varying}
        ${campSurfaceAtlasShader}
        ${campGroundContactShader}
        float campContactSnowCoverage(float height, float edge, float reach) {
            edge *= mix(.42, 1., reach);
            return 1. - smoothstep(edge, edge + .007, height);
        }
        ${simpleSurface ? terrainNoiseShader : `
        ${clothSurfaceShader}
        ${terrainContactMossShader}
        ${terrainContactSnowShader}
        ${terrainFringeShader}
        ${terrainGroundWickingShader}
        ${woodPatinaShader}
        float campLowContactSnow(vec2 world, float height, float reach) {
            vec2 p = mod(world, 48.) + vec2(3.31, 2.17);
            vec2 teeth = mat2(.8, -.6, .6, .8) * p * 17.;
            vec2 cell = floor(teeth), f = fract(teeth);
            // Linear interpolation retains the sharp peaks and valleys of the random profile.
            float ridge = mix(mix(terrainHash(cell), terrainHash(cell + vec2(1., 0.)), f.x),
                mix(terrainHash(cell + vec2(0., 1.)), terrainHash(cell + vec2(1., 1.)), f.x), f.y);
            float drift = terrainNoise(p * 4.1);
            float edge = .009 + .016 * drift + .046 * smoothstep(.18, .83, ridge);
            return campContactSnowCoverage(height, edge, reach);
        }
        `}
        ${kind === 'prop' ? decorationFrostShader + boneWeatherShader : ''}
    `)
    if (simpleSurface) configureTerrainNoiseTexture(material, dwelling ? 3 : 2)
    const surface = simpleSurface ? campSimpleSurfaceShader(kind === 'prop', dwelling) : /* glsl */ `
        vec2 uv = vCampUv;
        float kind = vCampColor.a;
        vec2 world = vPositionW.xz;
        float macro = terrainProceduralNoise(world * 1.75 + vPositionW.y * 0.63);
        float fine = clothStrands(world * 54. + vPositionW.yy * vec2(37., 26.));
        vec3 base = vCampColor.rgb;
        float relief = fine * 0.002;
        float y = max(vCampLocal.y, 0.);
        float damp = 0.;
        bool silveryWood = kind > 5.5;
        bool timberFace = kind < 0.5 || silveryWood;
        bool wood = timberFace || kind < 1.5;
        bool fence = vCampWeather.z < ${FENCE_WEATHER_PROFILE + .5};
        bool roofedProp = abs(vCampWeather.z - ${ROOFED_WEATHER_PROFILE}.) < .5;
        bool rack = abs(vCampWeather.z - ${RACK_WEATHER_PROFILE}) < .1;
        bool bone = abs(vCampWeather.z - ${BONE_WEATHER_PROFILE}) < .1;
        bool exterior = vCampWeather.z < 0. || vCampPart > .5;
        bool leanToRoof = roofedProp && abs(vCampPart - ${LEAN_TO_ROOF_PART}.) < .5;
        bool roofOnly = roofedProp || vCampWeather.z >= 0.;
        // The part ID is interpolated, so a roof tagged 16 can arrive just below 16.
        float roofSnow = !fence && (!roofOnly || vCampPart > 15.5 || leanToRoof) ? vCampWeather.x : 0.;
        float snowSpread = roofOnly ? (roofSnow - .83) * .53 : 0.;
        const float woodReliefStrength = 1.4;
        if (timberFace) {
            float grain = terrainProceduralNoise(uv * vec2(51., 2.45) + macro * 0.11);
            float splinter = clothStrands(uv * vec2(129., 9.));
            float furrow = smoothstep(0.47, 0.73, terrainProceduralNoise(uv * vec2(27., 1.03)));
            vec3 texel = campTimberSample(uv, silveryWood);
            float atlasGrain = texel.g;
            base = campTintedWood(texel, base);
            if (silveryWood) {
                base *= (.81 + grain * .37 + splinter * .15) * (1. - furrow * .16);
                float bleaching = smoothstep(.38, .82, macro * .61 + grain * .39) * .25;
                float luma = dot(base, vec3(.2126, .7152, .0722));
                base = mix(base, luma * vec3(1.10, 1.05, .97) * 1.22, bleaching);
            } else {
                base *= (.70 + grain * .55 + splinter * .22) * (1. - furrow * .22);
            }
            relief += (grain * .006 + splinter * .003 + atlasGrain * .005) * woodReliefStrength;
        } else if (kind < 1.5) {
            vec3 texel = campCutTimberSample(uv);
            base = campTintedWood(texel, base) * (1. + fine * .18);
            relief += (texel.g - .5) * .0035 * woodReliefStrength;
        } else if (kind < 3.5) {
            bool leather = kind >= ${CAMP_LEATHER_SURFACE};
            float warp = clothStrands(uv * vec2(166., 28.));
            float weft = clothStrands(uv * vec2(34., 142.));
            float stain = terrainProceduralNoise(uv * 6. + macro * 0.7);
            float hem = min(uv.x, 1. - uv.x);
            float edge = min(hem, min(uv.y, 1. - uv.y));
            vec3 texel = campHideSample(uv, base, leather);
            float nap = texel.g;
            float tuft = terrainProceduralNoise(uv * vec2(49., 13.) + stain * .55);
            base = campTintedHide(texel, base, leather);
            ${dwelling ? `if (abs(kind - ${CAMP_PAINTED_LEATHER}) < .05) base = campPaint(base, uv, nap + .28 * (tuft-.5));` : ''}
            base *= (.87 + stain * .17 + warp * .14 + weft * .12 + tuft * .13);
            base *= mix(.74, 1., smoothstep(.015,.14,edge));
            relief += nap * .009 + tuft * .007;
            float stitch = (1. - smoothstep(.008,.025,abs(edge - .041))) * smoothstep(.13,.5,sin((uv.x+uv.y) * 195.));
            base = mix(base, vec3(.24,.17,.105), stitch * .59);
            if (kind > 2.5) {
                base = mix(base, vec3(.69,.53,.34), clamp(campPaw(uv) * (0.9 + fine * 0.45), 0., 0.92));
            }
            relief += warp * .003 + weft * .002 + stitch * .002;
        } else if (kind < 4.5) {
            float twist = cos((uv.x * 51. + uv.y * 2.6) * 6.283);
            base *= (0.68 + 0.32 * smoothstep(-.8,.85,twist) + fine * .23);
            relief += twist * .002;
        } else if (abs(kind - ${CAMP_CERAMIC_SURFACE}) < .1) {
            vec3 texel = campCeramicSample(uv);
            base = campCeramicColor(texel, base, uv);
            relief += (texel.g - .5) * .005;
        } else {
            float chips = terrainProceduralNoise(world * 14. + vPositionW.y * 9.);
            base *= 0.78 + macro * .22 + chips * .29 + fine * .26;
            relief += chips * .008;
            if (bone) {
                vec2 ageUV = mod(world, 48.) + y * vec2(.63, -.87);
                float patches = terrainNoise(ageUV * 8.5 + vec2(3.1, 7.3));
                float specks = terrainNoise(ageUV * 24. + vec2(13.4, 2.7));
                float stains = smoothstep(.40, .72, patches * .75 + specks * .25);
                base *= mix(vec3(1.), vec3(.59, .51, .42), stains);
                relief += specks * .003;
            }
        }
        ${woodlandBarkShader}
        if (wood) {
            vec2 timber = uv + world * .29;
            float exposure = mix(.36, 1.25, smoothstep(.16, .86, macro));
            base = applyWoodPatina(base, timber, exposure);
            float contact = terrainFringeCoverage(world, y * .60, vPositionW.y - y, .11, .38);
            damp = contact * (.32 + .44 * macro);
            base *= 1. - damp * (silveryWood ? .38 : .54);
            float colonies = terrainNoise(world * 11. + uv * 2.4) * .68
                + terrainNoise(world * 38. + vPositionW.y * 22.) * .32;
            float moss = smoothstep(.41,.70,colonies) * contact * .91;
            float lichen = smoothstep(.68,.85,colonies) * (1.-.55 * moss) * (.55 + .45 * macro);
            base = mix(base, terrainContactMossColor(colonies), moss);
            base = mix(base, terrainContactLichenColor(colonies), lichen * .61);
            relief += (moss *.012 + lichen *.008) * colonies;
            if (roofOnly && exterior && y < .86 && campTouchesGround(vCampGroundPosition.xz, vCampGround)) {
                vec2 ground = mod(world, 48.);
                float patches = terrainNoise((ground + y * vec2(.67, -.51)) * 5.8 + vec2(3.7, 5.2));
                base = terrainWetWoodColor(base, terrainGroundWetness(ground, y, patches, .86, 1.));
            }
        }
        float drift = terrainProceduralNoise(world * 4.2 + vPositionW.y * .85);
        float snow = smoothstep(.57,.74, macro * .41 + drift * .31 + abs(normalW.y) * .31 + snowSpread)
            * smoothstep(.33,.79,abs(normalW.y)) * roofSnow;
        if (kind < 3.5 && kind > 1.5) {
            snow = max(snow, roofSnow * smoothstep(.58,.75, macro * .56 + drift * .31 + abs(normalW.y) * .16 + snowSpread))
                * smoothstep(.20,.64,abs(normalW.y)) * smoothstep(.12,.77,vCampLocal.y);
            if (leanToRoof) {
                float margin = min(min(uv.x, 1. - uv.x), min(uv.y, 1. - uv.y));
                snow *= mix(.18, 1., smoothstep(.025, .16, margin));
            }
        }
        if ((kind > 3.5 && !silveryWood) || (timberFace && vCampLocal.y < .38)) snow = 0.;
        float bottomSnow = 0.;
        float contactHeight = vCampGroundPosition.y;
        float boneSnow = 0.;
        if (bone) {
            vec2 ground = campBoneGround(vCampGroundPosition.xz, vCampGround.xy);
            boneSnow = ground.x;
            if (ground.y > .5) {
                float underside = 1. - smoothstep(.15, .84, geometricNormalW.y);
                vec2 groundUV = mod(world, 48.) + contactHeight * vec2(.53, -.71);
                float deposits = terrainNoise(groundUV * 18. + vec2(2.9, 8.1));
                float rise = mix(.073, .155, deposits);
                float mud = (1. - smoothstep(.008, rise, contactHeight)) * mix(.31, 1., underside) * mix(.24, .69, deposits);
                base = mix(base, toLinearSpace(vec3(.39, .30, .22)), mud);
            }
        } else if (wood && exterior) {
            float snowStrength = vCampWeather.y;
            if (rack) snowStrength = contactHeight < ${CAMP_CONTACT_SNOW_LIMIT}
                && campTouchesGround(vCampGroundPosition.xz, vCampGround) ? 1. : 0.;
            if (snowStrength > 0. && contactHeight < ${CAMP_CONTACT_SNOW_LIMIT})
                bottomSnow = campLowContactSnow(world, contactHeight, snowStrength);
            if (snowStrength > 0. && fence && vCampPart < ${FALLEN_FENCE_WOOD_PART + .5}) {
                // Wind leaves powder on the exposed faces of broken rails resting in the snow.
                vec2 p = mod(world, 48.) + vec2(3.31, 2.17);
                float upward = smoothstep(.07, .67, normalW.y);
                float tufts = terrainNoise(p * 15.) * .76 + terrainNoise(p * 48. + vec2(5.7, 9.1)) * .24;
                float powder = mix(.43, .99, smoothstep(.27, .65, tufts));
                bottomSnow = max(bottomSnow, upward * powder * mix(.26, 1., snowStrength));
            }
        }
        vec3 snowTexel = texture2D(campSnowAtlas, terrainContactSnowUV(world, y)).rgb;
        vec3 snowColor = toLinearSpace(snowTexel);
        vec3 roofSnowColor = mix(vec3(.67,.75,.86), snowColor, .67) * (.89 + fine * .22);
        surfaceAlbedo = mix(base, roofSnowColor, snow);
        normalW = clothReliefNormal(vPositionW, normalW, relief * (1. - snow * .7) * (1. - bottomSnow));
        if (bottomSnow > 0.) {
            // Match the softer, cooler light under the fence at its contact with the ground.
            surfaceAlbedo = mix(surfaceAlbedo, snowColor * .93 * (.98 + fine * .12), bottomSnow);
            normalW = normalize(mix(normalW, vec3(0., 1., 0.), bottomSnow));
        }
    `
    if (kind === 'prop') {
        material.Fragment_Before_Lights(surface + `
            decorationFinish = vec2(0.);
            if (bone && vCampPart > .5) {
                float crystal = terrainNoise(vPositionW.xz * 35. + vPositionW.y * 8.);
                surfaceAlbedo = vec3(.50, .55, .63) * (.82 + .21 * crystal + .09 * abs(geometricNormalW.y));
                normalW = normalize(mix(normalW, vec3(0., 1., 0.), .48));
                decorationFinish = vec2(1., .78);
            } else if (bone && vCampGround.z != 0.) {
                weatherBone(surfaceAlbedo, vPositionW, normalW, contactHeight, vCampGround.z);
            } else if (boneSnow > .5) {
                snowOnBone(surfaceAlbedo, vPositionW, normalW, contactHeight, .83 * boneSnow);
            }
        `)
        material.Fragment_Custom_MetallicRoughness(decorationSurfaceFinish)
    } else material.Fragment_Before_Lights(surface)
    if (dwelling) configureHouseReveal(material, '(vCampWeather.z + 1.) * 16. + mod(vCampPart, 16.)', 'vCampPart >= 16.', blended)
    if (masked) {
        material.AddAttribute(CAMP_CUTOUT_MASK)
        material.Vertex_MainEnd(`
            ${material.CustomParts.Vertex_MainEnd ?? ''}
            vec2 cutoutMask = ${CAMP_CUTOUT_MASK};
            if (cutoutMask.x + cutoutMask.y > 0.) {
                float partBit = exp2(mod(campPart, 16.));
                float partMask = campPart < 16. ? cutoutMask.x : cutoutMask.y;
                bool selectedPart = mod(floor(partMask / partBit), 2.) > .5;
                if (selectedPart != ${blended}) gl_Position = vec4(2., 2., 2., 1.);
            }
        `)
    }
    return material
}

type CampBatch = {
    mesh: Mesh
    cutout?: PrimitiveDwellingCutout
    next: number[]
    weatherData: number[]
    groundData: number[]
    matrices: Float32Array
    weatherBuffer: Float32Array
    groundBuffer: Float32Array
    count: number
}

export function campYaw(facing: PrimitiveCampMetadata['facing']) {
    return facing === '+X' ? Math.PI / 2 : facing === '-X' ? -Math.PI / 2 : facing === '-Z' ? Math.PI : 0
}

function fenceLateralOffset(x: number, z: number) {
    return .18 * Math.sin(x * 1.29 + z * .86) + .10 * Math.sin(x * .75 - z * 1.63)
}

export class PrimitiveCampBatches {
    private readonly batches = new Map<string, CampBatch>()
    private readonly shadowBatches = new Map<string, SunShadowProxyBatch>()
    private readonly visibleDwellingCutouts: PrimitiveDwellingCutout[] = []
    private readonly cutoutQuery = new HouseCutoutQuery()
    private readonly materials = new Map<string, PBRCustomMaterial>()
    private albedoAtlas?: Texture
    private snowAtlas?: Texture

    constructor(readonly scene: Scene, private readonly parent: TransformNode,
        private readonly registerMesh: (mesh: Mesh, castsShadows: boolean) => void,
        private readonly registerCutout: (mesh: Mesh) => void = () => {},
        private readonly shadowOptions: {enabled?: boolean; mergeWithWorld?: boolean} = {}) {}

    private getMaterial(kind: CampMaterialKind, simpleSurface: boolean) {
        const key = simpleSurface ? `simple.${kind}` : kind
        let material = this.materials.get(key)
        if (!material) {
            if (!this.albedoAtlas) {
                this.albedoAtlas = new Texture(CAMP_ALBEDO_URL, this.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE)
                this.albedoAtlas.wrapU = this.albedoAtlas.wrapV = Texture.CLAMP_ADDRESSMODE
            }
            if (!simpleSurface && kind !== 'lantern' && !this.snowAtlas) {
                this.snowAtlas = new Texture(terrainTextureUrls.snow, this.scene)
                this.snowAtlas.wrapU = this.snowAtlas.wrapV = Texture.CLAMP_ADDRESSMODE
            }
            material = createCampMaterial(this.scene, this.albedoAtlas, simpleSurface ? undefined : this.snowAtlas, kind, simpleSurface)
            this.materials.set(key, material)
        }
        return material
    }

    private createMesh(name: string, geometry: ReturnType<typeof buildPrimitiveCampGeometry>) {
        const mesh = new Mesh('primitiveCamp.' + name, this.scene)
        mesh.parent = this.parent
        mesh.isPickable = false
        mesh.receiveShadows = true
        geometry.data.applyToMesh(mesh)
        mesh.setVerticesData('campColor', geometry.colors, false, 4)
        mesh.setVerticesData('campUv', geometry.uvs, false, 2)
        mesh.setVerticesData('campPart', geometry.parts, false, 1)
        return mesh
    }

    private submit(key: string, create: () => ReturnType<typeof buildPrimitiveCampGeometry>, matrix: Matrix,
        weather: readonly [number, number, number], kind: CampMaterialKind, ground = NO_CAMP_GROUND_CONTACT,
        simpleSurface = false, castsShadows = kind !== 'dwelling') {
        let batch = this.batches.get(key)
        if (!batch) {
            const geometry = create()
            const mesh = this.createMesh(key, geometry)
            mesh.material = this.getMaterial(kind, simpleSurface)
            // Pad the source geometry so every thin-instance bounds refresh includes the shader offsets.
            if (kind === 'fence' && mesh.geometry) mesh.geometry.boundingBias = new Vector2(0, FENCE_POST_BOUNDS_MARGIN)
            this.registerMesh(mesh, castsShadows)
            batch = {mesh, next: [], weatherData: [], groundData: [], matrices: new Float32Array(0),
                weatherBuffer: new Float32Array(0), groundBuffer: new Float32Array(0), count: 0}
            if (kind === 'dwelling') {
                batch.cutout = new PrimitiveDwellingCutout(mesh, geometry.data.positions!, geometry.parts,
                    () => this.getMaterial('maskedDwelling', simpleSurface),
                    () => {
                        // Keep independent thin-instance buffers on the two meshes.
                        const alpha = this.createMesh(key + '.cutout', geometry)
                        alpha.setEnabled(false)
                        // The cutout query already established that it overlaps an active reveal.
                        alpha.alwaysSelectAsActiveMesh = true
                        alpha.material = this.getMaterial('dwellingCutout', simpleSurface)
                        this.registerCutout(alpha)
                        return alpha
                    })
            }
            this.batches.set(key, batch)
        }
        for (const value of matrix.m) batch.next.push(value)
        batch.weatherData.push(...weather)
        batch.groundData.push(...ground)
    }

    add(type: PrimitiveCampId, position: Vector3, metadata: PrimitiveCampMetadata, tile: {x: number, z: number},
        sides: number, [roofSnow, baseSnow, ground]: CampWeather, snowInset = 0) {
        const bracken = type === PrimitiveCamp.bracken ? createStaticVariation(0, tile, type) : undefined
        const scatter = bracken ? bracken.signed(0)*Math.PI
            : type === PrimitiveCamp.boneFragments ? createStaticVariation(0, tile, type).signed(0)*.74 : 0
        const yaw = campYaw(metadata.facing) + (metadata.diagonal ?? 0) * Math.PI / 4 + scatter
        const span = metadata.diagonal ? Math.SQRT2 : 1
        const scale = bracken ? .86 + bracken.unit(1)*.41 : primitiveCampScale(type, metadata.campScale)
        const transform = Matrix.Scaling(span * scale, scale, scale).multiply(Matrix.RotationY(yaw)).setTranslation(position)
        const bone = isPrimitiveCampBone(type)
        // The splinters lie almost flat and would disappear under a full bone's snow depth.
        if (type === PrimitiveCamp.boneFragments) snowInset *= .4
        if (type === PrimitiveCamp.jawbone) snowInset *= .72
        if (snowInset) transform.addTranslationFromFloats(0, -snowInset * scale, 0)
        if (bone && Lights.indoor && type !== PrimitiveCamp.animalSkull) {
            const variation = createStaticVariation(MyPlayer.worldId, tile, type)
            if (variation.unit(0) < .20) {
                // Bury one end without changing the surface height used for terrain refreshes.
                const depth = primitiveCampInfo.get(type)!.height * (.21 + variation.unit(1) * .17)
                const tilt = Math.min(.14, depth * 1.8) * (variation.unit(2) < .5 ? -1 : 1)
                Matrix.RotationZ(tilt).multiplyToRef(transform, transform)
                transform.addTranslationFromFloats(0, -depth, 0)
            }
        }
        const fence = type === PrimitiveCamp.fence
        let variant = snowInset || (bracken && bracken.unit(2) < .64) ? 1 : 0
        let fenceHeightSeed = 0
        if (fence) {
            variant = ((Math.imul(tile.x, 73856093) ^ Math.imul(tile.z, 19349663)) >>> 0) % 3
            const variation = createStaticVariation(0, tile, type)
            if (metadata.fenceStyle === 'hide') variant = campFenceVariants.hide
            else if (variation.unit(0, 7) < .16) variant = campFenceVariants.broken
            else if (metadata.fenceStyle === 'rails') variant = campFenceVariants.rails
            fenceHeightSeed = variation.unit(0, 11)

            // Adjacent panels sample the same bend at their shared end. Keep the low rails connected.
            const sin = Math.sin(yaw), cos = Math.cos(yaw)
            const dx = cos * span / 2, dz = -sin * span / 2
            const left = fenceLateralOffset(tile.x - dx, tile.z - dz)
            const right = fenceLateralOffset(tile.x + dx, tile.z + dz)
            const bend = right - left, offset = (left + right) / 2
            transform.setRowFromFloats(0, span * cos + bend * sin, 0, -span * sin + bend * cos, 0)
            transform.setTranslationFromFloats(position.x + offset * sin, position.y, position.z + offset * cos)
        }
        const woodland = metadata.woodland === true
        const lantern = metadata.lantern === true
        // Fences pack their lean seed into the profile. Racks and bones get contact snow from tile masks.
        const fenceWeather = fence || type === PrimitiveCamp.gate
        const rack = type === PrimitiveCamp.rack
        const roofed = hasPrimitiveCampRoof(type)
        const simpleSurface = sides < HIGH_DETAIL_WOOD_SIDES
        const kind = fence ? 'fence' : roofed && simpleSurface ? 'roofedProp' : 'prop'
        const profile = fenceWeather ? FENCE_WEATHER_PROFILE - fenceHeightSeed
            : rack ? RACK_WEATHER_PROFILE : bone ? BONE_WEATHER_PROFILE : roofed ? ROOFED_WEATHER_PROFILE : -2
        this.submit(`${type}.${variant}.${sides}.${+lantern}.${+woodland}`,
            () => buildPrimitiveCampGeometry(type, variant, sides, lantern, woodland), transform,
            [roofSnow, bone ? snowInset * scale : baseSnow, profile],
            kind, ground, simpleSurface, !roofed)
        if (roofed) this.submitShadow(`primitiveCampPropShadow.${type}`, transform, () => buildPrimitiveRoofedPropShadowGeometry(type))
    }

    addDwelling(type: PrimitiveDwellingType, position: Vector3, yaw: number, sides: number, lantern: boolean,
        [roofSnow, baseSnow, ground]: CampWeather, slot: number, woodland = false) {
        const transform = Matrix.RotationY(yaw).setTranslation(position)
        this.submit(`dwelling.${type}.${sides}.${+lantern}.${+woodland}`, () => buildPrimitiveDwellingGeometry(type, sides, lantern, woodland),
            transform, [roofSnow, baseSnow, slot], 'dwelling', ground, sides < HIGH_DETAIL_WOOD_SIDES)
        this.submitShadow(`primitiveDwellingShadow.${type}.${+woodland}`, transform, () => buildPrimitiveDwellingShadowGeometry(type, woodland))
    }

    private submitShadow(key: string, transform: Matrix, build: () => VertexData) {
        if (this.shadowOptions.enabled === false) return
        let batch = this.shadowBatches.get(key)
        if (!batch) {
            const mesh = new Mesh(key, this.scene)
            build().applyToMesh(mesh)
            batch = new SunShadowProxyBatch(mesh, this.parent, {
                registerCaster: caster => this.registerMesh(caster, true),
                trackBounds: true,
                mergeWithWorldLights: this.shadowOptions.mergeWithWorld ? true : undefined,
            })
            this.shadowBatches.set(key, batch)
        }
        batch.add(transform)
    }

    addBuildingLantern(anchor: Vector3, yaw: number, scale = 1) {
        this.submit('mountedLantern', buildMountedLanternGeometry,
            Matrix.Scaling(scale, scale, scale).multiply(Matrix.RotationY(yaw)).setTranslation(anchor), [0, 0, -2], 'lantern')
    }

    clear() {
        for (const batch of this.shadowBatches.values()) batch.clear()
        for (const batch of this.batches.values()) {
            batch.next.length = 0
            batch.weatherData.length = 0
            batch.groundData.length = 0
        }
    }

    occludesView(ray: Ray) {
        if (!this.visibleDwellingCutouts.length) return false
        const visibility = getHouseVisibility(this.scene)
        for (const cutout of this.visibleDwellingCutouts) {
            if (cutout.select(this.cutoutQuery, visibility, ray)) return true
        }
        return false
    }

    updateCutouts(camera: Camera | null) {
        if (!this.visibleDwellingCutouts.length) return
        if (!camera) {
            this.cutoutQuery.invalidate()
            this.visibleDwellingCutouts.forEach(cutout => cutout.reset())
            return
        }
        const visibility = getHouseVisibility(this.scene)
        const changed = this.cutoutQuery.update(camera, visibility)
        for (const cutout of this.visibleDwellingCutouts) {
            if (changed) cutout.select(this.cutoutQuery, visibility)
            cutout.apply()
        }
    }

    flush() {
        this.visibleDwellingCutouts.length = 0
        for (const batch of this.batches.values()) {
            const {mesh, cutout, next, weatherData, groundData, matrices, weatherBuffer, groundBuffer, count} = batch
            const enabled = weatherData.length > 0
            if (cutout && mesh.isEnabled(false) !== enabled) this.cutoutQuery.invalidate()
            mesh.setEnabled(enabled)
            if (!enabled) {
                cutout?.reset()
                continue
            }
            if (cutout) this.visibleDwellingCutouts.push(cutout)
            if (count * 3 === weatherData.length && weatherData.every((n, i) => Math.fround(n) === weatherBuffer[i])
                && next.every((n, i) => Math.fround(n) === matrices[i]) && groundData.every((n, i) => n === groundBuffer[i])) continue
            batch.matrices = Float32Array.from(next)
            batch.weatherBuffer = Float32Array.from(weatherData)
            batch.groundBuffer = Float32Array.from(groundData)
            batch.count = weatherData.length / 3
            mesh.thinInstanceSetBuffer('matrix', batch.matrices, 16, true)
            mesh.thinInstanceSetBuffer('campWeather', batch.weatherBuffer, 3, true)
            mesh.thinInstanceSetBuffer('campGround', batch.groundBuffer, 4, true)
            if (cutout) {
                cutout.setInstances(batch.matrices, batch.weatherBuffer, batch.groundBuffer)
                this.cutoutQuery.invalidate()
            }
        }
        for (const batch of this.shadowBatches.values()) batch.flush()
    }
}

export function buildingLanternPosition(origin: Vector3, depth: number, yaw: number, dwelling?: PrimitiveDwellingType) {
    const local = dwelling === undefined ? [0.86, 2.05, depth / 2 + 0.39]
        : dwelling === PRIMITIVE_TEEPEE ? TEEPEE_LANTERN_MOUNT : [1.13, primitiveDwellings[dwelling].eave + .025, depth / 2 + .47]
    return campLightAt(origin, local, yaw)
}

export function workshopLanternPosition(origin: Vector3, yaw: number, scale = 1) {
    return campLightAt(origin, [-.88 * scale, 1.985 * scale, 1.77 * scale], yaw)
}

function campLightAt(origin: Vector3, local: readonly number[], yaw: number) {
    return Vector3.TransformCoordinates(Vector3.FromArray(local), Matrix.RotationY(yaw)).addInPlace(origin)
}

export function registerMountedLantern(scene: Scene, id: string, anchor: Vector3, scale = 1) {
    registerLanternFlame(scene, id, anchor, scale)
    Lights.registerStaticLight(id, anchor, {
        color: LANTERN_LIGHT_COLOR, height: (.50 - LANTERN_FIRE_DROP) * scale, range: 6 * scale, intensity: 1.7,
        flicker: true, flickerPosition: false, castsShadows: false, castsActorShadows: false,
    })
}

export function unregisterMountedLantern(id: string) {
    StaticFireParticleManager.unregister(id)
    Lights.unregisterStaticLight(id)
}
