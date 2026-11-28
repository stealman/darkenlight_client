import { Matrix, Quaternion, Vector2, Vector3 } from '@babylonjs/core'
import { TreeManager } from '@/babylon/world/treeManager'
import { isSnowRoof } from '@/babylon/world/terrainRoofShape'
import { createShrubSnowFootprint, hasSnowNearTree, treeGroundType } from '@/babylon/world/trees/treeGroundSurface'
import type { MapBlock } from '@/data/worldDataManager'
import type { TreeModel, TreePiece, TreeVariant } from '@/babylon/world/trees/treeGenerator'
import type { TreePlacement } from '@/babylon/world/trees/treeRenderer'
import { TREE_SHAPE_FACES } from '@/babylon/world/trees/treeSpecies'
import type { TreeSurfaceDetail } from '@/babylon/world/trees/treeSpecies'
import { createStaticVariation } from '../staticVariation'
import { BaseStaticObject } from './baseStaticObject'

export const SHRUB_VARIANT_COUNT = 5
const profiles = {
    100: {width: 1.10, height: 1.72, stems: 5, cards: [57, 87, 117]},
    120: {width: .64, height: 1.81, stems: 4, cards: [40, 61, 85]},
    140: {width: .61, height: .95, stems: 3, cards: [29, 41, 56]},
} as const
const variantCache = new Map<number, TreeVariant>()
let nextShrubId = -1

function makeShrubVariant(type: number, index: number): TreeVariant {
    const group = type - type % 20
    const profile = profiles[group as keyof typeof profiles]
    const {stems, cards: budgets} = profile
    const variation = createStaticVariation(0, {x: index, z: group}, group)
    const width = profile.width * (1 + variation.signed(0, 0) * .14)
    const height = profile.height * (1 + variation.signed(0, 1) * .12)
    const lean = width * variation.signed(0, 2) * .24
    const yaw = variation.unit(0, 3) * 2 * Math.PI
    const palette = 8 + type - group - 1
    const wood: TreePiece[] = []
    for (let i = 0; i < stems; i++) {
        const angle = i * Math.PI * 2 / stems + variation.signed(i + 1, 4) * .35
        const end = new Vector3(Math.cos(angle) * width * .63 + lean * .6,
            height * (.54 + .18 * variation.signed(i + 1, 5)), Math.sin(angle) * width * .63)
        const length = end.length()
        const radius = .023 + width * .023
        const rotation = Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, end.scale(1 / length), new Quaternion())
        wood.push({matrix: Matrix.Compose(new Vector3(radius, length, radius), rotation, Vector3.Zero()),
            palette: 0, tint: 1, taper: .16, length, grain: i * 5, shape: 'wood3', radius})
    }
    const cards: TreePiece[] = []
    for (let i = 0; i < budgets[2]; i++) {
        const angle = i * Math.PI * (3 - Math.sqrt(5)) + variation.signed(i + 1, 0) * .55
        const layer = (i * (Math.sqrt(2) - 1) + variation.unit(0, 4)) % 1
        const inner = i % 3 === 2
        // A rounded crown is widest below its midpoint, with the lower leaves seated close to the soil.
        const crownWidth = .68 + .32 * Math.cos((layer - .32) * Math.PI * .8)
        const reach = width * crownWidth * (inner ? .23 : .48)
        const baseY = height * (.12 + layer * (.59 + .13 * layer))
        const base = new Vector3(Math.cos(angle) * reach + lean * layer, baseY, Math.sin(angle) * reach)
        const rotation = Quaternion.RotationYawPitchRoll(Math.PI / 2 - angle, -.26 + .54 * Math.sin(i * 1.69), .60 * Math.cos(i * 1.93))
        const length = width * crownWidth * (.53 + .17 * Math.cos(i * 2.7))
        const matrix = Matrix.Compose(new Vector3(width * (inner ? .57 : .49), width * .34, length), rotation, base)
        const tint = (inner ? .73 : .84) + .26 * (i % 5) / 4
        cards.push({matrix, palette, tint, taper: .93, length, grain: i * 3.7, shape: 'foliageCard', radius: 0})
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
    readonly snowFootprint: ReturnType<typeof createShrubSnowFootprint>
    readonly reactsToMovement: boolean

    constructor(type: number, position: Vector3, rotation: number, readonly variantIndex: number,
        variation: ReturnType<typeof createStaticVariation>) {
        super(type, position, rotation, Vector2.Zero(), null)
        this.reactsToMovement = !this.isBlocking()
        this.snowFootprint = createShrubSnowFootprint(this.renderPosition.x, this.renderPosition.z, this.getSize(),
            variation.unit(0, 2), variation.unit(0, 3))
        const key = type * SHRUB_VARIANT_COUNT + variantIndex
        let variant = variantCache.get(key)
        if (!variant) {
            variant = makeShrubVariant(type, variantIndex)
            variantCache.set(key, variant)
        }
        this.foliagePlacement = {id: nextShrubId--, variant, position: this.renderPosition, size: 1, snow: 0, detail: 'HIGH',
            skipReveal: true, shrubMotion: this.reactsToMovement ? 'pass' : 'impact'}
        this.shadowPlacement = {...this.foliagePlacement, detail: 'SHADOW', shadowOnly: true, shrubMotion: undefined}
    }

    // Submitted by the shared tree renderer after static visibility is resolved.
    render() {}

    getSnowFootprint(map: MapBlock[][], snowCoverMask: ReadonlySet<number>, sampleSurface?: (x: number, z: number) => number | undefined) {
        const x = Math.floor(this.position.x), z = Math.floor(this.position.z)
        const tile = map[x]?.[z]
        if (!tile || !treeGroundType(tile)) return
        const surface = sampleSurface?.(this.position.x, this.position.z) ?? tile.totalHeight
        if (Math.abs(this.renderPosition.y - surface) > .05) return
        const foot = this.snowFootprint
        foot.height = tile.height
        const snowAtBase = isSnowRoof(tile) && !snowCoverMask.has(x * map.length + z)
        if (hasSnowNearTree(map, foot, snowAtBase, snowCoverMask, !!sampleSurface)) return foot
    }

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
