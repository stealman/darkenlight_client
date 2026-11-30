import {Color3, Mesh, MeshBuilder, StandardMaterial, TransformNode, VertexBuffer, VertexData} from '@babylonjs/core'
import type {AbstractMesh} from '@babylonjs/core'
import {CAVERN_DEPTHS, CAVERN_VOID} from '@game/world/cavernTerrain'
import type {MapBlock} from '@/data/worldDataManager'
import {Lights} from '@/babylon/scene/lights'
import {Settings} from '@/settings/settings'
import {ViewportManager} from '@/utils/viewport'
import {CAVERN_CHUNK_SIZE, cavernChunkKey, cavernChunkOrigin, sampleCavernGrid} from './cavernChunks'
import type {CavernChunk, CavernWorkerRequest, CavernWorkerResult} from './cavernChunks'
import {createCavernMistMaterial, createCavernRockMaterial} from './rockyCavern'
import type {CavernBounds, CavernDetail, CavernTile} from './rockyCavernSurface'

const ALIGNMENT = 32
const MESH_CACHE_SIZE = 64
const EDGE_RESERVE = 3
const blockColors = {wall: [0.19, 0.22, 0.26, 1], depths: [0.22, 0.14, 0.39, 1], floor: [0.55, 0.49, 0.41, 1]}

type ChunkMeshes = {rock: Mesh; mist?: Mesh; shadow?: Mesh}
type ChunkEntry = {data: CavernChunk; meshes?: ChunkMeshes; active: boolean; lastUsed: number}
type ChunkPosition = {x: number; z: number}

export class CavernWorldRenderer {
    private readonly blockPrefab: Mesh
    private readonly blockMeshes = new Map<string, Mesh>()
    private readonly activeBlocks = new Set<string>()
    private readonly origin: TransformNode
    private readonly rockMaterial
    private readonly mistMaterial
    private readonly shadowMaterial
    private readonly pickable = new Set<AbstractMesh>()
    private readonly chunks = new Map<string, ChunkEntry>()
    private readonly active = new Set<ChunkEntry>()
    private readonly wanted = new Set<string>()
    private uploadQueue: ChunkEntry[] = []
    private worker?: Worker
    private complete = false
    private worldId = -1
    private source?: MapBlock[][]
    private revision = -1
    private detail?: CavernDetail
    private window = ''
    private priority = ''
    private blockMode = false
    private center: ChunkPosition = {x: 0, z: 0}
    private usage = 0
    surfaceRevision = 0

    constructor(parent: TransformNode) {
        const scene = parent.getScene()
        this.origin = new TransformNode('cavernTerrainOrigin', scene)
        this.origin.parent = parent
        this.rockMaterial = createCavernRockMaterial(scene)
        this.rockMaterial.onBindObservable.add(mesh => {
            mesh.subMeshes[0]?.effect?.setFloat('rockyDetail', this.detail === 'HIGH' ? 2 : this.detail === 'MEDIUM' ? 1 : 0)
        })
        this.mistMaterial = createCavernMistMaterial(scene)
        this.shadowMaterial = new StandardMaterial('cavernShadowMaterial', scene)
        this.shadowMaterial.disableLighting = true

        this.blockPrefab = MeshBuilder.CreateBox('cavernEditBlockPrefab', {size: 1}, scene)
        const normals = this.blockPrefab.getVerticesData(VertexBuffer.NormalKind)!
        const faceColors = []
        for (let i = 0; i < normals.length; i += 3) {
            const shade = normals[i + 1] > 0 ? 1 : normals[i] !== 0 ? 0.62 : 0.78
            faceColors.push(shade, shade, shade, 1)
        }
        this.blockPrefab.setVerticesData(VertexBuffer.ColorKind, faceColors)
        const material = new StandardMaterial('cavernEditBlocksMaterial', scene)
        material.disableLighting = true
        material.fogEnabled = false
        material.emissiveColor = Color3.White()
        this.blockPrefab.material = material
        this.blockPrefab.setEnabled(false)
        scene.onDisposeObservable.addOnce(() => this.stopWorker())
    }

    hide(cancelBake = true) {
        if (!this.window) return
        for (const entry of this.active) this.setActive(entry, false)
        this.wanted.clear()
        this.uploadQueue.length = 0
        this.hideBlocks()
        this.window = ''
        if (cancelBake && this.worker) {
            this.stopWorker()
            this.source = undefined
        }
    }

    isSurfaceMesh(mesh: AbstractMesh) {
        return this.pickable.has(mesh)
    }

    sampleSurface(x: number, z: number) {
        return this.sample(x, z, false)
    }

    sampleWalkSurface(x: number, z: number) {
        return this.sample(x, z, true)
    }

    hasSurfaceDataAt(x: number, z: number) {
        return !!this.chunkAt(x - this.origin.position.x, z - this.origin.position.z)
    }

    private sample(x: number, z: number, walk: boolean) {
        x -= this.origin.position.x
        z -= this.origin.position.z
        return sampleCavernGrid(this.chunkAt(x, z)?.data.grid, x, z, walk)
    }

    private chunkAt(x: number, z: number) {
        return this.chunks.get(cavernChunkKey(cavernChunkOrigin(x + 0.5), cavernChunkOrigin(z + 0.5)))
    }

    isCurrent(worldId: number) {
        return this.worldId === worldId
    }

    isReadyAt(x: number, z: number) {
        if (this.blockMode) return true
        const entry = this.chunkAt(x - this.origin.position.x, z - this.origin.position.z)
        return entry?.data.rock.indices.length ? !!entry.meshes?.rock.isReady(true) : this.complete
    }

    render(worldId: number, map: MapBlock[][], revision: number, center: ChunkPosition, blockMode: boolean) {
        const detail = Settings.detailLevel.name as CavernDetail
        if (this.worldId !== worldId || this.source !== map || this.revision !== revision || this.detail !== detail) {
            this.worldId = worldId
            this.source = map
            this.revision = revision
            this.detail = detail
            this.prepare(map, center, detail)
        }
        const {x, z} = this.origin.position
        const localX = center.x - x, localZ = center.z - z
        this.center.x = localX
        this.center.z = localZ
        const priority = cavernChunkKey(cavernChunkOrigin(localX), cavernChunkOrigin(localZ))
        if (this.worker && this.priority !== priority) {
            this.priority = priority
            this.worker.postMessage({type: 'prioritize', x: localX, z: localZ} satisfies CavernWorkerRequest)
        }
        const bounds = {
            minX: cavernChunkOrigin(localX + ViewportManager.minX - EDGE_RESERVE),
            minZ: cavernChunkOrigin(localZ + ViewportManager.minZ - EDGE_RESERVE),
            maxX: cavernChunkOrigin(localX + ViewportManager.maxX + EDGE_RESERVE) + CAVERN_CHUNK_SIZE,
            maxZ: cavernChunkOrigin(localZ + ViewportManager.maxZ + EDGE_RESERVE) + CAVERN_CHUNK_SIZE,
        }
        const key = [blockMode, bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ].join(':')
        if (this.window === key) return
        this.window = key
        this.blockMode = blockMode
        this.wanted.clear()
        if (!blockMode) {
            for (let cx = bounds.minX; cx < bounds.maxX; cx += CAVERN_CHUNK_SIZE) {
                for (let cz = bounds.minZ; cz < bounds.maxZ; cz += CAVERN_CHUNK_SIZE) {
                    this.wanted.add(cavernChunkKey(cx, cz))
                }
            }
        }
        this.updateActiveChunks()
        if (blockMode) {
            this.renderBlocks(map, {minX: bounds.minX + x, minZ: bounds.minZ + z, maxX: bounds.maxX + x, maxZ: bounds.maxZ + z})
        } else {
            this.hideBlocks()
        }
    }

    flushUpload() {
        if (!this.uploadQueue.length) return
        // Upload one new chunk per frame. Everything else keeps its GPU buffers.
        let nearest = 0, nearestDistance = Infinity
        for (let i = 0; i < this.uploadQueue.length; i++) {
            const {x, z} = this.uploadQueue[i].data
            const distance = (x + CAVERN_CHUNK_SIZE / 2 - this.center.x) ** 2 + (z + CAVERN_CHUNK_SIZE / 2 - this.center.z) ** 2
            if (distance < nearestDistance) {
                nearest = i
                nearestDistance = distance
            }
        }
        const [entry] = this.uploadQueue.splice(nearest, 1)
        this.upload(entry)
        this.setActive(entry, true)
        this.trimMeshCache()
    }

    private updateActiveChunks() {
        for (const entry of this.active) {
            if (!this.wanted.has(cavernChunkKey(entry.data.x, entry.data.z))) this.setActive(entry, false)
        }
        this.uploadQueue.length = 0
        for (const key of this.wanted) {
            const entry = this.chunks.get(key)
            if (!entry || entry.active || !entry.data.rock.indices.length) continue
            if (entry.meshes) this.setActive(entry, true)
            else this.uploadQueue.push(entry)
        }
    }

    private setActive(entry: ChunkEntry, enabled: boolean) {
        const meshes = entry.meshes!
        entry.active = enabled
        if (enabled) {
            entry.lastUsed = ++this.usage
            this.active.add(entry)
        } else {
            this.active.delete(entry)
        }
        meshes.rock.setEnabled(enabled)
        meshes.mist?.setEnabled(enabled)
        meshes.shadow?.setEnabled(enabled)
    }

    private upload(entry: ChunkEntry) {
        const scene = this.origin.getScene()
        const {x, z, rock, mist, shadow} = entry.data
        const rockMesh = new Mesh('rockyCavernChunk', scene)
        rockMesh.parent = this.origin
        rockMesh.material = this.rockMaterial
        rockMesh.receiveShadows = Settings.isShadowsEnabled()
        const rockVertices = new VertexData()
        rockVertices.positions = rock.positions
        rockVertices.indices = rock.indices
        rockVertices.normals = rock.normals
        rockVertices.applyToMesh(rockMesh)
        rockMesh.setVerticesData('cavernSurface', rock.surface, false, 4)
        rockMesh.freezeWorldMatrix()
        this.pickable.add(rockMesh)
        Lights.registerSharedLightMesh(rockMesh)
        const meshes: ChunkMeshes = {rock: rockMesh}
        if (mist.indices.length) {
            const mesh = meshes.mist = new Mesh('rockyCavernMistChunk', scene)
            mesh.parent = this.origin
            mesh.material = this.mistMaterial
            mesh.isPickable = false
            mesh.alphaIndex = 10
            const vertices = new VertexData()
            vertices.positions = mist.positions
            vertices.indices = mist.indices
            vertices.uvs = mist.uvs
            vertices.applyToMesh(mesh)
            mesh.freezeWorldMatrix()
        }
        if (shadow.indices.length && Settings.isShadowsEnabled()) {
            const mesh = meshes.shadow = new Mesh('rockyCavernShadowChunk', scene)
            mesh.parent = this.origin
            mesh.material = this.shadowMaterial
            mesh.isPickable = false
            // Explicit shadow render lists ignore the main camera's layer mask.
            mesh.layerMask = 0
            mesh.position.set(x + CAVERN_CHUNK_SIZE / 2, shadow.y, z + CAVERN_CHUNK_SIZE / 2)
            const vertices = new VertexData()
            vertices.positions = shadow.positions
            vertices.indices = shadow.indices
            vertices.applyToMesh(mesh)
            mesh.freezeWorldMatrix()
            Lights.addShadowCaster(mesh, true, true, false, true, undefined, true, false)
        }
        entry.meshes = meshes
    }

    private trimMeshCache() {
        let resident = 0, oldest: ChunkEntry | undefined
        for (const entry of this.chunks.values()) {
            if (!entry.meshes) continue
            resident++
            if (!entry.active && (!oldest || entry.lastUsed < oldest.lastUsed)) oldest = entry
        }
        if (resident > MESH_CACHE_SIZE && oldest) this.disposeMeshes(oldest)
    }

    private disposeMeshes(entry: ChunkEntry) {
        const meshes = entry.meshes
        if (!meshes) return
        this.pickable.delete(meshes.rock)
        Lights.unregisterSharedLightMesh(meshes.rock)
        meshes.rock.dispose()
        meshes.mist?.dispose()
        if (meshes.shadow) {
            Lights.removeShadowCaster(meshes.shadow, true, true)
            meshes.shadow.dispose()
        }
        entry.meshes = undefined
    }

    private stopWorker() {
        this.worker?.terminate()
        this.worker = undefined
    }

    private prepare(map: MapBlock[][], center: ChunkPosition, detail: CavernDetail) {
        this.hide(false)
        this.stopWorker()
        for (const entry of this.chunks.values()) this.disposeMeshes(entry)
        this.chunks.clear()
        for (const mesh of this.blockMeshes.values()) {
            this.pickable.delete(mesh)
            mesh.dispose()
        }
        this.blockMeshes.clear()
        this.complete = false
        this.priority = ''
        this.surfaceRevision++
        let minX = map.length, maxX = -1, minZ = map[0]?.length ?? 0, maxZ = -1
        for (let x = 0; x < map.length; x++) {
            for (let z = 0; z < map[x].length; z++) {
                if (map[x][z].type === CAVERN_VOID) continue
                minX = Math.min(minX, x)
                maxX = x
                minZ = Math.min(minZ, z)
                maxZ = Math.max(maxZ, z)
            }
        }
        if (maxX < minX || maxZ < minZ) {
            this.complete = true
            return
        }
        minX = Math.floor(minX / ALIGNMENT) * ALIGNMENT
        minZ = Math.floor(minZ / ALIGNMENT) * ALIGNMENT
        this.origin.position.set(minX, 0, minZ)
        const tiles = map.slice(minX, maxX + 1).map(column => column.slice(minZ, maxZ + 1).map((block): CavernTile =>
            block.type === CAVERN_VOID ? 'VOID' : block.type === CAVERN_DEPTHS ? 'DEPTHS' : block.height))
        const worker = this.worker = new Worker(new URL('./cavernBake.worker.ts', import.meta.url), {type: 'module'})
        worker.onmessage = ({data}: MessageEvent<CavernWorkerResult>) => {
            if (this.worker !== worker) return
            if (data.type === 'complete') {
                this.complete = true
                this.stopWorker()
                return
            }
            const key = cavernChunkKey(data.chunk.x, data.chunk.z)
            const entry: ChunkEntry = {data: data.chunk, active: false, lastUsed: 0}
            this.chunks.set(key, entry)
            if (this.wanted.has(key) && data.chunk.rock.indices.length) this.uploadQueue.push(entry)
            this.surfaceRevision++
        }
        worker.onerror = event => {
            if (this.worker !== worker) return
            this.complete = true
            this.stopWorker()
            console.error('Cavern terrain bake failed', event.message)
        }
        worker.postMessage({type: 'bake', layout: {tiles, seed: 97035 + this.worldId * 7919}, detail,
            x: center.x - minX, z: center.z - minZ} satisfies CavernWorkerRequest)
    }

    private hideBlocks() {
        for (const key of this.activeBlocks) this.blockMeshes.get(key)?.setEnabled(false)
        this.activeBlocks.clear()
    }

    private renderBlocks(map: MapBlock[][], bounds: CavernBounds) {
        const wanted = new Set<string>()
        for (let x = bounds.minX; x < bounds.maxX; x += CAVERN_CHUNK_SIZE) {
            for (let z = bounds.minZ; z < bounds.maxZ; z += CAVERN_CHUNK_SIZE) {
                if (x + CAVERN_CHUNK_SIZE <= 0 || z + CAVERN_CHUNK_SIZE <= 0 || x >= map.length || z >= map[0].length) continue
                const key = cavernChunkKey(x, z)
                wanted.add(key)
                if (this.activeBlocks.has(key)) continue
                let mesh = this.blockMeshes.get(key)
                if (!mesh) mesh = this.createBlockChunk(map, {minX: x, minZ: z, maxX: x + CAVERN_CHUNK_SIZE, maxZ: z + CAVERN_CHUNK_SIZE})
                this.blockMeshes.delete(key)
                this.blockMeshes.set(key, mesh)
                this.activeBlocks.add(key)
                mesh.setEnabled(true)
            }
        }
        for (const key of this.activeBlocks) {
            if (wanted.has(key)) continue
            this.blockMeshes.get(key)?.setEnabled(false)
            this.activeBlocks.delete(key)
        }
        for (const [key, mesh] of this.blockMeshes) {
            if (this.blockMeshes.size <= MESH_CACHE_SIZE) break
            if (this.activeBlocks.has(key)) continue
            this.pickable.delete(mesh)
            mesh.dispose()
            this.blockMeshes.delete(key)
        }
    }

    private createBlockChunk(map: MapBlock[][], bounds: CavernBounds) {
        const mesh = this.blockPrefab.clone('cavernEditBlocks', this.origin.parent)
        mesh.thinInstanceEnablePicking = true
        const count = (Math.min(map.length, bounds.maxX) - Math.max(0, bounds.minX))
            * (Math.min(map[0].length, bounds.maxZ) - Math.max(0, bounds.minZ))
        const transforms = new Float32Array(count * 16), colors = new Float32Array(count * 4)
        let i = 0
        for (let x = Math.max(0, bounds.minX); x < Math.min(map.length, bounds.maxX); x++) {
            for (let z = Math.max(0, bounds.minZ); z < Math.min(map[x].length, bounds.maxZ); z++) {
                const tile = map[x][z]
                const wall = tile.type === CAVERN_VOID, depths = tile.type === CAVERN_DEPTHS
                const height = wall || depths ? 0.12 : 1
                const y = tile.height - (depths ? 1.2 : 0)
                const j = i * 16
                transforms[j] = transforms[j + 10] = 0.96
                transforms[j + 5] = height
                transforms[j + 12] = x
                transforms[j + 13] = y - height / 2
                transforms[j + 14] = z
                transforms[j + 15] = 1
                colors.set(wall ? blockColors.wall : depths ? blockColors.depths : blockColors.floor, i * 4)
                i++
            }
        }
        mesh.thinInstanceSetBuffer('matrix', transforms, 16)
        mesh.thinInstanceSetBuffer('color', colors, 4)
        this.pickable.add(mesh)
        return mesh
    }
}
