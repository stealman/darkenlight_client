<template>
    <div v-if="dialogVisible" class="dialog-backdrop" @click.self="closeDialog" data-click-sound="self">
        <div class="dialog-window adaptive model-render-dialog-window">
            <DialogFrame />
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
                    <label v-if="!isWoodenWeapon" class="model-render-control">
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
import DialogFrame from '@/vue/views/DialogFrame.vue'
import { ArcRotateCamera, Camera, Color3, Color4, CubeTexture, DirectionalLight, Engine, Mesh, Scene, SceneLoader, Vector2, Vector3, VertexData } from '@babylonjs/core'
import { WOODEN_WEAPON_MATERIAL_NAMES } from '@/babylon/item/codebook/weaponAtlasMaterials'
import { magicWeaponModels } from '@/data/items/item'
import { getMedievalWeaponMaterial, isWoodenWeaponSet, loadMedievalWeaponMeshes } from '@/babylon/item/codebook/medievalWeapons'
import { WeaponModelsCb } from '@/babylon/item/codebook/weaponModelsCb'
import { ArmorModelsCb, BASE_EQUIP_MATERIAL_PATH, TEXTURED_ARMOR_ASSETS, chainArmorModels, createArmorMaterial, fittedArmorParts } from '@/babylon/item/codebook/armorsModelsCb'
import { ArmorWeathering, chainSoot } from '@/babylon/item/armorWeathering'
import { greavesStyles, greavesWeatheringSeed } from '@/babylon/item/codebook/greaves'
import { LeatherArmorMaterials } from '@game/character/items/codebook/armorsCodebook'
import { loadRawArmorGeometry } from '@/babylon/character/characterEquipmentFitting'
import { createFittedArmorMaterial, fittedArmorStyle } from '@/babylon/character/characterMaterial'
import { loadActorTemplate } from '@/babylon/loadActorTemplate'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { ArmorMaterialCatalog } from '@/babylon/item/codebook/armorMaterialCatalog'
import { Materials } from '@/babylon/materials'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { canvasToPngBlobWithTransparentColor } from '@/utils/pngUtils'

const MODEL_RENDER_SETTINGS_LS_KEY = 'model-render-settings'
const ALL_MATERIAL_INDEX = -1
const ALL_MATERIAL_OPTION = { index: ALL_MATERIAL_INDEX, label: 'ALL' }

const TRIPO_WEAPON_CACHE_VERSION = '20261103-silver-atlas-v1'
const WEAPON_MATERIAL_OPTIONS = ['Steel', 'Pyroxide', 'Geonite', 'Mythril', 'Chaotite', 'Reserved', 'Silver']
    .map((label, index) => ({ index, label }))
const WOODEN_WEAPON_MATERIAL_OPTIONS = WOODEN_WEAPON_MATERIAL_NAMES.map((label, index) => ({ index, label }))
const WEAPON_OPTIONS = [
    { key: 'LONGSWORD', weaponSet: 'swords', inventoryBaseName: 'longsword' },
    { key: 'BROADSWORD', weaponSet: 'swords', inventoryBaseName: 'broadsword' },
    { key: 'GREATSWORD', weaponSet: 'swords', inventoryBaseName: 'greatsword' },
    { key: 'SABER', weaponSet: 'swords', inventoryBaseName: 'saber' },
    { key: 'FALCHION', weaponSet: 'swords', inventoryBaseName: 'falchion' },
    { key: 'TWO_HANDED_SWORD', weaponSet: 'swords', inventoryBaseName: 'two-handed-sword' },
    { key: 'LARGE_BATTLE_AXE', weaponSet: 'axes', inventoryBaseName: 'large-battle-axe' },
    { key: 'BEARDED_HAND_AXE', weaponSet: 'axes', inventoryBaseName: 'bearded-hand-axe' },
    { key: 'DOUBLE_BIT_HAND_AXE', weaponSet: 'axes', inventoryBaseName: 'double-bit-hand-axe' },
    { key: 'GREATAXE', weaponSet: 'axes', inventoryBaseName: 'great-axe' },
    { key: 'HALBERD', weaponSet: 'polearms', inventoryBaseName: 'halberd' },
    { key: 'GUARD_SPEAR', weaponSet: 'polearms', inventoryBaseName: 'guard-spear' },
    { key: 'BARDICHE', weaponSet: 'polearms', inventoryBaseName: 'bardiche' },
    { key: 'PICKAXE', modelFile: 'pickaxe.glb', atlasFile: 'pickaxe.jpg', inventoryBaseName: 'pickaxe' },
    { key: 'HAND_AXE', weaponSet: 'axes', inventoryBaseName: 'hand-axe' },
    { key: 'BATTLE_AXE', weaponSet: 'axes', inventoryBaseName: 'battle-axe' },
    { key: 'HUNTING_SPEAR', weaponSet: 'polearms', inventoryBaseName: 'hunting-spear' },
    { key: 'LIGHT_MACE', weaponSet: 'maces', inventoryBaseName: 'light-mace' },
    { key: 'WARMACE', weaponSet: 'maces', inventoryBaseName: 'warmace' },
    { key: 'WARHAMMER', weaponSet: 'maces', inventoryBaseName: 'warhammer' },
    { key: 'HUNTINGBOW', weaponSet: 'bows', inventoryBaseName: 'hunting-bow', materialOptions: WOODEN_WEAPON_MATERIAL_OPTIONS },
    { key: 'RECURVE_BOW', weaponSet: 'bows', inventoryBaseName: 'recurve-bow', materialOptions: WOODEN_WEAPON_MATERIAL_OPTIONS },
    { key: 'BATTLEBOW', weaponSet: 'bows', inventoryBaseName: 'battle-bow', materialOptions: WOODEN_WEAPON_MATERIAL_OPTIONS },
    { key: 'RANGER_BOW', weaponSet: 'bows', inventoryBaseName: 'ranger-bow', materialOptions: WOODEN_WEAPON_MATERIAL_OPTIONS },
    ...magicWeaponModels.map(({key, label}) => ({
        key, label, weaponSet: 'magic', inventoryBaseName: key.toLowerCase(), materialOptions: WOODEN_WEAPON_MATERIAL_OPTIONS,
    })),
].map((weapon) => {
    const item = WeaponModelsCb[weapon.key]
    return { ...weapon, item, label: weapon.label ?? `${weapon.key} (${item.model})` }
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
const selectedGreaves = computed(() => previewCategory.value === 'ARMOR' && greavesStyles.get(selectedPreviewItem.value?.id))
// Items share one inventory icon across body types. Drops use their own loose meshes.
const fittedStyle = computed(() => {
    if (previewCategory.value !== 'ARMOR') return
    const id = selectedPreviewItem.value?.id
    if (fittedArmorParts.has(id)) return fittedArmorStyle(chainArmorModels.has(id) ? 'mail' : 'plate', 'M')
    if (selectedGreaves.value) return fittedArmorStyle(selectedGreaves.value, 'M')
})
const inventoryStyle = computed(() => imageVariant.value === 'INVENTORY' && fittedStyle.value)
const isLeatherArmor = computed(() => selectedPreviewOption.value?.key.startsWith('LEATHER_'))
const isWoodenWeapon = computed(() => isWoodenWeaponSet(selectedPreviewOption.value?.weaponSet))
const defaultMetallic = computed(() => isWoodenWeapon.value ? 0 : selectedPreviewOption.value?.weaponSet ? 1 : 0.75)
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
let armorDefaults = null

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

// Show the outer plates and straps instead of the arm socket.
const ARMOR_YAW = {
    SHIELD: 15,
    PAULDRON_MALE: -98,
    CHAIN_PAULDRONS_MALE: 146,
    LEATHER_PAULDRONS: -90,
}
const INVENTORY_YAW = { PAULDRON_MALE: -78, CHAIN_PAULDRONS_MALE: -96 }
// Fit the inventory silhouette in camera space without changing the model or its drop.
const INVENTORY_WIDTH = {
    HELM_MALE: 0.81,
    CHAIN_COIF_MALE: 0.85,
    PLATE_ARMOR_MALE: 0.87,
    CHAIN_MAIL_MALE: 0.85,
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

const getCurrentSettingsKey = () => {
    const category = previewCategory.value === 'ARMOR' ? 'ARMOR_SOOT' : previewCategory.value
    const inventory = imageVariant.value === 'INVENTORY' && (fittedStyle.value || selectedModelKey.value in INVENTORY_YAW)
    return `${inventory ? 'ARMOR_FITTED' : category}_${selectedModelKey.value}_${imageVariant.value}`
}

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
        rotationXDeg.value = selectedGreaves.value && imageVariant.value === 'DROP' ? -90 : 0
        const yaw = imageVariant.value === 'INVENTORY' ? INVENTORY_YAW[selectedModelKey.value] : undefined
        rotationYDeg.value = previewCategory.value === 'ARMOR' ? yaw ?? ARMOR_YAW[selectedModelKey.value] ?? 0 : 0
        rotationZDeg.value = 0
        scaleXMultiplier.value = 1
        scaleYMultiplier.value = 1
        scaleZMultiplier.value = 1
        const defaults = previewCategory.value === 'ARMOR' ? armorDefaults : null
        materialMetallic.value = defaults?.metallic ?? defaultMetallic.value
        materialRoughness.value = defaults?.roughness ?? 1
        materialDirectIntensity.value = defaults?.directIntensity ?? 1.5
        materialEnvironmentIntensity.value = defaults?.environmentIntensity ?? 1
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
    armorDefaults = null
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

    if (previewCategory.value === 'ARMOR') {
        const drop = imageVariant.value === 'DROP'
        const size = Math.max(0.01, maxExtent * (drop ? 0.76 : 0.68))
        camera.mode = Camera.ORTHOGRAPHIC_CAMERA
        camera.target = center
        camera.alpha = 1.12
        camera.beta = drop ? 0.55 : 1.27
        camera.radius = 4
        const width = drop ? 1 : (INVENTORY_WIDTH[selectedModelKey.value] ?? 1)
        camera.orthoLeft = -size / width
        camera.orthoRight = size / width
        camera.orthoBottom = -size
        camera.orthoTop = size
        return
    }
    camera.mode = Camera.PERSPECTIVE_CAMERA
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
    const weaponSet = selectedPreviewOption.value?.weaponSet
    if (weaponSet) {
        previewMaterial = getMedievalWeaponMaterial(scene, weaponSet, safeIndex)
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
    const safeMetallic = isWoodenWeapon.value ? 0 : clamp(materialMetallic.value ?? defaultMetallic.value, 0, 1)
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

// The skinned wardrobe also contains the shirt and hands. Only the trousers
// and boots sample the lower half of the fitted atlas. Keep both UV sets.
const loadInventoryGreaves = async (scene, style) => {
    const source = await loadActorTemplate(modelAssetUrl('/models/human/wardrobe_male.glb', scene), scene)
    try {
        const mesh = source.meshes.find(m => m.name === style)
        const data = VertexData.ExtractFromMesh(mesh)
        const legs = new VertexData()
        const remap = new Map()
        legs.indices = []
        legs.positions = []
        legs.normals = []
        legs.uvs = []
        legs.uvs2 = []
        for (const i of data.indices) {
            if (data.uvs[2 * i + 1] < 0.5) continue
            if (!remap.has(i)) {
                remap.set(i, remap.size)
                for (const attr of ['positions', 'normals']) legs[attr].push(...data[attr].subarray(i * 3, i * 3 + 3))
                for (const attr of ['uvs', 'uvs2']) legs[attr].push(...data[attr].subarray(i * 2, i * 2 + 2))
            }
            legs.indices.push(remap.get(i))
        }
        return legs
    } finally {
        source.dispose()
    }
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
        // Armour previews own their material. Weapon sets share theirs.
        previewMesh.dispose(false, !!armorDefaults)
        previewMesh = null
    }
    armorDefaults = null
    previewMaterial = null

    const isWeapon = previewCategory.value === 'WEAPON'
    const weaponAsset = selectedPreviewOption.value
    if (isWeapon && !weaponAsset) {
        return
    }
    const armorAsset = selectedArmorAsset.value
    const greaves = selectedGreaves.value
    const fitted = inventoryStyle.value
    if (!isWeapon && !armorAsset && !greaves) {
        return
    }
    let mesh
    if (isWeapon && weaponAsset.weaponSet) {
        const container = await loadMedievalWeaponMeshes(scene, weaponAsset.weaponSet)
        try {
            if (loadId !== previewLoadId) return
            const source = container.meshes.find(mesh => mesh.name === previewItem.model)
            if (!(source instanceof Mesh)) return
            source.position.setAll(0)
            mesh = Mesh.MergeMeshes([source], true, true)
        } finally {
            container.dispose()
        }
    } else if (!isWeapon) {
        const part = fittedArmorParts.get(previewItem.id)
        const geometry = fitted && greaves
            ? await loadInventoryGreaves(scene, greaves)
            : await loadRawArmorGeometry(scene, fitted ? `${fitted}-${part}.glb` : armorAsset?.modelFile ?? previewItem.model + '.glb')
        if (loadId !== previewLoadId) return
        mesh = new Mesh(previewItem.model, scene)
        geometry.applyToMesh(mesh)
    } else {
        const modelPath = `weapons/${weaponAsset.modelFile}?v=${weaponAsset.cacheVersion ?? TRIPO_WEAPON_CACHE_VERSION}`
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
    if (fitted && greaves) mesh.rotation.y = -Math.PI / 2
    previewMesh = mesh
    previewBaseRotation = mesh.rotation.clone()
    previewBaseScaling = mesh.scaling.clone()

    if (isWeapon && weaponAsset.weaponSet) {
        previewMaterial = getMedievalWeaponMaterial(scene, weaponAsset.weaponSet, previewMatIndex.value)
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
    } else {
        previewMaterial = fitted ? createFittedArmorMaterial(scene, fitted) : createArmorMaterial(scene, previewItem)
        // Open shells have no wearer in the icon. Shade the inside of the
        // coif and armholes so the far side cannot read as a solid front.
        if (fitted && !greaves) previewMaterial.Fragment_Before_FragColor(`
            finalColor.rgb *= mix(0.18, 1.0, smoothstep(-0.15, 0.0, dot(geometricNormalW, viewDirectionW)));
        `)
        if (chainArmorModels.has(previewItem.id)) {
            const weathering = chainSoot(() => true)
            const bounds = mesh.getBoundingInfo().boundingBox
            if (greaves) ArmorWeathering.forGreaves(previewMaterial, weathering, greavesWeatheringSeed, fitted ? undefined : bounds)
            else ArmorWeathering.forEquipment(previewMaterial, weathering, previewItem.id, bounds)
        }
        const { metallic, roughness, directIntensity, environmentIntensity } = previewMaterial
        armorDefaults = { metallic, roughness, directIntensity, environmentIntensity }
    }
    loadSettingsForCurrentSelection()
    scene.imageProcessingConfiguration.exposure = isWeapon ? 1.2 : 1.28
    scene.environmentIntensity = isWeapon ? 0.3 : 0.43
    scene.getLightByName('modelRenderSunLight').setEnabled(isWeapon)
    for (const light of scene.lights) {
        if (light.name.startsWith('armor-')) light.setEnabled(!isWeapon)
    }
    // Raw GLB geometry has no imported parent to correct its winding.
    // Keep the authored normals and show both sides of the open shells.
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
    scene.environmentTexture = CubeTexture.CreateFromPrefilteredData('environment_specular.env', scene)

    camera = new ArcRotateCamera('modelRenderCamera', -Math.PI / 4, Math.PI / 3, 4, Vector3.Zero(), scene)
    // Small pieces are framed less than one world unit from the camera.
    camera.minZ = 0.01
    camera.detachControl()

    const light = new DirectionalLight('modelRenderSunLight', new Vector3(-0.75, -0.75, 0.3), scene)
    light.position = new Vector3(30, 30, 30)
    light.diffuse = new Color3(1, 0.91, 0.88)
    light.intensity = 1.5

    // Use the same key, fill and rim lights across the entire armour set.
    const key = new DirectionalLight('armor-key', new Vector3(-0.72, -1, -0.8), scene)
    key.diffuse = new Color3(1, 0.94, 0.87)
    key.intensity = 2.15
    const fill = new DirectionalLight('armor-fill', new Vector3(0.9, -0.35, -0.2), scene)
    fill.diffuse = new Color3(0.76, 0.87, 1)
    fill.intensity = 1.12
    const rim = new DirectionalLight('armor-rim', new Vector3(0.18, -0.4, 1), scene)
    rim.intensity = 1.65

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
    let disposeObserver
    const sceneClosed = renderScene && new Promise(resolve => {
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
    if (fittedStyle.value) return loadPreview()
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
    gap: var(--space-sm);
    padding: var(--space-sm);
}

.model-render-left-panel {
    width: 200px;
    max-width: 100%;
    border: 1px dashed var(--shine);
    background: var(--wash);
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    padding: var(--space-sm);
}

.model-render-right-panel {
    width: 440px;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-sm);
}

.model-render-canvas {
    width: 300px;
    height: 300px;
    display: block;
    border: 1px solid var(--shine);
    background: var(--preview-bg);
}

.model-render-controls {
    width: 100%;
    max-width: 100%;
    border: 1px dashed var(--shine);
    background: var(--wash);
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    padding: var(--space-sm);
}

.model-render-controls-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-sm);
}

.model-render-control {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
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
    gap: var(--space-sm);
}

.model-render-action-button {
    width: 100%;
}
</style>
