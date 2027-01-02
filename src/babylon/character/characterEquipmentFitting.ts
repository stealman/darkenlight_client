import { Matrix, Mesh, Quaternion, SceneLoader, SerializationHelper, Vector3, VertexData } from '@babylonjs/core'
import type { Scene, ShadowGenerator } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { ArmorWeathering, chainSoot, type ArmorWeatheringSettings } from '@/babylon/item/armorWeathering'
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
    weatheringFor: (modelId: number) => ArmorWeatheringSettings | undefined
}

const scenes = new WeakMap<Scene, Map<CharacterGender, FittedEquipment>>()
const loading = new WeakMap<Scene, Map<CharacterGender, Promise<void>>>()
const fittedMaterials = new WeakMap<PBRCustomMaterial, PBRCustomMaterial>()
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

export function getCharacterArmorWeathering(scene: Scene, gender: CharacterGender, modelId: number) {
    return scenes.get(scene)?.get(gender)?.weatheringFor(modelId)
}

async function loadCharacterEquipmentFitting(scene: Scene, gender: CharacterGender, previewOverride?: ArmorWeatheringSettings) {
    const url = gender === 'F' ? '/admin-utils/equipment-modifiers-female.json' : '/admin-utils/equipment-modifiers.json'
    const response = await fetch(url, { cache: 'no-store' })
    if (!response.ok) throw new Error('Could not load character equipment fitting')
    const config: EquipmentFitting = await response.json()
    const [armor, { EquipManager, EquipItemType, EquipItem }, { Lights }, { Settings }, { createFittedArmorMaterial, fittedArmorStyle }] = await Promise.all([
        import('@/babylon/item/codebook/armorsModelsCb'), import('@/babylon/item/equipManager'),
        import('@/babylon/scene/lights'), import('@/settings/settings'), import('./characterMaterial'),
    ])
    const { TEXTURED_ARMOR_ASSETS, ArmorModelsCb, LeatherArmorAssets, createLeatherArmorMaterial, fittedArmorParts } = armor
    const soot = !previewOverride && Settings.isDetalLevelHigh() ? chainSoot(() => Settings.isDetalLevelHigh()) : undefined
    const weatheringFor = (id: number) => previewOverride ?? (soot && armor.chainArmorModels.has(id) ? soot : undefined)
    const fitted = new Set([...Object.keys(config.equipment), ...Object.keys(config.pauldrons)].map(Number))
    const sources = new Map<number, EquipItemType>()
    await Promise.all([...fitted].filter(id => id >= 1000).map(async id => {
        const asset = TEXTURED_ARMOR_ASSETS.get(id)
        const base = EquipManager.getItemType(id)
        if (!asset || !base?.mesh) throw new Error(`Equipment source ${id} is unavailable`)
        const femaleLeather = gender === 'F' && id === ArmorModelsCb.LEATHER_ARMOR_MALE.id
        const part = fittedArmorParts.get(id)
        const style = part && fittedArmorStyle(armor.chainArmorModels.has(id) ? 'mail' : 'plate', gender)
        const file = style ? `${style}-${part}.glb`
            : femaleLeather ? LeatherArmorAssets.female.modelFile
            : asset.modelFile.split('?')[0]
        const data = await loadRawArmorGeometry(scene, file)
        // Keep the existing normalized sources for monsters and ground items.
        const type = new EquipItemType(base.cbData)
        const mesh = new Mesh(`character-equipment-${gender}-${id}`, scene)
        data.applyToMesh(mesh)
        if (style) {
            const surface = createFittedArmorMaterial(scene, style)
            surface.name = mesh.name
            mesh.material = surface
        } else {
            mesh.material = femaleLeather
                ? createLeatherArmorMaterial(scene, 'female-armor-leather', LeatherArmorAssets.female)
                : base.mesh.material
        }
        const weathering = weatheringFor(id)
        const plate = id === EquipSlotModelsCb.ARMOR_PLATE.modelId && Settings.isShadowsEnabled()
        if (weathering || plate) {
            const source = mesh.material as PBRCustomMaterial
            const shared = source === base.mesh.material
            let material = shared ? fittedMaterials.get(source) : undefined
            if (!material) {
                material = source
                if (shared) {
                    // Character batches share textures and atlas UV code with the base equipment.
                    material = SerializationHelper.Instanciate(() => new PBRCustomMaterial(source.name + '-fitted', scene), source)
                    material.name = source.name + '-fitted'
                    material.AddAttribute('uvc')
                    Object.assign(material.CustomParts, source.CustomParts)
                    fittedMaterials.set(source, material)
                }
                if (weathering) ArmorWeathering.forEquipment(material, weathering, id, mesh.getBoundingInfo().boundingBox)
                if (plate) {
                    trackPlateShadow(material, Lights.personalShadow, () => {
                        const root = Lights.personalLight.parent
                        const items = EquipManager.equippedItems.get(type)
                        if (!root || !items) return
                        for (const item of items) {
                            if (item instanceof EquipItem && item.parent.getMasterNode()?.parent === root) return item
                        }
                    })
                }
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
        if (replacesTorso) Lights.personalShadow?.backFaceCasters?.add(mesh)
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
    variants.set(gender, { config, sources, weatheringFor })
}

// The lower plates overlap in light space. When the personal shadow map skips a
// frame, sample the same rigid pose that was drawn into it, even mid-stride.
function trackPlateShadow(material: PBRCustomMaterial, shadow: ShadowGenerator, findPlayer: () => EquipItem | undefined) {
    const pose = Matrix.Identity()
    const map = shadow.getShadowMap()
    if (!map) return
    let currentPose: Matrix | undefined
    const capture = map.onBeforeRenderObservable.add(() => {
        currentPose = findPlayer()?.attachmentWorldMatrix ?? undefined
        if (currentPose) pose.copyFrom(currentPose)
    })
    material.onDisposeObservable.addOnce(() => map.onBeforeRenderObservable.remove(capture))
    material.AddUniform('plateShadowPose', 'mat4', pose)
    material.AddUniform('platePivot', 'vec4', null)
    material.onBindObservable.add(() => {
        // Match the exact float32 translation of this thin instance, leaving other wearers alone.
        const m = currentPose?.m
        const effect = material.getEffect()
        if (m && shadow.getDarkness() < 1) effect.setFloat4('platePivot', m[12], m[13], m[14], 1)
        else effect.setFloat4('platePivot', 0, 0, 0, 0)
    })
    const project = (slot: number) => `
        vPositionFromLight${slot} = lightMatrix${slot} * savedPosition;
        #ifdef USE_REVERSE_DEPTHBUFFER
            vDepthMetric${slot} = (-vPositionFromLight${slot}.z + light${slot}.depthValues.x) / light${slot}.depthValues.y;
        #else
            vDepthMetric${slot} = (vPositionFromLight${slot}.z + light${slot}.depthValues.x) / light${slot}.depthValues.y;
        #endif
    `
    // The personal spot is the first light indoors and follows the sun outdoors.
    material.Vertex_MainEnd(`
        ${material.CustomParts.Vertex_MainEnd ?? ''}
        #if defined(THIN_INSTANCES) && defined(SHADOWS)
            if (all(equal(world3, platePivot))) {
                vec4 savedPosition = world * plateShadowPose * vec4(position, 1.0);
                #if defined(SPOTLIGHT0) && defined(SHADOW0)
                    ${project(0)}
                #elif defined(DIRLIGHT0) && defined(SPOTLIGHT1) && defined(SHADOW1)
                    ${project(1)}
                #endif
            }
        #endif
    `)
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
