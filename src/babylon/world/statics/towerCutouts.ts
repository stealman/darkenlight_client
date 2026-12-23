import { Vector3 } from '@babylonjs/core'
import type { Material } from '@babylonjs/core'
import type { Targetable } from '@/gui/targettingManager'
import { HouseCutoutBatch } from '../buildings/houseCutoutBatch'
import { MASONRY_TOP_EXPOSURE } from '../masonryTopWeathering'
import type { ScreenRevealQuery } from '../screenRevealQuery'
import type { Prefab } from '../worldRenderer'
import { STATIC_TERRAIN_CONTACT_ATTRIBUTE } from './staticTerrainContact'

// Above the packed stone finishes (including the crypt recess at 8 * 8).
export const TOWER_CUTOUT_U_OFFSET = 128

// The projected tree circle includes some depth behind the actor. On a tall
// wall that can reveal stones above an actor standing in front of the tower.
function crossesTower(camera: Vector3, actor: Vector3, center: Vector3) {
    const dx = camera.x - actor.x, dz = camera.z - actor.z
    const x = center.x - actor.x, z = center.z - actor.z
    const t = Math.min(1, (x * dx + z * dz) / Math.max(1e-6, dx * dx + dz * dz))
    return t > 0 && (x - dx * t) ** 2 + (z - dz * t) ** 2 <= 2.8 ** 2
}

// Keep the original opaque masonry batch and its instance indices. Only
// stones crossing a projected character circle need the blended material.
export class TowerCutouts {
    private readonly batch: HouseCutoutBatch
    private readonly ranges: {center: Vector3, start: number, end: number}[] = []
    private readonly bounds = {min: Vector3.Zero(), max: Vector3.Zero()}
    private rebuilt = false

    constructor(private readonly source: Prefab, createMaterial: () => Material) {
        this.batch = new HouseCutoutBatch(source, 'towerCutout', createMaterial,
            [STATIC_TERRAIN_CONTACT_ATTRIBUTE, MASONRY_TOP_EXPOSURE], TOWER_CUTOUT_U_OFFSET)
    }

    get hasTowers() { return this.ranges.length > 0 }
    get enabled() { return this.batch.mesh.isEnabled(false) }

    reset() {
        if (!this.hasTowers) return
        this.ranges.length = 0
        this.batch.reset()
    }

    add(center: Vector3, start: number) {
        this.ranges.push({center, start, end: this.source.matrices.length})
        this.rebuilt = true
    }

    update(query: ScreenRevealQuery, changed: boolean, camera: Vector3, player: Vector3 | null,
        target: Vector3 | null, mobs?: readonly Targetable[]) {
        if (changed || this.rebuilt) {
            // Tree picking leaves the frustums in the last tree's local space.
            if (!changed) query.transform(query.projection)
            this.rebuilt = false
            const {min, max} = this.bounds
            const {candidates} = this.batch
            candidates.length = 0
            for (const {center, start, end} of this.ranges) {
                min.copyFrom(center).addInPlaceFromFloats(-2.8, -.5, -2.8)
                max.copyFrom(center).addInPlaceFromFloats(2.8, 7.3, 2.8)
                if (!query.intersects(this.bounds)) continue
                let blocking = (player && crossesTower(camera, player, center)) || (target && crossesTower(camera, target, center))
                if (!blocking && mobs) for (const mob of mobs) {
                    if (crossesTower(camera, mob.getTargetMarkerPosition?.() ?? mob.pos, center)) {
                        blocking = true
                        break
                    }
                }
                if (!blocking) continue
                for (let i = start; i < end; i++) {
                    const m = this.source.matrices[i].m
                    // Half-unit mesh offset and clearance for the chipped crown.
                    const x = m[12], y = m[13] - .5, z = m[14]
                    min.set(x - .88, y - .55, z - .88)
                    max.set(x + .88, y + .55, z + .88)
                    if (query.intersects(this.bounds)) candidates.push(i)
                }
            }
        }
        // Also retry pending shader compilation when the camera is stationary.
        this.batch.apply()
    }

    hide() {
        this.batch.candidates.length = 0
        this.batch.apply()
    }
}
