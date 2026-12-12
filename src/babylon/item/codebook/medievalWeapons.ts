import { loadAssetContainerAsync, Mesh, PBRMaterial, Scene, Texture, TransformNode, Vector3, VertexData } from '@babylonjs/core'
import { EquipBatchMesh, EquipItemType } from '@/babylon/item/equipManager'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import type { EquipCbItem } from './equipCbItem'

export type MedievalWeaponSet = 'swords' | 'axes' | 'maces'

const equipmentPath = '/models/equip/weapons/'
const metals = new Map([
    [0, 'steel'], [1, 'pyroxide'], [2, 'geonite'],
    [3, 'mythril'], [4, 'chaotite'], [6, 'silver'],
])
type WeaponSetMaterials = {
    normal: Texture
    metallicRoughness: Texture
    materials: Map<string, PBRMaterial>
}
const sceneMaterials = new WeakMap<Scene, Partial<Record<MedievalWeaponSet, WeaponSetMaterials>>>()

export function loadMedievalWeaponMeshes(scene: Scene, set: MedievalWeaponSet) {
    return loadAssetContainerAsync(modelAssetUrl(`${equipmentPath}${set}/medieval-${set}.glb`, scene), scene, {
        pluginOptions: { gltf: { skipMaterials: true } },
    })
}

export function getMedievalWeaponMaterial(scene: Scene, set: MedievalWeaponSet, materialIndex = 0): PBRMaterial {
    const texture = (file: string) => new Texture(modelAssetUrl(`${equipmentPath}${set}/${file}`, scene), scene, { invertY: false })
    let sets = sceneMaterials.get(scene)
    if (!sets) {
        sets = {}
        sceneMaterials.set(scene, sets)
    }
    let source = sets[set]
    if (!source) {
        const normal = texture('normal.jpg')
        const metallicRoughness = texture('metallic-roughness.jpg')
        normal.gammaSpace = false
        metallicRoughness.gammaSpace = false
        source = {normal, metallicRoughness, materials: new Map()}
        sets[set] = source
    }

    const metal = metals.get(materialIndex) ?? 'steel'
    const existing = source.materials.get(metal)
    if (existing) return existing

    const material = new PBRMaterial(`medieval-${set}-${metal}`, scene)
    material.albedoTexture = texture(`${metal}.jpg`)
    material.bumpTexture = source.normal
    material.invertNormalMapX = !scene.useRightHandedSystem
    material.invertNormalMapY = scene.useRightHandedSystem
    material.forceIrradianceInFragment = true
    material.metallicTexture = source.metallicRoughness
    material.useRoughnessFromMetallicTextureAlpha = false
    material.useRoughnessFromMetallicTextureGreen = true
    material.useMetallnessFromMetallicTextureBlue = true
    material.backFaceCulling = false
    material.twoSidedLighting = false
    material.usePhysicalLightFalloff = false
    material.metallic = 1
    material.roughness = 1
    material.directIntensity = 1.5
    material.environmentIntensity = 1.2
    source.materials.set(metal, material)
    return material
}

export function registerMedievalWeaponModels(map: Map<number, EquipItemType>, scene: Scene, set: MedievalWeaponSet, models: EquipCbItem[]) {
    let loading: Promise<void> | undefined
    const load = () => loading ??= loadModels().catch(error => {
        loading = undefined
        throw error
    })
    const types = models.map(data => {
        const base = new EquipItemType(data, load, false)
        const batches = new Map<number, EquipItemType>()
        for (const [index, metal] of metals) {
            if (index === 0) continue
            const batch = new EquipItemType(data, async () => {
                await load()
                if (scene.isDisposed) return
                const source = base.mesh!
                const mesh = new EquipBatchMesh(`${data.model}-${metal}`, scene)
                // Independent thin-instance buffers need independent geometry/VAO state.
                VertexData.ExtractFromMesh(source, true, true).applyToMesh(mesh)
                mesh.material = getMedievalWeaponMaterial(scene, set, index)
                batch.weaponTipInMesh = base.weaponTipInMesh
                batch.initializeBatchMesh(source.parent as TransformNode, mesh)
            }, false)
            batches.set(index, batch)
        }
        base.materialBatches = batches
        map.set(data.id, base)
        return base
    })

    async function loadModels() {
        const container = await loadMedievalWeaponMeshes(scene, set)
        try {
            if (scene.isDisposed) return
            const sources = types.map(type => {
                const source = container.meshes.find(mesh => mesh.name === type.cbData.model)
                if (!(source instanceof Mesh)) throw new Error(`Missing medieval weapon mesh ${type.cbData.model}`)
                return source
            })
            const material = getMedievalWeaponMaterial(scene, set)
            const parent = new TransformNode(`medieval-${set}-sources`, scene)
            for (const [index, type] of types.entries()) {
                if (type.mesh) continue
                const source = sources[index]
                source.rotationQuaternion = null
                const data = type.cbData
                type.initializeMesh(parent, source, material, data.pos, Vector3.Zero(), data.scale)
            }
        } finally {
            container.dispose()
        }
    }
}
