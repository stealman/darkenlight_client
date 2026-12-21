import {MyPlayer} from '@/data/myPlayer'
import type {InventoryManager} from '@/data/inventoryManager'
import {equipmentSlots, type EquipSlotView, type WeaponSetupType} from './equipmentSlots'
import {getItemDurabilityPercent, getItemDurabilityStatus, getItemImage} from './itemTooltip'

type Setups = ReturnType<typeof InventoryManager.getStoredWeaponSetups>

export function weaponMarkers(itemId: number | undefined, {primary, secondary}: Setups): WeaponSetupType[] {
    if (itemId == null) return []
    const markers: WeaponSetupType[] = []
    if (primary.rhand === itemId || primary.lhand === itemId) markers.push('primary')
    if (secondary.rhand === itemId || secondary.lhand === itemId) markers.push('secondary')
    return markers
}

export function resolveEffectiveEquipSlot(slot: string) {
    return slot === 'L_HAND' && MyPlayer.myChar?.equipSet.get('R_HAND')?.isTwoHanded() ? 'R_HAND' : slot
}

export function playerEquipment(setups: Setups): EquipSlotView[] {
    return equipmentSlots.map(slot => {
        const item = MyPlayer.myChar?.equipSet?.get(resolveEffectiveEquipSlot(slot.key))
        return {
            ...slot,
            image: item ? getItemImage(item) : null,
            weapon: item?.cbType === 'W' ? item.weaponCategory || 'weapon' : undefined,
            rarity: item?.rarity,
            openEnchantSlots: item?.openEnchantSlots,
            customEnchantments: item?.customEnchantments,
            markers: weaponMarkers(item?.id, setups),
            durabilityStatus: getItemDurabilityStatus(item),
            durabilityPercent: getItemDurabilityPercent(item),
        }
    })
}
