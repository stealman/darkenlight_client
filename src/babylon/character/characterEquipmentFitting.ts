import { Matrix, Mesh, Quaternion, SceneLoader, SerializationHelper, Vector3, VertexData } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { ArmorWeathering, type ArmorWeatheringSettings } from '@/babylon/item/armorWeathering'
import type { EquipItem, EquipItemType, EquipModelModifier } from '@/babylon/item/equipManager'
import { EquipItemSlots, EquipSlotModelsCb } from '@/data/items/item'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import type { CharacterGender } from './characterAppearance'

type Vector = { x: number, y: number, z: number }
type Transform = { position: Vector, rotation: Vector, scale: Vector }
interface EquipmentFitting {
    equipment: Record<string, Transform>
    pauldrons: Record<string, { left: Transform, right: Transform }>
    weaponAttachment?: { correction: number[] }
    hair: Transform
}

interface FittedEquipment {
    config: EquipmentFitting
    sources: Map<number, EquipItemType>
    weathering?: ArmorWeatheringSettings
}

const scenes = new WeakMap<Scene, Map<CharacterGender, FittedEquipment>>()
const loading = new WeakMap<Scene, Map<CharacterGender, Promise<void>>>()
const previewMaterials = new WeakMap<PBRCustomMaterial, PBRCustomMaterial>()
const vector = ({ x, y, z }: Vector) => new Vector3(x, y, z)
const matrix = (value: Transform) => Matrix.Compose(vector(value.scale), Quaternion.FromEulerVector(vector(value.rotation)), vector(value.position))
const weaponGripRotation = Matrix.RotationY(Math.PI)

export function getCharacterWeaponScale(scene: Scene, modelId: number) {
    return scenes.get(scene)?.get('M')?.config.equipment[modelId]?.scale
}

export function getCharacterHairFitting(scene: Scene, gender: CharacterGender): EquipModelModifier {
    const fitting = scenes.get(scene)?.get(gender)?.config.hair
    return fitting
        ? {position: vector(fitting.position), rotation: vector(fitting.rotation), scale: vector(fitting.scale)}
        : {position: Vector3.Zero(), rotation: Vector3.Zero(), scale: Vector3.One()}
}

export function getCharacterWeaponAttachmentMatrix(modifier: Matrix, correction: Matrix | null) {
    const local = weaponGripRotation.multiply(modifier)
    return correction ? local.multiply(correction) : local
}

export async function loadRawArmorGeometry(scene: Scene, file: string) {
    const container = await SceneLoader.LoadAssetContainerAsync('', modelAssetUrl('/models/equip/armors/' + file, scene), scene)
    try {
        const meshes = container.meshes.filter(mesh => mesh instanceof Mesh && mesh.getTotalVertices() > 0 && !mesh.skeleton)
        if (meshes.length !== 1) throw new Error(`Expected one rigid armor mesh in ${file}`)
        return VertexData.ExtractFromMesh(meshes[0] as Mesh, true, true)
    } finally {
        container.dispose()
    }
}

export function preloadCharacterEquipmentFitting(scene: Scene, gender: CharacterGender = 'M', weathering?: ArmorWeatheringSettings): Promise<void> {
    let variants = loading.get(scene)
    if (!variants) { variants = new Map(); loading.set(scene, variants) }
    let promise = variants.get(gender)
    if (!promise) {
        promise = loadCharacterEquipmentFitting(scene, gender, weathering)
        variants.set(gender, promise)
    }
    return promise
}

export function getCharacterEquipmentSources(scene: Scene): EquipItemType[] {
    return [...(scenes.get(scene)?.values() ?? [])].flatMap(({sources}) => [...sources.values()])
}

export function getArmorPreviewWeathering(scene: Scene, gender: CharacterGender) {
    return scenes.get(scene)?.get(gender)?.weathering
}

async function loadCharacterEquipmentFitting(scene: Scene, gender: CharacterGender, weathering?: ArmorWeatheringSettings) {
    const url = gender === 'F' ? '/admin-utils/equipment-modifiers-female.json' : '/admin-utils/equipment-modifiers.json'
    const response = await fetch(url, { cache: 'no-store' })
    if (!response.ok) throw new Error('Could not load character equipment fitting')
    const config: EquipmentFitting = await response.json()
    const [armor, { EquipManager, EquipItemType }, { Lights }, { Settings }, { createWardrobeSurface }] = await Promise.all([
        import('@/babylon/item/codebook/armorsModelsCb'), import('@/babylon/item/equipManager'),
        import('@/babylon/scene/lights'), import('@/settings/settings'), import('./characterMaterial'),
    ])
    const { TEXTURED_ARMOR_ASSETS, ArmorModelsCb, LeatherArmorAssets, createLeatherArmorMaterial, maleArmorFiles } = armor
    const fitted = new Set([...Object.keys(config.equipment), ...Object.keys(config.pauldrons)].map(Number))
    const sources = new Map<number, EquipItemType>()
    await Promise.all([...fitted].filter(id => id >= 1000).map(async id => {
        const asset = TEXTURED_ARMOR_ASSETS.get(id)
        const base = EquipManager.getItemType(id)
        if (!asset || !base?.mesh) throw new Error(`Equipment source ${id} is unavailable`)
        const femaleLeather = gender === 'F' && id === ArmorModelsCb.LEATHER_ARMOR_MALE.id
        const femaleFile = id === 1000 ? 'female-armor-plate.glb' : id === 2000 ? 'female-armor-chain.glb'
            : femaleLeather ? LeatherArmorAssets.female.modelFile : undefined
        const maleFile = gender === 'M' ? maleArmorFiles.get(id) : undefined
        const fittedFile = gender === 'F' ? femaleFile : maleFile
        const data = await loadRawArmorGeometry(scene, fittedFile ?? asset.modelFile.split('?')[0])
        // Keep the existing normalized sources for monsters and ground items.
        const type = new EquipItemType(base.cbData)
        const mesh = new Mesh(`character-equipment-${gender}-${id}`, scene)
        data.applyToMesh(mesh)
        if (maleFile) {
            const surface = createWardrobeSurface(scene, armor.chainArmorModels.has(id) ? 'mail-male' : 'plate-male')
            surface.name = mesh.name
            // Mirroring the right pauldron reverses winding, not the outward normals.
            surface.twoSidedLighting = false
            surface.AddAttribute('uvc')
            surface.Vertex_Definitions('attribute vec2 uvc;')
            surface.Vertex_Before_PositionUpdated('uvUpdated += uvc * 0.25;')
            mesh.material = surface
        } else {
            mesh.material = femaleLeather
                ? createLeatherArmorMaterial(scene, 'female-armor-leather', LeatherArmorAssets.female)
                : base.mesh.material
        }
        if (weathering) {
            const source = mesh.material as PBRCustomMaterial
            const shared = source === base.mesh.material
            let material = shared ? previewMaterials.get(source) : undefined
            if (!material) {
                material = source
                if (shared) {
                    // Character batches share textures and atlas UV code with the base equipment.
                    material = SerializationHelper.Instanciate(() => new PBRCustomMaterial(source.name + '-preview', scene), source)
                    material.name = source.name + '-preview'
                    material.AddAttribute('uvc')
                    Object.assign(material.CustomParts, source.CustomParts)
                    previewMaterials.set(source, material)
                }
                ArmorWeathering.forEquipment(material, weathering, id, mesh.getBoundingInfo().boundingBox)
            }
            mesh.material = material
        }
        mesh.parent = base.mesh.parent
        mesh.receiveShadows = true
        mesh.alwaysSelectAsActiveMesh = true
        mesh.setEnabled(false)
        type.mesh = mesh
        // A fitted BODY replaces the skinned torso. Only this character batch
        // needs its silhouette in the actor shadow maps, not the pickup mesh.
        const replacesTorso = EquipSlotModelsCb.getById(id)?.slot === EquipItemSlots.BODY
        type.castsShadows = replacesTorso || base.castsShadows
        type.sunShadowEnabled = type.castsShadows && !Settings.isDetailLevelMedium()
        Lights.registerDynamicLightMesh(mesh)
        if (type.castsShadows) {
            Lights.addShadowCaster(mesh, true, false, replacesTorso, true, (position, rangeSquared) => {
                if (Settings.isDetailLevelMedium() && !Lights.indoor && !type.hasOutdoorShadowCaster()) return false
                for (const item of EquipManager.equippedItems.get(type) ?? []) {
                    if (Vector3.DistanceSquared(position, item.position) <= rangeSquared) return true
                }
                return false
            }, true, type.sunShadowEnabled)
        }
        sources.set(id, type)
    }))
    let variants = scenes.get(scene)
    if (!variants) { variants = new Map(); scenes.set(scene, variants) }
    variants.set(gender, { config, sources, weathering })
}

export function applyCharacterEquipmentFitting(scene: Scene, slot: string, item: EquipItem, gender: CharacterGender = 'M') {
    const state = scenes.get(scene)?.get(gender)
    const id = item.type.id
    if (!state) throw new Error(`Missing character equipment fitting for ${gender}`)
    if (slot === 'WEAPON') {
        const fitting = state.config.equipment[id]
        const modifier = fitting ? matrix(fitting) : Matrix.Identity()
        const correction = state.config.weaponAttachment ? Matrix.FromArray(state.config.weaponAttachment.correction) : null
        item.attachUsingFullBoneTransform(getCharacterWeaponAttachmentMatrix(modifier, correction), false)
        return
    }
    const fitting = slot === 'LEFT_PAULDRON' || slot === 'RIGHT_PAULDRON'
        ? state.config.pauldrons[id]?.[slot === 'LEFT_PAULDRON' ? 'left' : 'right']
        : state.config.equipment[id]
    const source = state.sources.get(id)
    if (!fitting || !source) throw new Error(`Missing ${gender} fitting for ${slot} model ${id}`)
    item.type = source
    item.attachUsingFullBoneTransform(matrix(fitting))
}
