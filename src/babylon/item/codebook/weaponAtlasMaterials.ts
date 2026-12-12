// Tile order of the legacy wooden weapon atlas.
export const WOODEN_WEAPON_ATLAS_MATERIAL_NAMES = ['Wooden', 'Cherrywood', 'Mahogany', 'Elven', 'Ethereal', 'Ebony']
// Gameplay material IDs follow crafting tiers. The legacy atlas keeps its original tile order.
export const WAND_MATERIAL_ATLAS_TILES = [0, 1, 2, 5, 3, 4] as const

export const WOODEN_WEAPON_MATERIAL_NAMES = WAND_MATERIAL_ATLAS_TILES.map(tile => WOODEN_WEAPON_ATLAS_MATERIAL_NAMES[tile])
