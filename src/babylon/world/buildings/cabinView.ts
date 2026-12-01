import { Matrix, Mesh, PBRMaterial, TransformNode, Vector2, Vector3 } from '@babylonjs/core'
import { MaterialEnumTrans } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { segmentIntersectsAabb } from '@/babylon/geometryUtils'
import { StaticSunShadowBoxes } from '../sunShadowProxyBatch'
import type { SunShadowProxyBatch } from '../sunShadowProxyBatch'
import { type BuildingData, type OpaquePartGroup, cabinWallGroups, cabinFrontWalls, HOUSE_DEPTH, CABIN_WIDTH, CABIN_WALL_THICKNESS, FLOOR_HEIGHT, WALL_HEIGHT, BUILDING_WALL_TOP, addBuildingShadowCaster, DOOR_WIDTH, ROOF_EAVE_OVERHANG, ROOF_THICKNESS, ROOF_END_OVERHANG, ROOF_RISE, FADED_ALPHA, CABIN_FADED_WALL_ALPHA, FADE_DURATION, DOOR_OPEN_ANGLE, HIDDEN_ROOF_VISIBILITY, type BuildingPrefabs } from './buildingGeometry'
import { GabledBuildingView } from './gabledBuildingView'

export class CabinView extends GabledBuildingView {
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
