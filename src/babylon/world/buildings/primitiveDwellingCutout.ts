import { BoundingBox, Matrix, SubMesh, Vector3 } from '@babylonjs/core'
import type { Material, Mesh } from '@babylonjs/core'
import type { HouseCutoutQuery } from './houseCutoutQuery'
import type { getHouseVisibility } from './houseVisibility'

export const CAMP_CUTOUT_MASK = 'campCutoutMask'
// Keep separate 16-bit wall and roof masks so both are exact in float attributes.
const maskStride = 2
const instanceBuffers = [['matrix', 16], ['campWeather', 3], ['campGround', 4]] as const
type Visibility = ReturnType<typeof getHouseVisibility>
type LocalBounds = {min: Vector3, max: Vector3}

export class PrimitiveDwellingCutout {
    private readonly parts = new Map<number, LocalBounds>()
    private readonly world = Matrix.Identity()
    private readonly point = Vector3.Zero()
    private readonly placements: Map<number, BoundingBox>[] = []
    private readonly opaqueMaterial: Material
    private maskedProbe?: SubMesh
    private maskBufferBound = false
    private alphaMesh?: Mesh
    private sourceBuffers: readonly Float32Array[] = []
    private alphaBuffers: Float32Array[] = []
    private opaqueMasks = new Float32Array(0)
    private selectedMasks = new Float32Array(0)
    private alphaMasks = new Float32Array(0)
    private requestedCount = 0
    private dirty = false
    private waitingForShader = false

    constructor(private readonly source: Mesh, positions: ArrayLike<number>, parts: readonly number[],
        private readonly getMaskedMaterial: () => Material, private readonly createAlphaMesh: () => Mesh) {
        this.opaqueMaterial = source.material!
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i]
            // Part zero contains the floor and furnishings.
            if (!part) continue
            this.point.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
            const bounds = this.parts.get(part)
            if (bounds) {
                bounds.min.minimizeInPlace(this.point)
                bounds.max.maximizeInPlace(this.point)
            } else this.parts.set(part, {min: this.point.clone(), max: this.point.clone()})
        }
    }

    setInstances(matrices: Float32Array, weather: Float32Array, ground: Float32Array) {
        this.reset()
        this.sourceBuffers = [matrices, weather, ground]
        const count = weather.length / 3
        this.opaqueMasks = new Float32Array(count * maskStride)
        this.selectedMasks = new Float32Array(count * maskStride)
        const parentWorld = this.source.computeWorldMatrix(true)
        this.placements.length = 0
        for (let i = 0; i < count; i++) {
            Matrix.FromArrayToRef(matrices, i * 16, this.world)
            this.world.multiplyToRef(parentWorld, this.world)
            const bounds = new Map<number, BoundingBox>()
            for (const [part, {min, max}] of this.parts) bounds.set(part, new BoundingBox(min, max, this.world))
            this.placements.push(bounds)
        }
    }

    select(query: HouseCutoutQuery, {interior, nearWalls, view}: Visibility) {
        if (!this.source.isEnabled()) return
        const weather = this.sourceBuffers[1]
        this.requestedCount = 0
        for (let i = 0; i < this.placements.length; i++) {
            const slot = weather[i * 3 + 2]
            const walls = slot === interior.x ? nearWalls.x : slot === interior.y ? nearWalls.y : undefined
            const roofHidden = walls !== undefined || view.x > .5
            let wallMask = 0, roofMask = 0
            for (const [part, bounds] of this.placements[i]) {
                if (part >= 16 && roofHidden) continue
                if (walls !== undefined && (part & ~walls) !== 0) continue
                query.bounds.min.copyFrom(bounds.minimumWorld)
                query.bounds.max.copyFrom(bounds.maximumWorld)
                if (!query.player.intersects(query.bounds) && !query.target.intersects(query.bounds)) continue
                if (part < 16) wallMask |= 1 << part
                else roofMask |= 1 << (part - 16)
            }
            const offset = i * maskStride
            this.dirty ||= wallMask !== this.selectedMasks[offset] || roofMask !== this.selectedMasks[offset + 1]
            this.selectedMasks[offset] = wallMask
            this.selectedMasks[offset + 1] = roofMask
            if (wallMask || roofMask) this.requestedCount++
        }
    }

    apply() {
        if (!this.dirty && !this.waitingForShader) return
        if (!this.requestedCount) {
            this.reset()
            return
        }
        const alpha = this.alphaMesh ??= this.createAlphaMesh()
        if (this.dirty) this.uploadAlphaInstances(alpha)
        this.dirty = false
        if (!this.maskBufferBound) {
            this.source.thinInstanceSetBuffer(CAMP_CUTOUT_MASK, this.opaqueMasks, maskStride, false)
            this.maskBufferBound = true
        }
        const maskedMaterial = this.getMaskedMaterial()
        if (!this.maskedProbe) {
            // Compile the masked variant without changing the submesh currently being drawn.
            const probe = this.maskedProbe = new SubMesh(0, 0, 0, 0, 0, this.source, undefined, false, false)
            this.source.onDisposeObservable.addOnce(() => probe.resetDrawCache())
        }
        if (!alpha.isReady(true, true) || !maskedMaterial.isReadyForSubMesh(this.source, this.maskedProbe, true)) {
            this.hideAlphaMesh()
            this.waitingForShader = true
            return
        }
        this.opaqueMasks.set(this.selectedMasks)
        this.source.thinInstanceBufferUpdated(CAMP_CUTOUT_MASK)
        this.source.material = maskedMaterial
        alpha.setEnabled(true)
        this.waitingForShader = false
    }

    reset() {
        this.hideAlphaMesh()
        if (this.maskBufferBound) {
            this.source.thinInstanceSetBuffer(CAMP_CUTOUT_MASK, null)
            this.maskBufferBound = false
        }
        this.opaqueMasks.fill(0)
        this.selectedMasks.fill(0)
        this.requestedCount = 0
        this.dirty = this.waitingForShader = false
    }

    private hideAlphaMesh() {
        this.source.material = this.opaqueMaterial
        this.alphaMesh?.setEnabled(false)
    }

    private uploadAlphaInstances(alpha: Mesh) {
        const grow = this.alphaMasks.length < this.requestedCount * maskStride
        if (grow) {
            const capacity = Math.max(this.placements.length, this.requestedCount)
            this.alphaMasks = new Float32Array(capacity * maskStride)
            this.alphaBuffers = instanceBuffers.map(([, stride]) => new Float32Array(capacity * stride))
        }
        let next = 0
        for (let i = 0; i < this.placements.length; i++) {
            const offset = i * maskStride
            const wallMask = this.selectedMasks[offset], roofMask = this.selectedMasks[offset + 1]
            if (!wallMask && !roofMask) continue
            this.alphaMasks[next * maskStride] = wallMask
            this.alphaMasks[next * maskStride + 1] = roofMask
            for (let j = 0; j < instanceBuffers.length; j++) {
                const stride = instanceBuffers[j][1]
                this.alphaBuffers[j].set(this.sourceBuffers[j].subarray(i * stride, (i + 1) * stride), next * stride)
            }
            next++
        }
        for (const [i, [name, stride]] of instanceBuffers.entries()) {
            if (grow) alpha.thinInstanceSetBuffer(name, this.alphaBuffers[i], stride, false)
            else alpha.thinInstanceBufferUpdated(name)
        }
        if (grow) alpha.thinInstanceSetBuffer(CAMP_CUTOUT_MASK, this.alphaMasks, maskStride, false)
        else alpha.thinInstanceBufferUpdated(CAMP_CUTOUT_MASK)
        alpha.thinInstanceCount = this.requestedCount
        alpha.thinInstanceRefreshBoundingInfo()
    }
}
