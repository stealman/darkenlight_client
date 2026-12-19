import { Color3, MaterialPluginBase, PBRBaseMaterial, StandardMaterial, Vector2, Vector4 } from '@babylonjs/core'
import type { Material, Scene, UniformBuffer, Vector3 } from '@babylonjs/core'
import type { BurningEffect } from '@/babylon/gfx/burningEffect'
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
const FIRE_LIGHT_LIMIT = 4
const FIRE_LIGHT_RADIUS = 2.1
const FIRE_LIGHT_STRENGTH = .82
const PLUGIN_NAME = 'PartyLighting'
function lightNames(prefix: string, count: number) {
    return Array.from({length: count}, (_, index) => ({
        light: prefix + 'Source' + index,
        contact: prefix + 'Contact' + index,
    }))
}
const partyNames = lightNames('partyLight', PARTY_LIGHT_LIMIT)
const fireNames = lightNames('burningLight', FIRE_LIGHT_LIMIT)
const sourceUniforms = [...partyNames, ...fireNames].flatMap(({light, contact}) => [
    {name: light, size: 4, type: 'vec4'},
    {name: contact, size: 2, type: 'vec2'},
])
function createSource() {
    return {light: Vector4.Zero(), contact: Vector2.Zero(), distanceSquared: 0}
}
type LightSource = ReturnType<typeof createSource>
type SceneSources = {party: LightSource[], fire: LightSource[]}
const sceneSources = new WeakMap<Scene, SceneSources>()

export function initializePartyLighting(scene: Scene) {
    sceneSources.set(scene, {party: partyNames.map(createSource), fire: fireNames.map(createSource)})
}

export function updatePartyLighting(scene: Scene, strength: number, playerId: number | undefined, worldId: number,
    members: PartyStateData['members'] | undefined, characters: ReadonlyMap<number, Character>) {
    const sources = sceneSources.get(scene)!.party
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

// Fire stays visible in daylight and never competes with party members for a light slot.
export function updateBurningLighting(scene: Scene, effects?: readonly BurningEffect[], focus?: Vector3) {
    const sources = sceneSources.get(scene)!.fire
    let count = 0
    if (effects) {
        for (const {target, lightIntensity} of effects) {
            if (lightIntensity <= 0) continue
            const {x, y, z} = target.pos
            const distanceSquared = focus ? (x - focus.x) ** 2 + (z - focus.z) ** 2 : 0
            let slot = count
            if (count === FIRE_LIGHT_LIMIT) {
                // Keep the nearest visible fires without sorting or allocating each frame.
                slot = 0
                for (let i = 1; i < count; i++) {
                    if (sources[i].distanceSquared > sources[slot].distanceSquared) slot = i
                }
                if (distanceSquared >= sources[slot].distanceSquared) continue
            } else count++
            const source = sources[slot]
            source.distanceSquared = distanceSquared
            const height = Math.min(1, Math.max(.4, target.getModelHeight() * .42))
            source.light.set(x, y + height, z, FIRE_LIGHT_STRENGTH * lightIntensity)
            const radius = actorContactShadowRadius(target.getBoxSize())
            source.contact.set(y, 1 / (radius * radius))
        }
    }
    for (let i = count; i < sources.length; i++) sources[i].light.w = 0
}

export function addPartyLighting(material: Material | null | undefined) {
    if (!(material instanceof PBRBaseMaterial || material instanceof StandardMaterial)) return
    if ('disableLighting' in material && material.disableLighting) return
    const sources = sceneSources.get(material.getScene())
    if (sources && !material.pluginManager?.getPlugin(PLUGIN_NAME)) new PartyLighting(material, sources)
}

function strongestLight(names: typeof partyNames, radius: number) {
    return names.map(({light, contact}) =>
        `light = max(light, partyLightDiffuse(${light}, ${contact}, position, normal, surfaceUp, ${(radius ** 2).toFixed(4)}));`
    ).join('\n')
}

const fragmentDefinitions = `
    ${actorContactShadowFalloffShader}

    float partyLightDiffuse(vec4 source, vec2 contact, vec3 position, vec3 normal, float surfaceUp, float rangeSquared) {
        if (source.w <= 0.0) return 0.0;
        vec3 delta = source.xyz - position;
        float distanceSquared = dot(delta, delta);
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
        vec3 resultLight = vec3(0.0);
        if (${partyNames[0].light}.w > 0.0) {
            float light = 0.0;
            ${strongestLight(partyNames, PARTY_LIGHT_RADIUS)}
            resultLight = light * vec3(${PARTY_LIGHT_COLOR.asArray().map(channel => channel.toFixed(4)).join(', ')});
        }
        if (${fireNames[0].light}.w > 0.0) {
            float light = 0.0;
            ${strongestLight(fireNames, FIRE_LIGHT_RADIUS)}
            resultLight += light * vec3(1.0, 0.43, 0.12);
        }
        return resultLight;
    }
`

class PartyLighting extends MaterialPluginBase {
    private clearedBuffer?: UniformBuffer

    constructor(material: Material, private readonly sources: SceneSources) {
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
        // A material UBO retains the two zero sentinels. Plain uniforms are
        // shared by effects and must still be written on every bind.
        const idle = this.sources.party[0].light.w === 0 && this.sources.fire[0].light.w === 0
        if (idle && this.clearedBuffer === uniformBuffer) return
        this.clearedBuffer = idle && uniformBuffer.useUbo ? uniformBuffer : undefined
        // Frozen materials and thin-instance batches still need moving light positions.
        this.bindSources(uniformBuffer, this.sources.party, partyNames)
        this.bindSources(uniformBuffer, this.sources.fire, fireNames)
    }

    private bindSources(uniformBuffer: UniformBuffer, sources: LightSource[], uniforms: typeof partyNames) {
        const count = sources[0].light.w > 0 ? sources.length : 1
        for (let index = 0; index < count; index++) {
            const {light, contact} = sources[index]
            const names = uniforms[index]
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
