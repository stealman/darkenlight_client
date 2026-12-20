import { Mesh, Texture, Vector2, VertexBuffer, type Geometry, type Scene } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { loadActorTemplate } from '@/babylon/loadActorTemplate'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { EquipSlotModelsCb } from '@/data/items/item'
import { EquipManager } from '@/babylon/item/equipManager'
import { ActiveMeshFreezer } from '@/babylon/scene/activeMeshFreezer'
import { createCharacterMaterial, getCharacterBodyMaterial } from './characterMaterial'
import type { CharacterGender } from './characterAppearance'

export type Outfit = 'player' | 'npc' | 'watch' | 'robe' | 'tunic'
const trousers = new Map([
    [EquipSlotModelsCb.LEGS_PLATE.modelId, 'plate'],
    [EquipSlotModelsCb.CHAIN_GREAVES.modelId, 'mail'],
    [EquipSlotModelsCb.LEATHER_GREAVES.modelId, 'leather'],
])
const wardrobes = new WeakMap<Scene, Map<CharacterGender, Map<string, Geometry>>>()
const materials = new WeakMap<Scene, PBRCustomMaterial>()
const plateMaterials = new WeakMap<Scene, PBRCustomMaterial>()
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

function wardrobeMaterial(scene: Scene, plate = false) {
    const cache = plate ? plateMaterials : materials
    const cached = cache.get(scene)
    if (cached) return cached
    const material = new PBRCustomMaterial(plate ? 'wardrobe-plate' : 'wardrobe', scene)
    createCharacterMaterial(scene, material.name, '/models/human/wardrobe.jpg', material)
    if (plate) {
        // UV2 stays fixed when UV1 moves between material colours. Only the
        // metal needs the cuirass lighting (direct 1.5, environment 1.2).
        const detail = (path: string) => {
            const texture = new Texture(path, scene, { invertY: false })
            texture.gammaSpace = false
            texture.coordinatesIndex = 1
            texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE
            return texture
        }
        material.bumpTexture = detail('/models/human/plate_normal.png')
        material.metallicTexture = detail('/models/human/plate_mr.png')
        material.metallic = 0.75
        material.useMetallnessFromMetallicTextureBlue = true
        material.useRoughnessFromMetallicTextureAlpha = false
        material.useRoughnessFromMetallicTextureGreen = true
        material.Fragment_Before_FinalColorComposition(`
            #if defined(REFLECTIVITY) && !defined(UNLIT)
                float metal = surfaceMetallicOrReflectivityColorMap.b;
                finalDiffuse *= 1.0 + 2.0 * metal;
                finalEmissive *= 1.0 - metal;
                #ifdef SPECULARTERM
                    finalSpecularScaled *= 1.0 + 2.0 * metal;
                #endif
                #ifdef REFLECTION
                    finalIrradiance *= 1.0 + 0.6 * metal;
                    finalRadianceScaled *= 1.0 + 0.6 * metal;
                #endif
            #endif
        `)
    }
    // Each material family occupies one quadrant. Skin and civilian outfits
    // are in the fixed top-left quadrant. Only the garment moves between tiles.
    material.AddUniform('garmentTile', 'vec2', null)
    material.Vertex_Before_PositionUpdated(`
        #ifdef UV1
            if (max(uvUpdated.x, uvUpdated.y) > 0.5) uvUpdated += garmentTile;
        #endif
    `)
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
    private readonly base: Geometry
    private readonly offset = Vector2.Zero()

    private selected: Geometry
    private covered = false

    constructor(private readonly mesh: Mesh, private readonly gender: CharacterGender) {
        this.selected = this.base = mesh.geometry!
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
        const scene = this.mesh.getScene()
        this.mesh.material = this.selected === this.base
            ? getCharacterBodyMaterial(scene, this.gender)
            : wardrobeMaterial(scene, this.selected === wardrobes.get(scene)?.get(this.gender)?.get('plate'))
        ActiveMeshFreezer.invalidate()
    }

    apply(outfit: Outfit, modelId?: number, materialIndex = 0): boolean {
        const style = outfit === 'player' ? modelId && trousers.get(modelId) : outfit
        const scene = this.mesh.getScene()
        const geometry = style && wardrobes.get(scene)?.get(this.gender)?.get(style)
        if (!geometry) {
            this.reset()
            return false
        }
        this.selected = geometry
        this.updateMesh()
        if (outfit === 'player' && modelId) {
            const tile = EquipManager.getItemType(modelId)!.cbData.resolveMaterialAtlasIndex(materialIndex)
            this.offset.set((tile % 4) / 8, (3 - Math.floor(tile / 4)) / 8)
        } else this.offset.set(0, 0)
        offsets.set(this.mesh, this.offset)
        return true
    }

    reset() {
        this.selected = this.base
        this.updateMesh()
        offsets.delete(this.mesh)
    }

    clear() {
        this.covered = false
        this.reset()
    }
}
