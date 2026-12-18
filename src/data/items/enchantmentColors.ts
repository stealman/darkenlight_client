import type {EnchantmentKind} from '@game/character/items/enchantments'

export const enchantmentColors = {
    fireDamage: '--ui-accent-red',
    waterDamage: '--ui-item-quality-prefix',
    airDamage: '--ui-item-special-stat',
    natureDamage: '--ui-success',
    fireResistance: '--ui-accent-red',
    waterResistance: '--ui-item-quality-prefix',
    airResistance: '--ui-item-special-stat',
    natureResistance: '--ui-success',
    piercing: '--ui-accent-red',
    precision: '--gui-gold',
    defense: '--ui-accent-blue',
    perfectHitDamage: '--gui-gold',
    flanking: '--ui-accent-purple',
    lifeDrain: '--ui-danger',
    poisonOnHit: '--ui-success',
    bleeding: '--ui-danger',
    clumsiness: '--ui-accent-purple',
    skillCooldown: '--ui-accent-purple',
    manaEfficiency: '--ui-item-quality-prefix',
    healingPower: '--ui-success',
    manaDrain: '--ui-accent-purple',
    magicPenetration: '--ui-accent-purple',
    interferenceReduction: '--ui-accent-purple',
    weaponDurability: '--ui-base',
    highGround: '--gui-gold',
    reinforced: '--ui-base',
    vitality: '--ui-accent-red',
    manaReserve: '--ui-item-quality-prefix',
    healthRegeneration: '--ui-accent-red',
    staminaRegeneration: '--ui-durability-danger',
    manaRegeneration: '--ui-item-quality-prefix',
    incomingHealing: '--ui-success',
    guarding: '--ui-accent-blue',
    bracing: '--ui-accent-blue',
    tenacity: '--ui-base',
    awareness: '--ui-accent-purple',
} as const satisfies Record<EnchantmentKind, string>

const socketGemColors = {
    '--ui-accent-red': null, // The original socket artwork is a ruby.
    '--ui-danger': '--ui-gem-garnet',
    '--ui-item-quality-prefix': '--ui-gem-sapphire',
    '--ui-accent-blue': '--ui-gem-aquamarine',
    '--ui-success': '--ui-gem-emerald',
    '--ui-accent-purple': '--ui-gem-amethyst',
    '--gui-gold': '--ui-gem-amber',
    '--ui-durability-danger': '--ui-gem-carnelian',
    '--ui-base': '--ui-gem-silver',
    '--ui-item-special-stat': '--ui-gem-silver',
} satisfies Record<(typeof enchantmentColors)[EnchantmentKind], string | null>

export function getSocketGemColor(kind: EnchantmentKind): string | null {
    return socketGemColors[enchantmentColors[kind]] ?? null
}
