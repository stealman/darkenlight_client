import { Matrix, Mesh, ShadowDepthWrapper, Texture, Vector2, Vector3, type Scene, type TransformNode } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { primitiveDwellings, PRIMITIVE_TEEPEE, type PrimitiveDwellingType } from '@game/world/buildings/primitiveDwelling'
import { hasPrimitiveCampRoof, primitiveCampScale, PrimitiveCamp, type PrimitiveCampId, type PrimitiveCampMetadata } from '@game/world/statics/primitiveCamp'
import { MaterialEnum1, Materials } from '@/babylon/materials'
import { StaticSurfaceAtlas } from './staticSurfacePlanes'
import { clothSurfaceShader } from '../clothSurfaceShader'
import { buildMountedLanternGeometry, buildPrimitiveCampGeometry, buildPrimitiveDwellingGeometry, campFenceVariants,
    FALLEN_FENCE_WOOD_PART, FIRST_FENCE_POST_PART, LEAN_TO_ROOF_PART, TEEPEE_LANTERN_MOUNT, WIND_CLOTH_PART } from './primitiveCampGeometry'
import { configureHouseReveal } from '../buildings/houseVisibility'
import { terrainContactMossShader, terrainContactSnowShader, terrainFringeShader, terrainGroundWickingShader } from '../terrainSurfaceShader'
import { woodPatinaShader } from '../woodPatina'
import { terrainTextureUrls } from '../terrainTextureUrls'
import { Lights } from '@/babylon/scene/lights'
import { createStaticVariation } from './staticVariation'
import { LANTERN_FIRE_DROP, LANTERN_LIGHT_COLOR, registerLanternFlame } from './lanternFrame'
import { StaticFireParticleManager } from './staticFireParticleManager'
import { campGroundContactShader, isPrimitiveCampBone, NO_CAMP_GROUND_CONTACT, type CampGroundContact } from './primitiveCampGround'

const FENCE_WEATHER_PROFILE = -3
const ROOFED_WEATHER_PROFILE = -1
const RACK_WEATHER_PROFILE = -2.25
const BONE_WEATHER_PROFILE = -.25
const FENCE_POST_MAX_RISE = .28
const FENCE_POST_BOUNDS_MARGIN = .30
type CampWeather = readonly [roofSnow: number, baseSnow: number, ground?: CampGroundContact]
type CampMaterialKind = 'prop' | 'fence' | 'dwelling'

function createCampMaterial(scene: Scene, snowAtlas: Texture, dwelling: boolean, fence = false) {
    const material = new PBRCustomMaterial('primitiveCampMaterials', scene)
    material.roughness = 0.96
    material.metallic = 0
    material.specularIntensity = 0.36
    material.environmentIntensity = 0.73
    material.usePhysicalLightFalloff = false
    material.maxSimultaneousLights = 8
    material.backFaceCulling = false
    material.twoSidedLighting = true
    for (const attr of ['campColor', 'campUv', 'campWeather', 'campPart', 'campGround']) material.AddAttribute(attr)
    material.AddUniform('campSnowAtlas', 'sampler2D', snowAtlas)
    material.AddUniform('campWoodAtlas', 'sampler2D', Materials.blockMat1!.albedoTexture!)
    material.AddUniform('campFurAtlas', 'sampler2D', Materials.staticSurfaceMaterial!.albedoTexture!)
    const varying = `
        varying vec4 vCampColor;
        varying vec2 vCampUv;
        varying vec3 vCampLocal;
        varying vec3 vCampWeather;
        varying float vCampPart;
        varying vec4 vCampGround;
        varying vec2 vCampGroundXZ;
    `
    material.Vertex_Definitions(`
        attribute vec4 campColor;
        attribute vec2 campUv;
        attribute vec3 campWeather;
        attribute float campPart;
        attribute vec4 campGround;
        ${varying}
    `)
    material.Vertex_MainBegin(`vCampColor = campColor; vCampUv = campUv; vCampLocal = position; vCampWeather = campWeather; vCampPart = campPart;`)
    if (fence) {
        material.Vertex_Before_PositionUpdated(`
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
        `)
        material.shadowDepthWrapper = new ShadowDepthWrapper(material, scene, {standalone: true})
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
        vCampGroundXZ = worldPos.xz - floor(finalWorld[3].xz);
    `)
    material.Fragment_Definitions(`
        ${varying}
        ${clothSurfaceShader}
        ${terrainContactMossShader}
        ${terrainContactSnowShader}
        ${terrainFringeShader}
        ${terrainGroundWickingShader}
        ${campGroundContactShader}
        ${woodPatinaShader}
        float campOval(vec2 p, vec2 center, vec2 size) {
            return 1. - smoothstep(0.82, 1.12, length((p-center)/size));
        }
        float campSnowBank(vec2 world, float height, float ground, float reach) {
            vec2 p = mod(world, 48.) + vec2(3.31, 2.17) + ground * vec2(1.17, -.79);
            float drifts = smoothstep(.17, .86, terrainNoise(p * 2.55));
            float lobes = terrainNoise(p * 8.2 + vec2(4.7, 9.3));
            float grains = terrainNoise(p * 24. + vec2(7.1, 2.));
            // Weather changes how high the bank reaches. The bank itself covers the wood completely.
            float edge = (.055 + .102 * drifts + .066 * lobes + .028 * grains) * mix(.38, 1., reach);
            return 1. - smoothstep(edge, edge + .024, height);
        }
        float campLowContactSnow(vec2 world, float height, float reach) {
            vec2 p = mod(world, 48.) + vec2(3.31, 2.17);
            vec2 teeth = mat2(.8, -.6, .6, .8) * p * 17.;
            vec2 cell = floor(teeth), f = fract(teeth);
            // Linear interpolation retains the sharp peaks and valleys of the random profile.
            float ridge = mix(mix(terrainHash(cell), terrainHash(cell + vec2(1., 0.)), f.x),
                mix(terrainHash(cell + vec2(0., 1.)), terrainHash(cell + vec2(1., 1.)), f.x), f.y);
            float drift = terrainNoise(p * 4.1);
            float edge = (.009 + .016 * drift + .046 * smoothstep(.18, .83, ridge)) * mix(.42, 1., reach);
            return 1. - smoothstep(edge, edge + .007, height);
        }
    `)
    material.Fragment_Before_Lights(/* glsl */ `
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
        bool lowContactSnow = fence || rack || bone;
        bool exterior = vCampWeather.z < 0. || vCampPart > .5;
        bool leanToRoof = roofedProp && abs(vCampPart - ${LEAN_TO_ROOF_PART}.) < .5;
        bool roofOnly = roofedProp || vCampWeather.z >= 0.;
        // The part ID is interpolated, so a roof tagged 16 can arrive just below 16.
        float roofSnow = !fence && (!roofOnly || vCampPart > 15.5 || leanToRoof) ? vCampWeather.x : 0.;
        float snowSpread = roofOnly ? (roofSnow - .83) * .53 : 0.;
        if (timberFace) {
            float grain = terrainProceduralNoise(uv * vec2(51., 2.45) + macro * 0.11);
            float splinter = clothStrands(uv * vec2(129., 9.));
            float furrow = smoothstep(0.47, 0.73, terrainProceduralNoise(uv * vec2(27., 1.03)));
            // Mirror the tile instead of restarting its grain at each repeat along a pole.
            vec2 grainUV = 1. - abs(mod(uv * vec2(.93,.65), 2.) - 1.);
            vec2 barkCell = vec2(${(MaterialEnum1.WOOD_3.uv.x - .5).toFixed(2)}, ${(MaterialEnum1.WOOD_3.uv.y - .5).toFixed(2)});
            vec2 paleCell = vec2(${(MaterialEnum1.WOOD_1.uv.x - .5).toFixed(2)}, ${(MaterialEnum1.WOOD_1.uv.y - .5).toFixed(2)});
            float atlasGrain = texture2D(campWoodAtlas, ((silveryWood ? paleCell : barkCell) + .08 + grainUV * .84) / 16.).g;
            if (silveryWood) {
                base *= (.81 + grain * .37 + splinter * .15) * (1. - furrow * .16);
                base *= .78 + atlasGrain * .54;
                float bleaching = smoothstep(.38, .82, macro * .61 + grain * .39) * .25;
                float luma = dot(base, vec3(.2126, .7152, .0722));
                base = mix(base, luma * vec3(1.10, 1.05, .97) * 1.22, bleaching);
            } else {
                base *= (.64 + grain * .62 + splinter * .22) * (1. - furrow * .27) * (.75 + atlasGrain * .78);
            }
            relief += grain * .006 + splinter * .003 + atlasGrain * .005;
        } else if (kind < 1.5) {
            float p = length((uv - vec2(.46,.51)) * vec2(1.0,1.14));
            float rings = sin(p * 136. + terrainProceduralNoise(uv * 7.) * 6. + macro * 1.8);
            base *= 0.80 + 0.19 * smoothstep(-0.55,0.87,rings) + fine * 0.31;
            relief += rings * 0.0007;
        } else if (kind < 3.5) {
            float warp = clothStrands(uv * vec2(166., 28.));
            float weft = clothStrands(uv * vec2(34., 142.));
            float stain = terrainProceduralNoise(uv * 6. + macro * 0.7);
            float hem = min(uv.x, 1. - uv.x);
            float edge = min(hem, min(uv.y, 1. - uv.y));
            float tear = terrainProceduralNoise(vec2(uv.x * 23., uv.y * 5.));
            if ((uv.y > .91 && tear + uv.y > 1.66) || (hem < .015 && stain > .67)) discard;
            vec2 furUv = (vec2(${StaticSurfaceAtlas.fur.x}.18, ${StaticSurfaceAtlas.fur.y}.18) + uv * .64)
                / vec2(${StaticSurfaceAtlas.columns}.0, ${StaticSurfaceAtlas.rows}.0);
            float nap = texture2D(campFurAtlas, furUv).g;
            float tuft = terrainProceduralNoise(uv * vec2(49., 13.) + stain * .55);
            base *= (0.50 + stain * 0.46 + nap * 0.40 + warp * 0.31 + weft * 0.22 + tuft * .18);
            base *= mix(.74, 1., smoothstep(.015,.14,edge));
            relief += nap * .009 + tuft * .007;
            float stitch = (1. - smoothstep(.008,.025,abs(edge - .041))) * smoothstep(.13,.5,sin((uv.x+uv.y) * 195.));
            base = mix(base, vec3(.24,.17,.105), stitch * .59);
            if (kind > 2.5) {
                float paw = campOval(uv,vec2(.51,.55),vec2(.19,.132));
                paw += campOval(uv,vec2(.29,.40),vec2(.059,.080));
                paw += campOval(uv,vec2(.425,.32),vec2(.064,.090));
                paw += campOval(uv,vec2(.568,.31),vec2(.063,.088));
                paw += campOval(uv,vec2(.705,.38),vec2(.057,.080));
                base = mix(base, vec3(.69,.53,.34), clamp(paw * (0.9 + fine * 0.45), 0., 0.92));
            }
            relief += warp * .003 + weft * .002 + stitch * .002;
        } else if (kind < 4.5) {
            float twist = cos((uv.x * 51. + uv.y * 2.6) * 6.283);
            base *= (0.68 + 0.32 * smoothstep(-.8,.85,twist) + fine * .23);
            relief += twist * .002;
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
            if (roofOnly && exterior && y < .86 && campTouchesGround(vCampGroundXZ, vCampGround)) {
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
        float contactHeight = vCampLocal.y - (fence ? vCampWeather.x : vCampWeather.y);
        if (bone && contactHeight < .16) {
            vec2 ground = campBoneGround(vCampGroundXZ, vCampGround.xy);
            float underside = 1. - smoothstep(.15, .84, geometricNormalW.y);
            // Snow gathers against the sides of low bones and leaves more of the top exposed.
            if (ground.x > .5 && contactHeight < .10)
                bottomSnow = campLowContactSnow(world, contactHeight - underside * .024, .67);
            if (ground.y > .5) {
                vec2 groundUV = mod(world, 48.) + contactHeight * vec2(.53, -.71);
                float deposits = terrainNoise(groundUV * 18. + vec2(2.9, 8.1));
                float rise = mix(.073, .155, deposits);
                float mud = (1. - smoothstep(.008, rise, contactHeight)) * mix(.31, 1., underside) * mix(.24, .69, deposits);
                base = mix(base, toLinearSpace(vec3(.39, .30, .22)), mud);
            }
        } else if (wood && rack && contactHeight < .079 && campTouchesGround(vCampGroundXZ, vCampGround)) {
            bottomSnow = campLowContactSnow(world, contactHeight, 1.);
        } else if (wood && exterior && !rack && vCampWeather.y > 0.) {
            if (fence && contactHeight < .079) bottomSnow = campLowContactSnow(world, contactHeight, vCampWeather.y);
            else if (!fence && y < .28) bottomSnow = campSnowBank(world, y, vPositionW.y - vCampLocal.y, vCampWeather.y);
            if (fence && vCampPart < ${FALLEN_FENCE_WOOD_PART + .5}) {
                // Wind leaves powder on the exposed faces of broken rails resting in the snow.
                vec2 p = mod(world, 48.) + vec2(3.31, 2.17);
                float upward = smoothstep(.07, .67, normalW.y);
                float tufts = terrainNoise(p * 15.) * .76 + terrainNoise(p * 48. + vec2(5.7, 9.1)) * .24;
                float powder = mix(.43, .99, smoothstep(.27, .65, tufts));
                bottomSnow = max(bottomSnow, upward * powder * mix(.26, 1., vCampWeather.y));
            }
        }
        vec3 snowTexel = texture2D(campSnowAtlas, terrainContactSnowUV(world, y)).rgb;
        vec3 snowColor = toLinearSpace(snowTexel);
        vec3 roofSnowColor = mix(vec3(.67,.75,.86), snowColor, .67) * (.89 + fine * .22);
        surfaceAlbedo = mix(base, roofSnowColor, snow);
        normalW = clothReliefNormal(vPositionW, normalW, relief * (1. - snow * .7) * (1. - bottomSnow));
        if (bottomSnow > 0.) {
            // Match the softer, cooler light under the fence at its contact with the ground.
            float groundShade = lowContactSnow ? .93 : mix(.82, .96, smoothstep(.015, .24, y));
            surfaceAlbedo = mix(surfaceAlbedo, snowColor * groundShade * (.98 + fine * .12), bottomSnow);
            float groundLight = lowContactSnow ? 1. : mix(.94, .68, smoothstep(.02, .25, y));
            normalW = normalize(mix(normalW, vec3(0., 1., 0.), bottomSnow * groundLight));
        }
    `)
    if (dwelling) configureHouseReveal(material, '(vCampWeather.z + 1.) * 16. + mod(vCampPart, 16.)', 'vCampPart >= 16.', true)
    return material
}

type CampBatch = {
    mesh: Mesh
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
    private material?: PBRCustomMaterial
    private fenceMaterial?: PBRCustomMaterial
    private dwellingMaterial?: PBRCustomMaterial
    private snowAtlas?: Texture

    constructor(readonly scene: Scene, private readonly parent: TransformNode,
        private readonly addShadow: (mesh: Mesh) => void) {}

    private submit(key: string, create: () => ReturnType<typeof buildPrimitiveCampGeometry>, matrix: Matrix,
        weather: readonly [number, number, number], kind: CampMaterialKind, ground = NO_CAMP_GROUND_CONTACT) {
        let batch = this.batches.get(key)
        if (!batch) {
            const mesh = new Mesh('primitiveCamp.' + key, this.scene)
            mesh.parent = this.parent
            mesh.isPickable = false
            mesh.receiveShadows = true
            if (!this.snowAtlas) {
                this.snowAtlas = new Texture(terrainTextureUrls.snow, this.scene)
                this.snowAtlas.wrapU = this.snowAtlas.wrapV = Texture.CLAMP_ADDRESSMODE
            }
            mesh.material = kind === 'fence'
                ? this.fenceMaterial ??= createCampMaterial(this.scene, this.snowAtlas, false, true)
                : kind === 'dwelling'
                    ? this.dwellingMaterial ??= createCampMaterial(this.scene, this.snowAtlas, true)
                    : this.material ??= createCampMaterial(this.scene, this.snowAtlas, false)
            const geometry = create()
            geometry.data.applyToMesh(mesh)
            // Pad the source geometry so every thin-instance bounds refresh includes the shader offsets.
            if (kind === 'fence' && mesh.geometry) mesh.geometry.boundingBias = new Vector2(0, FENCE_POST_BOUNDS_MARGIN)
            mesh.setVerticesData('campColor', geometry.colors, false, 4)
            mesh.setVerticesData('campUv', geometry.uvs, false, 2)
            mesh.setVerticesData('campPart', geometry.parts, false, 1)
            this.addShadow(mesh)
            batch = {mesh, next: [], weatherData: [], groundData: [], matrices: new Float32Array(0),
                weatherBuffer: new Float32Array(0), groundBuffer: new Float32Array(0), count: 0}
            this.batches.set(key, batch)
        }
        for (const value of matrix.m) batch.next.push(value)
        batch.weatherData.push(...weather)
        batch.groundData.push(...ground)
    }

    add(type: PrimitiveCampId, position: Vector3, metadata: PrimitiveCampMetadata, tile: {x: number, z: number},
        sides: number, [roofSnow, baseSnow, ground]: CampWeather, groundOffset = 0) {
        const yaw = campYaw(metadata.facing) + (metadata.diagonal ?? 0) * Math.PI / 4
        const span = metadata.diagonal ? Math.SQRT2 : 1
        const scale = primitiveCampScale(type, metadata.campScale)
        const transform = Matrix.Scaling(span * scale, scale, scale).multiply(Matrix.RotationY(yaw)).setTranslation(position)
        const fence = type === PrimitiveCamp.fence
        let variant = 0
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
        const lantern = metadata.lantern === true
        // Fences use the roof channel for their ground offset and pack their lean seed into the profile.
        // Racks and bones use tile masks and keep the ground offset in the base channel.
        const fenceWeather = fence || type === PrimitiveCamp.gate
        const rack = type === PrimitiveCamp.rack
        const bone = isPrimitiveCampBone(type)
        const profile = fenceWeather ? FENCE_WEATHER_PROFILE - fenceHeightSeed
            : rack ? RACK_WEATHER_PROFILE : bone ? BONE_WEATHER_PROFILE : hasPrimitiveCampRoof(type) ? ROOFED_WEATHER_PROFILE : -2
        this.submit(`${type}.${variant}.${sides}.${+lantern}`,
            () => buildPrimitiveCampGeometry(type, variant, sides, lantern), transform,
            [fenceWeather ? groundOffset : roofSnow, rack || bone ? groundOffset : baseSnow, profile], fence ? 'fence' : 'prop', ground)
    }

    addDwelling(type: PrimitiveDwellingType, position: Vector3, yaw: number, sides: number, lantern: boolean,
        [roofSnow, baseSnow, ground]: CampWeather, slot: number) {
        this.submit(`dwelling.${type}.${sides}.${+lantern}`, () => buildPrimitiveDwellingGeometry(type, sides, lantern),
            Matrix.RotationY(yaw).setTranslation(position), [roofSnow, baseSnow, slot], 'dwelling', ground)
    }

    addBuildingLantern(anchor: Vector3, yaw: number, scale = 1) {
        this.submit('mountedLantern', buildMountedLanternGeometry,
            Matrix.Scaling(scale, scale, scale).multiply(Matrix.RotationY(yaw)).setTranslation(anchor), [0, 0, -2], 'prop')
    }

    clear() {
        for (const batch of this.batches.values()) {
            batch.next.length = 0
            batch.weatherData.length = 0
            batch.groundData.length = 0
        }
    }

    flush() {
        for (const batch of this.batches.values()) {
            const {mesh, next, weatherData, groundData, matrices, weatherBuffer, groundBuffer, count} = batch
            mesh.setEnabled(weatherData.length > 0)
            if (!weatherData.length || count * 3 === weatherData.length && weatherData.every((n, i) => Math.fround(n) === weatherBuffer[i])
                && next.every((n, i) => Math.fround(n) === matrices[i]) && groundData.every((n, i) => n === groundBuffer[i])) continue
            batch.matrices = Float32Array.from(next)
            batch.weatherBuffer = Float32Array.from(weatherData)
            batch.groundBuffer = Float32Array.from(groundData)
            batch.count = weatherData.length / 3
            mesh.thinInstanceSetBuffer('matrix', batch.matrices, 16, true)
            mesh.thinInstanceSetBuffer('campWeather', batch.weatherBuffer, 3, true)
            mesh.thinInstanceSetBuffer('campGround', batch.groundBuffer, 4, true)
        }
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
