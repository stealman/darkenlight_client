import { Matrix, Quaternion, Vector3 } from '@babylonjs/core'
import { shrubsById } from '@game/world/statics/shrubs'
import { makeWoodSpans } from '@/babylon/world/trees/treeGenerator'
import type { TreeModel, TreePiece, TreeVariant } from '@/babylon/world/trees/treeGenerator'
import { TREE_SHAPE_FACES } from '@/babylon/world/trees/treeSpecies'
import { createStaticVariation } from '../staticVariation'
import prefabs from './shrubPrefabs.json'

export const SHRUB_VARIANT_COUNT = prefabs.length
// Triangles per detail, including branches. A thicket shares its centre with a single shrub.
const profiles = {
    wide: {width: 1.10, height: 2.15, stems: 5, budget: [491, 731, 971]},
    tall: {width: .84, height: 2.12, stems: 4, budget: [348, 516, 708]},
    small: {width: .60, height: .70, stems: 3, budget: [253, 349, 469]},
    rim: {width: .72, height: .77, stems: 3, budget: [103, 151, 199]},
} as const
const variants = new Map<string, TreeVariant>()

function shrubVariant(kind: keyof typeof profiles, index: number, palette: number): TreeVariant {
    const key = kind + ':' + index + ':' + palette
    const cached = variants.get(key)
    if (cached) return cached

    const profile = profiles[kind]
    const {stems, budget} = profile
    const variation = createStaticVariation(0, {x: index, z: stems}, stems)
    const width = profile.width * (1 + variation.signed(0, 0) * .10)
    const woody = kind === 'tall' || kind === 'wide'
    const height = profile.height * (1 + variation.signed(0, 1) * (woody ? .06 : .11))
    const reach = width * (kind === 'rim' ? 1.12 : kind === 'wide' ? .80 : .91)
    const yaw = variation.unit(0, 3) * 2 * Math.PI
    const wood: TreePiece[] = []
    let channel = 0
    const range = (a: number, b: number) => a + (b - a) * variation.unit(1, channel++)
    const branches = prefabs[index].slice(0, stems * 2).map(path => {
        const points = path.map(([x, y, z]) => new Vector3(x * width, y * height, z * width))
        const radii = path.map(point => point[3] * width * (woody ? 1.55 : 1))
        for (const piece of makeWoodSpans(points, radii, 0, .87, range)) wood.push({...piece, shape: 'wood3'})
        return points
    })
    // At distance spend the rim budget on covering the ground. Keep only the stem bases.
    const bases = kind === 'rim' ? wood.filter((_, i) => i % 3 === 0) : wood
    const main = kind === 'rim' ? wood.filter((_, i) => i % 3 !== 2) : wood
    const cardCount = (limit: number, branches: TreePiece[]) =>
        Math.floor((limit - branches.length * TREE_SHAPE_FACES.wood3) / TREE_SHAPE_FACES.shrubCard)
    const cards: TreePiece[] = []
    // Visit every fork before filling in the canopy. Lower detail retains the same outer sprays.
    for (let i = 0; i < cardCount(budget[2], wood); i++) {
        const path = branches[i % branches.length]
        const layer = Math.floor(i / branches.length)
        const lower = path.length === 3 && layer % 3 === 1
        const tip = path[lower ? 1 : path.length - 1]
        const base = lower ? path[0] : path[path.length - 2]
        const t = layer === 0 ? (kind === 'rim' ? .50 : .74) : lower ? range(.52, .94) : range(.04, .94)
        const anchor = Vector3.Lerp(base, tip, t)
        const angle = Math.atan2(tip.x - base.x, tip.z - base.z)
            + (layer === 0 ? range(-.36, .36) : layer * 2.4 + range(-.6, .6))
        // The diagonal camera foreshortens height. Keep walkable sprays low and lift the woody crowns.
        const tilt = layer === 0 ? range(.34, .87) : range(-.18, 1.12)
        const pitch = woody ? tilt + .19 : kind === 'small' ? tilt * .42 : tilt
        const roll = range(-.94, .94) * (kind === 'small' ? .55 : 1)
        const rotation = Quaternion.RotationYawPitchRoll(angle, -pitch, roll)
        const length = reach * range(.44, .68)
        const matrix = Matrix.Compose(new Vector3(reach * range(.47, .69), reach * .40, length), rotation, anchor)
        const tint = range(.70, .97) + anchor.y / height * .21
        cards.push({matrix, palette, tint, taper: 1, length, grain: i * 3.7, shape: 'shrubCard', radius: 0})
    }
    const model = (limit: number, branches: TreePiece[]): TreeModel => {
        const leaves = cards.slice(0, cardCount(limit, branches))
        return {shapes: new Map([['wood3', branches], ['shrubCard', leaves]]),
            triangles: branches.length * TREE_SHAPE_FACES.wood3 + leaves.length * TREE_SHAPE_FACES.shrubCard}
    }
    const shadow = kind === 'rim' ? cards.slice(0, stems * 2).filter((_, i) => i % 2 === 0)
        : cards.slice(0, stems * 3)
    const variant: TreeVariant = {height, rootRadius: .05, spread: width, yaw, models: {
        LOW: model(budget[0], bases), MEDIUM: model(budget[1], main), HIGH: model(budget[2], wood),
        SHADOW: {shapes: new Map([['shrubCard', shadow]]), triangles: shadow.length * TREE_SHAPE_FACES.shrubCard},
    }}
    variants.set(key, variant)
    return variant
}

export function shrubClumps(type: number, index: number, variation: ReturnType<typeof createStaticVariation>) {
    const {size, blocking, variant} = shrubsById.get(type)!
    const palette = 8 + variant
    const centre = shrubVariant(!blocking ? 'small' : size === 1 ? 'tall' : 'wide', index, palette)
    const clumps = [{variant: centre, x: 0, z: 0, scale: size === 3 && !blocking ? 1.15 : 1}]
    if (size === 3) {
        const yaw = variation.unit(0, 4) * Math.PI * 2
        for (let i = 0; i < 6; i++) {
            const angle = yaw + i * Math.PI / 3 + variation.signed(i, 5) * .105
            const radius = 1.03 + variation.signed(i, 6) * .08
            const rim = shrubVariant('rim', (index + i) % SHRUB_VARIANT_COUNT, palette)
            clumps.push({variant: rim, x: Math.cos(angle) * radius, z: Math.sin(angle) * radius,
                scale: (blocking ? 1.12 : 1) + variation.signed(i, 7) * .14})
        }
    }
    return clumps
}
