import { Mesh, PBRMaterial, Scene, SceneLoader, TransformNode, Vector3 } from '@babylonjs/core'
import { EquipItemType } from '@/babylon/item/equipManager'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import type { EquipCbItem } from './equipCbItem'

// A set of named meshes sharing one material embedded in the GLB.
export function registerEmbeddedEquipment(map: Map<number, EquipItemType>, scene: Scene, file: string,
                                          models: EquipCbItem[], configureMaterial?: (material: PBRMaterial) => void) {
    let loading: Promise<void> | undefined
    const load = () => loading ??= loadModels().catch(error => {
        loading = undefined
        throw error
    })
    const types = models.map(data => new EquipItemType(data, load))
    for (const type of types) map.set(type.id, type)

    async function loadModels() {
        const url = modelAssetUrl('/models/equip/' + file, scene)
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
            configureMaterial?.(material)
            const parent = new TransformNode(file + '-sources', scene)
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
