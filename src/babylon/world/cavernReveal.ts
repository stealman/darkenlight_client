import {BoundingInfo, Matrix, Ray, SubMesh, Vector3, Vector4} from '@babylonjs/core'
import type {Camera, Mesh, PBRMaterial, TransformNode} from '@babylonjs/core'
import {ActiveMeshFreezer} from '@/babylon/scene/activeMeshFreezer'
import type {CavernRockMesh} from './cavernChunks'
import {projectScreenReveal} from './screenReveal'
import {TreeRevealFrustum} from './trees/treeRevealBounds'

const PATCH_SIZE = 3
const QUERY_INTERVAL_MS = 45
const FADE_IN_SECONDS = 0.22
const FADE_OUT_SECONDS = 0.34
const BODY_PROBES = [[0, 0.53], [0, 0.20], [0, 0.85], [-0.20, 0.56], [0.20, 0.56]]

type Patch = {min: Vector3; max: Vector3; start: number; count: number}
type RevealVolume = {frustum: TreeRevealFrustum; plane: Vector4; viewDepth: Vector3; material: PBRMaterial}

// Small, contiguous groups let us change the draw ranges without moving vertex data.
function groupRockFaces({positions, indices}: CavernRockMesh) {
    const groups = new Map<number, {min: Vector3; max: Vector3; faces: number[]}>()
    for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
        const ax = positions[a], ay = positions[a + 1], az = positions[a + 2]
        const bx = positions[b], by = positions[b + 1], bz = positions[b + 2]
        const cx = positions[c], cy = positions[c + 1], cz = positions[c + 2]
        const x = Math.floor((ax + bx + cx) / (3 * PATCH_SIZE))
        const z = Math.floor((az + bz + cz) / (3 * PATCH_SIZE))
        const key = x * 65536 + z
        let group = groups.get(key)
        if (!group) {
            group = {min: new Vector3(Infinity, Infinity, Infinity), max: new Vector3(-Infinity, -Infinity, -Infinity), faces: []}
            groups.set(key, group)
        }
        const {min, max, faces} = group
        min.set(Math.min(min.x, ax, bx, cx), Math.min(min.y, ay, by, cy), Math.min(min.z, az, bz, cz))
        max.set(Math.max(max.x, ax, bx, cx), Math.max(max.y, ay, by, cy), Math.max(max.z, az, bz, cz))
        faces.push(indices[i], indices[i + 1], indices[i + 2])
    }
    const sorted = new Uint16Array(indices.length)
    const patches: Patch[] = []
    let start = 0
    for (const {min, max, faces} of groups.values()) {
        sorted.set(faces, start)
        patches.push({min, max, start, count: faces.length})
        start += faces.length
    }
    return {patches, sorted}
}

const rayBoundsMin = Vector3.Zero(), rayBoundsMax = Vector3.Zero()
const a = Vector3.Zero(), b = Vector3.Zero(), c = Vector3.Zero()
const ab = Vector3.Zero(), ac = Vector3.Zero(), faceNormal = Vector3.Zero()

export class CavernRevealChunk {
    private readonly patches: Patch[]
    private readonly indices: Uint16Array
    private readonly positions: Float32Array
    private readonly opaque: SubMesh
    private readonly blended: SubMesh
    private selection: number[] = []
    private nextSelection: number[] = []
    private readonly blendOrder: number[] = []
    private readonly viewDepth = Vector3.Zero()
    private readonly blendBounds: BoundingInfo
    private sortDepths?: Float32Array
    private partitioned?: Uint16Array
    private split = false

    constructor(private readonly mesh: Mesh, rock: CavernRockMesh) {
        const {patches, sorted} = groupRockFaces(rock)
        this.patches = patches
        this.positions = rock.positions
        this.indices = sorted
        mesh.setIndices(sorted, null, true, true)
        const bounds = mesh.getBoundingInfo()
        this.blendBounds = new BoundingInfo(bounds.minimum, bounds.maximum, mesh.getWorldMatrix())
        this.opaque = mesh.subMeshes[0].setBoundingInfo(bounds)
        this.blended = new SubMesh(1, 0, mesh.getTotalVertices(), 0, 0, mesh, undefined, false).setBoundingInfo(this.blendBounds)
        mesh.subMeshes.pop()
        mesh.onDisposeObservable.addOnce(() => this.blended.resetDrawCache())
    }

    occludes(ray: Ray) {
        const {origin, direction, length} = ray
        const endX = origin.x + direction.x * length, endY = origin.y + direction.y * length, endZ = origin.z + direction.z * length
        rayBoundsMin.set(Math.min(origin.x, endX), Math.min(origin.y, endY), Math.min(origin.z, endZ))
        rayBoundsMax.set(Math.max(origin.x, endX), Math.max(origin.y, endY), Math.max(origin.z, endZ))
        const {positions, indices} = this
        for (const {min, max, start, count} of this.patches) {
            if (max.x < rayBoundsMin.x || min.x > rayBoundsMax.x || max.y < rayBoundsMin.y || min.y > rayBoundsMax.y
                || max.z < rayBoundsMin.z || min.z > rayBoundsMax.z || !ray.intersectsBoxMinMax(min, max)) continue
            for (let i = start; i < start + count; i += 3) {
                Vector3.FromArrayToRef(positions, indices[i] * 3, a)
                Vector3.FromArrayToRef(positions, indices[i + 1] * 3, b)
                Vector3.FromArrayToRef(positions, indices[i + 2] * 3, c)
                b.subtractToRef(a, ab)
                c.subtractToRef(a, ac)
                Vector3.CrossToRef(ab, ac, faceNormal)
                // Babylon's front faces use the opposite winding to ab × ac.
                if (Vector3.Dot(faceNormal, direction) <= 0) continue
                const hit = ray.intersectsTriangle(a, b, c)
                if (hit && hit.distance >= 0) return true
            }
        }
        return false
    }

    apply(reveal?: RevealVolume) {
        const {mesh, opaque, blended, indices, positions, nextSelection} = this
        nextSelection.length = 0
        if (reveal) {
            const {frustum, plane: {x: towardX, y: towardZ, z: offset, w: floorY}} = reveal
            for (const patch of this.patches) {
                const {min, max, start, count} = patch
                if (max.y <= floorY || towardX * (towardX > 0 ? max.x : min.x) + towardZ * (towardZ > 0 ? max.z : min.z) + offset <= 0
                    || !frustum.intersects(patch)) continue
                // Leave the background in the opaque draw so the blended rock always has something to blend over.
                for (let i = start; i < start + count; i += 3) {
                    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
                    if (Math.max(positions[a + 1], positions[b + 1], positions[c + 1]) <= floorY) continue
                    const depth = Math.max(towardX * positions[a] + towardZ * positions[a + 2],
                        towardX * positions[b] + towardZ * positions[b + 2], towardX * positions[c] + towardZ * positions[c + 2]) + offset
                    if (depth > 0) nextSelection.push(i)
                }
            }
        }
        const count = nextSelection.length * 3
        const sameOrder = !count || this.viewDepth.equalsWithEpsilon(reveal!.viewDepth, 0.0001)
        if (sameOrder && nextSelection.length === this.selection.length && nextSelection.every((face, i) => face === this.selection[i])) return true
        // Keep the opaque rock visible while the blended shader compiles.
        if (count && !reveal!.material.isReadyForSubMesh(mesh, blended)) return false
        this.nextSelection = this.selection
        this.selection = nextSelection
        const opaqueCount = indices.length - count
        if (count) {
            const partitioned = this.partitioned ??= new Uint16Array(indices.length)
            let opaqueAt = 0, selected = 0
            for (let i = 0; i < indices.length; i += 3) {
                if (nextSelection[selected] === i) {
                    selected++
                    continue
                }
                partitioned[opaqueAt++] = indices[i]
                partitioned[opaqueAt++] = indices[i + 1]
                partitioned[opaqueAt++] = indices[i + 2]
            }
            this.writeBlendedFaces(partitioned, opaqueCount, reveal!.viewDepth)
            mesh.updateIndices(partitioned, 0)
        } else mesh.updateIndices(indices, 0)
        opaque.indexCount = opaqueCount
        blended.indexStart = opaqueCount
        blended.indexCount = count
        if (this.split !== (count > 0)) {
            this.split = count > 0
            if (this.split) mesh.subMeshes.push(blended)
            else mesh.subMeshes.pop()
            ActiveMeshFreezer.invalidate()
        }
        return true
    }

    private writeBlendedFaces(partitioned: Uint16Array, offset: number, viewDepth: Vector3) {
        const {blendOrder, indices, positions} = this
        const depths = this.sortDepths ??= new Float32Array(indices.length / 3)
        this.viewDepth.copyFrom(viewDepth)
        blendOrder.length = 0
        let minX = Infinity, minY = Infinity, minZ = Infinity
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
        for (const i of this.selection) {
            let depth = 0
            for (let j = 0; j < 3; j++) {
                const vertex = indices[i + j] * 3
                const x = positions[vertex], y = positions[vertex + 1], z = positions[vertex + 2]
                depth += x * viewDepth.x + y * viewDepth.y + z * viewDepth.z
                minX = Math.min(minX, x)
                minY = Math.min(minY, y)
                minZ = Math.min(minZ, z)
                maxX = Math.max(maxX, x)
                maxY = Math.max(maxY, y)
                maxZ = Math.max(maxZ, z)
            }
            depths[i / 3] = depth
            blendOrder.push(i)
        }
        // The blended draw writes depth. Farther faces must colour the background before the foreground covers them.
        blendOrder.sort((a, b) => depths[b / 3] - depths[a / 3])
        for (const i of blendOrder) {
            partitioned[offset++] = indices[i]
            partitioned[offset++] = indices[i + 1]
            partitioned[offset++] = indices[i + 2]
        }
        this.blendBounds.reConstruct(a.set(minX, minY, minZ), b.set(maxX, maxY, maxZ), this.mesh.getWorldMatrix())
    }
}

export class CavernPlayerReveal {
    readonly screen = Vector4.Zero()
    // The horizontal plane faces the camera, with its offset and the player's floor height in z/w.
    readonly plane = Vector4.Zero()
    private fade = 0
    private readonly active = new Set<CavernRevealChunk>()
    private readonly frustum = new TreeRevealFrustum()
    private readonly viewProjection = Matrix.Identity()
    private readonly previousView = Matrix.Identity()
    private readonly localView = Matrix.Identity()
    private readonly viewDepth = Vector3.Zero()
    private readonly localFromWorld = Matrix.Identity()
    private readonly previousCenter = new Vector3(NaN, NaN, NaN)
    private readonly previousViewport = Vector4.Zero()
    private readonly center = Vector3.Zero()
    private readonly point = Vector3.Zero()
    private readonly right = Vector3.Zero()
    private readonly ndc = Vector4.Zero()
    private readonly localPlane = Vector4.Zero()
    private readonly ray = new Ray(Vector3.Zero(), Vector3.Zero())
    private dirty = true
    private occluded = false
    private waitingForShader = false
    private nextQuery = 0

    constructor(private readonly origin: TransformNode) {}

    get strength() {
        const t = this.fade
        return 0.78 * t * t * (3 - 2 * t)
    }

    setActive(chunk: CavernRevealChunk, enabled: boolean) {
        if (enabled) this.active.add(chunk)
        else {
            chunk.apply()
            this.active.delete(chunk)
        }
        this.dirty = true
    }

    update(camera: Camera, feet: Vector3 | null, height: number, dt: number, material: PBRMaterial) {
        if (!feet || !this.active.size) {
            if (this.occluded || this.fade || this.screen.z) {
                for (const chunk of this.active) chunk.apply()
                this.occluded = false
                this.waitingForShader = false
                this.fade = this.screen.z = 0
                this.previousCenter.set(NaN, NaN, NaN)
                this.dirty = true
            }
            return
        }
        const engine = camera.getEngine(), viewport = camera.viewport
        const ox = viewport.x * engine.getRenderWidth(), oy = viewport.y * engine.getRenderHeight()
        const width = viewport.width * engine.getRenderWidth(), heightPx = viewport.height * engine.getRenderHeight()
        this.center.copyFrom(feet).addInPlaceFromFloats(0, height * 0.53, 0)
        camera.getViewMatrix().multiplyToRef(camera.getProjectionMatrix(), this.viewProjection)
        if (!this.previousView.equals(this.viewProjection) || !this.previousCenter.equals(this.center)
            || !this.previousViewport.equalsToFloats(ox, oy, width, heightPx)) {
            this.previousView.copyFrom(this.viewProjection)
            this.previousCenter.copyFrom(this.center)
            this.previousViewport.set(ox, oy, width, heightPx)
            projectScreenReveal(camera, this.center, Math.max(1.25, height * 0.68), this.screen, this.point)
            this.dirty = true
        }
        const now = performance.now()
        if (this.dirty && now >= this.nextQuery) {
            this.nextQuery = now + QUERY_INTERVAL_MS
            this.dirty = false
            this.occluded = this.screen.z > 0 && this.probe(camera, feet, height)
            this.waitingForShader = false
            if (this.screen.z > 0 && (this.occluded || this.fade > 0)) {
                const dx = camera.globalPosition.x - feet.x, dz = camera.globalPosition.z - feet.z
                const distance = Math.hypot(dx, dz) || 1
                const nx = dx / distance, nz = dz / distance
                const origin = this.origin.getAbsolutePosition()
                this.plane.set(nx, nz, -nx * feet.x - nz * feet.z, feet.y)
                this.localPlane.set(nx, nz, nx * (origin.x - feet.x) + nz * (origin.z - feet.z), feet.y - origin.y)
                this.origin.getWorldMatrix().multiplyToRef(this.viewProjection, this.localView)
                const {x, y, z} = this.screen, radius = 1.15 / Math.sqrt(z)
                // Only use the four screen sides here. The same foreground plane as the shader classifies the faces.
                const far = engine.useReverseDepthBuffer ? (engine.isNDCHalfZRange ? 0 : -1) : 1
                this.ndc.set((x - ox) * 2 / width - 1, (y - oy) * 2 / heightPx - 1, 1, far)
                this.frustum.update(this.localView, this.ndc, 2 * radius / width, 2 * radius / heightPx, engine.useReverseDepthBuffer)
                const view = camera.getViewMatrix().m
                const depthSign = camera.getScene().useRightHandedSystem ? -1 : 1
                this.viewDepth.set(view[2] * depthSign, view[6] * depthSign, view[10] * depthSign)
                const reveal = {frustum: this.frustum, plane: this.localPlane, viewDepth: this.viewDepth, material}
                for (const chunk of this.active) {
                    if (!chunk.apply(reveal)) this.dirty = this.waitingForShader = true
                }
            }
        }
        if (this.occluded && this.waitingForShader) return
        const before = this.fade
        this.fade = this.occluded ? Math.min(1, before + dt / FADE_IN_SECONDS) : Math.max(0, before - dt / FADE_OUT_SECONDS)
        if (before > 0 && this.fade === 0) for (const chunk of this.active) chunk.apply()
    }

    private probe(camera: Camera, feet: Vector3, height: number) {
        this.origin.getWorldMatrix().invertToRef(this.localFromWorld)
        Vector3.TransformCoordinatesToRef(camera.globalPosition, this.localFromWorld, this.ray.origin)
        camera.getDirectionToRef(Vector3.RightReadOnly, this.right)
        for (const [horizontal, vertical] of BODY_PROBES) {
            this.right.scaleToRef(horizontal * height, this.point)
            this.point.addInPlace(feet).addInPlaceFromFloats(0, vertical * height, 0)
            Vector3.TransformCoordinatesToRef(this.point, this.localFromWorld, this.point)
            this.point.subtractToRef(this.ray.origin, this.ray.direction)
            const distance = this.ray.direction.length()
            this.ray.length = distance - 0.025
            this.ray.direction.scaleInPlace(1 / distance)
            for (const chunk of this.active) if (chunk.occludes(this.ray)) return true
        }
        return false
    }
}
