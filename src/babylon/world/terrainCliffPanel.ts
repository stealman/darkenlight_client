import { Vector3 } from '@babylonjs/core'
import type { TerrainPreviewTriangle } from '@/adminUtils/terrainPreviewBatch'

export function createTerrainCliffPanel(corners: readonly [Vector3, Vector3, Vector3, Vector3],
    dx: number, dz: number, worldX: number, worldZ: number, panel: number): TerrainPreviewTriangle[] {
    let hash = Math.imul(worldX + 1, 374761393) ^ Math.imul(worldZ + 1, 668265263)
        ^ Math.imul(panel * 4 + dx + dz * 2, 1274126177)
    hash = Math.imul(hash ^ (hash >>> 13), 1597334677)
    const u = 0.34 + (hash & 255) * (0.32 / 255)
    const v = 0.36 + ((hash >>> 8) & 255) * (0.28 / 255)
    const [left, right, upperRight, upperLeft] = corners
    const width = Math.abs(right.x - left.x) + Math.abs(right.z - left.z)
    const depth = (hash & (1 << 23) ? -1 : 1) * (0.065 + ((hash >>> 24) & 255) * (0.08 / 255))
        * Math.min(1, width * 2)
    // Keep the perimeter shared with neighboring wall panels and the ground above and below.
    const center = Vector3.Lerp(Vector3.Lerp(left, right, u), Vector3.Lerp(upperLeft, upperRight, u), v)
    center.x += dx * depth
    center.z += dz * depth
    return corners.map((a, i) => {
        const b = corners[(i + 1) & 3]
        const normal = Vector3.Cross(center.subtract(a), b.subtract(a)).normalize()
        return {points: [a, b, center], normal}
    })
}
