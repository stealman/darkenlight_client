import { Mesh, PBRMaterial, Scene, SceneLoader, TransformNode, Vector3 } from '@babylonjs/core'
import { EquipCbItem } from '@/babylon/item/codebook/equipCbItem'
import { EquipItemType } from '@/babylon/item/equipManager'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { EquipSlotModelsCb } from '@/data/items/item'

export const PrimitiveWeaponModels = [
    new EquipCbItem(EquipSlotModelsCb.PRIMITIVE_SPEAR.modelId, 'primitive-spear', Vector3.Zero(), Vector3.One(), new Vector3(-0.09, 0.86, -0.16), null),
    new EquipCbItem(EquipSlotModelsCb.PRIMITIVE_SWORD.modelId, 'primitive-sword', Vector3.Zero(), Vector3.One(), new Vector3(0.09, 0.72, -0.17), null),
    new EquipCbItem(EquipSlotModelsCb.PRIMITIVE_AXE.modelId, 'primitive-axe', Vector3.Zero(), Vector3.One(), new Vector3(-0.31, 0.55, 0.08), null),
    new EquipCbItem(EquipSlotModelsCb.PRIMITIVE_MACE.modelId, 'primitive-mace', Vector3.Zero(), Vector3.One(), new Vector3(0, 0.62, 0), null),
    new EquipCbItem(EquipSlotModelsCb.PRIMITIVE_BOW.modelId, 'primitive-bow', Vector3.Zero(), Vector3.One(), null, null),
]

export const PrimitiveShieldModel = new EquipCbItem(
    EquipSlotModelsCb.PRIMITIVE_SHIELD.modelId, 'primitive-shield', Vector3.Zero(), Vector3.One(), null, null,
)

export function registerMonsterEquipmentModels(map: Map<number, EquipItemType>, scene: Scene) {
    let loading: Promise<void> | undefined
    const load = () => loading ??= loadModels().catch(error => {
        loading = undefined
        throw error
    })
    const types = [...PrimitiveWeaponModels, PrimitiveShieldModel].map(data => new EquipItemType(data, load))
    for (const type of types) map.set(type.id, type)

    async function loadModels() {
        const url = modelAssetUrl('/models/equip/monsters/primitive weapons 3d model.glb', scene)
        const result = await SceneLoader.ImportMeshAsync('', '', url, scene)
        if (scene.isDisposed) return
        const root = result.meshes[0]
        try {
            const sources = types.map(type => {
                const source = result.meshes.find(mesh => mesh.name === type.cbData.model)
                if (!(source instanceof Mesh)) throw new Error(`Missing mesh ${type.cbData.model} in ${url}`)
                return source
            })
            const material = sources[0].material as PBRMaterial
            // The merged meshes have baked normals. Light those normals on both visible sides.
            material.twoSidedLighting = false
            // Use the game's local light falloff and keep the wood and stone diffuse under direct light.
            material.useGLTFLightFalloff = false
            material.usePhysicalLightFalloff = false
            material.metallic = 0.25
            material.directIntensity = 1.5
            const parent = new TransformNode('monsterEquipmentSources', scene)
            for (const [index, type] of types.entries()) {
                if (type.mesh) continue
                const source = sources[index]
                const data = type.cbData
                // Discard the display layout in the GLB and use the mesh's grip as its origin.
                source.rotationQuaternion = null
                type.initializeMesh(parent, source, null, data.pos, Vector3.Zero(), data.scale)
            }
        } finally {
            root.dispose()
        }
    }
}
