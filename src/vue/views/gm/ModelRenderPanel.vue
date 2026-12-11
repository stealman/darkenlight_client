<template>
    <div v-if="dialogVisible" class="dialog-backdrop" @click.self="closeDialog">
        <div class="dialog-window adaptive model-render-dialog-window">
            <div class="dialog-surface">
                <div class="dialog-header">Model Render</div>
                <div class="dialog-content model-render-dialog-content">
                    <div class="model-render-left-panel">
                    <label class="model-render-control">
                        <span>Image Variant</span>
                        <select v-model="imageVariant">
                            <option value="INVENTORY">INVENTORY</option>
                            <option value="DROP">DROP</option>
                        </select>
                    </label>
                    <label class="model-render-control">
                        <span>Type</span>
                        <select v-model="previewCategory">
                            <option value="WEAPON">WEAPON</option>
                            <option value="ARMOR">ARMOR</option>
                        </select>
                    </label>
                    <label class="model-render-control">
                        <span>Model</span>
                        <select v-model="selectedModelKey">
                            <option v-for="option in currentModelOptions" :key="option.key" :value="option.key">
                                {{ option.label }}
                            </option>
                        </select>
                    </label>
                    <label class="model-render-control">
                        <span>Material</span>
                        <select v-model.number="previewMatIndex">
                            <option v-for="option in materialIndexOptions" :key="option.index" :value="option.index">
                                {{ option.label }}
                            </option>
                        </select>
                    </label>
                    <label class="model-render-control">
                        <span>Metallic: {{ materialMetallic.toFixed(isLeatherArmor ? 3 : 2) }}</span>
                        <input v-model.number="materialMetallic" type="range" min="0" max="1" :step="isLeatherArmor ? 0.005 : 0.01" @input="applyPreviewMaterialSettings">
                    </label>
                    <label class="model-render-control">
                        <span>Roughness: {{ materialRoughness.toFixed(2) }}</span>
                        <input v-model.number="materialRoughness" type="range" min="0" max="1" step="0.01" @input="applyPreviewMaterialSettings">
                    </label>
                    <label class="model-render-control">
                        <span>Direct Intensity: {{ materialDirectIntensity.toFixed(2) }}</span>
                        <input v-model.number="materialDirectIntensity" type="range" min="0" max="3" step="0.01" @input="applyPreviewMaterialSettings">
                    </label>
                    <label class="model-render-control">
                        <span>Environment Intensity: {{ materialEnvironmentIntensity.toFixed(2) }}</span>
                        <input v-model.number="materialEnvironmentIntensity" type="range" min="0" max="5" step="0.01" @input="applyPreviewMaterialSettings">
                    </label>
                    </div>
                    <div class="model-render-right-panel">
                    <canvas ref="renderCanvasRef" class="model-render-canvas"></canvas>
                    <div class="model-render-controls">
                        <div class="model-render-controls-grid">
                            <label class="model-render-control">
                                <span>Rot X: {{ rotationXDeg }}</span>
                                <input v-model.number="rotationXDeg" type="range" min="-180" max="180" step="1" @input="applyPreviewAdjustments">
                            </label>
                            <label class="model-render-control">
                                <span>Rot Y: {{ rotationYDeg }}</span>
                                <input v-model.number="rotationYDeg" type="range" min="-180" max="180" step="1" @input="applyPreviewAdjustments">
                            </label>
                            <label class="model-render-control">
                                <span>Rot Z: {{ rotationZDeg }}</span>
                                <input v-model.number="rotationZDeg" type="range" min="-180" max="180" step="1" @input="applyPreviewAdjustments">
                            </label>
                            <label class="model-render-control">
                                <span>Scale X: {{ scaleXMultiplier.toFixed(2) }}</span>
                                <input v-model.number="scaleXMultiplier" type="range" min="0" max="3" step="0.01" @input="applyPreviewAdjustments">
                            </label>
                            <label class="model-render-control">
                                <span>Scale Y: {{ scaleYMultiplier.toFixed(2) }}</span>
                                <input v-model.number="scaleYMultiplier" type="range" min="0" max="3" step="0.01" @input="applyPreviewAdjustments">
                            </label>
                            <label class="model-render-control">
                                <span>Scale Z: {{ scaleZMultiplier.toFixed(2) }}</span>
                                <input v-model.number="scaleZMultiplier" type="range" min="0" max="3" step="0.01" @input="applyPreviewAdjustments">
                            </label>
                        </div>
                        <div class="model-render-actions">
                            <button class="dialog-button model-render-action-button" :disabled="savingMaterials" @click="downloadCanvasPng"><span class="ui-text-gradient--button-state">{{ savingMaterials ? 'Saving...' : 'Save PNG' }}</span></button>
                            <button class="dialog-button model-render-action-button" @click="centerPreviewMesh"><span class="ui-text-gradient--button-state">Center</span></button>
                        </div>
                    </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>
import { ArcRotateCamera, Color3, Color4, CubeTexture, DirectionalLight, Engine, Mesh, Scene, SceneLoader, Texture, Vector2, Vector3 } from '@babylonjs/core'
import { BOW_WEAPON_MATERIAL_NAMES, WAND_MATERIAL_ATLAS_TILES } from '@/babylon/item/codebook/weaponAtlasMaterials'
import { getMedievalSwordMaterial, loadMedievalSwordMeshes } from '@/babylon/item/codebook/medievalSwords'
import { WeaponModelsCb } from '@/babylon/item/codebook/weaponModelsCb'
import { ArmorModelsCb, BASE_EQUIP_MATERIAL_PATH, TEXTURED_ARMOR_ASSETS, createLeatherArmorMaterial } from '@/babylon/item/codebook/armorsModelsCb'
import { LeatherArmorMaterials } from '@game/character/items/codebook/armorsCodebook'
import { loadRawArmorGeometry } from '@/babylon/character/characterEquipmentFitting'
import { ArmorMaterialCatalog } from '@/babylon/item/codebook/armorMaterialCatalog'
import { Materials } from '@/babylon/materials'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Settings } from '@/settings/settings'
import { canvasToPngBlobWithTransparentColor } from '@/utils/pngUtils'

const MODEL_RENDER_SETTINGS_LS_KEY = 'model-render-settings'
const ALL_MATERIAL_INDEX = -1
const ALL_MATERIAL_OPTION = { index: ALL_MATERIAL_INDEX, label: 'ALL' }

const TRIPO_WEAPON_CACHE_VERSION = '20261103-silver-atlas-v1'
const WEAPON_MATERIAL_OPTIONS = ['Steel', 'Pyroxide', 'Geonite', 'Mythril', 'Chaotite', 'Reserved', 'Silver']
    .map((label, index) => ({ index, label }))
const BOW_MATERIAL_OPTIONS = BOW_WEAPON_MATERIAL_NAMES.map((label, index) => ({ index, label }))
const WEAPON_OPTIONS = [
    { key: 'LONGSWORD', medievalSword: true, inventoryBaseName: 'longsword' },
    { key: 'BROADSWORD', medievalSword: true, inventoryBaseName: 'broadsword' },
    { key: 'GREATSWORD', medievalSword: true, inventoryBaseName: 'greatsword' },
    { key: 'LARGE_BATTLE_AXE', modelFile: 'large-battleaxe.glb', atlasFile: 'large_battleaxe.jpg', inventoryBaseName: 'large-battle-axe' },
    { key: 'GREATAXE', modelFile: 'greataxe.glb', atlasFile: 'greataxe.jpg', inventoryBaseName: 'great-axe' },
    { key: 'HALBERD', modelFile: 'halberd.glb', atlasFile: 'halberd.jpg', inventoryBaseName: 'halberd' },
    { key: 'PICKAXE', modelFile: 'pickaxe.glb', atlasFile: 'pickaxe.jpg', inventoryBaseName: 'pickaxe' },
    { key: 'HAND_AXE', modelFile: 'handaxe.glb', atlasFile: 'handaxe.jpg', inventoryBaseName: 'hand-axe' },
    { key: 'BATTLE_AXE', modelFile: 'battleaxe.glb', atlasFile: 'battleaxe.jpg', inventoryBaseName: 'battle-axe' },
    { key: 'HUNTING_SPEAR', modelFile: 'huntingspear.glb', atlasFile: 'huntingspear.jpg', inventoryBaseName: 'hunting-spear' },
    { key: 'LIGHT_MACE', modelFile: 'lightmace.glb', atlasFile: 'lightmace.jpg', inventoryBaseName: 'lightmace' },
    { key: 'WARMACE', modelFile: 'warmace.glb', atlasFile: 'warmace.jpg', inventoryBaseName: 'warmace' },
    { key: 'WARHAMMER', modelFile: 'warhammer.glb', atlasFile: 'warhammer.jpg', cacheVersion: '20261118-draco-atlas-v3', inventoryBaseName: 'warhammer' },
    { key: 'HUNTINGBOW', modelFile: 'huntingbow.glb', atlasFile: 'huntingbow.jpg', cacheVersion: '20261118-material-atlas-v1', inventoryBaseName: 'hunting-bow', materialOptions: BOW_MATERIAL_OPTIONS },
    { key: 'RECURVE_BOW', modelFile: 'recurvebow.glb', atlasFile: 'recurvebow.jpg', cacheVersion: '20261118-material-atlas-v1', inventoryBaseName: 'recurve-bow', materialOptions: BOW_MATERIAL_OPTIONS },
    { key: 'CRYSTALWAND', modelFile: 'crystalwand.glb', atlasFile: 'crystalwand.jpg', inventoryBaseName: 'crystalwand', materialOptions: WAND_MATERIAL_ATLAS_TILES.map((tile, index) => ({ index, label: BOW_WEAPON_MATERIAL_NAMES[tile] })) },
    { key: 'BATTLEBOW', modelFile: 'battlebow.glb', atlasFile: 'battlebow.jpg', cacheVersion: '20261118-material-atlas-v1', inventoryBaseName: 'battle-bow', materialOptions: BOW_MATERIAL_OPTIONS },
].map((weapon) => {
    const item = WeaponModelsCb[weapon.key]
    return { ...weapon, item, label: `${weapon.key} (${item.model})` }
})
const ARMOR_OPTIONS = Object.entries(ArmorModelsCb).map(([key, item]) => ({ key, item, label: `${key} (${item.model})` }))
const ARMOR_MATERIAL_OPTIONS = ArmorMaterialCatalog.materialNames.map((label, index) => ({ index, label }))
const LEATHER_MATERIAL_OPTIONS = LeatherArmorMaterials.map(({id, name}) => ({index: id - 1, label: name.replaceAll('-', ' ')}))
const ARMOR_INVENTORY_BASE_NAMES = {
    PLATE_ARMOR_MALE: 'plate-armor',
    HELM_MALE: 'plate-helmet',
    PAULDRON_MALE: 'plate-pauldrons',
    LEG_MALE: 'plate-greaves',
    SHIELD: 'shield',
    CHAIN_MAIL_MALE: 'chain-mail',
    CHAIN_COIF_MALE: 'chain-coif',
    CHAIN_PAULDRONS_MALE: 'chain-pauldrons',
    CHAIN_GREAVES_MALE: 'chain-greaves',
    LEATHER_ARMOR_MALE: 'armor',
    LEATHER_HELMET: 'helmet',
    LEATHER_PAULDRONS: 'pauldrons',
    LEATHER_GREAVES: 'greaves',
}

const dialogVisible = ref(false)
const renderCanvasRef = ref(null)
const imageVariant = ref('INVENTORY')
const rotationXDeg = ref(0)
const rotationYDeg = ref(0)
const rotationZDeg = ref(0)
const scaleXMultiplier = ref(1)
const scaleYMultiplier = ref(1)
const scaleZMultiplier = ref(1)
const previewCategory = ref('WEAPON')
const selectedModelKey = ref(WEAPON_OPTIONS[0]?.key ?? '')
const currentModelOptions = computed(() => (previewCategory.value === 'WEAPON' ? WEAPON_OPTIONS : ARMOR_OPTIONS))
const previewMatIndex = ref(0)
const savingMaterials = ref(false)
const materialMetallic = ref(0.75)
const materialRoughness = ref(1)
const materialDirectIntensity = ref(1.5)
const materialEnvironmentIntensity = ref(1)
const selectedPreviewOption = computed(() => {
    const options = previewCategory.value === 'WEAPON' ? WEAPON_OPTIONS : ARMOR_OPTIONS
    return options.find((option) => option.key === selectedModelKey.value) ?? null
})
const selectedPreviewItem = computed(() => {
    return selectedPreviewOption.value?.item ?? null
})
const selectedArmorAsset = computed(() => TEXTURED_ARMOR_ASSETS.get(selectedPreviewItem.value?.id ?? -1) ?? null)
const isLeatherArmor = computed(() => selectedPreviewOption.value?.key.startsWith('LEATHER_'))
const defaultMetallic = computed(() => {
    if (selectedPreviewOption.value?.medievalSword) return 1
    return isLeatherArmor.value ? 0.375 : 0.75
})
const currentMaterialOptions = computed(() => previewCategory.value === 'ARMOR'
    ? isLeatherArmor.value ? LEATHER_MATERIAL_OPTIONS : ARMOR_MATERIAL_OPTIONS
    : selectedPreviewOption.value?.materialOptions ?? WEAPON_MATERIAL_OPTIONS)
const currentMaterialSlots = computed(() => selectedPreviewItem.value ? currentMaterialOptions.value.length : 0)
const materialIndexOptions = computed(() => [ALL_MATERIAL_OPTION, ...currentMaterialOptions.value])

let engine = null
let scene = null
let camera = null
let previewMesh = null
let previewMaterial = null
let previewBaseRotation = null
let previewBaseScaling = null
let previewLoadId = 0

const CAMERA_PRESETS = {
    INVENTORY: {
        alpha: -Math.PI / 4,
        beta: Math.PI / 2.8,
    },
    DROP: {
        alpha: (-3 * Math.PI) / 4,
        beta: 0.88,
    },
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

const getCurrentSettingsKey = () => `${previewCategory.value}_${selectedModelKey.value}_${imageVariant.value}`

const getStoredSettingsMap = () => {
    try {
        const raw = localStorage.getItem(MODEL_RENDER_SETTINGS_LS_KEY)
        if (!raw) {
            return {}
        }
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object') {
            return {}
        }
        return parsed
    } catch {
        return {}
    }
}

const loadSettingsForCurrentSelection = () => {
    const settingsMap = getStoredSettingsMap()
    const settings = settingsMap[getCurrentSettingsKey()]
    if (!settings || typeof settings !== 'object') {
        rotationXDeg.value = 0
        rotationYDeg.value = 0
        rotationZDeg.value = 0
        scaleXMultiplier.value = 1
        scaleYMultiplier.value = 1
        scaleZMultiplier.value = 1
        materialMetallic.value = defaultMetallic.value
        materialRoughness.value = 1
        materialDirectIntensity.value = 1.5
        materialEnvironmentIntensity.value = 1
        return
    }

    rotationXDeg.value = clamp(Number(settings.rotationXDeg ?? 0), -180, 180)
    rotationYDeg.value = clamp(Number(settings.rotationYDeg ?? 0), -180, 180)
    rotationZDeg.value = clamp(Number(settings.rotationZDeg ?? 0), -180, 180)
    scaleXMultiplier.value = clamp(Number(settings.scaleXMultiplier ?? 1), 0, 3)
    scaleYMultiplier.value = clamp(Number(settings.scaleYMultiplier ?? 1), 0, 3)
    scaleZMultiplier.value = clamp(Number(settings.scaleZMultiplier ?? 1), 0, 3)
    materialMetallic.value = clamp(Number(settings.materialMetallic ?? defaultMetallic.value), 0, 1)
    materialRoughness.value = clamp(Number(settings.materialRoughness ?? 1), 0, 1)
    materialDirectIntensity.value = clamp(Number(settings.materialDirectIntensity ?? 1.5), 0, 3)
    materialEnvironmentIntensity.value = clamp(Number(settings.materialEnvironmentIntensity ?? 1), 0, 5)
}

const persistSettingsForCurrentSelection = () => {
    const settingsMap = getStoredSettingsMap()
    settingsMap[getCurrentSettingsKey()] = {
        rotationXDeg: rotationXDeg.value,
        rotationYDeg: rotationYDeg.value,
        rotationZDeg: rotationZDeg.value,
        scaleXMultiplier: scaleXMultiplier.value,
        scaleYMultiplier: scaleYMultiplier.value,
        scaleZMultiplier: scaleZMultiplier.value,
        materialMetallic: materialMetallic.value,
        materialRoughness: materialRoughness.value,
        materialDirectIntensity: materialDirectIntensity.value,
        materialEnvironmentIntensity: materialEnvironmentIntensity.value,
    }
    localStorage.setItem(MODEL_RENDER_SETTINGS_LS_KEY, JSON.stringify(settingsMap))
}

const disposeScene = () => {
    previewLoadId++
    if (scene) {
        scene.dispose()
        scene = null
    }
    if (engine) {
        engine.dispose()
        engine = null
    }
    camera = null
    previewMesh = null
    previewMaterial = null
    previewBaseRotation = null
    previewBaseScaling = null
}

const getAtlasUvcOffsets = (matCols, matsRows, matIndex, pad = 0) => {
    const tileX = matIndex % matCols
    const tileY = Math.floor(matIndex / matCols)

    const matCol = tileX + pad
    const matRow = matsRows - (tileY + (1 - pad))
    return new Vector2(matCol, matRow)
}

const applyAtlasIndexToMesh = (mesh, matCols, matRows, matIndex) => {
    const vertexCount = mesh.getTotalVertices()
    if (vertexCount <= 0) {
        return
    }

    const uvc = getAtlasUvcOffsets(matCols, matRows, matIndex)
    const uvcBuffer = new Float32Array(vertexCount * 2)
    for (let i = 0; i < vertexCount; i++) {
        uvcBuffer[i * 2] = uvc.x
        uvcBuffer[i * 2 + 1] = uvc.y
    }
    mesh.setVerticesData('uvc', uvcBuffer, true, 2)
}

const frameMesh = (mesh) => {
    if (!camera) {
        return
    }

    const bounds = mesh.getHierarchyBoundingVectors(true)
    const center = bounds.min.add(bounds.max).scale(0.5)
    const extent = bounds.max.subtract(bounds.min)
    const maxExtent = Math.max(extent.x, extent.y, extent.z)

    camera.target = center
    camera.radius = Math.max(maxExtent * 3.0, 0.8)
    const preset = CAMERA_PRESETS[imageVariant.value]
    camera.alpha = preset.alpha
    camera.beta = preset.beta
}

const degToRad = (deg) => (deg * Math.PI) / 180

const applyPreviewAdjustments = () => {
    if (!previewMesh || !previewBaseRotation || !previewBaseScaling) {
        return
    }

    const safeScaleX = Math.max(scaleXMultiplier.value ?? 1, 0)
    const safeScaleY = Math.max(scaleYMultiplier.value ?? 1, 0)
    const safeScaleZ = Math.max(scaleZMultiplier.value ?? 1, 0)
    scaleXMultiplier.value = safeScaleX
    scaleYMultiplier.value = safeScaleY
    scaleZMultiplier.value = safeScaleZ

    previewMesh.rotation.set(
        previewBaseRotation.x + degToRad(rotationXDeg.value || 0),
        previewBaseRotation.y + degToRad(rotationYDeg.value || 0),
        previewBaseRotation.z + degToRad(rotationZDeg.value || 0)
    )
    previewMesh.scaling.set(
        previewBaseScaling.x * safeScaleX,
        previewBaseScaling.y * safeScaleY,
        previewBaseScaling.z * safeScaleZ
    )
    previewMesh.computeWorldMatrix(true)
}

const getSelectedPreviewItem = () => {
    return selectedPreviewItem.value
}

const applyMaterialIndexToPreview = (materialIndex) => {
    const previewItem = getSelectedPreviewItem()
    if (!previewMesh || !previewItem) {
        return
    }
    const materialSlots = currentMaterialSlots.value
    const maxIndex = Math.max(materialSlots - 1, 0)
    const safeIndex = clamp(materialIndex, 0, maxIndex)
    if (previewMatIndex.value !== ALL_MATERIAL_INDEX && safeIndex !== previewMatIndex.value) {
        previewMatIndex.value = safeIndex
    }
    if (selectedPreviewOption.value?.medievalSword) {
        previewMaterial = getMedievalSwordMaterial(scene, safeIndex)
        previewMesh.material = previewMaterial
        applyPreviewMaterialSettings()
        return
    }
    const atlasIndex = previewItem.materialAtlasIndices?.get(safeIndex) ?? previewItem.materialAtlasFallbackIndex
    applyAtlasIndexToMesh(previewMesh, previewItem.matCols, previewItem.matRows, atlasIndex)
}

const applyCurrentMaterialIndex = () => {
    const materialIndex = previewMatIndex.value === ALL_MATERIAL_INDEX ? 0 : previewMatIndex.value
    applyMaterialIndexToPreview(materialIndex)
}

const applyPreviewMaterialSettings = () => {
    const safeMetallic = clamp(materialMetallic.value ?? defaultMetallic.value, 0, 1)
    const safeRoughness = clamp(materialRoughness.value ?? 1, 0, 1)
    const safeDirectIntensity = clamp(materialDirectIntensity.value ?? 1.5, 0, 3)
    const safeEnvironmentIntensity = clamp(materialEnvironmentIntensity.value ?? 1, 0, 5)

    materialMetallic.value = safeMetallic
    materialRoughness.value = safeRoughness
    materialDirectIntensity.value = safeDirectIntensity
    materialEnvironmentIntensity.value = safeEnvironmentIntensity

    if (!previewMaterial) {
        return
    }

    previewMaterial.metallic = safeMetallic
    previewMaterial.roughness = safeRoughness
    previewMaterial.directIntensity = safeDirectIntensity
    previewMaterial.environmentIntensity = safeEnvironmentIntensity
}

const loadPreview = async () => {
    if (!scene) {
        return
    }

    const previewItem = getSelectedPreviewItem()
    if (!previewItem) {
        return
    }

    const loadId = ++previewLoadId
    if (previewMesh) {
        previewMesh.dispose()
        previewMesh = null
    }
    previewMaterial = null

    const isWeapon = previewCategory.value === 'WEAPON'
    const leatherArmor = !isWeapon && isLeatherArmor.value
    const weaponAsset = selectedPreviewOption.value
    if (isWeapon && !weaponAsset) {
        return
    }
    const armorAsset = selectedArmorAsset.value
    if (!isWeapon && !armorAsset) {
        return
    }
    let mesh
    if (isWeapon && weaponAsset.medievalSword) {
        const container = await loadMedievalSwordMeshes(scene)
        try {
            if (loadId !== previewLoadId) return
            const source = container.meshes.find(mesh => mesh.name === previewItem.model)
            if (!(source instanceof Mesh)) return
            source.position.setAll(0)
            mesh = Mesh.MergeMeshes([source], true, true)
        } finally {
            container.dispose()
        }
    } else if (leatherArmor) {
        const geometry = await loadRawArmorGeometry(scene, armorAsset.modelFile)
        if (loadId !== previewLoadId) return
        mesh = new Mesh(previewItem.model, scene)
        geometry.applyToMesh(mesh)
    } else {
        const modelPath = isWeapon
            ? `weapons/${weaponAsset.modelFile}?v=${weaponAsset.cacheVersion ?? TRIPO_WEAPON_CACHE_VERSION}`
            : `armors/${armorAsset.modelFile}`
        const importResult = await SceneLoader.ImportMeshAsync('', '/models/equip/', modelPath, scene)
        const sourceMeshes = importResult.meshes.filter((source) => source instanceof Mesh && source.getTotalVertices() > 0)
        if (sourceMeshes.length === 0) return
        mesh = Mesh.MergeMeshes(sourceMeshes, true, true)
    }

    if (!mesh) return
    if (loadId !== previewLoadId) {
        mesh.dispose()
        return
    }

    mesh.position.copyFrom(previewItem.pos ?? Vector3.Zero())
    mesh.rotationQuaternion = null
    mesh.rotation.copyFrom(previewItem.rot ?? Vector3.Zero())
    mesh.scaling.copyFrom(previewItem.scale)
    previewMesh = mesh
    previewBaseRotation = mesh.rotation.clone()
    previewBaseScaling = mesh.scaling.clone()
    loadSettingsForCurrentSelection()

    if (isWeapon && weaponAsset.medievalSword) {
        previewMaterial = getMedievalSwordMaterial(scene, previewMatIndex.value)
    } else if (isWeapon) {
        previewMaterial = Materials.getPBRCustomMaterialFrom(
            scene,
            `modelRenderMaterial-${previewCategory.value}-${previewItem.model}`,
            `${BASE_EQUIP_MATERIAL_PATH}weapons/`,
            `${weaponAsset.atlasFile}?v=${weaponAsset.cacheVersion ?? TRIPO_WEAPON_CACHE_VERSION}`,
            1 / previewItem.matCols,
            1 / previewItem.matRows,
            false,
            {
                metallic: 0.5,
                roughness: 0.9,
                directIntensity: 1.5,
                environmentIntensity: 1.2,
            },
            false,
        )
        previewMaterial.usePhysicalLightFalloff = false
    } else if (leatherArmor) {
        previewMaterial = createLeatherArmorMaterial(scene, `modelRenderMaterial-${previewItem.model}`, armorAsset)
    } else {
        previewMaterial = Materials.getPBRCustomMaterialFrom(
            scene,
            `modelRenderMaterial-${previewItem.model}`,
            `${BASE_EQUIP_MATERIAL_PATH}armors/`,
            armorAsset.albedoFile,
            1 / 4,
            1 / 4,
            false,
            armorAsset,
            false,
        )
        const normalTexture = new Texture(
            `${BASE_EQUIP_MATERIAL_PATH}armors/${armorAsset.normalFile}?v=20261021-single-tile`,
            scene,
            { invertY: false },
        )
        normalTexture.gammaSpace = false
        normalTexture.wrapU = Texture.WRAP_ADDRESSMODE
        normalTexture.wrapV = Texture.WRAP_ADDRESSMODE
        previewMaterial.bumpTexture = normalTexture
    }
    previewMaterial.backFaceCulling = false
    previewMaterial.twoSidedLighting = false
    mesh.material = previewMaterial
    applyPreviewMaterialSettings()

    applyCurrentMaterialIndex()
    applyPreviewAdjustments()
    mesh.computeWorldMatrix(true)
    frameMesh(mesh)
}

const initScene = async () => {
    const canvas = renderCanvasRef.value
    if (!canvas || engine) {
        return
    }

    const previewEngine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true })
    engine = previewEngine
    scene = new Scene(previewEngine)
    scene.clearColor = new Color4(0, 0, 0, 1)
    scene.imageProcessingConfiguration.exposure = 1.2
    scene.environmentTexture = CubeTexture.CreateFromPrefilteredData('environment_specular.env', scene)
    scene.environmentIntensity = 0.3

    camera = new ArcRotateCamera('modelRenderCamera', -Math.PI / 4, Math.PI / 3, 4, Vector3.Zero(), scene)
    // Small pieces are framed less than one world unit from the camera.
    camera.minZ = 0.01
    camera.detachControl()

    const light = new DirectionalLight('modelRenderSunLight', new Vector3(-0.75, -0.75, 0.3), scene)
    light.position = new Vector3(30, 30, 30)
    light.diffuse = new Color3(1, 0.91, 0.88)
    light.intensity = 1.5

    await loadPreview()
    if (engine !== previewEngine) return

    engine.runRenderLoop(() => {
        scene?.render()
    })

    engine.resize()
}

const openDialog = () => {
    dialogVisible.value = true
    nextTick(() => {
        initScene().catch((error) => {
            console.error('Model render scene init failed', error)
        })
    })
}

const closeDialog = () => {
    dialogVisible.value = false
    disposeScene()
}

const onDialogKeyDown = (event) => {
    if (!dialogVisible.value) {
        return
    }
    if (event.key === 'Escape') {
        closeDialog()
    }
}

const onWindowResize = () => {
    if (!dialogVisible.value || !engine) {
        return
    }
    engine.resize()
}

const getMaterialName = (materialIndex) => {
    return currentMaterialOptions.value.find((option) => option.index === materialIndex)?.label
}

const getExportMaterialIndexes = () => {
    if (previewMatIndex.value !== ALL_MATERIAL_INDEX) {
        return [previewMatIndex.value]
    }

    return Array.from({ length: currentMaterialSlots.value }, (_, index) => index)
        .filter((index) => getMaterialName(index) !== 'Reserved')
}

const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
}

const downloadCanvasPng = async () => {
    const canvas = renderCanvasRef.value
    if (!canvas || savingMaterials.value) {
        return
    }

    const previewItem = getSelectedPreviewItem()
    if (!previewItem) {
        return
    }
    persistSettingsForCurrentSelection()
    const inventoryBaseName = selectedPreviewOption.value?.inventoryBaseName
    const armorInventoryBaseName = ARMOR_INVENTORY_BASE_NAMES[selectedPreviewOption.value?.key]
    const suffix = imageVariant.value === 'DROP' ? '_drop' : ''
    const exportMaterialIndexes = getExportMaterialIndexes()
    const restoredMaterialIndex = previewMatIndex.value === ALL_MATERIAL_INDEX ? 0 : previewMatIndex.value
    const renderScene = scene
    const sword = selectedPreviewOption.value?.medievalSword
    let disposeObserver
    const sceneClosed = sword && renderScene && new Promise(resolve => {
        disposeObserver = renderScene.onDisposeObservable.addOnce(resolve)
    })

    savingMaterials.value = true
    try {
        for (const materialIndex of exportMaterialIndexes) {
            applyMaterialIndexToPreview(materialIndex)
            if (sceneClosed) await Promise.race([renderScene.whenReadyAsync(), sceneClosed])
            if (scene !== renderScene) return
            renderScene?.render()

            const blob = await canvasToPngBlobWithTransparentColor(canvas)
            if (!blob) {
                continue
            }

            const materialName = getMaterialName(materialIndex)
            const materialFileName = materialName?.toLowerCase().replaceAll(' ', '-')
            const imageBaseName = materialFileName && (inventoryBaseName || armorInventoryBaseName)
                ? `${materialFileName}-${inventoryBaseName || armorInventoryBaseName}`
                : previewItem.model
            downloadBlob(blob, `${imageBaseName}${suffix}.png`)
        }
    } finally {
        if (disposeObserver) renderScene.onDisposeObservable.remove(disposeObserver)
        if (scene === renderScene) {
            applyMaterialIndexToPreview(restoredMaterialIndex)
            scene?.render()
        }
        savingMaterials.value = false
    }
}

const centerPreviewMesh = () => {
    if (!previewMesh) {
        return
    }
    frameMesh(previewMesh)
}

watch(previewCategory, async () => {
    previewMatIndex.value = 0
    const firstOption = currentModelOptions.value[0]
    const nextKey = firstOption?.key ?? ''
    const keyChanged = selectedModelKey.value !== nextKey
    selectedModelKey.value = nextKey
    if (keyChanged || !dialogVisible.value || !scene) {
        return
    }
    await loadPreview()
})

watch(selectedModelKey, async () => {
    if (!dialogVisible.value || !scene) {
        return
    }
    await loadPreview()
})

watch(imageVariant, () => {
    loadSettingsForCurrentSelection()
    applyPreviewAdjustments()
    applyPreviewMaterialSettings()
    if (!camera || !previewMesh) {
        return
    }
    frameMesh(previewMesh)
})

watch(currentMaterialSlots, () => {
    if (previewMatIndex.value === ALL_MATERIAL_INDEX) {
        return
    }
    const safeIndex = clamp(previewMatIndex.value, 0, Math.max(currentMaterialSlots.value - 1, 0))
    if (safeIndex !== previewMatIndex.value) {
        previewMatIndex.value = safeIndex
    }
})

watch(previewMatIndex, () => {
    applyCurrentMaterialIndex()
})

watch([materialMetallic, materialRoughness, materialDirectIntensity, materialEnvironmentIntensity], () => {
    applyPreviewMaterialSettings()
})

onMounted(() => {
    window.addEventListener('keydown', onDialogKeyDown)
    window.addEventListener('resize', onWindowResize)
})

onUnmounted(() => {
    window.removeEventListener('keydown', onDialogKeyDown)
    window.removeEventListener('resize', onWindowResize)
    disposeScene()
})

defineExpose({
    openDialog,
})
</script>

<style scoped>
.model-render-dialog-window {
    width: 672px;
    max-width: min(672px, 94vw);
}

.model-render-dialog-content {
    display: flex;
    flex-direction: row;
    align-items: flex-start;
    flex-wrap: nowrap;
    gap: 8px;
    padding: 8px;
}

.model-render-left-panel {
    width: 200px;
    max-width: 100%;
    border: 1px dashed rgba(255, 255, 255, 0.2);
    background: rgba(255, 255, 255, 0.03);
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
}

.model-render-right-panel {
    width: 440px;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
}

.model-render-canvas {
    width: 300px;
    height: 300px;
    display: block;
    border: 1px solid rgba(255, 255, 255, 0.2);
    background: #0d0d12;
}

.model-render-controls {
    width: 100%;
    max-width: 100%;
    border: 1px dashed rgba(255, 255, 255, 0.2);
    background: rgba(255, 255, 255, 0.03);
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
}

.model-render-controls-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
}

.model-render-control {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 11px;
}

.model-render-control input {
    width: 100%;
}

.model-render-control select {
    width: 100%;
}

.model-render-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
}

.model-render-action-button {
    width: 100%;
}
</style>
