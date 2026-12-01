import {Matrix, Mesh, Vector2, VertexData} from '@babylonjs/core'
import type {TransformNode, Vector3} from '@babylonjs/core'
import {cavernTerrainForType, isCavernGap, type CavernBiome} from '@game/world/cavernTerrain'
import {normalizeStoneObstacle, STONE_OBSTACLE_STATIC_ID, stoneObstacleHeight, stoneObstacleSize,
    type StoneObstacleMetadata} from '@game/world/statics/stoneObstacle'
import type {MapBlock} from '@/data/worldDataManager'
import {Lights} from '@/babylon/scene/lights'
import {Prefab} from '../../worldRenderer'
import {appendLooseCavernRock, buildCavernNormals, cavernRandom} from '../../cavernDecoration'
import type {CavernWorldRenderer} from '../../cavernWorldRenderer'
import {BaseStaticObject} from './baseStaticObject'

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
    private readonly batches = new Map<CavernBiome, Prefab>()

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
        for (const batch of this.batches.values()) batch.clearMatrices()
    }

    flush() {
        for (const batch of this.batches.values()) {
            batch.setThinInstanceBuffers()
            batch.mesh.setEnabled(batch.matrices.length > 0)
        }
    }
}

export class StoneObstacle extends BaseStaticObject {
    declare status: StoneObstacleMetadata
    private terrain?: CavernWorldRenderer
    private map?: MapBlock[][]

    constructor(position: Vector3, metadata?: StoneObstacleMetadata) {
        super(STONE_OBSTACLE_STATIC_ID, position, 0, Vector2.Zero(), null)
        this.status = normalizeStoneObstacle(metadata)
        this.renderPosition.x = position.x + (this.getSizeX() - 1) / 2
        this.renderPosition.z = position.z + (this.getSizeZ() - 1) / 2
    }

    getSizeX() { return stoneObstacleSize(this.status, 'X') }
    getSizeZ() { return stoneObstacleSize(this.status, 'Z') }

    prepare(batches: StoneObstacleBatches, terrain: CavernWorldRenderer | undefined, map: MapBlock[][]) {
        const {x, z} = this.renderPosition
        const block = map[Math.round(x)]?.[Math.round(z)]
        this.terrain = terrain
        this.map = map
        this.prefab = terrain && block && !isCavernGap(block.type)
            ? batches.get(terrain, cavernTerrainForType(block.type)?.biome ?? 0) : null
    }

    private floorAt(x: number, z: number) {
        const block = this.map?.[Math.round(x)]?.[Math.round(z)]
        return block && !isCavernGap(block.type) ? this.terrain?.sampleSurface(x, z) ?? block.totalHeight : undefined
    }

    render() {
        if (!this.prefab) return
        const {x, y, z} = this.renderPosition
        const {length, orientation} = this.status
        const alongX = orientation === 'X'
        const random = (salt: number) => cavernRandom(this.position.x, this.position.z, 7681 + salt)
        const reach = length / 2 - 0.20
        const start = alongX ? this.floorAt(x - reach, z) : this.floorAt(x, z - reach)
        const end = alongX ? this.floorAt(x + reach, z) : this.floorAt(x, z + reach)
        const center = this.floorAt(x, z) ?? y
        const slope = Math.atan2((start ?? center) - (end ?? center), reach * 2)
        const tilt = Math.max(-0.2, Math.min(0.2, slope))
        const yaw = alongX ? Math.PI / 2 : 0
        const flip = random(1) < 0.5 ? 1 : -1
        const bodyYaw = yaw + (flip < 0 ? Math.PI : 0) + (random(2) - 0.5) * 0.064
        this.prefab.matrices.push(Matrix.Scaling(0.87, stoneObstacleHeight(length), length - 0.13)
            .multiply(Matrix.RotationYawPitchRoll(bodyYaw, tilt * flip, (random(3) - 0.5) * 0.15))
            .setTranslationFromFloats(x, center - 0.035, z))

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
    }
}
