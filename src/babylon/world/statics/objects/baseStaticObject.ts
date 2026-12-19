import { Mesh, Vector2, Vector3 } from '@babylonjs/core'
import { Prefab, WorldRenderer } from '@/babylon/world/worldRenderer'
import { StaticObjectInfo, StaticObjectsCodebook } from '@/babylon/world/statics/staticsCodebook'
import type { ContactShadowFootprint } from '@/babylon/world/terrainContactShadow'

type MatrixCapture = {prefab: Prefab, start: number, baseY: number[]}

export interface StaticObject {
    readonly status?: BaseStaticObject['status']
    type: number
    position: Vector3
    renderPosition: Vector3
    prefab: Prefab | null
    secondaryPrefab?: Prefab

    render(): void
    getContactShadowSize?(): {width: number, depth: number} | undefined
    appendContactShadowFootprints?(footprints: ContactShadowFootprint[], height: number): void
    onVisible(): void
    onHidden(): void
    dispose(): void
    getSize(): number
    getSizeX(): number
    getSizeZ(): number
    isBlocking(): boolean
    isObjectInCollision(tgtX: number, tgtZ: number, size: number): boolean
    getCollisionTolerance(): number
    getWalkableHeight(): number | null
    getPlacementSurfaceHeight(): number | null
    shouldPlaceOnStatic(): boolean
    clearRenderMatrixCapture(): void
    captureRenderMatrices(blockStart: number, prefabStart: number, translucentStart: number, secondaryStart: number): void
    applyDeleteBounceOffset(offset: number): Mesh[]
}

export abstract class BaseStaticObject implements StaticObject {
    type: number
    position: Vector3
    renderPosition: Vector3
    rotation: number
    material: Vector2
    prefab: Prefab | null
    secondaryPrefab?: Prefab
    objectInfo: StaticObjectInfo
    status: any
    private readonly renderMatrixCaptures: MatrixCapture[] = []
    private renderMatrixCaptureCount = 0

    protected constructor(type: number, position: Vector3, rotation: number, material: Vector2, prefab: Prefab | null) {
        this.type = type
        this.position = position
        this.rotation = rotation
        this.material = material
        this.prefab = prefab
        this.objectInfo = StaticObjectsCodebook.get(type)!
        this.renderPosition = new Vector3(position.x - 0.5 + this.getSizeX() / 2, position.y, position.z - 0.5 + this.getSizeZ() / 2)
    }

    getSize(): number {
        return Math.max(this.getSizeX(), this.getSizeZ())
    }

    getSizeX(): number {
        return this.isRotatedFootprint() ? this.objectInfo.sizeZ : this.objectInfo.sizeX
    }

    getSizeZ(): number {
        return this.isRotatedFootprint() ? this.objectInfo.sizeX : this.objectInfo.sizeZ
    }

    private isRotatedFootprint(): boolean {
        return this.status?.facing === '-X' || this.status?.facing === '+X'
    }

    isBlocking(): boolean {
        return this.objectInfo.blocking
    }

    getCollisionTolerance(): number {
        return this.objectInfo.collisionTolerance
    }

    protected getCollisionSize(axis: 'x' | 'z'): number {
        return axis === 'x' ? this.getSizeX() : this.getSizeZ()
    }

    getWalkableHeight(): number | null {
        return null
    }

    getPlacementSurfaceHeight(): number | null {
        return this.getWalkableHeight()
    }

    shouldPlaceOnStatic(): boolean {
        return false
    }

    clearRenderMatrixCapture() {
        this.renderMatrixCaptureCount = 0
    }

    captureRenderMatrices(blockStart: number, prefabStart: number, translucentStart: number, secondaryStart: number) {
        this.renderMatrixCaptureCount = 0
        this.captureMatrixHeights(WorldRenderer.block1!, blockStart)
        this.captureMatrixHeights(this.prefab, prefabStart)
        this.captureMatrixHeights(WorldRenderer.translucentPlane!, translucentStart)
        this.captureMatrixHeights(this.secondaryPrefab, secondaryStart)
        this.captureAdditionalRenderMatrices()
    }

    protected captureAdditionalRenderMatrices() {}

    protected captureMatrixHeights(prefab: Prefab | null | undefined, start: number) {
        if (!prefab || start >= prefab.matrices.length) return
        const slot = this.renderMatrixCaptureCount++
        const capture = this.renderMatrixCaptures[slot] ??= {prefab, start, baseY: []}
        capture.prefab = prefab
        capture.start = start
        capture.baseY.length = prefab.matrices.length - start
        for (let i = 0; i < capture.baseY.length; i++) capture.baseY[i] = prefab.matrices[start + i].m[13]
    }

    applyDeleteBounceOffset(offset: number): Mesh[] {
        const changedMeshes: Mesh[] = []
        for (let slot = 0; slot < this.renderMatrixCaptureCount; slot++) {
            const {prefab, start, baseY} = this.renderMatrixCaptures[slot]
            const buffer = prefab.matrixBuffer
            if (!buffer.length) continue
            for (let i = 0; i < baseY.length; i++) buffer[(start + i) * 16 + 13] = baseY[i] + offset
            changedMeshes.push(prefab.mesh)
        }
        this.onDeleteBounceOffset(offset)
        return changedMeshes
    }

    protected onDeleteBounceOffset(_offset: number) {
    }

    isObjectInCollision(tgtX: number, tgtZ: number, size: number): boolean {
        if (!this.isBlocking()) {
            return false
        }

        const moverHalf = size / 2

        const moverMinX = tgtX - moverHalf
        const moverMaxX = tgtX + moverHalf
        const moverMinZ = tgtZ - moverHalf
        const moverMaxZ = tgtZ + moverHalf

        const tol = this.getCollisionTolerance()

        const objMinX = this.position.x + tol - 0.5
        const objMaxX = this.position.x + this.getCollisionSize('x') - (tol + 0.5)
        const objMinZ = this.position.z + tol - 0.5
        const objMaxZ = this.position.z + this.getCollisionSize('z') - (tol + 0.5)

        return (moverMinX < objMaxX && moverMaxX > objMinX && moverMinZ < objMaxZ && moverMaxZ > objMinZ)
    }

    onVisible() {
    }

    onHidden() {
    }

    dispose() {
    }

    abstract render(): void
}
