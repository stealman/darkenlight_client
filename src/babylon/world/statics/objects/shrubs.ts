import { Vector2, Vector3 } from '@babylonjs/core'
import { TreeManager } from '@/babylon/world/treeManager'
import { isSnowRoof } from '@/babylon/world/terrainRoofShape'
import { createShrubSnowFootprint, hasSnowNearTree, treeGroundType } from '@/babylon/world/trees/treeGroundSurface'
import type { MapBlock } from '@/data/worldDataManager'
import type { TreePlacement } from '@/babylon/world/trees/treeRenderer'
import { shrubClumps } from './shrubVariants'
import type { TreeSurfaceDetail } from '@/babylon/world/trees/treeSpecies'
import { createStaticVariation } from '../staticVariation'
import { BaseStaticObject } from './baseStaticObject'

let nextShrubId = -1

export class Shrub extends BaseStaticObject {
    private readonly clumps: {foliage: TreePlacement, shadow: TreePlacement}[]
    readonly snowFootprint: ReturnType<typeof createShrubSnowFootprint>
    readonly reactsToMovement: boolean

    constructor(type: number, position: Vector3, rotation: number, readonly variantIndex: number,
        variation: ReturnType<typeof createStaticVariation>) {
        super(type, position, rotation, Vector2.Zero(), null)
        this.reactsToMovement = !this.isBlocking() || this.getSize() === 3
        this.snowFootprint = createShrubSnowFootprint(this.renderPosition.x, this.renderPosition.z, this.getSize(),
            variation.unit(0, 2), variation.unit(0, 3))
        this.clumps = shrubClumps(type, variantIndex, variation).map(({variant, x, z, scale}, i) => {
            const position = i ? this.renderPosition.add(new Vector3(x, 0, z)) : this.renderPosition
            const foliage: TreePlacement = {id: nextShrubId--, variant, position, size: scale, snow: 0, detail: 'HIGH',
                skipReveal: true, shrubMotion: !i && this.isBlocking() ? 'impact' : 'pass'}
            return {foliage, shadow: {...foliage, detail: 'SHADOW', shadowOnly: true, shrubMotion: undefined}}
        })
    }

    // Submitted by the shared tree renderer after static visibility is resolved.
    render() {}

    getSnowFootprint(map: MapBlock[][], snowCoverMask: ReadonlySet<number>, sampleSurface?: (x: number, z: number) => number | undefined) {
        const x = Math.floor(this.renderPosition.x), z = Math.floor(this.renderPosition.z)
        const tile = map[x]?.[z]
        if (!tile || !treeGroundType(tile)) return
        const surface = sampleSurface?.(x, z) ?? tile.totalHeight
        if (Math.abs(this.renderPosition.y - surface) > .05) return
        const foot = this.snowFootprint
        foot.height = tile.height
        const snowAtBase = isSnowRoof(tile) && !snowCoverMask.has(x * map.length + z)
        if (hasSnowNearTree(map, foot, snowAtBase, snowCoverMask, !!sampleSurface)) return foot
    }

    appendPlacements(placements: TreePlacement[], detail: TreeSurfaceDetail, shadows: boolean,
        sampleSurface?: (x: number, z: number) => number | undefined) {
        for (const {foliage, shadow} of this.clumps) {
            const p = foliage.position
            if (p !== this.renderPosition) p.y = sampleSurface?.(p.x, p.z) ?? this.renderPosition.y
            foliage.detail = detail
            placements.push(foliage)
            if (shadows) placements.push(shadow)
        }
    }

    applyDeleteBounceOffset(offset: number) {
        for (const {foliage} of this.clumps) TreeManager.setPlacementYOffset(foliage.id, offset)
        return []
    }
}
