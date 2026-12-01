import { Matrix, Mesh, MeshBuilder, PBRMaterial, Quaternion, TransformNode, Vector2, Vector3 } from '@babylonjs/core'
import { MaterialEnum1 } from '@/babylon/materials'
import { WorldDataManager } from '@/data/worldDataManager'
import { ViewportManager } from '@/utils/viewport'
import { Lights } from '@/babylon/scene/lights'
import { segmentIntersectsAabb } from '@/babylon/geometryUtils'
import { AudioManager } from '@/babylon/audio/audioManager'
import { createBuildingBoxSurface } from './buildingBoxSurface'
import { type BuildingData, type BuildingFacing, type BuildingBlockPart, MAUSOLEUM_SIZE, MAUSOLEUM_ENTRANCE_CENTER_X, MAUSOLEUM_ENTRANCE_COLLISION_WIDTH, MAUSOLEUM_WALL_HEIGHT, MAUSOLEUM_PILLAR_SIZE, MAUSOLEUM_WALL_THICKNESS, MAUSOLEUM_GATE_WIDTH, MAUSOLEUM_GATE_HEIGHT, MAUSOLEUM_GATE_BAR_SIZE, MAUSOLEUM_GATE_DEPTH, FLOOR_HEIGHT, MAUSOLEUM_SHADOW_HEIGHT, addBuildingShadowCaster, FADED_ALPHA, FADE_DURATION, DOOR_ANIMATION_DURATION, HIDDEN_ROOF_VISIBILITY, type BuildingFloor } from './buildingGeometry'

type MausoleumPartGroup = 'body' | 'front' | 'occlusion' | 'frontOcclusion' | 'roof'

export class MausoleumView {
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
