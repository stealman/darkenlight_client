import {
    ArcRotateCamera, Color3, Light, Matrix, PointLight, PointerEventTypes, Scene, TransformNode, Vector3, VertexBuffer,
    type Observer, type PointerInfo,
} from '@babylonjs/core'
import type { CharacterModel } from '@/babylon/character/characterModel'
import { MaterialEnum1 } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { setSceneEnvironmentMap } from '@/babylon/scene/environmentMaps'
import { RockyCavern } from '@/babylon/world/rockyCavern'
import { cavernBiomes, type CavernBiome } from '@/babylon/world/cavernBiomes'
import { buildCavernWaterGeometry, getCavernWaterLayout } from '@/babylon/world/cavernWaterLayout'
import { CavernWaterSurface } from '@/babylon/world/cavernWaterSurface'
import type { CavernDetail, CavernLayout, CavernTile } from '@/babylon/world/rockyCavernSurface'
import { StaticFireBatches } from '@/babylon/world/statics/staticFireBatches'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import { findIndoorWalkPath } from './indoorWalkPath'
import { CavernWebDecorationPreview } from '@/babylon/world/cavernWebDecoration'
import { cavernWebRandom } from '@/babylon/world/cavernWebGeometry'
import { SpiderNestBatches, type SpiderNestPlacement } from '@/babylon/world/spiderNestBatches'
import { TrashPileBatches, type TrashPilePlacement } from '@/babylon/world/trashPileBatches'
import { normalizeSpiderNestOffset, SPIDER_NEST_COLORS, SPIDER_NEST_OFFSET_LIMIT, SPIDER_NEST_THEMES,
    type SpiderNestColor, type SpiderNestTheme } from '@game/world/statics/spiderNest'

const CENTER = 18
const SIZE = 37
const DIAGONAL = Math.SQRT1_2
const WALK_SPEED = 2.4
const DEMO_TORCHES = [[1.75, 0.15], [10.1, 6.3]] as const
const DEMO_NESTS = [
    {x: 13, z: 9, offsetX: -0.36, offsetZ: 0.02},
    {x: 19, z: 10, offsetX: 0.36, offsetZ: -0.13},
    {x: 25, z: 22, offsetX: 0.12, offsetZ: 0.34},
    {x: 23, z: 19, offsetX: -0.44, offsetZ: -0.35},
    {x: 19, z: 17, offsetX: 0.35, offsetZ: 0.52},
] as const
const DEMO_NEST_COLORS = [undefined, 'Jade', 'Ash', 'Amber', 'Ivory'] as const
const DEMO_NEST_THEME_SHOWCASE = ['Lava', 'Dark', 'Ice', 'Verdant', 'Cavern'] as const
const DEMO_TRASH_PILES = [[13, 14], [18, 12.8], [22.8, 20.8], [25.2, 15.0], [18.0, 15.9]] as const
const NEST_THEME_LABELS: Record<SpiderNestTheme, string> = {
    Cavern: 'Cavern · jeskynní', Ice: 'Ice · ledový', Dark: 'Dark · temný', Verdant: 'Verdant · zelený', Lava: 'Lava · lávový',
}
const defaultNestAppearance = {...normalizeSpiderNestOffset(), nestTheme: 'Cavern' as SpiderNestTheme,
    nestColor: undefined as SpiderNestColor | undefined}
const createDemoNestAppearance = () => DEMO_NESTS.map((nest, i) =>
    ({...defaultNestAppearance, ...normalizeSpiderNestOffset(nest), nestColor: DEMO_NEST_COLORS[i]}))

export type IndoorWalkAnimation = 'idle' | 'walk' | 'restore'

function cavePosition(across: number, far: number) {
    return new Vector3(CENTER + (across + far) * DIAGONAL, 0, CENTER + (far - across) * DIAGONAL)
}

function demoTiles() {
    return Array.from({length: SIZE}, (_, z) => Array.from({length: SIZE}, (_, x) => {
        const across = (x - z) * DIAGONAL
        const far = (x + z - CENTER * 2) * DIAGONAL
        const ellipse = (u: number, v: number, w: number, h: number) =>
            ((across - u) / w) ** 2 + ((far - v) / h) ** 2
        const edge = Math.sin((across + far * 0.21) * 1.37) * 0.09 + Math.sin(far * 1.2) * 0.11
        if (Math.min(ellipse(-2, 0, 12.8, 8.1), ellipse(7.2, 4.3, 9.0, 6.0),
            ellipse(11.9, 0.6, 7.0, 7.8), ellipse(3, -6.2, 7.8, 5.3)) > 1 + edge) {
            return far < -8.7 && across < -0.7 ? '~' : '#'
        }
        if (ellipse(-6.9, -5.5, 4.9, 3.9) < 1 + edge || ellipse(11.45, 0.15, 3.8, 3.8) < 1 - edge
            || ellipse(-12.4, -0.6, 2.25, 2.3) < 1) return '~'
        if (Math.min(ellipse(3.55, 1.25, 1.94, 1.47), ellipse(4.65, 1.38, 0.93, 1.45),
            ellipse(-9.9, 3.95, 1.65, 1.69), ellipse(7.85, -6, 1.41, 2.24)) < 1 + edge) return '#'
        const terraceLip = 4.95 - Math.min(2.55, (across - 6.25) * 0.34)
        if (across >= 6.25 && far >= terraceLip) return '2'
        const rampStart = -3.35 + (across - 14.0) * 0.33
        if (across >= 12.0 && far >= rampStart) return '1'
        return '.'
    }).join('')).join('\n')
}

function readLayout(text: string, seed: number, palette: string): CavernLayout {
    const rows = text.trim().split(/\r?\n/).map(row => row.trim())
    if (!rows[0] || rows.length > 64 || rows[0].length > 64
        || rows.some(row => row.length !== rows[0].length || /[^.#~W0-9]/.test(row))) {
        throw new Error('Použij obdélníkovou mapu do 64 × 64 polí se znaky . # ~ W 0–9.')
    }
    const tiles = Array.from({length: rows[0].length}, (_, x) => rows.map((row): CavernTile => {
        const tile = row[x]
        if (tile === 'W') return 'WATER'
        return tile === '#' ? 'VOID' : tile === '~' ? 'DEPTHS' : tile === '.' ? 0 : Number(tile)
    }))
    if (!tiles.some(column => column.some(tile => typeof tile === 'number'))) throw new Error('Mapa potřebuje podlahu.')
    const [left, right = left] = palette.split(':').map(Number) as CavernBiome[]
    const xCenter = (tiles.length - 1) / 2, zCenter = (rows.length - 1) / 2
    const biomes = tiles.map((column, x) => column.map((_, z) => {
        const across = (x - xCenter - (z - zCenter)) * DIAGONAL
        const far = (x - xCenter + z - zCenter) * DIAGONAL
        return across > -3.1 + Math.sin(far * 0.39) * 2.45 + far * 0.16 ? right : left
    }))
    return {tiles, seed, biomes}
}

function getFloor(tiles: CavernLayout['tiles']) {
    const points: Vector3[] = []
    const min = new Vector3(Infinity, Infinity, Infinity)
    const max = new Vector3(-Infinity, -Infinity, -Infinity)
    for (let x = 0; x < tiles.length; x++) {
        for (let z = 0; z < tiles[x].length; z++) {
            const y = tiles[x][z]
            if (typeof y !== 'number') continue
            points.push(new Vector3(x, y, z))
            min.minimizeInPlaceFromFloats(x, y, z)
            max.maximizeInPlaceFromFloats(x, y, z)
        }
    }
    return {points, min, max, center: Vector3.Center(min, max)}
}

export function createIndoorPreview(
    scene: Scene,
    assetCamera: ArcRotateCamera,
    getCharacter: () => CharacterModel,
    setLighting: (active: boolean) => void,
    animateCharacter: (character: CharacterModel, mode: IndoorWalkAnimation) => void,
) {
    const controls = document.createElement('section')
    controls.hidden = true
    controls.innerHTML = `
        <label class="admin-utils__field">Biom
            <select id="indoorBiome">
                ${cavernBiomes.map(({name}, id) => `<option value="${id}">${name}</option>`).join('')}
                <option value="0:1">Rocky → Dark</option>
                <option value="0:2">Rocky → Ice</option>
                <option value="1:2">Dark → Ice</option>
                <option value="3:0">Limestone → Rocky</option>
                <option value="3:1">Limestone → Dark</option>
                <option value="3:2">Limestone → Ice</option>
            </select>
        </label>
        <label class="admin-utils__field">Detail
            <select id="indoorDetail"><option>HIGH</option><option>MEDIUM</option><option>LOW</option></select>
        </label>
        <label class="admin-utils__field">Seed
            <input id="indoorSeed" type="number" min="0" max="2147483647" step="1" value="97035">
        </label>
        <details class="admin-utils__section" open>
            <summary>Dekorativní pavučiny</summary>
            <label class="admin-utils__field"><input id="indoorWebs" type="checkbox" checked> Zobrazit pavučiny</label>
            <label class="admin-utils__field">Clustery
                <input id="indoorWebClusters" type="range" min="1" max="20" step="1" value="9">
                <output id="indoorWebClustersValue">9</output>
            </label>
            <label class="admin-utils__field">Velikost
                <input id="indoorWebScale" type="range" min="0.4" max="1.6" step="0.05" value="0.7">
                <output id="indoorWebScaleValue">0.70</output>
            </label>
            <label class="admin-utils__field">Hustota vláken
                <input id="indoorWebDensity" type="range" min="0.55" max="2" step="0.05" value="1.35">
                <output id="indoorWebDensityValue">1.35</output>
            </label>
        </details>
        <details class="admin-utils__section" open>
            <summary>Pavoučí hnízda</summary>
            <label class="admin-utils__field"><input id="indoorNests" type="checkbox" checked> Zobrazit hnízda</label>
            <label class="admin-utils__field">Kliknutí do jeskyně
                <select id="indoorNestSize">
                    <option value="0">Pohyb postavy</option>
                    ${DEMO_NESTS.map((_, i) => `<option value="${i + 1}">Umístit hnízdo ${i + 1}</option>`).join('')}
                </select>
            </label>
            <label class="admin-utils__field">Upravit hnízdo
                <select id="indoorNestAdjust">
                    <option value="-1">Další hnízdo</option>
                    ${DEMO_NESTS.map((_, i) => `<option value="${i}" ${i === DEMO_NESTS.length - 1 ? 'selected' : ''}>Ukázka ${i + 1}</option>`).join('')}
                </select>
            </label>
            <label class="admin-utils__field">Vzhled skořápky
                <select id="indoorNestTheme">
                    ${SPIDER_NEST_THEMES.map(theme => `<option value="${theme}">${NEST_THEME_LABELS[theme]}</option>`).join('')}
                </select>
            </label>
            <label class="admin-utils__field">Barva vajíček
                <select id="indoorNestColor">
                    <option value="">Náhodná</option>
                    ${SPIDER_NEST_COLORS.map((color, i) => `<option value="${color}">${['Slonová kost', 'Jantarová', 'Popelavá', 'Nefritová'][i]}</option>`).join('')}
                </select>
            </label>
            ${(['X', 'Y', 'Z'] as const).map(axis => `<label class="admin-utils__field">${axis}
                <input id="indoorNestOffset${axis}" type="number" step="0.01"
                    min="-${SPIDER_NEST_OFFSET_LIMIT}" max="${SPIDER_NEST_OFFSET_LIMIT}" value="0">
            </label>`).join('')}
            <button id="indoorNestThemes" type="button">Ukázat všech 5 presetů</button>
            <button id="indoorNestReset" type="button">Obnovit ukázková hnízda</button>
        </details>
        <details class="admin-utils__section" open>
            <summary>Hromady harampádí</summary>
            <label class="admin-utils__field"><input id="indoorTrashPiles" type="checkbox" checked> Zobrazit hromady</label>
            <label class="admin-utils__field">Kliknutí do jeskyně
                <select id="indoorTrashSize">
                    <option value="0">Umístění vypnuté</option>
                    ${DEMO_TRASH_PILES.map((_, i) => `<option value="${i + 1}">Umístit hromadu ${i + 1}</option>`).join('')}
                </select>
            </label>
            <button id="indoorTrashReset" type="button">Obnovit ukázkové hromady</button>
        </details>
        <details class="admin-utils__section">
            <summary>Mapa jeskyně</summary>
            <p><code>.</code> nebo <code>0–9</code> podlaha a výška · <code>#</code> WALLS · <code>~</code> DEPTHS · <code>W</code> WATER</p>
            <label class="admin-utils__field">Podklad
                <textarea id="indoorTiles" rows="12" wrap="off" spellcheck="false"></textarea>
            </label>
            <button id="indoorApply">Použít mapu</button>
            <button id="indoorRestore">Obnovit ukázku</button>
        </details>
        <button id="indoorFrame">Vycentrovat pohled</button>
        <p><output id="indoorStatus" aria-live="polite"></output></p>`
    const detail = controls.querySelector<HTMLSelectElement>('#indoorDetail')!
    const biome = controls.querySelector<HTMLSelectElement>('#indoorBiome')!
    const seed = controls.querySelector<HTMLInputElement>('#indoorSeed')!
    const showWebs = controls.querySelector<HTMLInputElement>('#indoorWebs')!
    const webClusters = controls.querySelector<HTMLInputElement>('#indoorWebClusters')!
    const webScale = controls.querySelector<HTMLInputElement>('#indoorWebScale')!
    const webDensity = controls.querySelector<HTMLInputElement>('#indoorWebDensity')!
    const webClustersValue = controls.querySelector<HTMLOutputElement>('#indoorWebClustersValue')!
    const webScaleValue = controls.querySelector<HTMLOutputElement>('#indoorWebScaleValue')!
    const webDensityValue = controls.querySelector<HTMLOutputElement>('#indoorWebDensityValue')!
    const tiles = controls.querySelector<HTMLTextAreaElement>('#indoorTiles')!
    const status = controls.querySelector<HTMLOutputElement>('#indoorStatus')!
    const showNests = controls.querySelector<HTMLInputElement>('#indoorNests')!
    const nestSize = controls.querySelector<HTMLSelectElement>('#indoorNestSize')!
    const nestColor = controls.querySelector<HTMLSelectElement>('#indoorNestColor')!
    const nestTheme = controls.querySelector<HTMLSelectElement>('#indoorNestTheme')!
    const nestAdjust = controls.querySelector<HTMLSelectElement>('#indoorNestAdjust')!
    const nestThemes = controls.querySelector<HTMLButtonElement>('#indoorNestThemes')!
    const showTrashPiles = controls.querySelector<HTMLInputElement>('#indoorTrashPiles')!
    const trashSize = controls.querySelector<HTMLSelectElement>('#indoorTrashSize')!
    const nestOffsetInputs = (['offsetX', 'offsetY', 'offsetZ'] as const).map(key =>
        [key, controls.querySelector<HTMLInputElement>(`#indoorNestOffset${key.at(-1)}`)!] as const)
    let demoNestAppearance = createDemoNestAppearance()
    let nextNestAppearance = {...defaultNestAppearance}
    const selectedNestAppearance = () => demoNestAppearance[Number(nestAdjust.value)] ?? nextNestAppearance
    const syncNestInputs = () => {
        const selected = selectedNestAppearance()
        for (const [key, input] of nestOffsetInputs) input.value = String(selected[key])
        nestTheme.value = selected.nestTheme
        nestColor.value = selected.nestColor ?? ''
        nestColor.disabled = selected.nestTheme !== 'Cavern'
    }
    syncNestInputs()
    const demo = demoTiles()
    tiles.value = demo
    let appliedTiles = tiles.value
    let layout = readLayout(appliedTiles, seed.valueAsNumber, biome.value)
    let floor = getFloor(layout.tiles)
    const stage = new TransformNode('indoorPreview', scene)
    stage.setEnabled(false)
    let cavern: RockyCavern | undefined
    let water: CavernWaterSurface | undefined
    const webPreview = new CavernWebDecorationPreview(stage)
    const nestPreview = new SpiderNestBatches(stage)
    const trashPreview = new TrashPileBatches(stage, 'scene')
    let placedNests: SpiderNestPlacement[] = []
    let placedTrashPiles: TrashPilePlacement[] = []
    const camera = new ArcRotateCamera('indoorPreviewCamera', -Math.PI * 0.75, 0.85, 32, cavePosition(0, 0), scene)
    camera.fov = 0.71
    camera.lowerRadiusLimit = 5
    camera.upperRadiusLimit = 100
    camera.lowerBetaLimit = 0.27
    camera.upperBetaLimit = 1.35
    camera.wheelDeltaPercentage = 0.052
    camera.panningSensibility = 55
    camera.mapPanning = true
    const saveColor = scene.clearColor.clone()
    const savePosition = Vector3.Zero()
    const characterPosition = Vector3.Zero()
    let previousShadows = scene.shadowsEnabled
    let litCharacter: CharacterModel | undefined
    let saveYaw = 0
    let walkHeightAt: ReturnType<RockyCavern['render']>['walkHeightAt'] | undefined
    let route: ReturnType<typeof findIndoorWalkPath> = []
    let nextWaypoint = 0
    let cavernHeightAt: ((x: number, z: number) => number | undefined) | undefined
    let cavernTriangles = 0
    let renderedWebClusters = 0
    const refreshNests = () => {
        if (!showNests.checked || !walkHeightAt || !cavernHeightAt) {
            nestPreview.dispose()
            return
        }
        const samples = appliedTiles === demo ? DEMO_NESTS.map(({x, z}, i): SpiderNestPlacement => ({
            x, z, metadata: {nestSize: i + 1, nestSeed: Math.floor(cavernWebRandom(layout.seed, x, z) * 0x100000000),
                ...demoNestAppearance[i]},
        })) : []
        nestPreview.render([...samples, ...placedNests], walkHeightAt, cavernHeightAt, (x, z) => layout.tiles[x]?.[z] === 'VOID',
            (x, z) => layout.biomes?.[Math.round(x)]?.[Math.round(z)])
    }
    const refreshTrashPiles = () => {
        const heightAt = cavernHeightAt, walkAt = walkHeightAt
        if (!showTrashPiles.checked || !heightAt || !walkAt) {
            trashPreview.dispose()
            return
        }
        const samples = appliedTiles === demo ? DEMO_TRASH_PILES.map(([x, z], i): TrashPilePlacement => ({
            x, z, metadata: {trashSize: i + 1, trashSeed: Math.floor(cavernWebRandom(layout.seed, i, 523) * 0x100000000)},
        })) : []
        trashPreview.render([...samples, ...placedTrashPiles], (x, z) => walkAt(x, z)
            ?? (typeof layout.tiles[Math.round(x)]?.[Math.round(z)] === 'number' ? heightAt(x, z) : undefined),
            (x, z) => layout.biomes?.[Math.round(x)]?.[Math.round(z)], detail.value as CavernDetail)
    }
    const updateStatus = () => {
        status.value = `${cavernTriangles.toLocaleString('cs-CZ')} trojúhelníků · ${renderedWebClusters} clusterů pavučin`
    }
    const refreshWebs = () => {
        webClustersValue.value = webClusters.value
        webScaleValue.value = webScale.valueAsNumber.toFixed(2)
        webDensityValue.value = webDensity.valueAsNumber.toFixed(2)
        if (cavernHeightAt && showWebs.checked) {
            renderedWebClusters = webPreview.render(layout, cavernHeightAt, {
                clusters: webClusters.valueAsNumber,
                scale: webScale.valueAsNumber,
                strandDensity: webDensity.valueAsNumber,
            })
        } else {
            webPreview.setEnabled(false)
            renderedWebClusters = 0
        }
        updateStatus()
    }
    let characterBiome: CavernBiome = 0
    const updateEnvironment = () => {
        characterBiome = layout.biomes?.[Math.round(characterPosition.x)]?.[Math.round(characterPosition.z)] ?? 0
        setSceneEnvironmentMap(scene, cavernBiomes[characterBiome].key)
        if (detail.value !== 'HIGH') litCharacter?.outfit?.environment?.reset()
    }
    const stopWalk = () => {
        if (route.length && litCharacter) animateCharacter(litCharacter, 'idle')
        route = []
        nextWaypoint = 0
    }
    const detachCharacter = () => {
        if (!litCharacter) return
        litCharacter.outfit?.environment?.reset()
        litCharacter.node.position.copyFrom(savePosition)
        if (litCharacter.model) litCharacter.model.rotation.y = saveYaw
        animateCharacter(litCharacter, 'restore')
        Lights.personalLight.parent = null
        litCharacter = undefined
        stopWalk()
    }
    const refreshCharacter = () => {
        if (controls.hidden) return
        const character = getCharacter()
        if (litCharacter !== character) {
            detachCharacter()
            savePosition.copyFrom(character.node.position)
            saveYaw = character.model?.rotation.y ?? 0
            litCharacter = character
            Lights.attachPersonalLight(character.node)
            animateCharacter(character, 'idle')
        }
        character.node.position.copyFrom(characterPosition)
        character.node.computeWorldMatrix(true)
        updateEnvironment()
        Lights.updateDayNightLighting()
        Lights.personalShadow.getShadowMap?.()?.resetRefreshCounter()
    }
    const walkFrame = () => {
        if (!litCharacter || !walkHeightAt || !route.length) return
        const dt = Math.min(scene.getEngine().getDeltaTime() / 1000, 0.05)
        let remaining = dt * WALK_SPEED
        let heading: number | undefined
        while (remaining > 0 && nextWaypoint < route.length) {
            const target = route[nextWaypoint]
            const dx = target.x - characterPosition.x, dz = target.z - characterPosition.z
            const distance = Math.hypot(dx, dz)
            const step = Math.min(distance, remaining)
            const x = distance <= remaining ? target.x : characterPosition.x + dx * step / distance
            const z = distance <= remaining ? target.z : characterPosition.z + dz * step / distance
            const height = walkHeightAt(x, z)
            if (height === undefined) { stopWalk(); break }
            characterPosition.set(x, height, z)
            if (distance > 0.001) heading = Math.atan2(-dz, dx)
            if (distance <= remaining) nextWaypoint++
            remaining -= step
        }
        if (heading !== undefined && litCharacter.model) {
            const yaw = litCharacter.model.rotation.y
            const difference = Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw))
            litCharacter.model.rotation.y += Math.max(-10 * dt, Math.min(10 * dt, difference))
        }
        litCharacter.node.position.copyFrom(characterPosition)
        litCharacter.node.computeWorldMatrix(true)
        updateEnvironment()
        if (scene.shadowsEnabled) Lights.personalShadow.getShadowMap?.()?.resetRefreshCounter()
        if (nextWaypoint === route.length) stopWalk()
    }
    let pointerObserver: Observer<PointerInfo> | null = null
    const onClick = ({event}: PointerInfo) => {
        const rock = cavern?.rock
        if (scene.activeCamera !== camera || event.button !== 0 || !litCharacter || !walkHeightAt || !rock) return
        const hit = scene.pick(scene.pointerX, scene.pointerY, mesh => mesh === rock, false, camera)?.pickedPoint
        if (!hit) return
        const height = walkHeightAt(hit.x, hit.z)
        if (height === undefined || Math.abs(height - hit.y) > 0.18) return
        const pileSize = Number(trashSize.value)
        if (pileSize > 0) {
            placedTrashPiles.push({x: hit.x, z: hit.z, metadata: {trashSize: pileSize,
                trashSeed: Math.floor(Math.random() * 0x100000000)}})
            showTrashPiles.checked = true
            refreshTrashPiles()
            return
        }
        const size = Number(nestSize.value)
        if (size > 0) {
            placedNests.push({x: hit.x, z: hit.z, metadata: {nestSize: size,
                nestSeed: Math.floor(Math.random() * 0x100000000), ...nextNestAppearance}})
            showNests.checked = true
            refreshNests()
            return
        }
        if (Math.hypot(hit.x - characterPosition.x, hit.z - characterPosition.z) < 0.04) {
            stopWalk()
            return
        }
        const path = findIndoorWalkPath(characterPosition, hit, layout.tiles, walkHeightAt)
        if (!path.length) return
        if (!route.length) animateCharacter(litCharacter, 'walk')
        route = path
        nextWaypoint = 0
    }
    const torches = DEMO_TORCHES.map(([across, far], index) => {
        const id = `cavernTorch${index}`
        const demoPosition = cavePosition(across, far)
        const light = new PointLight(id, demoPosition.clone(), scene)
        const power = index === 0 ? 20 : 23
        light.parent = stage
        light.diffuse = new Color3(1, 0.45, 0.15)
        light.specular = new Color3(1, 0.61, 0.31)
        light.intensity = power
        light.falloffType = Light.FALLOFF_GLTF
        light.range = 8.8
        return {demoPosition, power, lean: index === 0 ? -0.11 : 0.14, id, light}
    })
    scene.onBeforeRenderObservable.add(() => {
        if (controls.hidden) return
        walkFrame()
        if (detail.value === 'HIGH') litCharacter?.outfit?.environment?.update(characterBiome, scene.getEngine().getDeltaTime() / 1000)
        const t = performance.now() * 0.001
        for (const [index, {light, power}] of torches.entries()) {
            light.intensity = power * (1 + 0.091 * Math.sin(t * 7.3 + index * 9) + 0.042 * Math.sin(t * 17.1 + index))
        }
    })
    stage.onDisposeObservable.addOnce(() => {
        scene.onPointerObservable.remove(pointerObserver)
        webPreview.dispose()
        nestPreview.dispose()
        trashPreview.dispose()
    })

    const resetCamera = () => {
        camera.alpha = -Math.PI * 0.75
        camera.beta = 0.85
        if (appliedTiles === demo) {
            camera.target.set(CENTER, 0.78, CENTER)
            camera.radius = 30.71
        } else {
            camera.target.copyFrom(floor.center)
            camera.radius = Math.max(11, Vector3.Distance(floor.min, floor.max) * 1.03 + 3)
        }
        camera.inertialAlphaOffset = camera.inertialBetaOffset = camera.inertialRadiusOffset = 0
        camera.inertialPanningX = camera.inertialPanningY = 0
    }
    const removeSmoke = () => {
        for (const {id} of torches) StaticFireParticleManager.unregister(id)
    }
    const render = (resetPosition: boolean) => {
        const level = detail.value as CavernDetail
        cavern ??= new RockyCavern(stage)
        stopWalk()
        const surface = cavern.render(layout, level)
        const {heightAt} = surface
        cavernHeightAt = heightAt
        walkHeightAt = surface.walkHeightAt
        const isDemo = appliedTiles === demo
        const span = floor.max.subtract(floor.min)
        const placed: Vector3[] = []
        const placeOnFloor = (x: number, z: number, gap: number) => {
            let nearest: Vector3 | undefined, distance = Infinity
            for (const point of floor.points) {
                const score = (x - point.x) ** 2 + (z - point.z) ** 2
                if (score >= distance || placed.some(other => (point.x - other.x) ** 2 + (point.z - other.z) ** 2 < gap * gap)) continue
                nearest = point
                distance = score
            }
            if (nearest) placed.push(nearest)
            return nearest
        }
        const spawn = isDemo ? cavePosition(-3.7, 0.45)
            : placeOnFloor(floor.center.x - span.x * 0.10, floor.center.z + span.z * 0.09, 0)!
        const currentHeight = resetPosition ? undefined : walkHeightAt(characterPosition.x, characterPosition.z)
        if (currentHeight !== undefined) {
            characterPosition.y = currentHeight
        } else {
            let position = spawn
            let y = walkHeightAt(spawn.x, spawn.z)
            if (y === undefined) {
                let distance = Infinity
                for (const point of floor.points) {
                    const score = (point.x - spawn.x) ** 2 + (point.z - spawn.z) ** 2
                    if (score >= distance) continue
                    const height = walkHeightAt(point.x, point.z)
                    if (height === undefined) continue
                    distance = score
                    position = point
                    y = height
                }
            }
            characterPosition.set(position.x, y ?? heightAt(position.x, position.z) ?? position.y, position.z)
        }
        scene.shadowsEnabled = previousShadows && level !== 'LOW'
        const {rectangles, surfaceLevelAt} = getCavernWaterLayout(layout.tiles.length, layout.tiles[0].length, (x, z) => layout.tiles[x]?.[z])
        const pool = rectangles.length ? buildCavernWaterGeometry({
            positions: cavern.rock.getVerticesData(VertexBuffer.PositionKind)!,
            indices: cavern.rock.getIndices()!,
            surface: cavern.rock.getVerticesData('cavernSurface')!,
        }, surfaceLevelAt) : undefined
        if (pool?.indices.length) water ??= new CavernWaterSurface(stage)
        water?.render(pool?.indices.length ? [pool] : [], scene.shadowsEnabled)
        refreshCharacter()
        StaticFireBatches.clear()
        removeSmoke()
        for (const [i, {demoPosition, lean, id, light}] of torches.entries()) {
            const spot = isDemo ? demoPosition : placeOnFloor(
                floor.center.x + span.x * (i === 0 ? 0.16 : 0.34),
                floor.center.z - span.z * (i === 0 ? 0.17 : -0.27), i === 0 ? 1.5 : 6)
            light.setEnabled(!!spot)
            if (!spot) continue
            const y = heightAt(spot.x, spot.z) ?? 0
            const body = Matrix.Scaling(0.105, 1.22, 0.116).multiply(Matrix.RotationZ(lean))
                .setTranslationFromFloats(spot.x, y + 0.57, spot.z)
            StaticFireBatches.addTorch(body, MaterialEnum1.WOOD_1.uv)
            StaticFireBatches.addTorchFlame(body)
            const tip = Vector3.TransformCoordinates(new Vector3(0, 0.5, 0), body)
            light.position.copyFrom(tip).y += 0.34
            if (level === 'HIGH') StaticFireParticleManager.register(scene, id, {
                profile: 'wallTorch', x: tip.x, y: tip.y, z: tip.z,
                smokeHalfWidth: 0.155, smokeHalfDepth: 0.155, smokeMinY: 0.22, smokeMaxY: 0.29,
            })
        }
        StaticFireBatches.flush()
        StaticFireParticleManager.flush()
        cavernTriangles = cavern.rock.getTotalIndices() / 3
        refreshWebs()
        refreshNests()
        refreshTrashPiles()
        return cavern.rock
    }
    const update = (replaceMap = false) => {
        const value = seed.valueAsNumber
        if (!Number.isSafeInteger(value) || !seed.validity.valid) {
            status.value = 'Seed musí být celé číslo od 0 do 2147483647.'
            return
        }
        try {
            const text = replaceMap ? tiles.value : appliedTiles
            layout = readLayout(text, value, biome.value)
            appliedTiles = text
            if (replaceMap) {
                floor = getFloor(layout.tiles)
                placedNests = []
                placedTrashPiles = []
                for (const option of nestAdjust.options) option.disabled = option.value !== '-1' && appliedTiles !== demo
                nestThemes.disabled = appliedTiles !== demo
                if (appliedTiles !== demo) nestAdjust.value = '-1'
                syncNestInputs()
            }
            render(replaceMap)
            if (replaceMap) resetCamera()
        } catch (error) {
            status.value = error instanceof Error ? error.message : String(error)
        }
    }
    controls.querySelector<HTMLButtonElement>('#indoorApply')!.onclick = () => update(true)
    controls.querySelector<HTMLButtonElement>('#indoorRestore')!.onclick = () => { tiles.value = demo; update(true) }
    controls.querySelector<HTMLButtonElement>('#indoorFrame')!.onclick = resetCamera
    showWebs.onchange = refreshWebs
    showNests.onchange = refreshNests
    showTrashPiles.onchange = refreshTrashPiles
    nestAdjust.onchange = syncNestInputs
    nestSize.onchange = () => {
        if (nestSize.value === '0') return
        trashSize.value = '0'
        nestAdjust.value = '-1'
        syncNestInputs()
    }
    trashSize.onchange = () => {
        if (trashSize.value !== '0') nestSize.value = '0'
    }
    controls.querySelector<HTMLButtonElement>('#indoorTrashReset')!.onclick = () => {
        placedTrashPiles = []
        showTrashPiles.checked = true
        refreshTrashPiles()
    }
    const refreshEditedNest = () => {
        syncNestInputs()
        if (nestAdjust.value !== '-1') refreshNests()
    }
    nestTheme.onchange = () => {
        selectedNestAppearance().nestTheme = nestTheme.value as SpiderNestTheme
        refreshEditedNest()
    }
    nestColor.onchange = () => {
        selectedNestAppearance().nestColor = nestColor.value as SpiderNestColor || undefined
        refreshEditedNest()
    }
    for (const [key, input] of nestOffsetInputs) input.onchange = () => {
        const selected = selectedNestAppearance()
        Object.assign(selected, normalizeSpiderNestOffset({...selected, [key]: input.valueAsNumber}))
        refreshEditedNest()
    }
    nestThemes.onclick = () => {
        demoNestAppearance.forEach((nest, i) => { nest.nestTheme = DEMO_NEST_THEME_SHOWCASE[i] })
        showNests.checked = true
        syncNestInputs()
        refreshNests()
    }
    controls.querySelector<HTMLButtonElement>('#indoorNestReset')!.onclick = () => {
        placedNests = []
        demoNestAppearance = createDemoNestAppearance()
        nextNestAppearance = {...defaultNestAppearance}
        syncNestInputs()
        showNests.checked = true
        refreshNests()
    }
    webClusters.oninput = webScale.oninput = webDensity.oninput = refreshWebs
    biome.onchange = detail.onchange = seed.onchange = () => update()
    return {
        controls, refreshCharacter,
        setActive(active: boolean) {
            if (active === !controls.hidden) return
            controls.hidden = !active
            stage.setEnabled(active)
            if (!active) detachCharacter()
            setLighting(active)
            if (active) {
                previousShadows = scene.shadowsEnabled
                saveColor.copyFrom(scene.clearColor)
                scene.clearColor.set(0.014, 0.013, 0.014, 1)
                assetCamera.detachControl()
                scene.activeCamera = camera
                resetCamera()
                camera.attachControl(false, false, 2)
                Lights.addShadowCaster(render(true), true, false, false, true, undefined, false, false)
                pointerObserver = scene.onPointerObservable.add(onClick, PointerEventTypes.POINTERTAP | PointerEventTypes.POINTERDOUBLETAP)
            } else {
                scene.onPointerObservable.remove(pointerObserver)
                pointerObserver = null
                if (cavern) Lights.removeShadowCaster(cavern.rock)
                nestPreview.dispose()
                trashPreview.dispose()
                scene.shadowsEnabled = previousShadows
                scene.clearColor.copyFrom(saveColor)
                removeSmoke()
                camera.detachControl()
                scene.activeCamera = assetCamera
                assetCamera.attachControl(true)
            }
        },
    }
}
