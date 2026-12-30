import { RawTexture, Texture, Vector2, Vector4 } from '@babylonjs/core'
import type { Engine, Scene } from '@babylonjs/core'
import type { CustomMaterial, PBRCustomMaterial } from '@babylonjs/materials'
import { muddyDirtPatterns, terrainCoverPatterns } from '../terrainAtlasPlacement'
import { terrainTextureUrls } from '../terrainTextureUrls'
import { isSnowRoof, WATER_BLOCK_TYPE } from '../terrainRoofShape'
import type { RoofTile } from '../terrainRoofShape'
import { createOutdoorRampLookup, SLOPE_DIRECTIONS } from '../terrainSlopeProfiles'
import type { TerrainRampLookup } from '../terrainSlopeProfiles'
import type { TerrainStepField } from '../terrainStepField'
import { terrainSnowmeltShader } from '../terrainSnowmeltShader'
import { terrainTransitionNoiseShader } from '../terrainTransitionNoiseShader'
import { terrainNoiseShader } from '../terrainNoiseShader'
import { isRareTree, type TreeSpecies } from './treeSpecies'

const ATLAS_CELL = 128
const ATLAS_COLUMNS = 4
const ATLAS_WIDTH = ATLAS_COLUMNS * ATLAS_CELL
const ATLAS_HEIGHT = 2 * ATLAS_CELL
const SAMPLES_PER_TILE = 12
const MAX_SAMPLES_PER_AXIS = 768
export const MAX_TREE_GROUND_TEXTURE_HEIGHT = ATLAS_HEIGHT + MAX_SAMPLES_PER_AXIS
export const SNOW_ATLAS_SLOT = 6
const MUD_NORMAL_ATLAS_SLOT = 7
const TREE_SNOW_CLEARANCE_RADIUS_MULTIPLIER = 1.17
const TREE_SNOWMELT_REACH_MULTIPLIER = 1.2
const TREE_SNOW_OUTSIDE_DISTANCE = 1.8
const TREE_SNOW_DISTANCE_RANGE = 6
const SNOW_REGION_STEP = 8
const CACHED_SNOW_STAMPS = 512

type GroundTile = RoofTile & {height: number}
export type TreeSnowRegion = {left: number, top: number, width: number, depth: number}
export type TreeGroundTextureRect = {x: number, y: number, width: number, height: number}
export type TreeSnowFootprint = {
    x: number
    z: number
    height: number
    radius: number
    strength: number
    phase: number
    westDrift: number
    reach: number
    rootSnow: number
    distanceScale?: number
}

export function treeSnowRegion(x: number, z: number, view: {minX: number, minZ: number, maxX: number, maxZ: number}): TreeSnowRegion {
    const half = SNOW_REGION_STEP / 2
    const centerX = Math.round(Math.round(x) / SNOW_REGION_STEP) * SNOW_REGION_STEP
    const centerZ = Math.round(Math.round(z) / SNOW_REGION_STEP) * SNOW_REGION_STEP
    return {left: centerX + view.minX - half - 1.5, top: centerZ + view.minZ - half - 1.5,
        width: view.maxX - view.minX + SNOW_REGION_STEP + 3, depth: view.maxZ - view.minZ + SNOW_REGION_STEP + 3}
}

export function treeSnowFootprintInRegion(foot: TreeSnowFootprint, region: TreeSnowRegion) {
    const {x, z, reach} = foot
    return x + reach >= region.left && x - reach < region.left + region.width
        && z + reach >= region.top && z - reach < region.top + region.depth
}

function wrap(value: number, span: number) {
    return (value % span + span) % span
}

export function newTreeSnowBands(region: TreeSnowRegion, previous: TreeSnowRegion): TreeSnowRegion[] {
    const dx = region.left - previous.left, dz = region.top - previous.top
    const {left, top, width, depth} = region
    if (Math.abs(dx) >= width || Math.abs(dz) >= depth) return [region]
    const bands: TreeSnowRegion[] = []
    if (dx) bands.push({left: dx > 0 ? left + width - dx : left, top, width: Math.abs(dx), depth})
    if (dz) bands.push({left: left + Math.max(0, -dx), top: dz > 0 ? top + depth - dz : top,
        width: width - Math.abs(dx), depth: Math.abs(dz)})
    return bands
}

const snowProfiles = {
    fir: {radius: 4.8, minimum: 1.75, strength: .89, drift: .06, rootSnow: .73},
    spruce: {radius: 3.35, minimum: 1.08, strength: .68, drift: .31, rootSnow: .9},
    evergreen: {radius: 3.0, minimum: 1.02, strength: .65, drift: .36, rootSnow: .93},
    birch: {radius: 2.9, minimum: .82, strength: .57, drift: .4, rootSnow: .95},
    willow: {radius: 2.6, minimum: .88, strength: .54, drift: .32, rootSnow: .95},
    autumn: {radius: 0, minimum: 0, strength: 0, drift: 0, rootSnow: 1},
    twisted: {radius: 0, minimum: 0, strength: 0, drift: 0, rootSnow: 1},
}

export function createTreeSnowFootprint(species: TreeSpecies, x: number, z: number, height: number, rootRadius: number,
    sizeVariation: number, strengthVariation: number, phase: number): TreeSnowFootprint {
    const profile = snowProfiles[isRareTree(species) ? 'birch' : species]
    const baseRadius = Math.min(3.2, Math.max(profile.minimum, rootRadius * profile.radius) * (.88 + .34 * sizeVariation))
    const radius = baseRadius * TREE_SNOW_CLEARANCE_RADIUS_MULTIPLIER
    const westDrift = profile.drift
        + (profile.drift > .1 ? 1.05 * smoothDrift(sizeVariation) : 0)
    return {x, z, height, radius, strength: profile.strength * (.98 + .14 * strengthVariation), phase, westDrift,
        reach: Math.max(rootRadius * 3.8, radius ? radius * 1.18 + TREE_SNOW_OUTSIDE_DISTANCE : 0), rootSnow: profile.rootSnow}
}

export function createShrubSnowFootprint(x: number, z: number, width: number, sizeVariation: number, phase: number): TreeSnowFootprint {
    const radius = width * 1.2 * (.43 + .14 * sizeVariation)
    // The same shader transition should be narrower around a small shrub than under a tree.
    const distanceScale = width === 1 ? 2.5 : 1.6
    return {x, z, height: 0, radius, strength: 1, phase, westDrift: .05,
        reach: radius * 1.18 + TREE_SNOW_OUTSIDE_DISTANCE / distanceScale, rootSnow: 0, distanceScale}
}

function smoothDrift(variation: number) {
    const drift = Math.max(0, (variation - .55) / .45)
    return drift * drift
}

// The atlas slots follow the five outdoor land types, then snow. Paths have their own surface.
export function treeGroundType(tile: GroundTile) {
    return tile.type >= 1 && tile.type <= 5 && !tile.stonePath && !tile.beigeStonePath ? tile.type : 0
}

export function hasSnowNearTree(map: GroundTile[][], foot: TreeSnowFootprint, snowAtBase: boolean,
    snowCoverMask?: ReadonlySet<number>, followSlopes = false) {
    if (snowAtBase) return true
    if (!foot.strength) return false
    const reach = foot.radius * 1.18 + TREE_SNOW_OUTSIDE_DISTANCE / (foot.distanceScale ?? 1)
    const reachSquared = reach ** 2
    for (let x = Math.ceil(foot.x - reach - .5); x <= foot.x + reach + .5; x++) {
        const row = map[x]
        if (!row) continue
        const dx = Math.max(0, Math.abs(x - foot.x) - .5) ** 2
        for (let z = Math.ceil(foot.z - reach - .5); z <= foot.z + reach + .5; z++) {
            if (x === foot.x && z === foot.z) continue
            const distance = dx + Math.max(0, Math.abs(z - foot.z) - .5) ** 2
            if (distance > reachSquared) continue
            const tile = row[z]
            if (tile && (followSlopes || Math.abs(tile.height - foot.height) <= .05) && treeGroundType(tile) && isSnowRoof(tile)
                && !snowCoverMask?.has(x * map.length + z)) return true
        }
    }
    return false
}

export function treeSnowDistance(dx: number, dz: number, foot: TreeSnowFootprint) {
    if (!foot.strength) return TREE_SNOW_OUTSIDE_DISTANCE
    return snowStampShape(foot)(dx, dz)
}

function snowStampShape(foot: TreeSnowFootprint) {
    // Compress the western edge towards the stem on trees with a more open crown.
    const westScale = 1 + foot.westDrift * 1.9
    const phase = foot.phase * Math.PI * 2
    const cos3 = Math.cos(3 * phase), sin3 = Math.sin(3 * phase)
    // Let the smaller gaps move independently of the broad ones between crowns.
    const phase5 = foot.rootSnow ? 2 * phase : 5 * phase
    const cos5 = Math.cos(phase5), sin5 = Math.sin(phase5)
    const windX = Math.cos(phase), windZ = Math.sin(phase)
    const radius = foot.radius * (.78 + .22 * foot.strength)
    return (dx: number, dz: number) => {
        const x = dx < 0 ? dx * westScale : dx
        const lengthSquared = x * x + dz * dz
        const length = Math.sqrt(lengthSquared)
        const c = length ? x / length : 1, s = length ? dz / length : 0
        const c2 = c * c, s2 = s * s
        // Multiple-angle identities avoid evaluating trig functions at every texel.
        const lobe3 = c * (4 * c2 - 3) * cos3 - s * (3 - 4 * s2) * sin3
        const lobe5 = s * (5 - s2 * (20 - 16 * s2)) * cos5 + c * (5 - c2 * (20 - 16 * c2)) * sin5
        const distance = Math.sqrt(lengthSquared + dz * dz * (1.08 ** 2 - 1))
        const edge = .12 * lobe3 + .06 * lobe5
        if (!foot.rootSnow) return distance - radius * (1 + edge) // Shrubs
        // Snow pushes farther in from one side. Fade the angular offset to zero
        // at the stem and keep the terrain noise band proportional to the smaller clearing.
        const wind = Math.max(0, c * windX + s * windZ)
        const inset = wind * wind * (.28 - .12 * lobe5)
        return (distance - radius - Math.min(length, radius) * (edge - inset)) * 1.32
    }
}

// A tree's distance field depends on its seed and scale, not on the current view or snow-covered tiles.
type SnowStamp = {samples: number, width: number, values: Uint8Array, connected?: Uint8Array, terrainRevision?: number}
type SnowStampBounds = {left: number, top: number, width: number}
function getSnowStamp(stamps: Map<TreeSnowFootprint, SnowStamp>, foot: TreeSnowFootprint, samples: number, radiusInTiles: number): SnowStamp | undefined {
    if (!foot.strength) return undefined
    const cached = stamps.get(foot)
    if (cached?.samples === samples) return cached
    const width = (radiusInTiles * 2 + 1) * samples
    const values = new Uint8Array(width * width)
    const offsetX = radiusInTiles + .5 + foot.x - Math.round(foot.x)
    const offsetZ = radiusInTiles + .5 + foot.z - Math.round(foot.z)
    const scale = foot.distanceScale ?? 1
    const distanceAt = snowStampShape(foot)
    for (let z = 0; z < width; z++) {
        const dz = (z + .5) / samples - offsetZ
        for (let x = 0; x < width; x++) {
            const distance = distanceAt((x + .5) / samples - offsetX, dz) * scale
            values[z * width + x] = Math.min(255, Math.max(0, Math.round(
                255 * (TREE_SNOW_OUTSIDE_DISTANCE - distance) / TREE_SNOW_DISTANCE_RANGE)))
        }
    }
    const stamp = {samples, width, values}
    stamps.set(foot, stamp)
    return stamp
}

let sharedAtlas: Promise<Uint8ClampedArray> | undefined
function loadGroundAtlas() {
    return sharedAtlas ??= (async () => {
        const canvas = document.createElement('canvas')
        canvas.width = ATLAS_WIDTH
        canvas.height = ATLAS_HEIGHT
        const context = canvas.getContext('2d')!
        const soil = muddyDirtPatterns[2].origins[0]
        const cover = terrainCoverPatterns[2].origins[0]
        const urls = terrainTextureUrls
        await Promise.all([urls.dirt, urls.grass, urls.rock, urls.muddyDirt, urls.winterGrass, urls.snow, urls.muddyDirtNormal]
            .map(async (url, index) => {
                const image = new Image()
                image.src = url
                await image.decode()
                const [x, y] = index === 0 || index === 3 || index + 1 === MUD_NORMAL_ATLAS_SLOT ? soil : cover
                context.drawImage(image, x * ATLAS_CELL, y * ATLAS_CELL, ATLAS_CELL, ATLAS_CELL,
                    index % ATLAS_COLUMNS * ATLAS_CELL, Math.floor(index / ATLAS_COLUMNS) * ATLAS_CELL, ATLAS_CELL, ATLAS_CELL)
            }))
        return context.getImageData(0, 0, ATLAS_WIDTH, ATLAS_HEIGHT).data
    })()
}

const groundShader = (packed: boolean) => `
    ${packed ? `
    vec3 treeGroundPackedPixel(ivec2 pixel) {
        highp uint rgb = uint(texelFetch(terrainStepData, pixel + ivec2(0, int(treeGroundStepRow)), 0).r);
        return vec3(float(rgb & 255u), float((rgb >> 8u) & 255u), float(rgb >> 16u)) / 255.0;
    }
    ` : ''}
    vec3 treeGroundPixel(vec2 pixel) {
        return ${packed ? 'treeGroundPackedPixel(ivec2(pixel))' : 'texture2D(treeGroundTexture, pixel * treeGroundTexel).rgb'};
    }
    vec3 treeGroundAtlasSample(vec2 p, float type) {
        float cell = type - 1.0;
        // Mirror the tile at its seams and keep linear filtering inside the crop.
        vec2 uv = 1.0 - abs(mod(p + 0.5, 2.0) - 1.0);
        vec2 px = vec2(mod(cell, ${ATLAS_COLUMNS}.0), floor(cell / ${ATLAS_COLUMNS}.0)) * ${ATLAS_CELL}.0
            + 0.5 + uv * ${ATLAS_CELL - 1}.0;
        return treeGroundPixel(px);
    }
    vec3 treeGroundAlbedo(vec2 p, float type) {
        return toLinearSpace(treeGroundAtlasSample(p, type));
    }
    vec2 treeGroundFieldPixel(vec2 p) {
        return (p - treeGroundBounds.xy) * treeGroundBounds.zw;
    }
    bool treeGroundInField(vec2 pixel) {
        return treeGroundBounds.z > 0.0 && all(greaterThanEqual(pixel, vec2(0.0))) && all(lessThan(pixel, vec2(1.0)));
    }
    vec2 treeGroundWrappedPixel(vec2 pixel) {
        vec2 shifted = pixel + treeGroundFieldOrigin;
        return shifted - step(treeGroundFieldExtent, shifted) * treeGroundFieldExtent;
    }
    vec3 treeGroundMaskCell(vec2 pixel) {
        vec2 wrapped = treeGroundWrappedPixel(pixel);
        return treeGroundPixel(wrapped + vec2(0.5, ${ATLAS_HEIGHT}.5));
    }
    // Interpolate the clearance and the snow flag together so litter crosses
    // a snow-to-dirt tile boundary without a hard cut.
    vec2 treeGroundSnowSample(vec2 pixel) {
        vec2 maskPixel = clamp(pixel * treeGroundFieldExtent - .5, vec2(0.0), treeGroundFieldExtent - 1.0);
        vec2 lo = floor(maskPixel);
        vec2 hi = min(lo + 1.0, treeGroundFieldExtent - 1.0);
        vec2 f = fract(maskPixel);
        ${packed ? '' : `
        vec2 wrapped = treeGroundWrappedPixel(lo);
        if (all(lessThan(wrapped, treeGroundFieldExtent - 1.0)) || all(equal(lo, hi))) {
            vec2 mask = treeGroundPixel(wrapped + f + vec2(.5, ${ATLAS_HEIGHT}.5)).rb;
            return vec2(${TREE_SNOW_OUTSIDE_DISTANCE} - mask.x * ${TREE_SNOW_DISTANCE_RANGE}.0, mask.y);
        }`}
        vec2 a = mix(treeGroundMaskCell(lo).rb, treeGroundMaskCell(vec2(hi.x, lo.y)).rb, f.x);
        vec2 b = mix(treeGroundMaskCell(vec2(lo.x, hi.y)).rb, treeGroundMaskCell(hi).rb, f.x);
        vec2 mask = mix(a, b, f.y);
        return vec2(${TREE_SNOW_OUTSIDE_DISTANCE} - mask.x * ${TREE_SNOW_DISTANCE_RANGE}.0, mask.y);
    }
`

export function treeGroundContourShader(definitions: string, lowDetail: boolean) {
    return `
        ${lowDetail && !definitions.includes('#define TERRAIN_LOW_DETAIL_TRANSITIONS') ? '#define TERRAIN_LOW_DETAIL_TRANSITIONS' : ''}
        ${definitions.includes(terrainNoiseShader) ? '' : terrainNoiseShader}
        ${definitions.includes(terrainTransitionNoiseShader) ? '' : terrainTransitionNoiseShader}
        vec2 treeGroundSnowContour(vec2 pixel, vec2 worldXZ) {
            return localSnowContour(treeGroundSnowSample(pixel).x, worldXZ);
        }
    `
}

export class TreeGroundSurface {
    private readonly bounds = new Vector4(0, 0, 0, 0)
    private readonly texel = new Vector2(0, 0)
    private readonly fieldExtent = new Vector2(0, 0)
    private readonly fieldOrigin = new Vector2(0, 0)
    private readonly stamps = new Map<TreeSnowFootprint, SnowStamp>()
    private pending = new Int32Array()
    private texture: RawTexture
    private pixels = new Uint8Array(4)
    private uploadPixels = new Uint8Array()
    private atlas?: Uint8ClampedArray
    private packedField?: TerrainStepField
    private map?: GroundTile[][]
    private revision?: number
    private snowCoverMask?: ReadonlySet<number>
    private region?: TreeSnowRegion
    private treeRevision?: number
    private followSlopes = false
    private key = ''
    private disposed = false

    constructor(private readonly scene: Scene) {
        this.texture = this.createTexture(1, 1)
        scene.onDisposeObservable.addOnce(() => {
            this.disposed = true
            this.texture.dispose()
        })
        void loadGroundAtlas().then(atlas => {
            if (this.disposed) return
            this.atlas = atlas
            const {width, height} = this.texture.getSize()
            if (width < ATLAS_WIDTH) this.resize(ATLAS_WIDTH, ATLAS_HEIGHT)
            else {
                this.writeAtlas(width)
                this.upload(width, height)
                this.texel.set(1 / width, 1 / height)
            }
        }).catch(error => console.warn('Tree ground texture could not be loaded', error))
    }

    private createTexture(width: number, height: number) {
        if (this.atlas) this.texel.set(1 / width, 1 / height)
        const texture = RawTexture.CreateRGBATexture(this.pixels, width, height, this.scene, false, false,
            Texture.BILINEAR_SAMPLINGMODE)
        texture.name = 'treeGroundSurface'
        texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE
        return texture
    }

    private writeAtlas(width: number) {
        if (!this.atlas) return
        for (let row = 0; row < ATLAS_HEIGHT; row++) {
            this.pixels.set(this.atlas.subarray(row * ATLAS_WIDTH * 4, (row + 1) * ATLAS_WIDTH * 4), row * width * 4)
        }
    }

    private resize(width: number, height: number) {
        this.texture.dispose()
        this.pixels = new Uint8Array(width * height * 4)
        this.writeAtlas(width)
        this.texture = this.createTexture(width, height)
    }

    private upload(width: number, height: number) {
        this.texture.update(this.pixels)
        if (this.atlas && this.bounds.z > 0) this.packedField?.updateTreeGround(this.pixels, width, height)
    }

    private uploadBands(bands: readonly TreeGroundTextureRect[], width: number, height: number) {
        const engine = this.scene.getEngine() as Engine
        for (const band of bands) {
            const stride = band.width * 4
            const length = stride * band.height
            if (this.uploadPixels.length < length) this.uploadPixels = new Uint8Array(length)
            for (let z = 0; z < band.height; z++) {
                const start = ((band.y + z) * width + band.x) * 4
                this.uploadPixels.set(this.pixels.subarray(start, start + stride), z * stride)
            }
            engine.updateTextureData(this.texture.getInternalTexture()!, this.uploadPixels.subarray(0, length),
                band.x, band.y, band.width, band.height)
        }
        if (this.atlas) this.packedField?.updateTreeGround(this.pixels, width, height, bands)
    }

    configure(material: CustomMaterial | PBRCustomMaterial, packedField?: TerrainStepField) {
        if (packedField) material.AddUniform('treeGroundStepRow', 'float', null)
        else material.AddUniform('treeGroundTexture', 'sampler2D', null)
        material.AddUniform('treeGroundBounds', 'vec4', this.bounds)
        material.AddUniform('treeGroundTexel', 'vec2', this.texel)
        material.AddUniform('treeGroundFieldExtent', 'vec2', this.fieldExtent)
        material.AddUniform('treeGroundFieldOrigin', 'vec2', this.fieldOrigin)
        const attach = material.AttachAfterBind.bind(material)
        material.AttachAfterBind = (mesh, effect) => {
            attach(mesh, effect)
            if (packedField) effect.setFloat('treeGroundStepRow', packedField.treeGroundStartRow)
            else effect.setTexture('treeGroundTexture', this.texture)
        }
        material.Fragment_Definitions(`${groundShader(!!packedField)}${material.CustomParts.Fragment_Definitions ?? ''}`)
    }

    configureSnowTerrain(material: PBRCustomMaterial, wetMud: boolean, lowDetail: boolean, packedField?: TerrainStepField,
        withWalls = false) {
        if (packedField) this.packedField = packedField
        this.configure(material, packedField)
        const contourDefinitions = material.CustomParts.Fragment_Definitions ?? ''
        material.Fragment_Definitions(contourDefinitions + treeGroundContourShader(contourDefinitions, lowDetail))
        if (wetMud) {
            const definitions = material.CustomParts.Fragment_Definitions ?? ''
            material.Fragment_Definitions(`${definitions}
                ${definitions.includes(terrainSnowmeltShader) ? '' : terrainSnowmeltShader}
                float treeMeltWetness;
                float treeMudExposure;
                vec3 treeMudNormal(vec2 p, vec3 roof) {
                    vec3 bump = treeGroundAtlasSample(p, ${MUD_NORMAL_ATLAS_SLOT}.0) * 2.0 - 1.0;
                    bump.xy *= 4.0 * (1.0 - 2.0 * step(vec2(1.0), mod(p + 0.5, 2.0)));
                    bump.y = -bump.y; // The crop is stored in image row order.
                    vec3 x = vec3(1.0, 0.0, 0.0) - roof * roof.x;
                    vec3 z = vec3(0.0, 0.0, 1.0) - roof * roof.z;
                    return normalize(roof * bump.z - (x * bump.x + z * bump.y)
                        * inversesqrt(max(dot(x, x), dot(z, z))));
                }
            `)
            material.Fragment_Custom_MetallicRoughness(`${material.CustomParts.Fragment_Custom_MetallicRoughness ?? ''}
                metallicRoughness.g = mix(metallicRoughness.g, 1.0, treeMudExposure);
                metallicRoughness.g = terrainSnowmeltRoughness(metallicRoughness.g, treeMeltWetness);
            `)
        }
        material.Fragment_Before_Lights(`
            ${material.CustomParts.Fragment_Before_Lights ?? ''}
            ${wetMud ? 'treeMeltWetness = 0.0; treeMudExposure = 0.0;' : ''}
            if (${withWalls ? '!wall && ' : ''}treeGroundTexel.x > 0.0 && treeGroundBounds.z > 0.0
                && snowGlintCoverage > 0.008) {
                vec2 fieldUV = treeGroundFieldPixel(vPositionW.xz);
                if (treeGroundInField(fieldUV)) {
                    vec2 pixel = floor(fieldUV * treeGroundFieldExtent);
                    float groundType = floor(treeGroundMaskCell(pixel).g * 5.0 + 0.5);
                    if (groundType > 0.0) {
                        vec2 contour = treeGroundSnowContour(fieldUV, vPositionW.xz);
                        float clearance = 1.0 - smoothstep(-contour.y, contour.y, contour.x);
                        float exposed = clearance * snowGlintCoverage;
                        surfaceAlbedo = mix(surfaceAlbedo, treeGroundAlbedo(vPositionW.xz, groundType), exposed);
                        ${wetMud ? `if (groundType == 4.0 && exposed > 0.0) {
                            normalW = normalize(mix(normalW, treeMudNormal(vPositionW.xz, geometricNormalW), exposed));
                            float pooling = terrainSnowmeltPooling(vPositionW);
                            float runoff = terrainSnowmeltRunoff(max(0.0, -contour.x) * (2.35 / ${TREE_SNOWMELT_REACH_MULTIPLIER}), pooling);
                            treeMudExposure = exposed;
                            treeMeltWetness = terrainSnowmeltWetness(runoff, pooling) * exposed;
                            applyTerrainSnowmelt(treeMeltWetness, geometricNormalW, surfaceAlbedo, normalW);
                        } else` : ''}
                        normalW = normalize(mix(normalW, geometricNormalW, exposed * 0.60));
                        snowGlintCoverage -= exposed;
                    }
                }
            }
        `)
    }

    update(map: GroundTile[][], footprints: readonly TreeSnowFootprint[], revision?: number, snowCoverMask?: ReadonlySet<number>,
        region?: TreeSnowRegion, treeRevision?: number, followSlopes = false) {
        const key = JSON.stringify([region, footprints])
        const sameWorld = map === this.map && revision === this.revision && snowCoverMask === this.snowCoverMask
            && treeRevision === this.treeRevision && followSlopes === this.followSlopes
        if (sameWorld && key === this.key) return
        if (map !== this.map) this.stamps.clear()
        const previous = this.region
        const wasActive = this.bounds.z > 0
        this.region = region
        this.treeRevision = treeRevision
        this.followSlopes = followSlopes
        this.map = map
        this.revision = revision
        this.snowCoverMask = snowCoverMask
        this.key = key
        if (!footprints.length) {
            this.bounds.set(0, 0, 0, 0)
            return
        }
        if (this.stamps.size > CACHED_SNOW_STAMPS) {
            const active = new Set(footprints)
            for (const foot of this.stamps.keys()) {
                if (this.stamps.size <= CACHED_SNOW_STAMPS) break
                if (!active.has(foot)) this.stamps.delete(foot)
            }
        }

        // Gameplay uses a padded world-space window. Preview bounds follow the specimen plots.
        if (!region) {
            const left = Math.floor(Math.min(...footprints.map(foot => foot.x - foot.reach))) - .5
            const top = Math.floor(Math.min(...footprints.map(foot => foot.z - foot.reach))) - .5
            region = {left, top, width: Math.ceil(Math.max(...footprints.map(foot => foot.x + foot.reach))) + .5 - left,
                depth: Math.ceil(Math.max(...footprints.map(foot => foot.z + foot.reach))) + .5 - top}
        }
        const {left, top, width: spanX, depth: spanZ} = region
        const samples = Math.min(SAMPLES_PER_TILE, Math.max(1, Math.floor(MAX_SAMPLES_PER_AXIS / Math.max(spanX, spanZ))))
        const width = spanX * samples
        const depth = spanZ * samples
        const texWidth = Math.max(ATLAS_WIDTH, Math.ceil(width / 64) * 64)
        const texHeight = ATLAS_HEIGHT + Math.ceil(depth / 64) * 64
        const current = this.texture.getSize()
        const resize = current.width !== texWidth || current.height !== texHeight
        const dx = left - (previous?.left ?? left)
        const dz = top - (previous?.top ?? top)
        const shift = sameWorld && wasActive && !resize && !!this.region && previous && previous.width === spanX
            && previous.depth === spanZ && (dx !== 0 || dz !== 0) && Math.abs(dx) < spanX && Math.abs(dz) < spanZ
        const bands = shift && previous ? newTreeSnowBands(region, previous) : [region]
        // Sliding the logical origin keeps overlapping world texels at the same GPU addresses.
        if (shift) this.fieldOrigin.set(wrap(this.fieldOrigin.x + dx * samples, width),
            wrap(this.fieldOrigin.y + dz * samples, depth))
        else this.fieldOrigin.set(0, 0)
        this.fieldExtent.set(width, depth)
        this.bounds.set(left, top, 1 / spanX, 1 / spanZ)
        if (resize) this.resize(texWidth, texHeight)
        const uploads: TreeGroundTextureRect[] = []
        for (const band of bands) {
            for (const rect of this.textureBands(band, region, samples)) {
                for (let row = rect.y; row < rect.y + rect.height; row++) {
                    const start = (row * texWidth + rect.x) * 4
                    this.pixels.fill(0, start, start + rect.width * 4)
                }
                uploads.push(rect)
            }
        }
        let rampAt: TerrainRampLookup | undefined
        for (const foot of footprints) {
            if (!bands.some(band => treeSnowFootprintInRegion(foot, band))) continue
            const anchorX = Math.round(foot.x), anchorZ = Math.round(foot.z)
            const radius = Math.floor(foot.reach + .5 + Math.max(Math.abs(foot.x - anchorX), Math.abs(foot.z - anchorZ)))
            const bounds = {left: anchorX - radius, top: anchorZ - radius, width: 2 * radius + 1}
            const stamp = getSnowStamp(this.stamps, foot, samples, radius)
            if (followSlopes && stamp && (!stamp.connected || stamp.terrainRevision !== revision)) {
                stamp.connected = this.connectTiles(map, rampAt ??= createOutdoorRampLookup(map), bounds, foot)
                stamp.terrainRevision = revision
            }
            for (const band of bands) this.paintBand(foot, band, region, map, snowCoverMask, samples, texWidth,
                bounds, stamp, followSlopes ? stamp?.connected : undefined)
        }
        if (shift) this.uploadBands(uploads, texWidth, texHeight)
        else this.upload(texWidth, texHeight)
    }

    private textureBands(band: TreeSnowRegion, region: TreeSnowRegion, samples: number) {
        const {x: ox, y: oy} = this.fieldOrigin
        const {x: width, y: depth} = this.fieldExtent
        const x = wrap((band.left - region.left) * samples + ox, width)
        const y = wrap((band.top - region.top) * samples + oy, depth)
        const w = band.width * samples, h = band.depth * samples
        const firstWidth = Math.min(w, width - x), firstHeight = Math.min(h, depth - y)
        const rectangles: TreeGroundTextureRect[] = [{x, y: y + ATLAS_HEIGHT, width: firstWidth, height: firstHeight}]
        if (w > firstWidth) rectangles.push({x: 0, y: y + ATLAS_HEIGHT, width: w - firstWidth, height: firstHeight})
        if (h > firstHeight) {
            rectangles.push({x, y: ATLAS_HEIGHT, width: firstWidth, height: h - firstHeight})
            if (w > firstWidth) rectangles.push({x: 0, y: ATLAS_HEIGHT, width: w - firstWidth, height: h - firstHeight})
        }
        return rectangles
    }

    private connectTiles(map: GroundTile[][], rampAt: TerrainRampLookup, {left, top, width}: SnowStampBounds, foot: TreeSnowFootprint) {
        const count = width * width
        const connected = new Uint8Array(count)
        if (this.pending.length < count) this.pending = new Int32Array(count)
        const {pending} = this
        const anchor = (Math.floor(foot.z) - top) * width + Math.floor(foot.x) - left
        pending[0] = anchor
        connected[anchor] = 1
        let end = 1
        // Follow connected roofs within the stamp, even when only a newly exposed band needs repainting.
        for (let head = 0; head < end; head++) {
            const index = pending[head], x = index % width, z = Math.floor(index / width)
            const tx = left + x, tz = top + z
            const tile = map[tx]?.[tz]
            if (!tile || tile.type <= 0 || tile.type >= WATER_BLOCK_TYPE) continue
            for (const [dx, dz] of SLOPE_DIRECTIONS) {
                const nx = x + dx, nz = z + dz
                if (nx < 0 || nx >= width || nz < 0 || nz >= width) continue
                const next = nz * width + nx
                if (connected[next]) continue
                const neighbor = map[tx + dx]?.[tz + dz]
                if (!neighbor || neighbor.type <= 0 || neighbor.type >= WATER_BLOCK_TYPE) continue
                if (tile.height !== neighbor.height && !rampAt(tx, tz, dx, dz)) continue
                connected[next] = 1
                pending[end++] = next
            }
        }
        return connected
    }

    private paintBand(foot: TreeSnowFootprint, band: TreeSnowRegion, region: TreeSnowRegion, map: GroundTile[][],
        snowCoverMask: ReadonlySet<number> | undefined, samples: number, texWidth: number,
        {left, top, width}: SnowStampBounds, stamp?: SnowStamp, connected?: Uint8Array) {
        const minTileX = Math.max(band.left + .5, Math.ceil(foot.x - foot.reach - .5))
        const minTileZ = Math.max(band.top + .5, Math.ceil(foot.z - foot.reach - .5))
        const maxTileX = Math.min(band.left + band.width - .5, Math.floor(foot.x + foot.reach + .5))
        const maxTileZ = Math.min(band.top + band.depth - .5, Math.floor(foot.z + foot.reach + .5))
        if (minTileX > maxTileX || minTileZ > maxTileZ) return
        for (let tileX = minTileX; tileX <= maxTileX; tileX++) {
            const row = map[tileX]
            if (!row) continue
            for (let tileZ = minTileZ; tileZ <= maxTileZ; tileZ++) {
                const tile = row[tileZ]
                if (!tile || (connected ? !connected[(tileZ - top) * width + tileX - left] : Math.abs(tile.height - foot.height) > .05)) continue
                const type = treeGroundType(tile)
                if (!type) continue
                const snowy = isSnowRoof(tile) && !snowCoverMask?.has(tileX * map.length + tileZ)
                if (!snowy && !stamp) continue
                const paintX = wrap((tileX - region.left - .5) * samples + this.fieldOrigin.x, this.fieldExtent.x)
                const paintZ = wrap((tileZ - region.top - .5) * samples + this.fieldOrigin.y, this.fieldExtent.y) + ATLAS_HEIGHT
                const stampX = (tileX - left) * samples
                const stampZ = (tileZ - top) * samples
                for (let z = 0; z < samples; z++) {
                    let pixel = ((paintZ + z) * texWidth + paintX) * 4
                    let source = stamp ? (stampZ + z) * stamp.width + stampX : 0
                    for (let x = 0; x < samples; x++, pixel += 4) {
                        if (snowy) this.pixels[pixel + 2] = 255
                        const intensity = stamp ? stamp.values[source++] : 0
                        if (intensity > this.pixels[pixel]) {
                            this.pixels[pixel] = intensity
                            this.pixels[pixel + 1] = type * 51
                        }
                    }
                }
            }
        }
    }
}

const surfaces = new WeakMap<Scene, TreeGroundSurface>()
export function getTreeGroundSurface(scene: Scene) {
    let surface = surfaces.get(scene)
    if (!surface) surfaces.set(scene, surface = new TreeGroundSurface(scene))
    return surface
}

export const treeRootGroundShader = (snow: boolean) => `
    if (treeGroundTexel.x > 0.0 && vTreeWeather.x > 0.5 && y < 0.38) {
        // Interpolated integral values can land just below the integer.
        float groundType = floor(vTreeWeather.x + 0.125);
        float aboveGround = max(0.0, y);
        vec2 groundUV = p.xz + aboveGround * vec2(0.38, 0.57);
        float groundGrain = terrainProceduralNoise(groundUV * 11.0);
        float contact = 1.0 - smoothstep(0.01, 0.24 + .12 * groundGrain, y);
        vec3 ground = treeGroundAlbedo(groundUV, groundType);
        tint = mix(tint, ground, contact * mix(0.62, 0.94, groundGrain));
        ${snow ? `
        float baseSnow = max(0.0, 2.0 * (vTreeWeather.x - groundType));
        if (baseSnow > 0.1 && y < 0.23) {
            vec2 fieldUV = treeGroundFieldPixel(p.xz);
            if (treeGroundInField(fieldUV)) {
                vec2 pixel = floor(fieldUV * treeGroundFieldExtent);
                if (treeGroundMaskCell(pixel).b > 0.5) {
                    float cleared = 0.0;
                    if (baseSnow < 0.99) {
                        vec2 contour = treeGroundSnowContour(fieldUV, p.xz);
                        cleared = 1.0 - smoothstep(-contour.y, contour.y, contour.x);
                    }
                    float lip = 1.0 - smoothstep(0.025, (0.095 + 0.12 * groundGrain) * baseSnow, y);
                    float upward = smoothstep(0.0, 0.8, geometricNormalW.y);
                    snowWeight = lip * (1.0 - cleared) * baseSnow * mix(0.65, 1.0, upward);
                    tint = mix(tint, treeGroundAlbedo(groundUV, ${SNOW_ATLAS_SLOT}.0), snowWeight);
                }
            }
        }
        ` : ''}
    }
`
