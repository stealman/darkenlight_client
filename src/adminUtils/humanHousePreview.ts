import { Matrix, Vector2, Vector3 } from '@babylonjs/core'
import type { Camera, Scene, TransformNode } from '@babylonjs/core'
import { WorldDataManager } from '@/data/worldDataManager'
import { Settings } from '@/settings/settings'
import { ROOF_TILE_TONES } from '@game/world/buildings/buildingAppearance'
import type { RoofTileTone } from '@game/world/buildings/buildingAppearance'
import { roofTileToneLabels } from '@/babylon/world/buildings/buildingWear'
import { HumanHouseBatch, houseSnowAmount } from '@/babylon/world/buildings/humanHouseBatch'
import { getHouseVisibility, houseWallMask } from '@/babylon/world/buildings/houseVisibility'
import { createHumanHouse, HUMAN_HOUSE_FLOOR_Y } from '@/babylon/world/buildings/humanHouseLayout'
import type { HumanHouseOptions } from '@/babylon/world/buildings/humanHouseLayout'
import { createHumanShelter } from '@/babylon/world/buildings/humanShelterLayout'
import type { HumanShelterOptions } from '@/babylon/world/buildings/humanShelterLayout'
import type { HumanBuildingLayout } from '@/babylon/world/buildings/humanHouseBatch'
import { projectScreenReveal } from '@/babylon/world/screenReveal'
import { visitBuildingFloorStones } from '@/babylon/world/stonePathLayout'
import { appendPavingAttributes, createStonePathRenderer, pavingStoneMatrix, PAVING_INSTANCE_ATTRIBUTE } from '@/babylon/world/stonePathRenderer'
import type { ContactShadowFootprint } from '@/babylon/world/terrainContactShadow'
import { registerLanternFlame } from '@/babylon/world/statics/lanternFrame'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import { buildingLanternPosition, PrimitiveCampBatches } from '@/babylon/world/statics/primitiveCampBatches'
import { Prefab, WorldRenderer } from '@/babylon/world/worldRenderer'

type HouseSlot = {x: number, z: number, view: Camera}
type ViewMode = 'outside' | 'behind' | 'inside'
type PreviewOptions = HumanHouseOptions & HumanShelterOptions & {lantern?: boolean}
type HousePreviewOptions = PreviewOptions & {variants?: PreviewOptions[]}

export function createHumanHousePreview(scene: Scene, parent: TransformNode, refresh: (tone?: RoofTileTone) => void) {
    const controls = document.createElement('fieldset')
    controls.className = 'admin-utils__static-controls'
    controls.innerHTML = `<legend>Náhled domu</legend>
        <label class="admin-utils__field">Pohled<select id="houseViewMode">
        <option value="outside">Zvenku</option><option value="behind">Za domem · výřez</option>
        <option value="inside">Uvnitř</option></select></label>
        <label class="admin-utils__field">Odstín tašek<select id="houseRoofTone">
        ${ROOF_TILE_TONES.map(tone => `<option value="${tone}">${roofTileToneLabels[tone]}</option>`).join('')}
        </select></label>
        <label id="previewHouseLantern"><input type="checkbox"> Z?v?sn? lucerna</label>
        <label><input id="previewHouseCompare" type="checkbox"> Čtyři varianty tvaru</label>`
    controls.hidden = true
    const viewSelect = controls.querySelector<HTMLSelectElement>('#houseViewMode')!
    const toneSelect = controls.querySelector<HTMLSelectElement>('#houseRoofTone')!
    const compare = controls.querySelector<HTMLInputElement>('#previewHouseCompare')!
    const lantern = controls.querySelector<HTMLInputElement>('#previewHouseLantern input')!
    let lanternOverride: boolean | undefined
    lantern.onchange = () => { lanternOverride = lantern.checked; refresh() }
    compare.onchange = () => refresh()
    toneSelect.onchange = () => refresh(ROOF_TILE_TONES[toneSelect.selectedIndex])
    const visibility = getHouseVisibility(scene)
    const reveal = visibility.player
    let mode: ViewMode = 'outside'
    let houses: (HouseSlot & {layout: HumanBuildingLayout})[] = []
    let showRoof = true
    const previewLanternIds: string[] = []
    const center = Vector3.Zero(), projected = Vector3.Zero()

    const lanterns = new PrimitiveCampBatches(scene, parent, () => {})
    const batch = new HumanHouseBatch(scene, parent, true)
    const floor = new Prefab(createStonePathRenderer(scene, parent, true).mesh)
    floor.mesh.alwaysSelectAsActiveMesh = true
    floor.mesh.setEnabled(false)
    const updateReveal = (camera: Camera) => {
        reveal.z = 0
        visibility.interior.x = -2
        if (mode === 'outside') return
        const index = houses.findIndex(slot => slot.view === camera)
        const slot = houses[index]
        if (!slot) return
        center.set(slot.x, 1.04, slot.z)
        if (mode === 'behind') {
            const dx = slot.x - camera.position.x, dz = slot.z - camera.position.z
            const distance = Math.hypot(dx, dz)
            if (distance < 0.001) return
            const {yaw, width, depth} = slot.layout
            const sin = Math.sin(yaw), cos = Math.cos(yaw)
            const localX = (dx * cos - dz * sin) / distance
            const localZ = (dx * sin + dz * cos) / distance
            const exit = Math.min(width * 0.5 / Math.abs(localX), depth * 0.5 / Math.abs(localZ))
            center.set(slot.x + dx / distance * (exit + 0.35), 1.35, slot.z + dz / distance * (exit + 0.35))
        }
        projectScreenReveal(camera, center, mode === 'inside' ? 1.85 : 1.16, reveal, projected)
        if (mode === 'inside') {
            const eye = camera.globalPosition
            visibility.interior.x = index
            visibility.nearWalls.x = houseWallMask(eye.x - slot.x, eye.z - slot.z, slot.layout.halfExtentX, slot.layout.halfExtentZ)
        }
    }
    scene.onBeforeCameraRenderObservable.add(camera => {
        updateReveal(camera)
        batch.updateCutouts(camera)
    })

    const setView = (roof: boolean) => {
        showRoof = roof
        mode = viewSelect.value as ViewMode
        visibility.view.set(Number(!roof || mode === 'inside'), mode === 'inside' ? 0.72 : 0.58)
    }
    viewSelect.onchange = () => setView(showRoof)

    return {
        controls, setView,
        clear() {
            houses = []
            for (const id of previewLanternIds) StaticFireParticleManager.unregister(id)
            previewLanternIds.length = 0
            StaticFireParticleManager.flush()
            lanterns.clear()
            lanterns.flush()
            visibility.reset()
            batch.clear()
            batch.flush()
            floor.clearMatrices()
            floor.mesh.thinInstanceCount = 0
            floor.mesh.setEnabled(false)
        },
        render(options: HousePreviewOptions, plots: readonly HouseSlot[], roof: boolean, shelter: boolean) {
            batch.stone.setTopWeatheringEnabled(Settings.isDetalLevelHigh())
            lantern.parentElement!.hidden = shelter
            lantern.checked = lanternOverride ?? options.lantern ?? false
            const variants = Array.isArray(options.variants) ? options.variants : []
            const baseSeed = typeof options.seed === 'number' ? options.seed : 1
            const createLayout = shelter ? createHumanShelter : createHumanHouse
            const common = createLayout(options)
            toneSelect.selectedIndex = common.roofTone
            houses = plots.map((slot, index) => ({...slot, layout: variants[index] || compare.checked && index > 0
                ? createLayout({...options, seed: baseSeed + (compare.checked ? index : 0), ...variants[index]}) : common}))
            const map = WorldDataManager.getBlockMap()
            const paving: number[] = []
            const triangles: number[] = []
            const footprints: ContactShadowFootprint[] = []
            const footprint = (minX: number, minZ: number, maxX: number, maxZ: number, transform: Matrix) => {
                const start = Vector3.TransformCoordinates(new Vector3(minX, 0, minZ), transform)
                const end = Vector3.TransformCoordinates(new Vector3(maxX, 0, maxZ), transform)
                footprints.push({minX: Math.min(start.x, end.x), maxX: Math.max(start.x, end.x),
                    minZ: Math.min(start.z, end.z), maxZ: Math.max(start.z, end.z), height: 0, reach: 0.62})
            }
            for (const [index, {x, z, layout}] of houses.entries()) {
                const {width, depth, yaw, roofSnow} = layout
                const rotation = Matrix.RotationY(yaw)
                const left = -width / 2, right = width / 2, front = -depth / 2, back = depth / 2
                const floorStart = floor.matrices.length
                const terrain = map[x][z]
                const terrainType = terrain.type
                const snow = roofSnow === 'auto' ? houseSnowAmount(terrain) : roofSnow
                const transform = rotation.multiply(Matrix.Translation(x, 0, z))
                const opened = variants[index]?.doorOpen ?? options.doorOpen
                batch.add(layout, new Vector3(x, 0, z), snow, Number(opened === true))
                if ('doorParts' in layout) {
                    if (variants[index]?.lantern ?? lantern.checked) {
                        const anchor = buildingLanternPosition(new Vector3(x, 0, z), depth, yaw)
                        const id = 'adminHouseLantern_' + index
                        lanterns.addBuildingLantern(anchor, yaw)
                        registerLanternFlame(scene, id, anchor)
                        previewLanternIds.push(id)
                    }
                    visitBuildingFloorStones({left, right, front, back}, undefined, 0, HUMAN_HOUSE_FLOOR_Y - 0.026, stone => {
                        floor.matrices.push(pavingStoneMatrix(stone, true).multiply(transform))
                        floor.uvData.push(Vector2.Zero())
                        appendPavingAttributes(paving, stone, terrainType)
                    })
                    for (const wall of [front, back]) footprint(left, wall - 0.18, right, wall + 0.18, transform)
                    for (const wall of [left, right]) footprint(wall - 0.18, front, wall + 0.18, back, transform)
                }
                const sin = Math.abs(Math.sin(yaw)), cos = Math.abs(Math.cos(yaw))
                const xRadius = right * cos + back * sin
                const zRadius = right * sin + back * cos
                for (let ix = Math.ceil(x - xRadius - 0.0001); ix <= Math.floor(x + xRadius + 0.0001); ix++) {
                    for (let iz = Math.ceil(z - zRadius - 0.0001); iz <= Math.floor(z + zRadius + 0.0001); iz++) {
                        if (map[ix]?.[iz]?.snowed) WorldRenderer.snowCoverMask.add(ix * map.length + iz)
                    }
                }
                triangles.push(((layout.shell.length + ('doorParts' in layout ? layout.doorParts.length : 0)) * batch.timber.mesh.getTotalIndices()
                    + ('windows' in layout ? layout.windows.length : 0) * batch.glass.mesh.getTotalIndices()
                    + (floor.matrices.length - floorStart) * floor.mesh.getTotalIndices()
                    + layout.masonry.length * batch.stone.prefab!.mesh.getTotalIndices()) / 3)
            }
            batch.flush()
            lanterns.flush()
            StaticFireParticleManager.flush()
            floor.mesh.thinInstanceSetBuffer(PAVING_INSTANCE_ATTRIBUTE, new Float32Array(paving), 4, false)
            floor.setThinInstanceBuffers()
            floor.mesh.setEnabled(floor.matrices.length > 0)
            setView(roof)
            return {footprints, triangles, yaw: houses[0].layout.yaw, ridgeY: Math.max(...houses.map(({layout}) => layout.ridgeY)),
                width: Math.max(...houses.map(({layout}) => layout.width)), depth: Math.max(...houses.map(({layout}) => layout.depth))}
        },
    }
}
