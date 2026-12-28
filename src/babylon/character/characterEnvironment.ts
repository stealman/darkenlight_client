import { MaterialPluginBase } from '@babylonjs/core'
import type { AbstractEngine, AbstractMesh, PBRMaterial, Scene, SubMesh, UniformBuffer } from '@babylonjs/core'
import { getSceneModelLod } from '@/babylon/modelAssetUrl'
import { terrainNoiseShader } from '@/babylon/world/terrainNoiseShader'
import type { CavernBiome } from '@game/world/cavernTerrain'

const FROST_SECONDS = 10
const ICE_CAVERN: CavernBiome = 2
const environments = new WeakMap<AbstractMesh, CharacterEnvironment>()

// Clothing swaps keep the skinned mesh. A new owner of a pooled mesh starts clean.
export class CharacterEnvironment {
    private frost = 0

    static forMesh(mesh: AbstractMesh) {
        if (getSceneModelLod(mesh.getScene()) !== 1) return
        const environment = new CharacterEnvironment()
        environments.set(mesh, environment)
        return environment
    }

    update(biome: CavernBiome | undefined, seconds: number) {
        const step = seconds / FROST_SECONDS
        this.frost = biome === ICE_CAVERN ? Math.min(1, this.frost + step) : Math.max(0, this.frost - step)
    }

    reset() {
        this.frost = 0
    }

    get bootFrost() { return this.frost }
}

export function addCharacterEnvironment(material: PBRMaterial) {
    if (getSceneModelLod(material.getScene()) === 1) new CharacterEnvironmentShader(material)
}

// Run after ArmorWeathering so ice coats the existing finish.
class CharacterEnvironmentShader extends MaterialPluginBase {
    constructor(material: PBRMaterial) {
        super(material, 'CharacterEnvironment', 210)
        this.registerForExtraEvents = true
        this._enable(true)
    }

    getUniforms() {
        return {
            ubo: [{name: 'bootFrost', size: 1, type: 'float'}],
            fragment: '#ifndef UNIFORMBUFFERS\nuniform float bootFrost;\n#endif',
        }
    }

    hardBindForSubMesh(buffer: UniformBuffer, _scene: Scene, _engine: AbstractEngine, subMesh: SubMesh) {
        buffer.updateFloat('bootFrost', environments.get(subMesh.getRenderingMesh())?.bootFrost ?? 0)
    }

    getCustomCode(shaderType: string): Record<string, string> {
        if (shaderType === 'vertex') return {
            CUSTOM_VERTEX_DEFINITIONS: 'varying vec3 vBodyRestPosition;',
            CUSTOM_VERTEX_UPDATE_POSITION: 'vBodyRestPosition = position;',
        }
        return {
            CUSTOM_FRAGMENT_DEFINITIONS: `
                ${terrainNoiseShader}
                varying vec3 vBodyRestPosition;
                #define BOOT_FROST_COVERAGE frostCoverage
                float frostCoverage;
            `,
            CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
                frostCoverage = 0.0;
                // Both human rigs have soles near y=0 and boot cuffs around y=1.35.
                // Sample before skinning so the crystals follow each foot through a stride.
                if (bootFrost > 0.0 && vBodyRestPosition.y < 0.82) {
                    vec3 p = vBodyRestPosition;
                    vec2 side = p.xy + p.z * vec2(0.73, -0.46);
                    vec2 top = p.zx + p.y * vec2(-0.63, 0.32);
                    float drift = terrainProceduralNoise(side * vec2(9.0, 5.0));
                    float grain = terrainProceduralNoise(top * 33.0) * 0.55
                        + terrainProceduralNoise(side * 57.0) * 0.45;
                    float front = mix(-0.16, 0.48, bootFrost)
                        + (drift - 0.5) * 0.09 + (grain - 0.5) * 0.05;
                    float veil = smoothstep(-0.26, 0.26, front - p.y);
                    frostCoverage = smoothstep(0.0, 0.25, bootFrost) * veil
                        * (0.18 + 0.14 * drift + 0.24 * grain);
                    // Blend in perceptual space to keep dark leather grain visible under white frost.
                    vec3 frosted = mix(sqrt(max(surfaceAlbedo, vec3(0.0))), vec3(0.94, 0.97, 1.0), frostCoverage);
                    surfaceAlbedo = frosted * frosted;
                }
            `,
            CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `
                metallicRoughness = mix(metallicRoughness, vec2(0.0, 0.32), frostCoverage);
            `,
            CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
                finalEmissive += vec3(0.035, 0.038, 0.042) * frostCoverage;
            `,
        }
    }
}
