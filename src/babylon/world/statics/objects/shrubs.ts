import { Matrix, Quaternion, Vector2, Vector3 } from '@babylonjs/core'
import { TreeManager } from '@/babylon/world/treeManager'
import type { TreeModel, TreePiece, TreeVariant } from '@/babylon/world/trees/treeGenerator'
import type { TreePlacement } from '@/babylon/world/trees/treeRenderer'
import { TREE_SHAPE_FACES } from '@/babylon/world/trees/treeSpecies'
import type { TreeSurfaceDetail } from '@/babylon/world/trees/treeSpecies'
import { BaseStaticObject } from './baseStaticObject'

const profiles = {
    100: {width: 1.10, height: 1.72, stems: 5, cards: [16, 26, 36]},
    120: {width: .64, height: 1.81, stems: 4, cards: [11, 18, 26]},
    140: {width: .61, height: .95, stems: 3, cards: [8, 12, 17]},
} as const
const variantCache = new Map<number, TreeVariant>()
let nextShrubId = -1

function makeShrubVariant(type: number, yaw: number): TreeVariant {
    const group = type - type % 20
    const {width, height, stems, cards: budgets} = profiles[group as keyof typeof profiles]
    const palette = 8 + type - group - 1
    const wood: TreePiece[] = []
    for (let i = 0; i < stems; i++) {
        const angle = i * Math.PI * 2 / stems
        const end = new Vector3(Math.cos(angle) * width * .63, height * (.54 + .18 * Math.sin(i * 2)), Math.sin(angle) * width * .63)
        const length = end.length()
        const radius = .023 + width * .023
        const rotation = Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, end.scale(1 / length), new Quaternion())
        wood.push({matrix: Matrix.Compose(new Vector3(radius, length, radius), rotation, Vector3.Zero()),
            palette: 0, tint: 1, taper: .16, length, grain: i * 5, shape: 'wood3', radius})
    }
    const cards: TreePiece[] = []
    for (let i = 0; i < budgets[2]; i++) {
        const angle = i * Math.PI * (3 - Math.sqrt(5))
        const layer = ((i * 7) % 17) / 16
        const reach = width * (.31 + .48 * Math.sin(Math.PI * (.13 + layer * .70)))
        const base = new Vector3(Math.cos(angle) * reach * .58, height * (.23 + layer * .65), Math.sin(angle) * reach * .58)
        const rotation = Quaternion.RotationYawPitchRoll(Math.PI / 2 - angle, -.38 + .66 * Math.sin(i * 1.69), .60 * Math.cos(i * 1.93))
        const length = width * (.48 + .18 * Math.cos(i * 2.7))
        const matrix = Matrix.Compose(new Vector3(width * .46, width * .32, length), rotation, base)
        cards.push({matrix, palette, tint: .84 + .26 * (i % 5) / 4, taper: .93, length, grain: i * 3.7, shape: 'foliageCard', radius: 0})
    }
    const model = (count: number): TreeModel => ({
        shapes: new Map([['wood3', wood], ['foliageCard', cards.slice(0, count)]]),
        triangles: wood.length * TREE_SHAPE_FACES.wood3 + count * TREE_SHAPE_FACES.foliageCard,
    })
    const shadowCards = cards.slice(0, 3).map((card): TreePiece => ({...card, shape: 'needlesShadow'}))
    const shadow: TreeModel = {shapes: new Map([['wood3', wood], ['needlesShadow', shadowCards]]),
        triangles: wood.length * TREE_SHAPE_FACES.wood3 + shadowCards.length * TREE_SHAPE_FACES.needlesShadow}
    return {height, rootRadius: .05, spread: width, yaw,
        models: {LOW: model(budgets[0]), MEDIUM: model(budgets[1]), HIGH: model(budgets[2]), SHADOW: shadow}}
}

export class Shrub extends BaseStaticObject {
    private readonly foliagePlacement: TreePlacement
    private readonly shadowPlacement: TreePlacement

    constructor(type: number, position: Vector3, rotation: number) {
        super(type, position, rotation, Vector2.Zero(), null)
        const key = type * 4 + Math.round(rotation / (Math.PI / 2))
        let variant = variantCache.get(key)
        if (!variant) {
            variant = makeShrubVariant(type, rotation)
            variantCache.set(key, variant)
        }
        this.foliagePlacement = {id: nextShrubId--, variant, position: this.renderPosition, size: 1, snow: 0, detail: 'HIGH', skipReveal: true}
        this.shadowPlacement = {...this.foliagePlacement, detail: 'SHADOW', shadowOnly: true}
    }

    // Submitted by the shared tree renderer after static visibility is resolved.
    render() {}

    appendPlacements(placements: TreePlacement[], detail: TreeSurfaceDetail, shadows: boolean) {
        this.foliagePlacement.detail = detail
        placements.push(this.foliagePlacement)
        if (shadows) placements.push(this.shadowPlacement)
    }

    applyDeleteBounceOffset(offset: number) {
        TreeManager.setPlacementYOffset(this.foliagePlacement.id, offset)
        return []
    }
}
