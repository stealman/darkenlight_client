import { MaterialPluginBase, PBRBaseMaterial, StandardMaterial } from '@babylonjs/core'
import type { AbstractEngine, Color3, Light, Material, Scene, SubMesh, UniformBuffer, Vector3 } from '@babylonjs/core'
import { Settings } from '@/settings/settings'
import { STATIC_SHADER_LIGHT_LIMITS } from './lightConfig'
import type { StaticLightingHost } from './staticLighting'

const hosts = new WeakMap<Scene, StaticLightingHost>()
const name = 'StaticShaderLighting'
const layouts = STATIC_SHADER_LIGHT_LIMITS.map(limit => {
    const slots = Array.from({length: limit}, (_, i) => ({
        pos: `staticPos${i}`, cone: `staticCone${i}`, tint: `staticTint${i}`,
    }))
    const ubo = slots.flatMap(slot => Object.values(slot).map(name => ({name, size: 4, type: 'vec4'})))
    const fragment = `#ifndef UNIFORMBUFFERS\n${ubo.map(u => `uniform vec4 ${u.name};`).join('\n')}\n#endif`
    return {slots, uniforms: {ubo, fragment}}
})

export function initializeStaticShaderLighting(scene: Scene, host: StaticLightingHost) {
    hosts.set(scene, host)
}

export function addStaticShaderLighting(material: Material | null | undefined) {
    if (!(material instanceof PBRBaseMaterial || material instanceof StandardMaterial)) return
    if (('disableLighting' in material && material.disableLighting) || material.pluginManager?.getPlugin(name)) return
    if (hosts.has(material.getScene())) new StaticShaderLighting(material)
}

class StaticShaderLighting extends MaterialPluginBase {
    private readonly layout = layouts[Settings.detailLevel.level - 1]
    private lastBuffer?: UniformBuffer
    private lastRenderId = -1
    private readonly lastLights: Light[] = []
    private empty = false

    constructor(material: Material) {
        super(material, name, 320)
        this.registerForExtraEvents = true
        this._enable(true)
    }

    getUniforms() {
        return this.layout.uniforms
    }

    private write(buffer: UniformBuffer, index: number, position: Vector3, height: number, range: number,
                  direction: Vector3, cutoff: number, color: Color3, intensity: number) {
        const slot = this.layout.slots[index]
        buffer.updateFloat4(slot.pos, position.x, position.y + height, position.z, range)
        buffer.updateFloat4(slot.cone, direction.x, direction.y, direction.z, cutoff)
        buffer.updateFloat4(slot.tint, color.r * intensity, color.g * intensity, color.b * intensity, 0)
    }

    hardBindForSubMesh(buffer: UniformBuffer, scene: Scene, _engine: AbstractEngine, subMesh: SubMesh) {
        const host = hosts.get(scene)!
        const slots = this.layout.slots
        const lights = subMesh.getRenderingMesh().lightSources
        const partial = lights.length < host.staticLightSlots.length + (host.indoor ? 1 : 2)
        // Only a material UBO retains values across binds. A shared material
        // can alternate between actors with different subsets of spotlights.
        if (buffer.useUbo) {
            const renderId = scene.getRenderId()
            if (buffer === this.lastBuffer) {
                if (this.empty && !partial && !host.shaderLights.length) return
                if (this.lastRenderId === renderId && this.lastLights.length === lights.length
                    && this.matchesLights(lights)) return
            }
            this.lastBuffer = buffer
            this.lastRenderId = renderId
            this.lastLights.length = lights.length
            for (let i = 0; i < lights.length; i++) this.lastLights[i] = lights[i]
        } else {
            this.lastBuffer = undefined
        }
        let count = 0
        for (const source of host.shaderLights) {
            if (source.shaderIntensity <= 0 || count === slots.length) continue
            let intensity = source.shaderIntensity
            // A mesh missing the spot needs both portions of a crossfade.
            for (const slot of host.staticLightSlots) {
                if (slot.source === source && !lights.includes(slot.light)) intensity += slot.light.intensity
            }
            this.write(buffer, count++, source.position, source.profile.height, source.shaderRange,
                source.shaderDirection, source.shaderCutoff, source.profile.color, intensity)
        }
        // Actors and trees use a smaller light list. Fill only spare uniforms.
        if (partial) {
            for (const slot of host.staticLightSlots) {
                if (count === slots.length) break
                const light = slot.light
                if (!slot.source || light.intensity <= 0 || lights.includes(light) || slot.source.shaderIntensity > 0) continue
                this.write(buffer, count++, light.position, 0, light.range, light.direction,
                    Math.cos(light.angle / 2), light.diffuse, light.intensity)
            }
        }
        // The first zero range terminates the packed list, including on frozen materials.
        if (count < slots.length) buffer.updateFloat4(slots[count].pos, 0, 0, 0, 0)
        this.empty = count === 0
    }

    private matchesLights(lights: Light[]) {
        for (let i = 0; i < lights.length; i++) if (lights[i] !== this.lastLights[i]) return false
        return true
    }

    getCustomCode(shaderType: string): Record<string, string> | null {
        if (shaderType !== 'fragment') return null
        // Babylon queries injection points in super(), before instance fields exist.
        const layout = this.layout ?? layouts[Settings.detailLevel.level - 1]
        const definitions = `
            vec3 staticSpot(vec3 p, vec3 n, vec4 source, vec4 cone, vec3 tint) {
                vec3 delta = source.xyz - p;
                float d2 = dot(delta, delta);
                if (d2 >= source.w * source.w) return vec3(0.);
                float dist = sqrt(max(d2, 0.00001));
                vec3 L = delta / dist;
                float angle = max(0., dot(-L, cone.xyz));
                if (angle < cone.w) return vec3(0.);
                return tint * (max(0., dot(n, L)) * angle * (1. - dist / source.w));
            }
            vec3 staticDiffuse(vec3 p, vec3 n) {
                vec3 sum = vec3(0.);
                ${layout.slots.map(({pos, cone, tint}) => `
                    if (${pos}.w <= 0.) return sum;
                    sum += staticSpot(p, n, ${pos}, ${cone}, ${tint}.rgb);
                `).join('')}
                return sum;
            }
        `
        if (this._material instanceof PBRBaseMaterial) {
            return {
                CUSTOM_FRAGMENT_DEFINITIONS: definitions,
                CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
                    #ifndef UNLIT
                        finalDiffuse += mix(surfaceAlbedo.rgb, baseColor.rgb, 0.25) * ambientOcclusionForDirectDiffuse
                            * (vLightingIntensity.x / PI) * staticDiffuse(vPositionW, normalW);
                    #endif
                `,
            }
        }
        return {
            CUSTOM_FRAGMENT_DEFINITIONS: definitions,
            CUSTOM_FRAGMENT_BEFORE_FOG: `
                color.rgb += baseColor.rgb * diffuseColor * baseAmbientColor * staticDiffuse(vPositionW, normalW);
            `,
        }
    }
}
