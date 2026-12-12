import { Scene, TransformNode, Vector2, Vector3 } from '@babylonjs/core'
import { EquipItemType } from '@/babylon/item/equipManager'
import { EquipCbItem } from '@/babylon/item/codebook/equipCbItem'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { Materials } from '@/babylon/materials'
import { BASE_EQUIP_MATERIAL_PATH } from '@/babylon/item/codebook/armorsModelsCb'
import { EquipSlotModelsCb } from '@/data/items/item'
import { registerMedievalWeaponModels } from './medievalWeapons'
import { WAND_MATERIAL_ATLAS_TILES } from './weaponAtlasMaterials'

const matCrystalWandSize = new Vector2(4, 4)
const matPickaxeSize = new Vector2(4, 4)

// Change this when a weapon GLB is replaced. The URL revision prevents an
// installed PWA from combining a newly deployed shader with an old HTTP-cached model.
export const WEAPON_MODEL_CACHE_VERSION = '20260930-battlebow-v1'
const PICKAXE_ASSET_CACHE_VERSION = '20261103-silver-atlas-v1'

const wandMaterialAtlasIndices = new Map<number, number>(
    WAND_MATERIAL_ATLAS_TILES.map((tile, index) => [
        index, (matCrystalWandSize.y - 1 - Math.floor(tile / matCrystalWandSize.x)) * matCrystalWandSize.x + tile % matCrystalWandSize.x,
    ]),
)
// Silver uses materialId 7 (index 6); index 5 remains reserved for Diamond.
const pickaxeMaterialAtlasIndices = new Map([[0, 12], [1, 13], [2, 14], [3, 15], [4, 8], [6, 9]])

export const WeaponsCbManager = {
    BASE_WEAPONS_PATH: 'weapons/',
    sourceParents: new WeakMap<Scene, TransformNode>(),

    registerModels(map: Map<number, EquipItemType>, scene: Scene) {
        const loaders = [
            [WeaponModelsCb.CRYSTALWAND, this.initCrystalWand],
            [WeaponModelsCb.PICKAXE, this.initPickaxe],
        ] as const
        for (const [data, load] of loaders) {
            map.set(data.id, new EquipItemType(data, () => load.call(this, map, scene)))
        }
        registerMedievalWeaponModels(map, scene, 'swords', [WeaponModelsCb.LONGSWORD, WeaponModelsCb.BROADSWORD, WeaponModelsCb.GREATSWORD])
        registerMedievalWeaponModels(map, scene, 'axes', [WeaponModelsCb.HAND_AXE, WeaponModelsCb.BATTLE_AXE, WeaponModelsCb.GREATAXE, WeaponModelsCb.LARGE_BATTLE_AXE])
        registerMedievalWeaponModels(map, scene, 'maces', [WeaponModelsCb.LIGHT_MACE, WeaponModelsCb.WARMACE, WeaponModelsCb.WARHAMMER])
        registerMedievalWeaponModels(map, scene, 'polearms', [WeaponModelsCb.HUNTING_SPEAR, WeaponModelsCb.HALBERD])
        registerMedievalWeaponModels(map, scene, 'bows', [WeaponModelsCb.HUNTINGBOW, WeaponModelsCb.RECURVE_BOW, WeaponModelsCb.BATTLEBOW])
    },

    async initMelee(map: Map<number, EquipItemType>, scene: Scene) {
        this.registerModels(map, scene)
        for (const model of Object.values(WeaponModelsCb)) await map.get(model.id)?.loadMesh?.()
    },

    async initCrystalWand(map: Map<number, EquipItemType>, scene: Scene) {
        const material = Materials.getPBRCustomMaterialFrom(
            scene,
            'crystalWandMaterialAtlas',
            BASE_EQUIP_MATERIAL_PATH + this.BASE_WEAPONS_PATH,
            'crystalwand.jpg',
            1 / matCrystalWandSize.x,
            1 / matCrystalWandSize.y,
            false,
            { metallic: 0.25, roughness: 1, directIntensity: 1.5, environmentIntensity: 1 },
            false,
        )
        map.set(WeaponModelsCb.CRYSTALWAND.id, await this.getItem(map, scene, WeaponModelsCb.CRYSTALWAND, material))
    },

    async initPickaxe(map: Map<number, EquipItemType>, scene: Scene) {
        const material = Materials.getPBRCustomMaterialFrom(
            scene,
            'pickaxeMaterialAtlas',
            BASE_EQUIP_MATERIAL_PATH + this.BASE_WEAPONS_PATH,
            `pickaxe.jpg?v=${PICKAXE_ASSET_CACHE_VERSION}`,
            1 / matPickaxeSize.x,
            1 / matPickaxeSize.y,
            false,
            {
                metallic: 0.5,
                roughness: 0.9,
                directIntensity: 1.5,
                environmentIntensity: 1.2,
            },
            false,
        )
        material.backFaceCulling = false
        material.twoSidedLighting = false
        material.usePhysicalLightFalloff = false
        map.set(WeaponModelsCb.PICKAXE.id, await this.getItem(
            map, scene,
            WeaponModelsCb.PICKAXE,
            material,
            `pickaxe.glb?v=${PICKAXE_ASSET_CACHE_VERSION}`,
        ))
    },

    async getItem(map: Map<number, EquipItemType>, scene: Scene, data: EquipCbItem, material: PBRCustomMaterial, fileName = data.model + ".glb?v=" + WEAPON_MODEL_CACHE_VERSION): Promise<EquipItemType> {
        let parent = this.sourceParents.get(scene)
        if (!parent) {
            parent = new TransformNode("mobWeaponSources", scene)
            this.sourceParents.set(scene, parent)
        }
        const item = map.get(data.id) ?? new EquipItemType(data)
        await item.initializeMeshGlb(parent, scene, this.BASE_WEAPONS_PATH + fileName, material, data.pos, data.rot, data.scale)
        return item
    },

}

export const WeaponModelsCb = {
    LONGSWORD: new EquipCbItem(
        EquipSlotModelsCb.LONGSWORD.modelId,
        'longsword',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(0.005745, 1.100078, 0.001336),
        null,
    ),

    BROADSWORD: new EquipCbItem(
        EquipSlotModelsCb.BROADSWORD.modelId,
        'broadsword',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(-0.000241, 1.000369, 0.000892),
        null,
    ),

    GREATSWORD: new EquipCbItem(
        EquipSlotModelsCb.GREATSWORD.modelId,
        'greatsword',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(-0.001462, 1.226646, -0.000373),
        null,
    ),

    HAND_AXE: new EquipCbItem(
        EquipSlotModelsCb.HAND_AXE.modelId,
        'handaxe',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(-0.28609, 0.587673, 0.00063),
        null,
    ),

    BATTLE_AXE: new EquipCbItem(
        EquipSlotModelsCb.BATTLE_AXE.modelId,
        'battleaxe',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(-0.228442, 0.61315, 0.000682),
        null,
    ),

    GREATAXE: new EquipCbItem(
        EquipSlotModelsCb.GREATAXE.modelId,
        'greataxe',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(-0.213253, 0.551842, -0.00042),
        null,
    ),

    LARGE_BATTLE_AXE: new EquipCbItem(
        EquipSlotModelsCb.LARGE_BATTLE_AXE.modelId,
        'large-battleaxe',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(-0.232986, 0.469044, 0.002534),
        null,
    ),

    PICKAXE: new EquipCbItem(
        EquipSlotModelsCb.PICKAXE.modelId,
        'pickaxe',
        Vector3.Zero(),
        new Vector3(0.25, 0.22, 0.3),
        new Vector3(0, 2.2, 0),
        matPickaxeSize,
        pickaxeMaterialAtlasIndices,
        pickaxeMaterialAtlasIndices.get(0) ?? 12,
    ),

    LIGHT_MACE: new EquipCbItem(
        EquipSlotModelsCb.LIGHT_MACE.modelId,
        'lightmace',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(0, 0.665, 0),
        null,
    ),

    WARMACE: new EquipCbItem(
        EquipSlotModelsCb.WARMACE.modelId,
        'warmace',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(0, 0.745, 0),
        null,
    ),

    WARHAMMER: new EquipCbItem(
        EquipSlotModelsCb.WARHAMMER.modelId,
        'warhammer',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(-0.217276, 0.689553, 0.051321),
        null,
    ),

    HUNTING_SPEAR: new EquipCbItem(
        EquipSlotModelsCb.HUNTING_SPEAR.modelId,
        'huntingspear',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(0.470669, 0.905745, 0.000449),
        null,
    ),

    HALBERD: new EquipCbItem(
        EquipSlotModelsCb.HALBERD.modelId,
        'halberd',
        Vector3.Zero(),
        Vector3.One(),
        new Vector3(0.278742, 0.985848, -0.000104),
        null,
    ),

    HUNTINGBOW: new EquipCbItem(
        EquipSlotModelsCb.HUNTINGBOW.modelId,
        'huntingbow',
        new Vector3(-0.129, 0, -0.012),
        Vector3.One(),
        null,
        null,
    ),

    CRYSTALWAND: new EquipCbItem(
        EquipSlotModelsCb.CRYSTALWAND.modelId,
        'crystalwand',
        Vector3.Zero(),
        new Vector3(0.27, 0.27, 0.27),
        new Vector3(0.03, 2.37, 0),
        matCrystalWandSize,
        wandMaterialAtlasIndices,
        wandMaterialAtlasIndices.get(0),
    ),

    RECURVE_BOW: new EquipCbItem(
        EquipSlotModelsCb.RECURVE_BOW.modelId,
        'recurvebow',
        new Vector3(-0.076, 0, 0.014),
        Vector3.One(),
        null,
        null,
    ),

    BATTLEBOW: new EquipCbItem(
        EquipSlotModelsCb.BATTLEBOW.modelId,
        'battlebow',
        new Vector3(-0.070, 0, 0.011),
        Vector3.One(),
        null,
        null,
    ),
}
