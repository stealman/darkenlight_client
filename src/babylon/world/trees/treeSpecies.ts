export const DARK_BARK = 7
export const PROCEDURAL_TREE_SPECIES = {
    twisted: {name: 'Twisted Winter Tree', height: 5.3, radius: 0.51, spread: 3.12, bark: 0, foliage: 0},
    birch: {name: 'Birch Winter Tree', height: 6.6, radius: 0.21, spread: 1.92, bark: 1, foliage: 1},
    autumn: {name: 'Sparse Leaf Tree', height: 5.8, radius: 0.36, spread: 2.86, bark: 0, foliage: 2},
    spruce: {name: 'Ragged Spruce', height: 6.8, radius: 0.29, spread: 2.13, bark: 3, foliage: 4},
    fir: {name: 'Dark Fir', height: 6.5, radius: 0.34, spread: 2.25, bark: 3, foliage: 5},
    evergreen: {name: 'Gnarly Evergreen', height: 5.3, radius: 0.41, spread: 2.30, bark: 0, foliage: 6},
} as const

export const RARE_TREE_SPECIES = {
    cherry: {name: 'Cherry Blossom', radius: .39, bark: 8, foliage: 0},
    mahogany: {name: 'Golden Mahogany', radius: .53, bark: 9, foliage: 1},
    ebony: {name: 'Ebony', radius: .48, bark: 10, foliage: 2},
    elven: {name: 'Elven Willow', radius: .48, bark: 11, foliage: 3},
    ethereal: {name: 'Ethereal Tree', radius: .37, bark: 12, foliage: 4},
} as const
export const TREE_SPECIES = {
    ...PROCEDURAL_TREE_SPECIES,
    willow: {name: 'Weeping Willow', bark: 0, foliage: 3},
    ...RARE_TREE_SPECIES,
} as const
export type TreeSpecies = keyof typeof TREE_SPECIES
export type RareTreeSpecies = keyof typeof RARE_TREE_SPECIES
export function isRareTree(kind: TreeSpecies): kind is RareTreeSpecies {
    return kind in RARE_TREE_SPECIES
}
export function requiresTreePrefab(kind: TreeSpecies) {
    return kind === 'willow' || isRareTree(kind)
}
// Map assets and saved worlds store these IDs. Each legacy color keeps its ID as a seed salt.
export const WORLD_TREE_TYPES = {
    fir: {ids: [1, 2, 3, 4], scale: .64},
    spruce: {ids: [5, 6, 7, 8], scale: .70},
    birch: {ids: [9, 10, 11, 12], scale: .62},
    evergreen: {ids: [13, 14, 15, 16], scale: .65},
    twisted: {ids: [17], scale: .75},
    autumn: {ids: [18], scale: .72},
    willow: {ids: [24], scale: .70},
    cherry: {ids: [19], scale: .69},
    mahogany: {ids: [20], scale: .68},
    ebony: {ids: [21], scale: .68},
    elven: {ids: [22], scale: .69},
    ethereal: {ids: [23], scale: .65},
} as const satisfies Record<TreeSpecies, {ids: readonly number[], scale: number}>

export const TREE_SPECIES_BY_TYPE = new Map<number, TreeSpecies>()
for (const kind of Object.keys(WORLD_TREE_TYPES) as TreeSpecies[]) {
    for (const id of WORLD_TREE_TYPES[kind].ids) TREE_SPECIES_BY_TYPE.set(id, kind)
}

export type TreeDetail = 'LOW' | 'MEDIUM' | 'HIGH' | 'SHADOW'
export type TreeSurfaceDetail = Exclude<TreeDetail, 'SHADOW'>
export const TREE_SHADER = {lighting: 1, bark: 2, relief: 4, snow: 8, reveal: 16, patina: 32} as const
export const ALL_TREE_SHADER_FEATURES = Object.values(TREE_SHADER).reduce((mask, feature) => mask | feature, 0)
export const TREE_VARIANT_COUNT = 25
export const TREE_DEFAULT_SEED = 671439
export const TREE_NIGHT_FILL = .05
export const TREE_FACE_BUDGET = {LOW: 2000, MEDIUM: 3800, HIGH: 5000, SHADOW: 360} as const
export const TREE_BUDGET_MULTIPLIER = {min: 0.5, default: 2, max: 4} as const
export const TREE_PROTOTYPE_FACE_BUDGET = {LOW: 1650, MEDIUM: 2850, HIGH: 4500} as const
export const ROUNDED_CONIFER_FACE_INCREASE = 0.10

export function normalizeTreeBudgetMultiplier(multiplier: number) {
    return Number.isFinite(multiplier)
        ? Math.min(TREE_BUDGET_MULTIPLIER.max, Math.max(TREE_BUDGET_MULTIPLIER.min, multiplier))
        : TREE_BUDGET_MULTIPLIER.default
}

export const TREE_SHAPE_FACES = {wood3: 7, wood6: 16, wood16: 46, leaf: 16, needles: 48, needlesShadow: 32,
    foliageCard: 8, birchCard: 8, rareCard: 8, shrubCard: 8, roundedFoliageCard: 16, coniferCard: 8, snowCap: 32, boughShadow: 12} as const
export type TreeShape = keyof typeof TREE_SHAPE_FACES

// Maximum displacement as a fraction of card length, shared by the shader and culling bounds.
export function foliageTipBend(shape: TreeShape, palette: number, height: number) {
    if (shape === 'rareCard') return palette === RARE_TREE_SPECIES.elven.foliage ? .23 : .14
    if (shape === 'shrubCard') return .31 * Math.min(1, Math.max(0, height / .78))
    // Greyvein's twisted tree shares its leaf geometry with birches.
    if (palette === TREE_SPECIES.autumn.foliage || (shape === 'birchCard' && palette === DARK_BARK)) return .27
    if (shape === 'birchCard') return .195
    return .09
}

export const castsLocalTreeShadow = (shape: TreeShape) => shape === 'wood6' || !shape.startsWith('wood')
