import {Color3, Matrix, Mesh, Ray, StandardMaterial, Vector2, Vector3, VertexData} from '@babylonjs/core'
import type {TransformNode} from '@babylonjs/core'
import {cavernTerrainForType, isCavernGap, type CavernBiome} from '@game/world/cavernTerrain'
import {normalizeStoneObstacle, STONE_OBSTACLE_STATIC_ID, stoneObstacleHeight, stoneObstacleSize,
    type StoneObstacleMetadata} from '@game/world/statics/stoneObstacle'
import type {MapBlock} from '@/data/worldDataManager'
import {AudioManager} from '@/babylon/audio/audioManager'
import {Lights} from '@/babylon/scene/lights'
import {Prefab} from '../../worldRenderer'
import {uploadWorldInstanceMatrixRange} from '../../worldInstanceBuffers'
import {appendLooseCavernRock, buildCavernNormals, cavernRandom} from '../../cavernDecoration'
import {StoneSlideDust} from '../../cavernDust'
import type {CavernWorldRenderer} from '../../cavernWorldRenderer'
import {BaseStaticObject} from './baseStaticObject'

const bodyMin = new Vector3(-0.5, -0.27, -0.5)
const bodyMax = new Vector3(0.5, 1, 0.5)
const SLIDE_DURATION_MS = 480

const profiles = [
    {sides: 7, capWidth: 0.76, lean: 0.32},
    {sides: 6, capWidth: 0.68, lean: 0.43},
    {sides: 8, capWidth: 0.75, lean: 0.28},
]

function createBatch(parent: TransformNode, terrain: CavernWorldRenderer, biome: CavernBiome) {
    const positions: number[] = [], indices: number[] = [], surface: number[] = []
    appendLooseCavernRock(positions, indices, surface, 34781 + biome * 27, 0, 0, 0, 0.5, 1, 41, profiles[biome])
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < positions.length; i++) {
        const axis = i % 3
        min[axis] = Math.min(min[axis], positions[i])
        max[axis] = Math.max(max[axis], positions[i])
    }
    for (let i = 0; i < positions.length; i++) {
        const axis = i % 3
        const unit = (positions[i] - min[axis]) / (max[axis] - min[axis])
        positions[i] = axis === 1 ? unit * 1.27 - 0.27 : unit - 0.5
    }
    const mesh = new Mesh('cavernStoneObstacles-' + biome, parent.getScene())
    const vertexData = new VertexData()
    vertexData.positions = positions
    vertexData.normals = buildCavernNormals(positions, indices)
    vertexData.indices = indices
    vertexData.applyToMesh(mesh)
    mesh.setVerticesData('cavernSurface', surface, false, 4)
    mesh.material = terrain.getRockMaterial(biome)
    mesh.parent = parent
    mesh.isPickable = false
    mesh.receiveShadows = true
    mesh.setEnabled(false)
    Lights.registerSharedLightMesh(mesh)
    Lights.addShadowCaster(mesh, true, true, false, true, undefined, true, false)
    mesh.onDisposeObservable.addOnce(() => {
        Lights.unregisterSharedLightMesh(mesh)
        Lights.removeShadowCaster(mesh, true, true)
    })
    return new Prefab(mesh)
}

export class StoneObstacleBatches {
    readonly visible = new Set<StoneObstacle>()
    private readonly batches = new Map<CavernBiome, Prefab>()
    private readonly highlights = new Map<Prefab, Prefab>()
    private readonly sliding = new Set<StoneObstacle>()
    private readonly localRay = Ray.Zero()
    private highlightMaterial?: StandardMaterial
    private dust?: StoneSlideDust
    private pointed: StoneObstacle | null = null
    private primary: StoneObstacle | null = null

    constructor(private readonly parent: TransformNode) {}

    get(terrain: CavernWorldRenderer, biome: CavernBiome) {
        let batch = this.batches.get(biome)
        if (!batch) {
            batch = createBatch(this.parent, terrain, biome)
            this.batches.set(biome, batch)
        }
        return batch
    }

    clear() {
        this.visible.clear()
        this.sliding.clear()
        for (const batch of this.batches.values()) batch.clearMatrices()
    }

    clearDust() {
        this.dust?.clear()
    }

    flush() {
        for (const batch of this.batches.values()) {
            batch.setThinInstanceBuffers()
            batch.mesh.setEnabled(batch.matrices.length > 0)
        }
        for (const stone of this.visible) if (stone.isSliding) this.sliding.add(stone)
        this.flushHighlights()
    }

    onFrame(time: number) {
        if (!this.sliding.size) return
        const dust = this.dust ??= new StoneSlideDust(this.parent.getScene())
        let highlightMoved = false
        for (const stone of this.sliding) {
            if (!stone.updateSlide(time, dust)) {
                this.sliding.delete(stone)
                stone.prefab!.mesh.thinInstanceRefreshBoundingInfo(false)
                Lights.invalidateStaticShadowMaps()
            }
            highlightMoved ||= stone === this.pointed || stone === this.primary
        }
        if (highlightMoved) {
            for (const batch of this.highlights.values()) {
                if (!batch.matrices.length) continue
                batch.matrices.forEach((matrix, index) => matrix.copyToArray(batch.matrixBuffer, index * 16))
                uploadWorldInstanceMatrixRange(batch.mesh, batch.matrixBuffer, 0, batch.matrices.length)
                batch.mesh.thinInstanceRefreshBoundingInfo(false)
            }
        }
    }

    pick(ray: Ray, nearestDistance = Infinity) {
        let closest: StoneObstacle | null = null
        for (const stone of this.visible) {
            Ray.TransformToRef(ray, stone.inverseBodyMatrix, this.localRay)
            if (!this.localRay.intersectsBoxMinMax(bodyMin, bodyMax)) continue
            const hit = stone.prefab!.mesh.intersects(this.localRay, false, undefined, false, stone.bodyMatrix, true)
            if (hit.hit && hit.distance < nearestDistance) {
                nearestDistance = hit.distance
                closest = stone
            }
        }
        return closest
    }

    setHighlights(pointed: StoneObstacle | null, primary: StoneObstacle | null) {
        if (this.pointed === pointed && this.primary === primary) return
        this.pointed = pointed
        this.primary = primary
        this.flushHighlights()
    }

    private flushHighlights() {
        for (const batch of this.highlights.values()) batch.clearMatrices()
        this.addHighlight(this.primary)
        if (this.pointed !== this.primary) this.addHighlight(this.pointed)
        for (const batch of this.highlights.values()) {
            batch.setThinInstanceBuffers()
            batch.mesh.setEnabled(batch.matrices.length > 0)
        }
    }

    private addHighlight(stone: StoneObstacle | null) {
        if (!stone || !this.visible.has(stone) || !stone.prefab) return
        const source = stone.prefab
        let batch = this.highlights.get(source)
        if (!batch) {
            if (!this.highlightMaterial) {
                const material = new StandardMaterial('stoneObstacleHighlight', this.parent.getScene())
                material.disableLighting = true
                material.emissiveColor = Color3.FromHexString('#FFD064')
                material.alpha = 0.32
                material.zOffset = -2
                this.highlightMaterial = material
            }
            const mesh = new Mesh('stoneObstacleHighlight-' + source.mesh.name, this.parent.getScene())
            source.mesh.geometry!.applyToMesh(mesh)
            mesh.parent = this.parent
            mesh.material = this.highlightMaterial
            mesh.isPickable = false
            batch = new Prefab(mesh)
            this.highlights.set(source, batch)
        }
        batch.matrices.push(stone.bodyMatrix)
    }
}

export class StoneObstacle extends BaseStaticObject {
    declare status: StoneObstacleMetadata
    readonly inverseBodyMatrix = Matrix.Identity()
    bodyMatrix = Matrix.Identity()
    private terrain?: CavernWorldRenderer
    private map?: MapBlock[][]
    private biome?: CavernBiome
    private readonly seedX: number
    private readonly seedZ: number
    private slide?: {x: number, y: number, z: number, stepX: number, stepZ: number, startedAt?: number, dustBurst?: number}
    private matrixStart = 0
    private matrixEnd = 0
    private destinationY = 0

    constructor(position: Vector3, metadata?: StoneObstacleMetadata) {
        super(STONE_OBSTACLE_STATIC_ID, position, 0, Vector2.Zero(), null)
        this.seedX = position.x
        this.seedZ = position.z
        this.status = normalizeStoneObstacle(metadata)
        this.renderPosition.x = position.x + (this.getSizeX() - 1) / 2
        this.renderPosition.z = position.z + (this.getSizeZ() - 1) / 2
    }

    getSizeX() { return stoneObstacleSize(this.status, 'X') }
    getSizeZ() { return stoneObstacleSize(this.status, 'Z') }
    get isSliding() { return this.slide !== undefined }

    moveTo(x: number, y: number, z: number, animate: boolean) {
        const matrix = this.bodyMatrix.m
        this.slide = animate ? {
            x: matrix[12], y: matrix[13], z: matrix[14],
            stepX: Math.sign(x - this.position.x), stepZ: Math.sign(z - this.position.z),
        } : undefined
        this.position.set(x, y, z)
        this.renderPosition.set(x + (this.getSizeX() - 1) / 2, y, z + (this.getSizeZ() - 1) / 2)
    }

    prepare(batches: StoneObstacleBatches, terrain: CavernWorldRenderer | undefined, map: MapBlock[][]) {
        const {x, z} = this.renderPosition
        const block = map[Math.round(x)]?.[Math.round(z)]
        this.terrain = terrain
        this.map = map
        this.prefab = terrain && block && !isCavernGap(block.type)
            ? batches.get(terrain, this.biome ??= cavernTerrainForType(block.type)?.biome ?? 0) : null
        if (this.prefab) batches.visible.add(this)
    }

    private floorAt(x: number, z: number) {
        const block = this.map?.[Math.round(x)]?.[Math.round(z)]
        return block && !isCavernGap(block.type) ? this.terrain?.sampleSurface(x, z) ?? block.totalHeight : undefined
    }

    render() {
        this.clearRenderMatrixCapture()
        if (!this.prefab) return
        this.matrixStart = this.prefab.matrices.length
        const {x, y, z} = this.renderPosition
        const {length, orientation} = this.status
        const alongX = orientation === 'X'
        const random = (salt: number) => cavernRandom(this.seedX, this.seedZ, 7681 + salt)
        const reach = length / 2 - 0.20
        const start = alongX ? this.floorAt(x - reach, z) : this.floorAt(x, z - reach)
        const end = alongX ? this.floorAt(x + reach, z) : this.floorAt(x, z + reach)
        const center = this.floorAt(x, z) ?? y
        const slope = Math.atan2((start ?? center) - (end ?? center), reach * 2)
        const tilt = Math.max(-0.2, Math.min(0.2, slope))
        const yaw = alongX ? Math.PI / 2 : 0
        const flip = random(1) < 0.5 ? 1 : -1
        const bodyYaw = yaw + (flip < 0 ? Math.PI : 0) + (random(2) - 0.5) * 0.064
        this.destinationY = center - 0.035
        this.bodyMatrix = Matrix.Scaling(0.87, stoneObstacleHeight(length), length - 0.13)
            .multiply(Matrix.RotationYawPitchRoll(bodyYaw, tilt * flip, (random(3) - 0.5) * 0.15))
            .setTranslationFromFloats(x, this.destinationY, z)
        this.prefab.matrices.push(this.bodyMatrix)

        const count = 3 + Math.floor(random(4) * 2) + length - 1
        for (let i = 0; i < count; i++) {
            const salt = 10 + i * 6
            const along = (random(salt) - 0.5) * (length + 0.43)
            const across = (0.44 + random(salt + 1) * 0.29) * (i % 2 ? -1 : 1)
            const px = x + (alongX ? along : across), pz = z + (alongX ? across : along)
            const floor = this.floorAt(px, pz)
            if (floor === undefined || Math.abs(floor - center) > 0.65) continue
            const size = 0.15 + random(salt + 2) * 0.23
            this.prefab.matrices.push(Matrix.Scaling(size, size * (0.37 + random(salt + 3) * 0.35), size * 0.88)
                .multiply(Matrix.RotationY(random(salt + 4) * Math.PI * 2))
                .setTranslationFromFloats(px, floor - 0.022, pz))
        }
        this.matrixEnd = this.prefab.matrices.length
        if (this.slide) this.applySlidePose(Date.now())
        else this.bodyMatrix.invertToRef(this.inverseBodyMatrix)
        this.captureMatrixHeights(this.prefab, this.matrixStart)
    }

    updateSlide(time: number, dust: StoneSlideDust) {
        const batch = this.prefab!
        const slide = this.slide!
        if (slide.startedAt === undefined) {
            slide.startedAt = time
            AudioManager.playStoneSlideSound(this.bodyMatrix.getTranslation())
        }
        const progress = this.applySlidePose(time)
        const burst = Math.min(2, Math.floor(progress * 3))
        if (slide.dustBurst !== burst) {
            slide.dustBurst = burst
            const {stepX, stepZ} = slide
            const body = this.bodyMatrix.m
            const x = body[12] - stepX * (this.getSizeX() / 2 - 0.06)
            const z = body[14] - stepZ * (this.getSizeZ() / 2 - 0.06)
            const width = stepX ? this.getSizeZ() : this.getSizeX()
            dust.emit(x, this.floorAt(x, z) ?? body[13] + 0.035, z, stepX, stepZ, width)
        }
        for (let i = this.matrixStart; i < this.matrixEnd; i++) {
            batch.matrices[i].copyToArray(batch.matrixBuffer, i * 16)
        }
        uploadWorldInstanceMatrixRange(batch.mesh, batch.matrixBuffer, this.matrixStart, this.matrixEnd)
        if (!this.slide) {
            this.clearRenderMatrixCapture()
            this.captureMatrixHeights(batch, this.matrixStart)
        }
        return this.isSliding
    }

    private applySlidePose(time: number) {
        const slide = this.slide!
        const progress = Math.max(0, Math.min(1, (time - (slide.startedAt ?? time)) / SLIDE_DURATION_MS))
        const fraction = progress * progress * (3 - 2 * progress)
        const body = this.bodyMatrix.m
        const dx = slide.x + (this.renderPosition.x - slide.x) * fraction - body[12]
        const dy = slide.y + (this.destinationY - slide.y) * fraction - body[13]
        const dz = slide.z + (this.renderPosition.z - slide.z) * fraction - body[14]
        for (let i = this.matrixStart; i < this.matrixEnd; i++) {
            const matrix = this.prefab!.matrices[i]
            matrix.setTranslationFromFloats(matrix.m[12] + dx, matrix.m[13] + dy, matrix.m[14] + dz)
        }
        this.bodyMatrix.invertToRef(this.inverseBodyMatrix)
        if (progress === 1) this.slide = undefined
        return progress
    }
}
