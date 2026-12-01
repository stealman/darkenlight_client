import { EquipSlotModelsCb, Item } from '@/data/items/item'
import { InventoryManager } from '@/data/inventoryManager'
import type Character from './character'

export function initializeEquip(this: Character, equip: any) {
    if (equip.weapon) {
        this.equipSet.set(EquipSlotModelsCb.getById(equip.weapon.mId)!.slot, Item.fromData(equip.weapon))
    }
    if (equip.shield) {
        this.equipSet.set(EquipSlotModelsCb.getById(equip.shield.mId)!.slot, Item.fromData(equip.shield))
    }
    if (equip.body) {
        this.equipSet.set(EquipSlotModelsCb.getById(equip.body.mId)!.slot, Item.fromData(equip.body))
    }
    if (equip.head) {
        this.equipSet.set(EquipSlotModelsCb.getById(equip.head.mId)!.slot, Item.fromData(equip.head))
    }
    if (equip.arms) {
        this.equipSet.set(EquipSlotModelsCb.getById(equip.arms.mId)!.slot, Item.fromData(equip.arms))
    }
    if (equip.legs) {
        this.equipSet.set(EquipSlotModelsCb.getById(equip.legs.mId)!.slot, Item.fromData(equip.legs))
    }
    if (equip.necklace) {
        this.equipSet.set('NECKLACE', Item.fromData(equip.necklace))
    }
    if (equip.ring1) {
        this.equipSet.set('L_RING', Item.fromData(equip.ring1))
    }
    if (equip.ring2) {
        this.equipSet.set('R_RING', Item.fromData(equip.ring2))
    }
    if (equip.trinket) {
        this.equipSet.set('TRINKET', Item.fromData(equip.trinket))
    }
}

export function changeEquipSet(this: Character, equipSet: any) {
    this.equipSet.clear()
    this.initializeEquip(equipSet)
    if (this.model && this.model.initialized) {
        this.model.clearAllEquippedItems()
        this.model.assignEquippedItems()
    }
}

export function initializeInventory(this: Character, items: any[]) {
    InventoryManager.inventory = items.map(itemData => Item.fromData(itemData))
    InventoryManager.sortInventory()
}
