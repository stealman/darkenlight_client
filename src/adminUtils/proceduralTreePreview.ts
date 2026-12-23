import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode, Vector2, Vector3 } from '@babylonjs/core'
import type { ArcRotateCamera } from '@babylonjs/core'
import { Lights } from '@/babylon/scene/lights'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import type { ContactShadowFootprint } from '@/babylon/world/terrainContactShadow'
import { isSnowRoof, outdoorSurfaceHeight } from '@/babylon/world/terrainRoofShape'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { createStaticVariation } from '@/babylon/world/statics/staticVariation'
import { TreeVariants } from '@/babylon/world/trees/treeGenerator'
import { createTreeSnowFootprint, treeGroundType } from '@/babylon/world/trees/treeGroundSurface'
import type { TreeSnowFootprint } from '@/babylon/world/trees/treeGroundSurface'
import { getTreeModelBounds } from '@/babylon/world/trees/treeRevealBounds'
import { TreeRenderer } from '@/babylon/world/trees/treeRenderer'
import type { TreePlacement } from '@/babylon/world/trees/treeRenderer'
import { ALL_TREE_SHADER_FEATURES, castsLocalTreeShadow, requiresTreePrefab, normalizeTreeBudgetMultiplier, TREE_BUDGET_MULTIPLIER,
    TREE_DEFAULT_SEED, TREE_NIGHT_FILL, TREE_PROTOTYPE_FACE_BUDGET, TREE_VARIANT_COUNT, WORLD_TREE_TYPES } from '@/babylon/world/trees/treeSpecies'
import type { TreeDetail, TreeSpecies, TreeSurfaceDetail } from '@/babylon/world/trees/treeSpecies'
import { WorldDataManager } from '@/data/worldDataManager'
import { Settings } from '@/settings/settings'
import { defaultTreeFoliage, isTreeFoliage } from '@game/world/treeAppearance'
import { isConifer, TREE_PREFAB_COUNT, treePrefab } from '@/babylon/world/trees/treePrefabs'

const STORAGE_KEY = 'darkenlight.adminUtils.proceduralTrees'
type Parameters = {size: number, seed: number, variant: number, budgetMultiplier: number}
const DEFAULTS: Parameters = {size: 1, seed: TREE_DEFAULT_SEED, variant: 0, budgetMultiplier: TREE_BUDGET_MULTIPLIER.default}
type Plot = {x: number, z: number, view: ArcRotateCamera}

function createRevealMannequin(scene: Scene) {
    const body = MeshBuilder.CreateCylinder('treeRevealBody', {height: .66, diameterTop: .48, diameterBottom: .35, tessellation: 8}, scene)
    body.position.y = .99
    const head = MeshBuilder.CreateSphere('treeRevealHead', {diameter: .33, segments: 6}, scene)
    head.position.y = 1.5
    const parts = [body, head]
    for (const side of [-1, 1]) {
        const leg = MeshBuilder.CreateCylinder('treeRevealLeg', {height: .68, diameter: .17, tessellation: 6}, scene)
        leg.position.set(side * .106, .34, 0)
        const arm = MeshBuilder.CreateCylinder('treeRevealArm', {height: .56, diameter: .13, tessellation: 6}, scene)
        arm.position.set(side * .27, .95, 0)
        arm.rotation.z = side * .13
        parts.push(leg, arm)
    }
    const mannequin = Mesh.MergeMeshes(parts, true)!
    mannequin.name = 'treeRevealMannequin'
    mannequin.isPickable = false
    const material = new StandardMaterial('treeRevealMannequinMaterial', scene)
    material.diffuseColor = Color3.FromHexString('#f9bd62')
    material.emissiveColor = new Color3(.31, .16, .042)
    mannequin.material = material
    return mannequin
}

export function createProceduralTreePreview(scene: Scene, parent: TransformNode, parameters: HTMLTextAreaElement,
    refresh: () => void,
) {
    const controls = document.createElement('fieldset')
    controls.className = 'admin-utils__tree-controls'
    controls.hidden = true
    controls.innerHTML = `<legend>Procedurální strom</legend>
        <label class="admin-utils__field">Model<select id="treeMode">
            <option value="current">Původní generátor</option>
            <option value="compare">Původní vlevo · Frostmere vpravo</option>
            <option value="prefab" selected>Frostmere · prefaby z Blenderu</option>
        </select></label>
        <label class="admin-utils__field">Sníh na větvích<select id="treeSnow">
            <option value="auto">Podle terénu</option>
            <option value="on">Vždy</option>
            <option value="off" selected>Nikdy</option>
        </select></label>
        <label class="admin-utils__field">Olistění prefabu<select id="treeFoliage">
            <option value="HIGH">Husté</option>
            <option value="LOW">Řídké</option>
            <option value="NONE">Bez listí</option>
        </select></label>
        <div class="admin-utils__tree-actions">
            <button type="button" id="treeNext">Další 4 varianty</button>
            <button type="button" id="treeSeed">Nový seed</button>
        </div>
        <label class="admin-utils__field">Náhled<select id="treePass">
            <option value="color">Strom a stín</option>
            <option value="proxy">Geometrie stínového LOD</option>
            <option value="shadow">Pouze stín z LOD</option>
        </select></label>
        <label class="admin-utils__field">Násobek rozpočtu trojúhelníků
            <input type="number" id="treeBudgetMultiplier" min="${TREE_BUDGET_MULTIPLIER.min}" max="${TREE_BUDGET_MULTIPLIER.max}" step="0.1">
        </label>
        <label class="admin-utils__checkbox"><input type="checkbox" id="treePrototype" checked>
            Prototyp stromu (HIGH, ${TREE_PROTOTYPE_FACE_BUDGET.HIGH.toLocaleString('cs-CZ')} △)
        </label>
        <label class="admin-utils__field">Krytí levého horního stromu <output id="treeOpacityValue">100 %</output>
            <input type="range" id="treeOpacity" min="0" max="100" value="100">
        </label>
        <label class="admin-utils__checkbox"><input type="checkbox" id="treeWind" checked> Vítr ve větvích (HIGH)</label>
        <label class="admin-utils__checkbox"><input type="checkbox" id="treeRevealEnabled"> Výřez kolem postavy</label>
        <label class="admin-utils__field">Poloha postavy kolem stromu
            <input type="range" id="treeRevealAngle" min="-180" max="180" value="0" disabled>
        </label>
        <output id="treeStats" role="status"></output>`
    const get = <T extends HTMLElement>(id: string) => controls.querySelector<T>('#' + id)!
    const pass = get<HTMLSelectElement>('treePass')
    const mode = get<HTMLSelectElement>('treeMode')
    const crownSnow = get<HTMLSelectElement>('treeSnow')
    const foliage = get<HTMLSelectElement>('treeFoliage')
    let previewPrefabs = false
    const budget = get<HTMLInputElement>('treeBudgetMultiplier')
    const prototype = get<HTMLInputElement>('treePrototype')
    const opacity = get<HTMLInputElement>('treeOpacity')
    const wind = get<HTMLInputElement>('treeWind')
    const revealEnabled = get<HTMLInputElement>('treeRevealEnabled')
    const revealAngle = get<HTMLInputElement>('treeRevealAngle')
    const stats = get<HTMLOutputElement>('treeStats')
    let renderer: TreeRenderer | undefined
    let activePlots: readonly Plot[] = []
    let mannequin: Mesh | undefined
    let revealPlot: {position: Vector3, distance: number, view: ArcRotateCamera} | undefined
    const revealCenter = Vector3.Zero()
    const nightFill = new Vector2(0, TREE_NIGHT_FILL)
    let variants: TreeVariants | undefined
    let poolKey = ''
    let current = DEFAULTS
    let frameKey = ''
    let saved: Partial<Record<TreeSpecies, Parameters>> = {}
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') ?? {} } catch { /* Use defaults. */ }

    const write = (data: Parameters) => { parameters.value = JSON.stringify(data, null, 2) }
    get('treeNext').onclick = () => {
        const step = !mode.parentElement!.hidden && mode.value === 'compare' ? 1 : 4
        write({...current, variant: (current.variant + step) % (previewPrefabs ? TREE_PREFAB_COUNT : TREE_VARIANT_COUNT)})
        refresh()
    }
    get('treeSeed').onclick = () => {
        write({...current, seed: crypto.getRandomValues(new Uint32Array(1))[0], variant: 0})
        refresh()
    }
    pass.onchange = refresh
    mode.onchange = crownSnow.onchange = foliage.onchange = refresh
    prototype.onchange = refresh
    budget.onchange = () => {
        write({...current, budgetMultiplier: normalizeTreeBudgetMultiplier(budget.valueAsNumber)})
        refresh()
    }
    opacity.oninput = () => {
        get<HTMLOutputElement>('treeOpacityValue').value = opacity.value + ' %'
        renderer?.setOpacity(0, Number(opacity.value) / 100)
    }
    const hideMannequin = () => {
        mannequin?.setEnabled(false)
        renderer?.setRevealTargets(null)
    }
    revealEnabled.onchange = () => {
        revealAngle.disabled = !revealEnabled.checked
        if (!revealEnabled.checked) hideMannequin()
    }
    // The light follows the player in game. Keep it beside the trunk for the
    // isolated shadow view and move it with the mannequin during a walk-around.
    scene.onBeforeCameraRenderObservable.add(camera => {
        const plot = activePlots.find(plot => plot.view === camera)
        if (!plot) return
        renderer?.setWindCenter(wind.checked && !wind.disabled ? plot : null)
        const light = Lights.personalLight
        const map = Lights.personalShadow?.getShadowMap?.()
        if (!map) return
        // Babylon gathers scene shadow maps once, before the first viewport.
        // Refresh the local map at each plot only while the light casts shadows.
        const active = scene.shadowsEnabled && light.shadowEnabled && light.intensity > 0
            && Lights.personalShadow.getDarkness() < 1
        if (camera !== activePlots[0].view) {
            const targets = camera.customRenderTargets
            const index = targets.indexOf(map)
            if (active && index < 0) targets.push(map)
            if (!active && index >= 0) targets.splice(index, 1)
        }
        if (!active) return
        if (revealPlot && revealEnabled.checked && mannequin) {
            light.position.x += mannequin.position.x - revealPlot.position.x
            light.position.z += mannequin.position.z - revealPlot.position.z
        } else {
            light.position.x -= 2.2
            light.position.z -= 1.5
        }
        map.resetRefreshCounter()
    })
    scene.onBeforeRenderObservable.add(() => {
        nightFill.x = Lights.indoor ? 0 : 1 - Lights.daylightFactor
        if (!revealPlot || !revealEnabled.checked || !renderer) return
        const {position, distance, view} = revealPlot
        const angle = view.alpha + Math.PI + Number(revealAngle.value) * Math.PI / 180
        mannequin ??= createRevealMannequin(scene)
        mannequin.setEnabled(true)
        mannequin.position.set(position.x + Math.cos(angle) * distance, position.y, position.z + Math.sin(angle) * distance)
        mannequin.rotation.y = Math.PI / 2 - view.alpha
        revealCenter.copyFrom(mannequin.position).addInPlaceFromFloats(0, .87, 0)
        renderer.setRevealTargets(revealCenter, null, view)
    })
    scene.onDisposeObservable.addOnce(() => renderer?.dispose())

    return {
        controls,
        comparing(kind: TreeSpecies) {
            return !requiresTreePrefab(kind) && mode.value === 'compare'
        },
        restore(kind: TreeSpecies) {
            write({...DEFAULTS, ...saved[kind]})
            foliage.value = defaultTreeFoliage(WORLD_TREE_TYPES[kind].ids[0])
            foliage.querySelector<HTMLOptionElement>('[value="NONE"]')!.disabled = isConifer(kind)
        },
        clear() {
            const map = Lights.personalShadow?.getShadowMap?.()
            if (map) for (const {view} of activePlots.slice(1)) {
                const index = view.customRenderTargets.indexOf(map)
                if (index >= 0) view.customRenderTargets.splice(index, 1)
            }
            activePlots = []
            revealPlot = undefined
            hideMannequin()
            renderer?.rebuild([])
        },
        render(kind: TreeSpecies, data: Partial<Parameters>, plots: readonly Plot[]) {
            activePlots = plots
            const valid = (value: number | undefined, fallback: number, min: number, max: number) =>
                typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
            current = {
                size: valid(data.size, DEFAULTS.size, .25, 1.6),
                seed: Math.floor(valid(data.seed, DEFAULTS.seed, 0, 0xffffffff)),
                variant: Math.floor(valid(data.variant, DEFAULTS.variant, 0, TREE_VARIANT_COUNT - 1)),
                budgetMultiplier: normalizeTreeBudgetMultiplier(data.budgetMultiplier ?? DEFAULTS.budgetMultiplier),
            }
            budget.value = String(current.budgetMultiplier)
            if (data.budgetMultiplier !== current.budgetMultiplier) write(current)
            saved[kind] = current
            localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
            const prefabOnly = requiresTreePrefab(kind)
            mode.parentElement!.hidden = prefabOnly
            const experimental = prefabOnly || mode.value !== 'current'
            const paired = !prefabOnly && mode.value === 'compare'
            const density = isTreeFoliage(foliage.value) ? foliage.value : 'HIGH'
            const conifer = isConifer(kind)
            foliage.parentElement!.hidden = !experimental
            crownSnow.parentElement!.hidden = !experimental || !conifer || pass.value !== 'color'
            get('treeNext').textContent = paired ? 'Další dvojice' : 'Další 4 varianty'
            if (experimental !== previewPrefabs) {
                renderer?.dispose()
                renderer = undefined
                previewPrefabs = experimental
            }
            const nextFrameKey = `${kind}:${current.size}:${current.seed}:${current.variant}:${experimental}:${paired}`
            const recenter = nextFrameKey !== frameKey
            frameKey = nextFrameKey
            const canShowPrototype = !experimental && pass.value === 'color'
            const usePrototype = experimental || (canShowPrototype && prototype.checked)
            prototype.closest('label')!.hidden = !canShowPrototype
            budget.parentElement!.hidden = experimental
            budget.disabled = usePrototype
            const nextPoolKey = `${current.seed}:${current.budgetMultiplier}:${usePrototype}`
            if (!variants || nextPoolKey !== poolKey) {
                poolKey = nextPoolKey
                variants = new TreeVariants(current.seed, current.budgetMultiplier, usePrototype)
                if (!usePrototype && current.seed === TREE_DEFAULT_SEED && current.budgetMultiplier === DEFAULTS.budgetMultiplier) {
                    variants.warmUp()
                }
            }
            const pool = variants
            const shadowOnly = pass.value === 'shadow'
            const surfaceDetail = usePrototype && !experimental ? 'HIGH' : Settings.detailLevel.name as TreeSurfaceDetail
            const detail: TreeDetail = pass.value === 'color' ? surfaceDetail : 'SHADOW'
            const map = WorldDataManager.getBlockMap()
            const footprints: ContactShadowFootprint[] = []
            const snowFootprints: TreeSnowFootprint[] = []
            const labels: string[] = []
            const placements: TreePlacement[] = plots.map(({x, z}, i) => {
                const block = map[x][z]
                const groundType = treeGroundType(block)
                const snowGround = groundType && isSnowRoof(block) && !WorldRenderer.snowCoverMask.has(x * map.length + z)
                const snowy = conifer ? crownSnow.value === 'on' || (crownSnow.value === 'auto' && !!snowGround)
                    : block.snowed
                const prefab = prefabOnly || (experimental && (!paired || i % 2 === 1))
                const index = (current.variant + (paired ? 0 : i)) % (experimental ? TREE_PREFAB_COUNT : TREE_VARIANT_COUNT)
                const variant = prefab ? treePrefab(kind, index, current.seed, snowy, density)
                    : pool.get(kind, index, !conifer && snowy ? 'NONE' : undefined)
                const label = prefab ? 'Prefab ' : paired ? 'Původní ' : ''
                labels.push(`${label}#${index + 1} · ${variant.models[detail].triangles.toLocaleString('cs-CZ')} △`)
                let snow = 0
                for (const [type, dx, dz] of [[151, -1, 1], [154, 1, 0], [155, 0, -1]]) {
                    StaticsManager.addObject({tp: type, x: x + dx, z: z + dz, tmp: true}, false)
                }
                if (!shadowOnly) {
                    const radius = variant.rootRadius * current.size
                    footprints.push({minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius,
                        height: block.height, reach: Math.max(.22, radius * .75)})
                    if (snowGround) {
                        const variation = paired ? createStaticVariation(current.seed, plots[i - i % 2], index)
                            : createStaticVariation(current.seed, {x, z}, current.variant + i)
                        const foot = createTreeSnowFootprint(kind, x, z, block.height, radius,
                            variation.unit(0, 1), variation.unit(0, 2), variation.unit(0, 3))
                        snow = foot.rootSnow
                        snowFootprints.push(foot)
                    }
                }
                return {id: i, variant, position: new Vector3(x, outdoorSurfaceHeight(block) ?? block.height, z), size: current.size,
                    snow, groundType, detail, shadowOnly, fullBarkDetail: kind === 'twisted',
                    opacity: i === 0 ? Number(opacity.value) / 100 : 1}
            })
            renderer ??= new TreeRenderer(scene, parent, (mesh, shape, onlyShadow) => {
                if (experimental && !onlyShadow) return
                Lights.shadow?.addShadowCaster(mesh, false)
                if (castsLocalTreeShadow(shape)) Lights.personalShadow?.addShadowCaster?.(mesh, false)
            }, mesh => {
                Lights.shadow?.removeShadowCaster(mesh, false)
                Lights.personalShadow?.removeShadowCaster?.(mesh, false)
            }, undefined, nightFill)
            renderer.setSurfaceDetail(surfaceDetail, ALL_TREE_SHADER_FEATURES)
            const drawProxy = experimental && !shadowOnly && scene.shadowsEnabled
            const proxies: TreePlacement[] = drawProxy ? placements.map(p =>
                ({...p, detail: 'SHADOW', shadowOnly: true, opacity: 1})) : []
            renderer.rebuild([...placements, ...proxies])
            wind.disabled = detail !== 'HIGH' || !usePrototype
            revealEnabled.disabled = shadowOnly
            revealAngle.disabled = shadowOnly || !revealEnabled.checked
            const first = placements[0]
            if (!shadowOnly && first) {
                revealPlot = {position: first.position, distance: Math.max(1.1, first.variant.rootRadius * first.size * 1.8 + .38),
                    view: plots[0].view}
            }
            const {colorBatches, casterBatches, triangles} = renderer.getStats()
            const proxyFaces = proxies.reduce((sum, p) => sum + p.variant.models.SHADOW.triangles, 0)
            const shadows = scene.shadowsEnabled
                ? `${casterBatches - (experimental ? colorBatches : 0)} pro stín` : 'stíny vypnuté'
            stats.value = `${detail} · ${(triangles - proxyFaces).toLocaleString('cs-CZ')} △ · ${colorBatches} dávek pro obraz · ${shadows}`
                + (proxyFaces ? ` (${proxyFaces.toLocaleString('cs-CZ')} △)` : '')
            return {
                footprints,
                snowFootprints,
                labels,
                height: Math.max(...placements.map(({variant}) => usePrototype ? getTreeModelBounds(variant.models[detail]).max.y
                    : variant.height)) * current.size,
                width: Math.max(...placements.map(({variant}) => variant.spread)) * current.size,
                recenter,
            }
        },
    }
}
