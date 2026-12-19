import { Color3, MaterialPluginBase, PBRBaseMaterial, StandardMaterial, Vector4 } from '@babylonjs/core'
import type { Material, Scene, UniformBuffer, Vector3 } from '@babylonjs/core'

const PLUGIN_NAME = 'ImpactLighting'
const FLASH_MS = 125
const FLASH_RADIUS = 3.6
const LIGHTNING_TINT = new Color3(0.51, 0.71, 1)
const sourceNames = ['impactLight0', 'impactLight1', 'impactLight2']
const lightUniforms = sourceNames.flatMap(name => [name, `${name}Tint`].map(name => ({name, size: 4, type: 'vec4'})))
type LightSlot = {source: Vector4, tint: Color3, generation: number}
const hasIntensity = (slot: LightSlot) => slot.source.w > 0
const sceneLights = new WeakMap<Scene, LightSlot[]>()

function lightsFor(scene: Scene) {
    let lights = sceneLights.get(scene)
    if (!lights) {
        lights = sourceNames.map(() => ({source: Vector4.Zero(), tint: LIGHTNING_TINT.clone(), generation: 0}))
        sceneLights.set(scene, lights)
    }
    return lights
}

export function createImpactFlash(scene: Scene, position: Vector3, strength: number, tint = LIGHTNING_TINT) {
    const lights = lightsFor(scene)
    const slot = lights.reduce((dimmest, candidate) => candidate.source.w < dimmest.source.w ? candidate : dimmest)
    const generation = ++slot.generation
    const peak = 1.65 * strength
    slot.source.set(position.x, position.y + 0.12, position.z, peak)
    slot.tint.copyFrom(tint)
    return {
        update(age: number) {
            if (slot.generation !== generation) return
            const remaining = Math.min(1, Math.max(0, (FLASH_MS - age) / (FLASH_MS - 16)))
            slot.source.w = peak * remaining * remaining
        },
        dispose() {
            if (slot.generation === generation) slot.source.w = 0
        },
    }
}

export function addImpactLighting(material: Material | null | undefined) {
    if (!(material instanceof PBRBaseMaterial || material instanceof StandardMaterial)) return
    if ('disableLighting' in material && material.disableLighting) return
    if (!material.pluginManager?.getPlugin(PLUGIN_NAME)) new ImpactLighting(material, lightsFor(material.getScene()))
}

const definitions = `
    float impactDiffuse(vec4 source, vec3 position, vec3 normal) {
        if (source.w <= 0.0) return 0.0;
        vec3 delta = source.xyz - position;
        float distanceSquared = dot(delta, delta);
        const float rangeSquared = ${FLASH_RADIUS ** 2};
        if (distanceSquared >= rangeSquared) return 0.0;
        float falloff = 1.0 - distanceSquared / rangeSquared;
        float incidence = max(0.0, dot(delta, normal) * inversesqrt(max(distanceSquared, 0.01)));
        return source.w * falloff * falloff * mix(0.24, 1.0, incidence);
    }

    vec3 impactLightAtSurface(vec3 position, vec3 normal) {
        vec3 light = ${sourceNames.map(name => `${name}Tint.rgb * impactDiffuse(${name}, position, normal)`).join(' + ')};
        return light * min(1.0, 2.4 / max(0.01, max(light.r, max(light.g, light.b))));
    }
`

class ImpactLighting extends MaterialPluginBase {
    private clearedBuffer?: UniformBuffer

    constructor(material: Material, private readonly lights: LightSlot[]) {
        super(material, PLUGIN_NAME, 310)
        this.registerForExtraEvents = true
        this._enable(true)
    }

    getClassName() {
        return PLUGIN_NAME
    }

    getUniforms() {
        return {
            ubo: lightUniforms,
            fragment: `#ifndef UNIFORMBUFFERS\n${lightUniforms.map(({name}) => `uniform vec4 ${name};`).join('\n')}\n#endif`,
        }
    }

    hardBindForSubMesh(buffer: UniformBuffer) {
        const idle = !this.lights.some(hasIntensity)
        if (idle && this.clearedBuffer === buffer) return
        this.clearedBuffer = idle && buffer.useUbo ? buffer : undefined
        // Frozen and instanced materials still need the current flash values on every bind.
        for (let i = 0; i < this.lights.length; i++) {
            const {source: {x, y, z, w}, tint} = this.lights[i]
            const name = sourceNames[i]
            buffer.updateFloat4(name, x, y, z, w)
            if (w > 0) buffer.updateFloat4(`${name}Tint`, tint.r, tint.g, tint.b, 0)
        }
    }

    getCustomCode(shaderType: string): Record<string, string> | null {
        if (shaderType !== 'fragment') return null
        if (this._material instanceof PBRBaseMaterial) {
            return {
                CUSTOM_FRAGMENT_DEFINITIONS: definitions,
                CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
                    #ifndef UNLIT
                        finalDiffuse += mix(surfaceAlbedo, baseColor, 0.25) * ambientOcclusionForDirectDiffuse
                            * impactLightAtSurface(vPositionW, normalW);
                    #endif
                `,
            }
        }
        return {
            CUSTOM_FRAGMENT_DEFINITIONS: definitions,
            CUSTOM_FRAGMENT_BEFORE_FOG: `
                color.rgb += baseColor.rgb * diffuseColor * baseAmbientColor * impactLightAtSurface(vPositionW, normalW);
            `,
        }
    }
}
