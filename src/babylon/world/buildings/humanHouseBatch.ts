import { Matrix, Mesh, MeshBuilder, Vector2, Vector3, VertexData } from '@babylonjs/core'
import type { Camera, Scene, TransformNode } from '@babylonjs/core'
import { Builder } from '@/babylon/builder'
import { MaterialEnumTrans, Materials, TerrainEnum1 } from '@/babylon/materials'
import type { MapBlock } from '@/data/worldDataManager'
import { Settings } from '@/settings/settings'
import { createHouseMasonryBatch, createHouseMasonryCutoutMaterial, setHouseMasonryGeometry } from '../masonryBatch'
import { MASONRY_TOP_EXPOSURE } from '../masonryTopWeathering'
import { STATIC_TERRAIN_CONTACT_ATTRIBUTE } from '../statics/staticTerrainContact'
import { updateWorldInstanceBuffers, uploadWorldInstanceMatrixRange } from '../worldInstanceBuffers'
import { Prefab } from '../worldRenderer'
import type { BuildingDetail } from './buildingWear'
import { slatePanelGeometry } from './slateRoof'
import slatePanel from './slatePanel.json'
import { createHouseMaterial, createSlateMaterial, HOUSE_SURFACE } from './houseMaterial'
import { HOUSE_PART, isRoofTile } from './buildingWear'
import { HOUSE_ATLAS_ROW_STRIDE, HOUSE_GROUND_HEIGHT_STEPS } from './houseGroundWeathering'
import { HouseCutoutBatch } from './houseCutoutBatch'
import { HouseCutoutQuery } from './houseCutoutQuery'
import { getHouseVisibility, houseWallMask, packHousePlacement } from './houseVisibility'
import { setDoorTransform } from './humanHouseLayout'
import type { createMausoleum } from './mausoleumLayout'
import type { createHumanHouse } from './humanHouseLayout'
import type { createHumanShelter } from './humanShelterLayout'
import { HumanHouseShadows } from './humanHouseShadows'

export type HumanHouseLayout = ReturnType<typeof createHumanHouse>
export type HumanShelterLayout = ReturnType<typeof createHumanShelter>
export type MausoleumLayout = ReturnType<typeof createMausoleum>
export type DoorBuildingLayout = HumanHouseLayout | MausoleumLayout
export type HumanBuildingLayout = DoorBuildingLayout | HumanShelterLayout

export type HumanHouseInstance = HumanBuildingInstance<DoorBuildingLayout>

export interface HumanBuildingInstance<Layout extends HumanBuildingLayout = HumanBuildingLayout> {
    readonly slot: number
    readonly revision: number
    readonly origin: Vector3
    readonly layout: Layout
    readonly timberStart: number
    readonly doorStart: number
    readonly glassStart: number
    readonly stoneStart: number
    readonly panelStart: number
    readonly shadow?: ReturnType<HumanHouseShadows['add']>
}

export function isDampGround(tile?: MapBlock) {
    return tile?.type === TerrainEnum1.TERRAIN_MUDDY_DIRT.index
}

export function houseSnowAmount(tile?: MapBlock) {
    return tile?.snowed ? 0.86 : tile?.type === TerrainEnum1.TERRAIN_GRASS_WINTER.index ? 0.57 : 0
}

function currentDetail(): BuildingDetail {
    return Settings.isDetalLevelLow() ? 'low' : Settings.isDetailLevelMedium() ? 'medium' : 'high'
}

function slateVertexData(detail: BuildingDetail) {
    const panel = slatePanelGeometry(slatePanel, detail)
    const data = new VertexData()
    data.positions = panel.positions
    data.indices = panel.indices
    data.uvs = panel.uvs
    data.normals = []
    VertexData.ComputeNormals(data.positions, data.indices, data.normals)
    // Keep exposure on a standard channel when cloning the blended geometry.
    data.uvs2 = panel.exposure.flatMap((shade, i) => [shade, panel.positions[i * 3 + 2] + 0.5])
    return data
}

export class HumanHouseBatch {
    detail = currentDetail()
    readonly timber: Prefab
    readonly glass: Prefab
    readonly panels: Prefab
    private readonly panelCutout: HouseCutoutBatch
    readonly stone = createHouseMasonryBatch(this.detail === 'high')
    private readonly visibility: ReturnType<typeof getHouseVisibility>
    private readonly timberCutout: HouseCutoutBatch
    private readonly stoneCutout: HouseCutoutBatch
    private readonly cutoutQuery = new HouseCutoutQuery()
    private readonly instances: HumanBuildingInstance[] = []
    private shadows?: HumanHouseShadows
    private surface = new Float32Array(0)
    private readonly doorTransform = Matrix.Identity()
    private nextSlot = 0
    private revision = 0

    constructor(scene: Scene, private readonly parent: TransformNode, preview = false) {
        this.visibility = getHouseVisibility(scene)
        const timber = Builder.createWrappedBlock(scene, parent)
        timber.name = 'humanHouseTimberAndTiles'
        timber.receiveShadows = true
        timber.isPickable = false
        timber.material = createHouseMaterial(scene)
        const glass = MeshBuilder.CreatePlane('humanHouseGlass', {size: 1}, scene)
        glass.parent = parent
        glass.alwaysSelectAsActiveMesh = true
        glass.isPickable = false
        glass.material = Materials.createBlockMatTrans(scene)
        timber.setEnabled(false)
        glass.setEnabled(false)
        this.timber = new Prefab(timber)
        this.glass = new Prefab(glass)
        const cover = new Mesh('houseSlate', scene)
        slateVertexData(this.detail).applyToMesh(cover)
        cover.material = createSlateMaterial(scene)
        cover.parent = parent
        cover.position.y = -0.5
        cover.receiveShadows = true
        cover.isPickable = false
        cover.alwaysSelectAsActiveMesh = true
        cover.setEnabled(false)
        this.panels = new Prefab(cover)
        this.panelCutout = new HouseCutoutBatch(this.panels, 'houseSlateCutout', () => createSlateMaterial(scene, true), [])
        this.stone.initialize(scene, parent, preview || this.detail !== 'low')
        if (preview) this.stone.prefab!.mesh.receiveShadows = true
        this.timberCutout = new HouseCutoutBatch(this.timber, 'humanHouseTimberCutout',
            () => createHouseMaterial(scene, true), [HOUSE_SURFACE])
        this.stoneCutout = new HouseCutoutBatch(this.stone.prefab!, 'humanHouseMasonryCutout',
            () => createHouseMasonryCutoutMaterial(this.stone), [STATIC_TERRAIN_CONTACT_ATTRIBUTE, MASONRY_TOP_EXPOSURE])
    }

    // The preview switches presets without rebuilding the scene. The cutout clones
    // have unique geometry, so update both sides of each pair between previews.
    syncPreviewDetail() {
        const detail = currentDetail()
        if (detail === this.detail) return
        const data = slateVertexData(detail)
        data.applyToMesh(this.panels.mesh)
        data.applyToMesh(this.panelCutout.mesh)
        const high = detail === 'high'
        if (high !== (this.detail === 'high')) {
            setHouseMasonryGeometry(this.stone.prefab!.mesh, high)
            setHouseMasonryGeometry(this.stoneCutout.mesh, high)
            this.stone.setTopWeatheringEnabled(high)
            this.stoneCutout.invalidateMaterial()
        }
        this.detail = detail
    }

    clear() {
        this.revision++
        this.nextSlot = 0
        this.timber.clearMatrices()
        this.glass.clearMatrices()
        this.panels.clearMatrices()
        this.stone.clear()
        this.shadows?.clear()
        this.instances.length = 0
    }

    getSlot(instance?: HumanBuildingInstance) {
        return instance?.revision === this.revision ? instance.slot : -2
    }

    add<Layout extends HumanBuildingLayout>(layout: Layout, center: Vector3, snow: number, doorProgress = 0, damp = false): HumanBuildingInstance<Layout> {
        const {timber, glass} = this
        const masonry = this.stone.prefab!
        if (!this.shadows && Settings.isShadowsEnabled()) this.shadows = new HumanHouseShadows(timber.mesh.getScene(), this.parent)
        const instance = {slot: this.nextSlot++, revision: this.revision, origin: center.clone(), layout,
            timberStart: timber.matrices.length, doorStart: timber.matrices.length + layout.shell.length,
            panelStart: this.panels.matrices.length, glassStart: glass.matrices.length, stoneStart: masonry.matrices.length,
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
        const height = Math.round(center.y * HOUSE_GROUND_HEIGHT_STEPS) * HOUSE_ATLAS_ROW_STRIDE
        const append = (part: HumanHouseLayout['shell'][number], transform: Matrix, walls: number) => {
            const offset = timber.matrices.length * 4
            // The tile palette shares the snow component: each tone owns a range of two.
            this.surface.set([part.kind, part.seed, part.detail, snow + (isRoofTile(part.kind) ? 2 * layout.roofTone : 0)], offset)
            timber.matrices.push(part.matrix.multiply(transform))
            timber.uvData.push(new Vector2(part.uv.x + placement(walls) * 16, part.uv.y + height))
        }
        for (const part of layout.shell) append(part, translate, wallAt(part.matrix.m[12], part.matrix.m[14]))
        // A roof has no wall mask. Use the four spare bits for a stable panel variation.
        const weather = snow + 2 * layout.roofTone + (damp ? 16 : 0) + layout.damage * 32
        for (const [i, panel] of layout.panels.entries()) {
            this.panels.matrices.push(panel.multiply(translate))
            this.panels.uvData.push(new Vector2(placement(i & 15), weather))
        }
        if ('doorParts' in layout) {
            const doorWall = wallAt(layout.doorHinge.x, layout.doorHinge.z)
            setDoorTransform(this.doorTransform, center, layout, doorProgress, false, 0.5)
            for (let i = 0; i < layout.doorParts.length; i++) {
                if ('secondHinge' in layout && i === layout.doorParts.length / 2) {
                    setDoorTransform(this.doorTransform, center, layout, doorProgress, true, 0.5)
                }
                append(layout.doorParts[i], this.doorTransform, doorWall)
            }
            for (const window of layout.windows) {
                glass.matrices.push(window.multiply(place))
                glass.uvData.push(MaterialEnumTrans.GLASS.uv)
            }
        }
        const collectSnow = 'collectSnow' in layout.stone && layout.stone.collectSnow
        for (const part of layout.masonry) {
            const index = this.stone.add(part.matrix.multiply(translate), center, part.seed, layout.stone.beige,
                part.dressed ? .10 : layout.stone.roughness, part.exposed && (!part.roof || collectSnow),
                false, part.dressed ? 'graveFrame' : undefined)
            if (collectSnow && snow > 0 && part.exposed && this.stone.topWeathering) {
                this.stone.topExposure[index] *= -1
            }
            // Whole rows of eight cells carry placement and the roof flag.
            const walls = wallAt(part.matrix.m[12], part.matrix.m[14])
            masonry.uvData[index].x += (placement(walls) * 2 + Number(part.roof)) * 8
            masonry.uvData[index].y += height
        }
        this.instances.push(instance)
        return instance
    }

    flush() {
        const {timber, glass} = this
        if (timber.matrices.length) {
            if (timber.mesh.getVertexBuffer(HOUSE_SURFACE)?.getData() !== this.surface) {
                timber.mesh.thinInstanceSetBuffer(HOUSE_SURFACE, this.surface, 4, false)
            } else timber.mesh.thinInstanceBufferUpdated(HOUSE_SURFACE)
        }
        for (const batch of [timber, glass, this.panels]) {
            batch.matrixBuffer = updateWorldInstanceBuffers(batch.mesh, batch.matrices, batch.uvData, false)
            batch.mesh.setEnabled(batch.matrices.length > 0)
        }
        this.stone.flush()
        this.shadows?.flush()
        this.panelCutout.reset()
        this.timberCutout.reset()
        this.stoneCutout.reset()
        this.cutoutQuery.invalidate()
    }

    updateCutouts(camera: Camera | null) {
        const {cutoutQuery: query, timberCutout, stoneCutout, panelCutout, visibility} = this
        if (camera && !query.update(camera, visibility)) {
            panelCutout.apply()
            timberCutout.apply()
            stoneCutout.apply()
            return
        }
        panelCutout.candidates.length = timberCutout.candidates.length = stoneCutout.candidates.length = 0
        if (!camera) query.invalidate()
        else if (visibility.player.z > 0 || visibility.target.z > 0) {
            const {bounds, player, target} = query
            for (const instance of this.instances) {
                const {origin, layout, slot, timberStart, doorStart, stoneStart} = instance
                // Include overhangs, rubble and the open door in the whole-building test.
                const x = layout.halfExtentX + 2, z = layout.halfExtentZ + 2
                bounds.min.set(origin.x - x, origin.y - 0.5, origin.z - z)
                bounds.max.set(origin.x + x, origin.y + layout.ridgeY + 2, origin.z + z)
                const playerOverlaps = player.intersects(bounds), targetOverlaps = target.intersects(bounds)
                if (!playerOverlaps && !targetOverlaps) continue
                const playerInside = visibility.interior.x === slot, targetInside = visibility.interior.y === slot
                const nearWalls = playerInside ? visibility.nearWalls.x : targetInside ? visibility.nearWalls.y : undefined
                const roofHidden = nearWalls !== undefined || visibility.view.x > 0.5
                const masonry = this.stone.prefab!
                const timberEnd = doorStart + ('doorParts' in layout ? layout.doorParts.length : 0)
                for (let i = timberStart; i < timberEnd; i++) {
                    const kind = this.surface[i * 4]
                    if (kind === HOUSE_PART.floor || kind === HOUSE_PART.foundation) continue
                    if (roofHidden && ((kind >= HOUSE_PART.roof && kind <= HOUSE_PART.roofTimber) || kind >= HOUSE_PART.roofPlaster)) continue
                    if (this.partOccludes(this.timber, i, playerOverlaps, targetOverlaps, nearWalls)) {
                        timberCutout.candidates.push(i)
                    }
                }
                if (!roofHidden) {
                    for (let i = instance.panelStart; i < instance.panelStart + layout.panels.length; i++) {
                        if (this.partOccludes(this.panels, i, playerOverlaps, targetOverlaps)) panelCutout.candidates.push(i)
                    }
                }
                // Floors, foundations and steps remain opaque in a cutout.
                for (let i = stoneStart; i < stoneStart + layout.masonry.length; i++) {
                    const part = layout.masonry[i - stoneStart]
                    if (part.roof ? roofHidden : !part.wall) continue
                    if (this.partOccludes(masonry, i, playerOverlaps, targetOverlaps, nearWalls)) {
                        stoneCutout.candidates.push(i)
                    }
                }
            }
        }
        panelCutout.apply()
        timberCutout.apply()
        stoneCutout.apply()
    }

    private partOccludes(batch: Prefab, index: number, playerOverlaps: boolean, targetOverlaps: boolean, nearWalls?: number) {
        if (nearWalls !== undefined) {
            const walls = Math.floor(batch.uvData[index].x / 16) % 16
            if (!walls || (walls & ~nearWalls) !== 0) return false
        }
        const query = this.cutoutQuery
        const kind = batch === this.timber ? this.surface[index * 4] : -1
        const sloped = kind === HOUSE_PART.roofPlaster || (kind >= HOUSE_PART.plaster && kind <= HOUSE_PART.planks)
        query.setPartBounds(batch.matrices[index], sloped ? this.surface[index * 4 + 2] : 0)
        return (playerOverlaps && query.player.intersects(query.bounds)) || (targetOverlaps && query.target.intersects(query.bounds))
    }

    animateDoor(instance: HumanHouseInstance, progress: number) {
        if (this.getSlot(instance) < 0) return
        setDoorTransform(this.doorTransform, instance.origin, instance.layout, progress, false, 0.5)
        const {doorStart, layout} = instance
        for (const [offset, part] of layout.doorParts.entries()) {
            if ('secondHinge' in layout && offset === layout.doorParts.length / 2) {
                setDoorTransform(this.doorTransform, instance.origin, layout, progress, true, 0.5)
            }
            part.matrix.multiplyToRef(this.doorTransform, this.timber.matrices[doorStart + offset])
        }
        this.timberCutout.updateSourceTransforms(doorStart, layout.doorParts.length)
        this.cutoutQuery.invalidate()
        if (instance.shadow?.doorIndex !== undefined) this.shadows?.animateDoor(instance.shadow.doorIndex, layout, instance.origin, progress)
    }

    moveUp(instance: HumanBuildingInstance, y: number) {
        if (this.getSlot(instance) < 0 || y === instance.origin.y) return
        const delta = y - instance.origin.y
        instance.origin.y = y
        const {layout, timberStart, glassStart, stoneStart} = instance
        const hasDoor = 'doorParts' in layout
        this.raise(this.timber, timberStart, layout.shell.length + (hasDoor ? layout.doorParts.length : 0), delta)
        this.raise(this.panels, instance.panelStart, layout.panels.length, delta)
        if (hasDoor) this.raise(this.glass, glassStart, layout.windows.length, delta)
        this.raise(this.stone.prefab!, stoneStart, layout.masonry.length, delta)
        this.cutoutQuery.invalidate()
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
        if (batch === this.panels) return this.panelCutout.updateSourceTransforms(start, count)
        if (batch === this.timber) return this.timberCutout.updateSourceTransforms(start, count)
        if (batch === this.stone.prefab) return this.stoneCutout.updateSourceTransforms(start, count)
        if (!count || start + count > batch.mesh.thinInstanceCount) return
        for (let i = start; i < start + count; i++) batch.matrices[i].copyToArray(batch.matrixBuffer, i * 16)
        uploadWorldInstanceMatrixRange(batch.mesh, batch.matrixBuffer, start, start + count)
    }
}
