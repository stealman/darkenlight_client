import { Geometry, Mesh, Vector2, VertexBuffer, type Scene } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { loadActorTemplate } from '@/babylon/loadActorTemplate'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { ArmorWeathering, type ArmorWeatheringSettings } from '@/babylon/item/armorWeathering'
import { greavesStyles, greavesWeatheringSeed } from '@/babylon/item/codebook/greaves'
import { EquipManager } from '@/babylon/item/equipManager'
import { ActiveMeshFreezer } from '@/babylon/scene/activeMeshFreezer'
import { getArmorPreviewWeathering } from './characterEquipmentFitting'
import type { ClothingColors } from '@game/character/characterAppearance'
import { addClothingDyes, createWardrobeSurface, getCharacterBodyMaterial, setClothingColors } from './characterMaterial'
import { addCharacterEnvironment, CharacterEnvironment } from './characterEnvironment'
import type { CharacterGender } from './characterAppearance'
import type { GuardUniform } from '@game/npc/guardUniform'
import { isNpcRobeBodyType, NpcRobeBodyTypes, type NpcRobeBodyType } from '@game/npc/npcRobe'

export type Outfit = 'equipment' | 'tunic' | NpcRobeBodyType | GuardUniform
const wardrobes = new WeakMap<Scene, Map<CharacterGender, Map<string, Geometry>>>()
const materials = new WeakMap<Scene, Map<string, PBRCustomMaterial>>()
const offsets = new WeakMap<Mesh, Vector2>()
// The BODY attachment supplies the torso. Cache one skinned remainder per
// source (base body or leg garment, gender and LOD), shared by all cuirasses.
const withoutTorso = new WeakMap<Geometry, Geometry>()

function bodyWithoutTorso(source: Geometry, gender: CharacterGender) {
    const cached = withoutTorso.get(source)
    if (cached && !cached.isDisposed()) return cached
    const positions = source.getVerticesData(VertexBuffer.PositionKind)!
    const indices = source.getIndices()!
    const female = gender === 'F'
    const center = female ? 0.115 : -0.046
    const shoulder = female ? 0.41 : 0.54
    const collar = female ? 4.98 : 5.04
    const waist = 3.46
    const joints = source.getVerticesData(VertexBuffer.MatricesIndicesKind)!
    const weights = source.getVerticesData(VertexBuffer.MatricesWeightsKind)!
    // Hands hang below the waist. Separate them from trousers by their
    // arm joints, not by the width of a particular boot or thigh plate.
    const sleeves = new Int8Array(source.getTotalVertices())
    for (let i = 0; i < sleeves.length; i++) {
        const y = positions[3 * i + 1], z = positions[3 * i + 2]
        if (Math.abs(z) < shoulder) continue
        for (let k = 4 * i; k < 4 * i + 4; k++) {
            if (y >= 4 || (joints[k] >= 2 && joints[k] <= 7 && weights[k] > 0.1)) {
                sleeves[i] = Math.sign(z)
                break
            }
        }
    }

    // Split in bind space. A coarse face can touch both neck and shoulder.
    // Give each opening its own short overlap so no triangle bridges the chest.
    const remap = new Int32Array(source.getTotalVertices())
    const vertices: number[] = []
    const faces: number[] = []
    const points: number[] = []
    const seams: number[] = []
    function section(inside: (i: number, y: number) => boolean, end: (y: number, z: number) => [number, number]) {
        remap.fill(-1)
        const keep = (i: number) => inside(i, positions[3 * i + 1])
        for (let i = 0; i < indices.length; i += 3) {
            if (!keep(indices[i]) && !keep(indices[i + 1]) && !keep(indices[i + 2])) continue
            for (let j = i; j < i + 3; j++) {
                const index = indices[j]
                if (remap[index] < 0) {
                    const x = positions[3 * index], y = positions[3 * index + 1], z = positions[3 * index + 2]
                    if (inside(index, y)) points.push(x, y, z)
                    else {
                        seams.push(vertices.length)
                        points.push(center + (x - center) * 0.48, ...end(y, z))
                    }
                    remap[index] = vertices.push(index) - 1
                }
                faces.push(remap[index])
            }
        }
    }

    section((i, y) => y <= waist && !sleeves[i], (_, z) => [waist + 0.12, z * 0.7])
    section((i, y) => y >= collar && !sleeves[i], (_, z) => [collar - 0.16, z * 0.45])
    for (const side of [-1, 1]) {
        section(i => sleeves[i] === side,
            y => [Math.max(4.21, Math.min(4.91, y)), side * (shoulder - 0.12)])
    }

    const result = new Geometry(source.id + '-without-torso', source.getScene())
    result.setVerticesData(VertexBuffer.PositionKind, new Float32Array(points))
    for (const kind of source.getVerticesDataKinds()) {
        if (kind === VertexBuffer.PositionKind) continue
        const input = source.getVerticesData(kind)!
        const size = source.getVertexBuffer(kind)!.getSize()
        const data = new Float32Array(vertices.length * size)
        for (let i = 0; i < vertices.length; i++) {
            for (let k = 0; k < size; k++) data[i * size + k] = input[vertices[i] * size + k]
        }
        // The inner ends follow the Body joint (0), even when their source
        // triangle also carried arm or head weights.
        if (kind === VertexBuffer.MatricesIndicesKind || kind === VertexBuffer.MatricesWeightsKind) {
            for (const i of seams) {
                data.fill(0, i * size, (i + 1) * size)
                if (kind === VertexBuffer.MatricesWeightsKind) data[i * size] = 1
            }
        }
        result.setVerticesData(kind, data, false, size)
    }
    result.setIndices(faces)
    withoutTorso.set(source, result)
    return result
}

function wardrobeMaterial(scene: Scene, style?: string, weathering?: ArmorWeatheringSettings) {
    const maleRobe = style === 'sun-robe-male'
    const key = !style || style === 'tunic' || style === 'sun-robe' ? 'wardrobe' : style
    let cache = materials.get(scene)
    if (!cache) { cache = new Map(); materials.set(scene, cache) }
    const cached = cache.get(key)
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
    if (key !== 'wardrobe' && !maleRobe) addClothingDyes(material, 'wardrobe')
    addCharacterEnvironment(material)
    material.onBindObservable.add(mesh => {
        const offset = offsets.get(mesh as Mesh)
        if (offset) material.getEffect().setVector2('garmentTile', offset)
    })
    cache.set(key, material)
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

    setClothing(colors?: ClothingColors) {
        setClothingColors(this.mesh, colors)
    }

    setBreastplate(covered: boolean) {
        this.covered = covered
        this.updateMesh()
    }

    private updateMesh() {
        const geometry = this.covered ? bodyWithoutTorso(this.selected, this.gender) : this.selected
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
        const weathering = outfit === 'equipment' && modelId ? getArmorPreviewWeathering(scene, this.gender) : undefined
        const fitted = (style === 'plate' || style === 'mail') && this.gender === 'M'
        this.selectedMaterial = wardrobeMaterial(scene, fitted ? style + '-male' : maleRobe ? 'sun-robe-male' : style, weathering)
        this.updateMesh()
        if (outfit === 'equipment' && modelId) {
            const tile = EquipManager.getItemType(modelId)!.cbData.resolveMaterialAtlasIndex(materialIndex)
            const columns = fitted ? 4 : 8
            this.offset.set((tile % 4) / columns, (3 - Math.floor(tile / 4)) / columns)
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
        this.setClothing()
        this.covered = false
        this.reset()
    }
}
