import {RawTexture, Texture, type AbstractMesh, type Scene} from '@babylonjs/core'
import type {CustomMaterial, PBRCustomMaterial} from '@babylonjs/materials'
import {Lights} from '@/babylon/scene/lights'
import type {MapBlock} from '@/data/worldDataManager'
import type {CavernBounds} from './rockyCavernSurface'
import type {TerrainStepField} from './terrainStepField'
import {terrainNoiseShader} from './terrainNoiseShader'

// Resource icon hues in marker order (coal, M1 to M10).
const palette = [0x505866, 0xd39673, 0xdeefff, 0xffbc32, 0x69e886, 0x5be3ef,
    0xff7237, 0xd3ce70, 0xfa3249, 0x8367ac, 0x618bff]

const standaloneField = `
    vec4 readOreField(vec2 cell) {
        return texture2D(oreField, (cell + 0.5) / oreWindow.z);
    }
`

const veinShader = `
    // The gap between the two closest grains gives thin, branching fracture lines.
    float oreFracture(vec2 p) {
        vec2 cell = floor(p);
        vec2 f = fract(p);
        vec2 nearest = vec2(8.0);
        for (int i = -1; i <= 1; i++) {
            for (int j = -1; j <= 1; j++) {
                vec2 offset = vec2(float(i), float(j));
                vec2 key = cell + offset;
                vec2 center = 0.15 + 0.70 * vec2(terrainHash(key), terrainHash(key + 19.3));
                vec2 delta = offset + center - f;
                float d = dot(delta, delta);
                nearest = vec2(min(nearest.x, d), min(nearest.y, max(nearest.x, d)));
            }
        }
        return sqrt(nearest.y) - sqrt(nearest.x);
    }

    float oreCoverage;
    vec2 oreFinish;
    vec3 oreGlow;
    void mineralize(inout vec3 albedo, inout vec3 n, float floorWeight, float stoneGrain) {
        oreCoverage = 0.0;
        oreFinish = vec2(0.78, 0.30);
        oreGlow = vec3(0.0);
        vec2 tile = floor(vPositionW.xz + 0.5);
        vec2 cell = tile - oreWindow.xy;
        float pixel = clamp(length(fwidth(vPositionW.xz)) * 0.44, 0.002, 0.035);
        if (floorWeight <= 0.0 || oreWindow.z <= 0.0 || min(cell.x, cell.y) < 0.0 || max(cell.x, cell.y) >= oreWindow.z) return;
        vec4 ore = readOreField(cell);
        if (ore.a <= 0.0) return;

        // Anchor the fracture network to the tile, independently of the visible window.
        vec2 local = vPositionW.xz - tile;
        vec2 seed = tile + oreWindow.w;
        float angle = terrainHash(seed) * 3.141593;
        vec2 p = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * local;
        vec2 variation = vec2(terrainHash(seed + 11.0), terrainHash(seed - 23.0));
        vec2 shift = variation * 31.0;
        float grit = terrainProceduralNoise(p * 57.0 + shift);
        vec2 bend = vec2(terrainProceduralNoise(p * 6.0 + shift), terrainProceduralNoise(p * 8.0 - shift)) - 0.5;
        vec2 q = p + bend * 0.115 + (grit - 0.5) * 0.018;
        float reach = length(p * vec2(1.0, 1.24)) + bend.x * 0.09;
        float fade = (1.0 - smoothstep(0.26, 0.445, reach)) * floorWeight;
        if (fade <= 0.0) return;
        float grain = terrainProceduralNoise(q * 15.0 + shift);
        float trunk = abs(q.y + (terrainProceduralNoise(q * 3.4 + shift) - 0.5) * 0.21);
        float branches = oreFracture(q * vec2(4.3, 3.3) + shift) * 0.14;
        float breadth = mix(0.006, 0.038, smoothstep(0.2, 0.79, grain + (grit - 0.5) * 0.38));
        float distanceToOre = min(trunk - breadth, branches - breadth * (0.15 + 0.46 * grain));
        float rim = 1.0 - smoothstep(0.004 - pixel, 0.018 + pixel, distanceToOre);
        float fill = 1.0 - smoothstep(-pixel, pixel, distanceToOre);
        float flecks = smoothstep(0.48, 0.82, grit * 0.68 + grain * 0.32);
        float inclusion = smoothstep(0.77, 0.97, grit) * (1.0 - smoothstep(0.0, 0.043, distanceToOre));
        // Coal alone has display order zero (alpha 4/255, or 1/63 in the packed field).
        if (ore.a < 0.05) oreFinish = vec2(0.0, 0.94);
        oreCoverage = fade * max(fill, inclusion) * mix(0.75, 1.0, flecks);
        vec3 mineral = ore.rgb * ore.rgb * (0.55 + grit * 0.75 + flecks * 0.78) * stoneGrain;
        albedo = mix(albedo * (1.0 - rim * fade * 0.88), mineral, oreCoverage);
        // Sweep along the main fracture, with a soft tail and brighter mineral flecks.
        float interval = mix(4.2, 6.8, variation.x);
        float age = fract(oreTime / interval + variation.y) * interval / 0.72;
        float glint = 0.0;
        if (age < 1.0) {
            float travel = q.x - mix(-0.55, 0.55, age);
            float core = 1.0 - smoothstep(0.0, 0.085 + pixel, abs(travel));
            float tail = 1.0 - smoothstep(0.0, 0.21, abs(travel + 0.065));
            float envelope = smoothstep(0.0, 0.18, age) * (1.0 - smoothstep(0.78, 1.0, age));
            glint = envelope * (core * (0.34 + 0.32 * flecks) + tail * 0.085);
        }
        oreGlow = mineral * oreCoverage * (0.007 + ore.a * 0.005 + glint);
        n = normalize(n + vec3(bend.x, 0.0, bend.y) * oreCoverage * 0.4);
    }
`

export class CavernOreVeins {
    private size = 64
    private pixels = new Uint8Array(this.size * this.size * 4)
    private texture?: RawTexture
    private tiles: {x: number, z: number, tier: number}[] = []
    private left = 0
    private top = 0
    private worldId = 0

    constructor(private scene: Scene, private surfaces: ReadonlySet<AbstractMesh>, private steps: TerrainStepField | null) {}

    // One texel per visible tile. A camera move that keeps the same deposits needs no upload.
    update(worldId: number, map: MapBlock[][] | undefined, bounds: CavernBounds) {
        this.worldId = worldId
        if (!map) {
            this.tiles.length = 0
            return
        }
        let count = 0, changed = false
        const left = Math.floor(bounds.minX), top = Math.floor(bounds.minZ)
        for (let x = Math.max(0, left); x < Math.min(map.length, bounds.maxX); x++) {
            const row = map[x]
            for (let z = Math.max(0, top); z < Math.min(row.length, bounds.maxZ); z++) {
                const tier = row[z].deposit?.tier
                if (tier === undefined) continue
                const tile = this.tiles[count]
                if (tile?.x !== x || tile.z !== z || tile.tier !== tier) {
                    this.tiles[count] = {x, z, tier}
                    changed = true
                }
                count++
            }
        }
        if (!changed && count === this.tiles.length) return
        this.tiles.length = count
        if (!count) return
        this.left = left
        this.top = top
        const span = Math.max(bounds.maxX - this.left, bounds.maxZ - this.top)
        if (this.size < span) {
            this.texture?.dispose()
            this.texture = undefined
            this.size = 2 ** Math.ceil(Math.log2(span))
            this.pixels = new Uint8Array(this.size * this.size * 4)
        }
        this.pixels.fill(0)
        for (const {x, z, tier} of this.tiles) {
            const offset = ((z - this.top) * this.size + x - this.left) * 4
            const color = palette[tier]
            this.pixels[offset] = color >> 16
            this.pixels[offset + 1] = color >> 8
            this.pixels[offset + 2] = color
            this.pixels[offset + 3] = 4 + map[x][z].deposit!.displayOrder * 25
        }
        if (this.steps) this.steps.updateOreField(this.pixels)
        else if (this.texture) this.texture.update(this.pixels)
        else this.texture = RawTexture.CreateRGBATexture(this.pixels, this.size, this.size, this.scene,
            false, false, Texture.NEAREST_SAMPLINGMODE)
    }

    private bind(material: PBRCustomMaterial | CustomMaterial) {
        if (!this.steps) material.AddUniform('oreField', 'sampler2D', null)
        material.AddUniform('oreWindow', 'vec4', null)
        material.AddUniform('oreTime', 'float', null)
        const attach = material.AttachAfterBind.bind(material)
        material.AttachAfterBind = (mesh, effect) => {
            attach(mesh, effect)
            const enabled = this.tiles.length && mesh && this.surfaces.has(mesh)
            if (!this.steps) effect.setTexture('oreField', this.texture ?? null)
            effect.setFloat4('oreWindow', this.left, this.top, enabled ? this.size : 0, this.worldId)
            if (enabled) effect.setFloat('oreTime', Lights.staticLightFlickerTime)
        }
    }

    configureRock(material: PBRCustomMaterial) {
        this.bind(material)
        const parts = material.CustomParts
        material.Fragment_Definitions(parts.Fragment_Definitions + (this.steps?.oreShader ?? standaloneField) + veinShader)
        material.Fragment_Before_Lights(parts.Fragment_Before_Lights + `
            float oreFloor = loose || slab ? 0.0 : smoothstep(0.62, 0.92, geometricNormalW.y);
            float stoneGrain = clamp(dot(floorColor, vec3(0.7)) + 0.22, 0.48, 1.18);
            mineralize(surfaceAlbedo, normalW, oreFloor, stoneGrain);
        `)
        material.Fragment_Custom_MetallicRoughness(parts.Fragment_Custom_MetallicRoughness + `
            metallicRoughness = mix(metallicRoughness, oreFinish, oreCoverage);
        `)
        material.Fragment_Before_FinalColorComposition('finalEmissive += oreGlow;')
    }

    configureBlocks(material: CustomMaterial) {
        this.steps?.configureSampler(material)
        this.bind(material)
        material.Fragment_Definitions(terrainNoiseShader + (this.steps?.oreShader ?? standaloneField) + veinShader)
        material.Fragment_Before_FragColor(`
            vec3 blockColor = color.rgb * color.rgb;
            mineralize(blockColor, normalW, step(0.9, normalW.y), 1.0);
            color.rgb = sqrt(blockColor + oreGlow);
        `)
    }
}
