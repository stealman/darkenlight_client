import { BoundingBox, Matrix, Scene, TransformNode, Vector2, Vector3 } from '@babylonjs/core'
import { EquipItemType } from '@/babylon/item/equipManager'
import { EquipCbItem } from '@/babylon/item/codebook/equipCbItem'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { Materials } from '@/babylon/materials'
import { BASE_EQUIP_MATERIAL_PATH } from '@/babylon/item/codebook/armorsModelsCb'
import { EquipSlotModelsCb, magicWeaponModels } from '@/data/items/item'
import { registerMedievalWeaponModels } from './medievalWeapons'

const matPickaxeSize = new Vector2(4, 4)

// Change this when a weapon GLB is replaced. The URL revision prevents an
// installed PWA from combining a newly deployed shader with an old HTTP-cached model.
export const WEAPON_MODEL_CACHE_VERSION = '20260930-battlebow-v1'
const PICKAXE_ASSET_CACHE_VERSION = '20261103-silver-atlas-v1'

// Silver uses materialId 7 (index 6); index 5 remains reserved for Diamond.
const pickaxeMaterialAtlasIndices = new Map([[0, 12], [1, 13], [2, 14], [3, 15], [4, 8], [6, 9]])

export const WeaponsCbManager = {
    BASE_WEAPONS_PATH: 'weapons/',
    sourceParents: new WeakMap<Scene, TransformNode>(),

    registerModels(map: Map<number, EquipItemType>, scene: Scene) {
        const pickaxe = WeaponModelsCb.PICKAXE
        map.set(pickaxe.id, new EquipItemType(pickaxe, () => this.initPickaxe(map, scene)))
        this.registerMagicWeapons(map, scene)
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

    registerMagicWeapons(map: Map<number, EquipItemType>, scene: Scene) {
        registerMedievalWeaponModels(map, scene, 'magic', magicWeaponModels.map(({key}) => WeaponModelsCb[key]))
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

class PlayerWeaponModel extends EquipCbItem {
    constructor(
        id: number, model: string, trailPoint: Vector3 | null, readonly weaponBounds: BoundingBox,
        position = Vector3.Zero(), scale = Vector3.One(), atlasSize: Vector2 | null = null,
        atlasIndices: Map<number, number> | null = null, atlasFallback = 0,
    ) {
        super(id, model, position, scale, trailPoint, atlasSize, atlasIndices, atlasFallback)
    }
}

function bounds(minimum: [number, number, number], maximum: [number, number, number], rotationZ = 0) {
    return new BoundingBox(new Vector3(...minimum), new Vector3(...maximum), Matrix.RotationZ(rotationZ))
}

// Coordinates are authored against the GLB meshes before the equipment transforms are baked in.
// Polearm boxes follow the slanted shafts. All three bow meshes have their grip at the origin.
const polearmAngle = -27 * Math.PI / 180
const bowGripBounds = bounds([-0.1955, -0.221, -0.0935], [0.1955, 0.221, 0.0935])

export const WeaponModelsCb = {
    LONGSWORD: new PlayerWeaponModel(
        EquipSlotModelsCb.LONGSWORD.modelId, 'longsword',
        new Vector3(0.005745, 1.100078, 0.001336),
        bounds([-0.132, 0.098, -0.042], [0.140, 1.101, 0.044]),
    ),

    BROADSWORD: new PlayerWeaponModel(
        EquipSlotModelsCb.BROADSWORD.modelId, 'broadsword',
        new Vector3(-0.000241, 1.000369, 0.000892),
        bounds([-0.148, 0.085, -0.041], [0.146, 1.001, 0.043]),
    ),

    GREATSWORD: new PlayerWeaponModel(
        EquipSlotModelsCb.GREATSWORD.modelId, 'greatsword',
        new Vector3(-0.001462, 1.226646, -0.000373),
        bounds([-0.148, 0.056, -0.041], [0.146, 1.227, 0.039]),
    ),

    HAND_AXE: new PlayerWeaponModel(
        EquipSlotModelsCb.HAND_AXE.modelId, 'handaxe',
        new Vector3(-0.247, 0.558, 0.001),
        bounds([-0.287, 0.385, -0.074], [0.080, 0.729, 0.075]),
    ),

    BATTLE_AXE: new PlayerWeaponModel(
        EquipSlotModelsCb.BATTLE_AXE.modelId, 'battleaxe',
        new Vector3(-0.194, 0.596, 0.001),
        bounds([-0.229, 0.363, -0.059], [0.225, 0.821, 0.059]),
    ),

    GREATAXE: new PlayerWeaponModel(
        EquipSlotModelsCb.GREATAXE.modelId, 'greataxe',
        new Vector3(-0.180, 0.503, 0),
        bounds([-0.214, 0.289, -0.050], [0.046, 0.683, 0.051]),
    ),

    LARGE_BATTLE_AXE: new PlayerWeaponModel(
        EquipSlotModelsCb.LARGE_BATTLE_AXE.modelId, 'large-battleaxe',
        new Vector3(-0.197, 0.437, 0.003),
        bounds([-0.233, 0.224, -0.061], [0.236, 0.650, 0.061]),
    ),

    PICKAXE: new PlayerWeaponModel(
        EquipSlotModelsCb.PICKAXE.modelId, 'pickaxe',
        new Vector3(-1.65, 3.14, 0),
        bounds([-1.831, 2.77, -0.300], [1.625, 3.796, 0.300]),
        Vector3.Zero(), new Vector3(0.25, 0.22, 0.3),
        matPickaxeSize, pickaxeMaterialAtlasIndices, pickaxeMaterialAtlasIndices.get(0) ?? 12,
    ),

    LIGHT_MACE: new PlayerWeaponModel(
        EquipSlotModelsCb.LIGHT_MACE.modelId, 'lightmace',
        new Vector3(-0.004, 0.542, 0),
        bounds([-0.144, 0.326, -0.169], [0.137, 0.703, 0.169]),
    ),

    WARMACE: new PlayerWeaponModel(
        EquipSlotModelsCb.WARMACE.modelId, 'warmace',
        new Vector3(0.001, 0.582, 0),
        bounds([-0.199, 0.343, -0.189], [0.205, 0.783, 0.189]),
    ),

    WARHAMMER: new PlayerWeaponModel(
        EquipSlotModelsCb.WARHAMMER.modelId, 'warhammer',
        new Vector3(-0.003, 0.621, 0),
        bounds([-0.218, 0.441, -0.090], [0.214, 0.757, 0.090]),
    ),

    HUNTING_SPEAR: new PlayerWeaponModel(
        EquipSlotModelsCb.HUNTING_SPEAR.modelId, 'huntingspear',
        new Vector3(0.3844, 0.804, 0),
        bounds([-0.160, 0.580, -0.040], [0.179, 1.021, 0.041], polearmAngle),
    ),

    HALBERD: new PlayerWeaponModel(
        EquipSlotModelsCb.HALBERD.modelId, 'halberd',
        new Vector3(0.264, 0.964, 0),
        bounds([-0.200, 0.884, -0.042], [0.157, 1.404, 0.042], polearmAngle),
    ),

    HUNTINGBOW: new PlayerWeaponModel(
        EquipSlotModelsCb.HUNTINGBOW.modelId, 'huntingbow', null,
        bowGripBounds,
        new Vector3(-0.129, 0, -0.012),
    ),

    CRYSTALWAND: new PlayerWeaponModel(
        EquipSlotModelsCb.CRYSTALWAND.modelId, 'crystalwand', new Vector3(0.008, 0.64, 0),
        bounds([-0.06, 0.424, -0.055], [0.06, 0.71, 0.055]),
    ),
    CRYSTALSTAFF: new PlayerWeaponModel(
        EquipSlotModelsCb.CRYSTALSTAFF.modelId, 'crystalstaff', new Vector3(0, 0.988, 0),
        bounds([-0.132, 0.68, -0.087], [0.132, 1.15, 0.087]),
    ),
    FIREWAND: new PlayerWeaponModel(
        EquipSlotModelsCb.FIREWAND.modelId, 'firewand', new Vector3(0.005, 0.602, 0),
        bounds([-0.087, 0.452, -0.056], [0.087, 0.73, 0.056]),
    ),
    FIRESTAFF: new PlayerWeaponModel(
        EquipSlotModelsCb.FIRESTAFF.modelId, 'firestaff', new Vector3(0.01, 0.944, 0),
        bounds([-0.148, 0.68, -0.095], [0.148, 1.16, 0.095]),
    ),
    AIRWAND: new PlayerWeaponModel(
        EquipSlotModelsCb.AIRWAND.modelId, 'airwand', new Vector3(0, 0.613, 0),
        bounds([-0.107, 0.452, -0.046], [0.107, 0.715, 0.046]),
    ),
    AIRSTAFF: new PlayerWeaponModel(
        EquipSlotModelsCb.AIRSTAFF.modelId, 'airstaff', new Vector3(0, 0.963, 0),
        bounds([-0.18, 0.68, -0.077], [0.18, 1.14, 0.077]),
    ),
    NATUREWAND: new PlayerWeaponModel(
        EquipSlotModelsCb.NATUREWAND.modelId, 'earthwand', new Vector3(0, 0.594, 0),
        bounds([-0.097, 0.452, -0.062], [0.097, 0.695, 0.062]),
    ),
    NATURESTAFF: new PlayerWeaponModel(
        EquipSlotModelsCb.NATURESTAFF.modelId, 'earthstaff', new Vector3(0, 0.931, 0),
        bounds([-0.164, 0.68, -0.105], [0.164, 1.1, 0.105]),
    ),
    LIGHTWAND: new PlayerWeaponModel(
        EquipSlotModelsCb.LIGHTWAND.modelId, 'lightwand', new Vector3(0, 0.603, 0),
        bounds([-0.114, 0.452, -0.042], [0.114, 0.724, 0.042]),
    ),
    LIGHTSTAFF: new PlayerWeaponModel(
        EquipSlotModelsCb.LIGHTSTAFF.modelId, 'lightstaff', new Vector3(0, 0.946, 0),
        bounds([-0.193, 0.68, -0.063], [0.193, 1.15, 0.063]),
    ),

    RECURVE_BOW: new PlayerWeaponModel(
        EquipSlotModelsCb.RECURVE_BOW.modelId, 'recurvebow', null,
        bowGripBounds,
        new Vector3(-0.076, 0, 0.014),
    ),

    BATTLEBOW: new PlayerWeaponModel(
        EquipSlotModelsCb.BATTLEBOW.modelId, 'battlebow', null,
        bowGripBounds,
        new Vector3(-0.070, 0, 0.011),
    ),
}
