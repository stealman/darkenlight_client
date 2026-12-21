import type {EnchantmentKind, EquipmentRarity} from '@game/character/items/enchantments'

export const equipmentSlots = [
    {key: 'HEAD', className: 'slot-helmet'},
    {key: 'NECKLACE', className: 'slot-necklace'},
    {key: 'PAULDRONS', className: 'slot-arms-armor'},
    {key: 'BODY', className: 'slot-body'},
    {key: 'L_HAND', className: 'slot-left-hand'},
    {key: 'R_HAND', className: 'slot-right-hand'},
    {key: 'L_RING', className: 'slot-left-ring'},
    {key: 'R_RING', className: 'slot-right-ring'},
    {key: 'LEGS', className: 'slot-legs'},
] as const

export const weaponSetLabels = {primary: 'I', secondary: 'II'} as const
export type WeaponSetupType = keyof typeof weaponSetLabels
export type EquipSlotView = typeof equipmentSlots[number] & {
    image: string | null
    rarity?: EquipmentRarity
    weapon?: string
    openEnchantSlots?: number
    customEnchantments?: readonly EnchantmentKind[]
    markers: WeaponSetupType[]
    durabilityStatus: string | null
    durabilityPercent: number | null
}
