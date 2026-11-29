import { Camera, Matrix, Mesh, MeshBuilder, PBRMaterial, Quaternion, Scene, TransformNode, Vector2, Vector3, VertexBuffer } from '@babylonjs/core'
import { MaterialEnum1, MaterialEnumTrans, Materials } from '@/babylon/materials'
import { WorldData, WorldDataManager } from '@/data/worldDataManager'
import { ViewportManager } from '@/utils/viewport'
import { Lights } from '@/babylon/scene/lights'
import { MyPlayer } from '@/data/myPlayer'
import { segmentIntersectsAabb } from '@/babylon/geometryUtils'
import { AudioManager } from '@/babylon/audio/audioManager'
import { BabylonUtils } from '@/babylon/utils'
import { TargetingManager } from '@/gui/targettingManager'
import { Settings } from '@/settings/settings'
import { updateWorldInstanceBuffers } from '@/babylon/world/worldInstanceBuffers'
import { WorldRenderer } from '../worldRenderer'
import { TerrainManager, getTerrainHeightOffset, WATER_BLOCK_TYPE } from '../terrainManager'
import { outdoorSurfaceHeight } from '../terrainRoofShape'
import { sameSnowMask } from '../snowCoverMask'
import { createSunShadowGable, StaticSunShadowBoxes } from '../sunShadowProxyBatch'
import type { SunShadowProxyBatch } from '../sunShadowProxyBatch'
import { BuildingGroundContact } from './buildingGroundContact'
import { configureBuildingRoofSnow, encodeRoofSnowUv, SHED_ROOF_OVERHANG } from './buildingRoofSnow'
import { createBuildingBoxSurface } from './buildingBoxSurface'
import { HumanHouseBatch, houseSnowAmount } from './humanHouseBatch'
import type { HumanHouseInstance, HumanHouseLayout } from './humanHouseBatch'
import { createHumanHouse, HOUSE_DOOR_OPEN_ANGLE, HUMAN_HOUSE_DEPTH, HUMAN_HOUSE_FLOOR_Y, HUMAN_HOUSE_WIDTH } from './humanHouseLayout'
import { getHouseVisibility, houseWallMask } from './houseVisibility'
import { projectScreenReveal } from '../screenReveal'
import { createStaticVariation } from '../statics/staticVariation'
import { CONTACT_SHADOW_STRENGTH, contactShadowFalloff } from '../terrainContactShadow'
import type { ContactShadowFootprint, ContactShadowView } from '../terrainContactShadow'
import { OutdoorInstanceBatch } from '../outdoorInstanceBatch'
import type { OutdoorInstance } from '../outdoorInstanceBatch'
import { appendPavingAttributes, createSimpleHouseFloorPavingMesh, createStonePathRenderer, pavingStoneMatrix, PAVING_INSTANCE_ATTRIBUTE } from '../stonePathRenderer'
import { StepMarksRenderer } from '../stepMarksRenderer'
import { visitBuildingFloorStones } from '../stonePathLayout'
import type { PavingStone } from '../stonePathLayout'

export interface BuildingData {
    id: number
    tp: number
    x: number
    z: number
    facing?: BuildingFacing
    width?: number
    depth?: number
    shedHighSide?: BuildingFacing
    shedSideFills?: Partial<Record<BuildingFacing, 'CAMP_FENCE'>>
    doorOpen?: boolean
}

type BuildingFacing = '+X' | '-X' | '+Z' | '-Z'
type CabinWall = 'wallMinX' | 'wallMaxX' | 'wallMinZ' | 'wallMaxZ'
type OpaquePartGroup = CabinWall | 'roof' | 'door'
const cabinWallGroups: CabinWall[] = ['wallMinX', 'wallMaxX', 'wallMinZ', 'wallMaxZ']
const cabinFrontWalls: Record<BuildingFacing, CabinWall[]> = {
    '+Z': ['wallMinX', 'wallMinZ'],
    '-Z': ['wallMaxX', 'wallMaxZ'],
    '+X': ['wallMaxX', 'wallMinZ'],
    '-X': ['wallMinX', 'wallMaxZ'],
}

interface BuildingBlockPart {
    matrix: Matrix
    material: Vector2
}

const HOUSE_DEPTH = HUMAN_HOUSE_DEPTH
const HUMAN_HOUSE_TYPE = 1
const SHED_TYPE = 2
const STONE_MAUSOLEUM_TYPE = 3
const CABIN_TYPE = 4
const CABIN_WIDTH = 4
const CABIN_WALL_THICKNESS = 0.3
const MAUSOLEUM_SIZE = 4
const MAUSOLEUM_ENTRANCE_CENTER_X = 1.5
const MAUSOLEUM_ENTRANCE_COLLISION_WIDTH = 1.5
const MAUSOLEUM_WALL_HEIGHT = 2
const MAUSOLEUM_PILLAR_SIZE = 0.56
const MAUSOLEUM_WALL_THICKNESS = 0.24
const MAUSOLEUM_GATE_WIDTH = 1.5
const MAUSOLEUM_GATE_HEIGHT = 1.55
const MAUSOLEUM_GATE_BAR_SIZE = 0.05
const MAUSOLEUM_GATE_DEPTH = 0.07
const FLOOR_HEIGHT = HUMAN_HOUSE_FLOOR_Y
const FLOOR_OVERHANG = 0.4
const FLOOR_PAVING_ORIGIN = FLOOR_HEIGHT - 0.026
const WALL_HEIGHT = 1
const WALL_THICKNESS = 0.2
const PILLAR_SIZE = 0.4
const BUILDING_WALL_TOP = FLOOR_HEIGHT + WALL_HEIGHT * 2
const MAUSOLEUM_SHADOW_HEIGHT = 3.1

function addBuildingShadowCaster(mesh: Mesh) {
    const castsDetailedSunShadow = StaticSunShadowBoxes.batch?.scene !== mesh.getScene()
    Lights.addShadowCaster(mesh, true, true, false, true, undefined, false, castsDetailedSunShadow)
}

function floorShadowFootprints(width: number, depth: number, wallThickness: number, pillarSize = 0) {
    const footprints: Omit<ContactShadowFootprint, 'height'>[] = []
    const left = -0.5, right = width - 0.5
    const back = -0.5, front = depth - 0.5
    const wall = wallThickness / 2, pillar = pillarSize / 2
    const add = (minX: number, minZ: number, maxX: number, maxZ: number) =>
        footprints.push({minX, minZ, maxX, maxZ, reach: 0.60})
    for (const side of [left, right]) {
        add(side - wall, back, side + wall, front)
        if (pillar > 0) for (const z of [back, front]) add(side - pillar, z - pillar, side + pillar, z + pillar)
    }
    for (const side of [back, front]) add(left, side - wall, right, side + wall)
    return footprints
}

const DOOR_CENTER_X = 2
const DOOR_OPENING_WIDTH = 1
const DOOR_WIDTH = DOOR_OPENING_WIDTH - 0.1
const DOOR_COLLISION_WIDTH = 1.3
const DOOR_HEIGHT = 1.8
const DOOR_THICKNESS = 0.12
const DOOR_BRACE_HEIGHT = 0.1
const DOOR_BRACE_DEPTH = 0.08
const WINDOW_WIDTH = 0.8
const WINDOW_HEIGHT = 0.5
const WINDOW_BOTTOM = FLOOR_HEIGHT + 1.1
const ROOF_ANGLE = Math.PI / 6
const ROOF_EAVE_OVERHANG = 0.3
const ROOF_THICKNESS = 0.2
const ROOF_END_OVERHANG = 0.5
const ROOF_RUN = HOUSE_DEPTH / 2 + ROOF_EAVE_OVERHANG
const ROOF_RISE = Math.tan(ROOF_ANGLE) * ROOF_RUN
const ROOF_SLOPE_LENGTH = ROOF_RUN / Math.cos(ROOF_ANGLE)
const FADED_ALPHA = 0.35
// Cabin logs overlap in two layers: 1 - (1 - alpha)^2 should equal FADED_ALPHA.
const CABIN_FADED_WALL_ALPHA = 1 - Math.sqrt(1 - FADED_ALPHA)
const FADE_DURATION = 0.3
const DOOR_ANIMATION_DURATION = 0.4 / 1.25
const DOOR_OPEN_ANGLE = HOUSE_DOOR_OPEN_ANGLE
// Babylon skips meshes with exactly zero visibility before rendering shadow
// maps. A tiny non-zero value keeps the roof visually absent while the shared
// full-strength transparent-shadow mode continues to cast an opaque shadow.
const HIDDEN_ROOF_VISIBILITY = 0.0001
const SHED_MIN_SIZE = 2
const SHED_POST_SIZE = 0.18
const SHED_FENCE_THICKNESS = 0.1
const SHED_POST_HEIGHT = 1.65
const SHED_ROOF_RISE_PER_TILE = 0.15
const SHED_ROOF_THICKNESS = 0.12
const SHED_PLANK_SIZE = 0.5
const SHED_ROOF_STRIP_SIDE_OFFSET = 0.08
const SHED_ROOF_STRIP_HEIGHT_OFFSET = 0.02
const SHED_ROOF_BATTEN_WIDTH = 0.08
const SHED_ROOF_BATTEN_HEIGHT = 0.03
const SHED_ROOF_BATTEN_END_INSET = 0.2
const SHED_ROOF_STEEL_FRAME_WIDTH = 0.08
const SHED_ROOF_STEEL_FRAME_HEIGHT = 0.05

interface BuildingPrefabs {
    frontWalls: Record<BuildingFacing, Mesh>
    roof: Mesh
    door: Mesh
    blocks: Record<OpaquePartGroup, BuildingBlockPart[]>
    glassPanes: Matrix[]
    floor: BuildingFloor
}

interface BuildingFloor {
    paving: {stone: PavingStone, matrix: Matrix}[]
    colors: {kind: string, stride: number, values: number[]}[]
    shadows: ReturnType<typeof floorShadowFootprints>
}

function createBuildingFloor(width: number, depth: number, wall: number, pillar: number, detailed: boolean, porch = false): BuildingFloor {
    const shadows = floorShadowFootprints(width, depth, wall, pillar)
    const paving: BuildingFloor['paving'] = []
    const colors: number[] = []
    const entrance = (width - 1) / 2
    visitBuildingFloorStones({left: -0.5, right: width - 0.5, front: -0.5, back: depth - 0.5},
        porch ? {left: entrance - 1.5, right: entrance + 1.5, back: depth + 0.5} : undefined,
        FLOOR_OVERHANG, FLOOR_PAVING_ORIGIN, stone => {
            const matrix = pavingStoneMatrix(stone, true)
            paving.push({stone, matrix})
            if (detailed) return
            // Bake the wall contact shadow into Babylon's instance color once per prefab.
            const x = matrix.m[12], z = matrix.m[14]
            let shade = 0
            for (const footprint of shadows) {
                const dx = Math.max(footprint.minX - x, 0, x - footprint.maxX)
                const dz = Math.max(footprint.minZ - z, 0, z - footprint.maxZ)
                shade = Math.max(shade, contactShadowFalloff(Math.hypot(dx, dz), footprint.reach))
            }
            const light = 1 - shade * CONTACT_SHADOW_STRENGTH
            colors.push(light, light, light, 1)
        })
    return {paving, colors: [{kind: VertexBuffer.ColorInstanceKind, stride: 4, values: colors}], shadows}
}

abstract class GabledBuildingView {
    readonly facing: BuildingFacing
    readonly position = Vector3.Zero()
    readonly rotation = Vector3.Zero()
    visible = false
    doorProgress: number
    playCloseSoundWhenClosed = false
    private previewYOffset = 0

    constructor(readonly data: BuildingData, readonly floor: BuildingFloor,
        private readonly localWidth: number, private readonly doorCenterX: number, private readonly wallThickness: number) {
        this.facing = data.facing === '+X' || data.facing === '-X' || data.facing === '-Z' ? data.facing : '+Z'
        const origin = this.localTileToWorld(0, 0)
        this.position.set(origin.x, 0, origin.z)
        this.rotation.y = this.facing === '+X' ? Math.PI / 2 : this.facing === '-X' ? -Math.PI / 2 : this.facing === '-Z' ? Math.PI : 0
        this.doorProgress = Number(data.doorOpen === true)
    }

    recountYPosition() {
        const block = WorldDataManager.getBlockMap()[this.data.x]?.[this.data.z]
        this.position.y = (block?.totalHeight ?? 0) + this.previewYOffset
    }

    get floorTransform() { return this }

    setPreviewYOffset(offset: number) {
        if (this.previewYOffset === offset) return false
        this.previewYOffset = offset
        this.recountYPosition()
        return true
    }

    isVisible() {
        return this.getOccupiedTiles().some((tile) => ViewportManager.isPointInVisibleMatrix(tile.x, tile.z, 1, this.position.y))
    }

    getWidth() {
        return this.facing === '+X' || this.facing === '-X' ? HOUSE_DEPTH : this.localWidth
    }

    getDepth() {
        return this.facing === '+X' || this.facing === '-X' ? this.localWidth : HOUSE_DEPTH
    }

    localTileToWorld(localX: number, localZ: number) {
        if (this.facing === '+X') return {x: this.data.x + localZ, z: this.data.z + this.localWidth - 1 - localX}
        if (this.facing === '-Z') return {x: this.data.x + this.localWidth - 1 - localX, z: this.data.z + HOUSE_DEPTH - 1 - localZ}
        if (this.facing === '-X') return {x: this.data.x + HOUSE_DEPTH - 1 - localZ, z: this.data.z + localX}
        return {x: this.data.x + localX, z: this.data.z + localZ}
    }

    worldPointToLocal(worldX: number, worldZ: number) {
        const dx = worldX - this.data.x
        const dz = worldZ - this.data.z
        if (this.facing === '+X') return {x: this.localWidth - 1 - dz, z: dx}
        if (this.facing === '-Z') return {x: this.localWidth - 1 - dx, z: HOUSE_DEPTH - 1 - dz}
        if (this.facing === '-X') return {x: dz, z: HOUSE_DEPTH - 1 - dx}
        return {x: dx, z: dz}
    }

    getOccupiedTiles() {
        const tiles: {x: number, z: number}[] = []
        for (let dx = 0; dx < this.localWidth; dx++) {
            for (let dz = 0; dz < HOUSE_DEPTH; dz++) {
                tiles.push(this.localTileToWorld(dx, dz))
            }
        }
        return tiles
    }

    getFloorTiles() {
        if (this.data.tp === CABIN_TYPE) return this.getOccupiedTiles()
        return [
            ...this.getOccupiedTiles(),
            ...[this.doorCenterX - 1, this.doorCenterX, this.doorCenterX + 1]
                .map((localX) => this.localTileToWorld(localX, HOUSE_DEPTH)),
        ]
    }

    hasFloor() {
        return true
    }

    affectsInteriorLighting() {
        return true
    }

    getCollisionIndexTiles() {
        const tiles = this.getOccupiedTiles().filter((tile) => {
            const local = this.worldPointToLocal(tile.x, tile.z)
            const dx = local.x
            const dz = local.z
            return dx === 0 || dx === this.localWidth - 1 || dz === 0 || dz === HOUSE_DEPTH - 1
        })
        for (let dx = -1; dx <= this.getWidth(); dx++) {
            tiles.push({x: this.data.x + dx, z: this.data.z - 1})
            tiles.push({x: this.data.x + dx, z: this.data.z + this.getDepth()})
        }
        for (let dz = 0; dz < this.getDepth(); dz++) {
            tiles.push({x: this.data.x - 1, z: this.data.z + dz})
            tiles.push({x: this.data.x + this.getWidth(), z: this.data.z + dz})
        }
        return tiles
    }

    isPointInCollision(x: number, z: number, size: number) {
        const local = this.worldPointToLocal(x, z)
        const half = size / 2
        const moverMinX = local.x - half
        const moverMaxX = local.x + half
        const moverMinZ = local.z - half
        const moverMaxZ = local.z + half
        const minX = -0.5
        const maxX = this.localWidth - 0.5
        const minZ = -0.5
        const maxZ = HOUSE_DEPTH - 0.5
        const intersects = (wallMinX: number, wallMaxX: number, wallMinZ: number, wallMaxZ: number) => {
            return moverMinX < wallMaxX && moverMaxX > wallMinX
                && moverMinZ < wallMaxZ && moverMaxZ > wallMinZ
        }
        const halfPillar = this.wallThickness / 2
        const doorMinX = this.doorCenterX - DOOR_COLLISION_WIDTH / 2
        const doorMaxX = doorMinX + DOOR_COLLISION_WIDTH
        const hitsPillar = [minX, maxX].some((pillarX) => [minZ, maxZ].some((pillarZ) => {
            return intersects(
                pillarX - halfPillar,
                pillarX + halfPillar,
                pillarZ - halfPillar,
                pillarZ + halfPillar,
            )
        }))

        return hitsPillar
            || intersects(minX + halfPillar, maxX - halfPillar, minZ - this.wallThickness / 2, minZ + this.wallThickness / 2)
            || (!this.data.doorOpen && intersects(minX + halfPillar, maxX - halfPillar, maxZ - this.wallThickness / 2, maxZ + this.wallThickness / 2))
            || (this.data.doorOpen && intersects(minX + halfPillar, doorMinX, maxZ - this.wallThickness / 2, maxZ + this.wallThickness / 2))
            || (this.data.doorOpen && intersects(doorMaxX, maxX - halfPillar, maxZ - this.wallThickness / 2, maxZ + this.wallThickness / 2))
            || intersects(minX - this.wallThickness / 2, minX + this.wallThickness / 2, minZ + halfPillar, maxZ - halfPillar)
            || intersects(maxX - this.wallThickness / 2, maxX + this.wallThickness / 2, minZ + halfPillar, maxZ - halfPillar)
    }

    containsInteriorPoint(x: number, z: number) {
        const local = this.worldPointToLocal(x, z)
        return local.x > -0.4 && local.x < this.localWidth - 0.6
            && local.z > -0.4 && local.z < HOUSE_DEPTH - 0.6
    }

    getDoorPosition() {
        return this.localTileToWorld(this.doorCenterX, HOUSE_DEPTH - 0.5)
    }

    getCollisionCenter() {
        return this.localTileToWorld(this.doorCenterX, 1)
    }

    setDoorOpen(open: boolean) {
        if (this.data.doorOpen === open) return
        this.data.doorOpen = open
        if (open) {
            this.playCloseSoundWhenClosed = false
            AudioManager.playDoorOpenSound(this.getDoorSoundPosition())
        } else {
            this.playCloseSoundWhenClosed = true
        }
    }

    getDoorSoundPosition() {
        const door = this.getDoorPosition()
        return new Vector3(door.x, this.position.y + FLOOR_HEIGHT + DOOR_HEIGHT / 2, door.z)
    }

    protected advanceDoor(timeRate: number) {
        const target = Number(this.data.doorOpen === true)
        const previous = this.doorProgress
        if (previous !== target) {
            const step = timeRate / DOOR_ANIMATION_DURATION
            this.doorProgress = previous < target ? Math.min(previous + step, target) : Math.max(previous - step, target)
        }
        this.finishDoorCloseSound(target)
        return previous !== this.doorProgress
    }

    private finishDoorCloseSound(target: number) {
        if (target === 0 && this.doorProgress === 0 && this.playCloseSoundWhenClosed) {
            this.playCloseSoundWhenClosed = false
            AudioManager.playDoorCloseSound(this.getDoorSoundPosition())
        }
    }

}

class CabinView extends GabledBuildingView {
    readonly frontWallsMesh: Mesh
    readonly roofMesh: Mesh
    readonly doorMesh: Mesh
    readonly doorRoot: TransformNode
    readonly doorHinge: TransformNode
    readonly doorFadesInside: boolean
    roofVisibility = 1
    wallVisibility = 1
    doorVisibility = 1
    shouldOcclusionFade = false
    roofInBatch = true
    frontWallsInBatch = true
    doorInBatch = true

    constructor(data: BuildingData, private readonly prefabs: BuildingPrefabs, parent: TransformNode, fadeMaterial: PBRMaterial, render: boolean) {
        super(data, prefabs.floor, CABIN_WIDTH, (CABIN_WIDTH - 1) / 2, CABIN_WALL_THICKNESS)
        this.frontWallsMesh = prefabs.frontWalls[this.facing].clone(`building_${data.id}_front_walls`, parent)!
        this.roofMesh = prefabs.roof.clone(`building_${data.id}_roof`, parent)!
        this.doorRoot = new TransformNode(`building_${data.id}_door_root`, parent.getScene())
        this.doorRoot.parent = parent
        this.doorHinge = new TransformNode(`building_${data.id}_door_hinge`, parent.getScene())
        this.doorHinge.parent = this.doorRoot
        const hingeX = (CABIN_WIDTH - 1) / 2 - DOOR_WIDTH / 2
        this.doorHinge.position.set(hingeX, 0, HOUSE_DEPTH - 0.5)
        this.doorMesh = prefabs.door.clone(`building_${data.id}_door`, this.doorHinge)!
        this.doorMesh.position.set(-hingeX, 0, -(HOUSE_DEPTH - 0.5))
        this.doorHinge.rotation.y = this.doorProgress * DOOR_OPEN_ANGLE
        this.doorFadesInside = this.facing === '-Z' || this.facing === '-X'
        this.frontWallsMesh.material = fadeMaterial
        this.doorMesh.material = fadeMaterial
        this.recountYPosition()
        for (const node of [this.frontWallsMesh, this.roofMesh, this.doorRoot]) {
            node.position.x = this.position.x
            node.position.z = this.position.z
            node.rotation.y = this.rotation.y
        }
        for (const mesh of [this.frontWallsMesh, this.roofMesh, this.doorMesh]) {
            mesh.isPickable = false
            mesh.setEnabled(false)
            if (render) {
                Lights.registerSharedLightMesh(mesh)
                addBuildingShadowCaster(mesh)
            }
        }
    }

    override recountYPosition() {
        super.recountYPosition()
        this.frontWallsMesh.position.y = this.position.y
        this.roofMesh.position.y = this.position.y
        this.doorRoot.position.y = this.position.y
    }

    appendSunShadowProxies(gables: SunShadowProxyBatch) {
        const {x, z} = this.localTileToWorld((CABIN_WIDTH - 1) / 2, (HOUSE_DEPTH - 1) / 2)
        const y = this.position.y
        const rotation = Matrix.RotationY(this.rotation.y)
        StaticSunShadowBoxes.buildings.push(Matrix.Scaling(CABIN_WIDTH, BUILDING_WALL_TOP, HOUSE_DEPTH)
            .multiply(rotation).setTranslationFromFloats(x, y + BUILDING_WALL_TOP / 2, z))
        gables.add(Matrix.Scaling(CABIN_WIDTH + 2 * ROOF_END_OVERHANG,
            ROOF_RISE + ROOF_THICKNESS / 2, HOUSE_DEPTH + 2 * ROOF_EAVE_OVERHANG)
            .multiply(rotation).setTranslationFromFloats(x, y + BUILDING_WALL_TOP, z))
    }

    updateDoorAnimation(timeRate: number) {
        if (this.advanceDoor(timeRate)) {
            this.doorHinge.rotation.y = this.doorProgress * DOOR_OPEN_ANGLE
            this.setVisible(this.visible)
        }
        return this.doorInBatch !== this.isDoorBatched()
    }

    intersectsOcclusionSegment(origin: Vector3, direction: Vector3, maxDistance: number) {
        const longAxisAlongX = this.facing === '+Z' || this.facing === '-Z'
        const xOverhang = longAxisAlongX ? ROOF_END_OVERHANG : ROOF_EAVE_OVERHANG
        const zOverhang = longAxisAlongX ? ROOF_EAVE_OVERHANG : ROOF_END_OVERHANG
        const groundY = this.position.y
        return segmentIntersectsAabb(
            origin,
            direction,
            maxDistance,
            new Vector3(
                this.data.x - 0.5 - xOverhang,
                groundY,
                this.data.z - 0.5 - zOverhang,
            ),
            new Vector3(
                this.data.x + this.getWidth() - 0.5 + xOverhang,
                groundY + FLOOR_HEIGHT + WALL_HEIGHT * 2 + ROOF_RISE + ROOF_THICKNESS,
                this.data.z + this.getDepth() - 0.5 + zOverhang,
            ),
        )
    }

    setVisible(visible: boolean) {
        this.visible = visible
        this.frontWallsMesh.setEnabled(visible && !this.isFrontWallsBatched())
        this.roofMesh.setEnabled(visible && !this.isRoofBatched())
        this.doorMesh.setEnabled(visible && !this.isDoorBatched())
    }

    isRoofBatched() {
        return this.roofVisibility === 1 && !this.shouldOcclusionFade
    }

    isFrontWallsBatched() {
        return this.wallVisibility === 1
    }

    isDoorBatched() {
        return this.doorVisibility === 1 && this.doorProgress === 0 && this.data.doorOpen !== true
    }

    appendBatchedBlocks(matrices: Matrix[], uvData: Vector2[]) {
        const prefabs = this.prefabs
        if (!this.visible) return
        const front = cabinFrontWalls[this.facing]
        const groups: OpaquePartGroup[] = cabinWallGroups.filter(group => !front.includes(group))
        this.frontWallsInBatch = this.isFrontWallsBatched()
        this.roofInBatch = this.isRoofBatched()
        this.doorInBatch = this.isDoorBatched()
        if (this.frontWallsInBatch) groups.push(...front)
        if (this.roofInBatch) groups.push('roof')
        if (this.doorInBatch) groups.push('door')

        const world = Matrix.RotationY(this.rotation.y)
            .multiply(Matrix.Translation(this.position.x, this.position.y, this.position.z))
        for (const group of groups) {
            for (const part of prefabs.blocks[group]) {
                matrices.push(part.matrix.multiply(world))
                uvData.push(part.material)
            }
        }
    }

    appendBatchedGlass(matrices: Matrix[], uvData: Vector2[]) {
        const prefabs = this.prefabs
        if (!this.visible) return
        const world = Matrix.RotationY(this.rotation.y)
            .multiply(Matrix.Translation(this.position.x, this.position.y, this.position.z))
        for (const pane of prefabs.glassPanes) {
            matrices.push(pane.multiply(world))
            uvData.push(MaterialEnumTrans.GLASS.uv)
        }
    }

    updateFade(timeRate: number, playerInside: boolean, selectedTargetInside: boolean) {
        const hideRoof = playerInside || selectedTargetInside
        const occluded = this.shouldOcclusionFade && !hideRoof
        this.roofVisibility = this.updateMeshFade(
            this.roofMesh,
            this.roofVisibility,
            hideRoof ? HIDDEN_ROOF_VISIBILITY : occluded ? FADED_ALPHA : 1,
            HIDDEN_ROOF_VISIBILITY,
            timeRate,
        )
        this.wallVisibility = this.updateMeshFade(
            this.frontWallsMesh,
            this.wallVisibility,
            playerInside ? CABIN_FADED_WALL_ALPHA : 1,
            CABIN_FADED_WALL_ALPHA,
            timeRate,
        )
        this.doorVisibility = this.updateMeshFade(
            this.doorMesh,
            this.doorVisibility,
            playerInside && this.doorFadesInside ? FADED_ALPHA : 1,
            FADED_ALPHA,
            timeRate,
        )
        this.setVisible(this.visible)
        return this.roofInBatch !== this.isRoofBatched()
            || this.frontWallsInBatch !== this.isFrontWallsBatched()
            || this.doorInBatch !== this.isDoorBatched()
    }

    updateMeshFade(mesh: Mesh, visibility: number, target: number, fadedTarget: number, timeRate: number) {
        if (visibility === target) return visibility
        const step = ((1 - fadedTarget) / FADE_DURATION) * timeRate
        const result = visibility < target
            ? Math.min(visibility + step, target)
            : Math.max(visibility - step, target)
        mesh.visibility = result
        return result
    }

    dispose() {
        Lights.unregisterSharedLightMesh(this.frontWallsMesh)
        Lights.unregisterSharedLightMesh(this.roofMesh)
        Lights.unregisterSharedLightMesh(this.doorMesh)
        Lights.removeShadowCaster(this.frontWallsMesh, true, true)
        Lights.removeShadowCaster(this.roofMesh, true, true)
        Lights.removeShadowCaster(this.doorMesh, true, true)
        this.frontWallsMesh.dispose()
        this.roofMesh.dispose()
        this.doorMesh.dispose()
        this.doorHinge.dispose()
        this.doorRoot.dispose()
    }
}

class HumanHouseView extends GabledBuildingView {
    readonly layout: HumanHouseLayout
    instance?: HumanHouseInstance
    private readonly center = Vector3.Zero()

    constructor(data: BuildingData, floor: BuildingFloor, private readonly batch: HumanHouseBatch) {
        super(data, floor, HUMAN_HOUSE_WIDTH, DOOR_CENTER_X, WALL_THICKNESS)
        const seed = createStaticVariation(MyPlayer.worldId, data, HUMAN_HOUSE_TYPE).unit(0) * 0x100000000
        // The optional side shelter extends outside the footprint stored in shipped maps.
        this.layout = createHumanHouse({facing: this.facing, seed, porch: false})
        const center = this.getCollisionCenter()
        this.center.set(center.x, 0, center.z)
        this.recountYPosition()
    }

    override recountYPosition() {
        super.recountYPosition()
        this.center.y = this.position.y
        if (this.instance && this.instance.origin.y !== this.position.y) {
            this.batch.moveUp(this.instance, this.position.y)
            Lights.invalidateStaticShadowMaps()
        }
    }

    get renderSlot() { return this.visible ? this.batch.getSlot(this.instance) : -2 }

    nearWalls(camera: Camera) {
        const eye = camera.globalPosition
        return houseWallMask(eye.x - this.center.x, eye.z - this.center.z, this.layout.halfExtentX, this.layout.halfExtentZ)
    }

    setVisible(visible: boolean) { this.visible = visible }

    updateDoorAnimation(timeRate: number) {
        if (this.advanceDoor(timeRate) && this.renderSlot >= 0) {
            this.batch.animateDoor(this.instance!, this.doorProgress)
            Lights.invalidateStaticShadowMaps()
        }
    }

    appendBatchedHouse(map: WorldData['blockMap']) {
        let snow = 0
        if (!Lights.indoor) {
            for (let x = 0; x < HUMAN_HOUSE_WIDTH; x++) {
                for (const z of [-1, 0, HOUSE_DEPTH - 1, HOUSE_DEPTH]) {
                    const edge = this.localTileToWorld(x, z)
                    snow = Math.max(snow, houseSnowAmount(map[edge.x]?.[edge.z]))
                }
            }
        }
        this.instance = this.batch.add(this.layout, this.center, snow, this.doorProgress)
    }

    dispose() {
        this.visible = false
        this.instance = undefined
    }
}

class ShedView {
    readonly roofMesh: Mesh
    readonly blockParts: (BuildingBlockPart & {snowyMaterial?: Vector2})[] = []
    roofVisibility = 1
    shouldOcclusionFade = false
    visible = false
    roofInBatch = true
    private readonly postFootprints = new Map<number, {minX: number, maxX: number, minZ: number, maxZ: number}>()
    private readonly postContacts = new Map<number, {height: number, snowy: boolean}>()
    private groundContactRevision = -1
    private roofSnow = false
    private readonly roofUvData: number[]
    private readonly snowyRoofUvData: number[]
    private roofPartStart = 0
    private previewYOffset = 0

    constructor(readonly data: BuildingData, parent: TransformNode, fadeMaterial: PBRMaterial, render: boolean) {
        const scene = parent.getScene()
        const roofParts: Mesh[] = []
        const roofPartUvs: number[] = []
        const snowyRoofPartUvs: number[] = []
        const plankUv = MaterialEnum1.WOOD_PLANKS_DARK.uv
        const highSide = this.getHighSide()
        const slopesAlongX = highSide === '-X' || highSide === '+X'
        const lowTile = highSide === '+X' ? data.x
            : highSide === '-X' ? data.x + this.getWidth() - 1
                : highSide === '+Z' ? data.z : data.z + this.getDepth() - 1
        const snowyPlankUv = encodeRoofSnowUv(plankUv, highSide, lowTile)
        const snowyBattenUv = encodeRoofSnowUv(plankUv, highSide, lowTile, true)
        const addBlock = (
            width: number,
            height: number,
            depth: number,
            x: number,
            y: number,
            z: number,
            material: Vector2,
            roof = false,
            pitch = 0,
            roll = 0,
            yaw = 0,
            snowyMaterial?: Vector2,
        ) => {
            const rotation = Matrix.RotationY(yaw).multiply(Matrix.RotationYawPitchRoll(0, pitch, roll))
            this.blockParts.push({
                matrix: Matrix.Scaling(width, height, depth)
                    .multiply(rotation)
                    .multiply(Matrix.Translation(x, y + 0.5, z)),
                material,
                snowyMaterial,
            })
            if (!roof) return
            const block = MeshBuilder.CreateBox('shedRoofPlank', {width, height, depth, wrap: true}, scene)
            block.position.set(x, y, z)
            block.rotationQuaternion = Quaternion.FromRotationMatrix(rotation)
            const snowyUv = snowyMaterial ?? material
            for (let i = 0; i < block.getTotalVertices(); i++) {
                roofPartUvs.push(material.x, material.y)
                snowyRoofPartUvs.push(snowyUv.x, snowyUv.y)
            }
            roofParts.push(block)
        }

        const addPost = (size: number, height: number, x: number, z: number) => {
            const half = size / 2
            // Tiles are centered at integer coordinates. Include both sides of every boundary the foot crosses.
            this.postFootprints.set(this.blockParts.length, {
                minX: data.x + Math.floor(x + 0.5 - half),
                maxX: data.x + Math.floor(x + 0.5 + half),
                minZ: data.z + Math.floor(z + 0.5 - half),
                maxZ: data.z + Math.floor(z + 0.5 + half),
            })
            addBlock(size, height, size, x, height / 2, z, MaterialEnum1.WOOD_3.uv)
        }
        for (const x of [-0.5, this.getWidth() - 0.5]) {
            for (const z of [-0.5, this.getDepth() - 0.5]) {
                const height = SHED_POST_HEIGHT + (this.isHighSide(x, z) ? this.getRoofRise() : 0)
                addPost(SHED_POST_SIZE, height, x, z)
            }
        }

        for (const side of ['-X', '+X', '-Z', '+Z'] as BuildingFacing[]) {
            if (this.data.shedSideFills?.[side] !== 'CAMP_FENCE') continue
            const alongX = side === '-Z' || side === '+Z'
            const length = alongX ? this.getWidth() : this.getDepth()
            const fixed = side === '-X' ? -0.5
                : side === '+X' ? this.getWidth() - 0.5
                    : side === '-Z' ? -0.5 : this.getDepth() - 0.5
            for (let offset = 0; offset < length; offset++) {
                for (const postOffset of [-0.42, 0, 0.42]) {
                    addPost(
                        0.1,
                        0.95,
                        alongX ? offset + postOffset : fixed,
                        alongX ? fixed : offset + postOffset,
                    )
                }
                for (const y of [0.475, 0.85]) {
                    addBlock(
                        alongX ? 0.94 : 0.09,
                        0.1,
                        alongX ? 0.09 : 0.94,
                        alongX ? offset : fixed,
                        y,
                        alongX ? fixed : offset,
                        MaterialEnum1.WOOD_1.uv,
                    )
                }
            }
        }

        this.roofPartStart = this.blockParts.length
        const roofMinX = -0.5 - SHED_ROOF_OVERHANG
        const roofMinZ = -0.5 - SHED_ROOF_OVERHANG
        const roofWidth = this.getWidth() + SHED_ROOF_OVERHANG * 2
        const roofDepth = this.getDepth() + SHED_ROOF_OVERHANG * 2
        const roofPitch = this.getRoofPitch()
        const roofRoll = this.getRoofRoll()
        const slopeLength = slopesAlongX ? roofWidth : roofDepth
        const perpendicularLength = slopesAlongX ? roofDepth : roofWidth
        const roofYaw = slopesAlongX ? Math.PI / 2 : 0
        for (let stripOffset = 0, stripIndex = 0; stripOffset < perpendicularLength - 0.001; stripOffset += SHED_PLANK_SIZE, stripIndex++) {
            const stripSize = Math.min(SHED_PLANK_SIZE, perpendicularLength - stripOffset)
            const random = Math.sin((this.data.id + 1) * 13.37 + (stripIndex + 1) * 91.71) * 43758.5453
            const sideOffset = (random - Math.floor(random) - 0.5) * SHED_ROOF_STRIP_SIDE_OFFSET
            const heightRandom = Math.sin((this.data.id + 1) * 47.29 + (stripIndex + 1) * 17.13) * 43758.5453
            const heightOffset = (heightRandom - Math.floor(heightRandom) - 0.5) * SHED_ROOF_STRIP_HEIGHT_OFFSET
            for (let slopeOffset = 0; slopeOffset < slopeLength - 0.001; slopeOffset += SHED_PLANK_SIZE) {
                const slopeSize = Math.min(SHED_PLANK_SIZE, slopeLength - slopeOffset)
                const x = slopesAlongX
                    ? roofMinX + slopeOffset + slopeSize / 2 + sideOffset
                    : roofMinX + stripOffset + stripSize / 2
                const z = slopesAlongX
                    ? roofMinZ + stripOffset + stripSize / 2
                    : roofMinZ + slopeOffset + slopeSize / 2 + sideOffset
                addBlock(
                    stripSize,
                    SHED_ROOF_THICKNESS,
                    slopeSize,
                    x,
                    this.getRoofY(x, z) + heightOffset,
                    z,
                    plankUv,
                    true,
                    roofPitch,
                    roofRoll,
                    roofYaw,
                    snowyPlankUv,
                )
            }
        }

        const roofPlankCount = roofParts.length
        const battenLength = slopeLength - SHED_ROOF_BATTEN_END_INSET * 2
        const battenCenter = (slopesAlongX ? roofMinX : roofMinZ)
            + SHED_ROOF_BATTEN_END_INSET + battenLength / 2
        const battenCount = (slopesAlongX ? this.getDepth() : this.getWidth()) + 1
        for (let index = 0; index < battenCount; index++) {
            const x = slopesAlongX ? battenCenter : index - 0.5
            const z = slopesAlongX ? index - 0.5 : battenCenter
            addBlock(
                slopesAlongX ? battenLength : SHED_ROOF_BATTEN_WIDTH,
                SHED_ROOF_BATTEN_HEIGHT,
                slopesAlongX ? SHED_ROOF_BATTEN_WIDTH : battenLength,
                x,
                this.getRoofY(x, z) + SHED_ROOF_THICKNESS / 2 + SHED_ROOF_BATTEN_HEIGHT / 2,
                z,
                plankUv,
                true,
                roofPitch,
                roofRoll,
                0,
                snowyBattenUv,
            )
        }

        const addSteelFrameBar = (width: number, depth: number, x: number, z: number) => {
            addBlock(
                width,
                SHED_ROOF_STEEL_FRAME_HEIGHT,
                depth,
                x,
                this.getRoofY(x, z) - SHED_ROOF_THICKNESS / 2 - SHED_ROOF_STEEL_FRAME_HEIGHT / 2,
                z,
                MaterialEnum1.STEEL_1.uv,
                true,
                roofPitch,
                roofRoll,
            )
        }
        addSteelFrameBar(
            roofWidth,
            SHED_ROOF_STEEL_FRAME_WIDTH,
            roofMinX + roofWidth / 2,
            roofMinZ + SHED_ROOF_STEEL_FRAME_WIDTH / 2,
        )
        addSteelFrameBar(
            roofWidth,
            SHED_ROOF_STEEL_FRAME_WIDTH,
            roofMinX + roofWidth / 2,
            roofMinZ + roofDepth - SHED_ROOF_STEEL_FRAME_WIDTH / 2,
        )
        addSteelFrameBar(
            SHED_ROOF_STEEL_FRAME_WIDTH,
            roofDepth,
            roofMinX + SHED_ROOF_STEEL_FRAME_WIDTH / 2,
            roofMinZ + roofDepth / 2,
        )
        addSteelFrameBar(
            SHED_ROOF_STEEL_FRAME_WIDTH,
            roofDepth,
            roofMinX + roofWidth - SHED_ROOF_STEEL_FRAME_WIDTH / 2,
            roofMinZ + roofDepth / 2,
        )

        const roofSurface = createBuildingBoxSurface(roofParts, roofPartUvs, `shed_${data.id}_roof`, {
            alternatePartUvs: snowyRoofPartUvs, roofPlankCount,
        })
        this.roofMesh = roofSurface.mesh
        this.roofUvData = roofSurface.atlasUvs
        this.snowyRoofUvData = roofSurface.alternateUvs
        this.roofMesh.parent = parent
        this.roofMesh.material = fadeMaterial
        this.roofMesh.isPickable = false
        this.roofMesh.setEnabled(false)
        this.recountYPosition()
        if (render) {
            Lights.registerSharedLightMesh(this.roofMesh)
            addBuildingShadowCaster(this.roofMesh)
        }
    }

    getWidth() {
        return Number.isInteger(this.data.width) ? Math.max(SHED_MIN_SIZE, this.data.width!) : SHED_MIN_SIZE
    }

    getDepth() {
        return Number.isInteger(this.data.depth) ? Math.max(SHED_MIN_SIZE, this.data.depth!) : SHED_MIN_SIZE
    }

    getOccupiedTiles() {
        const tiles: {x: number, z: number}[] = []
        for (let x = 0; x < this.getWidth(); x++) {
            for (let z = 0; z < this.getDepth(); z++) {
                tiles.push({x: this.data.x + x, z: this.data.z + z})
            }
        }
        return tiles
    }

    getFloorTiles() {
        return []
    }

    getCollisionIndexTiles() {
        const tiles = new Map<string, {x: number, z: number}>()
        const addNearby = (x: number, z: number) => {
            for (let tileX = x - 1; tileX <= x + 1; tileX++) {
                for (let tileZ = z - 1; tileZ <= z + 1; tileZ++) {
                    tiles.set(`${tileX};${tileZ}`, {x: tileX, z: tileZ})
                }
            }
        }
        for (const x of [this.data.x, this.data.x + this.getWidth() - 1]) {
            for (const z of [this.data.z, this.data.z + this.getDepth() - 1]) addNearby(x, z)
        }
        for (const side of ['-X', '+X', '-Z', '+Z'] as BuildingFacing[]) {
            if (!this.hasShedSideFill(side)) continue
            const length = side === '-Z' || side === '+Z' ? this.getWidth() : this.getDepth()
            for (let offset = 0; offset < length; offset++) {
                addNearby(
                    this.data.x + (side === '-X' ? 0 : side === '+X' ? this.getWidth() - 1 : offset),
                    this.data.z + (side === '-Z' ? 0 : side === '+Z' ? this.getDepth() - 1 : offset),
                )
            }
        }
        return Array.from(tiles.values())
    }

    hasFloor() {
        return false
    }

    affectsInteriorLighting() {
        return false
    }

    isVisible() {
        return this.getOccupiedTiles().some((tile) => ViewportManager.isPointInVisibleMatrix(tile.x, tile.z, 1, this.roofMesh.position.y))
    }

    recountYPosition() {
        const block = WorldDataManager.getBlockMap()[this.data.x]?.[this.data.z]
        this.roofMesh.position.set(this.data.x, (block?.totalHeight ?? 0) + this.previewYOffset, this.data.z)
    }

    setPreviewYOffset(offset: number) {
        if (this.previewYOffset === offset) return false
        this.previewYOffset = offset
        this.recountYPosition()
        return true
    }

    isPointInCollision(x: number, z: number, size: number) {
        const halfMover = size / 2
        const halfPost = SHED_POST_SIZE / 2
        const hitsPost = [this.data.x - 0.5, this.data.x + this.getWidth() - 0.5].some((postX) => {
            return [this.data.z - 0.5, this.data.z + this.getDepth() - 0.5].some((postZ) => {
                return x - halfMover < postX + halfPost && x + halfMover > postX - halfPost
                    && z - halfMover < postZ + halfPost && z + halfMover > postZ - halfPost
            })
        })
        if (hitsPost) return true
        const minX = this.data.x - 0.5
        const maxX = this.data.x + this.getWidth() - 0.5
        const minZ = this.data.z - 0.5
        const maxZ = this.data.z + this.getDepth() - 0.5
        const halfFence = SHED_FENCE_THICKNESS / 2
        const intersects = (wallMinX: number, wallMaxX: number, wallMinZ: number, wallMaxZ: number) => {
            return x - halfMover < wallMaxX && x + halfMover > wallMinX
                && z - halfMover < wallMaxZ && z + halfMover > wallMinZ
        }
        return (this.hasShedSideFill('-X') && intersects(minX - halfFence, minX + halfFence, minZ, maxZ))
            || (this.hasShedSideFill('+X') && intersects(maxX - halfFence, maxX + halfFence, minZ, maxZ))
            || (this.hasShedSideFill('-Z') && intersects(minX, maxX, minZ - halfFence, minZ + halfFence))
            || (this.hasShedSideFill('+Z') && intersects(minX, maxX, maxZ - halfFence, maxZ + halfFence))
    }

    containsInteriorPoint(x: number, z: number) {
        return x > this.data.x - 0.4 && x < this.data.x + this.getWidth() - 0.6
            && z > this.data.z - 0.4 && z < this.data.z + this.getDepth() - 0.6
    }

    getDoorPosition() {
        return null
    }

    getCollisionCenter() {
        return {
            x: this.data.x + (this.getWidth() - 1) / 2,
            z: this.data.z + (this.getDepth() - 1) / 2,
        }
    }

    setDoorOpen(_open: boolean) {}

    updateDoorAnimation(_timeRate: number) {
        return false
    }

    intersectsOcclusionSegment(origin: Vector3, direction: Vector3, maxDistance: number) {
        const groundY = this.roofMesh.position.y
        return segmentIntersectsAabb(
            origin,
            direction,
            maxDistance,
            new Vector3(this.data.x - 0.5 - SHED_ROOF_OVERHANG, groundY, this.data.z - 0.5 - SHED_ROOF_OVERHANG),
            new Vector3(
                this.data.x + this.getWidth() - 0.5 + SHED_ROOF_OVERHANG,
                groundY + SHED_POST_HEIGHT + this.getRoofRise() + SHED_ROOF_THICKNESS,
                this.data.z + this.getDepth() - 0.5 + SHED_ROOF_OVERHANG,
            ),
        )
    }

    setVisible(visible: boolean) {
        this.visible = visible
        this.roofMesh.setEnabled(visible && !this.isRoofBatched())
    }

    isRoofBatched() {
        return this.roofVisibility === 1 && !this.shouldOcclusionFade
    }

    appendBatchedBlocks(matrices: Matrix[], uvData: Vector2[], groundContact: BuildingGroundContact) {
        if (!this.visible) return
        this.roofInBatch = this.isRoofBatched()
        const world = Matrix.Translation(this.roofMesh.position.x, this.roofMesh.position.y, this.roofMesh.position.z)
        this.blockParts.forEach((part, index) => {
            if (!this.roofInBatch && index >= this.roofPartStart) return
            const contact = this.postContacts.get(index)
            if (contact) groundContact.add(matrices.length, contact.height, contact.snowy)
            matrices.push(part.matrix.multiply(world))
            uvData.push(this.roofSnow && part.snowyMaterial ? part.snowyMaterial : part.material)
        })
    }

    refreshGroundContact(revision: number, outdoor: boolean) {
        if (this.groundContactRevision === revision) return
        this.groundContactRevision = revision
        this.postContacts.clear()
        const map = WorldDataManager.getBlockMap()
        const minimumHeight = this.roofMesh.position.y - this.previewYOffset - 0.08
        let roofSnow = false
        for (const [index, {minX, maxX, minZ, maxZ}] of this.postFootprints) {
            let highestSnow = -Infinity
            let highestGround = -Infinity
            for (let x = minX; x <= maxX; x++) {
                for (let z = minZ; z <= maxZ; z++) {
                    const block = map[x]?.[z]
                    if (!block || block.type <= 0 || block.type >= WATER_BLOCK_TYPE) continue
                    const snow = WorldRenderer.getSnowSurfaceHeight(x, z)
                    if (snow !== undefined && snow >= minimumHeight) highestSnow = Math.max(highestSnow, snow)
                    const ground = outdoor ? outdoorSurfaceHeight(block) : block.height + getTerrainHeightOffset(block, block.snowed)
                    if (ground !== undefined && ground >= minimumHeight) highestGround = Math.max(highestGround, ground)
                }
            }
            if (highestSnow !== -Infinity) {
                this.postContacts.set(index, {height: highestSnow, snowy: true})
                roofSnow = true
            }
            else if (highestGround !== -Infinity) this.postContacts.set(index, {height: highestGround, snowy: false})
        }
        if (this.roofSnow !== roofSnow) {
            this.roofSnow = roofSnow
            this.roofMesh.updateVerticesData('uvc', roofSnow ? this.snowyRoofUvData : this.roofUvData)
        }
    }

    updateFade(timeRate: number, playerInside: boolean, selectedTargetInside: boolean) {
        const hideRoof = playerInside || selectedTargetInside
        const target = hideRoof ? HIDDEN_ROOF_VISIBILITY : this.shouldOcclusionFade ? FADED_ALPHA : 1
        if (this.roofVisibility !== target) {
            const step = ((1 - HIDDEN_ROOF_VISIBILITY) / FADE_DURATION) * timeRate
            this.roofVisibility = this.roofVisibility < target
                ? Math.min(this.roofVisibility + step, target)
                : Math.max(this.roofVisibility - step, target)
            this.roofMesh.visibility = this.roofVisibility
        }
        this.setVisible(this.visible)
        return this.roofInBatch !== this.isRoofBatched()
    }

    dispose() {
        Lights.unregisterSharedLightMesh(this.roofMesh)
        Lights.removeShadowCaster(this.roofMesh, true, true)
        this.roofMesh.dispose()
    }

    private getHighSide() {
        const side = this.data.shedHighSide
        return side === '-X' || side === '+X' || side === '-Z' ? side : '+Z'
    }

    private hasShedSideFill(side: BuildingFacing) {
        return this.data.shedSideFills?.[side] === 'CAMP_FENCE'
    }

    private isHighSide(x: number, z: number) {
        const side = this.getHighSide()
        return (side === '-X' && x < 0) || (side === '+X' && x > this.getWidth() - 1)
            || (side === '-Z' && z < 0) || (side === '+Z' && z > this.getDepth() - 1)
    }

    private getRoofPitch() {
        const angle = Math.atan(this.getRoofRise() / this.getDepth())
        return this.getHighSide() === '+Z' ? -angle : this.getHighSide() === '-Z' ? angle : 0
    }

    private getRoofRoll() {
        const angle = Math.atan(this.getRoofRise() / this.getWidth())
        return this.getHighSide() === '+X' ? angle : this.getHighSide() === '-X' ? -angle : 0
    }

    private getRoofY(x: number, z: number) {
        const side = this.getHighSide()
        const progress = side === '+X' ? (x + 0.5) / this.getWidth()
            : side === '-X' ? (this.getWidth() - 0.5 - x) / this.getWidth()
                : side === '+Z' ? (z + 0.5) / this.getDepth()
                    : (this.getDepth() - 0.5 - z) / this.getDepth()
        return SHED_POST_HEIGHT + progress * this.getRoofRise() + SHED_ROOF_THICKNESS / 2
    }

    getSunShadowHeight() {
        return SHED_POST_HEIGHT + this.getRoofRise() + SHED_ROOF_THICKNESS
    }

    private getRoofRise() {
        const side = this.getHighSide()
        return SHED_ROOF_RISE_PER_TILE * (side === '-X' || side === '+X' ? this.getWidth() : this.getDepth())
    }
}

type MausoleumPartGroup = 'body' | 'front' | 'occlusion' | 'frontOcclusion' | 'roof'

class MausoleumView {
    readonly facing: BuildingFacing
    readonly frontWallsMesh: Mesh
    readonly occlusionWallsMesh: Mesh
    readonly roofMesh: Mesh
    readonly gateRoot: TransformNode
    readonly gateHinges: [TransformNode, TransformNode]
    readonly gateMeshes: [Mesh, Mesh]
    readonly blockParts: Array<BuildingBlockPart & {group: MausoleumPartGroup}> = []
    roofVisibility = 1
    wallVisibility = 1
    occlusionWallVisibility = 1
    shouldOcclusionFade = false
    visible = false
    roofInBatch = true
    frontWallsInBatch = true
    occlusionWallsInBatch = true
    doorProgress: number
    playCloseSoundWhenClosed = false
    private previewYOffset = 0

    constructor(readonly data: BuildingData, parent: TransformNode, fadeMaterial: PBRMaterial, readonly floor: BuildingFloor, render: boolean) {
        this.facing = data.facing === '+X' || data.facing === '-X' || data.facing === '-Z' ? data.facing : '+Z'
        const scene = parent.getScene()
        const frontParts: Mesh[] = []
        const frontUvData: number[] = []
        const occlusionParts: Mesh[] = []
        const occlusionUvData: number[] = []
        const roofParts: Mesh[] = []
        const roofUvData: number[] = []
        const stone = MaterialEnum1.ROCK1.uv
        const darkStone = MaterialEnum1.BRICK_DARK_GRAY.uv
        const steel = MaterialEnum1.STEEL_1.uv
        const worldMinusZSide: BuildingFacing = this.facing === '+X' ? '+X'
            : this.facing === '-Z' ? '+Z'
                : this.facing === '-X' ? '-X' : '-Z'
        const worldPlusZSide: BuildingFacing = this.facing === '+X' ? '-X'
            : this.facing === '-Z' ? '-Z'
                : this.facing === '-X' ? '+X' : '+Z'
        const worldPlusXSide: BuildingFacing = this.facing === '+X' ? '+Z'
            : this.facing === '-Z' ? '-X'
                : this.facing === '-X' ? '-Z' : '+X'
        const fadesInside = (side: BuildingFacing) => side === '+Z' || side === worldMinusZSide
        const fadesWhenOccluding = (side: BuildingFacing) => side === worldPlusZSide || side === worldPlusXSide
        const wallGroup = (sides: BuildingFacing[]): MausoleumPartGroup => {
            const front = sides.some(fadesInside)
            const occlusion = sides.some(fadesWhenOccluding)
            return front && occlusion ? 'frontOcclusion' : front ? 'front' : occlusion ? 'occlusion' : 'body'
        }
        const addBlock = (
            width: number,
            height: number,
            depth: number,
            x: number,
            y: number,
            z: number,
            material: Vector2,
            group: MausoleumPartGroup = 'body',
            roll = 0,
        ) => {
            const rotation = Matrix.RotationYawPitchRoll(0, 0, roll)
            this.blockParts.push({
                matrix: Matrix.Scaling(width, height, depth)
                    .multiply(rotation)
                    .multiply(Matrix.Translation(x, y + 0.5, z)),
                material,
                group,
            })
            const addFadePart = (name: string, parts: Mesh[], uvData: number[]) => {
                const block = MeshBuilder.CreateBox(name, {width, height, depth, wrap: true}, scene)
                block.position.set(x, y, z)
                block.rotationQuaternion = Quaternion.FromRotationMatrix(rotation)
                for (let i = 0; i < block.getTotalVertices(); i++) uvData.push(material.x, material.y)
                parts.push(block)
            }
            if (group === 'front' || group === 'frontOcclusion') {
                addFadePart('mausoleum_front_block', frontParts, frontUvData)
            }
            if (group === 'occlusion' || group === 'frontOcclusion') {
                addFadePart('mausoleum_occlusion_block', occlusionParts, occlusionUvData)
            }
            if (group === 'roof') addFadePart('mausoleum_roof_block', roofParts, roofUvData)
        }

        this.gateRoot = new TransformNode(`mausoleum_${data.id}_gate_root`, scene)
        this.gateRoot.parent = parent
        const createGateLeaf = (side: 'left' | 'right') => {
            const hinge = new TransformNode(`mausoleum_${data.id}_gate_${side}_hinge`, scene)
            hinge.parent = this.gateRoot
            const direction = side === 'left' ? 1 : -1
            const leafWidth = MAUSOLEUM_GATE_WIDTH / 2
            hinge.position.set(MAUSOLEUM_ENTRANCE_CENTER_X - direction * leafWidth, 0, 3.5)
            const parts: Mesh[] = []
            const uvData: number[] = []
            const addGateBar = (width: number, height: number, x: number, y: number) => {
                const bar = MeshBuilder.CreateBox('mausoleum_gate_bar', {
                    width,
                    height,
                    depth: MAUSOLEUM_GATE_DEPTH,
                    wrap: true,
                }, scene)
                bar.position.set(x, y, 0)
                for (let i = 0; i < bar.getTotalVertices(); i++) uvData.push(steel.x, steel.y)
                parts.push(bar)
            }
            for (let rod = 0; rod <= 3; rod++) {
                addGateBar(
                    MAUSOLEUM_GATE_BAR_SIZE,
                    MAUSOLEUM_GATE_HEIGHT,
                    direction * leafWidth * rod / 3,
                    FLOOR_HEIGHT + MAUSOLEUM_GATE_HEIGHT / 2,
                )
            }
            for (const heightRatio of [0.03, 0.5, 0.97]) {
                addGateBar(
                    leafWidth,
                    MAUSOLEUM_GATE_BAR_SIZE,
                    direction * leafWidth / 2,
                    FLOOR_HEIGHT + MAUSOLEUM_GATE_HEIGHT * heightRatio,
                )
            }
            const {mesh} = createBuildingBoxSurface(parts, uvData, `mausoleum_${data.id}_gate_${side}`)
            mesh.parent = hinge
            mesh.material = fadeMaterial
            mesh.isPickable = false
            mesh.setEnabled(false)
            if (render) {
                Lights.registerSharedLightMesh(mesh)
                addBuildingShadowCaster(mesh)
            }
            return {hinge, mesh}
        }
        const leftGate = createGateLeaf('left')
        const rightGate = createGateLeaf('right')
        this.gateHinges = [leftGate.hinge, rightGate.hinge]
        this.gateMeshes = [leftGate.mesh, rightGate.mesh]
        this.doorProgress = data.doorOpen === true ? 1 : 0
        this.applyGateRotation()

        addBlock(1.55, 0.1, 0.62, MAUSOLEUM_ENTRANCE_CENTER_X, 0.05, 3.72, stone, wallGroup(['+Z']))

        const courseHeight = 0.4
        const masonryBlockHeight = courseHeight + 0.01
        const masonryBlockLength = 1.01
        const courses = Math.round(MAUSOLEUM_WALL_HEIGHT / courseHeight)
        for (let course = 0; course < courses; course++) {
            const y = FLOOR_HEIGHT + courseHeight / 2 + course * courseHeight
            const stagger = course % 2 === 0 ? 0 : 0.04
            for (let offset = 0; offset < MAUSOLEUM_SIZE; offset++) {
                addBlock(
                    masonryBlockLength, masonryBlockHeight, MAUSOLEUM_WALL_THICKNESS,
                    offset + stagger, y, -0.5, stone, wallGroup(['-Z']),
                )
                addBlock(
                    MAUSOLEUM_WALL_THICKNESS, masonryBlockHeight, masonryBlockLength,
                    -0.5, y, offset + stagger, stone, wallGroup(['-X']),
                )
                addBlock(
                    MAUSOLEUM_WALL_THICKNESS, masonryBlockHeight, masonryBlockLength,
                    3.5, y, offset - stagger, stone, wallGroup(['+X']),
                )
            }
            if (course < courses - 1) {
                addBlock(1.21, masonryBlockHeight, MAUSOLEUM_WALL_THICKNESS, 0.1, y, 3.5, stone, wallGroup(['+Z']))
                addBlock(1.21, masonryBlockHeight, MAUSOLEUM_WALL_THICKNESS, 2.9, y, 3.5, stone, wallGroup(['+Z']))
            } else {
                for (let offset = 0; offset < MAUSOLEUM_SIZE; offset++) {
                    addBlock(masonryBlockLength, masonryBlockHeight, MAUSOLEUM_WALL_THICKNESS, offset - stagger, y, 3.5, stone, wallGroup(['+Z']))
                }
            }
        }

        const addPillar = (x: number, z: number, sides: BuildingFacing[]) => {
            const group = wallGroup(sides)
            addBlock(0.72, 0.18, 0.72, x, FLOOR_HEIGHT + 0.09, z, darkStone, group)
            for (let course = 0; course < 4; course++) {
                addBlock(
                    MAUSOLEUM_PILLAR_SIZE,
                    0.46,
                    MAUSOLEUM_PILLAR_SIZE,
                    x,
                    FLOOR_HEIGHT + 0.18 + 0.23 + course * 0.46,
                    z,
                    course % 2 === 0 ? stone : darkStone,
                    group,
                )
            }
            addBlock(0.7, 0.2, 0.7, x, FLOOR_HEIGHT + 2.02, z, darkStone, group)
        }
        addPillar(-0.5, -0.5, ['-X', '-Z'])
        addPillar(3.5, -0.5, ['+X', '-Z'])
        addPillar(-0.5, 3.5, ['-X', '+Z'])
        addPillar(3.5, 3.5, ['+X', '+Z'])

        // Seven long stone chords form a readable barrel vault without a bespoke model.
        const vault = [
            {x: -0.08, y: 2.18, roll: Math.PI * 0.31},
            {x: 0.45, y: 2.51, roll: Math.PI * 0.21},
            {x: 1, y: 2.72, roll: Math.PI * 0.105},
            {x: 1.5, y: 2.8, roll: 0},
            {x: 2, y: 2.72, roll: -Math.PI * 0.105},
            {x: 2.55, y: 2.51, roll: -Math.PI * 0.21},
            {x: 3.08, y: 2.18, roll: -Math.PI * 0.31},
        ]
        vault.forEach((part, index) => {
            addBlock(0.76, 0.24, 4.62, part.x, part.y, 1.5, stone, 'roof', part.roll)
            if (index > 0 && index < vault.length - 1) {
                for (const z of [-0.47, 0.85, 2.15, 3.47]) {
                    addBlock(0.97, 0.1, 0.16, part.x, part.y + 0.15, z, darkStone, 'roof', part.roll)
                }
            }
        })

        this.frontWallsMesh = createBuildingBoxSurface(frontParts, frontUvData, `mausoleum_${data.id}_front`).mesh
        this.frontWallsMesh.parent = parent
        this.frontWallsMesh.material = fadeMaterial
        this.occlusionWallsMesh = createBuildingBoxSurface(occlusionParts, occlusionUvData, `mausoleum_${data.id}_occlusion_walls`).mesh
        this.occlusionWallsMesh.parent = parent
        this.occlusionWallsMesh.material = fadeMaterial
        this.roofMesh = createBuildingBoxSurface(roofParts, roofUvData, `mausoleum_${data.id}_roof`).mesh
        this.roofMesh.parent = parent
        this.roofMesh.material = fadeMaterial
        for (const mesh of [this.frontWallsMesh, this.occlusionWallsMesh, this.roofMesh]) {
            mesh.isPickable = false
            mesh.setEnabled(false)
            if (render) {
                Lights.registerSharedLightMesh(mesh)
                addBuildingShadowCaster(mesh)
            }
        }
        this.applyXZTransform()
        this.recountYPosition()
    }

    getWidth() { return MAUSOLEUM_SIZE }
    getDepth() { return MAUSOLEUM_SIZE }

    localTileToWorld(localX: number, localZ: number) {
        if (this.facing === '+X') return {x: this.data.x + localZ, z: this.data.z + MAUSOLEUM_SIZE - 1 - localX}
        if (this.facing === '-Z') return {x: this.data.x + MAUSOLEUM_SIZE - 1 - localX, z: this.data.z + MAUSOLEUM_SIZE - 1 - localZ}
        if (this.facing === '-X') return {x: this.data.x + MAUSOLEUM_SIZE - 1 - localZ, z: this.data.z + localX}
        return {x: this.data.x + localX, z: this.data.z + localZ}
    }

    private worldPointToLocal(worldX: number, worldZ: number) {
        const dx = worldX - this.data.x
        const dz = worldZ - this.data.z
        if (this.facing === '+X') return {x: MAUSOLEUM_SIZE - 1 - dz, z: dx}
        if (this.facing === '-Z') return {x: MAUSOLEUM_SIZE - 1 - dx, z: MAUSOLEUM_SIZE - 1 - dz}
        if (this.facing === '-X') return {x: dz, z: MAUSOLEUM_SIZE - 1 - dx}
        return {x: dx, z: dz}
    }

    private applyXZTransform() {
        const rotation = this.facing === '+X' ? Math.PI / 2
            : this.facing === '-Z' ? Math.PI
                : this.facing === '-X' ? -Math.PI / 2 : 0
        const x = this.data.x + (this.facing === '-Z' || this.facing === '-X' ? MAUSOLEUM_SIZE - 1 : 0)
        const z = this.data.z + (this.facing === '+X' || this.facing === '-Z' ? MAUSOLEUM_SIZE - 1 : 0)
        for (const mesh of [this.frontWallsMesh, this.occlusionWallsMesh, this.roofMesh]) {
            mesh.position.x = x
            mesh.position.z = z
            mesh.rotation.y = rotation
        }
        this.gateRoot.position.x = x
        this.gateRoot.position.z = z
        this.gateRoot.rotation.y = rotation
    }

    getOccupiedTiles() {
        const tiles: {x: number, z: number}[] = []
        for (let x = 0; x < MAUSOLEUM_SIZE; x++) {
            for (let z = 0; z < MAUSOLEUM_SIZE; z++) tiles.push(this.localTileToWorld(x, z))
        }
        return tiles
    }

    getFloorTiles() { return this.getOccupiedTiles() }
    get floorTransform() { return this.roofMesh }
    hasFloor() { return true }
    affectsInteriorLighting() { return true }

    getCollisionIndexTiles() {
        const tiles = this.getOccupiedTiles().filter((tile) => {
            const local = this.worldPointToLocal(tile.x, tile.z)
            return local.x === 0 || local.x === MAUSOLEUM_SIZE - 1
                || local.z === 0 || local.z === MAUSOLEUM_SIZE - 1
        })
        for (let offset = -1; offset <= MAUSOLEUM_SIZE; offset++) {
            tiles.push({x: this.data.x + offset, z: this.data.z - 1})
            tiles.push({x: this.data.x + offset, z: this.data.z + MAUSOLEUM_SIZE})
            if (offset >= 0 && offset < MAUSOLEUM_SIZE) {
                tiles.push({x: this.data.x - 1, z: this.data.z + offset})
                tiles.push({x: this.data.x + MAUSOLEUM_SIZE, z: this.data.z + offset})
            }
        }
        return tiles
    }

    isVisible() {
        return this.getOccupiedTiles().some((tile) => ViewportManager.isPointInVisibleMatrix(tile.x, tile.z, 1, this.roofMesh.position.y))
    }

    recountYPosition() {
        const block = WorldDataManager.getBlockMap()[this.data.x]?.[this.data.z]
        const y = (block?.totalHeight ?? 0) + this.previewYOffset
        this.frontWallsMesh.position.y = y
        this.occlusionWallsMesh.position.y = y
        this.roofMesh.position.y = y
        this.gateRoot.position.y = y
    }

    setPreviewYOffset(offset: number) {
        if (this.previewYOffset === offset) return false
        this.previewYOffset = offset
        this.recountYPosition()
        return true
    }

    isPointInCollision(x: number, z: number, size: number) {
        const local = this.worldPointToLocal(x, z)
        const half = size / 2
        const intersects = (minX: number, maxX: number, minZ: number, maxZ: number) => {
            return local.x - half < maxX && local.x + half > minX
                && local.z - half < maxZ && local.z + half > minZ
        }
        const min = -0.5
        const max = MAUSOLEUM_SIZE - 0.5
        const halfPillar = MAUSOLEUM_PILLAR_SIZE / 2
        const halfWall = MAUSOLEUM_WALL_THICKNESS / 2
        const doorMinX = MAUSOLEUM_ENTRANCE_CENTER_X - MAUSOLEUM_ENTRANCE_COLLISION_WIDTH / 2
        const doorMaxX = MAUSOLEUM_ENTRANCE_CENTER_X + MAUSOLEUM_ENTRANCE_COLLISION_WIDTH / 2
        const hitsPillar = [min, max].some((pillarX) => [min, max].some((pillarZ) => {
            return intersects(pillarX - halfPillar, pillarX + halfPillar, pillarZ - halfPillar, pillarZ + halfPillar)
        }))
        return hitsPillar
            || intersects(min + halfPillar, max - halfPillar, min - halfWall, min + halfWall)
            || (!this.data.doorOpen && intersects(min + halfPillar, max - halfPillar, max - halfWall, max + halfWall))
            || (this.data.doorOpen && intersects(min + halfPillar, doorMinX, max - halfWall, max + halfWall))
            || (this.data.doorOpen && intersects(doorMaxX, max - halfPillar, max - halfWall, max + halfWall))
            || intersects(min - halfWall, min + halfWall, min + halfPillar, max - halfPillar)
            || intersects(max - halfWall, max + halfWall, min + halfPillar, max - halfPillar)
    }

    containsInteriorPoint(x: number, z: number) {
        const local = this.worldPointToLocal(x, z)
        return local.x > -0.35 && local.x < 3.35 && local.z > -0.35 && local.z < 3.65
    }

    getDoorPosition() { return this.localTileToWorld(MAUSOLEUM_ENTRANCE_CENTER_X, MAUSOLEUM_SIZE - 0.5) }
    getCollisionCenter() { return this.localTileToWorld(1.5, 1.5) }

    setDoorOpen(open: boolean) {
        if (this.data.doorOpen === open) return
        this.data.doorOpen = open
        if (open) {
            this.playCloseSoundWhenClosed = false
            AudioManager.playDoorOpenSound(this.getDoorSoundPosition())
        } else {
            this.playCloseSoundWhenClosed = true
        }
    }

    updateDoorAnimation(timeRate: number) {
        const target = this.data.doorOpen ? 1 : 0
        if (this.doorProgress !== target) {
            const step = timeRate / DOOR_ANIMATION_DURATION
            this.doorProgress = this.doorProgress < target
                ? Math.min(this.doorProgress + step, target)
                : Math.max(this.doorProgress - step, target)
            this.applyGateRotation()
        }
        if (target === 0 && this.doorProgress === 0 && this.playCloseSoundWhenClosed) {
            this.playCloseSoundWhenClosed = false
            AudioManager.playDoorCloseSound(this.getDoorSoundPosition())
        }
        return false
    }

    private applyGateRotation() {
        this.gateHinges[0].rotation.y = this.doorProgress * -Math.PI / 2
        this.gateHinges[1].rotation.y = this.doorProgress * Math.PI / 2
    }

    private getDoorSoundPosition() {
        const door = this.getDoorPosition()
        return new Vector3(door.x, this.gateRoot.position.y + FLOOR_HEIGHT + MAUSOLEUM_GATE_HEIGHT / 2, door.z)
    }

    intersectsOcclusionSegment(origin: Vector3, direction: Vector3, maxDistance: number) {
        const groundY = this.roofMesh.position.y
        return segmentIntersectsAabb(
            origin,
            direction,
            maxDistance,
            new Vector3(this.data.x - 0.75, groundY, this.data.z - 0.75),
            new Vector3(this.data.x + 3.75, groundY + MAUSOLEUM_SHADOW_HEIGHT, this.data.z + 3.75),
        )
    }

    setVisible(visible: boolean) {
        this.visible = visible
        this.frontWallsMesh.setEnabled(visible && !this.isFrontWallsBatched())
        this.occlusionWallsMesh.setEnabled(visible && !this.isOcclusionWallsBatched())
        this.roofMesh.setEnabled(visible && !this.isRoofBatched())
        this.gateMeshes.forEach((mesh) => mesh.setEnabled(visible))
    }

    private isRoofBatched() { return this.roofVisibility === 1 && !this.shouldOcclusionFade }
    private isFrontWallsBatched() { return this.wallVisibility === 1 }
    private isOcclusionWallsBatched() { return this.occlusionWallVisibility === 1 }

    appendBatchedBlocks(matrices: Matrix[], uvData: Vector2[]) {
        if (!this.visible) return
        this.roofInBatch = this.isRoofBatched()
        this.frontWallsInBatch = this.isFrontWallsBatched()
        this.occlusionWallsInBatch = this.isOcclusionWallsBatched()
        const world = Matrix.RotationY(this.roofMesh.rotation.y)
            .multiply(Matrix.Translation(this.roofMesh.position.x, this.roofMesh.position.y, this.roofMesh.position.z))
        this.blockParts.forEach((part) => {
            if (part.group === 'roof' && !this.roofInBatch) return
            if (part.group === 'front' && !this.frontWallsInBatch) return
            if (part.group === 'occlusion' && !this.occlusionWallsInBatch) return
            if (part.group === 'frontOcclusion'
                && (!this.frontWallsInBatch || !this.occlusionWallsInBatch)) return
            matrices.push(part.matrix.multiply(world))
            uvData.push(part.material)
        })
    }

    updateFade(timeRate: number, playerInside: boolean, selectedTargetInside: boolean) {
        const roofTarget = playerInside || selectedTargetInside
            ? HIDDEN_ROOF_VISIBILITY : this.shouldOcclusionFade ? FADED_ALPHA : 1
        const wallTarget = playerInside ? FADED_ALPHA : 1
        const occlusionWallTarget = !playerInside && this.shouldOcclusionFade ? FADED_ALPHA : 1
        const step = ((1 - HIDDEN_ROOF_VISIBILITY) / FADE_DURATION) * timeRate
        if (this.roofVisibility !== roofTarget) {
            this.roofVisibility = this.roofVisibility < roofTarget
                ? Math.min(this.roofVisibility + step, roofTarget)
                : Math.max(this.roofVisibility - step, roofTarget)
            this.roofMesh.visibility = this.roofVisibility
        }
        if (this.wallVisibility !== wallTarget) {
            this.wallVisibility = this.wallVisibility < wallTarget
                ? Math.min(this.wallVisibility + step, wallTarget)
                : Math.max(this.wallVisibility - step, wallTarget)
            this.frontWallsMesh.visibility = this.wallVisibility
            this.gateMeshes.forEach((mesh) => mesh.visibility = this.wallVisibility)
        }
        if (this.occlusionWallVisibility !== occlusionWallTarget) {
            this.occlusionWallVisibility = this.occlusionWallVisibility < occlusionWallTarget
                ? Math.min(this.occlusionWallVisibility + step, occlusionWallTarget)
                : Math.max(this.occlusionWallVisibility - step, occlusionWallTarget)
            this.occlusionWallsMesh.visibility = this.occlusionWallVisibility
        }
        this.setVisible(this.visible)
        return this.roofInBatch !== this.isRoofBatched()
            || this.frontWallsInBatch !== this.isFrontWallsBatched()
            || this.occlusionWallsInBatch !== this.isOcclusionWallsBatched()
    }

    dispose() {
        for (const mesh of [this.frontWallsMesh, this.occlusionWallsMesh, this.roofMesh]) {
            Lights.unregisterSharedLightMesh(mesh)
            Lights.removeShadowCaster(mesh, true, true)
            mesh.dispose()
        }
        for (const mesh of this.gateMeshes) {
            Lights.unregisterSharedLightMesh(mesh)
            Lights.removeShadowCaster(mesh, true, true)
            mesh.dispose()
        }
        this.gateHinges.forEach((hinge) => hinge.dispose())
        this.gateRoot.dispose()
    }
}

type RenderedBuilding = HumanHouseView | CabinView | ShedView | MausoleumView

const MAX_CACHED_BUILDINGS = 16
const buildingGeometryKey = (data: BuildingData) => JSON.stringify([
    data.tp, data.x, data.z, data.facing, data.width, data.depth, data.shedHighSide,
    data.shedSideFills?.['+X'], data.shedSideFills?.['-X'],
    data.shedSideFills?.['+Z'], data.shedSideFills?.['-Z'],
])

export const BuildingManager = {
    buildings: new Map<number, RenderedBuilding>(),
    cachedBuildings: new Map<number, RenderedBuilding>(),
    floorTiles: new Map<string, RenderedBuilding>(),
    floorTilesRevision: 0,
    collisionTiles: new Map<string, Set<RenderedBuilding>>(),
    humanHouses: null as HumanHouseBatch | null,
    humanHouseFloor: null as BuildingFloor | null,
    houseVisibility: null as ReturnType<typeof getHouseVisibility> | null,
    houseRevealCenter: Vector3.Zero(),
    houseRevealProjection: Vector3.Zero(),
    cabinPrefabs: null as BuildingPrefabs | null,
    mausoleumFloor: null as BuildingFloor | null,
    opaqueBatchMesh: null as Mesh | null,
    gableSunShadows: null as SunShadowProxyBatch | null,
    groundContact: null as BuildingGroundContact | null,
    groundContactRevision: 0,
    groundContactTerrain: null as {world: WorldData, revision: number, snowMask: ReadonlySet<number>, outdoor: boolean, indoor: boolean} | null,
    glassBatchMesh: null as Mesh | null,
    floorBatch: null as OutdoorInstanceBatch | null,
    detailedFloor: true,
    floorViews: new Map<GabledBuildingView | MausoleumView, {world?: WorldData, revision?: number, height: number, instances: OutdoorInstance[]}>(),
    fadeMaterial: null as PBRMaterial | null,
    parent: null as TransformNode | null,
    occlusionCheckIntervalFrames: 10,
    occlusionCheckFrame: 0,
    selectionPreviewBuilding: null as RenderedBuilding | null,
    selectionPreviewStartTime: 0,
    renderLegacyBuildings: false,

    initialize(scene: Scene, parent: TransformNode, renderLegacyBuildings = false) {
        this.renderLegacyBuildings = renderLegacyBuildings
        this.cachedBuildings.clear()
        this.groundContactTerrain = null
        this.floorViews.clear()
        this.floorBatch = null
        this.detailedFloor = !Settings.isDetalLevelLow()
        this.parent = parent
        this.humanHouses = null
        this.houseVisibility = getHouseVisibility(scene)
        this.houseVisibility.reset()
        this.gableSunShadows = renderLegacyBuildings && StaticSunShadowBoxes.batch?.scene === scene ? createSunShadowGable(scene, parent) : null
        const gableSunShadows = this.gableSunShadows
        scene.onDisposeObservable.addOnce(() => {
            if (this.gableSunShadows === gableSunShadows) this.gableSunShadows = null
        })
        // Offset building occlusion from entity and tree visibility passes.
        this.occlusionCheckFrame = 5
        Lights.enableTransparentShadowCasters()
        const fadeMaterial = Materials.createBlockMat1(scene)
        configureBuildingRoofSnow(fadeMaterial)
        fadeMaterial.name = 'building_faded_material'
        fadeMaterial.alpha = 1
        fadeMaterial.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND
        this.fadeMaterial = fadeMaterial
        this.humanHouseFloor = createBuildingFloor(HUMAN_HOUSE_WIDTH, HOUSE_DEPTH, WALL_THICKNESS, PILLAR_SIZE, this.detailedFloor, true)
        this.cabinPrefabs = this.createCabinPrefab(scene)
        this.mausoleumFloor = createBuildingFloor(MAUSOLEUM_SIZE, MAUSOLEUM_SIZE, MAUSOLEUM_WALL_THICKNESS,
            MAUSOLEUM_PILLAR_SIZE, this.detailedFloor)
        this.opaqueBatchMesh = this.glassBatchMesh = this.groundContact = null
        if (!renderLegacyBuildings) return
        this.opaqueBatchMesh = MeshBuilder.CreateBox('buildingOpaqueBlockBatch', {width: 1, height: 1, depth: 1, wrap: true}, scene)
        this.opaqueBatchMesh.parent = parent
        this.opaqueBatchMesh.position.y = -0.5
        this.groundContact = new BuildingGroundContact(scene)
        this.opaqueBatchMesh.material = this.groundContact.material
        this.opaqueBatchMesh.isPickable = false
        this.opaqueBatchMesh.alwaysSelectAsActiveMesh = true
        this.opaqueBatchMesh.doNotSyncBoundingInfo = true
        this.opaqueBatchMesh.receiveShadows = true
        this.opaqueBatchMesh.setEnabled(false)
        Lights.registerSharedLightMesh(this.opaqueBatchMesh)
        addBuildingShadowCaster(this.opaqueBatchMesh)
        this.glassBatchMesh = MeshBuilder.CreatePlane('buildingGlassBatch', {width: 1, height: 1}, scene)
        this.glassBatchMesh.parent = parent
        this.glassBatchMesh.material = Materials.blockMatTrans!
        this.glassBatchMesh.isPickable = false
        this.glassBatchMesh.alwaysSelectAsActiveMesh = true
        this.glassBatchMesh.doNotSyncBoundingInfo = true
        this.glassBatchMesh.setEnabled(false)
        Lights.registerSharedLightMesh(this.glassBatchMesh)
    },

    async warmUpFadeShader() {
        if (!this.renderLegacyBuildings) return
        const source = this.cabinPrefabs?.roof
        if (source == null || this.parent == null || this.fadeMaterial == null) {
            return
        }

        const mesh = source.clone('building_faded_shader_warmup', this.parent)
        if (mesh == null) {
            return
        }
        mesh.material = this.fadeMaterial
        mesh.visibility = FADED_ALPHA
        mesh.isPickable = false
        mesh.setEnabled(false)
        Lights.registerSharedLightMesh(mesh)
        addBuildingShadowCaster(mesh)
        try {
            await this.fadeMaterial.forceCompilationAsync(mesh)
        } finally {
            Lights.unregisterSharedLightMesh(mesh)
            Lights.removeShadowCaster(mesh, true, true)
            mesh.dispose(false, false)
        }
    },

    consumeBuildings(data: BuildingData[]) {
        data.forEach((building) => this.addBuilding(building))
    },

    addBuilding(data: BuildingData) {
        if ((data.tp !== HUMAN_HOUSE_TYPE && data.tp !== SHED_TYPE && data.tp !== STONE_MAUSOLEUM_TYPE && data.tp !== CABIN_TYPE)
            || this.buildings.has(data.id) || !this.cabinPrefabs || !this.parent || !this.fadeMaterial) {
            return
        }
        let building = this.cachedBuildings.get(data.id)
        if (building) {
            this.cachedBuildings.delete(data.id)
            if (buildingGeometryKey(building.data) !== buildingGeometryKey(data)) {
                building.dispose()
                building = undefined
            } else {
                Object.assign(building.data, data)
                building.data.doorOpen = data.doorOpen === true
                if (!(building instanceof HumanHouseView)) building.shouldOcclusionFade = false
                building.setPreviewYOffset(0)
                building.recountYPosition()
                // Snap to the server's current door/fade state without playing
                // sounds for changes that happened while the chunk was absent.
                if (building instanceof GabledBuildingView || building instanceof MausoleumView) {
                    building.playCloseSoundWhenClosed = false
                }
                building.updateDoorAnimation(1)
                if (!(building instanceof HumanHouseView)) building.updateFade(1, false, false)
            }
        }
        if (!building && data.tp === HUMAN_HOUSE_TYPE) {
            if (!this.humanHouses) {
                this.humanHouses = new HumanHouseBatch(this.parent.getScene(), this.parent)
                for (const {mesh} of [this.humanHouses.timber, this.humanHouses.glass, this.humanHouses.stone.prefab!]) {
                    Lights.registerSharedLightMesh(mesh)
                }
            }
            building = new HumanHouseView(data, this.humanHouseFloor!, this.humanHouses)
        }
        building ??= data.tp === SHED_TYPE ? new ShedView(data, this.parent, this.fadeMaterial, this.renderLegacyBuildings)
            : data.tp === STONE_MAUSOLEUM_TYPE ? new MausoleumView(data, this.parent, this.fadeMaterial, this.mausoleumFloor!, this.renderLegacyBuildings)
                : new CabinView(data, this.cabinPrefabs, this.parent, this.fadeMaterial, this.renderLegacyBuildings)
        this.buildings.set(data.id, building)
        const floorTiles = building.getFloorTiles()
        if (floorTiles.length > 0) {
            this.groundContactRevision++
            this.floorTilesRevision++
        }
        floorTiles.forEach((tile) => this.floorTiles.set(`${tile.x};${tile.z}`, building))
        building.getCollisionIndexTiles().forEach((tile) => {
            const key = `${tile.x};${tile.z}`
            if (!this.collisionTiles.has(key)) this.collisionTiles.set(key, new Set())
            this.collisionTiles.get(key)!.add(building)
        })
    },

    removeBuildings(data: BuildingData[]) {
        // Only chunk eviction retains geometry. Explicit building deletion
        // must still dispose it immediately, including an inactive cached view.
        data.forEach((building) => this.removeBuilding(building.id, true))
    },

    removeBuilding(id: number, retainGeometry = false) {
        const cached = this.cachedBuildings.get(id)
        if (cached && !retainGeometry) {
            cached.dispose()
            this.cachedBuildings.delete(id)
        }
        const building = this.buildings.get(id)
        if (!building) return
        if (this.selectionPreviewBuilding === building) this.selectionPreviewBuilding = null
        building.getFloorTiles().forEach((tile) => {
            const key = `${tile.x};${tile.z}`
            if (this.floorTiles.get(key) === building) {
                this.floorTiles.delete(key)
                this.groundContactRevision++
                this.floorTilesRevision++
            }
        })
        building.getCollisionIndexTiles().forEach((tile) => {
            const key = `${tile.x};${tile.z}`
            this.collisionTiles.get(key)?.delete(building)
            if (this.collisionTiles.get(key)?.size === 0) this.collisionTiles.delete(key)
        })
        if (retainGeometry) {
            building.setVisible(false)
            this.cachedBuildings.set(id, building)
            if (this.cachedBuildings.size > MAX_CACHED_BUILDINGS) {
                const oldestId = this.cachedBuildings.keys().next().value!
                this.cachedBuildings.get(oldestId)!.dispose()
                this.cachedBuildings.delete(oldestId)
            }
        } else {
            building.dispose()
        }
        this.buildings.delete(id)
    },

    getBuildingOnTile(x: number, z: number): BuildingData | null {
        const building = Array.from(this.buildings.values()).find((candidate) => {
            return x >= candidate.data.x && x < candidate.data.x + candidate.getWidth()
                && z >= candidate.data.z && z < candidate.data.z + candidate.getDepth()
        })
        return building?.data ?? null
    },

    updateSelectionPreview(active: boolean, x: number, z: number, time: number) {
        const target = active
            ? Array.from(this.buildings.values()).find((candidate) => {
                return x >= candidate.data.x && x < candidate.data.x + candidate.getWidth()
                    && z >= candidate.data.z && z < candidate.data.z + candidate.getDepth()
            }) ?? null
            : null
        let changed = false
        if (target !== this.selectionPreviewBuilding) {
            changed = this.selectionPreviewBuilding?.setPreviewYOffset(0) === true || changed
            this.selectionPreviewBuilding = target
            this.selectionPreviewStartTime = time
        }
        if (target) {
            const elapsed = time - this.selectionPreviewStartTime
            const offset = ((Math.sin((elapsed * 0.008) - (Math.PI / 2)) + 1) * 0.5) * 0.175
            changed = target.setPreviewYOffset(offset) || changed
        }
        if (changed) {
            this.rebuildOpaqueBatch()
            this.refreshSunShadows()
        }
    },

    getFloorHeightAtTile(x: number, z: number) {
        return this.floorTiles.has(`${x};${z}`) ? FLOOR_HEIGHT : 0
    },

    hasFloorAtTile(x: number, z: number) {
        return this.floorTiles.has(`${x};${z}`)
    },

    getClosestDoorIdInDistance(position: Vector3, maxDistance: number) {
        let closestId: number | null = null
        let closestDistanceSquared = maxDistance * maxDistance
        this.buildings.forEach((building) => {
            const door = building.getDoorPosition()
            if (!door) return
            const dx = position.x - door.x
            const dz = position.z - door.z
            const distanceSquared = dx * dx + dz * dz
            if (distanceSquared <= closestDistanceSquared) {
                closestDistanceSquared = distanceSquared
                closestId = building.data.id
            }
        })
        return closestId
    },

    setDoorOpen(id: number, open: boolean) {
        this.buildings.get(id)?.setDoorOpen(open)
    },

    getPointInBuilding(x: number, z: number, size: number, coveredBlocks: {x: number, z: number}[]) {
        const candidates = new Set<RenderedBuilding>()
        coveredBlocks.forEach((tile) => {
            this.collisionTiles.get(`${tile.x};${tile.z}`)?.forEach((building) => candidates.add(building))
        })
        for (const building of candidates) {
            if (building.isPointInCollision(x, z, size)) {
                return building.getCollisionCenter()
            }
        }
        return null
    },

    recountYPositions() {
        this.buildings.forEach((building) => building.recountYPosition())
        this.rebuildOpaqueBatch()
        this.refreshSunShadows()
    },

    onFrame(timeRate: number, camera: Camera | null) {
        const playerX = MyPlayer.myChar?.pos.x ?? null
        const playerZ = MyPlayer.myChar?.pos.z ?? null
        const selectedTarget = TargetingManager.selectedTarget
        const selectedTargetX = selectedTarget != null && selectedTarget !== MyPlayer.myChar
            ? selectedTarget.pos.x
            : null
        const selectedTargetZ = selectedTarget != null && selectedTarget !== MyPlayer.myChar
            ? selectedTarget.pos.z
            : null
        if (this.renderLegacyBuildings && ++this.occlusionCheckFrame >= this.occlusionCheckIntervalFrames) {
            this.occlusionCheckFrame = 0
            this.updateOcclusion(camera)
        }
        let playerInsideBuilding = false
        let rebuildOpaqueBatch = false
        const house = this.houseVisibility
        house?.interior.set(-2, -2)
        this.buildings.forEach((building) => {
            const playerInside = playerX != null
                && playerZ != null
                && building.containsInteriorPoint(playerX, playerZ)
            const selectedTargetInside = selectedTargetX != null
                && selectedTargetZ != null
                && building.containsInteriorPoint(selectedTargetX, selectedTargetZ)
            playerInsideBuilding ||= playerInside && building.affectsInteriorLighting()
            if (building instanceof HumanHouseView) {
                building.updateDoorAnimation(timeRate)
                const slot = building.renderSlot
                if (house && camera && slot >= 0 && (playerInside || selectedTargetInside)) {
                    const walls = building.nearWalls(camera)
                    if (playerInside) {
                        house.interior.x = slot
                        house.nearWalls.x = walls
                    }
                    if (selectedTargetInside) {
                        house.interior.y = slot
                        house.nearWalls.y = walls
                    }
                }
            } else if (this.renderLegacyBuildings) {
                rebuildOpaqueBatch = building.updateDoorAnimation(timeRate) || rebuildOpaqueBatch
                rebuildOpaqueBatch = building.updateFade(timeRate, playerInside, selectedTargetInside) || rebuildOpaqueBatch
            }
        })
        if (house) {
            house.player.z = house.target.z = 0
            if (camera && this.humanHouses?.timber.mesh.thinInstanceCount && MyPlayer.myChar) {
                const {houseRevealCenter: center, houseRevealProjection: projection} = this
                center.copyFrom(MyPlayer.myModel?.node.getAbsolutePosition() ?? MyPlayer.myChar.pos)
                center.y += MyPlayer.myChar.getModelHeight() * 0.5
                projectScreenReveal(camera, center, house.interior.x >= 0 ? 1.66 : 1.12, house.player, projection)
                if (selectedTargetX != null && selectedTarget) {
                    center.copyFrom(selectedTarget.pos)
                    center.y += selectedTarget.getModelHeight() * 0.5
                    projectScreenReveal(camera, center, house.interior.y >= 0 ? 1.66 : 1.12, house.target, projection)
                }
            }
        }
        if (rebuildOpaqueBatch) this.rebuildOpaqueBatch()
        Lights.setInsideBuilding(playerInsideBuilding)
    },

    updateOcclusion(camera: Camera | null) {
        if (camera == null || MyPlayer.myModel == null) {
            for (const building of this.buildings.values()) {
                if (!(building instanceof HumanHouseView)) building.shouldOcclusionFade = false
            }
            return
        }

        const cameraPosition = camera.globalPosition
        const playerCenter = MyPlayer.myModel.node.getAbsolutePosition().clone()
        playerCenter.y += MyPlayer.myChar.getModelHeight() / 2
        const occlusionTargets = [playerCenter]
        const selectedTarget = TargetingManager.selectedTarget
        if (selectedTarget != null && selectedTarget !== MyPlayer.myChar) {
            occlusionTargets.push(new Vector3(
                selectedTarget.pos.x,
                selectedTarget.pos.y + (selectedTarget.getModelHeight() / 2),
                selectedTarget.pos.z,
            ))
        }
        const segments = occlusionTargets.map(target => {
            const direction = target.subtract(cameraPosition)
            const distance = direction.length()
            if (distance > 0) direction.scaleInPlace(1 / distance)
            return { direction, distance }
        }).filter(segment => segment.distance > 0)

        this.buildings.forEach((building) => {
            if (building instanceof HumanHouseView) return
            building.shouldOcclusionFade = building.isVisible()
                && segments.some(segment => building.intersectsOcclusionSegment(
                    cameraPosition,
                    segment.direction,
                    segment.distance,
                ))
        })
    },

    getBuildingFloorShadowFootprints(view: ContactShadowView): ContactShadowFootprint[] {
        const footprints: ContactShadowFootprint[] = []
        const map = WorldDataManager.getBlockMap()
        for (const building of this.buildings.values()) {
            if (building instanceof ShedView) continue
            if (!this.renderLegacyBuildings && !(building instanceof HumanHouseView)) continue
            const {x, z} = building.data
            const height = map[x]?.[z]?.height
            if (height === undefined || x > view.maxX || z > view.maxZ
                || x + building.getWidth() < view.minX || z + building.getDepth() < view.minZ) continue

            for (const footprint of building.floor.shadows) {
                const a = building.localTileToWorld(footprint.minX, footprint.minZ)
                const b = building.localTileToWorld(footprint.maxX, footprint.maxZ)
                footprints.push({minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
                    minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z), height, reach: footprint.reach})
            }
        }
        return footprints
    },

    renderBuildings() {
        const world = WorldDataManager.worldDataMap.get(MyPlayer.worldId)
        const outdoor = TerrainManager.usesOutdoorTerrain()
        const snowMask = WorldRenderer.snowCoverMask
        const previous = this.groundContactTerrain
        if (world && (previous?.world !== world || previous.revision !== world.renderRevision
            || previous.outdoor !== outdoor || previous.indoor !== Lights.indoor || !sameSnowMask(previous.snowMask, snowMask))) {
            this.groundContactRevision++
            this.groundContactTerrain = {world, revision: world.renderRevision, snowMask, outdoor, indoor: Lights.indoor}
        }
        this.humanHouses?.clear()
        this.buildings.forEach((building) => {
            building.setVisible((this.renderLegacyBuildings || building instanceof HumanHouseView) && building.isVisible())
            if (building instanceof ShedView && building.visible) building.refreshGroundContact(this.groundContactRevision, outdoor)
            if (building instanceof HumanHouseView && building.visible) building.appendBatchedHouse(world?.blockMap ?? [])
        })
        this.humanHouses?.flush()
        this.rebuildOpaqueBatch()
        this.refreshSunShadows()
    },

    refreshSunShadows() {
        const gables = this.gableSunShadows
        if (!gables) return
        const boxes = StaticSunShadowBoxes.buildings
        boxes.length = 0
        gables.clear()
        if (!Lights.indoor) {
            for (const building of this.buildings.values()) {
                if (!building.visible || building instanceof HumanHouseView) continue
                if (building instanceof CabinView) {
                    building.appendSunShadowProxies(gables)
                    continue
                }
                const shed = building instanceof ShedView
                const width = building.getWidth(), depth = building.getDepth()
                const height = shed ? building.getSunShadowHeight() : MAUSOLEUM_SHADOW_HEIGHT
                const overhang = shed ? SHED_ROOF_OVERHANG : 0.25
                const {x, z} = building.data
                boxes.push(Matrix.Scaling(width + 2 * overhang, height, depth + 2 * overhang)
                    .setTranslationFromFloats(x + (width - 1) / 2, building.roofMesh.position.y + height / 2, z + (depth - 1) / 2))
            }
        }
        StaticSunShadowBoxes.flush()
        gables.flush()
    },

    rebuildOpaqueBatch() {
        if (!this.opaqueBatchMesh || !this.glassBatchMesh || !this.groundContact) {
            this.updateFloorBatch()
            return
        }
        const matrices: Matrix[] = []
        const uvData: Vector2[] = []
        const glassMatrices: Matrix[] = []
        const glassUvData: Vector2[] = []
        const groundContact = this.groundContact
        groundContact.clear()
        this.buildings.forEach((building) => {
            if (building instanceof ShedView) building.appendBatchedBlocks(matrices, uvData, groundContact)
            else if (!(building instanceof HumanHouseView)) building.appendBatchedBlocks(matrices, uvData)
            if (building instanceof CabinView) building.appendBatchedGlass(glassMatrices, glassUvData)
        })
        updateWorldInstanceBuffers(this.opaqueBatchMesh, matrices, uvData)
        groundContact.upload(this.opaqueBatchMesh, matrices.length)
        updateWorldInstanceBuffers(this.glassBatchMesh, glassMatrices, glassUvData)
        this.opaqueBatchMesh.setEnabled(matrices.length > 0)
        this.glassBatchMesh.setEnabled(glassMatrices.length > 0)
        this.updateFloorBatch()
    },

    updateFloorBatch() {
        const world = WorldDataManager.worldDataMap.get(MyPlayer.worldId)
        const revision = this.detailedFloor ? world?.renderRevision : undefined
        for (const [building, view] of this.floorViews) {
            if (building.visible && this.buildings.get(building.data.id) === building
                && view.world === world && view.revision === revision && view.height === building.floorTransform.position.y) continue
            for (const instance of view.instances) instance.batch.remove(instance)
            this.floorViews.delete(building)
        }
        for (const building of this.buildings.values()) {
            if (building instanceof ShedView || !building.visible || this.floorViews.has(building)) continue
            if (!this.floorBatch && this.parent) {
                const scene = this.parent.getScene()
                let mesh: Mesh
                if (this.detailedFloor) {
                    const floor = createStonePathRenderer(scene, this.parent, true)
                    const terrainMarks = StepMarksRenderer.field
                    terrainMarks?.configure(floor.material)
                    TerrainManager.contactShadow?.configure(floor.material, !!terrainMarks)
                    mesh = floor.mesh
                } else {
                    mesh = createSimpleHouseFloorPavingMesh(scene, this.parent)
                }
                mesh.alwaysSelectAsActiveMesh = true
                Lights.registerSharedLightMesh(mesh)
                mesh.onDisposeObservable.addOnce(() => Lights.unregisterSharedLightMesh(mesh))
                this.floorBatch = new OutdoorInstanceBatch(mesh)
            }
            const batch = this.floorBatch
            if (!batch) continue
            const {position, rotation} = building.floorTransform
            const transform = Matrix.RotationY(rotation.y).multiply(Matrix.Translation(position.x, position.y, position.z))
            const uv = Vector2.Zero()
            const pavingData: number[] = []
            const attributes = this.detailedFloor
                ? [{kind: PAVING_INSTANCE_ATTRIBUTE, stride: 4, values: pavingData}] : building.floor.colors
            const instances = building.floor.paving.map(({stone, matrix}, index) => {
                const placed = matrix.multiply(transform)
                if (this.detailedFloor) {
                    const terrain = world?.blockMap[Math.round(placed.m[12])]?.[Math.round(placed.m[14])]?.type ?? 0
                    appendPavingAttributes(pavingData, stone, terrain)
                }
                return {batch, matrix: placed, uv, attributes, index, slot: -1}
            })
            for (const instance of instances) batch.add(instance)
            this.floorViews.set(building, {world, revision, height: position.y, instances})
        }
        this.floorBatch?.flush()
    },

    clearWorld() {
        Lights.setInsideBuilding(false)
        this.houseVisibility?.reset()
        this.humanHouses?.clear()
        this.humanHouses?.flush()
        this.selectionPreviewBuilding = null
        this.buildings.forEach((building) => building.dispose())
        this.buildings.clear()
        this.cachedBuildings.forEach((building) => building.dispose())
        this.cachedBuildings.clear()
        this.floorTiles.clear()
        this.floorTilesRevision++
        this.collisionTiles.clear()
        this.rebuildOpaqueBatch()
        this.refreshSunShadows()
    },

    createCabinPrefab(scene: Scene): BuildingPrefabs {
        const doorCenter = (CABIN_WIDTH - 1) / 2
        const groups = {} as Record<OpaquePartGroup, {parts: Mesh[], uvData: number[]}>
        const blockParts = {} as Record<OpaquePartGroup, BuildingBlockPart[]>
        const glassPanes: Matrix[] = []
        for (const group of [...cabinWallGroups, 'roof', 'door'] as const) {
            groups[group] = {parts: [], uvData: []}
            blockParts[group] = []
        }
        const addBox = (name: string, width: number, height: number, depth: number, x: number, y: number, z: number,
            material: Vector2, rotationX: number, group: OpaquePartGroup, rotationZ = 0) => {
            const box = MeshBuilder.CreateBox(name, {width, height, depth, wrap: true}, scene)
            box.position.set(x, y, z)
            box.rotation.set(rotationX, 0, rotationZ)
            const {parts, uvData} = groups[group]
            for (let i = 0; i < box.getTotalVertices(); i++) uvData.push(material.x, material.y)
            parts.push(box)
            blockParts[group].push({
                matrix: Matrix.Scaling(width, height, depth)
                    .multiply(Matrix.RotationYawPitchRoll(0, rotationX, rotationZ))
                    .setTranslationFromFloats(x, y + 0.5, z),
                material,
            })
        }
        const addWallGrid = (name: string, length: number, height: number, x: number, y: number, z: number,
            runsAlongX: boolean, group: OpaquePartGroup) => {
            for (let lengthOffset = 0; lengthOffset < length - 0.001;) {
                const pieceLength = Math.min(0.5, length - lengthOffset)
                const horizontalOffset = -length / 2 + lengthOffset + pieceLength / 2
                for (let heightOffset = 0; heightOffset < height - 0.001;) {
                    const pieceHeight = Math.min(0.25, height - heightOffset)
                    const centerX = x + (runsAlongX ? horizontalOffset : 0)
                    const centerY = y - height / 2 + heightOffset + pieceHeight / 2
                    const centerZ = z + (runsAlongX ? 0 : horizontalOffset)
                    // Two overlapping blocks form the rounded profile of a horizontal log.
                    for (const [logHeight, logDepth] of [[pieceHeight, CABIN_WALL_THICKNESS * 0.8],
                        [pieceHeight * 0.8, CABIN_WALL_THICKNESS]]) {
                        addBox(name, runsAlongX ? logHeight : logDepth, pieceLength,
                            runsAlongX ? logDepth : logHeight, centerX, centerY, centerZ,
                            MaterialEnum1.WOOD_3.uv, runsAlongX ? 0 : Math.PI / 2, group, runsAlongX ? Math.PI / 2 : 0)
                    }
                    heightOffset += pieceHeight
                }
                lengthOffset += pieceLength
            }
        }
        const addWindowPane = (x: number, z: number, rotationY = 0) => {
            glassPanes.push(Matrix.Scaling(WINDOW_WIDTH, WINDOW_HEIGHT, 1)
                .multiply(Matrix.RotationY(rotationY))
                .setTranslationFromFloats(x, WINDOW_BOTTOM + WINDOW_HEIGHT / 2, z))
        }

        const addWindowSection = (
            sectionStart: number,
            sectionEnd: number,
            windowCenter: number,
            z: number,
            group: OpaquePartGroup,
            runsAlongX = true,
        ) => {
            addWindowPane(runsAlongX ? windowCenter : z, runsAlongX ? z : windowCenter,
                runsAlongX ? 0 : Math.PI / 2)
            const sectionLength = sectionEnd - sectionStart
            const sectionCenter = (sectionStart + sectionEnd) / 2
            const windowStart = windowCenter - WINDOW_WIDTH / 2
            const windowEnd = windowCenter + WINDOW_WIDTH / 2
            const bottomHeight = WINDOW_BOTTOM - FLOOR_HEIGHT
            const topHeight = FLOOR_HEIGHT + WALL_HEIGHT * 2 - WINDOW_BOTTOM - WINDOW_HEIGHT
            addWallGrid(
                'buildingWindowBottom',
                sectionLength,
                bottomHeight,
                runsAlongX ? sectionCenter : z,
                FLOOR_HEIGHT + bottomHeight / 2,
                runsAlongX ? z : sectionCenter,
                runsAlongX,
                group,
            )
            addWallGrid(
                'buildingWindowTop',
                sectionLength,
                topHeight,
                runsAlongX ? sectionCenter : z,
                WINDOW_BOTTOM + WINDOW_HEIGHT + topHeight / 2,
                runsAlongX ? z : sectionCenter,
                runsAlongX,
                group,
            )
            const leftJambWidth = windowStart - sectionStart
            const rightJambWidth = sectionEnd - windowEnd
            if (leftJambWidth > 0) {
                addWallGrid(
                    'buildingWindowJamb',
                    leftJambWidth,
                    WINDOW_HEIGHT,
                    runsAlongX ? sectionStart + leftJambWidth / 2 : z,
                    WINDOW_BOTTOM + WINDOW_HEIGHT / 2,
                    runsAlongX ? z : sectionStart + leftJambWidth / 2,
                    runsAlongX,
                    group,
                )
            }
            if (rightJambWidth > 0) {
                addWallGrid(
                    'buildingWindowJamb',
                    rightJambWidth,
                    WINDOW_HEIGHT,
                    runsAlongX ? windowEnd + rightJambWidth / 2 : z,
                    WINDOW_BOTTOM + WINDOW_HEIGHT / 2,
                    runsAlongX ? z : windowEnd + rightJambWidth / 2,
                    runsAlongX,
                    group,
                )
            }
        }
        addWindowSection(-0.65, CABIN_WIDTH - 0.35, 0.75, -0.5, 'wallMinZ')
        const doorStart = doorCenter - DOOR_OPENING_WIDTH / 2
        const doorEnd = doorCenter + DOOR_OPENING_WIDTH / 2
        addWindowSection(-0.65, doorStart, 0.25, HOUSE_DEPTH - 0.5, 'wallMaxZ')
        addWallGrid('cabinLogWall', CABIN_WIDTH - 0.35 - doorEnd, 2, (doorEnd + CABIN_WIDTH - 0.35) / 2,
            FLOOR_HEIGHT + 1, HOUSE_DEPTH - 0.5, true, 'wallMaxZ')
        addWallGrid(
            'buildingDoorLintel',
            DOOR_OPENING_WIDTH,
            0.2,
            doorCenter,
            FLOOR_HEIGHT + DOOR_HEIGHT + 0.1,
            HOUSE_DEPTH - 0.5,
            true,
            'wallMaxZ',
        )
        for (let xStep = 0; xStep < 2; xStep++) {
            for (let yStep = 0; yStep < 4; yStep++) {
                addBox(
                    'buildingDoor',
                    DOOR_WIDTH / 2,
                    DOOR_HEIGHT / 4,
                    DOOR_THICKNESS,
                    doorCenter - DOOR_WIDTH / 4 + xStep * DOOR_WIDTH / 2,
                    FLOOR_HEIGHT + DOOR_HEIGHT / 8 + yStep * DOOR_HEIGHT / 4,
                    HOUSE_DEPTH - 0.5,
                    MaterialEnum1.WOOD_PLANKS_DARK.uv,
                    0,
                    'door',
                )
            }
        }
        for (const heightRatio of [0.25, 0.75]) {
            addBox(
                'buildingDoorBrace',
                DOOR_WIDTH,
                DOOR_BRACE_HEIGHT,
                DOOR_BRACE_DEPTH,
                doorCenter,
                FLOOR_HEIGHT + DOOR_HEIGHT * heightRatio,
                HOUSE_DEPTH - 0.5 + DOOR_THICKNESS / 2 + DOOR_BRACE_DEPTH / 2,
                MaterialEnum1.WOOD_1.uv,
                0,
                'door',
            )
        }
        for (const x of [-0.5, CABIN_WIDTH - 0.5]) {
            if (x > 0) {
                addWindowSection(-0.65, HOUSE_DEPTH - 0.35, (HOUSE_DEPTH - 1) / 2,
                    x, 'wallMaxX', false)
                continue
            }
            addWallGrid('cabinLogWall', HOUSE_DEPTH + 0.3, 2, x, FLOOR_HEIGHT + 1,
                (HOUSE_DEPTH - 1) / 2, false, x < 0 ? 'wallMinX' : 'wallMaxX')
        }

        const wallTop = BUILDING_WALL_TOP
        for (const x of [-0.5, CABIN_WIDTH - 0.5]) {
            for (let offset = 0; offset < ROOF_RISE; offset += 0.25) {
                const height = Math.min(0.25, ROOF_RISE - offset)
                const length = Math.min(HOUSE_DEPTH,
                    2 * (ROOF_RISE - offset - height - SHED_ROOF_THICKNESS / 2) / Math.tan(ROOF_ANGLE))
                if (length <= 0) continue
                addWallGrid('cabinGableLog', length, height, x, wallTop + offset + height / 2,
                    (HOUSE_DEPTH - 1) / 2, false, 'roof')
            }
        }
        const roofCenterZ = (HOUSE_DEPTH - 1) / 2
        const minX = -0.5 - ROOF_END_OVERHANG
        const length = CABIN_WIDTH + ROOF_END_OVERHANG * 2
        for (const side of [-1, 1]) {
            for (let x = 0, strip = 0; x < length - 0.001; x += 0.5, strip++) {
                const width = Math.min(0.5, length - x)
                const offset = Math.sin(strip * 17.13) * 0.025
                const heightOffset = Math.sin(strip * 91.71) * 0.005
                for (let distance = 0; distance < ROOF_SLOPE_LENGTH - 0.001; distance += 0.5) {
                    const depth = Math.min(0.5, ROOF_SLOPE_LENGTH - distance)
                    const run = (distance + depth / 2 + offset) * Math.cos(ROOF_ANGLE)
                    addBox('cabinRoofPlank', width, SHED_ROOF_THICKNESS, depth,
                        minX + x + width / 2, wallTop + ROOF_RISE - run * Math.tan(ROOF_ANGLE) + heightOffset,
                        roofCenterZ + side * run, MaterialEnum1.WOOD_PLANKS_DARK.uv,
                        side * ROOF_ANGLE, 'roof')
                }
            }
        }
        for (let x = 0; x < length - 0.001; x += 0.5) {
            const width = Math.min(0.5, length - x)
            addBox('cabinRoofRidge', width, 0.12, 0.16, minX + x + width / 2,
                wallTop + ROOF_RISE, roofCenterZ, MaterialEnum1.WOOD_PLANKS_DARK.uv, 0, 'roof')
        }

        const walls = {} as Record<CabinWall, Mesh>
        for (const wall of cabinWallGroups) {
            const {parts, uvData} = groups[wall]
            walls[wall] = createBuildingBoxSurface(parts, uvData, `cabin${wall}Source`).mesh
            walls[wall].setEnabled(false)
        }
        const frontWalls = {} as BuildingPrefabs['frontWalls']
        for (const facing of ['+X', '-X', '+Z', '-Z'] as const) {
            const sources = cabinFrontWalls[facing].map(group => walls[group])
            const clones = sources.map(mesh => mesh.clone(mesh.name + facing))
            clones.forEach(mesh => mesh.setEnabled(true))
            const merged = Mesh.MergeMeshes(clones, true, true)!
            merged.name = `cabinFrontWalls_${facing}`
            merged.setVerticesData('uvc', sources.flatMap(mesh => Array.from(mesh.getVerticesData('uvc') ?? [])), false, 2)
            merged.setEnabled(false)
            frontWalls[facing] = merged
        }
        Object.values(walls).forEach(mesh => mesh.dispose())
        const surface = (group: 'roof' | 'door') => {
            const {parts, uvData} = groups[group]
            const mesh = createBuildingBoxSurface(parts, uvData, `cabin_${group}Prefab`).mesh
            mesh.material = this.fadeMaterial
            mesh.isPickable = false
            mesh.setEnabled(false)
            return mesh
        }
        return {
            frontWalls, roof: surface('roof'), door: surface('door'), blocks: blockParts, glassPanes,
            floor: createBuildingFloor(CABIN_WIDTH, HOUSE_DEPTH, CABIN_WALL_THICKNESS, 0, this.detailedFloor),
        }
    },
}
