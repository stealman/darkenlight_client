import { Material, PBRMaterialDefines } from '@babylonjs/core'
import type { Scene, Vector2, Vector4 } from '@babylonjs/core'
import { configureMobReveals, forEachMobReveal, MobReveals } from '../screenReveal'
import type { PBRCustomMaterial } from '@babylonjs/materials'

const byScene = new WeakMap<Scene, MobReveals>()

export function treeMobReveals(scene: Scene) {
    let reveals = byScene.get(scene)
    if (!reveals) {
        reveals = new MobReveals()
        byScene.set(scene, reveals)
    }
    return reveals
}

export const TREE_REVEAL_COVERAGE = `
    float treeRevealCoverage(vec4 reveal, float feather) {
        float gap = reveal.w - gl_FragCoord.z * sign(reveal.w);
        if (reveal.z <= 0.0 || gap <= 0.0) return 1.0;
        vec2 pixelOffset = gl_FragCoord.xy - reveal.xy;
        float radiusSquared = dot(pixelOffset, pixelOffset) * reveal.z;
        if (radiusSquared >= 1.0) return 1.0;
        float radius = sqrt(radiusSquared);
        float opacity = 0.20 + 0.40 * smoothstep(0.0, 0.90, radius) + 0.40 * smoothstep(0.75, 1.0, radius);
        return mix(1.0, opacity, smoothstep(0.0, max(feather * .7, 1e-7), gap));
    }
`

export function configureTreeReveal(material: PBRCustomMaterial, player: Vector4, target: Vector4,
                                    feather: Vector2, opacity: string) {
    // Queue as transparent but keep opaque PBR lighting. Supply the actual alpha at the end.
    material.customShaderNameResolve = (...args) => {
        const defines = args[4]
        if (defines instanceof PBRMaterialDefines) defines.ALPHABLEND = false
        return material.Builder(...args)
    }
    material.useSpecularOverAlpha = false
    material.useRadianceOverAlpha = false
    material.transparencyMode = Material.MATERIAL_ALPHABLEND
    material.alpha = .999
    material.forceDepthWrite = true
    material.AddUniform('treeReveal', 'vec4', player)
    material.AddUniform('treeTargetReveal', 'vec4', target)
    material.AddUniform('treeRevealFeather', 'vec2', feather)
    configureMobReveals(material, treeMobReveals(material.getScene()))
    material.Fragment_Before_FragColor(`
        #ifndef SM_NORMALBIAS
        float coverage = min(treeRevealCoverage(treeReveal, treeRevealFeather.x),
            treeRevealCoverage(treeTargetReveal, treeRevealFeather.y));
        ${forEachMobReveal('coverage = min(coverage, treeRevealCoverage(mobCircle, mobInfo.x));')}
        finalColor.a = ${opacity} * coverage;
        #endif
    `)
}
