import {BoundingInfo, Matrix, Ray, SubMesh, Vector3, Vector4} from '@babylonjs/core'
import type {Camera, Mesh, PBRMaterial, TransformNode} from '@babylonjs/core'
import type {Targetable} from '@/gui/targettingManager'
import {CAVERN_FACE_RANGE_SIZE, type CavernFaceMesh} from './cavernChunks'
import type {CavernDrawBatch} from './cavernDrawBatch'
import {projectScreenReveal} from './screenReveal'
import {TreeRevealFrustum} from './trees/treeRevealBounds'

const QUERY_INTERVAL_MS = 45
const FADE_IN_SECONDS = 0.22
const FADE_OUT_SECONDS = 0.34
const BODY_PROBES = [[0, 0.53], [0, 0.20], [0, 0.85], [-0.20, 0.56], [0.20, 0.56]]
const ARCHWAY_PROBES = [[0, 0.53], [0, 0.12], [0, 1.04], [-0.29, 0.60], [0.29, 0.60]]

type Patch = {min: Vector3; max: Vector3; start: number; count: number}
type RevealVolume = {frustum: TreeRevealFrustum; plane: Vector4; viewDepth: Vector3}

function patchPlane(volume: RevealVolume | undefined, patch: Patch) {
    if (!volume) return
    const {min, max} = patch
    const {x, y, z, w} = volume.plane
    if (max.y > w && x * (x > 0 ? max.x : min.x) + y * (y > 0 ? max.z : min.z) + z > 0
        && volume.frustum.intersects(patch)) return volume.plane
}

function inForeground(plane: Vector4, positions: Float32Array, a: number, b: number, c: number) {
    const {x, y, z, w} = plane
    return Math.max(positions[a + 1], positions[b + 1], positions[c + 1]) > w
        && Math.max(x * positions[a] + y * positions[a + 2], x * positions[b] + y * positions[b + 2],
            x * positions[c] + y * positions[c + 2]) + z > 0
}

const rayBoundsMin = Vector3.Zero(), rayBoundsMax = Vector3.Zero()
const a = Vector3.Zero(), b = Vector3.Zero(), c = Vector3.Zero()
const ab = Vector3.Zero(), ac = Vector3.Zero(), faceNormal = Vector3.Zero()

export class CavernRevealChunk {
    private readonly patches: Patch[] = []
    private readonly indices: CavernFaceMesh['indices']
    private readonly positions: Float32Array
    private readonly blended: SubMesh
    private selection: number[] = []
    private nextSelection: number[] = []
    private readonly blendOrder: number[] = []
    private readonly viewDepth = Vector3.Zero()
    private readonly blendBounds: BoundingInfo
    private sortDepths?: Float32Array
    private partitioned?: CavernFaceMesh['indices']

    constructor(private readonly mesh: Mesh, {positions, indices, ranges}: CavernFaceMesh, private readonly batch: CavernDrawBatch,
        private readonly revealMaterial: PBRMaterial) {
        // The reveal pass writes depth and is opaque outside both cutouts.
        // Draw it after water (5) but before nest silk (8), webs (9) and mist (10).
        mesh.alphaIndex = 7
        this.positions = positions
        this.indices = indices
        for (let i = 0; i < ranges.length; i += CAVERN_FACE_RANGE_SIZE) {
            const [start, count, minX, minY, minZ, maxX, maxY, maxZ] = ranges.subarray(i, i + CAVERN_FACE_RANGE_SIZE)
            this.patches.push({start, count,
                min: new Vector3(minX - 0.006, minY - 0.006, minZ - 0.006),
                max: new Vector3(maxX + 0.006, maxY + 0.006, maxZ + 0.006)})
        }
        const bounds = mesh.getBoundingInfo()
        this.blendBounds = new BoundingInfo(bounds.minimum, bounds.maximum, mesh.getWorldMatrix())
        this.blended = new SubMesh(1, 0, mesh.getTotalVertices(), 0, 0, mesh, undefined, false, false).setBoundingInfo(this.blendBounds)
        this.blended._id = 16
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

    apply(player?: RevealVolume, target?: RevealVolume) {
        const {mesh, batch, blended, indices, positions, nextSelection} = this
        nextSelection.length = 0
        const reveal = player ?? target
        if (reveal) {
            for (const patch of this.patches) {
                const playerPlane = patchPlane(player, patch), targetPlane = patchPlane(target, patch)
                if (!playerPlane && !targetPlane) continue
                const {start, count} = patch
                // Partition once so intersecting circles never draw the same face twice.
                for (let i = start; i < start + count; i += 3) {
                    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
                    if ((playerPlane && inForeground(playerPlane, positions, a, b, c))
                        || (targetPlane && inForeground(targetPlane, positions, a, b, c))) nextSelection.push(i)
                }
            }
        }
        const count = nextSelection.length * 3
        const sameOrder = !count || this.viewDepth.equalsWithEpsilon(reveal!.viewDepth, 0.0001)
        if (sameOrder && nextSelection.length === this.selection.length && nextSelection.every((face, i) => face === this.selection[i])) return true
        // Keep the opaque rock visible while the blended shader compiles.
        if (count && !this.revealMaterial.isReadyForSubMesh(mesh, blended)) return false
        const wasBlended = this.selection.length > 0
        this.nextSelection = this.selection
        this.selection = nextSelection
        const opaqueCount = indices.length - count
        if (count) {
            const partitioned = this.partitioned ??= indices.slice()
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
        batch.whole.indexCount = opaqueCount
        blended.indexStart = opaqueCount
        blended.indexCount = count
        if (wasBlended !== (count > 0)) batch.setReveal(count ? blended : undefined)
        return true
    }

    private writeBlendedFaces(partitioned: CavernFaceMesh['indices'], offset: number, viewDepth: Vector3) {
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

class RevealCircle {
    // xy = screen centre, z = inverse squared pixel radius, w = eased strength.
    readonly screen = Vector4.Zero()
    readonly plane = Vector4.Zero()
    readonly feet = Vector3.Zero()
    readonly volume: RevealVolume
    height = 0
    private radius = 0
    private fade = 0
    private tracking = false
    private occluded = false

    constructor(viewDepth: Vector3) {
        this.volume = {frustum: new TreeRevealFrustum(), plane: Vector4.Zero(), viewDepth}
    }

    reset() {
        this.occluded = this.tracking = false
        this.fade = this.screen.w = this.screen.z = 0
    }

    project(camera: Camera, feet: Vector3 | undefined, height: number, radius: number, viewChanged: boolean, point: Vector3) {
        const tracking = !!feet
        if (!tracking && !this.tracking && !this.fade) return false
        if (!viewChanged && tracking === this.tracking && (!feet ||
            (this.feet.equals(feet) && this.height === height && this.radius === radius))) return false
        this.tracking = tracking
        if (feet) {
            this.feet.copyFrom(feet)
            this.height = height
            this.radius = radius
        }
        // Keep the last world position during fade-out, even if the camera moves.
        point.copyFrom(this.feet).addInPlaceFromFloats(0, this.height * 0.53, 0)
        projectScreenReveal(camera, point, this.radius, this.screen, point)
        return true
    }

    get needsProbe() { return this.tracking && this.screen.z > 0 }
    get visible() { return this.screen.z > 0 && (this.occluded || this.fade > 0) }

    query(occluded: boolean, camera: Camera, origin: Vector3, localView: Matrix, viewport: Vector4, ndc: Vector4) {
        this.occluded = occluded
        if (!this.visible) return
        const {feet, screen, volume} = this
        const dx = camera.globalPosition.x - feet.x, dz = camera.globalPosition.z - feet.z
        const distance = Math.hypot(dx, dz) || 1
        const nx = dx / distance, nz = dz / distance
        this.plane.set(nx, nz, -nx * feet.x - nz * feet.z, feet.y)
        volume.plane.set(nx, nz, nx * (origin.x - feet.x) + nz * (origin.z - feet.z), feet.y - origin.y)
        const {x: ox, y: oy, z: width, w: height} = viewport
        const radius = 1.15 / Math.sqrt(screen.z)
        const engine = camera.getEngine()
        const far = engine.useReverseDepthBuffer ? (engine.isNDCHalfZRange ? 0 : -1) : 1
        ndc.set((screen.x - ox) * 2 / width - 1, (screen.y - oy) * 2 / height - 1, 1, far)
        volume.frustum.update(localView, ndc, 2 * radius / width, 2 * radius / height, engine.useReverseDepthBuffer)
    }

    advance(dt: number, waitingForShader: boolean) {
        const before = this.fade
        if (this.occluded) {
            if (!waitingForShader) this.fade = Math.min(1, before + dt / FADE_IN_SECONDS)
        } else this.fade = Math.max(0, before - dt / FADE_OUT_SECONDS)
        const t = this.fade
        this.screen.w = 0.78 * t * t * (3 - 2 * t)
        return before > 0 && t === 0
    }
}

export class CavernReveal {
    private readonly active = new Set<CavernRevealChunk>()
    private readonly viewProjection = Matrix.Identity()
    private readonly previousView = Matrix.Identity()
    private readonly localView = Matrix.Identity()
    private readonly viewDepth = Vector3.Zero()
    private readonly localFromWorld = Matrix.Identity()
    private readonly viewport = Vector4.Zero()
    private readonly point = Vector3.Zero()
    private readonly right = Vector3.Zero()
    private readonly ndc = Vector4.Zero()
    private readonly ray = new Ray(Vector3.Zero(), Vector3.Zero())
    private dirty = true
    private applied = false
    private waitingForShader = false
    private nextQuery = 0
    private selected: Targetable | null = null
    readonly player = new RevealCircle(this.viewDepth)
    readonly target?: RevealCircle

    constructor(private readonly origin: TransformNode, private readonly archways = false) {
        if (archways) this.target = new RevealCircle(this.viewDepth)
    }

    setActive(chunk: CavernRevealChunk, enabled: boolean) {
        if (enabled) this.active.add(chunk)
        else {
            chunk.apply()
            this.active.delete(chunk)
        }
        this.dirty = true
    }

    update(camera: Camera, feet: Vector3 | null, height: number, dt: number, selected: Targetable | null = null) {
        const {player, target} = this
        if (!feet || !this.active.size) {
            this.selected = null
            player.reset()
            target?.reset()
            this.apply()
            this.dirty = true
            this.nextQuery = 0
            return
        }
        const engine = camera.getEngine(), viewport = camera.viewport
        const ox = viewport.x * engine.getRenderWidth(), oy = viewport.y * engine.getRenderHeight()
        const width = viewport.width * engine.getRenderWidth(), heightPx = viewport.height * engine.getRenderHeight()
        camera.getViewMatrix().multiplyToRef(camera.getProjectionMatrix(), this.viewProjection)
        const changed = !this.previousView.equals(this.viewProjection) || !this.viewport.equalsToFloats(ox, oy, width, heightPx)
        if (changed) {
            this.previousView.copyFrom(this.viewProjection)
            this.viewport.set(ox, oy, width, heightPx)
        }
        const radius = this.archways ? Math.max(1.45, height * 0.8) : Math.max(1.25, height * 0.68)
        if (player.project(camera, feet, height, radius, changed, this.point)) this.dirty = true
        if (target) {
            if (this.selected !== selected) {
                // A new selection must not inherit the previous target's occlusion.
                if (selected) target.reset()
                this.selected = selected
                this.nextQuery = 0
            }
            const h = selected?.getModelHeight() ?? 0
            const r = Math.max(1.45, h * 0.8, (selected?.getBoxSize() ?? 0) * 0.8)
            if (target.project(camera, selected?.getTargetMarkerPosition?.() ?? selected?.pos, h, r, changed, this.point)) this.dirty = true
        }
        const now = performance.now()
        if (this.dirty && now >= this.nextQuery) {
            this.nextQuery = now + QUERY_INTERVAL_MS
            this.dirty = false
            const world = this.origin.getWorldMatrix()
            world.invertToRef(this.localFromWorld)
            world.multiplyToRef(this.viewProjection, this.localView)
            Vector3.TransformCoordinatesToRef(camera.globalPosition, this.localFromWorld, this.ray.origin)
            camera.getDirectionToRef(Vector3.RightReadOnly, this.right)
            const view = camera.getViewMatrix().m
            const sign = camera.getScene().useRightHandedSystem ? -1 : 1
            this.viewDepth.set(view[2] * sign, view[6] * sign, view[10] * sign)
            const origin = this.origin.getAbsolutePosition()
            player.query(player.needsProbe && this.probe(player), camera, origin, this.localView, this.viewport, this.ndc)
            if (target) target.query(target.needsProbe && this.probe(target), camera, origin, this.localView, this.viewport, this.ndc)
            this.apply()
        }
        const playerFinished = player.advance(dt, this.waitingForShader)
        const targetFinished = target?.advance(dt, this.waitingForShader)
        if (playerFinished || targetFinished) this.apply()
    }

    private apply() {
        const player = this.player.visible ? this.player.volume : undefined
        const target = this.target?.visible ? this.target.volume : undefined
        if (!player && !target && !this.applied) return
        this.applied = !!(player || target)
        this.waitingForShader = false
        for (const chunk of this.active) {
            if (!chunk.apply(player, target)) this.dirty = this.waitingForShader = true
        }
    }

    private probe({feet, height}: RevealCircle) {
        for (const [horizontal, vertical] of this.archways ? ARCHWAY_PROBES : BODY_PROBES) {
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
