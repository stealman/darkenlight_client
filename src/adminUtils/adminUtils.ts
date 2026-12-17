import '@/babylon/installModelAssetUrls'
import '@babylonjs/loaders/glTF'
import { ArcRotateCamera, Color3, Color4, DirectionalLight, DynamicTexture, Engine, HemisphericLight, Matrix, MeshBuilder, Quaternion, Scene, SceneLoader, StandardMaterial, Texture, Vector3 } from '@babylonjs/core'
import { ADMIN_UTILS_STORAGE_KEY, createPreviewCharacter } from './previewCharacter'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { HUMAN_ANIMATION_SPEED, HUMAN_MODEL_FILE } from '@/babylon/character/humanModelRig'
import type { CharacterModel } from '@/babylon/character/characterModel'
import { isLeatherArmorModelId } from '@game/character/items/codebook/armorsCodebook'
import './styles.css'
import { bindPreviewEquipment, bindPreviewWeapon, getPreviewPairedModifiers } from './equipmentModifierConfig'
import { initializePreviewArmorSources } from './previewArmorSources'
import { preparePreviewSkeleton } from './previewSkeleton'
import { ARMOR_WEATHERING_DEFAULT_STRENGTH, ARMOR_WEATHERING_PRESETS, type ArmorWeatheringSettings } from '@/babylon/item/armorWeathering'
import { PREVIEW_ANIMATIONS, meleeAttackAnimations, MALE_LEATHER_PRIMARY_TEXTURE, FEMALE_LEATHER_PRIMARY_TEXTURE, LEATHER_PAULDRON_PRIMARY_TEXTURE, LEATHER_LEG_PRIMARY_TEXTURE, LEATHER_HELMET_PRIMARY_TEXTURE, MODEL_IDS, defaultSlotSelections, slotSelections, defaultMaterialSelections, slotMaterialSelections, sectionOpenStates, materialOptions, leatherMaterialOptions, weaponMaterialOptions, bowMaterialOptions, getMaterialOptionsForSlot, populateMaterialSelect, slotOptions, createDefaultAtlasMaterialSettings, createDefaultLeatherAtlasMaterialSettings, plateAtlasMaterialSettings, chainAtlasMaterialSettings, leatherAtlasMaterialSettings, weaponAtlasMaterialSettings, createDefaultBowAtlasMaterialSettings, bowAtlasMaterialSettings } from './previewEquipmentOptions'
import { loadAtlasLayer, type ArmorAtlasLayers, renderGeneratedArmorAtlas, createGeneratedArmorAtlas, normalizeAtlasParameter, exportAtlasAsJpeg, initializeEquipmentAtlases } from './generatedEquipmentAtlases'
import { createShell, createMaterialAtlasControls, readMaterialAtlasControls, createEquipmentControls, populateModifierEditor, readModifierEditor, installHeadControls, installHairControls } from './previewControls'

export type PreviewSlot = 'body' | 'head' | 'pauldrons' | 'legs' | 'shield' | 'weapon'
type PreviewBodyVariant = 'male' | 'female'
let previewBodyVariant: PreviewBodyVariant = 'male'
let previewArmorSources: Awaited<ReturnType<typeof initializePreviewArmorSources>> | null = null
export type PreviewAnimation = 'idle' | 'walk' | 'run' | 'combatIdle' | 'combatIdleTwoHanded' | 'slash' | 'jab' | 'leftSlash' | 'rightSlash' | 'highJab' | 'slash2' | 'bowAim' | 'greatAxeAttack' | 'oreMining' | 'twoHandedSwordAttack' | 'twoHandedSwordAttack2' | 'death' | 'getUp' | 'groundSitDown' | 'groundStandUp'
export type AdminUtilsSection = 'materialAtlas' | 'leatherMaterialAtlas' | 'weaponMaterialAtlas' | 'bowMaterialAtlas' | 'equipment'
type ArmorMaterialFamily = 'plate' | 'chain' | 'leather'
export type MaterialFamily = ArmorMaterialFamily | 'weapon' | 'bow'
export type ModifierComponent = 'scale' | 'position' | 'rotation'
export type ModifierAxis = 'x' | 'y' | 'z'
export type PauldronSide = 'left' | 'right'
export type AtlasMaterialParameter = 'brightness' | 'contrast' | 'hueR' | 'hueG' | 'hueB'

export interface GeneratedArmorMaterialParameters {
    brightness: number
    contrast: number
    hueR: number
    hueG: number
    hueB: number
}

interface AdminUtilsSettings {
    bodyVariant: PreviewBodyVariant
    equipment: Record<PreviewSlot, number | null>
    materials: Record<PreviewSlot, number>
    atlasMaterials: Record<string, GeneratedArmorMaterialParameters>
    chainAtlasMaterials: Record<string, GeneratedArmorMaterialParameters>
    leatherAtlasMaterials: Record<string, GeneratedArmorMaterialParameters>
    weaponAtlasMaterials: Record<string, GeneratedArmorMaterialParameters>
    bowAtlasMaterials: Record<string, GeneratedArmorMaterialParameters>
    sections: Record<AdminUtilsSection, boolean>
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
        atlasMaterials: createDefaultAtlasMaterialSettings(),
        chainAtlasMaterials: createDefaultAtlasMaterialSettings(),
        leatherAtlasMaterials: createDefaultLeatherAtlasMaterialSettings(),
        weaponAtlasMaterials: createDefaultAtlasMaterialSettings(weaponMaterialOptions),
        bowAtlasMaterials: createDefaultBowAtlasMaterialSettings(),
        sections: { materialAtlas: true, leatherMaterialAtlas: true, weaponMaterialAtlas: true, bowMaterialAtlas: true, equipment: true },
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
        materialOptions.forEach((option) => {
            const storedParameters = stored.atlasMaterials?.[String(option.value)]
            if (storedParameters != null) {
                settings.atlasMaterials[String(option.value)] = {
                    brightness: normalizeAtlasParameter(storedParameters.brightness),
                    contrast: normalizeAtlasParameter(storedParameters.contrast),
                    hueR: normalizeAtlasParameter(storedParameters.hueR),
                    hueG: normalizeAtlasParameter(storedParameters.hueG),
                    hueB: normalizeAtlasParameter(storedParameters.hueB),
                }
            }
            const storedChainParameters = stored.chainAtlasMaterials?.[String(option.value)]
            if (storedChainParameters != null) {
                settings.chainAtlasMaterials[String(option.value)] = {
                    brightness: normalizeAtlasParameter(storedChainParameters.brightness),
                    contrast: normalizeAtlasParameter(storedChainParameters.contrast),
                    hueR: normalizeAtlasParameter(storedChainParameters.hueR),
                    hueG: normalizeAtlasParameter(storedChainParameters.hueG),
                    hueB: normalizeAtlasParameter(storedChainParameters.hueB),
                }
            }
        })
        for (const {value} of leatherMaterialOptions) {
            const parameters = stored.leatherAtlasMaterials?.[value]
            if (!parameters) continue
            const normalized = settings.leatherAtlasMaterials[value]
            for (const key of Object.keys(normalized) as AtlasMaterialParameter[]) {
                normalized[key] = normalizeAtlasParameter(parameters[key])
            }
        }
        weaponMaterialOptions.forEach((option) => {
            const storedParameters = stored.weaponAtlasMaterials?.[String(option.value)]
            if (storedParameters != null) {
                settings.weaponAtlasMaterials[String(option.value)] = {
                    brightness: normalizeAtlasParameter(storedParameters.brightness),
                    contrast: normalizeAtlasParameter(storedParameters.contrast),
                    hueR: normalizeAtlasParameter(storedParameters.hueR),
                    hueG: normalizeAtlasParameter(storedParameters.hueG),
                    hueB: normalizeAtlasParameter(storedParameters.hueB),
                }
            }
        })
        bowMaterialOptions.forEach((option) => {
            const storedParameters = stored.bowAtlasMaterials?.[String(option.value)]
            if (storedParameters != null) {
                settings.bowAtlasMaterials[String(option.value)] = {
                    brightness: normalizeAtlasParameter(storedParameters.brightness),
                    contrast: normalizeAtlasParameter(storedParameters.contrast),
                    hueR: normalizeAtlasParameter(storedParameters.hueR),
                    hueG: normalizeAtlasParameter(storedParameters.hueG),
                    hueB: normalizeAtlasParameter(storedParameters.hueB),
                }
            }
        })

        if (typeof stored.sections?.materialAtlas === 'boolean') {
            settings.sections.materialAtlas = stored.sections.materialAtlas
        }
        if (typeof stored.sections?.leatherMaterialAtlas === 'boolean') {
            settings.sections.leatherMaterialAtlas = stored.sections.leatherMaterialAtlas
        }
        if (typeof stored.sections?.weaponMaterialAtlas === 'boolean') {
            settings.sections.weaponMaterialAtlas = stored.sections.weaponMaterialAtlas
        }
        if (typeof stored.sections?.bowMaterialAtlas === 'boolean') {
            settings.sections.bowMaterialAtlas = stored.sections.bowMaterialAtlas
        }
        if (typeof stored.sections?.equipment === 'boolean') {
            settings.sections.equipment = stored.sections.equipment
        }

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
            atlasMaterials: plateAtlasMaterialSettings,
            chainAtlasMaterials: chainAtlasMaterialSettings,
            leatherAtlasMaterials: leatherAtlasMaterialSettings,
            weaponAtlasMaterials: weaponAtlasMaterialSettings,
            bowAtlasMaterials: bowAtlasMaterialSettings,
            sections: sectionOpenStates,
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
            model.assignLeftLeg(modelId, materialIndex)
            model.assignRightLeg(modelId, materialIndex)
            break
        case 'shield':
            model.assignShield(modelId, materialIndex)
            break
        case 'weapon':
            model.assignWeapon(modelId, materialIndex)
            break
    }
    model.equipSet.forEach((item) => {
        if (item.type.id !== modelId) return
        previewArmorSources?.useSource(item, previewBodyVariant)
        if (slot === 'pauldrons' || slot === 'legs') {
            const side = item === model.equipSet.get(slot === 'legs' ? 'LEFT_LEG' : 'LEFT_PAULDRON') ? 'left' : 'right'
            const modifier = getPreviewPairedModifiers(slot, modelId)[side]
            item.modelModifierMatrix = Matrix.Compose(modifier.scale, Quaternion.FromEulerVector(modifier.rotation), modifier.position)
        }
        if (slot === 'weapon') bindPreviewWeapon(item, model)
        else bindPreviewEquipment(item, model, true)
    })
}

function playAnimation(model: CharacterModel, animationName: string, loop = true) {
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
    Object.values(animations).forEach((animation) => animation?.stop())
    const animation = animations[animationName as keyof typeof animations]
    const attack = meleeAttackAnimations.has(animationName)
    const speed = animationName === 'combatIdleTwoHanded' ? HUMAN_ANIMATION_SPEED.combatIdle : attack ? 1000 / 900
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
    Object.assign(sectionOpenStates, savedSettings.sections)
    materialOptions.forEach((option) => {
        Object.assign(plateAtlasMaterialSettings[String(option.value)], savedSettings.atlasMaterials[String(option.value)])
        Object.assign(chainAtlasMaterialSettings[String(option.value)], savedSettings.chainAtlasMaterials[String(option.value)])
    })
    weaponMaterialOptions.forEach((option) => {
        Object.assign(weaponAtlasMaterialSettings[String(option.value)], savedSettings.weaponAtlasMaterials[String(option.value)])
    })

    bowMaterialOptions.forEach((option) => {
        Object.assign(bowAtlasMaterialSettings[String(option.value)], savedSettings.bowAtlasMaterials[String(option.value)])
    })

    Object.assign(leatherAtlasMaterialSettings, savedSettings.leatherAtlasMaterials)

    document.title = 'Admin Utils · Darkenlight'
    createShell(root)
    createMaterialAtlasControls(root.querySelector('#adminUtilsMaterialAtlas')!, materialOptions, ['plate', 'chain'])
    createMaterialAtlasControls(root.querySelector('#adminUtilsLeatherMaterialAtlas')!, leatherMaterialOptions, ['leather'])
    createMaterialAtlasControls(root.querySelector('#adminUtilsWeaponMaterialAtlas')!, weaponMaterialOptions, ['weapon'])
    createMaterialAtlasControls(root.querySelector('#adminUtilsBowMaterialAtlas')!, bowMaterialOptions, ['bow'])
    createEquipmentControls(root.querySelector('#adminUtilsEquipment')!)

    const canvas = root.querySelector<HTMLCanvasElement>('#adminUtilsCanvas')!
    const status = root.querySelector<HTMLElement>('#adminUtilsStatus')!
    const animationSelect = root.querySelector<HTMLSelectElement>('#adminUtilsAnimation')!
    const animationLoop = root.querySelector<HTMLInputElement>('#adminUtilsAnimationLoop')!
    const weatheringSelect = root.querySelector<HTMLSelectElement>('#adminUtilsArmorWeathering')!
    const weatheringStrength = root.querySelector<HTMLInputElement>('#adminUtilsArmorWeatheringStrength')!
    const weatheringValue = root.querySelector<HTMLOutputElement>('#adminUtilsArmorWeatheringValue')!
    const collapsibleSections: Array<[AdminUtilsSection, HTMLDetailsElement]> = [
        ['materialAtlas', root.querySelector<HTMLDetailsElement>('#adminUtilsMaterialAtlasSection')!],
        ['leatherMaterialAtlas', root.querySelector<HTMLDetailsElement>('#adminUtilsLeatherMaterialAtlasSection')!],
        ['weaponMaterialAtlas', root.querySelector<HTMLDetailsElement>('#adminUtilsWeaponMaterialAtlasSection')!],
        ['bowMaterialAtlas', root.querySelector<HTMLDetailsElement>('#adminUtilsBowMaterialAtlasSection')!],
        ['equipment', root.querySelector<HTMLDetailsElement>('#adminUtilsEquipmentSection')!],
    ]
    const equipmentSelects = Array.from(root.querySelectorAll<HTMLSelectElement>('[data-slot]'))
    const materialSelects = Array.from(root.querySelectorAll<HTMLSelectElement>('[data-material-slot]'))
    const atlasMaterialConfirmButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-confirm-atlas-material]'))
    const atlasExportLinks = Array.from(root.querySelectorAll<HTMLAnchorElement>('[data-export-atlas]'))
    const modifierToggles = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-modifier-toggle]'))
    const modifierEditors = Array.from(root.querySelectorAll<HTMLElement>('[data-modifier-editor]'))
    animationSelect.value = savedSettings.animation
    animationLoop.checked = savedSettings.animationLoop
    weatheringSelect.value = savedSettings.armorWeathering
    weatheringStrength.valueAsNumber = savedSettings.armorWeatheringStrength
    weatheringValue.value = `${weatheringStrength.value} %`
    const saveSettings = () => saveAdminUtilsSettings({
        animation: animationSelect.value, animationLoop: animationLoop.checked,
        armorWeathering: weatheringSelect.value, armorWeatheringStrength: weatheringStrength.valueAsNumber,
    })
    collapsibleSections.forEach(([section, details]) => {
        details.open = sectionOpenStates[section]
        details.addEventListener('toggle', () => {
            sectionOpenStates[section] = details.open
            saveSettings()
        })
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
        { CharacterModelEquipModifiers, CharacterModelPauldronModifiers },
    ] = await Promise.all([
        import('@/babylon/character/characterModel'),
        import('@/babylon/item/equipManager'),
        import('@/babylon/item/codebook/weaponModelsCb'),
        import('@/babylon/materials'),
        import('@/babylon/scene/lights'),
        import('@/babylon/audio/audioManager'),
        import('@/babylon/scene/lighting/lightConfig'),
        import('@/settings/settings'),
        import('@/babylon/character/characterModelEquipModifiers'),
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
        const equipmentAtlases = await initializeEquipmentAtlases(scene, EquipManager)

        const { loadEquipmentModifierConfig } = await import('./equipmentModifierConfig')
        const maleModifierConfig = await loadEquipmentModifierConfig(CharacterModelEquipModifiers, CharacterModelPauldronModifiers)
        const femaleModifierConfig = await loadEquipmentModifierConfig(CharacterModelEquipModifiers, CharacterModelPauldronModifiers, 'female')
        const modifierConfigs = { male: maleModifierConfig, female: femaleModifierConfig }
        let modifierConfig = maleModifierConfig
        modifierConfig.activate()
        const createLeatherAtlas = async (path: string, name: string) => {
            const layers: ArmorAtlasLayers = {primary: await loadAtlasLayer(path), primaryOnTop: true}
            const atlas = createGeneratedArmorAtlas(scene, name, layers, leatherAtlasMaterialSettings, leatherMaterialOptions)
            return {atlas, layers}
        }
        const [maleLeather, femaleLeather, leatherPauldron, leatherLeg, leatherHelmet] = await Promise.all([
            createLeatherAtlas(MALE_LEATHER_PRIMARY_TEXTURE, 'adminUtilsMaleLeatherTorsoAtlas'),
            createLeatherAtlas(FEMALE_LEATHER_PRIMARY_TEXTURE, 'adminUtilsFemaleLeatherTorsoAtlas'),
            createLeatherAtlas(LEATHER_PAULDRON_PRIMARY_TEXTURE, 'adminUtilsLeatherPauldronAtlas'),
            createLeatherAtlas(LEATHER_LEG_PRIMARY_TEXTURE, 'adminUtilsLeatherLegAtlas'),
            createLeatherAtlas(LEATHER_HELMET_PRIMARY_TEXTURE, 'adminUtilsLeatherHelmetAtlas'),
        ])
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
        previewArmorSources = await initializePreviewArmorSources(scene, EquipManager.itemTypes,
            {
                male: maleLeather.atlas, female: femaleLeather.atlas, pauldron: leatherPauldron.atlas,
                leg: leatherLeg.atlas, helmet: leatherHelmet.atlas,
            },
            weathering,
        )
        const saveModifiers = document.createElement('button')
        saveModifiers.type = 'button'
        saveModifiers.textContent = 'Proporce načteny ze souboru'
        saveModifiers.disabled = true
        animationSelect.after(saveModifiers)
        let modifierRevision = 0
        let savedModifierRevision = 0
        let savingModifiers = false
        const markModifiersChanged = () => {
            modifierRevision++
            saveModifiers.disabled = savingModifiers
            saveModifiers.textContent = 'Uložit proporce do souboru *'
        }
        saveModifiers.addEventListener('click', async () => {
            const revision = modifierRevision
            savingModifiers = true
            saveModifiers.disabled = true
            saveModifiers.textContent = 'Ukládám proporce…'
            try {
                await Promise.all(Object.values(modifierConfigs).map(config => config.save()))
                savedModifierRevision = revision
                saveModifiers.disabled = revision === modifierRevision
                saveModifiers.textContent = revision === modifierRevision ? 'Proporce uloženy do souboru' : 'Uložit proporce do souboru *'
            } catch (error) {
                console.error(error)
                saveModifiers.disabled = false
                saveModifiers.textContent = 'Uložení selhalo – zkusit znovu (vyžaduje dev server)'
            } finally {
                savingModifiers = false
            }
        })
        window.addEventListener('beforeunload', (event) => {
            if (savedModifierRevision !== modifierRevision) event.preventDefault()
        })
        const container = await SceneLoader.LoadAssetContainerAsync('', modelAssetUrl('/models/human/' + HUMAN_MODEL_FILE), scene)
        scene.onDisposeObservable.addOnce(() => container.dispose())
        const entries = container.instantiateModelsToScene(undefined, false, { doNotInstantiate: true })
        entries.skeletons.forEach(preparePreviewSkeleton)
        const { createCharacterHeadSource } = await import('@/babylon/character/characterHead')
        const maleHead = await createCharacterHeadSource(scene, 1, 'M', maleModifierConfig.getHair())
        model = await CharacterModel.create(createPreviewCharacter(), true, entries, { renderHelmet: true, headSource: maleHead.type })
        const previewModels: Partial<Record<PreviewBodyVariant, CharacterModel>> = { male: model }
        await installHeadControls(root, model)
        // Preview the full authored SLASH, Blender 220–250 (24 FPS -> 60 FPS).
        if (model.slashAnim) {
            model.slashAnim.from = 550
            model.slashAnim.to = 625
        }
        // LEFT SLASH preview only: Blender 300–330.
        if (model.leftSlashAnim) {
            model.leftSlashAnim.from = 750
            model.leftSlashAnim.to = 825
        }
        // RIGHT SLASH preview only: Blender 340–370.
        if (model.rightSlashAnim) {
            model.rightSlashAnim.from = 850
            model.rightSlashAnim.to = 925
        }
        // HIGH JAB preview only: Blender 380–410.
        if (model.highJabAnim) {
            model.highJabAnim.from = 950
            model.highJabAnim.to = 1025
        }
        // BOW AIM preview only: Blender 460–490.
        if (model.bowAimAnim) {
            model.bowAimAnim.from = 1150
            model.bowAimAnim.to = 1225
        }
        model.node.rotation.y = Math.PI / 2

        ;(Object.keys(slotSelections) as PreviewSlot[]).forEach((slot) => {
            setEquipmentSlot(model, slot, slotSelections[slot], slotMaterialSelections[slot] - 1)
        })
        const refreshHair: Partial<Record<PreviewBodyVariant, () => void>> = {
            male: await installHairControls(root, model, maleModifierConfig, maleHead.updateHairFitting, markModifiersChanged),
        }

        await Promise.all(model.model!.getChildMeshes().map((mesh) => Lights.warmLocalPlayerLightMaterial(mesh)))
        scene.meshes.forEach((mesh) => {
            if (mesh.material == null) return
            if (!mesh.lightSources.includes(fillLight)) mesh.lightSources.push(fillLight)
            if (!mesh.lightSources.includes(backLight)) mesh.lightSources.push(backLight)
            mesh._markSubMeshesAsLightDirty()
        })

        let expandedModifierSlot: PreviewSlot | null = null
        const closeModifierEditors = () => {
            modifierEditors.forEach((editor) => editor.hidden = true)
            modifierToggles.forEach((toggle) => toggle.classList.remove('admin-utils__modifier-toggle--expanded'))
            expandedModifierSlot = null
        }
        const populateSlotModifierEditor = (editor: HTMLElement, slot: PreviewSlot, modelId: number) => {
            if (slot !== 'pauldrons' && slot !== 'legs') {
                populateModifierEditor(editor, CharacterModelEquipModifiers.get(modelId) ?? null)
                return
            }
            const pairedModifiers = getPreviewPairedModifiers(slot, modelId)
            ;(['left', 'right'] as PauldronSide[]).forEach((side) => {
                const sideEditor = editor.querySelector<HTMLElement>(`[data-modifier-side="${side}"]`)!
                populateModifierEditor(sideEditor, pairedModifiers?.[side] ?? null)
            })
        }
        const refreshModifierControl = (slot: PreviewSlot) => {
            const modelId = slotSelections[slot]
            const toggle = root.querySelector<HTMLButtonElement>(`[data-modifier-toggle="${slot}"]`)!
            const editor = root.querySelector<HTMLElement>(`[data-modifier-editor="${slot}"]`)!
            const materialSelect = root.querySelector<HTMLSelectElement>(`[data-material-slot="${slot}"]`)!
            const exportLink = root.querySelector<HTMLAnchorElement>(`[data-export-atlas="${slot}"]`)!
            toggle.disabled = modelId == null
            toggle.textContent = 'Editovat proporce'
            toggle.title = ''
            populateMaterialSelect(materialSelect, slot)
            materialSelect.disabled = modelId == null
            const canExportAtlas = isLeatherArmorModelId(modelId) || modelId === MODEL_IDS.crystalWand || modelId === MODEL_IDS.crystalStaff || modelId === MODEL_IDS.pickaxe || modelId === MODEL_IDS.armorPlate || modelId === MODEL_IDS.helm || modelId === MODEL_IDS.pauldronsPlate || modelId === MODEL_IDS.legsPlate || modelId === MODEL_IDS.shield || modelId === MODEL_IDS.chainMail || modelId === MODEL_IDS.chainCoif || modelId === MODEL_IDS.chainPauldrons || modelId === MODEL_IDS.chainGreaves
            exportLink.setAttribute('aria-disabled', String(!canExportAtlas))
            exportLink.tabIndex = canExportAtlas ? 0 : -1
            exportLink.title = canExportAtlas ? '' : 'Export atlasu není pro tento typ výbavy dostupný'
            if (modelId == null) {
                if (expandedModifierSlot === slot) closeModifierEditors()
                return
            }
            if (expandedModifierSlot === slot) {
                populateSlotModifierEditor(editor, slot, modelId)
            }
        }

        modifierToggles.forEach((toggle) => {
            const slot = toggle.dataset.modifierToggle as PreviewSlot
            refreshModifierControl(slot)
            toggle.addEventListener('click', () => {
                if (expandedModifierSlot === slot) {
                    closeModifierEditors()
                    return
                }

                const modelId = slotSelections[slot]
                if (modelId == null) return
                closeModifierEditors()
                const editor = root.querySelector<HTMLElement>(`[data-modifier-editor="${slot}"]`)!
                populateSlotModifierEditor(editor, slot, modelId)
                editor.hidden = false
                toggle.classList.add('admin-utils__modifier-toggle--expanded')
                expandedModifierSlot = slot
            })
        })

        modifierEditors.forEach((editor) => {
            editor.addEventListener('input', (event) => {
                const slot = editor.dataset.modifierEditor as PreviewSlot
                const modelId = slotSelections[slot]
                if (modelId == null) return
                const sideEditor = slot === 'pauldrons' || slot === 'legs'
                    ? (event.target as HTMLElement).closest<HTMLElement>('[data-modifier-side]')
                    : editor
                if (sideEditor == null) return
                const modifier = readModifierEditor(sideEditor)
                if (modifier == null) return

                if (slot === 'pauldrons' || slot === 'legs') {
                    const side = sideEditor.dataset.modifierSide as PauldronSide
                    const pairedModifiers = getPreviewPairedModifiers(slot, modelId)
                    if (pairedModifiers == null) return
                    pairedModifiers[side] = modifier
                } else {
                    CharacterModelEquipModifiers.set(modelId, modifier)
                }
                modifierConfig.record(modelId, slot === 'pauldrons' || slot === 'legs' ? slot : undefined)
                markModifiersChanged()
                setEquipmentSlot(model, slot, modelId, slotMaterialSelections[slot] - 1)
            })
        })

        const replay = document.createElement('button')
        replay.textContent = 'Přehrát znovu'
        animationLoop.parentElement!.after(replay)
        const play = () => playAnimation(model, animationSelect.value, animationLoop.checked)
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
            refreshModifierControl(slot)
            saveSettings()
        }
        equipmentSelects.forEach(select => {
            const slot = select.dataset.slot as PreviewSlot
            select.addEventListener('change', () => changeEquipmentSlot(slot, select.value === '' ? null : Number(select.value)))
        })

        materialSelects.forEach((select) => {
            select.addEventListener('change', () => {
                const slot = select.dataset.materialSlot as PreviewSlot
                const materialId = Number(select.value)
                slotMaterialSelections[slot] = materialId
                setEquipmentSlot(model, slot, slotSelections[slot], materialId - 1)
                saveSettings()
            })
        })

        atlasMaterialConfirmButtons.forEach((button) => {
            button.disabled = false
            button.addEventListener('click', () => {
                const materialControls = button.closest<HTMLElement>('.admin-utils__atlas-material')!
                const family = materialControls.dataset.atlasFamily as MaterialFamily
                readMaterialAtlasControls(materialControls)
                if (family === 'leather') {
                    for (const {atlas, layers} of [maleLeather, femaleLeather, leatherPauldron, leatherLeg, leatherHelmet]) {
                        renderGeneratedArmorAtlas(atlas, layers, leatherAtlasMaterialSettings, leatherMaterialOptions)
                    }
                } else {
                    equipmentAtlases.redraw(family)
                }
                saveSettings()
                button.textContent = 'hotovo'
                window.setTimeout(() => button.textContent = 'potvrdit', 900)
            })
        })

        atlasExportLinks.forEach((link) => {
            link.addEventListener('click', (event) => {
                event.preventDefault()
                const slot = link.dataset.exportAtlas as PreviewSlot
                const modelId = slotSelections[slot]
                if (modelId === MODEL_IDS.leatherTorso) {
                    const {atlas} = previewBodyVariant === 'female' ? femaleLeather : maleLeather
                    exportAtlasAsJpeg(atlas, `leather_armor_${previewBodyVariant}.jpg`)
                } else if (modelId === MODEL_IDS.leatherPauldron) {
                    exportAtlasAsJpeg(leatherPauldron.atlas, 'leather_pauldron.jpg')
                } else if (modelId === MODEL_IDS.leatherLeg) {
                    exportAtlasAsJpeg(leatherLeg.atlas, 'leather_leg.jpg')
                } else if (modelId === MODEL_IDS.leatherHelmet) {
                    exportAtlasAsJpeg(leatherHelmet.atlas, 'leather_helmet.jpg')
                } else {
                    equipmentAtlases.export(modelId)
                }
            })
        })

        const { installAssetPreview } = await import('./assetPreview')
        const { createWeaponEffectsPreview } = await import('./weaponEffectsPreview')
        const weaponEffects = createWeaponEffectsPreview(scene, camera, () => model, play, modelId => changeEquipmentSlot('weapon', modelId))
        const refreshIndoorCharacter = await installAssetPreview(root, scene, camera, ground, () => model,
            setTerrainLighting, setStaticLighting, setIndoorLighting, (character, mode) => {
                if (mode === 'restore') playAnimation(character, animationSelect.value, animationLoop.checked)
                else playAnimation(character, mode)
            }, weaponEffects)
        const bodyVariantSelect = root.querySelector<HTMLSelectElement>('#adminUtilsBodyVariant')!
        const switchBodyVariant = async (variant: PreviewBodyVariant) => {
            if (variant === previewBodyVariant) return
            bodyVariantSelect.disabled = true
            try {
                let next = previewModels[variant]
                if (!next) {
                    const femaleContainer = await SceneLoader.LoadAssetContainerAsync('', modelAssetUrl('/models/human/human_female.glb'), scene)
                    scene.onDisposeObservable.addOnce(() => femaleContainer.dispose())
                    const femaleEntries = femaleContainer.instantiateModelsToScene(undefined, false, { doNotInstantiate: true })
                    femaleEntries.skeletons.forEach(preparePreviewSkeleton)
                    const femaleHead = await createCharacterHeadSource(scene, 1, 'F', femaleModifierConfig.getHair())
                    next = await CharacterModel.create(createPreviewCharacter('F'), true, femaleEntries, {
                        renderHelmet: true, headSource: femaleHead.type,
                    })
                    if (!next.model || !next.skeleton) throw new Error('Female preview did not initialize')
                    await installHeadControls(root, next)
                    refreshHair[variant] = await installHairControls(root, next, femaleModifierConfig, femaleHead.updateHairFitting, markModifiersChanged)
                    previewModels[variant] = next
                }
                const visible = model.node.isEnabled()
                next.node.parent = model.node.parent
                next.node.rotation.copyFrom(model.node.rotation)
                model.actualAnim?.stop()
                model.node.setEnabled(false)
                model.equipSet.forEach(item => EquipManager.removeEquippedItem(item))
                model = next
                previewBodyVariant = variant
                modifierConfig = modifierConfigs[variant]
                modifierConfig.activate()
                model.node.setEnabled(visible)
                refreshIndoorCharacter()
                model.equipSet.forEach(item => EquipManager.addEquippedItem(item))
                ;(Object.keys(slotSelections) as PreviewSlot[]).forEach(slot => {
                    setEquipmentSlot(model, slot, slotSelections[slot], slotMaterialSelections[slot] - 1)
                    refreshModifierControl(slot)
                })
                root.querySelectorAll<HTMLElement>('[data-head-gender]').forEach(panel => { panel.hidden = panel.dataset.headGender !== (variant === 'female' ? 'F' : 'M') })
                root.querySelectorAll<HTMLElement>('[data-hair-gender]').forEach(panel => { panel.hidden = panel.dataset.hairGender !== (variant === 'female' ? 'F' : 'M') })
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
            model.model?.computeWorldMatrix(true)
            if (model.model) {
                model.worldMatrix.copyFrom(model.model.getWorldMatrix())
                model.worldMatrix.decompose(undefined, model.rotationQuaternion, undefined)
            }
            model.skeleton?.prepare()
            model.equipSet.forEach((item) => item.onFrame())
            weaponEffects.onFrame(Date.now(), Math.min(0.1, engine.getDeltaTime() / 1000))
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
