import { Mesh, Vector2, VertexBuffer, type Geometry, type Scene } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { loadActorTemplate } from '@/babylon/loadActorTemplate'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { ArmorWeathering, type ArmorWeatheringSettings } from '@/babylon/item/armorWeathering'
import { greavesStyles, greavesWeatheringSeed } from '@/babylon/item/codebook/greaves'
import { EquipManager } from '@/babylon/item/equipManager'
import { ActiveMeshFreezer } from '@/babylon/scene/activeMeshFreezer'
import { getCharacterArmorWeathering } from './characterEquipmentFitting'
import { createWardrobeSurface, getCharacterBodyMaterial } from './characterMaterial'
import { addCharacterEnvironment, CharacterEnvironment } from './characterEnvironment'
import type { CharacterGender } from './characterAppearance'
import type { GuardUniform } from '@game/npc/guardUniform'
import { isNpcRobeBodyType, NpcRobeBodyTypes, type NpcRobeBodyType } from '@game/npc/npcRobe'

export type Outfit = 'equipment' | 'tunic' | NpcRobeBodyType | GuardUniform
const wardrobes = new WeakMap<Scene, Map<CharacterGender, Map<string, Geometry>>>()
const materials = new WeakMap<Scene, PBRCustomMaterial>()
const leatherMaterials = new WeakMap<Scene, PBRCustomMaterial>()
const plateMaterials = new WeakMap<Scene, PBRCustomMaterial>()
const mailMaterials = new WeakMap<Scene, PBRCustomMaterial>()
const maleRobeMaterials = new WeakMap<Scene, PBRCustomMaterial>()
const offsets = new WeakMap<Mesh, Vector2>()
const underArmor = new WeakMap<Geometry, Geometry>()

// The rigid breastplate covers only the core of the torso. Taper the shirt
// inside it while preserving the original neck, sleeves and waistband.
// Never edit the geometry shared with an unequipped character.
function underBreastplate(source: Geometry, gender: CharacterGender) {
    const cached = underArmor.get(source)
    if (cached && !cached.isDisposed()) return cached
    const fitted = source.copy(source.id + '-under-armor')
    const positions = fitted.getVerticesData(VertexBuffer.PositionKind)!
    const center = gender === 'F' ? 0.115 : -0.046
    for (let i = 0; i < positions.length; i += 3) {
        const y = positions[i + 1], z = Math.abs(positions[i + 2])
        const weight = Math.min(1, (y - 3.42) / 0.32, (4.96 - y) / 0.32, (0.62 - z) / 0.23)
        if (weight <= 0) continue
        positions[i] += (center - positions[i]) * weight * 0.26
        positions[i + 2] *= 1 - weight * 0.1
    }
    fitted.setVerticesData(VertexBuffer.PositionKind, positions)
    underArmor.set(source, fitted)
    return fitted
}

function wardrobeMaterial(scene: Scene, style?: string, weathering?: ArmorWeatheringSettings) {
    const mail = style === 'mail'
    const plate = style === 'plate'
    const leather = style === 'leather'
    const maleRobe = style === 'sun-robe-male'
    const cache = plate ? plateMaterials : mail ? mailMaterials : leather ? leatherMaterials : maleRobe ? maleRobeMaterials : materials
    const cached = cache.get(scene)
    if (cached) return cached
    const material = createWardrobeSurface(scene, style)
    // Skin and boots use fixed UVs above the robe tiles in the compact atlas.
    // In the shared wardrobe, dyed armor also occupies the other quadrants.
    const dyedRegion = maleRobe ? 'uvUpdated.y >= 0.5' : 'max(uvUpdated.x, uvUpdated.y) > 0.5 || uvUpdated.y >= 0.375'
    material.AddUniform('garmentTile', 'vec2', null)
    material.Vertex_Before_PositionUpdated(`
        #ifdef UV1
            if (${dyedRegion}) uvUpdated += garmentTile;
        #endif
    `)
    if (weathering) {
        // Every garment tile stays outside the fixed skin and shirt quadrant.
        material.Fragment_Definitions(`
            #ifdef ALBEDO
                #define ARMOR_WEAR_MASK float(max(vAlbedoUV.x, vAlbedoUV.y) > 0.5)
            #else
                #define ARMOR_WEAR_MASK 0.0
            #endif
        `)
        ArmorWeathering.forGreaves(material, weathering, greavesWeatheringSeed)
    }
    addCharacterEnvironment(material)
    material.onBindObservable.add(mesh => {
        const offset = offsets.get(mesh as Mesh)
        if (offset) material.getEffect().setVector2('garmentTile', offset)
    })
    cache.set(scene, material)
    return material
}

export async function loadOutfits(scene: Scene, gender: CharacterGender) {
    const file = gender === 'F' ? 'wardrobe_female.glb' : 'wardrobe_male.glb'
    const source = await loadActorTemplate(modelAssetUrl('/models/human/' + file, scene), scene)
    const geometries = new Map<string, Geometry>()
    for (const mesh of source.meshes) {
        if (mesh instanceof Mesh && mesh.geometry) geometries.set(mesh.name, mesh.geometry)
    }
    let byGender = wardrobes.get(scene)
    if (!byGender) { byGender = new Map(); wardrobes.set(scene, byGender) }
    byGender.set(gender, geometries)
    wardrobeMaterial(scene)
}

// The active mesh, skeleton, animation groups and shadow registration survive
// a clothing change. The source containers own the immutable geometry.
export class CharacterOutfit {
    readonly environment?: CharacterEnvironment
    private readonly base: Geometry
    private readonly offset = Vector2.Zero()

    private selected: Geometry
    private selectedMaterial?: PBRCustomMaterial
    private covered = false

    constructor(private readonly mesh: Mesh, private readonly gender: CharacterGender) {
        this.selected = this.base = mesh.geometry!
        this.environment = CharacterEnvironment.forMesh(mesh)
    }

    setBreastplate(covered: boolean) {
        this.covered = covered
        this.updateMesh()
    }

    private updateMesh() {
        const geometry = this.covered ? underBreastplate(this.selected, this.gender) : this.selected
        if (this.mesh.geometry === geometry) return
        // Babylon keeps a smaller, still-valid index range when swapping
        // to a larger geometry. Rebuild the single submesh in both directions.
        this.mesh.releaseSubMeshes()
        geometry.applyToMesh(this.mesh)
        this.mesh.material = this.selectedMaterial ?? getCharacterBodyMaterial(this.mesh.getScene(), this.gender)
        ActiveMeshFreezer.invalidate()
    }

    apply(outfit: Extract<Outfit, string>, modelId?: number, materialIndex = 0): boolean {
        const robeTile = isNpcRobeBodyType(outfit) ? NpcRobeBodyTypes.indexOf(outfit) : -1
        const maleRobe = robeTile >= 0 && this.gender === 'M'
        const style = robeTile >= 0 ? 'sun-robe' : outfit === 'equipment' ? modelId && greavesStyles.get(modelId) : outfit
        const scene = this.mesh.getScene()
        const geometry = style && wardrobes.get(scene)?.get(this.gender)?.get(style)
        if (!geometry) {
            this.reset()
            return false
        }
        this.selected = geometry
        const weathering = outfit === 'equipment' ? getCharacterArmorWeathering(scene, this.gender) : undefined
        this.selectedMaterial = wardrobeMaterial(scene, maleRobe ? 'sun-robe-male' : style, weathering)
        this.updateMesh()
        if (outfit === 'equipment' && modelId) {
            const tile = EquipManager.getItemType(modelId)!.cbData.resolveMaterialAtlasIndex(materialIndex)
            this.offset.set((tile % 4) / 8, (3 - Math.floor(tile / 4)) / 8)
        } else this.offset.set(robeTile >= 0 ? robeTile / (maleRobe ? 4 : 8) : 0, 0)
        offsets.set(this.mesh, this.offset)
        return true
    }

    reset() {
        this.selected = this.base
        this.selectedMaterial = undefined
        this.updateMesh()
        offsets.delete(this.mesh)
    }

    clear() {
        this.covered = false
        this.reset()
    }
}
