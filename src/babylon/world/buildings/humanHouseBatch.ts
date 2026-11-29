import { Matrix, MeshBuilder, Vector2, Vector3 } from '@babylonjs/core'
import type { Scene, TransformNode } from '@babylonjs/core'
import { Builder } from '@/babylon/builder'
import { MaterialEnumTrans, Materials, TerrainEnum1 } from '@/babylon/materials'
import type { MapBlock } from '@/data/worldDataManager'
import { Settings } from '@/settings/settings'
import { createHouseMasonryBatch } from '../masonryBatch'
import { updateWorldInstanceBuffers, uploadWorldInstanceMatrixRange } from '../worldInstanceBuffers'
import { Prefab } from '../worldRenderer'
import { createHouseMaterial, HOUSE_SURFACE } from './houseMaterial'
import { configureHouseReveal, houseWallMask, packHousePlacement } from './houseVisibility'
import { HOUSE_DOOR_OPEN_ANGLE } from './humanHouseLayout'
import type { createHumanHouse } from './humanHouseLayout'
import type { createHumanShelter } from './humanShelterLayout'
import { HumanHouseShadows } from './humanHouseShadows'

export type HumanHouseLayout = ReturnType<typeof createHumanHouse>
export type HumanShelterLayout = ReturnType<typeof createHumanShelter>
export type HumanBuildingLayout = HumanHouseLayout | HumanShelterLayout

export type HumanHouseInstance = HumanBuildingInstance<HumanHouseLayout>

export interface HumanBuildingInstance<Layout extends HumanBuildingLayout = HumanBuildingLayout> {
    readonly slot: number
    readonly revision: number
    readonly origin: Vector3
    readonly layout: Layout
    readonly timberStart: number
    readonly doorStart: number
    readonly glassStart: number
    readonly stoneStart: number
    readonly shadow?: ReturnType<HumanHouseShadows['add']>
}

export function houseSnowAmount(tile?: MapBlock) {
    return tile?.snowed ? 0.86 : tile?.type === TerrainEnum1.TERRAIN_GRASS_WINTER.index ? 0.57 : 0
}

export class HumanHouseBatch {
    readonly timber: Prefab
    readonly glass: Prefab
    readonly stone = createHouseMasonryBatch()
    private shadows?: HumanHouseShadows
    private surface = new Float32Array(0)
    private readonly doorTransform = Matrix.Identity()
    private nextSlot = 0
    private revision = 0

    constructor(scene: Scene, private readonly parent: TransformNode, preview = false) {
        const timber = Builder.createWrappedBlock(scene, parent)
        timber.name = 'humanHouseTimberAndTiles'
        timber.receiveShadows = true
        timber.isPickable = false
        timber.material = createHouseMaterial(scene)
        const glass = MeshBuilder.CreatePlane('humanHouseGlass', {size: 1}, scene)
        glass.parent = parent
        glass.alwaysSelectAsActiveMesh = true
        glass.isPickable = false
        const material = Materials.createBlockMatTrans(scene)
        const {CustomParts: parts} = material
        const placement = 'vHouseGlassPlacement'
        material.Vertex_Definitions(`${parts.Vertex_Definitions}\n varying float ${placement};`)
        material.Fragment_Definitions(`varying float ${placement};`)
        material.Vertex_Before_PositionUpdated(`
            ${parts.Vertex_Before_PositionUpdated}
            ${placement} = floor(uvc.x / 16.0);
            uvUpdated.x -= ${placement} * 16.0;
        `)
        configureHouseReveal(material, placement)
        glass.material = material
        timber.setEnabled(false)
        glass.setEnabled(false)
        this.timber = new Prefab(timber)
        this.glass = new Prefab(glass)
        this.stone.initialize(scene, parent, preview || !Settings.isDetalLevelLow())
    }

    clear() {
        this.revision++
        this.nextSlot = 0
        this.timber.clearMatrices()
        this.glass.clearMatrices()
        this.stone.clear()
        this.shadows?.clear()
    }

    getSlot(instance?: HumanBuildingInstance) {
        return instance?.revision === this.revision ? instance.slot : -2
    }

    add<Layout extends HumanBuildingLayout>(layout: Layout, center: Vector3, snow: number, doorProgress = 0): HumanBuildingInstance<Layout> {
        const {timber, glass} = this
        const masonry = this.stone.prefab!
        if (!this.shadows && Settings.isShadowsEnabled()) this.shadows = new HumanHouseShadows(timber.mesh.getScene(), this.parent)
        const instance = {slot: this.nextSlot++, revision: this.revision, origin: center.clone(), layout,
            timberStart: timber.matrices.length, doorStart: timber.matrices.length + layout.shell.length,
            glassStart: glass.matrices.length, stoneStart: masonry.matrices.length,
            shadow: this.shadows?.add(layout, center, doorProgress)}
        const translate = Matrix.Translation(center.x, center.y + 0.5, center.z)
        const place = Matrix.Translation(center.x, center.y, center.z)
        const parts = layout.shell.length + ('doorParts' in layout ? layout.doorParts.length : 0)
        const needed = (instance.timberStart + parts) * 4
        if (needed > this.surface.length) {
            const larger = new Float32Array(Math.max(needed, this.surface.length * 2))
            larger.set(this.surface)
            this.surface = larger
        }
        const wallAt = (x: number, z: number) => houseWallMask(x, z, layout.halfExtentX - 0.16, layout.halfExtentZ - 0.16)
        const placement = (walls: number) => packHousePlacement(instance.slot, walls)
        const height = Math.round(center.y * 256) * 16
        const append = (part: HumanHouseLayout['shell'][number], transform: Matrix, walls: number) => {
            const offset = timber.matrices.length * 4
            this.surface.set([part.kind, part.seed, part.detail, snow], offset)
            timber.matrices.push(part.matrix.multiply(transform))
            timber.uvData.push(new Vector2(part.uv.x + placement(walls) * 16, part.uv.y + height))
        }
        for (const part of layout.shell) append(part, translate, wallAt(part.matrix.m[12], part.matrix.m[14]))
        if ('doorParts' in layout) {
            const doorWall = wallAt(layout.doorHinge.x, layout.doorHinge.z)
            this.updateDoorTransform(center, layout, doorProgress)
            for (const part of layout.doorParts) append(part, this.doorTransform, doorWall)
            for (const window of layout.windows) {
                glass.matrices.push(window.multiply(place))
                const uv = MaterialEnumTrans.GLASS.uv
                glass.uvData.push(new Vector2(uv.x + placement(wallAt(window.m[12], window.m[14])) * 16, uv.y))
            }
        }
        for (const part of layout.masonry) {
            const index = this.stone.add(part.matrix.multiply(translate), center, part.seed, layout.stone.beige,
                layout.stone.roughness, part.exposed && !part.roof)
            // Whole rows of eight cells carry placement and the chimney flag.
            const walls = wallAt(part.matrix.m[12], part.matrix.m[14])
            masonry.uvData[index].x += (placement(walls) * 2 + Number(part.roof)) * 8
        }
        return instance
    }

    flush() {
        const {timber, glass} = this
        if (timber.matrices.length) {
            if (timber.mesh.getVertexBuffer(HOUSE_SURFACE)?.getData() !== this.surface) {
                timber.mesh.thinInstanceSetBuffer(HOUSE_SURFACE, this.surface, 4, false)
            } else timber.mesh.thinInstanceBufferUpdated(HOUSE_SURFACE)
        }
        for (const batch of [timber, glass]) {
            batch.matrixBuffer = updateWorldInstanceBuffers(batch.mesh, batch.matrices, batch.uvData, false)
            batch.mesh.setEnabled(batch.matrices.length > 0)
        }
        this.stone.flush()
        this.shadows?.flush()
    }

    private updateDoorTransform(origin: Vector3, layout: HumanHouseLayout, progress: number) {
        const hinge = layout.doorHinge
        Matrix.RotationYToRef(progress * HOUSE_DOOR_OPEN_ANGLE, this.doorTransform)
        this.doorTransform.setTranslationFromFloats(origin.x + hinge.x, origin.y + hinge.y + 0.5, origin.z + hinge.z)
    }

    animateDoor(instance: HumanHouseInstance, progress: number) {
        if (this.getSlot(instance) < 0) return
        this.updateDoorTransform(instance.origin, instance.layout, progress)
        const {doorStart, layout} = instance
        for (const [offset, part] of layout.doorParts.entries()) {
            part.matrix.multiplyToRef(this.doorTransform, this.timber.matrices[doorStart + offset])
        }
        this.uploadTransforms(this.timber, doorStart, layout.doorParts.length)
        if (instance.shadow?.doorIndex !== undefined) this.shadows?.animateDoor(instance.shadow.doorIndex, layout, instance.origin, progress)
    }

    moveUp(instance: HumanBuildingInstance, y: number) {
        if (this.getSlot(instance) < 0 || y === instance.origin.y) return
        const delta = y - instance.origin.y
        instance.origin.y = y
        const {layout, timberStart, glassStart, stoneStart} = instance
        const hasDoor = 'doorParts' in layout
        this.raise(this.timber, timberStart, layout.shell.length + (hasDoor ? layout.doorParts.length : 0), delta)
        if (hasDoor) this.raise(this.glass, glassStart, layout.windows.length, delta)
        this.raise(this.stone.prefab!, stoneStart, layout.masonry.length, delta)
        if (instance.shadow) this.shadows?.raise(instance.shadow, delta)
    }

    private raise(batch: Prefab, start: number, count: number, delta: number) {
        for (let i = start; i < start + count; i++) {
            const matrix = batch.matrices[i]
            matrix.setTranslationFromFloats(matrix.m[12], matrix.m[13] + delta, matrix.m[14])
        }
        this.uploadTransforms(batch, start, count)
    }

    private uploadTransforms(batch: Prefab, start: number, count: number) {
        if (!count || start + count > batch.mesh.thinInstanceCount) return
        for (let i = start; i < start + count; i++) batch.matrices[i].copyToArray(batch.matrixBuffer, i * 16)
        uploadWorldInstanceMatrixRange(batch.mesh, batch.matrixBuffer, start, start + count)
    }
}
