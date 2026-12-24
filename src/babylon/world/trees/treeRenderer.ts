import type { IdlePreparation } from '../../scene/idlePreparation'
import { ActiveMeshFreezer } from '../../scene/activeMeshFreezer'
import { Camera, Matrix, Mesh, Quaternion, Scene, TransformNode, Vector2, Vector3, Vector4 } from '@babylonjs/core'
import type { Material, Observer } from '@babylonjs/core'
import { SHRUB_MAX_BEND, updateTreeWind } from '../foliageMotion'
import type { shrubMotion } from '../foliageMotion'
import { projectScreenReveal } from '../screenReveal'
import { ScreenRevealQuery } from '../screenRevealQuery'
import type { TowerCutouts } from '../statics/towerCutouts'
import { treeMobReveals } from './treeReveal'
import type { Targetable } from '@/gui/targettingManager'
import { createTreeGeometry } from './treeGeometry'
import type { TreeVariant } from './treeGenerator'
import { getTreeInstanceTemplates, placeTreeShape } from './treeInstanceTemplates'
import { createTreeMaterial } from './treeMaterial'
import { buildTreeRevealIndex, collectTreeRevealCandidates, getTreeModelBounds, projectTreeBounds } from './treeRevealBounds'
import type { TreeBounds, TreeRevealEntry } from './treeRevealBounds'
import { ALL_TREE_SHADER_FEATURES, TREE_SHADER, TREE_SHAPE_FACES } from './treeSpecies'
import type { TreeDetail, TreeShape, TreeSurfaceDetail } from './treeSpecies'

export interface TreePlacement {
    id: number
    variant: TreeVariant
    position: Vector3
    size: number
    snow: number
    groundType?: number
    detail: TreeDetail
    shadowOnly?: boolean
    skipReveal?: boolean
    shrubMotion?: 'pass' | 'impact'
    fullBarkDetail?: boolean
    opacity?: number
}

interface Span { start: number, end: number, offsetY: number, packed: PackedShape, opacity: number }
const BUFFERS = {matrix: 16, treeStyle: 4, treeShape: 4, treeJointA: 4, treeJointB: 4, treeOpacity: 1, treeBarkLimit: 1} as const
type BufferName = keyof typeof BUFFERS
const namedBuffers = Object.keys(BUFFERS) as BufferName[]
const regularBuffers = namedBuffers.filter(name => name !== 'treeBarkLimit')
type PackedBufferName = Exclude<BufferName, 'treeOpacity'>
const packedBuffers = namedBuffers.filter((name): name is PackedBufferName => name !== 'treeOpacity')
type PackedShape = {count: number, buffers: Record<PackedBufferName, Float32Array>}
type PackedTree = TreeRevealEntry & {
    position: Vector3, variant: TreeVariant, detail: TreeDetail, size: number,
    style: number, fullBarkDetail: boolean, shapes: Map<TreeShape, PackedShape>,
}

const SHAPE_BITS = {wood3: 1, wood6: 2, wood16: 4, leaf: 8, needles: 16, needlesShadow: 32,
    foliageCard: 64, birchCard: 128, roundedFoliageCard: 256, coniferCard: 512, snowCap: 1024,
    boughShadow: 2048, rareCard: 4096, shrubCard: 8192} satisfies Record<TreeShape, number>
function foliageAtlasForShape(shape: TreeShape) {
    if (shape === 'foliageCard' || shape === 'roundedFoliageCard') return 'standard'
    if (shape === 'birchCard') return 'birch'
    if (shape === 'rareCard') return 'rare'
    if (shape === 'shrubCard') return 'shrub'
    if (shape === 'coniferCard' || shape === 'boughShadow') return 'conifer'
    return undefined
}
const ALL_SHAPES = Object.values(SHAPE_BITS).reduce((mask, bit) => mask | bit, 0)
const TREE_REVEAL_RADIUS = 2.2

class TreeBatch {
    private spans = new Map<number, Span>()
    private previousSpans = new Map<number, Span>()
    count = 0
    private previousCount = 0
    private firstDirty = Infinity
    private lastDirty = 0
    private grew = false
    private readonly minimum = Vector3.Zero()
    private readonly maximum = Vector3.Zero()
    private capacity = 0
    private buffers = {matrix: new Float32Array(), treeStyle: new Float32Array(),
        treeShape: new Float32Array(), treeJointA: new Float32Array(), treeJointB: new Float32Array(),
        treeOpacity: new Float32Array(), treeBarkLimit: new Float32Array()}

    private readonly bufferNames: readonly BufferName[]

    constructor(readonly mesh: Mesh, readonly shape: TreeShape, readonly shadowOnly: boolean, readonly cutout: boolean,
        private readonly barkLimits: boolean) {
        this.bufferNames = barkLimits ? namedBuffers : regularBuffers
    }

    start(count: number) {
        const previous = this.spans
        this.spans = this.previousSpans
        this.previousSpans = previous
        this.spans.clear()
        this.previousCount = this.count
        this.count = 0
        this.firstDirty = Infinity
        this.lastDirty = 0
        this.minimum.setAll(Infinity)
        this.maximum.setAll(-Infinity)
        this.grew = count > this.capacity
        if (this.grew) this.reserve(count)
    }

    private reserve(count: number) {
        this.capacity = Math.max(32, count, this.capacity * 2)
        for (const name of this.bufferNames) {
            const stride = BUFFERS[name]
            const buffer = this.buffers[name] = new Float32Array(this.capacity * stride)
            this.mesh.thinInstanceSetBuffer(name, buffer, stride, false)
        }
    }

    queueShader(queue: IdlePreparation) {
        if (!this.count) queue.addInstances(this.mesh, () => {
            if (!this.capacity) this.reserve(1)
        })
    }

    readyForTransfer() {
        if (this.count) return true
        // A disabled batch still needs the THIN_INSTANCES shader it will draw with.
        if (!this.capacity) this.reserve(1)
        this.mesh.thinInstanceCount = 1
        try {
            return this.mesh.isReady(true, true)
        } finally {
            this.mesh.thinInstanceCount = 0
        }
    }

    add(placement: TreePlacement, shape: PackedShape, bounds: TreeBounds) {
        if (!shape.count) return
        const start = this.count
        this.count += shape.count
        const opacity = placement.opacity ?? 1
        const previous = this.previousSpans.get(placement.id)
        if (!this.grew && previous?.start === start && previous.packed === shape
            && previous.opacity === opacity && previous.offsetY === 0) {
            this.spans.set(placement.id, previous)
        } else {
            for (const name of packedBuffers) {
                if (name === 'treeBarkLimit' && !this.barkLimits) continue
                this.buffers[name].set(shape.buffers[name], start * BUFFERS[name])
            }
            this.buffers.treeOpacity.fill(opacity, start, this.count)
            this.spans.set(placement.id, {start, end: this.count, offsetY: 0, packed: shape, opacity})
            this.firstDirty = Math.min(this.firstDirty, start)
            this.lastDirty = this.count
        }
        this.minimum.minimizeInPlace(bounds.min)
        this.maximum.maximizeInPlace(bounds.max)
    }

    upload() {
        if (this.count === this.previousCount && !this.lastDirty) return
        if (this.capacity > 0) this.mesh.thinInstanceCount = this.count
        this.mesh.setEnabled(this.count > 0)
        if (!this.count) return
        if (this.lastDirty) {
            for (const name of this.bufferNames) {
                const stride = BUFFERS[name]
                const start = this.firstDirty * stride
                this.mesh.thinInstancePartialBufferUpdate(name, this.buffers[name].subarray(start, this.lastDirty * stride), start)
            }
        }
        // These tree-level bounds include the vertex deformation used for reveal culling.
        this.mesh.getBoundingInfo().reConstruct(this.minimum, this.maximum, this.mesh.getWorldMatrix())
    }

    setOpacity(id: number, opacity: number) {
        const span = this.spans.get(id)
        if (!span || this.shadowOnly) return
        span.opacity = opacity
        const values = this.buffers.treeOpacity
        values.fill(opacity, span.start, span.end)
        this.mesh.thinInstancePartialBufferUpdate('treeOpacity', values.subarray(span.start, span.end), span.start)
    }

    setYOffset(id: number, offsetY: number) {
        const span = this.spans.get(id)
        if (!span || span.offsetY === offsetY) return
        const start = span.start * 16, end = span.end * 16
        const delta = offsetY - span.offsetY
        const matrices = this.buffers.matrix
        for (let i = start + 13; i < end; i += 16) matrices[i] += delta
        span.offsetY = offsetY
        this.mesh.thinInstancePartialBufferUpdate('matrix', matrices.subarray(start, end), start)
    }
}

/** One source mesh per cross section or crown shape across all species. */
export class TreeRenderer {
    private readonly batches = new Map<string, TreeBatch>()
    private readonly materials = new Map<string, Material>()
    private surfaceDetail: TreeSurfaceDetail = 'LOW'
    private features = ALL_TREE_SHADER_FEATURES & ~TREE_SHADER.patina
    private castsShadows = true
    private readonly transform = Matrix.Identity()
    private readonly scale = Vector3.One()
    private readonly rotation = Quaternion.Identity()
    private readonly treeProjection = Matrix.Identity()
    private readonly adjustedPosition = Vector3.Zero()
    private readonly projectedBounds = {min: Vector3.Zero(), max: Vector3.Zero()}
    private readonly projectedPoint = Vector3.Zero()
    private readonly query = new ScreenRevealQuery()
    private readonly mobCenter = Vector3.Zero()
    private readonly mobScreen = Vector4.Zero()
    private mobs?: readonly Targetable[]
    private readonly pieceBounds = {min: Vector3.Zero(), max: Vector3.Zero()}
    private readonly candidates: TreeRevealEntry[] = []
    private readonly revealEntries = new Map<number, TreeRevealEntry>()
    private revealIndex: ReturnType<typeof buildTreeRevealIndex>
    private readonly manualCutoutIds = new Set<number>()
    private placements: readonly TreePlacement[] = []
    private readonly packedTrees = new Map<TreePlacement, PackedTree>()
    private readonly previousPlacements: TreePlacement[] = []
    private revealModeChanged = false
    private cutoutTrees = new Map<number, number>()
    private nextCutoutTrees = new Map<number, number>()
    private readonly offsets = new Map<number, number>()
    private readonly reveal = Vector4.Zero()
    private readonly revealCenter = Vector3.Zero()
    private readonly targetReveal = Vector4.Zero()
    private readonly targetRevealCenter = Vector3.Zero()
    private readonly revealProjection = Vector3.Zero()
    private readonly revealFeather = Vector2.Zero()
    private readonly wind = Vector4.Zero()
    private revealRadius = 0
    private targetRevealRadius = 0
    private revealCamera?: Camera
    private readonly revealObserver: Observer<Camera>
    private readonly partitionObserver: Observer<Scene>

    constructor(
        private readonly scene: Scene,
        private readonly parent: TransformNode,
        private readonly addShadowCaster: (mesh: Mesh, shape: TreeShape, shadowOnly: boolean) => void,
        private readonly removeShadowCaster: (mesh: Mesh, shape: TreeShape, shadowOnly: boolean) => void,
        private readonly setSharedLighting?: (mesh: Mesh, enabled: boolean) => void,
        private readonly nightFill?: Vector2,
        private readonly shrubMovement?: typeof shrubMotion,
        private readonly sharedReveal?: {mesh: Mesh | null, player: Vector4, target: Vector4, feather: Vector2},
        private readonly towerCutouts?: TowerCutouts,
    ) {
        if (sharedReveal) {
            this.reveal = sharedReveal.player
            this.targetReveal = sharedReveal.target
            this.revealFeather = sharedReveal.feather
        }
        this.partitionObserver = scene.onBeforeRenderObservable.add(() => {
            if (!(this.features & TREE_SHADER.reveal)) return
            const changedShapes = this.selectCutoutTrees()
            if (changedShapes) this.uploadPlacements(changedShapes)
        })
        this.revealObserver = scene.onBeforeCameraRenderObservable.add(camera => {
            if (!this.cutoutTrees.size && !this.sharedReveal?.mesh?.isEnabled() && !this.towerCutouts?.enabled) return
            this.projectTargets(camera).upload(this.scene)
        })
    }

    setSurfaceDetail(detail: TreeSurfaceDetail, features = ALL_TREE_SHADER_FEATURES) {
        if (detail === 'LOW') features &= ~TREE_SHADER.patina
        if (detail === this.surfaceDetail && features === this.features) return
        this.surfaceDetail = detail
        this.revealModeChanged ||= !!((this.features ^ features) & TREE_SHADER.reveal)
        this.features = features
        for (const {mesh, shape, cutout, shadowOnly} of this.batches.values()) {
            mesh.material = this.getMaterial(cutout, shape, shadowOnly)
            if (!shadowOnly) this.setSharedLighting?.(mesh, true)
        }
    }

    setShadowCasting(enabled: boolean) {
        if (this.castsShadows === enabled) return
        this.castsShadows = enabled
        for (const {mesh, shape, shadowOnly} of this.batches.values()) {
            if (enabled) this.addShadowCaster(mesh, shape, shadowOnly)
            else this.removeShadowCaster(mesh, shape, shadowOnly)
        }
    }

    rebuild(placements: readonly TreePlacement[]) {
        this.placements = placements
        let changed = this.revealModeChanged || this.offsets.size > 0 || placements.length !== this.previousPlacements.length
        for (let i = 0; i < placements.length; i++) {
            const placement = placements[i]
            const packed = this.packedTrees.get(placement)
            // Positive styles encode ground contact. Negative marks foliage that bends at actor contact.
            const style = placement.shrubMotion === 'impact' ? -2 : placement.shrubMotion === 'pass' ? -1
                : (placement.groundType ? placement.groundType + placement.snow * .5 : 0)
            if (!packed || packed.variant !== placement.variant || packed.detail !== placement.detail || packed.size !== placement.size
                || packed.style !== style || packed.fullBarkDetail !== !!placement.fullBarkDetail
                || !packed.position.equals(placement.position)) {
                this.packedTrees.set(placement, this.packTree(placement, style))
                changed = true
            }
            if (this.previousPlacements[i] !== placement) changed = true
        }
        if (!changed) return
        this.revealModeChanged = false
        const active = new Set(placements)
        for (const placement of this.packedTrees.keys()) if (!active.has(placement)) this.packedTrees.delete(placement)
        this.previousPlacements.length = 0
        for (const placement of placements) this.previousPlacements.push(placement)
        this.offsets.clear()
        this.rebuildRevealIndex()
        if (this.features & TREE_SHADER.reveal) this.selectCutoutTrees()
        else this.cutoutTrees.clear()
        this.uploadPlacements()
    }

    private packTree(placement: TreePlacement, style: number): PackedTree {
        const {variant, detail, size, position} = placement
        const fullBarkDetail = !!placement.fullBarkDetail
        this.composePlacement(placement, position)
        const transform = this.transform.clone()
        const bounds = {min: Vector3.Zero(), max: Vector3.Zero()}
        const model = variant.models[detail]
        projectTreeBounds(getTreeModelBounds(model), transform, this.projectedPoint, bounds)
        const movingShrub = !!(this.shrubMovement && placement.shrubMotion && detail !== 'LOW')
        if (movingShrub) {
            bounds.min.x -= SHRUB_MAX_BEND
            bounds.min.z -= SHRUB_MAX_BEND
            bounds.max.x += SHRUB_MAX_BEND
            bounds.max.z += SHRUB_MAX_BEND
        }
        const shapes = new Map<TreeShape, PackedShape>()
        const barkLimit = variant.height * size / 3
        for (const [shape, template] of getTreeInstanceTemplates(variant, detail)) {
            shapes.set(shape, placeTreeShape(template, position, size, style, fullBarkDetail, barkLimit,
                movingShrub && shape === 'shrubCard'))
        }
        return {placement, transform, bounds, position: position.clone(), variant, detail, size, style, fullBarkDetail, shapes}
    }

    private rebuildRevealIndex() {
        this.query.invalidate()
        this.candidates.length = 0
        this.revealEntries.clear()
        this.manualCutoutIds.clear()
        this.revealIndex = undefined
        if (!(this.features & TREE_SHADER.reveal)) return
        for (const placement of this.placements) {
            if (placement.shadowOnly || placement.skipReveal) continue
            if ((placement.opacity ?? 1) < .999) this.manualCutoutIds.add(placement.id)
            this.revealEntries.set(placement.id, this.packedTrees.get(placement)!)
        }
        this.revealIndex = buildTreeRevealIndex([...this.revealEntries.values()])
    }

    private uploadPlacements(changedShapes?: number) {
        const counts = new Map<TreeBatch, number>()
        for (const placement of this.placements) {
            const shadowOnly = placement.shadowOnly === true
            if (shadowOnly && changedShapes !== undefined) continue
            const mask = shadowOnly ? 0 : this.cutoutTrees.get(placement.id) ?? 0
            for (const [shape, packed] of this.packedTrees.get(placement)!.shapes) {
                if (changedShapes !== undefined && !(changedShapes & SHAPE_BITS[shape])) continue
                const cutout = (mask & SHAPE_BITS[shape]) !== 0
                const key = this.key(shape, shadowOnly, cutout)
                const batch = this.batches.get(key) ?? this.createBatch(key, shape, shadowOnly, cutout)
                counts.set(batch, (counts.get(batch) ?? 0) + packed.count)
            }
        }
        const affected = this.affectedBatches(changedShapes)
        for (const batch of affected) batch.start(counts.get(batch) ?? 0)
        for (const placement of this.placements) {
            const shadowOnly = placement.shadowOnly === true
            if (shadowOnly && changedShapes !== undefined) continue
            const mask = shadowOnly ? 0 : this.cutoutTrees.get(placement.id) ?? 0
            const packed = this.packedTrees.get(placement)!
            for (const [shape, parts] of packed.shapes) {
                if (changedShapes !== undefined && !(changedShapes & SHAPE_BITS[shape])) continue
                const cutout = (mask & SHAPE_BITS[shape]) !== 0
                this.batches.get(this.key(shape, shadowOnly, cutout))!.add(placement, parts, packed.bounds)
            }
        }
        for (const batch of affected) {
            batch.upload()
            for (const [id, offset] of this.offsets) batch.setYOffset(id, offset)
        }
    }

    private affectedBatches(changedShapes?: number) {
        return [...this.batches.values()].filter(batch => changedShapes === undefined
            || (!batch.shadowOnly && (changedShapes & SHAPE_BITS[batch.shape])))
    }

    private composePlacement(placement: TreePlacement, position: Vector3) {
        this.scale.setAll(placement.size)
        Quaternion.RotationYawPitchRollToRef(placement.variant.yaw, 0, 0, this.rotation)
        Matrix.ComposeToRef(this.scale, this.rotation, position, this.transform)
    }

    setOpacity(id: number, opacity: number) {
        const placement = this.placements.find(item => item.id === id)
        if (!placement) return
        placement.opacity = opacity
        this.query.invalidate()
        if (!placement.shadowOnly && opacity < .999) this.manualCutoutIds.add(id)
        else this.manualCutoutIds.delete(id)
        for (const batch of this.batches.values()) batch.setOpacity(id, opacity)
    }

    setYOffset(id: number, offsetY: number) {
        if ((this.offsets.get(id) ?? 0) !== offsetY) this.query.invalidate()
        if (offsetY) this.offsets.set(id, offsetY)
        else this.offsets.delete(id)
        for (const batch of this.batches.values()) batch.setYOffset(id, offsetY)
    }

    setWindCenter(center: {x: number, z: number} | null) {
        updateTreeWind(this.wind, this.surfaceDetail === 'HIGH' ? center : null)
    }

    setRevealTargets(center: Vector3 | null, target: Vector3 | null = null, camera?: Camera, targetRadius = 0,
                     mobs?: readonly Targetable[]) {
        this.mobs = mobs
        this.revealRadius = center ? TREE_REVEAL_RADIUS : 0
        this.targetRevealRadius = target ? Math.max(TREE_REVEAL_RADIUS, targetRadius) : 0
        this.revealCamera = camera
        if (center) this.revealCenter.copyFrom(center)
        if (target) this.targetRevealCenter.copyFrom(target)
    }

    private selectCutoutTrees() {
        const {cutoutTrees, nextCutoutTrees, manualCutoutIds} = this
        nextCutoutTrees.clear()
        for (const id of manualCutoutIds) nextCutoutTrees.set(id, ALL_SHAPES)
        const camera = this.revealCamera ?? this.scene.activeCamera
        if (camera && (this.revealIndex || this.towerCutouts?.hasTowers) && (this.revealRadius > 0 || this.targetRevealRadius > 0)) {
            if (!this.findCameraCutouts(camera)) return 0
        } else {
            if (this.towerCutouts?.hasTowers) this.towerCutouts.hide()
            this.query.invalidate()
            this.candidates.length = 0
        }
        let changedShapes = 0
        for (const [id, mask] of nextCutoutTrees) changedShapes |= mask ^ (cutoutTrees.get(id) ?? 0)
        for (const [id, mask] of cutoutTrees) if (!nextCutoutTrees.has(id)) changedShapes |= mask
        if (changedShapes) {
            // Keep the previous partition intact until both directions can draw.
            // Retry even for a stationary camera and stationary targets.
            const cutoutReady = this.transfersReady(nextCutoutTrees, cutoutTrees, true)
            const opaqueReady = this.transfersReady(cutoutTrees, nextCutoutTrees, false)
            if (!cutoutReady || !opaqueReady) {
                this.query.invalidate()
                return 0
            }
            this.cutoutTrees = nextCutoutTrees
            this.nextCutoutTrees = cutoutTrees
            if (ActiveMeshFreezer.scene === this.scene && ActiveMeshFreezer.frozen) ActiveMeshFreezer.invalidate()
        }
        return changedShapes
    }

    private transfersReady(destination: Map<number, number>, source: Map<number, number>, cutout: boolean) {
        let checked = 0, ready = true
        for (const [id, mask] of destination) {
            const incoming = mask & ~(source.get(id) ?? 0) & ~checked
            if (!incoming) continue
            const entry = this.revealEntries.get(id)
            if (!entry) continue
            for (const shape of this.packedTrees.get(entry.placement)!.shapes.keys()) {
                if (!(incoming & SHAPE_BITS[shape])) continue
                checked |= SHAPE_BITS[shape]
                const key = this.key(shape, false, cutout)
                const batch = this.batches.get(key) ?? this.createBatch(key, shape, false, cutout)
                if (!batch.readyForTransfer()) ready = false
            }
        }
        return ready
    }

    private projectTargets(camera: Camera) {
        this.revealFeather.x = this.projectReveal(camera, this.revealCenter, this.revealRadius, this.reveal)
        this.revealFeather.y = this.projectReveal(camera, this.targetRevealCenter, this.targetRevealRadius, this.targetReveal)
        const reveals = treeMobReveals(this.scene)
        reveals.setCount(this.mobs?.length ?? 0)
        if (this.mobs) for (let i = 0; i < this.mobs.length; i++) {
            const mob = this.mobs[i], height = mob.getModelHeight()
            this.mobCenter.copyFrom(mob.getTargetMarkerPosition?.() ?? mob.pos).addInPlaceFromFloats(0, height * .55, 0)
            const radius = Math.max(TREE_REVEAL_RADIUS, height * .9, mob.getBoxSize() * .8)
            const feather = this.projectReveal(camera, this.mobCenter, radius, this.mobScreen)
            reveals.set(i, this.mobScreen, feather)
        }
        return reveals
    }

    private findCameraCutouts(camera: Camera) {
        const mobs = this.projectTargets(camera)
        const changed = this.query.update(camera, this.reveal, this.targetReveal, mobs)
        if (this.towerCutouts?.hasTowers) {
            this.towerCutouts.update(this.query, changed, camera.globalPosition,
                this.reveal.z ? this.revealCenter : null, this.targetReveal.z ? this.targetRevealCenter : null, this.mobs)
        }
        if (!changed) return false
        this.candidates.length = 0
        collectTreeRevealCandidates(this.revealIndex, this.query, this.candidates)
        for (const entry of this.candidates) {
            const id = entry.placement.id
            if (this.offsets.has(id) || this.nextCutoutTrees.has(id)) continue
            this.findTreeCutout(entry, 0)
        }
        // Only the object with a GM deletion preview can move between world rebuilds.
        for (const [id, offset] of this.offsets) {
            const entry = this.revealEntries.get(id)
            if (!entry || this.nextCutoutTrees.has(id)) continue
            this.findTreeCutout(entry, offset)
        }
        return true
    }

    private findTreeCutout(entry: TreeRevealEntry, offset: number) {
        const {placement} = entry
        let transform = entry.transform
        if (offset) {
            this.adjustedPosition.copyFrom(placement.position).addInPlaceFromFloats(0, offset, 0)
            this.composePlacement(placement, this.adjustedPosition)
            transform = this.transform
        }
        transform.multiplyToRef(this.query.projection, this.treeProjection)
        const {pieces} = getTreeModelBounds(placement.variant.models[placement.detail])
        this.query.transform(this.treeProjection)
        let mask = 0
        for (const [shape, packed] of pieces) {
            if (this.overlapsAnyPiece(packed)) mask |= SHAPE_BITS[shape]
        }
        if (mask) this.nextCutoutTrees.set(placement.id, mask)
    }

    private overlapsAnyPiece(packed: Float32Array) {
        const {query, treeProjection, pieceBounds, projectedBounds} = this
        for (let i = 0; i < packed.length; i += 6) {
            pieceBounds.min.fromArray(packed, i)
            pieceBounds.max.fromArray(packed, i + 3)
            if (!query.intersects(pieceBounds)) continue
            if (projectTreeBounds(pieceBounds, treeProjection, this.projectedPoint, projectedBounds)
                && !query.overlapsProjected(projectedBounds)) continue
            return true
        }
        return false
    }

    private projectReveal(camera: Camera, center: Vector3, radius: number, reveal: Vector4) {
        if (this.revealCamera && this.revealCamera !== camera) {
            reveal.z = 0
            return 0
        }
        // A crown can overlap the feet or sides of the model past its center depth.
        return projectScreenReveal(camera, center, radius, reveal, this.revealProjection, radius * .45) ?? 0
    }

    getStats() {
        let colorBatches = 0, casterBatches = 0, triangles = 0
        for (const batch of this.batches.values()) {
            if (!batch.count) continue
            casterBatches++
            if (!batch.shadowOnly) colorBatches++
            triangles += batch.count * TREE_SHAPE_FACES[batch.shape]
        }
        return {colorBatches, casterBatches, triangles}
    }

    warmUp(queue: IdlePreparation) {
        const active = [...this.batches.values()].filter(batch => batch.count > 0)
        if (!active.length) return
        const representatives = new Map(active.map(batch => [batch.mesh.material, batch]))
        // Prepare the same light layout and thin-instance defines the draw will use.
        // Birch can enter the viewport later even if only conifers surround the spawn.
        for (const shape of ['wood16', 'foliageCard', 'birchCard', 'coniferCard', 'snowCap'] as const) {
            if ((shape === 'coniferCard' || shape === 'snowCap') && !active.some(batch => batch.shape === shape)) continue
            for (const cutout of this.features & TREE_SHADER.reveal ? [false, true] : [false]) {
                const material = this.getMaterial(cutout, shape)
                if (representatives.has(material)) continue
                const key = this.key(shape, false, cutout)
                representatives.set(material, this.batches.get(key) ?? this.createBatch(key, shape, false, cutout))
            }
        }
        for (const batch of representatives.values()) batch.queueShader(queue)
    }

    dispose() {
        this.revealObserver.remove()
        this.partitionObserver.remove()
        for (const {mesh, shape, shadowOnly} of this.batches.values()) {
            if (this.castsShadows) this.removeShadowCaster(mesh, shape, shadowOnly)
            if (!shadowOnly) this.setSharedLighting?.(mesh, false)
            mesh.dispose()
        }
        this.batches.clear()
        for (const material of this.materials.values()) material.dispose()
        this.materials.clear()
        this.packedTrees.clear()
        this.previousPlacements.length = 0
    }

    private getMaterial(cutout: boolean, shape: TreeShape, shadowOnly = false) {
        const wood = !shadowOnly && shape.startsWith('wood')
        let features = shadowOnly ? 0 : cutout ? this.features : this.features & ~TREE_SHADER.reveal
        if (!wood) features &= ~TREE_SHADER.snow
        const atlas = foliageAtlasForShape(shape)
        const snowCap = shape === 'snowCap'
        if (snowCap) features &= ~(TREE_SHADER.bark | TREE_SHADER.relief)
        const movement = !shadowOnly && !cutout && (shape === 'shrubCard' || shape === 'wood3') && this.surfaceDetail !== 'LOW'
            ? this.shrubMovement : undefined
        const key = (features ? `${this.surfaceDetail}:${features}` : 'SIMPLE')
            + (snowCap ? ':snowCap' : atlas ? ':' + atlas + '-card' : wood ? ':wood' : '')
            + (movement ? ':shrub-motion' : '')
        let material = this.materials.get(key)
        if (!material) {
            material = createTreeMaterial(this.scene, this.surfaceDetail, features, this.reveal, this.targetReveal,
                this.revealFeather, atlas, wood, shadowOnly ? undefined : this.nightFill, movement, snowCap,
                !shadowOnly && this.surfaceDetail === 'HIGH' && atlas ? this.wind : undefined)
            this.materials.set(key, material)
        }
        return material
    }

    private key(shape: TreeShape, shadowOnly: boolean, cutout: boolean) {
        return shadowOnly ? shape + ':shadow' : cutout ? shape + ':cutout' : shape
    }

    private createBatch(key: string, shape: TreeShape, shadowOnly: boolean, cutout: boolean) {
        const mesh = new Mesh('proceduralTree:' + key, this.scene)
        createTreeGeometry(mesh, shape)
        mesh.material = this.getMaterial(cutout, shape, shadowOnly)
        mesh.parent = this.parent
        mesh.isPickable = false
        mesh.doNotSyncBoundingInfo = true
        mesh.receiveShadows = !shadowOnly
        // Cutouts write depth. Camera distance to a whole batch can swap as nearby
        // trees enter it, so always draw the outer snow first, then foliage, then wood.
        if (cutout) mesh.alphaIndex = ALL_SHAPES - SHAPE_BITS[shape]
        if (shadowOnly) mesh.layerMask = 0
        mesh.setEnabled(false)
        if (this.castsShadows) this.addShadowCaster(mesh, shape, shadowOnly)
        if (!shadowOnly) this.setSharedLighting?.(mesh, true)
        const batch = new TreeBatch(mesh, shape, shadowOnly, cutout, !shadowOnly && shape.startsWith('wood'))
        this.batches.set(key, batch)
        return batch
    }
}
