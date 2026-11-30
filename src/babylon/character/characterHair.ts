import type { EquipItem } from '@/babylon/item/equipManager'
import { EquipSlotModelsCb } from '@/data/items/item'
import { resolveCharacterHairAppearance } from './characterAppearance'

export function isHairHiddenByHeadgear(headModelId: number | undefined, gender: 'M' | 'F'): boolean {
    return headModelId === EquipSlotModelsCb.HELM.modelId
        || headModelId === EquipSlotModelsCb.LEATHER_HELMET.modelId
        || (gender === 'M' && headModelId === EquipSlotModelsCb.CHAIN_COIF.modelId)
}

export function setCharacterHairAppearance(item: EquipItem, typeId: number, colorId: number, hidden: boolean) {
    const {hairTypeId, hairColorId} = resolveCharacterHairAppearance({hairTypeId: typeId, hairColorId: colorId})
    const tile = hairColorId - 1
    // The integer selects a pose (zero hides hair), the fractions select the atlas tile.
    const u = (hidden ? 0 : hairTypeId) + (tile % 4) / 4
    const v = Math.floor(tile / 4) / 4
    if (item.matVector.x === u && item.matVector.y === v) return
    item.matVector.set(u, v)
    item.type.uvBufferDirty = true
}
