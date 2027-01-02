import {CustomMaterial} from '@babylonjs/materials'
import {Color3, Frustum, Matrix, Mesh, MeshBuilder, MultiMaterial, Plane, Ray, StandardMaterial, TransformNode, Vector3, VertexBuffer, VertexData} from '@babylonjs/core'
import type {AbstractMesh, Camera, IndicesArray, LinesMesh} from '@babylonjs/core'
import {cavernTerrainForType, cavernTileForType, isCavernWall, type CavernBiome} from '@game/world/cavernTerrain'
import type {MapBlock} from '@/data/worldDataManager'
import type {Targetable} from '@/gui/targettingManager'
import {Lights} from '@/babylon/scene/lights'
import {isShadowCasterBoundsInRange} from '@/babylon/scene/lighting/meshLighting'
import {addPartyLighting} from '@/babylon/scene/lighting/partyLighting'
import {addImpactLighting} from '@/babylon/scene/lighting/impactLighting'
import { addStaticShaderLighting } from '@/babylon/scene/lighting/staticShaderLighting'
import {ActiveMeshFreezer} from '@/babylon/scene/activeMeshFreezer'
import {Settings} from '@/settings/settings'
import {ViewportManager} from '@/utils/viewport'
import {CAVERN_CHUNK_SIZE, CAVERN_FACE_RANGE_SIZE, cavernChunkKey, cavernChunkOrigin, getCavernLayout, sampleCavernGrid, sampleCavernGridRange} from './cavernChunks'
import type {CavernChunk, CavernDecorations, CavernRockMesh, CavernSurfaceRange, CavernWorkerRequest, CavernWorkerResult} from './cavernChunks'
import {buildCavernEditBlockChunk, createCavernEditHeightField} from './cavernEditBlocks'
import {CavernDrawBatch} from './cavernDrawBatch'
import {cavernReliefBounds, shapeCavernChunk, type CavernArchwayBank, type CavernRelief} from './cavernArchwayBanks'
import {buildCavernEntranceRock, joinCavernEntranceToWall, placeCavernEntrances, type CavernEntrance} from './cavernEntrances'
import {fitCrystal, type CrystalMount} from './cavernCrystalGrowth'
import type {CrystalPlacement} from '@game/world/statics/cavernCrystal'
import {configureCrystalGlow, updateCrystalGlow, type CrystalGlow} from './cavernCrystalGlow'
import type {StoneEntrance} from './statics/objects/walls'
import {cavernBiomeMask} from './cavernBiomes'
import {cavernWebLevelAt, type CavernRandomizationConfig} from './cavernRandomization'
import {CAVERN_WEB_GROUP_SIZE, cavernRandom} from './cavernDecoration'
import {CavernRegionStream} from './cavernRegionStream'
import {buildCavernWaterGeometry, getCavernWaterLayout, type CavernWaterGeometry} from './cavernWaterLayout'
import {CavernOreVeins} from './cavernOreVeins'
import {StoryManager} from '@/data/storyManager'
import {CavernWaterSurface} from './cavernWaterSurface'
import {cavernSceneryLayout, type SceneryPlacement} from './cavernSceneryLayout'
import {CavernScenery} from './cavernScenery'
import {CavernReveal, CavernRevealChunk} from './cavernReveal'
import {createCavernMistMaterial, createCavernRockMaterial} from './rockyCavern'
import {StepMarksRenderer} from './stepMarksRenderer'
import type {CavernBounds, CavernDetail, CavernSpiderSpawn} from './rockyCavernSurface'
import {createCavernWebMaterial} from './cavernWebDecoration'
import {createWebRemnantMesh, sampleCavernWebRemnants, submitWebRemnants, type WebRemnantInstances} from './cavernWebRemnants'
import {localCavernSpiderSpawns} from '@/local/worldBundle'
import {PaleRemains, withPaleContacts} from './paleRemains'

const MESH_CACHE_SIZE = 16
const EDIT_CHUNK_SIZE = 12
const EDIT_MESH_CACHE_SIZE = 64
const EDGE_RESERVE = 3
const DECORATION_INTERVAL_MS = 80
const MIST_FADE_MS = 380

type ChunkMeshes = {
    scenery: SceneryPlacement[]
    rock: Mesh; draw: CavernDrawBatch; reveal: CavernRevealChunk; shadow?: Mesh; decorated?: boolean
    rubble?: Mesh; rubbleDraw?: CavernDrawBatch; mist?: Mesh; mistDraw?: CavernDrawBatch; webs?: WebBatch
}
type WebBatch = {
    mesh: LinesMesh; groups: Float32Array; indices: IndicesArray; selected: boolean[]; visible: boolean
    remnants?: Mesh; remnantGroups: WebRemnantInstances[]
}
type ChunkEntry = {original: CavernChunk; data: CavernChunk; relief: CavernRelief[]; meshes?: ChunkMeshes; active: boolean; lastUsed: number}
type DecorationTask = {entry: ChunkEntry; chunk: CavernChunk}
type ChunkPosition = {x: number; z: number}
type CavernMaterials = {rock: ReturnType<typeof createCavernRockMaterial>; reveal: ReturnType<typeof createCavernRockMaterial>; terrain: MultiMaterial}

export class CavernWorldRenderer {
    private readonly blockPrefab: Mesh
    private readonly blockMeshes = new Map<string, Mesh>()
    private readonly activeBlocks = new Set<string>()
    private readonly blockTransforms = new WeakMap<AbstractMesh, Float32Array>()
    private editHeightAt?: ReturnType<typeof createCavernEditHeightField>
    private waterLayout?: ReturnType<typeof getCavernWaterLayout>
    private waterSurface?: CavernWaterSurface
    private readonly scenery: CavernScenery
    private readonly waterChunks = new WeakMap<CavernChunk, CavernWaterGeometry | null>()
    private readonly origin: TransformNode
    private readonly viewRay = Ray.Zero()
    private readonly materials = new Map<string, CavernMaterials>()
    private readonly terrainReveal: CavernReveal
    private readonly archwayReveal: CavernReveal
    private readonly archwayMeshes = new WeakSet<AbstractMesh>()
    private readonly frustum = Array.from({length: 6}, () => new Plane(0, 0, 0, 0))
    private readonly viewProjection = Matrix.Identity()
    private readonly previousViewProjection = Matrix.Identity()
    private visibilityDirty = true
    private readonly mistMaterial
    private readonly webMaterial
    private readonly shadowMaterial
    private readonly pickable = new Set<AbstractMesh>()
    private readonly chunks = new Map<string, ChunkEntry>()
    private readonly active = new Set<ChunkEntry>()
    private readonly wanted = new Set<string>()
    private uploadQueue: ChunkEntry[] = []
    private worker?: Worker
    private pendingWorkerChunks?: Set<string>
    private decorationWorker?: Worker
    private decorationInFlight?: DecorationTask
    private decorationReady?: DecorationTask & {data: CavernDecorations}
    private decorationAfter = 0
    private decorationFailed = false
    private readonly mistStarted = new WeakMap<AbstractMesh, number>()
    private stream?: CavernRegionStream
    private complete = false
    private worldId = -1
    private source?: MapBlock[][]
    private spiderSpawns?: readonly CavernSpiderSpawn[]
    private randomization?: CavernRandomizationConfig
    private revision = -1
    private detail?: CavernDetail
    private window = ''
    private priority = ''
    private blockMode = false
    private entrances = new Map<string, CavernEntrance>()
    private entranceFloors = new Map<string, number>()
    private entranceTerrainChanged = false
    private entranceMesh?: Mesh
    private entranceMeshKey = ''
    private relief = new Map<string, CavernRelief>()
    private center: ChunkPosition = {x: 0, z: 0}
    private worldCenter: ChunkPosition = {x: 0, z: 0}
    private readonly decorationAhead: ChunkPosition = {x: 0, z: 0}
    private usage = 0
    private readonly veins: CavernOreVeins
    private readonly remains: PaleRemains
    private readonly crystalGlow: CrystalGlow[] = []
    surfaceRevision = 0

    constructor(private readonly parent: TransformNode) {
        const scene = parent.getScene()
        this.veins = new CavernOreVeins(scene, this.pickable, StepMarksRenderer.field)
        this.scenery = new CavernScenery(parent)
        this.remains = new PaleRemains(parent)
        this.origin = new TransformNode('cavernTerrainOrigin', scene)
        this.origin.parent = parent
        this.terrainReveal = new CavernReveal(this.origin)
        this.archwayReveal = new CavernReveal(this.origin, true)
        this.mistMaterial = createCavernMistMaterial(scene)
        this.webMaterial = createCavernWebMaterial(this.origin, Lights.personalLight)
        this.mistMaterial.onBindObservable.add(mesh => {
            const started = this.mistStarted.get(mesh)
            const opacity = started === undefined ? 1 : Math.min(1, (performance.now() - started) / MIST_FADE_MS)
            this.mistMaterial.getEffect()?.setFloat('cavernDecorationFade', opacity)
        })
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
        const material = new CustomMaterial('cavernEditBlocksMaterial', scene)
        this.veins.configureBlocks(material)
        material.disableLighting = true
        material.fogEnabled = false
        material.emissiveColor = Color3.White()
        this.blockPrefab.material = material
        this.blockPrefab.setEnabled(false)
        scene.onDisposeObservable.addOnce(() => this.stopLoading())
    }

    hide(cancelBake = true) {
        this.entranceMesh?.setEnabled(false)
        this.waterSurface?.mesh.setEnabled(false)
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

    private localRay(ray: Ray) {
        const local = this.viewRay
        ray.origin.subtractToRef(this.origin.getAbsolutePosition(), local.origin)
        local.direction.copyFrom(ray.direction)
        local.length = ray.length
        return local
    }

    pickSurfaceDistance(ray: Ray, limit: number) {
        if (this.blockMode) return undefined
        const local = this.localRay(ray)
        local.length = limit
        for (const {meshes} of this.active) {
            if (!meshes?.rock.isVisible || !meshes.rock.isEnabled()) continue
            local.length = meshes.reveal.pickDistance(local, local.length)
        }
        return local.length
    }

    occludesView(ray: Ray) {
        const local = this.localRay(ray)
        return this.archwayReveal.occludesLocalRay(local) || this.terrainReveal.occludesLocalRay(local)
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

    crystalMount(x: number, z: number, face: {x: number, z: number}, height: number, placement: CrystalPlacement): CrystalMount | undefined {
        if (this.blockMode) {
            const top = this.sampleEditSurface(x, z)
            const floor = this.sampleEditSurface(x + face.x, z + face.z)
            if (top == null || floor == null) return
            if (placement !== 'wall') return {floor, root: new Vector3(x + face.x * .63, floor, z + face.z * .63), normal: Vector3.Up()}
            return {floor, root: new Vector3(x + face.x * .48, top - .98 + .16 * height, z + face.z * .48),
                normal: new Vector3(face.x, 0, face.z)}
        }
        const floor = this.sampleSurface(x + face.x, z + face.z)
        if (floor == null) return
        const origin = this.origin.position
        x -= origin.x
        z -= origin.z
        const rocks: CavernRockMesh[] = []
        for (let cx = cavernChunkOrigin(x - 2); cx <= x + 3; cx += CAVERN_CHUNK_SIZE) {
            for (let cz = cavernChunkOrigin(z - 2); cz <= z + 3; cz += CAVERN_CHUNK_SIZE) {
                const chunk = this.chunks.get(cavernChunkKey(cx, cz))
                if (chunk) rocks.push(chunk.data.rock)
            }
        }
        return fitCrystal(x, z, floor, face, rocks, height, origin, placement)
    }

    sampleSurfaceRange(minX: number, minZ: number, maxX: number, maxZ: number, range: CavernSurfaceRange) {
        const {x, z} = this.origin.position
        minX -= x
        maxX -= x
        minZ -= z
        maxZ -= z
        range.min = Infinity
        range.max = -Infinity
        for (let cx = cavernChunkOrigin(minX + 0.5); cx <= maxX + 0.5; cx += CAVERN_CHUNK_SIZE) {
            for (let cz = cavernChunkOrigin(minZ + 0.5); cz <= maxZ + 0.5; cz += CAVERN_CHUNK_SIZE) {
                const chunk = this.chunks.get(cavernChunkKey(cx, cz))
                if (chunk) sampleCavernGridRange(chunk.data.grid, minX, minZ, maxX, maxZ, range)
            }
        }
        return Number.isFinite(range.max)
    }

    setCavernRelief(worldId: number, map: MapBlock[][], revision: number, banks: readonly CavernArchwayBank[]) {
        const next = new Map<string, CavernRelief>()
        for (const entrance of this.entrances.values()) {
            if (!entrance.passage) continue
            const {x, y, z, dx, dz, passage} = entrance
            const key = `passage;${x};${y};${z};${dx};${dz};${passage}`
            next.set(key, this.relief.get(key) ?? entrance)
        }
        for (const bank of banks) {
            const key = `${bank.x};${bank.z};${bank.floor};${bank.span};${bank.alongX}`
            next.set(key, this.relief.get(key) ?? bank)
        }
        if (next.size === this.relief.size && [...next.keys()].every(key => this.relief.has(key))) return
        this.relief = next
        if (worldId !== this.worldId || map !== this.source || revision !== this.revision) return

        let changed = false
        for (const entry of this.chunks.values()) {
            if (!this.updateChunkRelief(entry, map)) continue
            const active = entry.active
            this.disposeMeshes(entry)
            if (active) {
                this.upload(entry)
                this.setActive(entry, true)
            }
            changed = true
        }
        if (changed) {
            this.surfaceRevision++
            this.refreshWater()
        }
    }

    private updateChunkRelief(entry: ChunkEntry, map: MapBlock[][]) {
        const {x, z} = this.origin.position
        const minX = entry.original.x + x - 0.6, minZ = entry.original.z + z - 0.6
        const shapes = [...this.relief.values()].filter(shape => {
            const bounds = cavernReliefBounds(shape)
            return bounds.maxX >= minX && bounds.minX <= minX + CAVERN_CHUNK_SIZE + 0.2
                && bounds.maxZ >= minZ && bounds.minZ <= minZ + CAVERN_CHUNK_SIZE + 0.2
        })
        if (shapes.length === entry.relief.length && shapes.every((shape, i) => entry.relief[i] === shape)) return false
        entry.relief = shapes
        entry.data = shapeCavernChunk(entry.original, x, z, shapes, (tx, tz) => isCavernWall(map[tx]?.[tz]?.type ?? -1))
        return true
    }

    setEntrances(map: MapBlock[][], entrances: ReadonlySet<StoneEntrance>) {
        const {placements, floors} = placeCavernEntrances(map, entrances)
        this.entranceTerrainChanged = floors.size !== this.entranceFloors.size
            || Array.from(floors).some(([tile, height]) => this.entranceFloors.get(tile) !== height)
        this.entranceFloors = floors
        if (placements.size !== this.entrances.size
            || Array.from(placements).some(([tile, entrance]) => this.entrances.get(tile)?.y !== entrance.y)) this.surfaceRevision++
        this.entrances = placements
    }

    getEntrance(x: number, z: number) {
        return this.entrances.get(`${x};${z}`)
    }

    getEntranceFloor(x: number, z: number) {
        if (!this.entranceFloors.size) return undefined
        return this.entranceFloors.get(`${x};${z}`)
    }

    private renderEntrances() {
        if (!this.entrances.size && !this.entranceMesh) return
        const visible = Array.from(this.entrances.values())
            .filter(({x, z}) => ViewportManager.isPointNearVisibleBounds(x, z, 3))
            .map(entrance => joinCavernEntranceToWall(entrance, (x, z) => this.sampleSurface(x, z)))
        const {x, z} = this.origin.position
        const key = JSON.stringify([x, z, visible])
        if (key !== this.entranceMeshKey) {
            if (this.entranceMesh) {
                Lights.unregisterSharedLightMesh(this.entranceMesh)
                this.entranceMesh.dispose()
                this.entranceMesh = undefined
            }
            this.entranceMeshKey = key
            if (visible.length) this.entranceMesh = this.createRockMesh('cavernEntranceRock', buildCavernEntranceRock(visible, x, z)).mesh
        }
        this.entranceMesh?.setEnabled(true)
    }

    updateView(camera: Camera, feet: Vector3 | null, height: number, dt: number, target: Targetable | null, mobs?: readonly Targetable[]) {
        this.terrainReveal.update(camera, feet, height, dt)
        this.terrainReveal.mobs.upload(camera.getScene())
        this.archwayReveal.update(camera, feet, height, dt, target, mobs)
        this.archwayReveal.mobs.upload(camera.getScene())
        if (!this.active.size) return
        camera.getViewMatrix().multiplyToRef(camera.getProjectionMatrix(), this.viewProjection)
        if (!this.visibilityDirty && this.previousViewProjection.equals(this.viewProjection)) return
        this.visibilityDirty = false
        this.previousViewProjection.copyFrom(this.viewProjection)
        Frustum.GetPlanesToRef(this.viewProjection, this.frustum)
        for (const {meshes} of this.active) {
            meshes!.draw.update(this.frustum)
            meshes!.rubbleDraw?.update(this.frustum)
            meshes!.mistDraw?.update(this.frustum)
        }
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

    isVisibleTerrainReady() {
        if (this.blockMode) return true
        if (this.uploadQueue.length) return false
        if (this.stream) return !this.stream.hasPendingRegions()
        if (this.complete) return true
        if (!this.pendingWorkerChunks) return false
        for (const key of this.wanted) {
            if (this.pendingWorkerChunks.has(key)) return false
        }
        return true
    }

    isAwaitingRegionAt(x: number, z: number) {
        return this.stream?.isPendingAt(x - this.origin.position.x, z - this.origin.position.z) === true
    }

    render(worldId: number, map: MapBlock[][], revision: number, center: ChunkPosition, blockMode: boolean, bundled: boolean,
        spiderSpawns?: readonly CavernSpiderSpawn[], randomization?: CavernRandomizationConfig, terrainVariant?: string) {
        const dx = center.x - this.worldCenter.x, dz = center.z - this.worldCenter.z
        const distance = Math.hypot(dx, dz)
        if (distance > 0 && distance <= CAVERN_CHUNK_SIZE) {
            this.decorationAhead.x = CAVERN_CHUNK_SIZE / 2 * dx / distance
            this.decorationAhead.z = CAVERN_CHUNK_SIZE / 2 * dz / distance
        }
        this.worldCenter = center
        const detail = Settings.detailLevel.name as CavernDetail
        if (this.worldId !== worldId || this.source !== map || this.revision !== revision || this.detail !== detail
            || this.entranceTerrainChanged || this.spiderSpawns !== spiderSpawns || this.randomization?.surfaceKey !== randomization?.surfaceKey) {
            this.worldId = worldId
            this.source = map
            this.spiderSpawns = spiderSpawns
            this.randomization = randomization
            this.revision = revision
            this.detail = detail
            this.entranceTerrainChanged = false
            const useBakedRegions = import.meta.env.PROD && bundled && (revision === 0 || terrainVariant !== undefined)
                && !this.entranceFloors.size
            this.prepare(map, detail, useBakedRegions, terrainVariant)
        } else if (this.randomization !== randomization) {
            this.randomization = randomization
            this.scenery.refreshPlants(randomization)
            for (const entry of this.chunks.values()) {
                if (entry.meshes?.webs) this.updateWebVisibility(entry.meshes.webs, entry.active)
            }
        }
        this.renderEntrances()
        const {x, z} = this.origin.position
        const localX = center.x - x, localZ = center.z - z
        this.center.x = localX
        this.center.z = localZ
        const priority = cavernChunkKey(cavernChunkOrigin(localX), cavernChunkOrigin(localZ))
        if (this.worker && this.priority !== priority) {
            this.priority = priority
            this.worker.postMessage({type: 'prioritize', x: localX, z: localZ} satisfies CavernWorkerRequest)
        }
        const size = blockMode ? EDIT_CHUNK_SIZE : CAVERN_CHUNK_SIZE
        const align = (tile: number) => Math.floor(tile / size) * size
        const bounds = {
            minX: align(localX + ViewportManager.minX - EDGE_RESERVE),
            minZ: align(localZ + ViewportManager.minZ - EDGE_RESERVE),
            maxX: align(localX + ViewportManager.maxX + EDGE_RESERVE) + size,
            maxZ: align(localZ + ViewportManager.maxZ + EDGE_RESERVE) + size,
        }
        const key = [blockMode, bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ].join(':')
        this.veins.update(worldId, StoryManager.oreMiningAvailable ? map : undefined, {
            minX: center.x + ViewportManager.minX - EDGE_RESERVE,
            minZ: center.z + ViewportManager.minZ - EDGE_RESERVE,
            maxX: center.x + ViewportManager.maxX + EDGE_RESERVE + 1,
            maxZ: center.z + ViewportManager.maxZ + EDGE_RESERVE + 1,
        })
        if (this.window === key) return
        this.window = key
        if (this.blockMode !== blockMode) this.surfaceRevision++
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
        const worldBounds = {minX: bounds.minX + x, minZ: bounds.minZ + z, maxX: bounds.maxX + x, maxZ: bounds.maxZ + z}
        if (blockMode) {
            this.waterSurface?.mesh.setEnabled(false)
            this.renderBlocks(map, worldBounds)
        } else {
            this.hideBlocks()
            this.refreshWater()
        }
    }

    flushUpload() {
        if (!this.uploadQueue.length) {
            this.flushDecorations()
            return false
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
        this.refreshWater()
        this.renderEntrances()
        this.trimMeshCache()
        return true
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

    setCrystalGlow(sources: CrystalGlow[]) {
        if (sources.length === this.crystalGlow.length && sources.every((s, i) => s === this.crystalGlow[i])) return
        this.crystalGlow.length = 0
        this.crystalGlow.push(...sources)
        for (const entry of this.active) {
            updateCrystalGlow(entry.meshes!.rock, entry.data.rock.positions, this.origin.position, sources)
        }
    }

    private setActive(entry: ChunkEntry, enabled: boolean) {
        const meshes = entry.meshes!
        this.scenery.setActive(meshes.scenery, enabled, this.randomization)
        this.remains.setActive(this.worldId, entry.data, this.origin.position, enabled)
        entry.active = enabled
        this.visibilityDirty = true
        if (enabled) {
            entry.lastUsed = ++this.usage
            this.active.add(entry)
            updateCrystalGlow(meshes.rock, entry.data.rock.positions, this.origin.position, this.crystalGlow)
        } else {
            this.active.delete(entry)
        }
        meshes.rock.setEnabled(enabled)
        this.terrainReveal.setActive(meshes.reveal, enabled)
        meshes.rubble?.setEnabled(enabled)
        meshes.mist?.setEnabled(enabled)
        if (meshes.webs) {
            meshes.webs.mesh.setEnabled(enabled && meshes.webs.visible)
            const remnants = meshes.webs.remnants
            if (remnants) remnants.setEnabled(enabled && remnants.thinInstanceCount > 0)
        }
        meshes.shadow?.setEnabled(enabled)
    }

    private refreshWater() {
        const layout = this.waterLayout
        if (this.blockMode || !layout?.rectangles.length) return
        const parts: CavernWaterGeometry[] = []
        const {x, z} = this.origin.position
        for (const {data} of this.active) {
            let part = this.waterChunks.get(data)
            if (part === undefined) {
                const minX = data.x + x - 0.5, minZ = data.z + z - 0.5
                const intersects = layout.rectangles.some(r => r.maxX > minX && r.minX < minX + CAVERN_CHUNK_SIZE
                    && r.maxZ > minZ && r.minZ < minZ + CAVERN_CHUNK_SIZE)
                const geometry = intersects ? buildCavernWaterGeometry(data.rock, layout.surfaceLevelAt, x, z) : undefined
                part = geometry?.indices.length ? geometry : null
                this.waterChunks.set(data, part)
            }
            if (part) parts.push(part)
        }
        if (parts.length) this.waterSurface ??= new CavernWaterSurface(this.parent)
        this.waterSurface?.render(parts, Settings.isShadowsEnabled())
    }

    getRockMaterial(biome: CavernBiome) {
        return this.materialsFor(1 << biome).rock
    }

    createArchwayWall(biome: CavernBiome, rock: Omit<CavernRockMesh, 'biomeWeights'>) {
        const {x, z} = this.origin.position
        for (let i = 0; i < rock.positions.length; i += 3) {
            rock.positions[i] -= x
            rock.positions[i + 2] -= z
        }
        for (let i = 0; i < rock.ranges.length; i += CAVERN_FACE_RANGE_SIZE) {
            rock.ranges[i + 2] -= x
            rock.ranges[i + 4] -= z
            rock.ranges[i + 5] -= x
            rock.ranges[i + 7] -= z
        }
        const {mesh, materials} = this.createRockMesh('cavernArchwayWall-' + biome, rock, true, 1 << biome)
        mesh.material = materials.terrain
        mesh.isPickable = false
        const draw = new CavernDrawBatch(mesh, rock.ranges)
        const reveal = new CavernRevealChunk(mesh, rock, draw, materials.reveal)
        this.archwayMeshes.add(mesh)
        this.archwayReveal.setActive(reveal, true)
        Lights.addShadowCaster(mesh, true, true, false, true, undefined, true, false)
        return () => {
            this.archwayReveal.setActive(reveal, false)
            Lights.removeShadowCaster(mesh, true, true)
            Lights.unregisterSharedLightMesh(mesh)
            mesh.dispose()
        }
    }

    private materialsFor(mask: number) {
        const detail = Settings.detailLevel.name as CavernDetail
        const key = `${detail}:${mask}`
        const cached = this.materials.get(key)
        if (cached) return cached
        const scene = this.origin.getScene()
        const rock = createCavernRockMaterial(scene, mask, detail)
        const reveal = createCavernRockMaterial(scene, mask, detail, true)
        this.veins.configureRock(rock)
        this.veins.configureRock(reveal)
        configureCrystalGlow(rock)
        configureCrystalGlow(reveal)
        addPartyLighting(reveal)
        addImpactLighting(reveal)
        addStaticShaderLighting(reveal)
        StepMarksRenderer.field?.configure(rock, {soil: '1.0', cavern: true})
        StepMarksRenderer.field?.configure(reveal, {soil: '1.0', cavern: true})
        reveal.onBindObservable.add(mesh => {
            const effect = reveal.getEffect()
            if (!effect) return
            const {player, target, mobs} = this.archwayMeshes.has(mesh) ? this.archwayReveal : this.terrainReveal
            mobs.bind(effect)
            effect.setVector4('cavernReveal', player.screen)
            effect.setVector4('cavernRevealPlane', player.plane)
            if (target) {
                effect.setVector4('cavernTargetReveal', target.screen)
                effect.setVector4('cavernTargetPlane', target.plane)
            } else effect.setFloat4('cavernTargetReveal', 0, 0, 0, 0)
        })
        const terrain = new MultiMaterial('cavernTerrainPasses-' + mask, scene)
        terrain.subMaterials.push(rock, reveal)
        const result = {rock, reveal, terrain}
        this.materials.set(key, result)
        return result
    }

    private createRockMesh(name: string, rock: Omit<CavernRockMesh, 'biomeWeights'> & {biomeWeights?: Uint8Array},
        reveal = false, mask = rock.biomeWeights ? cavernBiomeMask(rock.biomeWeights) : 1) {
        const scene = this.origin.getScene()
        const materials = this.materialsFor(mask)
        const rockMesh = new Mesh(name, scene)
        rockMesh.parent = this.origin
        rockMesh.material = materials.rock
        rockMesh.receiveShadows = Settings.isShadowsEnabled()
        const rockVertices = new VertexData()
        rockVertices.positions = rock.positions
        rockVertices.normals = rock.normals
        rockVertices.applyToMesh(rockMesh)
        rockMesh.setIndices(rock.indices, null, reveal)
        rockMesh.setVerticesData('cavernSurface', rock.surface, false, 4)
        if (rock.biomeWeights && (mask & (mask - 1))) rockMesh.setVerticesBuffer(new VertexBuffer(scene.getEngine(), rock.biomeWeights, 'cavernBiome',
            {size: 3, stride: 3, type: VertexBuffer.UNSIGNED_BYTE, normalized: true}))
        rockMesh.freezeWorldMatrix()
        Lights.registerSharedLightMesh(rockMesh)
        return {mesh: rockMesh, materials}
    }

    private upload(entry: ChunkEntry) {
        const rock = withPaleContacts(this.worldId, entry.data, this.origin.position)
        const {mesh: rockMesh, materials} = this.createRockMesh('rockyCavernChunk', rock, true)
        rockMesh.material = materials.terrain
        this.pickable.add(rockMesh)
        const draw = new CavernDrawBatch(rockMesh, rock.ranges)
        const scenery = cavernSceneryLayout(entry.data, this.origin.position, this.worldId, this.detail!,
            (x, z) => this.source?.[x]?.[z]?.type ?? -1, this.waterLayout!.levelAt)
        const meshes: ChunkMeshes = {scenery, rock: rockMesh, draw, reveal: new CavernRevealChunk(rockMesh, rock, draw, materials.reveal)}
        if (rock.indices.length && Settings.isShadowsEnabled()) {
            const mesh = meshes.shadow = draw.createShadowCaster(this.shadowMaterial, entry.data, Lights.personalShadow, Lights.staticShadowGenerators)
            Lights.addShadowCaster(mesh, true, true, false, true,
                (light, rangeSquared) => isShadowCasterBoundsInRange(mesh, light, rangeSquared), true, false)
        }
        entry.meshes = meshes
    }

    private flushDecorations() {
        if (this.blockMode || this.decorationFailed) return
        const ready = this.decorationReady
        if (ready) {
            this.decorationReady = undefined
            if (ready.entry.active && ready.entry.meshes && ready.entry.data === ready.chunk) this.uploadDecorations(ready.entry.meshes, ready.data)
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
        this.decorationInFlight = {entry: nearest, chunk: nearest.data}
        const {x, z, decorations: recipe, grid} = nearest.data
        this.getDecorationWorker().postMessage({x, z, recipe, grid})
    }

    private getDecorationWorker() {
        if (this.decorationWorker) return this.decorationWorker
        const worker = this.decorationWorker = new Worker(new URL('./cavernDecoration.worker.ts', import.meta.url), {type: 'module'})
        worker.onmessage = ({data}: MessageEvent<CavernDecorations>) => {
            if (this.decorationWorker !== worker || !this.decorationInFlight) return
            this.decorationReady = {...this.decorationInFlight, data}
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

    private uploadDecorations(meshes: ChunkMeshes, {rocks, mist, webs}: CavernDecorations) {
        meshes.decorated = true
        this.visibilityDirty = true
        if (rocks.indices.length) {
            const {mesh} = this.createRockMesh('rockyCavernRubbleChunk', rocks)
            meshes.rubble = mesh
            mesh.isPickable = false
            meshes.rubbleDraw = new CavernDrawBatch(mesh, rocks.ranges)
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
            mesh.setVerticesData('mistOpacity', mist.opacity, false, 1)
            mesh.freezeWorldMatrix()
            meshes.mistDraw = new CavernDrawBatch(mesh, mist.ranges)
            this.mistStarted.set(mesh, performance.now())
        }
        if (webs.lineLengths.length) {
            const lines: Vector3[][] = []
            const remnantGroups: WebRemnantInstances[] = []
            const {x: originX, z: originZ} = this.origin.position
            let offset = 0, indexEnd = 0
            for (let group = 0; group < webs.groups.length; group += CAVERN_WEB_GROUP_SIZE) {
                const firstLine = lines.length
                while (indexEnd < webs.groups[group + 3]) {
                    const length = webs.lineLengths[lines.length]
                    const line: Vector3[] = []
                    for (let i = 0; i < length; i++, offset += 3) {
                        line.push(new Vector3(webs.positions[offset], webs.positions[offset + 1], webs.positions[offset + 2]))
                    }
                    lines.push(line)
                    indexEnd += (length - 1) * 2
                }
                const x = Math.round((originX + webs.groups[group]) * 100), z = Math.round((originZ + webs.groups[group + 1]) * 100)
                const salt = Math.floor(cavernRandom(x, z, this.worldId) * 0x7fffffff)
                const instances: WebRemnantInstances = {matrices: [], colors: []}
                sampleCavernWebRemnants(lines, firstLine, lines.length, this.worldId, salt, instances)
                remnantGroups.push(instances)
            }
            const mesh = MeshBuilder.CreateLineSystem('rockyCavernWebChunk', {lines, material: this.webMaterial}, this.origin.getScene())
            mesh.parent = this.origin
            mesh.isPickable = false
            mesh.alphaIndex = 9
            mesh.freezeWorldMatrix()
            const remnants = remnantGroups.some(group => group.matrices.length)
                ? createWebRemnantMesh(this.origin.getScene(), 'rockyCavernWebRemnants') : undefined
            if (remnants) {
                remnants.parent = this.origin
                remnants.freezeWorldMatrix()
            }
            meshes.webs = {mesh, groups: webs.groups, indices: mesh.getIndices()!, selected: [], visible: false, remnants, remnantGroups}
            this.updateWebVisibility(meshes.webs, true)
        }
    }

    private updateWebVisibility(batch: WebBatch, active: boolean) {
        const {groups, indices, mesh, selected} = batch
        const {x: originX, z: originZ} = this.origin.position
        let changed = false
        for (let i = 0; i < groups.length; i += CAVERN_WEB_GROUP_SIZE) {
            const x = Math.round(groups[i]) + originX, z = Math.round(groups[i + 1]) + originZ
            const enabled = cavernWebLevelAt(this.randomization, x, z) >= groups[i + 2]
            const group = i / CAVERN_WEB_GROUP_SIZE
            if (selected[group] !== enabled) changed = true
            selected[group] = enabled
        }
        if (!changed) return

        const enabledIndices: number[] = []
        const remnants: WebRemnantInstances = {matrices: [], colors: []}
        let start = 0
        for (const [group, enabled] of selected.entries()) {
            const end = groups[group * CAVERN_WEB_GROUP_SIZE + 3]
            if (enabled) {
                for (let j = start; j < end; j++) enabledIndices.push(indices[j])
                remnants.matrices.push(...batch.remnantGroups[group].matrices)
                remnants.colors.push(...batch.remnantGroups[group].colors)
            }
            start = end
        }
        batch.visible = enabledIndices.length > 0
        if (batch.visible) {
            mesh.setIndices(enabledIndices)
        }
        if (batch.remnants) submitWebRemnants(batch.remnants, remnants, active)
        mesh.setEnabled(active && batch.visible)
        ActiveMeshFreezer.invalidate()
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
        // LinesMesh disposes its material by default. Other chunks still share this shader.
        meshes.webs?.mesh.dispose(false, false, true)
        meshes.webs?.remnants?.dispose(false, false)
        if (meshes.shadow) {
            Lights.removeShadowCaster(meshes.shadow, true, true)
            meshes.shadow.dispose()
        }
        entry.meshes = undefined
    }

    private stopWorker() {
        this.worker?.terminate()
        this.worker = undefined
        this.pendingWorkerChunks = undefined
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
        const entry: ChunkEntry = {original: chunk, data: chunk, relief: [], active: false, lastUsed: 0}
        if (this.source && this.relief.size) this.updateChunkRelief(entry, this.source)
        this.chunks.set(key, entry)
        if (this.wanted.has(key) && chunk.rock.indices.length) this.uploadQueue.push(entry)
        this.surfaceRevision++
    }

    private prepare(map: MapBlock[][], detail: CavernDetail, useBakedRegions: boolean, terrainVariant?: string) {
        this.hide(false)
        this.stopLoading()
        for (const entry of this.chunks.values()) this.disposeMeshes(entry)
        this.chunks.clear()
        this.crystalGlow.length = 0
        for (const mesh of this.blockMeshes.values()) {
            this.pickable.delete(mesh)
            mesh.dispose()
        }
        this.blockMeshes.clear()
        this.editHeightAt = undefined
        this.waterLayout = getCavernWaterLayout(map.length, map[0]?.length ?? 0, (x, z) => {
            const tile = map[x]?.[z]
            return tile && cavernTileForType(tile.type, tile.height)
        })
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
                    this.render(this.worldId, map, this.revision, this.worldCenter, this.blockMode, true,
                        this.spiderSpawns, this.randomization, terrainVariant)
                },
                load: chunk => this.receiveChunk(chunk),
                evict: ({x, z}) => {
                    const key = cavernChunkKey(x, z), entry = this.chunks.get(key)
                    if (!entry) return
                    this.disposeMeshes(entry)
                    this.chunks.delete(key)
                    this.refreshWater()
                },
                fail: error => {
                    if (this.stream !== stream) return
                    if (error) console.warn('Could not load precomputed cavern terrain', error)
                    this.stream = undefined
                    this.startWorker(map, detail)
                    this.window = ''
                    this.render(this.worldId, map, this.revision, this.worldCenter, this.blockMode, true,
                        this.spiderSpawns, this.randomization, terrainVariant)
                },
            }, this.randomization?.surfaceKey, terrainVariant)
        } else {
            this.startWorker(map, detail)
        }
    }

    private startWorker(map: MapBlock[][], detail: CavernDetail) {
        const {x, z, layout} = getCavernLayout(map.length, map[0]?.length ?? 0, this.worldId, (tx, tz) => {
            const block = map[tx][tz]
            return this.getEntranceFloor(tx, tz) ?? cavernTileForType(block.type, block.height)
        }, (tx, tz) => cavernTerrainForType(map[tx][tz].type)?.biome ?? 0,
        this.spiderSpawns ?? localCavernSpiderSpawns.get(this.worldId), this.randomization)
        this.origin.position.set(x, 0, z)
        if (!layout.tiles.length) {
            this.complete = true
            return
        }
        const worker = this.worker = new Worker(new URL('./cavernBake.worker.ts', import.meta.url), {type: 'module'})
        worker.onmessage = ({data}: MessageEvent<CavernWorkerResult>) => {
            if (this.worker !== worker) return
            if (data.type === 'index') {
                this.pendingWorkerChunks = new Set(data.chunks.map(({x, z}) => cavernChunkKey(x, z)))
                return
            }
            if (data.type === 'complete') {
                this.complete = true
                this.stopWorker()
                return
            }
            this.pendingWorkerChunks?.delete(cavernChunkKey(data.chunk.x, data.chunk.z))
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
        if (!this.editHeightAt) {
            const mapHeight = createCavernEditHeightField(map, this.waterLayout?.levelAt)
            this.editHeightAt = (x, z) => this.getEntranceFloor(x, z) ?? mapHeight(x, z)
        }
        const heightAt = this.editHeightAt
        const wanted = new Set<string>()
        for (let x = bounds.minX; x < bounds.maxX; x += EDIT_CHUNK_SIZE) {
            for (let z = bounds.minZ; z < bounds.maxZ; z += EDIT_CHUNK_SIZE) {
                if (x + EDIT_CHUNK_SIZE <= 0 || z + EDIT_CHUNK_SIZE <= 0 || x >= map.length || z >= map[0].length) continue
                const key = cavernChunkKey(x, z)
                wanted.add(key)
                if (this.activeBlocks.has(key)) continue
                let mesh = this.blockMeshes.get(key)
                if (!mesh) mesh = this.createBlockChunk(map, {minX: x, minZ: z, maxX: x + EDIT_CHUNK_SIZE, maxZ: z + EDIT_CHUNK_SIZE}, heightAt)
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
            if (this.blockMeshes.size <= EDIT_MESH_CACHE_SIZE) break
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
        const {transforms, colors} = buildCavernEditBlockChunk(map, bounds, heightAt,
            (x, z) => this.getEntranceFloor(x, z) !== undefined)
        mesh.thinInstanceSetBuffer('matrix', transforms, 16)
        mesh.thinInstanceSetBuffer('color', colors, 4)
        this.blockTransforms.set(mesh, transforms)
        this.pickable.add(mesh)
        return mesh
    }
}
