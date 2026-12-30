import { Vector2, Vector3 } from '@babylonjs/core'
import type { Texture } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { bedrockFragmentShader, terrainFringeShader, terrainNoiseShader } from '@/babylon/world/terrainSurfaceShader'
import { LOCAL_TRANSITION_NOISE_PERIOD, NOISE_QUARTER_PERIOD, terrainTransitionNoiseShader } from '@/babylon/world/terrainTransitionNoiseShader'
import { TERRAIN_SLOPE_SNOW_FLAG } from './terrainPreviewBatch'
import { POND_DISTANCE_RANGE } from '@/babylon/world/terrainWaterMaterial'
import type { createTerrainPreviewWater } from './terrainPreviewWater'
import { hasTerrainTransition, SNOWMELT_DRY_DISTANCE } from '@/babylon/world/terrainTransitionField'

const PATCH_SIZE = 3
const BOUNDARY_AMPLITUDE = 2
const BOUNDARY_FREQUENCY = 0.32
export const TERRAIN_TRANSITION_REACH = 4
export const POND_BANK_FLAG = 32
export const TERRAIN_JUNCTION_BASE_SHIFT = 4
// Fade snow at the shoulders of a two-level ramp, using its interpolated geometric normal.
const slopeSnowCoverage = 'smoothstep(0.53, 0.69, geometricNormalW.y)'

export function terrainBoundaryOffset(z: number) {
    return BOUNDARY_AMPLITUDE * Math.sin(z * BOUNDARY_FREQUENCY)
}

export function createTerrainTransitionMaterial(
    name: string,
    grass: PBRCustomMaterial,
    dirt: PBRCustomMaterial,
    grassOrigin: readonly number[],
    dirtOrigin: readonly number[],
    boundary: Vector3,
    wallDirt?: PBRCustomMaterial,
    rockSubstrate = false,
    pondBank?: Pick<ReturnType<typeof createTerrainPreviewWater>, 'field' | 'bounds'> & {coverOnBank: boolean},
    soilRockWalls = false,
    snowWallRock?: PBRCustomMaterial,
    snowCover = false,
    grassCover = false,
    lowDetail = false,
    simplifiedWallFringe = lowDetail,
) {
    const material = new PBRCustomMaterial(name, grass.getScene())
    material.metallic = grass.metallic
    material.roughness = grass.roughness
    material.twoSidedLighting = grass.twoSidedLighting
    material.directIntensity = grass.directIntensity
    material.environmentIntensity = grass.environmentIntensity
    material.usePhysicalLightFalloff = grass.usePhysicalLightFalloff
    const addSurface = (name: string, surface: PBRCustomMaterial, origin?: readonly number[]) => {
        const color = surface.albedoTexture as Texture
        const normal = surface.bumpTexture!
        material.AddUniform(name + 'Color', 'sampler2D', color)
        material.AddUniform(name + 'Normal', 'sampler2D', normal)
        if (origin) material.AddUniform(name + 'Origin', 'vec2', new Vector2(
            origin[0] * color.uScale, 1 - (origin[1] + PATCH_SIZE) * color.vScale,
        ))
        material.AddUniform(name + 'Scale', 'float', color.uScale)
        material.AddUniform(name + 'Strength', 'float', normal.level)
    }
    addSurface('grass', grass, grassOrigin)
    addSurface('dirt', dirt, dirtOrigin)
    // In the snow/grass pair, the horizontal substrate supplies the grass on muddy walls.
    if (wallDirt) addSurface('wallDirt', wallDirt)
    if (snowWallRock) addSurface('snowWallRock', snowWallRock)
    const ledges = snowCover && (rockSubstrate || !!snowWallRock)
    // X is the map center, Y is the demo boundary direction, Z enables map-derived distances.
    material.AddUniform('transitionBoundary', 'vec3', boundary)
    if (pondBank) {
        material.AddUniform('pondBankDistance', 'sampler2D', pondBank.field)
        material.AddUniform('pondBankBounds', 'vec4', pondBank.bounds)
    }

    material.AddAttribute('uvc')
    material.AddAttribute('terrainSurface')
    material.AddAttribute('terrainWallContact')
    material.AddAttribute('terrainBoundaryCorners')
    material.AddAttribute('terrainFootBoundaryCorners')
    material.Vertex_Definitions(`
        attribute vec2 uvc;
        attribute vec4 terrainSurface;
        attribute vec4 terrainWallContact;
        attribute vec4 terrainBoundaryCorners;
        attribute vec4 terrainFootBoundaryCorners;
        varying vec4 vTerrainBoundaryCorners;
        varying vec4 vTerrainFootBoundaryCorners;
        varying vec4 vTerrainTile;
        varying vec2 vSurfacePatchUV;
        varying vec2 vPlacedSurfaceUV;
        varying vec4 vPlacedSurface;
        varying vec4 vWallContact;
    `)
    material.Vertex_After_WorldPosComputed(`
        vec2 tileCenter = (world * vec4(terrainSurface.x, 0.0, terrainSurface.y, 1.0)).xz;
        vec2 tileUV = worldPos.xz - tileCenter + 0.5;
        // Wrap the tile center before interpolating its local offset. All interpolated values stay small.
        vec2 noiseTile = mod(tileCenter + ${NOISE_QUARTER_PERIOD}.0, ${LOCAL_TRANSITION_NOISE_PERIOD}.0);
        vTerrainTile = vec4(tileUV, noiseTile + tileUV - 0.5);
        vTerrainBoundaryCorners = terrainBoundaryCorners;
        vTerrainFootBoundaryCorners = terrainFootBoundaryCorners;
        vSurfacePatchUV = mod(floor(tileCenter + 0.5), ${PATCH_SIZE.toFixed(1)}) + tileUV;
        vPlacedSurfaceUV = terrainAtlasUV(positionUpdated);
        vec2 axis = (world * vec4(cos(terrainSurface.z), 0.0, sin(terrainSurface.z), 0.0)).xz;
        float corners = floor(terrainSurface.w * 0.5);
        vec4 open = mod(floor(corners / vec4(1.0, 2.0, 4.0, 8.0)), 2.0);
        vec2 withinTile = clamp(tileUV, 0.0, 1.0);
        float islandSupport = mix(mix(open.x, open.y, withinTile.x), mix(open.z, open.w, withinTile.x), withinTile.y);
        vPlacedSurface = vec4(axis, mod(terrainSurface.w, 2.0)${pondBank ? ` + 2.0 * mod(floor(terrainSurface.w / ${POND_BANK_FLAG}.0), 2.0)` : ''}
            ${snowCover ? `+ 4.0 * floor(terrainSurface.w / ${TERRAIN_SLOPE_SNOW_FLAG}.0)` : ''}, islandSupport);
        vWallContact = terrainWallContact;
        ${rockSubstrate || snowWallRock ? `// Sloping wall contacts or the two sides of a ledge, encoded in the free atlas UV pair.
        if (uvc.y < -1.5) {
            vec2 heights = world[1].y * (vPlacedSurfaceUV - uvc) + world[3].y;
            if (uvc.y < -2.5) {
                vPlacedSurfaceUV = heights;
                vPlacedSurface.w = 1.0;
            } else vWallContact.xy = heights;
        }` : ''}
    `)
    material.Fragment_Definitions(`
        ${lowDetail ? '#define TERRAIN_LOW_DETAIL_TRANSITIONS' : ''}
        ${simplifiedWallFringe ? '#define TERRAIN_SIMPLIFIED_WALL_FRINGE' : ''}
        varying vec2 vSurfacePatchUV;
        varying vec2 vPlacedSurfaceUV;
        varying vec4 vPlacedSurface;
        varying vec4 vWallContact;
        varying vec4 vTerrainBoundaryCorners;
        varying vec4 vTerrainFootBoundaryCorners;
        varying vec4 vTerrainTile;

        ${terrainNoiseShader}
        ${rockSubstrate || snowWallRock ? bedrockFragmentShader : ''}

        const float islandSpacing = 1.28;

        float transitionIsland(float section, float z, float inward, float grain, bool dirtIsland) {
            float seedSection = section + (dirtIsland ? 37.0 : 0.0);
            float seed = terrainHash(vec2(seedSection, 17.0));
            float depth = terrainHash(vec2(seedSection, 29.0));
            float centerZ = (section + terrainHash(vec2(seedSection, 43.0))) * islandSpacing;
            float along = z - centerZ;
            float across = mix(0.83, 1.97, depth) - inward;
            if (dirtIsland) {
                float size = terrainHash(vec2(seedSection, 61.0));
                float shape = terrainHash(vec2(seedSection, 73.0));
                float radius = mix(0.16, 0.43, size);
                vec2 local = vec2(across + along * (shape - 0.5), along);
                float core = length(local * vec2(mix(0.80, 1.24, shape), 1.16)) - radius;
                vec2 offset = vec2((depth - 0.5) * 1.8, shape < 0.5 ? -0.55 : 0.55) * radius;
                float lobe = length((local - offset) * vec2(1.08, 1.48)) - radius * mix(0.40, 0.70, shape);
                // Round the join between the overlapping shapes while retaining a soft material edge.
                float join = max(0.12 - abs(core - lobe), 0.0) / 0.12;
                float contour = min(core, lobe) - 0.03 * join * join - grain * 0.35;
                float coverage = 1.0 - smoothstep(-radius * 0.62, 0.11, contour);
                return coverage * mix(0.68, 1.0, depth) * step(0.43, seed);
            }
            float distanceFromCenter = length(vec2(across + along * (seed - 0.5), along * mix(0.83, 1.22, seed)));
            float radius = mix(0.17, 0.29, seed);
            float edge = 1.0 - smoothstep(radius * 0.24, radius + 0.11, distanceFromCenter - grain * 0.22);
            return edge * mix(0.68, 1.0, depth) * step(0.19, seed);
        }

        ${terrainTransitionNoiseShader}

        TransitionNoise pairTransitionNoise(vec2 p) {
            return sampleTransitionNoise(p, ${grassCover ? 'transitionBoundary.z > 0.5' : 'false'});
        }

        float transitionGrassWeight(vec2 p, TransitionNoise noise, float grassIslandSupport, bool bank,
            out float coverDistance, float localDistance) {
            float line = ${BOUNDARY_AMPLITUDE.toFixed(1)} * sin(p.y * ${BOUNDARY_FREQUENCY});
            float towardGrass = (p.x - line) * transitionBoundary.y;
            if (transitionBoundary.z > 0.5) {
                towardGrass = localDistance;
            }
            ${pondBank ? `if (bank) {
                vec2 bankUV = (p + vec2(transitionBoundary.x, 0.0) - pondBankBounds.xy) / pondBankBounds.zw;
                float bankDistance = (texture2D(pondBankDistance, bankUV).g - 0.5) * ${POND_DISTANCE_RANGE * 2}.0;
                // Fit the shared blend within the one-tile bank so the water still meets bare soil.
                towardGrass = bankDistance * ${pondBank.coverOnBank ? '2.35' : '-2.35'};
            }` : ''}
            float shape = noise.shape;
            float grain = noise.grain;
            float halfWidth = noise.halfWidth;
            coverDistance = towardGrass + ${rockSubstrate ? 'shape * 0.64 + grain * 0.78' : 'shape + grain'};
            ${snowCover || grassCover ? `if (transitionBoundary.z > 0.5) {
                // Fade contour noise before the last tiles of the local blend.
                coverDistance = localTerrainCoverDistance(towardGrass, noise, true, ${grassCover && rockSubstrate});
                return smoothstep(-halfWidth, halfWidth, coverDistance);
            }` : ''}
            float grass = smoothstep(-halfWidth, halfWidth, coverDistance);
            ${rockSubstrate ? 'return grass;' : `
            if (bank) return grass;
            // The continuous boundary and dirt islands are independent of the height-step mask.
            bool dirtIsland = towardGrass > 0.0;
            if (!dirtIsland && grassIslandSupport <= 0.0) return grass;

            // Evaluate the nearest neighboring section so islands can cross section edges.
            float sectionPosition = p.y / islandSpacing;
            float section = floor(sectionPosition);
            float neighbor = section + (fract(sectionPosition) < 0.5 ? -1.0 : 1.0);
            // Islands stay on their own side, so each pixel only needs one set of candidates.
            float inward = abs(towardGrass);
            float islands = max(
                transitionIsland(section, p.y, inward, grain, dirtIsland),
                transitionIsland(neighbor, p.y, inward, grain, dirtIsland)
            );
            return dirtIsland ? min(grass, 1.0 - islands) : max(grass, islands * grassIslandSupport);`}
        }

        ${terrainFringeShader}

        const float topFringeDepth = 0.62;

        vec2 wallFringeSample(vec2 fringe, vec2 fromEdge) {
            return vec2(max(fringe.x, fringe.y), fringe.x >= fringe.y ? fromEdge.x : -fromEdge.y);
        }

        vec4 wallGrassFringe(vec3 position, vec2 terrainXZ${wallDirt ? ', out vec2 snowFringe' : ''}${ledges ? ', float shelf' : ''}) {
            ${wallDirt ? 'snowFringe = vec2(0.0);' : ''}
            vec2 fromEdge = max(vec2(vWallContact.x - position.y, position.y - vWallContact.y), vec2(0.0));
            // Keep the grass connected at the lip while shortening how far it hangs down.
            float topDistance = fromEdge.x / topFringeDepth;
            bool byTop = vWallContact.z > 0.5 && topDistance < 0.70;
            bool byBottom = vWallContact.w > 0.5 && fromEdge.y < 0.58;
            if (!byTop && !byBottom${ledges ? ' && shelf <= 0.0' : ''}) return vec4(0.0);
            // These are per-instance integers carried through interpolated varyings.
            vec2 modes = floor(vWallContact.zw + 0.5);
            vec2 mixedContact = step(1.5, modes) * (1.0 - step(2.5, modes));
            // The upper and lower terraces have independent snow boundaries.
            bool mixed = (byTop && mixedContact.x > 0.0) || (byBottom && mixedContact.y > 0.0);
            bool localTop = ${ledges ? '(byTop || shelf > 0.0)' : 'byTop'} && (modes.x == 4.0 || modes.x == 6.0);
            bool localBottom = ${ledges ? '(byBottom || shelf > 0.0)' : 'byBottom'} && (modes.y == 4.0 || modes.y == 6.0);
            float horizontalCover = 0.0;
            vec2 localCover = vec2(1.0);
            if (mixed || localTop || localBottom) {
                TransitionNoise noise = pairTransitionNoise(terrainXZ);
                float coverDistance;
                if (mixed) horizontalCover = transitionGrassWeight(terrainXZ, noise, 0.0, false, coverDistance, 0.0);
                if (localTop) {
                    localCover.x = transitionGrassWeight(terrainXZ, noise, 0.0, false, coverDistance,
                        boundaryDistance(vTerrainBoundaryCorners, vTerrainTile.xy));
                }
                if (localBottom) {
                    localCover.y = transitionGrassWeight(terrainXZ, noise, 0.0, false, coverDistance,
                        boundaryDistance(vTerrainFootBoundaryCorners, vTerrainTile.xy - vPlacedSurface.xy));
                }
            }
            vec2 localContact = step(3.5, modes) * (1.0 - step(6.5, modes));
            vec2 coverAtContact = step(0.5, modes) * (1.0 - step(1.5, modes)) + mixedContact * horizontalCover;
            coverAtContact += localContact * localCover;
            vec2 fringe = vec2(
                byTop ? terrainFringeCoverage(terrainXZ, topDistance, vWallContact.x, ${snowCover ? '0.23' : '0.09'},
                    ${rockSubstrate ? '0.34' : snowWallRock ? '(transitionBoundary.z > 0.5 ? 0.34 : 0.50)' : '0.50'}) : 0.0,
                byBottom ? terrainFringeCoverage(terrainXZ + vec2(3.31, 2.17), fromEdge.y, vWallContact.y, 0.09,
                    ${ledges ? '0.42' : rockSubstrate ? '0.26' : '0.38'}) : 0.0
            );
            fringe = mix(fringe, vec2(1.0), localContact * (1.0 - smoothstep(vec2(0.0), vec2(0.13), fromEdge)));
            ${wallDirt ? `vec2 grassAtContact = step(2.5, modes) * (1.0 - localContact)
                + mixedContact * (1.0 - horizontalCover) + (1.0 - step(5.5, modes)) * localContact * (1.0 - localCover);
            snowFringe = wallFringeSample(fringe * coverAtContact, fromEdge);` : 'vec2 grassAtContact = coverAtContact;'}
            vec2 contactCover = ${wallDirt ? 'grassAtContact + coverAtContact' : 'coverAtContact'};
            vec2 sampleAtEdge = wallFringeSample(fringe * grassAtContact, fromEdge);
            ${ledges ? `sampleAtEdge.x = max(sampleAtEdge.x, shelf * max(contactCover.x, contactCover.y));` : ''}
            return vec4(sampleAtEdge, byTop ? contactCover.x : 0.0, byBottom ? contactCover.y : 0.0);
        }

        vec2 wallFringeUV(vec2 tilePatch, vec2 normalXZ, float offset) {
            vec2 uv = tilePatch + normalXZ * offset;
            // Mirror at the borders of the atlas patch so steep fringes retain texture detail.
            uv = ${PATCH_SIZE.toFixed(1)} - abs(mod(uv, ${(2 * PATCH_SIZE).toFixed(1)}) - ${PATCH_SIZE.toFixed(1)});
            return clamp(uv, 0.004, ${(PATCH_SIZE - .004).toFixed(3)});
        }

        vec3 wallBumpNormal(vec3 normal, vec3 position, vec2 uv, vec3 bump) {
            vec3 dpX = dFdx(position), dpY = dFdy(position);
            vec2 duvX = dFdx(uv), duvY = dFdy(uv);
            vec3 dpYperp = cross(dpY, normal), dpXperp = cross(normal, dpX);
            vec3 tangent = dpYperp * duvX.x + dpXperp * duvY.x;
            vec3 bitangent = dpYperp * duvX.y + dpXperp * duvY.y;
            float scale = inversesqrt(max(max(dot(tangent, tangent), dot(bitangent, bitangent)), 1e-12));
            return normalize(normal * bump.z + (tangent * bump.x + bitangent * bump.y) * scale);
        }
    `)
    material.Fragment_Before_Lights(`
        // Mirror the periodic coordinate so both sides of each fold sample the same noise at the join.
        vec2 noisePhase = vTerrainTile.zw;
        vec2 terrainXZ = transitionBoundary.z > 0.5
            ? min(abs(noisePhase), abs(${LOCAL_TRANSITION_NOISE_PERIOD}.0 - noisePhase)) - ${NOISE_QUARTER_PERIOD}.0
            : vPositionW.xz + vec2(0.0, transitionBoundary.x);
        bool wall = ${snowWallRock ? 'true' : 'max(vWallContact.z, vWallContact.w) > 0.5'};
        // Recover the integer flags before decoding. Interpolation can put an encoded 2 just below 2.
        ${pondBank || snowCover ? 'float surfacePlacement = floor(vPlacedSurface.z + 0.5);' : ''}
        float placedGrass = ${pondBank || snowCover ? 'mod(surfacePlacement, 2.0)' : 'vPlacedSurface.z'};
        vec2 grassUV = mix(grassOrigin + vSurfacePatchUV * grassScale, vPlacedSurfaceUV * grassScale, placedGrass);
        vec2 dirtUV = ${rockSubstrate ? 'wall ? bedrockWall(vPositionW, step(.5, abs(vPlacedSurface.y))) : bedrockRoof(vPositionW)'
            : 'mix(vPlacedSurfaceUV * dirtScale, dirtOrigin + vSurfacePatchUV * dirtScale, placedGrass)'};
        float grassWeight;
        float coverDistance;
        vec2 grassAtEdges = vec2(0.0);
        float grassEdgeDistance = 0.0;
        ${snowWallRock ? `float wallRockWeight = 0.0;
        float mudFootLighting = 0.0;
        vec2 snowWallRockUV = bedrockWall(vPositionW, step(.5, abs(vPlacedSurface.y)));` : ''}
        ${wallDirt ? 'vec2 snowFringe = vec2(0.0);' : ''}
        if (wall) {
            ${soilRockWalls ? `grassWeight = transitionGrassWeight(terrainXZ, pairTransitionNoise(terrainXZ), 0.0, false, coverDistance, 0.0);
            // Sample the original wall tile on its own side, projecting only the second material onto it.
            vec2 alongWall = vec2(-geometricNormalW.z, geometricNormalW.x);
            vec2 wallPatch = wallFringeUV(vec2(dot(vPositionW.xz, alongWall), vPositionW.y + 0.5), vec2(0.0), 0.0);
            grassUV = mix(grassOrigin + wallPatch * grassScale, vPlacedSurfaceUV * grassScale, placedGrass);` : `
            ${ledges ? `float shelf = 0.0;
            if (vPlacedSurface.w > .5 || geometricNormalW.y > .18) {
                vec2 patchPos = terrainXZ + vPositionW.y * vec2(.37, -.42);
                float flecks = terrainNoise(patchPos * 6.7);
                ${lowDetail ? '' : 'flecks += .46 * (terrainNoise(patchPos * 23.0) - .5);'}
                float catchment = smoothstep(.24, .93, geometricNormalW.y);
                if (vPlacedSurface.w > .5) {
                    float distanceToShelf = max(vPlacedSurfaceUV.x - vPositionW.y, vPositionW.y - vPlacedSurfaceUV.y);
                    float dust = 1.0 - smoothstep(-.05, .07 + .13 * flecks, distanceToShelf);
                    catchment = dust * (.36 + .64 * catchment);
                }
                shelf = catchment * smoothstep(.15, .84, flecks) * .78;
            }` : ''}
            vec4 fringe = wallGrassFringe(vPositionW, terrainXZ${wallDirt ? ', snowFringe' : ''}${ledges ? ', shelf' : ''});
            grassWeight = fringe.x;
            grassAtEdges = fringe.zw;
            grassEdgeDistance = fringe.y >= 0.0 ? fringe.y / topFringeDepth : -fringe.y;
            vec2 grassPatch = wallFringeUV(vSurfacePatchUV, geometricNormalW.xz, fringe.y);
            grassUV = ${wallDirt ? 'dirtOrigin' : 'grassOrigin'}
                + grassPatch * ${wallDirt ? 'dirtScale' : 'grassScale'};
            ${snowWallRock ? `if (transitionBoundary.z > 0.5) {
                float aboveFoot = max(0.0, vPositionW.y - vWallContact.y);
                float mud = terrainFringeCoverage(terrainXZ + vec2(3.31, 2.17), aboveFoot, vWallContact.y, 0.09, 0.39);
                mud = mix(mud, 1.0, 1.0 - smoothstep(0.0, 0.13, aboveFoot));
                wallRockWeight = 1.0 - mud * (1.0 - grassAtEdges.y);
                mudFootLighting = (1.0 - wallRockWeight) * (1.0 - smoothstep(0.02, 0.23, aboveFoot));
                dirtUV = dirtOrigin + wallFringeUV(vSurfacePatchUV, geometricNormalW.xz, -aboveFoot) * dirtScale;
            } else {
                wallRockWeight = transitionGrassWeight(terrainXZ, pairTransitionNoise(terrainXZ), 0.0, false, coverDistance, 0.0);
                vec2 alongWall = vec2(-geometricNormalW.z, geometricNormalW.x);
                vec2 wallPatch = wallFringeUV(vec2(dot(vPositionW.xz, alongWall), vPositionW.y + 0.5), vec2(0.0), 0.0);
                // The placed bit identifies which of the two substrates owns the wall UV.
                dirtUV = mix(vPlacedSurfaceUV, dirtOrigin / dirtScale + wallPatch, placedGrass) * dirtScale;
            }` : ''}
            ${wallDirt ? 'dirtUV = vPlacedSurfaceUV * wallDirtScale;' : ''}`}
        } ${snowCover ? `else if (surfacePlacement >= 8.0) {
            coverDistance = ${SNOWMELT_DRY_DISTANCE}.0;
            grassWeight = ${slopeSnowCoverage};
        }` : ''} else {
            float grassIslandSupport = smoothstep(0.2, 0.85, vPlacedSurface.w);
            TransitionNoise noise = pairTransitionNoise(terrainXZ);
            ${lowDetail && snowCover ? `// Break up high-contrast snow edges with one additional noise sample on the top face.
            noise.grain = (terrainNoise(terrainXZ * 4.8) - 0.5) * 0.90;` : ''}
            grassWeight = transitionGrassWeight(terrainXZ, noise, grassIslandSupport,
                ${pondBank ? 'mod(surfacePlacement, 4.0) > 1.5' : 'false'}, coverDistance, boundaryDistance(vTerrainBoundaryCorners, vTerrainTile.xy));
            ${snowCover ? `if (surfacePlacement >= 4.0) grassWeight *= ${slopeSnowCoverage};` : ''}
        }
        ${wallDirt ? 'float snowWeight = min(snowFringe.x, 1.0 - grassWeight);' : ''}
        vec2 dirtCoverage = 1.0 - max(vec2(grassWeight${wallDirt ? ' + snowWeight' : ''}), grassAtEdges);
        vec3 grassSample;
        vec3 dirtSample;
        vec3 grassBump;
        vec3 dirtBump;
        float grassRelief = grassStrength;
        float dirtRelief = dirtStrength;
        ${wallDirt ? `if (wall) {
            grassSample = texture2D(dirtColor, grassUV).rgb;
            dirtSample = texture2D(wallDirtColor, dirtUV).rgb;
            grassBump = texture2D(dirtNormal, grassUV).xyz;
            dirtBump = texture2D(wallDirtNormal, dirtUV).xyz;
            grassRelief = dirtStrength;
            dirtRelief = wallDirtStrength;
        } else` : ''} {
            grassSample = texture2D(grassColor, grassUV).rgb;
            dirtSample = texture2D(dirtColor, dirtUV).rgb;
            grassBump = texture2D(grassNormal, grassUV).xyz;
            dirtBump = ${rockSubstrate ? 'bedrockBlend(texture2D(dirtNormal, dirtUV), 1.0 - grassWeight, dirtSample)'
                : 'texture2D(dirtNormal, dirtUV).xyz'};
        }
        vec3 substrateAlbedo = toLinearSpace(dirtSample);
        ${snowWallRock ? `vec3 rockSample = texture2D(snowWallRockColor, snowWallRockUV).rgb;
        vec3 rockBump = bedrockBlend(texture2D(snowWallRockNormal, snowWallRockUV),
            wallRockWeight * (1.0 - grassWeight), rockSample) * 2.0 - 1.0;
        substrateAlbedo = mix(substrateAlbedo, toLinearSpace(rockSample), wallRockWeight);` : ''}
        ${rockSubstrate || snowWallRock ? `if (wall && transitionBoundary.z > .5) {
            float relief = dot(vTerrainTile.xy - .5, vPlacedSurface.xy) - .5;
            float cavity = 1.0 - smoothstep(.0, .35, relief);
            substrateAlbedo *= 1.0 - .38 * cavity * ${snowWallRock ? 'wallRockWeight' : '1.0'};
        }` : ''}
        ${wallDirt ? `if (!wall) {
            // Carry the tint onto uncovered grass, and use coverage to catch isolated snow patches.
            float grassward = -coverDistance;
            float edgeTint = smoothstep(-0.25, 0.20, grassward) * (1.0 - smoothstep(0.32, 1.12, grassward));
            float patchTint = smoothstep(0.005, 0.15, grassWeight) * (1.0 - smoothstep(0.38, 0.82, grassWeight));
            substrateAlbedo *= mix(vec3(1.0), vec3(1.62, 1.21, 0.43), max(edgeTint, patchTint));
        }` : ''}
        surfaceAlbedo = mix(substrateAlbedo, toLinearSpace(grassSample), grassWeight);
        grassBump = grassBump * 2.0 - 1.0;
        dirtBump = dirtBump * 2.0 - 1.0;
        vec2 axis = wall && transitionBoundary.z > 0.5 ? vec2(1.0, 0.0) : vPlacedSurface.xy;
        mat2 placedRotation = mat2(axis, vec2(-axis.y, axis.x));
        grassBump.xy = mix(grassBump.xy, placedRotation * grassBump.xy, placedGrass);
        ${rockSubstrate ? 'if (!wall) dirtBump.xy = dirtBump.xy * bedrockGrain;'
            : 'dirtBump.xy = mix(placedRotation * dirtBump.xy, dirtBump.xy, placedGrass);'}
        grassBump = normalize(vec3(grassBump.xy * grassRelief, grassBump.z));
        dirtBump = normalize(vec3(dirtBump.xy * dirtRelief, dirtBump.z));
        ${snowWallRock ? `rockBump = normalize(vec3(rockBump.xy * snowWallRockStrength, rockBump.z));
        dirtBump = mix(dirtBump, rockBump, wallRockWeight);` : ''}
        vec3 blendedBump = mix(dirtBump, grassBump, grassWeight);
        if (wall) {
            ${wallDirt ? `vec3 snowBump = vec3(0.0, 0.0, 1.0);
            if (snowWeight > 0.0) {
                vec2 snowUV = grassOrigin + wallFringeUV(vSurfacePatchUV, geometricNormalW.xz, snowFringe.y) * grassScale;
                vec3 snowColor = toLinearSpace(texture2D(grassColor, snowUV).rgb);
                surfaceAlbedo += (snowColor - substrateAlbedo) * snowWeight;
                snowBump = texture2D(grassNormal, snowUV).xyz * 2.0 - 1.0;
                snowBump = normalize(vec3(snowBump.xy * grassStrength, snowBump.z));
                blendedBump += (snowBump - dirtBump) * snowWeight;
            }` : ''}
            vec2 uv = ${rockSubstrate ? 'dirtUV' : snowWallRock ? 'snowWallRockUV' : 'vPlacedSurfaceUV'} * (gl_FrontFacing ? 1.0 : -1.0);
            vec3 wallNormal = wallBumpNormal(geometricNormalW, vPositionW, uv, blendedBump);
            ${soilRockWalls ? 'normalW = wallNormal;' : `
            // Grass near each contact catches light like the terrace it grows from.
            vec3 terraceNormal = vec3(-grassBump.x, grassBump.z, -grassBump.y);
            float wrapLighting = 0.84 * grassWeight * (1.0 - smoothstep(0.025, 0.26, grassEdgeDistance));
            ${snowWallRock ? `vec3 mudNormal = vec3(-dirtBump.x, dirtBump.z, -dirtBump.y);
            wallNormal = normalize(mix(wallNormal, mudNormal, mudFootLighting * (1.0 - grassWeight)));` : ''}
            ${wallDirt ? `float snowDistance = snowFringe.y >= 0.0 ? snowFringe.y / topFringeDepth : -snowFringe.y;
            float snowWrap = 0.84 * snowWeight * (1.0 - smoothstep(0.025, 0.26, snowDistance));
            vec3 snowTerraceNormal = vec3(-snowBump.x, snowBump.z, -snowBump.y);
            normalW = normalize(wallNormal * (1.0 - wrapLighting - snowWrap)
                + terraceNormal * wrapLighting + snowTerraceNormal * snowWrap);` : 'normalW = normalize(mix(wallNormal, terraceNormal, wrapLighting));'}`}
        } else {
            // Project the planar UV axes onto the roof, including its sloped bevels.
            vec3 roofNormal = ${rockSubstrate ? 'bedrockFacet(vPositionW, geometricNormalW, 1.0 - grassWeight)' : 'geometricNormalW'};
            vec3 tangentX = vec3(1.0, 0.0, 0.0) - roofNormal * roofNormal.x;
            vec3 tangentZ = vec3(0.0, 0.0, 1.0) - roofNormal * roofNormal.z;
            float tangentScale = inversesqrt(max(dot(tangentX, tangentX), dot(tangentZ, tangentZ)));
            // Match Babylon's cotangent-frame signs for the horizontal projection.
            normalW = normalize(roofNormal * blendedBump.z
                - (tangentX * blendedBump.x + tangentZ * blendedBump.y) * tangentScale);
        }
    `)
    return material
}

export type TerrainJunctionLayer = {
    type: number
    kind: 'grass' | 'snow' | 'soil' | 'mud' | 'rock'
    material: PBRCustomMaterial
    origin: readonly number[]
}

export function createTerrainJunctionMaterial(name: string, layers: readonly TerrainJunctionLayer[], lowDetail: boolean) {
    const [base] = layers
    const source = base.material
    const withSnow = layers.some(layer => layer.kind === 'snow')
    const withRock = layers.some(layer => layer.kind === 'rock')
    const placementRange = TERRAIN_JUNCTION_BASE_SHIFT ** 2
    const material = new PBRCustomMaterial(name, source.getScene())
    material.metallic = source.metallic
    material.roughness = source.roughness
    material.twoSidedLighting = source.twoSidedLighting
    material.directIntensity = source.directIntensity
    material.environmentIntensity = source.environmentIntensity
    material.usePhysicalLightFalloff = source.usePhysicalLightFalloff
    for (const [index, {material: layer, origin}] of layers.entries()) {
        const color = layer.albedoTexture as Texture
        const normal = layer.bumpTexture!
        material.AddUniform(`junctionColor${index}`, 'sampler2D', color)
        material.AddUniform(`junctionNormal${index}`, 'sampler2D', normal)
        material.AddUniform(`junctionAtlas${index}`, 'vec3', new Vector3(
            origin[0] * color.uScale, 1 - (origin[1] + PATCH_SIZE) * color.vScale, color.uScale))
        material.AddUniform(`junctionRelief${index}`, 'float', normal.level)
    }
    material.AddAttribute('uvc')
    material.AddAttribute('terrainSurface')
    material.AddAttribute('terrainBoundaryCorners')
    material.AddAttribute('terrainWallContact')
    material.AddAttribute('terrainFootBoundaryCorners')
    const varyings = `
        varying vec4 vTerrainTile;
        varying vec4 vTerrainFootBoundaryCorners;
        varying vec4 vJunctionFirstBoundary;
        varying vec4 vJunctionSecondBoundary;
        varying vec3 vJunctionPlacement;
        varying vec2 vJunctionUV;
        varying vec2 vJunctionPatch;
    `
    material.Vertex_Definitions(`
        ${varyings}
        attribute vec2 uvc;
        attribute vec4 terrainSurface;
        attribute vec4 terrainBoundaryCorners;
        attribute vec4 terrainWallContact;
        attribute vec4 terrainFootBoundaryCorners;
    `)
    material.Vertex_After_WorldPosComputed(`
        vec2 tileCenter = (world * vec4(terrainSurface.x, 0.0, terrainSurface.y, 1.0)).xz;
        vec2 tileUV = worldPos.xz - tileCenter + 0.5;
        vec2 noiseTile = mod(tileCenter + ${NOISE_QUARTER_PERIOD}.0, ${LOCAL_TRANSITION_NOISE_PERIOD}.0);
        vTerrainTile = vec4(tileUV, noiseTile + tileUV - 0.5);
        vTerrainFootBoundaryCorners = terrainFootBoundaryCorners;
        vJunctionFirstBoundary = terrainBoundaryCorners;
        vJunctionSecondBoundary = terrainWallContact;
        vec2 axis = (world * vec4(cos(terrainSurface.z), 0.0, sin(terrainSurface.z), 0.0)).xz;
        vJunctionPlacement = vec3(axis, mod(terrainSurface.w, ${placementRange}.0)
            ${withSnow ? `+ ${placementRange}.0 * floor(terrainSurface.w / ${TERRAIN_SLOPE_SNOW_FLAG}.0)` : ''});
        vJunctionUV = terrainAtlasUV(positionUpdated);
        vJunctionPatch = mod(floor(tileCenter + 0.5), ${PATCH_SIZE}.0) + tileUV;
    `)
    material.Fragment_Definitions(`
        ${lowDetail ? '#define TERRAIN_LOW_DETAIL_TRANSITIONS' : ''}
        ${varyings}
        ${terrainNoiseShader}
        ${withRock ? bedrockFragmentShader : ''}
        ${terrainTransitionNoiseShader}
    `)
    const coverage = (...kinds: TerrainJunctionLayer['kind'][]) =>
        layers.flatMap(({kind}, index) => kinds.includes(kind) ? [`weights[${index}]`] : []).join(' + ') || '0.0'
    const edgeCode = layers.flatMap((base, baseIndex) => {
        // Boundary attributes follow the two neighbors in canonical surface order.
        const neighbors = layers.filter(layer => layer !== base)
        if (neighbors.some(layer => !hasTerrainTransition(base.type, layer.type) && !hasTerrainTransition(layer.type, base.type))) return []
        const boundaries = neighbors.map((neighbor, index) => {
            const baseIsCover = hasTerrainTransition(base.type, neighbor.type)
            const cover = baseIsCover ? base : neighbor
            const substrate = baseIsCover ? neighbor : base
            const grass = cover.kind === 'grass', snow = cover.kind === 'snow'
            return `
                TransitionNoise noise${index} = sampleTransitionNoise(terrainXZ, ${grass});
                ${lowDetail && snow ? `noise${index}.grain = (terrainNoise(terrainXZ * 4.8) - 0.5) * 0.90;` : ''}
                float edgeDistance${index} = boundaryDistance(${index === 0 ? 'vJunctionFirstBoundary' : 'vJunctionSecondBoundary'}, vTerrainTile.xy);
                float contour${index} = localTerrainCoverDistance(edgeDistance${index}, noise${index},
                    ${grass || snow}, ${substrate.kind === 'rock' && !snow});
                float cover${index} = smoothstep(-noise${index}.halfWidth, noise${index}.halfWidth, contour${index})${snow ? ' * rampSnow' : ''};
                float neighbor${index} = ${baseIsCover ? `1.0 - cover${index}` : `cover${index}`};
            `
        }).join('')
        return [`if (abs(baseIndex - ${baseIndex}.0) < 0.5) {
            ${boundaries}
            ${neighbors[1].kind === 'snow' ? `
            // Snow is the top layer. The soil blend must never dilute the drift.
            vec3 blend = vec3((1.0 - neighbor0) * (1.0 - neighbor1), neighbor0 * (1.0 - neighbor1), neighbor1);` : `
            float overlap = 0.5 * neighbor0 * neighbor1;
            vec3 blend = vec3((1.0 - neighbor0) * (1.0 - neighbor1), neighbor0 - overlap, neighbor1 - overlap);`}
            weights = blend.${['xyz', 'yxz', 'yzx'][baseIndex]};
        }`]
    }).join(' else ')
    material.Fragment_Before_Lights(`
        vec2 noisePhase = vTerrainTile.zw;
        vec2 terrainXZ = min(abs(noisePhase), abs(${LOCAL_TRANSITION_NOISE_PERIOD}.0 - noisePhase)) - ${NOISE_QUARTER_PERIOD}.0;
        const bool wall = false;
        float placement = floor(vJunctionPlacement.z + 0.5);
        ${withSnow ? `float rampSnow = placement >= ${placementRange}.0 ? ${slopeSnowCoverage} : 1.0;` : ''}
        float baseIndex = floor(${withSnow ? `mod(placement, ${placementRange}.0)` : 'placement'} / ${TERRAIN_JUNCTION_BASE_SHIFT}.0);
        float placedLayer = mod(placement, ${TERRAIN_JUNCTION_BASE_SHIFT}.0);
        vec3 weights = vec3(0.0);
        ${edgeCode}
        float junctionSnow = ${coverage('snow')};
        float junctionGrass = ${coverage('grass')};
        float junctionMud = ${coverage('mud')};
        float junctionSoil = ${coverage('mud', 'soil')};
        vec2 axis = vJunctionPlacement.xy;
        mat2 placedRotation = mat2(axis, vec2(-axis.y, axis.x));
        surfaceAlbedo = vec3(0.0);
        vec3 blendedBump = vec3(0.0);
        ${layers.map(({kind}, i) => `{
            float placed = 1.0 - step(0.5, abs(placedLayer - ${i}.0));
            vec3 atlas = junctionAtlas${i};
            vec2 uv = ${kind === 'rock' ? 'bedrockRoof(vPositionW)' : 'mix(atlas.xy + vJunctionPatch * atlas.z, vJunctionUV * atlas.z, placed)'};
            vec3 color = texture2D(junctionColor${i}, uv).rgb;
            vec4 relief = texture2D(junctionNormal${i}, uv);
            vec3 bump = ${kind === 'rock' ? `bedrockBlend(relief, weights[${i}], color)` : 'relief.xyz'} * 2.0 - 1.0;
            surfaceAlbedo += toLinearSpace(color) * weights[${i}];
            bump.xy = ${kind === 'rock' ? 'bump.xy * bedrockGrain' : 'mix(bump.xy, placedRotation * bump.xy, placed)'};
            blendedBump += normalize(vec3(bump.xy * junctionRelief${i}, bump.z)) * weights[${i}];
        }`).join('')}
        vec3 roofNormal = ${withRock ? `bedrockFacet(vPositionW, geometricNormalW, ${coverage('rock')})` : 'geometricNormalW'};
        vec3 tangentX = vec3(1.0, 0.0, 0.0) - roofNormal * roofNormal.x;
        vec3 tangentZ = vec3(0.0, 0.0, 1.0) - roofNormal * roofNormal.z;
        float tangentScale = inversesqrt(max(dot(tangentX, tangentX), dot(tangentZ, tangentZ)));
        normalW = normalize(roofNormal * blendedBump.z - (tangentX * blendedBump.x + tangentZ * blendedBump.y) * tangentScale);
    `)
    return material
}
