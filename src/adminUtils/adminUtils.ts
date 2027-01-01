import '@/babylon/installModelAssetUrls'
import '@babylonjs/loaders/glTF'
import { ArcRotateCamera, Color3, Color4, DirectionalLight, DynamicTexture, Engine, HemisphericLight, MeshBuilder, Scene, StandardMaterial, Texture, Vector3 } from '@babylonjs/core'
import { ADMIN_UTILS_STORAGE_KEY, createPreviewCharacter } from './previewCharacter'
import { WeaponsCodebookData } from '@game/character/items/codebook/weaponsCodebook'
import { characterAutoAttackCooldown } from '@game/game/mechanics/constants'
import { startPreviewAttack } from './previewAttack'
import { HUMAN_ANIMATION_SPEED } from '@/babylon/character/humanModelRig'
import type { CharacterModel } from '@/babylon/character/characterModel'
import './styles.css'
import { ARMOR_WEATHERING_DEFAULT_STRENGTH, ARMOR_WEATHERING_PRESETS, type ArmorWeatheringSettings } from '@/babylon/item/armorWeathering'
import {
    PREVIEW_ANIMATIONS, meleeAttackAnimations, defaultSlotSelections, slotSelections, defaultMaterialSelections,
    slotMaterialSelections, getMaterialOptionsForSlot, populateMaterialSelect, slotOptions, armorSets, armorSlots,
} from './previewEquipmentOptions'
import { createShell, createEquipmentControls, installAppearanceControls } from './previewControls'

export type PreviewSlot = 'body' | 'head' | 'pauldrons' | 'legs' | 'shield' | 'weapon'
type PreviewBodyVariant = 'male' | 'female'
let previewBodyVariant: PreviewBodyVariant = 'male'
export type PreviewAnimation = 'idle' | 'walk' | 'run' | 'combatIdle' | 'combatIdleTwoHanded' | 'slash' | 'jab' | 'leftSlash' | 'rightSlash' | 'highJab' | 'slash2' | 'bowAim' | 'greatAxeAttack' | 'oreMining' | 'twoHandedSwordAttack' | 'twoHandedSwordAttack2' | 'death' | 'getUp' | 'groundSitDown' | 'groundStandUp'
interface AdminUtilsSettings {
    bodyVariant: PreviewBodyVariant
    equipment: Record<PreviewSlot, number | null>
    materials: Record<PreviewSlot, number>
    animation: PreviewAnimation
    animationLoop: boolean
    armorWeathering: string
    armorWeatheringStrength: number
}

function loadAdminUtilsSettings(): AdminUtilsSettings {
    const settings: AdminUtilsSettings = {
        bodyVariant: 'male',
        equipment: { ...defaultSlotSelections },
        materials: { ...defaultMaterialSelections },
        animation: 'idle',
        animationLoop: true,
        armorWeathering: ARMOR_WEATHERING_PRESETS[0].id,
        armorWeatheringStrength: ARMOR_WEATHERING_DEFAULT_STRENGTH * 100,
    }

    try {
        const storedValue = localStorage.getItem(ADMIN_UTILS_STORAGE_KEY)
        if (storedValue == null) return settings

        const stored = JSON.parse(storedValue) as Partial<AdminUtilsSettings> & { materialVariant?: number }
        if (stored.bodyVariant === 'female') settings.bodyVariant = 'female'
        ;(Object.keys(slotOptions) as PreviewSlot[]).forEach((slot) => {
            const storedModelId = stored.equipment?.[slot]
            if (storedModelId !== undefined && slotOptions[slot].some((option) => option.value === storedModelId)) {
                settings.equipment[slot] = storedModelId
            }
            const storedMaterial = stored.materials?.[slot] ?? stored.materialVariant
            if (getMaterialOptionsForSlot(slot, settings.equipment[slot]).some((option) => option.value === storedMaterial)) {
                settings.materials[slot] = storedMaterial!
            }
        })
        if (PREVIEW_ANIMATIONS.includes(stored.animation as PreviewAnimation)) {
            settings.animation = stored.animation as PreviewAnimation
        }
        if (typeof stored.animationLoop === 'boolean') settings.animationLoop = stored.animationLoop
        const preset = ARMOR_WEATHERING_PRESETS.find(option => option.id === stored.armorWeathering)
        if (preset) settings.armorWeathering = preset.id
        if (typeof stored.armorWeatheringStrength === 'number' && Number.isFinite(stored.armorWeatheringStrength)) {
            settings.armorWeatheringStrength = Math.max(0, Math.min(100, stored.armorWeatheringStrength))
        }
    } catch (error) {
        console.warn('Stored admin utils settings could not be loaded:', error)
    }

    return settings
}

function saveAdminUtilsSettings(choices: Pick<AdminUtilsSettings, 'animationLoop' | 'armorWeathering' | 'armorWeatheringStrength'> & { animation: string }) {
    try {
        localStorage.setItem(ADMIN_UTILS_STORAGE_KEY, JSON.stringify({
            equipment: slotSelections,
            materials: slotMaterialSelections,
            bodyVariant: previewBodyVariant,
            ...choices,
        }))
    } catch (error) {
        console.warn('Admin utils settings could not be saved:', error)
    }
}

function setEquipmentSlot(model: CharacterModel, slot: PreviewSlot, modelId: number | null, materialIndex: number) {
    const modelSlots: Record<PreviewSlot, string> = {
        body: 'BODY',
        head: 'HEAD',
        pauldrons: 'PAULDRONS',
        legs: 'LEGS',
        shield: 'L_HAND',
        weapon: 'R_HAND',
    }

    model.removeEquippedItem(modelSlots[slot])
    slotSelections[slot] = modelId
    if (modelId == null) return

    switch (slot) {
        case 'body':
            model.assignArmor(modelId, materialIndex)
            break
        case 'head':
            model.assignHelmet(modelId, materialIndex)
            break
        case 'pauldrons':
            model.assignLeftPauldron(modelId, materialIndex)
            model.assignRightPauldron(modelId, materialIndex)
            break
        case 'legs':
            if (!model.outfit?.apply('equipment', modelId, materialIndex)) throw new Error(`Missing wardrobe model ${modelId}`)
            break
        case 'shield':
            model.assignShield(modelId, materialIndex)
            break
        case 'weapon':
            model.assignWeapon(modelId, materialIndex)
            break
    }
}

function isAttackAnimation(name: string) {
    return meleeAttackAnimations.has(name) || name === 'bowAim'
}

function playAnimation(model: CharacterModel, animationName: string, loop = true, timing?: HTMLOutputElement) {
    model.resetAnimationBlend()
    const animations = {
        idle: model.idleAnim,
        walk: model.walkAnim,
        run: model.runAnim,
        combatIdle: model.combatIdleAnim,
        combatIdleTwoHanded: model.combatIdleTwoHandedAnim,
        slash: model.slashAnim,
        jab: model.jabAnim,
        leftSlash: model.leftSlashAnim,
        rightSlash: model.rightSlashAnim,
        highJab: model.highJabAnim,
        slash2: model.slashAnim2,
        bowAim: model.bowAimAnim,
        greatAxeAttack: model.greatAxeAttackAnim,
        oreMining: model.oreMiningAnim,
        twoHandedSwordAttack: model.twoHandedSwordAttackAnim,
        twoHandedSwordAttack2: model.twoHandedSwordAttackAnim2,
        death: model.deathAnim,
        getUp: model.getUpAnim,
        groundSitDown: model.groundSitDownAnim,
        groundStandUp: model.groundStandUpAnim,
    }
    Object.values(animations).forEach((animation) => animation?.stop(true))
    model.actualAnim = undefined
    const animation = animations[animationName as keyof typeof animations]
    if (timing) timing.hidden = !isAttackAnimation(animationName)
    if (animation && isAttackAnimation(animationName)) {
        const weapon = WeaponsCodebookData.find(entry => entry.modelId === model.weaponEquipItem?.type.id)
        if (timing) timing.value = `Interval AA · ${characterAutoAttackCooldown(weapon?.speed)} ms`
        if (animation === model.bowAimAnim) model.actualAnim = animation
        else {
            model.actualAnim = weapon?.handsRequired === 2 ? model.combatIdleTwoHandedAnim : model.combatIdleAnim
            model.actualAnim?.start(true)
        }
        const advance = startPreviewAttack(model, animation, weapon)
        return (dt: number) => advance(dt, loop)
    }
    const speed = animationName === 'combatIdleTwoHanded' ? HUMAN_ANIMATION_SPEED.combatIdle
        : HUMAN_ANIMATION_SPEED[animationName as keyof typeof HUMAN_ANIMATION_SPEED] ?? HUMAN_ANIMATION_SPEED.idle
    animation?.start(loop, speed)
    model.actualAnim = animation
}

export async function mountAdminUtils() {
    const root = document.querySelector<HTMLElement>('#appWrapper')
    if (!root) throw new Error('Missing #appWrapper element')

    const savedSettings = loadAdminUtilsSettings()
    Object.assign(slotSelections, savedSettings.equipment)
    Object.assign(slotMaterialSelections, savedSettings.materials)
    document.title = 'Admin Utils · Darkenlight'
    createShell(root)
    createEquipmentControls(root.querySelector('#adminUtilsEquipment')!)

    const canvas = root.querySelector<HTMLCanvasElement>('#adminUtilsCanvas')!
    const status = root.querySelector<HTMLElement>('#adminUtilsStatus')!
    const animationSelect = root.querySelector<HTMLSelectElement>('#adminUtilsAnimation')!
    const animationLoop = root.querySelector<HTMLInputElement>('#adminUtilsAnimationLoop')!
    const weatheringSelect = root.querySelector<HTMLSelectElement>('#adminUtilsArmorWeathering')!
    const weatheringStrength = root.querySelector<HTMLInputElement>('#adminUtilsArmorWeatheringStrength')!
    const weatheringValue = root.querySelector<HTMLOutputElement>('#adminUtilsArmorWeatheringValue')!
    const setSelect = root.querySelector<HTMLSelectElement>('#adminUtilsArmorSet')!
    const setMaterial = root.querySelector<HTMLSelectElement>('#adminUtilsArmorMaterial')!
    const equipmentSelects = Array.from(root.querySelectorAll<HTMLSelectElement>('[data-slot]'))
    const materialSelects = Array.from(root.querySelectorAll<HTMLSelectElement>('[data-material-slot]'))
    animationSelect.value = savedSettings.animation
    animationLoop.checked = savedSettings.animationLoop
    weatheringSelect.value = savedSettings.armorWeathering
    weatheringStrength.valueAsNumber = savedSettings.armorWeatheringStrength
    weatheringValue.value = `${weatheringStrength.value} %`
    const saveSettings = () => saveAdminUtilsSettings({
        animation: animationSelect.value, animationLoop: animationLoop.checked,
        armorWeathering: weatheringSelect.value, armorWeatheringStrength: weatheringStrength.valueAsNumber,
    })
    const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true })
    const scene = new Scene(engine)
    scene.clearColor = new Color4(0.055, 0.082, 0.105, 1)

    // Renderer is initialized as the root of the existing game module graph.
    // Nothing is mounted and Connector.initialize() is never called here.
    const { Renderer } = await import('@/babylon/scene/renderer')
    const { restoreSceneEnvironmentTexture } = await import('@/babylon/scene/environmentMaps')
    Renderer.scene = scene
    const [
        { CharacterModel },
        { EquipManager },
        { WeaponsCbManager },
        { Materials },
        { Lights },
        { AudioManager },
        { getPersonalLightRange },
        { Settings, GAME_SETTINGS_STORAGE_KEY, clampBrightness, resolveDeviceType },
        { preloadCharacterEquipmentFitting },
    ] = await Promise.all([
        import('@/babylon/character/characterModel'),
        import('@/babylon/item/equipManager'),
        import('@/babylon/item/codebook/weaponModelsCb'),
        import('@/babylon/materials'),
        import('@/babylon/scene/lights'),
        import('@/babylon/audio/audioManager'),
        import('@/babylon/scene/lighting/lightConfig'),
        import('@/settings/settings'),
        import('@/babylon/character/characterEquipmentFitting'),
    ])

    const camera = new ArcRotateCamera('adminUtilsCamera', -Math.PI / 2, Math.PI / 2.35, 3.45, new Vector3(0, 1.05, 0), scene)
    camera.lowerRadiusLimit = 1.8
    camera.upperRadiusLimit = 9
    camera.lowerBetaLimit = 0.35
    camera.upperBetaLimit = Math.PI / 2.02
    camera.wheelPrecision = 45
    camera.panningSensibility = 0
    camera.attachControl(canvas, true)

    AudioManager.loadCombatSounds(scene)
    AudioManager.setGlobalVolume(Settings.volume)
    Lights.initialize(scene)
    Materials.initialize(scene)
    const setPreviewTime = (phase: number) => Lights.synchronizeDayNightCycle({
        phase,
        day: 1,
        cycleDurationMs: Lights.dayNightCycleDurationMs,
        paused: true,
    })
    setPreviewTime(0.5)
    Lights.sunLight.intensity = 2.2

    const fillLight = new HemisphericLight('adminUtilsFillLight', Vector3.Up(), scene)
    fillLight.diffuse = Color3.White()
    fillLight.groundColor = new Color3(0.18, 0.18, 0.18)
    fillLight.specular = new Color3(0.08, 0.08, 0.08)
    fillLight.intensity = 0.85

    const backLight = new DirectionalLight('adminUtilsBackLight', new Vector3(0.35, -0.45, -0.82), scene)
    backLight.diffuse = Color3.White()
    backLight.specular = new Color3(0.12, 0.12, 0.12)
    backLight.intensity = 1.4

    const setTerrainLighting = (active: boolean) => {
        Lights.setTerrainSunShadows(active)
        setPreviewTime(active ? 17.75 / 24 : 0.5)
        fillLight.intensity = active ? 0.55 : 0.85
        backLight.intensity = active ? 0 : 1.4
        const sun = Lights.sunLight
        if (!active) {
            sun.intensity = 2.2
            return
        }
        // Keep the sunset azimuth with oblique light for inspecting the normals.
        const elevation = 28 * Math.PI / 180
        const {direction, position} = sun
        const horizontal = Math.cos(elevation) / Math.hypot(direction.x, direction.z)
        direction.set(direction.x * horizontal, -Math.sin(elevation), direction.z * horizontal)
        direction.scaleToRef(-position.length(), position)
        sun.intensity *= 6.5
        Color3.LerpToRef(sun.diffuse, Color3.White(), 0.65, sun.diffuse)
        sun.specular.copyFrom(sun.diffuse)
    }

    let previewEnvironment: ReturnType<typeof Renderer.createEnvironmentTexture> | undefined
    const getPreviewEnvironment = () => previewEnvironment ??= Renderer.createEnvironmentTexture(scene)
    let previousEnvironment = scene.environmentTexture
    let previousBrightness = Settings.brightness
    let previousLightRange = Lights.personalLight.range
    let previousShadowMaxZ = Lights.personalLight.shadowMaxZ
    const setIndoorLighting = (active: boolean) => {
        if (active) {
            previousEnvironment = scene.environmentTexture
            previousBrightness = Settings.brightness
            previousLightRange = Lights.personalLight.range
            previousShadowMaxZ = Lights.personalLight.shadowMaxZ
            try {
                const saved = JSON.parse(localStorage.getItem(GAME_SETTINGS_STORAGE_KEY) ?? '{}')
                Settings.brightness = clampBrightness(parseFloat(saved?.brightness))
                Lights.personalLight.range = getPersonalLightRange(resolveDeviceType(saved?.deviceType))
                Lights.personalLight.shadowMaxZ = Lights.personalLight.range
            } catch { /* Use the current settings if storage is unavailable. */ }
        } else {
            restoreSceneEnvironmentTexture(scene, previousEnvironment)
            Settings.brightness = previousBrightness
            Lights.personalLight.range = previousLightRange
            Lights.personalLight.shadowMaxZ = previousShadowMaxZ
        }
        Lights.setIndoor(active)
        fillLight.setEnabled(!active)
        backLight.setEnabled(!active)
        if (!active) setTerrainLighting(false)
    }

    const setStaticLighting = (phase?: number) => {
        if (phase === undefined) {
            scene.environmentTexture = null
            scene.fogMode = Scene.FOGMODE_NONE
            scene.imageProcessingConfiguration.exposure = 1
            setTerrainLighting(false)
            return
        }
        scene.environmentTexture = getPreviewEnvironment()
        scene.fogMode = Scene.FOGMODE_LINEAR
        scene.imageProcessingConfiguration.exposure = 1.2
        fillLight.intensity = backLight.intensity = 0
        Lights.setTerrainSunShadows(true)
        setPreviewTime(phase)
        // Center the directional shadow volume on the four preview plots.
        Lights.sunLight.position.addInPlaceFromFloats(31.5, 0, 31.5)
    }

    const ground = MeshBuilder.CreateGround('adminUtilsGrass', { width: 12, height: 12, subdivisions: 2 }, scene)
    const grassMaterial = new StandardMaterial('adminUtilsGrassMaterial', scene)
    const grassTexture = new DynamicTexture('adminUtilsGrassTexture', 64, scene, false, Texture.NEAREST_SAMPLINGMODE)
    const grassContext = grassTexture.getContext()
    grassContext.fillStyle = '#294d21'
    grassContext.fillRect(0, 0, 64, 64)
    for (let index = 0; index < 180; index++) {
        const x = (index * 29) % 64
        const y = (index * 47) % 64
        grassContext.fillStyle = index % 3 === 0 ? '#3d662e' : index % 3 === 1 ? '#1d3e1a' : '#52783a'
        grassContext.fillRect(x, y, 1, 2 + (index % 3))
    }
    grassTexture.update()
    grassTexture.wrapU = Texture.WRAP_ADDRESSMODE
    grassTexture.wrapV = Texture.WRAP_ADDRESSMODE
    grassTexture.uScale = 12
    grassTexture.vScale = 12
    grassMaterial.diffuseTexture = grassTexture
    grassMaterial.diffuseColor = new Color3(0.72, 0.82, 0.68)
    grassMaterial.specularColor = new Color3(0.03, 0.05, 0.02)
    ground.material = grassMaterial
    ground.receiveShadows = true

    try {
        await EquipManager.initializeArmors(scene)
        await WeaponsCbManager.initMelee(EquipManager.itemTypes, scene)
        let model: CharacterModel
        const weatheringMode = () => ARMOR_WEATHERING_PRESETS.find(preset => preset.id === weatheringSelect.value)?.mode ?? 0
        const weathering: ArmorWeatheringSettings = {
            mode: weatheringMode(),
            strength: weatheringStrength.valueAsNumber / 100,
            isEnabled: () => model?.node.isEnabled() ?? false,
        }
        weatheringSelect.addEventListener('change', () => {
            weathering.mode = weatheringMode()
            weatheringStrength.disabled = weathering.mode === 0
            saveSettings()
        })
        weatheringStrength.addEventListener('input', () => {
            weathering.strength = weatheringStrength.valueAsNumber / 100
            weatheringValue.value = `${weatheringStrength.value} %`
            saveSettings()
        })
        // Use the same containers, skeleton, fitted equipment and material
        // atlases as the game. Keep preview effects local to this scene.
        const createModel = async (gender: 'M' | 'F') => {
            await preloadCharacterEquipmentFitting(scene, gender, weathering)
            const character = await CharacterModel.create(createPreviewCharacter(gender), true, { renderHelmet: true })
            if (!character.model || !character.skeleton || !character.outfit) throw new Error('Character preview did not initialize')
            return character
        }
        model = await createModel('M')
        const previewModels: Partial<Record<PreviewBodyVariant, CharacterModel>> = { male: model }
        model.node.rotation.y = Math.PI / 2

        ;(Object.keys(slotSelections) as PreviewSlot[]).forEach((slot) => {
            setEquipmentSlot(model, slot, slotSelections[slot], slotMaterialSelections[slot] - 1)
        })
        const refreshHair: Partial<Record<PreviewBodyVariant, () => void>> = {
            male: await installAppearanceControls(root, model),
        }

        await Promise.all(model.model!.getChildMeshes().map((mesh) => Lights.warmLocalPlayerLightMaterial(mesh)))
        scene.meshes.forEach((mesh) => {
            if (mesh.material == null) return
            if (!mesh.lightSources.includes(fillLight)) mesh.lightSources.push(fillLight)
            if (!mesh.lightSources.includes(backLight)) mesh.lightSources.push(backLight)
            mesh._markSubMeshesAsLightDirty()
        })

        const refreshMaterial = (slot: PreviewSlot) => {
            const select = root.querySelector<HTMLSelectElement>(`[data-material-slot="${slot}"]`)!
            populateMaterialSelect(select, slot)
            select.disabled = slotSelections[slot] == null
        }
        const refreshSet = () => {
            setSelect.value = Object.entries(armorSets).find(([, set]) =>
                armorSlots.every(slot => slotSelections[slot] === set[slot]))?.[0] ?? ''
            const worn = armorSlots.filter(slot => slotSelections[slot] != null)
            const first = worn[0]
            const options = first && getMaterialOptionsForSlot(first)
            const compatible = options && worn.every(slot => getMaterialOptionsForSlot(slot) === options)
            setMaterial.disabled = !compatible
            const mixed = new Option(compatible ? 'Různé' : '—', '')
            mixed.disabled = true
            setMaterial.replaceChildren(mixed)
            if (compatible) {
                for (const {value, label} of options) setMaterial.add(new Option(label, String(value)))
            }
            setMaterial.value = compatible && worn.every(slot => slotMaterialSelections[slot] === slotMaterialSelections[first])
                ? String(slotMaterialSelections[first]) : ''
        }
        materialSelects.forEach(select => refreshMaterial(select.dataset.materialSlot as PreviewSlot))
        refreshSet()

        const replay = document.createElement('button')
        replay.textContent = 'Přehrát znovu'
        const hit = document.createElement('button')
        hit.textContent = 'Simulovat zásah'
        hit.onclick = () => model.playHitReaction()
        const timing = document.createElement('output')
        timing.hidden = true
        animationSelect.parentElement!.append(timing)
        animationLoop.parentElement!.after(replay, hit)
        let advanceLoop: ReturnType<typeof playAnimation>
        const play = () => {
            advanceLoop = playAnimation(model, animationSelect.value, animationLoop.checked, timing)
        }
        replay.onclick = play
        animationLoop.onchange = () => {
            play()
            saveSettings()
        }

        const changeEquipmentSlot = (slot: PreviewSlot, value: number | null) => {
            const options = getMaterialOptionsForSlot(slot, value)
            if (!options.some(option => option.value === slotMaterialSelections[slot])) {
                slotMaterialSelections[slot] = options[0].value
            }
            setEquipmentSlot(model, slot, value, slotMaterialSelections[slot] - 1)
            const select = equipmentSelects.find(control => control.dataset.slot === slot)!
            select.value = value?.toString() ?? ''
            if (slot === 'head') refreshHair[previewBodyVariant]?.()
            refreshMaterial(slot)
        }
        const commitSelection = () => {
            refreshSet()
            saveSettings()
        }
        equipmentSelects.forEach(select => {
            const slot = select.dataset.slot as PreviewSlot
            select.addEventListener('change', () => {
                changeEquipmentSlot(slot, select.value === '' ? null : Number(select.value))
                if (slot === 'weapon' && isAttackAnimation(animationSelect.value)) play()
                commitSelection()
            })
        })

        materialSelects.forEach(select => {
            select.addEventListener('change', () => {
                const slot = select.dataset.materialSlot as PreviewSlot
                slotMaterialSelections[slot] = Number(select.value)
                setEquipmentSlot(model, slot, slotSelections[slot], slotMaterialSelections[slot] - 1)
                commitSelection()
            })
        })
        setSelect.addEventListener('change', () => {
            const set = armorSets[setSelect.value as keyof typeof armorSets]
            const material = slotMaterialSelections.body
            for (const slot of armorSlots) {
                if (set[slot] != null) slotMaterialSelections[slot] = material
                changeEquipmentSlot(slot, set[slot])
            }
            commitSelection()
        })
        setMaterial.addEventListener('change', () => {
            for (const slot of armorSlots) {
                if (slotSelections[slot] == null) continue
                slotMaterialSelections[slot] = Number(setMaterial.value)
                changeEquipmentSlot(slot, slotSelections[slot])
            }
            commitSelection()
        })
        setSelect.disabled = false

        const { installAssetPreview } = await import('./assetPreview')
        const { createWeaponEffectsPreview } = await import('./weaponEffectsPreview')
        const weaponEffects = createWeaponEffectsPreview(scene, camera, () => model, play, modelId => {
            changeEquipmentSlot('weapon', modelId)
            saveSettings()
        })
        const refreshIndoorCharacter = await installAssetPreview(root, scene, camera, ground, () => model,
            setTerrainLighting, setStaticLighting, setIndoorLighting, (character, mode) => {
                advanceLoop = mode === 'restore' ? playAnimation(character, animationSelect.value, animationLoop.checked, timing)
                    : playAnimation(character, mode)
            }, weaponEffects)
        const bodyVariantSelect = root.querySelector<HTMLSelectElement>('#adminUtilsBodyVariant')!
        const switchBodyVariant = async (variant: PreviewBodyVariant) => {
            if (variant === previewBodyVariant) return
            bodyVariantSelect.disabled = true
            try {
                let next = previewModels[variant]
                if (!next) {
                    next = await createModel('F')
                    refreshHair[variant] = await installAppearanceControls(root, next)
                    previewModels[variant] = next
                }
                const visible = model.node.isEnabled()
                next.node.parent = model.node.parent
                next.node.rotation.copyFrom(model.node.rotation)
                advanceLoop = undefined
                model.resetAnimationBlend()
                model.actualAnim?.stop()
                model.node.setEnabled(false)
                model.equipSet.forEach(item => EquipManager.removeEquippedItem(item))
                model = next
                previewBodyVariant = variant
                model.node.setEnabled(visible)
                refreshIndoorCharacter()
                model.equipSet.forEach(item => EquipManager.addEquippedItem(item))
                ;(Object.keys(slotSelections) as PreviewSlot[]).forEach(slot => {
                    setEquipmentSlot(model, slot, slotSelections[slot], slotMaterialSelections[slot] - 1)
                })
                root.querySelectorAll<HTMLElement>('[data-appearance-gender]').forEach(panel => { panel.hidden = panel.dataset.appearanceGender !== (variant === 'female' ? 'F' : 'M') })
                refreshHair[variant]?.()
                if (!visible) model.equipSet.forEach(item => EquipManager.removeEquippedItem(item))
                await Promise.all(model.model!.getChildMeshes().map(mesh => Lights.warmLocalPlayerLightMaterial(mesh)))
                // Detached heads and equipment use source meshes outside the body hierarchy.
                if (!Lights.indoor) scene.meshes.forEach(mesh => {
                    if (mesh.material == null) return
                    if (!mesh.lightSources.includes(fillLight)) mesh.lightSources.push(fillLight)
                    if (!mesh.lightSources.includes(backLight)) mesh.lightSources.push(backLight)
                    mesh._markSubMeshesAsLightDirty()
                })
                if (weaponEffects.isActive()) weaponEffects.refreshCharacter()
                else if (!Lights.indoor) play()
                bodyVariantSelect.value = variant
                saveSettings()
            } finally {
                bodyVariantSelect.value = previewBodyVariant
                bodyVariantSelect.disabled = false
            }
        }
        bodyVariantSelect.addEventListener('change', () => {
            void switchBodyVariant(bodyVariantSelect.value as PreviewBodyVariant).catch(error => {
                console.error('Character preview switch failed:', error)
                status.textContent = 'Model se nepodařilo přepnout. Podrobnosti jsou v konzoli.'
                status.classList.remove('admin-utils__status--hidden')
                status.classList.add('admin-utils__status--error')
            })
        })
        await switchBodyVariant(savedSettings.bodyVariant)
        bodyVariantSelect.disabled = false
        animationSelect.disabled = false
        animationLoop.disabled = false
        weatheringSelect.disabled = false
        weatheringStrength.disabled = weathering.mode === 0
        equipmentSelects.forEach(select => { select.disabled = false })
        if (!Lights.indoor && !weaponEffects.isActive()) play()
        animationSelect.addEventListener('change', () => {
            play()
            saveSettings()
        })

        status.textContent = 'Model připraven'
        status.classList.add('admin-utils__status--ready')
        window.setTimeout(() => status.classList.add('admin-utils__status--hidden'), 1200)

        scene.onBeforeRenderObservable.add(() => {
            const dt = Math.min(0.1, engine.getDeltaTime() / 1000)
            if (advanceLoop && weaponEffects.isActive()) {
                advanceLoop = undefined
                model.resetAnimationBlend()
            }
            advanceLoop?.(dt)
            if (model.model) model.worldMatrix.copyFrom(model.model.computeWorldMatrix(true))
            model.skeleton?.prepare()
            weaponEffects.onFrame(Date.now(), dt)
            EquipManager.onFrame()
        })
        engine.runRenderLoop(() => scene.render())
    } catch (error) {
        console.error('Admin character preview failed to initialize:', error)
        status.textContent = 'Model se nepodařilo načíst. Podrobnosti jsou v konzoli.'
        status.classList.add('admin-utils__status--error')
    }

    const resize = () => engine.resize()
    window.addEventListener('resize', resize)
    window.addEventListener('pagehide', () => {
        window.removeEventListener('resize', resize)
        engine.dispose()
    }, { once: true })
}
