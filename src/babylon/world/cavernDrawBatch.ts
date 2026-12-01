import {BoundingBox, Mesh, SubMesh, Vector3} from '@babylonjs/core'
import type {Plane} from '@babylonjs/core'
import {ActiveMeshFreezer} from '@/babylon/scene/activeMeshFreezer'
import {CAVERN_FACE_RANGE_SIZE} from './cavernChunks'

// Keep a gap in the batch unless omitting it saves enough triangles to pay for a separate draw.
const MIN_GAP_INDICES = 26000
const MAX_DRAW_RANGES = 3

export class CavernDrawBatch {
    readonly whole: SubMesh
    private readonly parts: {start: number; end: number; bounds: BoundingBox}[] = []
    private readonly ranges: SubMesh[]
    private readonly draws: SubMesh[][]
    private readonly wholeDraw: SubMesh[]
    private current: SubMesh[]
    private reveal = false

    constructor(private readonly mesh: Mesh, ranges: Float32Array) {
        const bounds = mesh.getBoundingInfo()
        this.whole = mesh.subMeshes[0].setBoundingInfo(bounds)
        this.current = this.wholeDraw = [this.whole]
        mesh.cullingStrategy = Mesh.CULLINGSTRATEGY_STANDARD
        const world = mesh.getWorldMatrix()
        for (let i = 0; i < ranges.length; i += CAVERN_FACE_RANGE_SIZE) {
            const [start, count, minX, minY, minZ, maxX, maxY, maxZ] = ranges.subarray(i, i + CAVERN_FACE_RANGE_SIZE)
            // Cover the rounding of baked vertex positions to hundredths of a tile.
            const min = new Vector3(minX - 0.006, minY - 0.006, minZ - 0.006)
            const max = new Vector3(maxX + 0.006, maxY + 0.006, maxZ + 0.006)
            this.parts.push({start, end: start + count, bounds: new BoundingBox(min, max, world)})
        }
        this.ranges = Array.from({length: Math.min(this.parts.length, MAX_DRAW_RANGES)}, () =>
            new SubMesh(0, 0, mesh.getTotalVertices(), 0, 0, mesh, undefined, false).setBoundingInfo(bounds))
        this.draws = [[], ...this.ranges.map((_, i) => this.ranges.slice(0, i + 1))]
        mesh.subMeshes = this.wholeDraw
        mesh.onDisposeObservable.addOnce(() => {
            this.whole.resetDrawCache()
            for (const range of this.ranges) range.resetDrawCache()
        })
    }

    update(planes: Plane[]) {
        const bounds = this.mesh.getBoundingInfo().boundingBox
        if (!bounds.isInFrustum(planes)) {
            this.select(this.draws[0])
            return
        }
        if (bounds.isCompletelyInFrustum(planes)) {
            this.select(this.wholeDraw)
            return
        }
        let start = -1, end = 0
        let first = 0, firstEnd = 0, second = 0, secondEnd = 0
        for (const part of this.parts) {
            if (!part.bounds.isInFrustum(planes)) continue
            if (start < 0) start = part.start
            else {
                const gap = part.start - end
                if (gap > MIN_GAP_INDICES && gap > secondEnd - second) {
                    if (gap > firstEnd - first) {
                        second = first
                        secondEnd = firstEnd
                        first = end
                        firstEnd = part.start
                    } else {
                        second = end
                        secondEnd = part.start
                    }
                }
            }
            end = part.end
        }
        if (start < 0) {
            this.select(this.draws[0])
            return
        }
        if (first === 0 && start === 0 && end === this.mesh.getTotalIndices()) {
            this.select(this.wholeDraw)
            return
        }
        let count = 0
        if (second && second < first) {
            this.setRange(count++, start, second)
            start = secondEnd
            second = 0
        }
        if (first) {
            this.setRange(count++, start, first)
            start = firstEnd
        }
        if (second) {
            this.setRange(count++, start, second)
            start = secondEnd
        }
        this.setRange(count++, start, end)
        this.select(this.draws[count])
    }

    setReveal(blended: SubMesh | undefined) {
        this.reveal = blended !== undefined
        this.setDraw(blended ? [this.whole, blended] : this.current)
    }

    private setRange(index: number, start: number, end: number) {
        const draw = this.ranges[index]
        draw.indexStart = start
        draw.indexCount = end - start
    }

    private select(draw: SubMesh[]) {
        this.current = draw
        if (!this.reveal) this.setDraw(draw)
    }

    private setDraw(draw: SubMesh[]) {
        if (this.mesh.subMeshes === draw) return
        this.mesh.subMeshes = draw
        ActiveMeshFreezer.invalidate()
    }
}
