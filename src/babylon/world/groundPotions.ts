import { Mesh, PBRMaterial, Scene, SceneLoader, Vector2 } from '@babylonjs/core'
import { EquipBatchMesh } from '@/babylon/item/equipManager'
import { Materials } from '@/babylon/materials'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'

// Each atlas cell covers all four bottle sizes, including the liquid surface.
// glTF UVs start at the top left. The fourth size is reserved for the next tier.
const contents = [
    {firstId: 1031, offset: new Vector2(0, 0)}, // empty
    {firstId: 1011, offset: new Vector2(1, 0)}, // mana
    {firstId: 1021, offset: new Vector2(0, 1)}, // stamina
    {firstId: 1001, offset: new Vector2(1, 1)}, // healing
]

export function groundPotion(resourceId: number) {
    for (const {firstId, offset} of contents) {
        const size = resourceId - firstId + 1
        if (size >= 1 && size <= 4) return {size, offset}
    }
}

export async function loadPotionMeshes(scene: Scene) {
    const glb = modelAssetUrl('/models/resources/potions.glb', scene)
    const result = await SceneLoader.ImportMeshAsync('', '', glb, scene)
    const meshes = new Map<number, Mesh>()
    if (scene.isDisposed) return meshes

    const atlas = modelAssetUrl('/models/resources/potions.png', scene)
    const material = Materials.getPBRCustomMaterialFrom(scene, 'ground-potions', '', atlas, .5, .5, false, {
        metallic: .12, roughness: .31, directIntensity: .55, environmentIntensity: .5,
    }, false)
    material.albedoTexture!.hasAlpha = true
    material.useAlphaFromAlbedoTexture = true
    material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND
    // The liquid and its surface draw before the translucent shoulders in each mesh.
    material.forceDepthWrite = true
    material.Fragment_Before_FinalColorComposition(`
        float rim = pow(1.0 - clamp(dot(normalW, viewDirectionW), 0.0, 1.0), 3.0);
        finalEmissive += surfaceAlbedo * 0.34 + vec3(0.16, 0.21, 0.27) * rim;
    `)

    for (const source of result.meshes) {
        const size = /^Potion_([1-4])$/.exec(source.name)?.[1]
        if (!size || !(source instanceof Mesh)) continue
        const batch = new EquipBatchMesh('ground-potion-' + size, scene)
        // Merge bakes the glTF root conversion into the vertices, but copies the source winding setting.
        const orientation = batch.sideOrientation
        Mesh.MergeMeshes([source], true, undefined, batch)
        batch.sideOrientation = orientation
        batch.material = material
        batch.isPickable = false
        batch.receiveShadows = true
        batch.setEnabled(false)
        meshes.set(Number(size), batch)
    }
    result.meshes[0].dispose()
    return meshes
}
