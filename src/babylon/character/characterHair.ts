import type { EquipItem } from '@/babylon/item/equipManager'
import { EquipSlotModelsCb } from '@/data/items/item'
import { resolveCharacterHairAppearance } from './characterAppearance'

export function setCharacterHairAppearance(item: EquipItem, typeId: number, colorId: number, helmet?: number) {
    const {hairTypeId, hairColorId} = resolveCharacterHairAppearance({hairTypeId: typeId, hairColorId: colorId})
    const tile = hairColorId - 1
    // Integer parts select hairstyle and helmet fit. Fractions select the atlas tile.
    const fit = helmet == null ? 0
        : helmet === EquipSlotModelsCb.CHAIN_COIF.modelId ? 2
        : helmet === EquipSlotModelsCb.LEATHER_HELMET.modelId ? 3 : 1
    const u = hairTypeId + (tile % 4) / 4
    const v = fit + Math.floor(tile / 4) / 4
    if (item.matVector.x === u && item.matVector.y === v) return
    item.matVector.set(u, v)
    item.type.uvBufferDirty = true
}
