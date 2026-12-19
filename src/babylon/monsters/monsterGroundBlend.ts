import { MaterialPluginBase } from '@babylonjs/core'
import type { AbstractEngine, AbstractMesh, Color3, PBRMaterial, Scene, SubMesh, UniformBuffer } from '@babylonjs/core'
import { terrainNoiseShader } from '@/babylon/world/terrainNoiseShader'

export type BodyContact = {height: number, color: Color3, depth: number}
export const bodyContacts = new WeakMap<AbstractMesh, BodyContact>()

// All clones (including the idle batch) share a material. Bind the contact
// per draw so two bodies can sink independently next to a living monster.
export class MonsterGroundBlend extends MaterialPluginBase {
    constructor(material: PBRMaterial) {
        super(material, 'MonsterGroundBlend', 330)
        this.registerForExtraEvents = true
        this._enable(true)
    }

    getUniforms() {
        return {
            ubo: [{name: 'bodyGround', size: 4, type: 'vec4'}, {name: 'bodySink', size: 1, type: 'float'}],
            fragment: '#ifndef UNIFORMBUFFERS\nuniform vec4 bodyGround;\nuniform float bodySink;\n#endif',
        }
    }

    hardBindForSubMesh(buffer: UniformBuffer, _scene: Scene, _engine: AbstractEngine, subMesh: SubMesh) {
        const contact = bodyContacts.get(subMesh.getRenderingMesh())
        buffer.updateFloat('bodySink', contact?.depth ?? 0)
        if (contact) {
            const {color, height} = contact
            buffer.updateFloat4('bodyGround', color.r, color.g, color.b, height)
        }
    }

    getCustomCode(shaderType: string): Record<string, string> | null {
        if (shaderType !== 'fragment') return null
        return {
            CUSTOM_FRAGMENT_DEFINITIONS: terrainNoiseShader,
            CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
                if (bodySink > 0.0) {
                    float above = vPositionW.y - bodyGround.w;
                    vec2 p = vPositionW.xz + above * vec2(0.73, 0.89);
                    float patches = terrainProceduralNoise(p * 4.7);
                    float grain = terrainProceduralNoise(p * 24.0);
                    float reach = 0.055 + 0.17 * smoothstep(0.0, 0.48, bodySink);
                    float edge = reach * (0.32 + patches + 0.48 * grain);
                    float cover = (1.0 - smoothstep(edge * 0.16, edge + 0.045, above))
                        * smoothstep(0.0, 0.105, bodySink);
                    surfaceAlbedo = mix(surfaceAlbedo, bodyGround.rgb * (0.82 + 0.36 * grain), cover);
                    normalW = normalize(mix(normalW, vec3(0.0, 1.0, 0.0), cover * 0.82));
                }
            `,
        }
    }
}
