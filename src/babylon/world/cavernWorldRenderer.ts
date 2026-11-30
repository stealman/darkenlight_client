import {Color3, Mesh, MeshBuilder, MultiMaterial, StandardMaterial, TransformNode, VertexBuffer, VertexData} from '@babylonjs/core'
import type {AbstractMesh, Camera, Vector3} from '@babylonjs/core'
import {CAVERN_DEPTHS, CAVERN_VOID} from '@game/world/cavernTerrain'
import type {MapBlock} from '@/data/worldDataManager'
import {Lights} from '@/babylon/scene/lights'
import {Settings} from '@/settings/settings'
import {ViewportManager} from '@/utils/viewport'
import {CAVERN_CHUNK_SIZE, cavernChunkKey, cavernChunkOrigin, getCavernLayout, sampleCavernGrid} from './cavernChunks'
import type {CavernChunk, CavernDecorations, CavernRockMesh, CavernWorkerRequest, CavernWorkerResult} from './cavernChunks'
import {buildCavernEditBlockChunk, createCavernEditHeightField} from './cavernEditBlocks'
import {CavernRegionStream} from './cavernRegionStream'
import {CavernPlayerReveal, CavernRevealChunk} from './cavernReveal'
import {createCavernMistMaterial, createCavernRockMaterial} from './rockyCavern'
import type {CavernBounds, CavernDetail} from './rockyCavernSurface'

const MESH_CACHE_SIZE = 64
const EDGE_RESERVE = 3
const DECORATION_INTERVAL_MS = 80
const DECORATION_FADE_MS = 380

type ChunkMeshes = {rock: Mesh; reveal: CavernRevealChunk; rubble?: Mesh; mist?: Mesh; shadow?: Mesh; decorated?: boolean}
type ChunkEntry = {data: CavernChunk; meshes?: ChunkMeshes; active: boolean; lastUsed: number}
type ChunkPosition = {x: number; z: number}

export class CavernWorldRenderer {
    private readonly blockPrefab: Mesh
    private readonly blockMeshes = new Map<string, Mesh>()
    private readonly activeBlocks = new Set<string>()
    private readonly blockTransforms = new WeakMap<AbstractMesh, Float32Array>()
    private editHeightAt?: ReturnType<typeof createCavernEditHeightField>
    private readonly origin: TransformNode
    private readonly rockMaterial
    private readonly terrainMaterial: MultiMaterial
    private readonly revealMaterial
    private readonly playerReveal: CavernPlayerReveal
    private readonly mistMaterial
    private readonly shadowMaterial
    private readonly pickable = new Set<AbstractMesh>()
    private readonly chunks = new Map<string, ChunkEntry>()
    private readonly active = new Set<ChunkEntry>()
    private readonly wanted = new Set<string>()
    private uploadQueue: ChunkEntry[] = []
    private worker?: Worker
    private decorationWorker?: Worker
    private decorationInFlight?: ChunkEntry
    private decorationReady?: {entry: ChunkEntry; data: CavernDecorations}
    private decorationAfter = 0
    private decorationFailed = false
    private readonly decorationStarted = new WeakMap<AbstractMesh, number>()
    private stream?: CavernRegionStream
    private complete = false
    private worldId = -1
    private source?: MapBlock[][]
    private revision = -1
    private detail?: CavernDetail
    private window = ''
    private priority = ''
    private blockMode = false
    private center: ChunkPosition = {x: 0, z: 0}
    private worldCenter: ChunkPosition = {x: 0, z: 0}
    private readonly decorationAhead: ChunkPosition = {x: 0, z: 0}
    private usage = 0
    surfaceRevision = 0

    constructor(parent: TransformNode) {
        const scene = parent.getScene()
        this.origin = new TransformNode('cavernTerrainOrigin', scene)
        this.origin.parent = parent
        this.playerReveal = new CavernPlayerReveal(this.origin)
        this.rockMaterial = createCavernRockMaterial(scene)
        this.rockMaterial.onBindObservable.add(mesh => {
            const effect = this.rockMaterial.getEffect()
            effect?.setFloat('rockyDetail', this.detail === 'HIGH' ? 2 : this.detail === 'MEDIUM' ? 1 : 0)
            effect?.setFloat('cavernDecorationFade', this.decorationFade(mesh))
        })
        this.revealMaterial = createCavernRockMaterial(scene, this.playerReveal)
        this.revealMaterial.onBindObservable.add(() => {
            const effect = this.revealMaterial.getEffect()
            effect?.setFloat('rockyDetail', this.detail === 'HIGH' ? 2 : this.detail === 'MEDIUM' ? 1 : 0)
            effect?.setFloat('cavernRevealStrength', this.playerReveal.strength)
        })
        this.terrainMaterial = new MultiMaterial('cavernTerrainPasses', scene)
        this.terrainMaterial.subMaterials.push(this.rockMaterial, this.revealMaterial)
        this.mistMaterial = createCavernMistMaterial(scene)
        this.mistMaterial.onBindObservable.add(mesh => this.mistMaterial.getEffect()?.setFloat('cavernDecorationFade', this.decorationFade(mesh)))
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
        scene.onDisposeObservable.addOnce(() => this.stopLoading())
    }

    hide(cancelBake = true) {
        if (!this.window) return
        for (const entry of this.active) this.setActive(entry, false)
        this.wanted.clear()
        this.uploadQueue.length = 0
        this.hideBlocks()
        this.window = ''
        if (cancelBake) {
            this.stopDecorations()
            if (this.worker || this.stream) {
                this.stopLoading()
                this.source = undefined
            }
        }
    }

    isSurfaceMesh(mesh: AbstractMesh) {
        return this.pickable.has(mesh)
    }

    sampleEditSurface(x: number, z: number) {
        return this.editHeightAt?.(x, z)
    }

    getEditTileAtPick(mesh: AbstractMesh | null, thinInstanceIndex: number) {
        const transforms = mesh && this.blockTransforms.get(mesh)
        const offset = thinInstanceIndex * 16
        if (!transforms || offset < 0 || offset >= transforms.length) return undefined
        return {x: transforms[offset + 12], z: transforms[offset + 14]}
    }

    sampleSurface(x: number, z: number) {
        return this.sample(x, z, false)
    }

    sampleWalkSurface(x: number, z: number) {
        return this.sample(x, z, true)
    }

    updatePlayerReveal(camera: Camera, feet: Vector3 | null, height: number, dt: number) {
        this.playerReveal.update(camera, feet, height, dt, this.revealMaterial)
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
        const localX = x - this.origin.position.x, localZ = z - this.origin.position.z
        const entry = this.chunkAt(localX, localZ)
        if (entry?.data.rock.indices.length) return !!entry.meshes?.rock.isReady(true)
        return this.stream ? !this.stream.isPendingAt(localX, localZ) : this.complete
    }

    isAwaitingRegionAt(x: number, z: number) {
        return this.stream?.isPendingAt(x - this.origin.position.x, z - this.origin.position.z) === true
    }

    render(worldId: number, map: MapBlock[][], revision: number, center: ChunkPosition, blockMode: boolean, bundled: boolean) {
        const dx = center.x - this.worldCenter.x, dz = center.z - this.worldCenter.z
        const distance = Math.hypot(dx, dz)
        if (distance > 0 && distance <= CAVERN_CHUNK_SIZE) {
            this.decorationAhead.x = CAVERN_CHUNK_SIZE / 2 * dx / distance
            this.decorationAhead.z = CAVERN_CHUNK_SIZE / 2 * dz / distance
        }
        this.worldCenter = center
        const detail = Settings.detailLevel.name as CavernDetail
        if (this.worldId !== worldId || this.source !== map || this.revision !== revision || this.detail !== detail) {
            this.worldId = worldId
            this.source = map
            this.revision = revision
            this.detail = detail
            this.prepare(map, detail, import.meta.env.PROD && bundled && revision === 0)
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
        this.stream?.update(this.wanted, this.center)
        if (blockMode) {
            this.renderBlocks(map, {minX: bounds.minX + x, minZ: bounds.minZ + z, maxX: bounds.maxX + x, maxZ: bounds.maxZ + z})
        } else {
            this.hideBlocks()
        }
    }

    flushUpload() {
        if (!this.uploadQueue.length) {
            this.flushDecorations()
            return
        }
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
        this.playerReveal.setActive(meshes.reveal, enabled)
        meshes.rubble?.setEnabled(enabled)
        meshes.mist?.setEnabled(enabled)
        meshes.shadow?.setEnabled(enabled)
    }

    private createRockMesh(name: string, rock: CavernRockMesh) {
        const scene = this.origin.getScene()
        const rockMesh = new Mesh(name, scene)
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
        Lights.registerSharedLightMesh(rockMesh)
        return rockMesh
    }

    private upload(entry: ChunkEntry) {
        const scene = this.origin.getScene()
        const {x, z, rock, shadow} = entry.data
        const rockMesh = this.createRockMesh('rockyCavernChunk', rock)
        rockMesh.material = this.terrainMaterial
        this.pickable.add(rockMesh)
        const meshes: ChunkMeshes = {rock: rockMesh, reveal: new CavernRevealChunk(rockMesh, rock)}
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

    private decorationFade(mesh: AbstractMesh) {
        const started = this.decorationStarted.get(mesh)
        return started === undefined ? 1 : Math.min(1, (performance.now() - started) / DECORATION_FADE_MS)
    }

    private flushDecorations() {
        if (this.blockMode || this.decorationFailed) return
        const ready = this.decorationReady
        if (ready) {
            this.decorationReady = undefined
            if (ready.entry.active && ready.entry.meshes) this.uploadDecorations(ready.entry.meshes, ready.data)
            return
        }
        if (this.decorationInFlight || performance.now() < this.decorationAfter) return
        let nearest: ChunkEntry | undefined, nearestDistance = Infinity
        for (const entry of this.active) {
            const {x, z, decorations} = entry.data
            if (entry.meshes?.decorated || (!decorations.rocks.length && !decorations.mist.length)) continue
            const dx = x + CAVERN_CHUNK_SIZE / 2 - (this.center.x + this.decorationAhead.x)
            const dz = z + CAVERN_CHUNK_SIZE / 2 - (this.center.z + this.decorationAhead.z)
            const distance = dx * dx + dz * dz
            if (distance < nearestDistance) { nearest = entry; nearestDistance = distance }
        }
        if (!nearest) return
        this.decorationInFlight = nearest
        this.getDecorationWorker().postMessage(nearest.data.decorations)
    }

    private getDecorationWorker() {
        if (this.decorationWorker) return this.decorationWorker
        const worker = this.decorationWorker = new Worker(new URL('./cavernDecoration.worker.ts', import.meta.url), {type: 'module'})
        worker.onmessage = ({data}: MessageEvent<CavernDecorations>) => {
            if (this.decorationWorker !== worker || !this.decorationInFlight) return
            this.decorationReady = {entry: this.decorationInFlight, data}
            this.decorationInFlight = undefined
            this.decorationAfter = performance.now() + DECORATION_INTERVAL_MS
        }
        worker.onerror = event => {
            if (this.decorationWorker !== worker) return
            this.stopDecorations()
            this.decorationFailed = true
            console.warn('Could not generate cavern decorations', event.message)
        }
        return worker
    }

    private uploadDecorations(meshes: ChunkMeshes, {rocks, mist}: CavernDecorations) {
        const now = performance.now()
        meshes.decorated = true
        if (rocks.indices.length) {
            const mesh = meshes.rubble = this.createRockMesh('rockyCavernRubbleChunk', rocks)
            mesh.isPickable = false
            this.decorationStarted.set(mesh, now)
        }
        if (mist.indices.length) {
            const mesh = meshes.mist = new Mesh('rockyCavernMistChunk', this.origin.getScene())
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
            this.decorationStarted.set(mesh, now)
        }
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
        if (entry.active) this.setActive(entry, false)
        this.pickable.delete(meshes.rock)
        Lights.unregisterSharedLightMesh(meshes.rock)
        meshes.rock.dispose()
        if (meshes.rubble) {
            Lights.unregisterSharedLightMesh(meshes.rubble)
            meshes.rubble.dispose()
        }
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

    private stopDecorations() {
        this.decorationWorker?.terminate()
        this.decorationWorker = undefined
        this.decorationInFlight = this.decorationReady = undefined
        this.decorationAfter = 0
    }

    private stopLoading() {
        this.stopWorker()
        this.stopDecorations()
        this.stream?.dispose()
        this.stream = undefined
    }

    private receiveChunk(chunk: CavernChunk) {
        const key = cavernChunkKey(chunk.x, chunk.z)
        if (this.chunks.has(key)) return
        const entry: ChunkEntry = {data: chunk, active: false, lastUsed: 0}
        this.chunks.set(key, entry)
        if (this.wanted.has(key) && chunk.rock.indices.length) this.uploadQueue.push(entry)
        this.surfaceRevision++
    }

    private prepare(map: MapBlock[][], detail: CavernDetail, useBakedRegions: boolean) {
        this.hide(false)
        this.stopLoading()
        for (const entry of this.chunks.values()) this.disposeMeshes(entry)
        this.chunks.clear()
        for (const mesh of this.blockMeshes.values()) {
            this.pickable.delete(mesh)
            mesh.dispose()
        }
        this.blockMeshes.clear()
        this.editHeightAt = undefined
        this.complete = false
        this.decorationFailed = false
        this.decorationAhead.x = this.decorationAhead.z = 0
        this.priority = ''
        this.surfaceRevision++
        if (useBakedRegions) {
            this.origin.position.set(0, 0, 0)
            const stream = this.stream = new CavernRegionStream(this.worldId, detail, {
                origin: (x, z) => {
                    this.origin.position.set(x, 0, z)
                    this.window = ''
                    this.render(this.worldId, map, this.revision, this.worldCenter, this.blockMode, true)
                },
                load: chunks => chunks.forEach(chunk => this.receiveChunk(chunk)),
                evict: chunks => {
                    for (const {x, z} of chunks) {
                        const key = cavernChunkKey(x, z), entry = this.chunks.get(key)
                        if (!entry) continue
                        this.disposeMeshes(entry)
                        this.chunks.delete(key)
                    }
                },
                fail: error => {
                    if (this.stream !== stream) return
                    console.warn('Could not load precomputed cavern terrain', error)
                    this.stream = undefined
                    this.startWorker(map, detail)
                    this.window = ''
                    this.render(this.worldId, map, this.revision, this.worldCenter, this.blockMode, true)
                },
            })
        } else {
            this.startWorker(map, detail)
        }
    }

    private startWorker(map: MapBlock[][], detail: CavernDetail) {
        const {x, z, layout} = getCavernLayout(map.length, map[0]?.length ?? 0, this.worldId, (tx, tz) => {
            const block = map[tx][tz]
            return block.type === CAVERN_VOID ? 'VOID' : block.type === CAVERN_DEPTHS ? 'DEPTHS' : block.height
        })
        this.origin.position.set(x, 0, z)
        if (!layout.tiles.length) {
            this.complete = true
            return
        }
        const worker = this.worker = new Worker(new URL('./cavernBake.worker.ts', import.meta.url), {type: 'module'})
        worker.onmessage = ({data}: MessageEvent<CavernWorkerResult>) => {
            if (this.worker !== worker) return
            if (data.type === 'complete') {
                this.complete = true
                this.stopWorker()
                return
            }
            this.receiveChunk(data.chunk)
        }
        worker.onerror = event => {
            if (this.worker !== worker) return
            this.complete = true
            this.stopWorker()
            console.error('Cavern terrain bake failed', event.message)
        }
        worker.postMessage({type: 'bake', layout, detail,
            x: this.worldCenter.x - x, z: this.worldCenter.z - z} satisfies CavernWorkerRequest)
    }

    private hideBlocks() {
        for (const key of this.activeBlocks) this.blockMeshes.get(key)?.setEnabled(false)
        this.activeBlocks.clear()
    }

    private renderBlocks(map: MapBlock[][], bounds: CavernBounds) {
        const heightAt = this.editHeightAt ??= createCavernEditHeightField(map)
        const wanted = new Set<string>()
        for (let x = bounds.minX; x < bounds.maxX; x += CAVERN_CHUNK_SIZE) {
            for (let z = bounds.minZ; z < bounds.maxZ; z += CAVERN_CHUNK_SIZE) {
                if (x + CAVERN_CHUNK_SIZE <= 0 || z + CAVERN_CHUNK_SIZE <= 0 || x >= map.length || z >= map[0].length) continue
                const key = cavernChunkKey(x, z)
                wanted.add(key)
                if (this.activeBlocks.has(key)) continue
                let mesh = this.blockMeshes.get(key)
                if (!mesh) mesh = this.createBlockChunk(map, {minX: x, minZ: z, maxX: x + CAVERN_CHUNK_SIZE, maxZ: z + CAVERN_CHUNK_SIZE}, heightAt)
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

    private createBlockChunk(map: MapBlock[][], bounds: CavernBounds, heightAt: ReturnType<typeof createCavernEditHeightField>) {
        const mesh = this.blockPrefab.clone('cavernEditBlocks', this.origin.parent)
        // Babylon stores thin-instance vertex buffers on the geometry shared by clones.
        mesh.makeGeometryUnique()
        mesh.thinInstanceEnablePicking = true
        const {transforms, colors} = buildCavernEditBlockChunk(map, bounds, heightAt)
        mesh.thinInstanceSetBuffer('matrix', transforms, 16)
        mesh.thinInstanceSetBuffer('color', colors, 4)
        this.blockTransforms.set(mesh, transforms)
        this.pickable.add(mesh)
        return mesh
    }
}
