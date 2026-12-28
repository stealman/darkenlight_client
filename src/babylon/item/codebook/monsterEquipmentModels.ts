import { type BoundingBox, Scene, Vector3 } from '@babylonjs/core'
import { bounds, bowGripBounds, EquipCbItem } from '@/babylon/item/codebook/equipCbItem'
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

// Each mesh in the set is authored in world units around its own hand grip.
function paleItem(slot: {modelId: number}, name: string, weaponBounds?: BoundingBox, tip: Vector3 | null = null) {
    const item = new EquipCbItem(slot.modelId, 'pale-' + name, Vector3.Zero(), Vector3.One(), tip, null)
    item.weaponBounds = weaponBounds
    return item
}

export const PaleWeaponModels = [
    paleItem(EquipSlotModelsCb.PALE_SWORD, 'sword', bounds([-.06, .20, -.02], [.07, .89, .02]), new Vector3(.045, .88, 0)),
    paleItem(EquipSlotModelsCb.PALE_AXE, 'axe', bounds([-.23, .36, -.03], [.11, .76, .04]), new Vector3(-.22, .62, 0)),
    paleItem(EquipSlotModelsCb.PALE_SPEAR, 'spear', bounds([-.10, .78, -.02], [.06, 1.31, .02]), new Vector3(-.022, 1.31, 0)),
    paleItem(EquipSlotModelsCb.PALE_GREATSWORD, 'greatsword', bounds([-.09, .27, -.02], [.08, 1.26, .02]), new Vector3(0, 1.25, 0)),
    paleItem(EquipSlotModelsCb.PALE_RECURVE, 'recurve', bowGripBounds),
    paleItem(EquipSlotModelsCb.PALE_LONGBOW, 'longbow', bowGripBounds),
    paleItem(EquipSlotModelsCb.PALE_LANTERN_STAFF, 'lantern-staff', bounds([-.07, .58, -.05], [.12, 1.04, .06])),
    paleItem(EquipSlotModelsCb.PALE_CRYSTAL_STAFF, 'crystal-staff', bounds([-.14, .61, -.07], [.14, 1.04, .07])),
]
export const PaleShieldModel = paleItem(EquipSlotModelsCb.PALE_SHIELD, 'shield')

export function registerMonsterEquipmentModels(map: Map<number, EquipItemType>, scene: Scene) {
    registerEmbeddedEquipment(map, scene, 'monsters/primitive weapons 3d model.glb', [...PrimitiveWeaponModels, PrimitiveShieldModel])
    registerEmbeddedEquipment(map, scene, 'monsters/pale-weapons.glb', [...PaleWeaponModels, PaleShieldModel], material => {
        material.albedoColor.set(1.65, 1.8, 2.05)
    })
}
