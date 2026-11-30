import {
    ArcRotateCamera, Color3, Light, Matrix, Mesh, PointLight, Scene, TransformNode, Vector3,
} from '@babylonjs/core'
import type { CharacterModel } from '@/babylon/character/characterModel'
import { MaterialEnum1 } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { RockyCavern } from '@/babylon/world/rockyCavern'
import type { CavernDetail, CavernLayout, CavernTile } from '@/babylon/world/rockyCavernSurface'
import { StaticFireBatches } from '@/babylon/world/statics/staticFireBatches'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'

const CENTER = 18
const SIZE = 37
const DIAGONAL = Math.SQRT1_2
const DEMO_TORCHES = [[1.75, 0.15], [8.4, 6.2]] as const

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
        if (Math.min(ellipse(-2, 0, 12.8, 8.1), ellipse(6, 4.15, 8.9, 6.1),
            ellipse(3, -6.2, 7.8, 5.3)) > 1 + edge) return far < -8.7 && across < -0.7 ? '~' : '#'
        if (ellipse(-6.9, -5.5, 4.9, 3.9) < 1 + edge || ellipse(10.1, 0.05, 4.3, 3.7) < 1 - edge
            || ellipse(-12.4, -0.6, 2.25, 2.3) < 1) return '~'
        if (Math.min(ellipse(3.55, 1.25, 1.94, 1.47), ellipse(4.65, 1.38, 0.93, 1.45),
            ellipse(-9.9, 3.95, 1.65, 1.69), ellipse(7.85, -6, 1.41, 2.24)) < 1 + edge) return '#'
        if (far + across * 0.26 > 6.8) return '2'
        if (far + across * 0.26 > 4.65) return '1'
        return '.'
    }).join('')).join('\n')
}

function readLayout(text: string, seed: number): CavernLayout {
    const rows = text.trim().split(/\r?\n/).map(row => row.trim())
    if (!rows[0] || rows.length > 64 || rows[0].length > 64
        || rows.some(row => row.length !== rows[0].length || /[^.#~0-9]/.test(row))) {
        throw new Error('Použij obdélníkovou mapu do 64 × 64 polí se znaky . # ~ 0–9.')
    }
    const tiles = Array.from({length: rows[0].length}, (_, x) => rows.map((row): CavernTile => {
        const tile = row[x]
        return tile === '#' ? 'VOID' : tile === '~' ? 'DEPTHS' : tile === '.' ? 0 : Number(tile)
    }))
    if (!tiles.some(column => column.some(tile => typeof tile === 'number'))) throw new Error('Mapa potřebuje podlahu.')
    return {tiles, seed}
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
    ground: Mesh,
    getCharacter: () => CharacterModel,
    setLighting: (active: boolean) => void,
) {
    const controls = document.createElement('section')
    controls.hidden = true
    controls.innerHTML = `
        <label class="admin-utils__field">Biom
            <select><option value="rocky-cavern">Skalnatá jeskyně · rocky-cavern</option></select>
        </label>
        <label class="admin-utils__field">Detail
            <select id="indoorDetail"><option>HIGH</option><option>MEDIUM</option><option>LOW</option></select>
        </label>
        <label class="admin-utils__field">Seed
            <input id="indoorSeed" type="number" min="0" max="2147483647" step="1" value="97035">
        </label>
        <details class="admin-utils__section">
            <summary>Mapa jeskyně</summary>
            <p><code>.</code> nebo <code>0–9</code> podlaha a výška · <code>#</code> VOID · <code>~</code> DEPTHS</p>
            <label class="admin-utils__field">Podklad
                <textarea id="indoorTiles" rows="12" wrap="off" spellcheck="false"></textarea>
            </label>
            <button id="indoorApply">Použít mapu</button>
            <button id="indoorRestore">Obnovit ukázku</button>
        </details>
        <button id="indoorFrame">Vycentrovat pohled</button>
        <p><output id="indoorStatus" aria-live="polite"></output></p>`
    const detail = controls.querySelector<HTMLSelectElement>('#indoorDetail')!
    const seed = controls.querySelector<HTMLInputElement>('#indoorSeed')!
    const tiles = controls.querySelector<HTMLTextAreaElement>('#indoorTiles')!
    const status = controls.querySelector<HTMLOutputElement>('#indoorStatus')!
    const demo = demoTiles()
    tiles.value = demo
    let appliedTiles = tiles.value
    let layout = readLayout(appliedTiles, seed.valueAsNumber)
    let floor = getFloor(layout.tiles)
    const stage = new TransformNode('indoorPreview', scene)
    stage.setEnabled(false)
    let cavern: RockyCavern | undefined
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
    const detachCharacter = () => {
        if (!litCharacter) return
        litCharacter.node.position.copyFrom(savePosition)
        Lights.personalLight.parent = null
        litCharacter = undefined
    }
    const refreshCharacter = () => {
        if (controls.hidden) return
        const character = getCharacter()
        if (litCharacter !== character) {
            detachCharacter()
            savePosition.copyFrom(character.node.position)
            litCharacter = character
            Lights.attachPersonalLight(character.node)
        }
        character.node.position.copyFrom(characterPosition)
        character.node.computeWorldMatrix(true)
        Lights.updateDayNightLighting()
        Lights.personalShadow.getShadowMap?.()?.resetRefreshCounter()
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
        const t = performance.now() * 0.001
        for (const [index, {light, power}] of torches.entries()) {
            light.intensity = power * (1 + 0.091 * Math.sin(t * 7.3 + index * 9) + 0.042 * Math.sin(t * 17.1 + index))
        }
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
    const render = () => {
        const level = detail.value as CavernDetail
        cavern ??= new RockyCavern(stage)
        const heightAt = cavern.render(layout, level)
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
        const position = isDemo ? cavePosition(-3.7, 0.45)
            : placeOnFloor(floor.center.x - span.x * 0.10, floor.center.z + span.z * 0.09, 0)!
        characterPosition.set(position.x, heightAt(position.x, position.z) ?? position.y, position.z)
        scene.shadowsEnabled = previousShadows && level !== 'LOW'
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
        status.value = `${(cavern.rock.getTotalIndices() / 3).toLocaleString('cs-CZ')} trojúhelníků`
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
            layout = readLayout(text, value)
            appliedTiles = text
            if (replaceMap) floor = getFloor(layout.tiles)
            render()
            if (replaceMap) resetCamera()
        } catch (error) {
            status.value = error instanceof Error ? error.message : String(error)
        }
    }
    controls.querySelector<HTMLButtonElement>('#indoorApply')!.onclick = () => update(true)
    controls.querySelector<HTMLButtonElement>('#indoorRestore')!.onclick = () => { tiles.value = demo; update(true) }
    controls.querySelector<HTMLButtonElement>('#indoorFrame')!.onclick = resetCamera
    detail.onchange = seed.onchange = () => update()
    return {
        controls, refreshCharacter,
        setActive(active: boolean) {
            if (active === !controls.hidden) return
            controls.hidden = !active
            stage.setEnabled(active)
            if (!active) detachCharacter()
            setLighting(active)
            ground.setEnabled(!active)
            if (active) {
                previousShadows = scene.shadowsEnabled
                saveColor.copyFrom(scene.clearColor)
                scene.clearColor.set(0.014, 0.013, 0.014, 1)
                assetCamera.detachControl()
                scene.activeCamera = camera
                resetCamera()
                camera.attachControl(false, false, 2)
                Lights.addShadowCaster(render(), true, false, false, true, undefined, false, false)
            } else {
                if (cavern) Lights.removeShadowCaster(cavern.rock)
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
