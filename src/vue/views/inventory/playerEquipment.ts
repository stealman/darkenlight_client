import {MyPlayer} from '@/data/myPlayer'
import type {Item} from '@/data/items/item'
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

export function resolveEffectiveEquipSlot(slot: string, equipment = MyPlayer.myChar?.equipSet) {
    return slot === 'L_HAND' && equipment?.get('R_HAND')?.isTwoHanded() ? 'R_HAND' : slot
}

export function playerEquipment(setups: Setups): EquipSlotView[] {
    return equipmentView(MyPlayer.myChar?.equipSet, setups)
}

export function equipmentView(equipment: Map<string, Item> | undefined, setups?: Setups): EquipSlotView[] {
    return equipmentSlots.map(slot => {
        const item = equipment?.get(resolveEffectiveEquipSlot(slot.key, equipment))
        return {
            ...slot,
            image: item ? getItemImage(item) : null,
            weapon: item?.cbType === 'W' ? item.weaponCategory || 'weapon' : undefined,
            rarity: item?.rarity,
            openEnchantSlots: item?.openEnchantSlots,
            customEnchantments: item?.customEnchantments,
            markers: setups ? weaponMarkers(item?.id, setups) : [],
            durabilityStatus: getItemDurabilityStatus(item),
            durabilityPercent: getItemDurabilityPercent(item),
        }
    })
}
