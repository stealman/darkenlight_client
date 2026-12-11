import { loadAssetContainerAsync, Mesh, PBRMaterial, Scene, Texture, TransformNode, Vector3, VertexData } from '@babylonjs/core'
import { EquipBatchMesh, EquipItemType } from '@/babylon/item/equipManager'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import type { EquipCbItem } from './equipCbItem'

const swordPath = '/models/equip/weapons/swords/'
const metals = new Map([
    [0, 'steel'], [1, 'pyroxide'], [2, 'geonite'],
    [3, 'mythril'], [4, 'chaotite'], [6, 'silver'],
])
const sceneMaterials = new WeakMap<Scene, {
    normal: Texture
    metallicRoughness: Texture
    materials: Map<string, PBRMaterial>
}>()

export function loadMedievalSwordMeshes(scene: Scene) {
    return loadAssetContainerAsync(modelAssetUrl(`${swordPath}medieval-swords.glb`, scene), scene, {
        pluginOptions: { gltf: { skipMaterials: true } },
    })
}

export function getMedievalSwordMaterial(scene: Scene, materialIndex = 0): PBRMaterial {
    const texture = (file: string) => new Texture(modelAssetUrl(swordPath + file, scene), scene, { invertY: false })
    let source = sceneMaterials.get(scene)
    if (!source) {
        const normal = texture('normal.jpg')
        const metallicRoughness = texture('metallic-roughness.jpg')
        normal.gammaSpace = false
        metallicRoughness.gammaSpace = false
        source = {normal, metallicRoughness, materials: new Map()}
        sceneMaterials.set(scene, source)
    }

    const metal = metals.get(materialIndex) ?? 'steel'
    const existing = source.materials.get(metal)
    if (existing) return existing

    const material = new PBRMaterial(`medievalSword-${metal}`, scene)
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

export function registerMedievalSwordModels(map: Map<number, EquipItemType>, scene: Scene, models: EquipCbItem[]) {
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
                mesh.material = getMedievalSwordMaterial(scene, index)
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
        const container = await loadMedievalSwordMeshes(scene)
        try {
            if (scene.isDisposed) return
            const sources = types.map(type => {
                const source = container.meshes.find(mesh => mesh.name === type.cbData.model)
                if (!(source instanceof Mesh)) throw new Error(`Missing medieval sword mesh ${type.cbData.model}`)
                return source
            })
            const material = getMedievalSwordMaterial(scene)
            const parent = new TransformNode('medievalSwordSources', scene)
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
