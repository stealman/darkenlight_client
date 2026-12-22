import { Scene, Vector3 } from '@babylonjs/core'
import { EquipCbItem } from '@/babylon/item/codebook/equipCbItem'
import { EquipItemType } from '@/babylon/item/equipManager'
import { registerEmbeddedEquipment } from './embeddedEquipment'
import { EquipSlotModelsCb } from '@/data/items/item'

export const PrimitiveWeaponModels = [
    new EquipCbItem(EquipSlotModelsCb.PRIMITIVE_SPEAR.modelId, 'primitive-spear', Vector3.Zero(), Vector3.One(), new Vector3(-0.09, 0.86, -0.16), null),
    new EquipCbItem(EquipSlotModelsCb.PRIMITIVE_SWORD.modelId, 'primitive-sword', Vector3.Zero(), Vector3.One(), new Vector3(0.09, 0.72, -0.17), null),
    new EquipCbItem(EquipSlotModelsCb.PRIMITIVE_AXE.modelId, 'primitive-axe', Vector3.Zero(), Vector3.One(), new Vector3(-0.31, 0.55, 0.08), null),
    new EquipCbItem(EquipSlotModelsCb.PRIMITIVE_MACE.modelId, 'primitive-mace', Vector3.Zero(), Vector3.One(), new Vector3(0, 0.62, 0), null),
    new EquipCbItem(EquipSlotModelsCb.PRIMITIVE_BOW.modelId, 'primitive-bow', Vector3.Zero(), Vector3.One(), null, null),
]

export const PrimitiveShieldModel = new EquipCbItem(
    EquipSlotModelsCb.PRIMITIVE_SHIELD.modelId, 'primitive-shield', Vector3.Zero(), Vector3.One(), null, null,
)

export function registerMonsterEquipmentModels(map: Map<number, EquipItemType>, scene: Scene) {
    registerEmbeddedEquipment(map, scene, 'monsters/primitive weapons 3d model.glb', [...PrimitiveWeaponModels, PrimitiveShieldModel])
}
