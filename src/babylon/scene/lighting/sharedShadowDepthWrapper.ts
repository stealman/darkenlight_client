import { ShadowDepthWrapper, type ShadowGenerator, type SubMesh } from '@babylonjs/core'

type Variant = {defines: string[], owner: ShadowGenerator}

function matches(variant: Variant, defines: string[]) {
    if (variant.defines.length !== defines.length) return false
    for (let i = 0; i < defines.length; i++) if (variant.defines[i] !== defines[i]) return false
    return true
}

// Babylon gives every (submesh, generator) pair a new shader token. Use the
// same cache entry for identical depth passes. Each light still gets its own
// draw wrapper by pass ID, and binds its own uniforms and render target.
export class SharedShadowDepthWrapper extends ShadowDepthWrapper {
    private readonly variants = new WeakMap<SubMesh, Map<ShadowGenerator, Variant>>()

    override isReadyForSubMesh(sub: SubMesh, defines: string[], light: ShadowGenerator, instances: boolean, pass: number) {
        let entries = this.variants.get(sub)
        if (!entries) this.variants.set(sub, entries = new Map())
        let variant = entries.get(light)
        if (!variant || !matches(variant, defines)) {
            // A changed filter or bias can repurpose the owner's cache entry.
            // Reassign its followers when their passes next request readiness.
            if (variant?.owner === light) {
                for (const [other, current] of entries) if (current === variant) entries.delete(other)
            }
            variant = undefined
            for (const current of entries.values()) {
                if (matches(current, defines)) {
                    variant = current
                    break
                }
            }
            variant ??= {defines, owner: light}
            entries.set(light, variant)
        }
        return super.isReadyForSubMesh(sub, defines, variant.owner, instances, pass)
    }

    override getEffect(sub: SubMesh | null, light: ShadowGenerator, pass: number) {
        const owner = sub && this.variants.get(sub)?.get(light)?.owner
        return super.getEffect(sub, owner ?? light, pass)
    }
}
