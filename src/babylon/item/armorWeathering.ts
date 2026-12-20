import { MaterialPluginBase } from '@babylonjs/core'
import type { BoundingBox, PBRMaterial, UniformBuffer } from '@babylonjs/core'

export const ARMOR_WEATHERING_SOOT = 6
export const ARMOR_WEATHERING_DEFAULT_STRENGTH = 0.65

export const ARMOR_WEATHERING_PRESETS = [
    { id: 'clean', label: 'Původní povrch', mode: 0 },
    { id: 'dust', label: 'Zaprášené', mode: 1 },
    { id: 'scuffed', label: 'Obouchané a poškrábané', mode: 2 },
    { id: 'mud', label: 'Zacákané blátem', mode: 3 },
    { id: 'wet', label: 'Promoklé', mode: 4 },
    { id: 'patina', label: 'Zašlá patina', mode: 5 },
    { id: 'soot', label: 'Očazené', mode: ARMOR_WEATHERING_SOOT },
] as const

export interface ArmorWeatheringSettings {
    mode: number
    strength: number
    isEnabled: () => boolean
}

export function defaultArmorWeathering(isEnabled: () => boolean): ArmorWeatheringSettings {
    return {mode: ARMOR_WEATHERING_SOOT, strength: ARMOR_WEATHERING_DEFAULT_STRENGTH, isEnabled}
}

const FRAGMENT_DEFINITIONS = /* glsl */ `
    varying vec3 vArmorWearPosition;
    varying vec3 vArmorWearNormal;
    vec3 armorWearPbr;

    float armorWearHash(vec3 cell) {
        vec3 p = fract(cell * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
    }

    float armorWearNoise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
            mix(mix(armorWearHash(i), armorWearHash(i + vec3(1, 0, 0)), f.x),
                mix(armorWearHash(i + vec3(0, 1, 0)), armorWearHash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(armorWearHash(i + vec3(0, 0, 1)), armorWearHash(i + vec3(1, 0, 1)), f.x),
                mix(armorWearHash(i + vec3(0, 1, 1)), armorWearHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
    }

    // One finite scratch and one shallow dent per selected cell.
    vec2 armorWearDamage(vec2 p) {
        vec3 cell = vec3(floor(p), armorWearParams.z);
        vec2 q = fract(p) - 0.5;
        float chance = armorWearHash(cell);
        float angle = 6.2832 * armorWearHash(cell + 17.0);
        float c = cos(angle), s = sin(angle);
        vec2 line = mat2(c, -s, s, c) * q;
        float lengthLimit = mix(0.13, 0.37, chance);
        float distanceToLine = length(vec2(max(0.0, abs(line.x) - lengthLimit), line.y));
        float aa = max(fwidth(distanceToLine), 0.012);
        float scratch = (1.0 - smoothstep(0.017, 0.034 + aa, distanceToLine))
            * (1.0 - smoothstep(0.06, 0.23, aa)) * step(0.54, chance);
        vec2 dentOffset = vec2(armorWearHash(cell + 1.0), armorWearHash(cell + 2.0)) - 0.5;
        float dent = 1.0 - smoothstep(0.04, 0.2, length(q - dentOffset * 0.44));
        return vec2(scratch, dent * step(chance, 0.29));
    }

    vec3 armorWearHeightGradient(float height, vec3 normal) {
        vec3 dx = dFdx(vPositionW), dy = dFdy(vPositionW);
        vec3 crossX = cross(dy, normal), crossY = cross(normal, dx);
        float det = dot(dx, crossX);
        return sign(det) * (dFdx(height) * crossX + dFdy(height) * crossY) / max(abs(det), 1e-8);
    }
`

const FRAGMENT_BEFORE_LIGHTS = /* glsl */ `
    // Store coverage, remaining metallic response and target roughness for the PBR hook.
    armorWearPbr = vec3(0.0, 1.0, 1.0);
    float wearMode = armorWearParams.x;
    float wearStrength = armorWearParams.y;
    #ifdef ARMOR_WEAR_MASK
        wearStrength *= ARMOR_WEAR_MASK;
    #endif
    if (wearMode > 0.0 && wearStrength > 0.0) {
        // Model-space masks stay attached as the equipment's thin instances animate.
        vec3 p = vArmorWearPosition + vec3(armorWearParams.z * 1.31, 2.73, 7.19);
        vec3 surface = normalize(vArmorWearNormal);
        float coarse = armorWearNoise(p * 4.1);
        float grain = armorWearNoise(p * 36.0);
        float coverage, height = 0.0, metal = 1.0, roughness = 1.0;
        vec3 tint;

        if (wearMode < 1.5) {
            float ledge = smoothstep(-0.2, 0.85, surface.y);
            float drift = smoothstep(0.34, 0.73, coarse * 0.8 + grain * 0.2);
            coverage = drift * (0.36 + 0.64 * ledge);
            tint = mix(vec3(0.30, 0.224, 0.138), vec3(0.50, 0.39, 0.25), grain);
            metal = 0.05;
        } else if (wearMode < 2.5) {
            vec3 weights = pow(abs(surface), vec3(6.0));
            weights /= weights.x + weights.y + weights.z;
            vec2 damage = armorWearDamage(p.yz * 7.2) * weights.x
                + armorWearDamage(p.xz * 7.2) * weights.y
                + armorWearDamage(p.xy * 7.2) * weights.z;
            float scuff = smoothstep(0.45, 0.8, coarse) * grain;
            coverage = clamp(damage.x * 0.95 + damage.y * 0.72 + scuff * 0.65, 0.0, 1.0);
            tint = surfaceAlbedo * mix(1.45, 0.28, damage.y) + vec3(0.23, 0.20, 0.15) * damage.x;
            height = -0.003 * damage.y - 0.0007 * damage.x;
            roughness = 0.48;
        } else if (wearMode < 3.5) {
            float low = 1.0 - smoothstep(0.02, 0.92, vArmorWearPosition.y * armorWearHeight.y + armorWearHeight.x);
            float spread = armorWearParams.w * mix(0.5, 1.0, low);
            float clumps = armorWearNoise(p * 16.0);
            float smear = smoothstep(0.55, 0.77, coarse * 0.62 + clumps * 0.38 + spread);
            float drops = smoothstep(0.65, 0.84, clumps * 0.68 + grain * 0.32 + spread * 0.47);
            coverage = max(smear, drops * 0.84);
            tint = mix(vec3(0.035, 0.019, 0.009), vec3(0.15, 0.085, 0.039), grain);
            height = coverage * grain * 0.002;
            metal = 0.40;
            roughness = 0.9;
        } else if (wearMode < 4.5) {
            float trail = armorWearNoise(p * vec3(23.0, 3.0, 23.0));
            float run = smoothstep(0.46, 0.76, trail * 0.72 + coarse * 0.28);
            coverage = 0.23 + 0.77 * run;
            tint = surfaceAlbedo * mix(0.72, 0.42, run);
            height = 0.001 * run;
            metal = 0.45;
            roughness = mix(0.32, 0.16, run);
        } else if (wearMode < 5.5) {
            float pits = smoothstep(0.45, 0.83, armorWearNoise(p * 24.0));
            float bloom = smoothstep(0.33, 0.72, coarse * 0.72 + pits * 0.28);
            coverage = bloom * 0.92;
            vec3 oxide = mix(vec3(0.043, 0.05, 0.034), vec3(0.25, 0.118, 0.045), grain);
            tint = mix(surfaceAlbedo * 0.44, oxide, 0.7);
            height = -0.0012 * pits * bloom;
            metal = 0.16;
            roughness = 0.96;
        } else {
            float streak = armorWearNoise(p * vec3(11.0, 1.9, 11.0));
            float wash = smoothstep(0.28, 0.65, coarse * 0.45 + streak * 0.55);
            coverage = wash * (0.67 + 0.33 * grain);
            tint = vec3(0.014, 0.011, 0.009) + surfaceAlbedo * 0.04;
            metal = 0.78;
        }

        float weight = coverage * wearStrength;
        surfaceAlbedo = mix(surfaceAlbedo, tint, weight);
        normalW = normalize(normalW - wearStrength * armorWearHeightGradient(height, geometricNormalW));
        armorWearPbr = vec3(weight, metal, roughness);
    }
`

export class ArmorWeathering extends MaterialPluginBase {
    static forEquipment(material: PBRMaterial, settings: ArmorWeatheringSettings, modelId: number, bounds: BoundingBox) {
        const {minimum, maximum} = bounds
        return new ArmorWeathering(material, settings, modelId * 0.013, 0, minimum.y, Math.max(0.001, maximum.y - minimum.y))
    }

    static forGreaves(material: PBRMaterial, settings: ArmorWeatheringSettings, seedId: number, bounds?: BoundingBox) {
        // The loose pair is centred and scaled down. Keep the noise at the same
        // density as the character's bind pose, from the soles to the waistband.
        const height = 3.465
        const minY = 0.025
        let position = 'position'
        if (bounds) {
            const scale = height / Math.max(0.001, bounds.maximum.y - bounds.minimum.y)
            const offset = minY - bounds.minimum.y * scale
            position = `position * ${scale.toFixed(7)} + vec3(0.0, ${offset.toFixed(5)}, 0.0)`
        }
        return new ArmorWeathering(material, settings, seedId * 0.013, 0.27, minY, height, position)
    }

    private constructor(
        material: PBRMaterial,
        private readonly settings: ArmorWeatheringSettings,
        private readonly seed: number,
        private readonly splash: number,
        private readonly minY: number,
        private readonly height: number,
        private readonly wearPosition = 'position',
    ) {
        super(material, 'ArmorWeathering', 200, undefined, true, true)
    }

    getUniforms() {
        return {
            ubo: [
                { name: 'armorWearParams', size: 4, type: 'vec4' },
                { name: 'armorWearHeight', size: 2, type: 'vec2' },
            ],
            fragment: `
                #ifndef UNIFORMBUFFERS
                    uniform vec4 armorWearParams;
                    uniform vec2 armorWearHeight;
                #endif
            `,
        }
    }

    bindForSubMesh(uniformBuffer: UniformBuffer) {
        const { mode, strength, isEnabled } = this.settings
        uniformBuffer.updateFloat4('armorWearParams', mode && isEnabled() ? mode : 0, strength, this.seed, this.splash)
        uniformBuffer.updateFloat2('armorWearHeight', -this.minY / this.height, 1 / this.height)
    }

    getCustomCode(shaderType: string): Record<string, string> {
        if (shaderType === 'vertex') return {
            CUSTOM_VERTEX_DEFINITIONS: 'varying vec3 vArmorWearPosition; varying vec3 vArmorWearNormal;',
            CUSTOM_VERTEX_UPDATE_POSITION: `
                vArmorWearPosition = ${this.wearPosition ?? 'position'};
                #ifdef NORMAL
                    vArmorWearNormal = normal;
                #else
                    vArmorWearNormal = vec3(0.0, 1.0, 0.0);
                #endif
            `,
        }
        return {
            CUSTOM_FRAGMENT_DEFINITIONS: FRAGMENT_DEFINITIONS,
            CUSTOM_FRAGMENT_BEFORE_LIGHTS: FRAGMENT_BEFORE_LIGHTS,
            CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `
                metallicRoughness.x *= mix(1.0, armorWearPbr.y, armorWearPbr.x);
                metallicRoughness.y = mix(metallicRoughness.y, armorWearPbr.z, armorWearPbr.x);
            `,
        }
    }
}
