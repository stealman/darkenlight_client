import { Color3, MaterialPluginBase, PBRBaseMaterial, StandardMaterial, Vector2, Vector4 } from '@babylonjs/core'
import type { Material, Scene, UniformBuffer } from '@babylonjs/core'
import type Character from '@/babylon/character/character'
import type { PartyStateData } from '@/network/messageIfs'
import { PERSONAL_LIGHT_COLOR } from '@/babylon/scene/lighting/lightConfig'
import {
    ACTOR_CONTACT_SHADOW_OPACITY,
    actorContactShadowFalloffShader,
    actorContactShadowRadius,
} from '@/babylon/world/actorContactShadowProfile'

const PARTY_LIGHT_LIMIT = 4
const PARTY_LIGHT_RADIUS = 2.7
const PARTY_LIGHT_STRENGTH = 0.34
const PARTY_LIGHT_COLOR = Color3.Lerp(Color3.White(), PERSONAL_LIGHT_COLOR, 0.35)
const PLUGIN_NAME = 'PartyLighting'
const sourceNames = Array.from({length: PARTY_LIGHT_LIMIT}, (_, index) => ({
    light: 'partyLightSource' + index,
    contact: 'partyLightContact' + index,
}))
const sourceUniforms = sourceNames.flatMap(({light, contact}) => [
    {name: light, size: 4, type: 'vec4'},
    {name: contact, size: 2, type: 'vec2'},
])
type PartyLightSource = {light: Vector4, contact: Vector2}
const sceneSources = new WeakMap<Scene, PartyLightSource[]>()

export function initializePartyLighting(scene: Scene) {
    sceneSources.set(scene, sourceNames.map(() => ({light: Vector4.Zero(), contact: Vector2.Zero()})))
}

export function updatePartyLighting(scene: Scene, strength: number, playerId: number | undefined, worldId: number,
    members: PartyStateData['members'] | undefined, characters: ReadonlyMap<number, Character>) {
    const sources = sceneSources.get(scene)!
    let count = 0
    if (strength > 0 && playerId != null && members) {
        for (const member of members) {
            if (member.id === playerId || member.worldId !== worldId) continue
            const character = characters.get(member.id)
            const model = character?.model
            if (!character?.insideView || !model?.initialized || !model.node.isEnabled()) continue
            const position = model.node.getAbsolutePosition()
            const source = sources[count++]
            source.light.set(position.x, position.y + character.getModelHeight() * 0.45, position.z,
                strength * PARTY_LIGHT_STRENGTH)
            const radius = actorContactShadowRadius(character.getBoxSize())
            source.contact.set(position.y, 1 / (radius * radius))
            if (count === PARTY_LIGHT_LIMIT) break
        }
    }
    for (let index = count; index < sources.length; index++) sources[index].light.w = 0
}

export function addPartyLighting(material: Material | null | undefined) {
    if (!(material instanceof PBRBaseMaterial || material instanceof StandardMaterial)) return
    if ('disableLighting' in material && material.disableLighting) return
    const sources = sceneSources.get(material.getScene())
    if (sources && !material.pluginManager?.getPlugin(PLUGIN_NAME)) new PartyLighting(material, sources)
}

const fragmentDefinitions = `
    ${actorContactShadowFalloffShader}

    float partyLightDiffuse(vec4 source, vec2 contact, vec3 position, vec3 normal, float surfaceUp) {
        if (source.w <= 0.0) return 0.0;
        vec3 delta = source.xyz - position;
        float distanceSquared = dot(delta, delta);
        float rangeSquared = ${PARTY_LIGHT_RADIUS ** 2};
        if (distanceSquared >= rangeSquared) return 0.0;
        float falloff = 1.0 - smoothstep(0.36, rangeSquared, distanceSquared);
        float facing = max(0.0, dot(normal, delta) * inversesqrt(max(distanceSquared, 0.01)));
        // A little fill on the darker side keeps silhouettes and faces readable.
        float diffuse = source.w * falloff * mix(0.35, 1.0, facing);
        float heightFromFeet = abs(position.y - contact.x);
        if (surfaceUp > 0.55 && heightFromFeet < 0.35) {
            float radiusSquared = dot(delta.xz, delta.xz) * contact.y;
            float contactShade = actorContactShadowFalloff(radiusSquared)
                * smoothstep(0.55, 0.9, surfaceUp) * (1.0 - smoothstep(0.08, 0.35, heightFromFeet));
            // Only occlude this source's fill; the main lights have already lit the surface.
            diffuse *= 1.0 - ${ACTOR_CONTACT_SHADOW_OPACITY} * contactShade;
        }
        return diffuse;
    }

    vec3 partyLightAtSurface(vec3 position, vec3 normal, float surfaceUp) {
        if (${sourceNames[0].light}.w <= 0.0) return vec3(0.0);
        float light = 0.0;
        ${sourceNames.map(({light, contact}) => `light = max(light, partyLightDiffuse(${light}, ${contact}, position, normal, surfaceUp));`).join('\n')}
        const vec3 tint = vec3(${PARTY_LIGHT_COLOR.asArray().map(channel => channel.toFixed(4)).join(', ')});
        return light * tint;
    }
`

class PartyLighting extends MaterialPluginBase {
    constructor(material: Material, private readonly sources: PartyLightSource[]) {
        super(material, PLUGIN_NAME, 300)
        this.registerForExtraEvents = true
        this._enable(true)
    }

    getClassName() {
        return PLUGIN_NAME
    }

    getUniforms() {
        return {
            ubo: sourceUniforms,
            fragment: `
                #ifndef UNIFORMBUFFERS
                    ${sourceUniforms.map(({name, type}) => `uniform ${type} ${name};`).join('\n')}
                #endif
            `,
        }
    }

    hardBindForSubMesh(uniformBuffer: UniformBuffer) {
        // Frozen materials and thin-instance batches still need moving light positions.
        const count = this.sources[0].light.w > 0 ? this.sources.length : 1
        for (let index = 0; index < count; index++) {
            const {light, contact} = this.sources[index]
            const names = sourceNames[index]
            uniformBuffer.updateFloat4(names.light, light.x, light.y, light.z, light.w)
            if (light.w > 0) uniformBuffer.updateFloat2(names.contact, contact.x, contact.y)
        }
    }

    getCustomCode(shaderType: string): Record<string, string> | null {
        if (shaderType !== 'fragment') return null
        if (this._material instanceof PBRBaseMaterial) {
            return {
                CUSTOM_FRAGMENT_DEFINITIONS: fragmentDefinitions,
                CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
                    #ifndef UNLIT
                        vec3 partyLightAlbedo = mix(surfaceAlbedo, baseColor, 0.3);
                        finalDiffuse += partyLightAlbedo * ambientOcclusionForDirectDiffuse
                            * partyLightAtSurface(vPositionW, normalW, geometricNormalW.y);
                    #endif
                `,
            }
        }
        return {
            CUSTOM_FRAGMENT_DEFINITIONS: fragmentDefinitions,
            CUSTOM_FRAGMENT_BEFORE_FOG: `
                color.rgb += baseColor.rgb * diffuseColor * baseAmbientColor * partyLightAtSurface(vPositionW, normalW, normalW.y);
            `,
        }
    }
}
