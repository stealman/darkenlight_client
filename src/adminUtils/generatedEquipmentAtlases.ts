import type { EquipManager } from '@/babylon/item/equipManager'
import { DynamicTexture, PBRMaterial, Scene, Texture } from '@babylonjs/core'
import { type MaterialFamily, type GeneratedArmorMaterialParameters } from './adminUtils'
import { GENERATED_ARMOR_ATLAS_SIZE, GENERATED_ARMOR_ATLAS_COLUMNS, GENERATED_ARMOR_TILE_SIZE, MODEL_IDS, materialOptions, weaponMaterialOptions, bowMaterialOptions, atlasMaterialSettingsByFamily } from './previewEquipmentOptions'

export function loadAtlasLayer(path: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = () => reject(new Error(`Could not load generated armor atlas layer: ${path}`))
        image.src = path
    })
}

export interface ArmorAtlasLayers {
    primary: HTMLImageElement
    secondary?: HTMLImageElement
    primaryOnTop: boolean
}

async function loadArmorAtlasLayers(primaryPath: string, secondaryPath: string, primaryOnTop = true): Promise<ArmorAtlasLayers> {
    const [primary, secondary] = await Promise.all([
        loadAtlasLayer(primaryPath),
        loadAtlasLayer(secondaryPath),
    ])
    return { primary, secondary, primaryOnTop }
}

function clampColorChannel(value: number): number {
    return Math.max(0, Math.min(255, Math.round(value)))
}

function createProcessedPrimaryLayer(
    primary: HTMLImageElement,
    parameters: GeneratedArmorMaterialParameters,
): HTMLCanvasElement {
    const canvas = document.createElement('canvas')
    canvas.width = GENERATED_ARMOR_TILE_SIZE
    canvas.height = GENERATED_ARMOR_TILE_SIZE
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(primary, 0, 0, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)

    const imageData = context.getImageData(0, 0, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)
    const pixels = imageData.data
    const contrast = parameters.contrast * 2.55
    const contrastFactor = (259 * (contrast + 255)) / (255 * (259 - contrast))
    const brightnessOffset = parameters.brightness * 2.55
    const redOffset = parameters.hueR * 2.55
    const greenOffset = parameters.hueG * 2.55
    const blueOffset = parameters.hueB * 2.55

    for (let index = 0; index < pixels.length; index += 4) {
        pixels[index] = clampColorChannel(contrastFactor * (pixels[index] - 128) + 128 + brightnessOffset + redOffset)
        pixels[index + 1] = clampColorChannel(contrastFactor * (pixels[index + 1] - 128) + 128 + brightnessOffset + greenOffset)
        pixels[index + 2] = clampColorChannel(contrastFactor * (pixels[index + 2] - 128) + 128 + brightnessOffset + blueOffset)
    }
    context.putImageData(imageData, 0, 0)
    return canvas
}

export function renderGeneratedArmorAtlas(
    texture: DynamicTexture,
    layers: ArmorAtlasLayers,
    materialSettings: Record<string, GeneratedArmorMaterialParameters>,
    options = materialOptions,
) {
    const context = texture.getContext() as unknown as CanvasRenderingContext2D
    context.clearRect(0, 0, GENERATED_ARMOR_ATLAS_SIZE, GENERATED_ARMOR_ATLAS_SIZE)
    const processedPrimaryLayers = new Map<number, HTMLCanvasElement>()
    options.forEach((option) => {
        processedPrimaryLayers.set(
            option.value,
            createProcessedPrimaryLayer(layers.primary, materialSettings[String(option.value)]),
        )
    })
    const fallbackPrimary = processedPrimaryLayers.get(options[0].value)!

    for (let tileIndex = 0; tileIndex < GENERATED_ARMOR_ATLAS_COLUMNS * GENERATED_ARMOR_ATLAS_COLUMNS; tileIndex++) {
        const tileX = tileIndex % GENERATED_ARMOR_ATLAS_COLUMNS
        const tileY = Math.floor(tileIndex / GENERATED_ARMOR_ATLAS_COLUMNS)
        const x = tileX * GENERATED_ARMOR_TILE_SIZE
        const y = tileY * GENERATED_ARMOR_TILE_SIZE
        const material = options.find((option) => option.atlasTile === tileIndex)
        const primary = material ? processedPrimaryLayers.get(material.value)! : fallbackPrimary
        if (layers.secondary && layers.primaryOnTop) {
            context.drawImage(layers.secondary, x, y, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)
            context.drawImage(primary, x, y, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)
        } else {
            context.drawImage(primary, x, y, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)
            if (layers.secondary) context.drawImage(layers.secondary, x, y, GENERATED_ARMOR_TILE_SIZE, GENERATED_ARMOR_TILE_SIZE)
        }
    }
    texture.update(false)
}

export function createGeneratedArmorAtlas(
    scene: Scene,
    name: string,
    layers: ArmorAtlasLayers,
    materialSettings: Record<string, GeneratedArmorMaterialParameters>,
    options = materialOptions,
): DynamicTexture {
    const texture = new DynamicTexture(
        name,
        { width: GENERATED_ARMOR_ATLAS_SIZE, height: GENERATED_ARMOR_ATLAS_SIZE },
        scene,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
        undefined,
        false,
    )
    texture.gammaSpace = true
    texture.uScale = 1 / GENERATED_ARMOR_ATLAS_COLUMNS
    texture.vScale = 1 / GENERATED_ARMOR_ATLAS_COLUMNS
    renderGeneratedArmorAtlas(texture, layers, materialSettings, options)
    return texture
}

export function normalizeAtlasParameter(value: unknown): number {
    const number = Number(value)
    return Number.isFinite(number) ? Math.max(-100, Math.min(100, number)) : 0
}

function getEquipAtlasIndex(atlasTile: number): number {
    const tileX = atlasTile % GENERATED_ARMOR_ATLAS_COLUMNS
    const tileY = Math.floor(atlasTile / GENERATED_ARMOR_ATLAS_COLUMNS)
    return (GENERATED_ARMOR_ATLAS_COLUMNS - 1 - tileY) * GENERATED_ARMOR_ATLAS_COLUMNS + tileX
}

export function exportAtlasAsJpeg(texture: DynamicTexture, fileName: string) {
    const context = texture.getContext() as unknown as CanvasRenderingContext2D
    const exportCanvas = document.createElement('canvas')
    exportCanvas.width = context.canvas.width
    exportCanvas.height = context.canvas.height
    const exportContext = exportCanvas.getContext('2d')!
    exportContext.fillStyle = '#000'
    exportContext.fillRect(0, 0, exportCanvas.width, exportCanvas.height)
    exportContext.drawImage(context.canvas, 0, 0)
    exportCanvas.toBlob((blob) => {
        if (blob == null) return
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = fileName
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 0)
    }, 'image/jpeg', 0.82)
}

interface EquipmentAtlasDefinition {
    id: number
    family: Exclude<MaterialFamily, 'leather'>
    name: string
    filename: string
    primary: string
    secondary: string
}

const equipmentAtlases: EquipmentAtlasDefinition[] = [
    {id: MODEL_IDS.battleBow, family: 'bow', name: 'adminUtilsGeneratedBattleBowAtlas', filename: 'battlebow.jpg',
        primary: '/models/equip/weapons/battlebow_primary.png', secondary: '/models/equip/weapons/battlebow_secondary.png'},
    {id: MODEL_IDS.recurveBow, family: 'bow', name: 'adminUtilsGeneratedRecurveBowAtlas', filename: 'recurvebow.jpg',
        primary: '/models/equip/weapons/recurvebow_primary.png', secondary: '/models/equip/weapons/recurvebow_secondary.png'},
    {id: MODEL_IDS.crystalWand, family: 'bow', name: 'adminUtilsGeneratedCrystalWandAtlas', filename: 'crystalwand.jpg',
        primary: '/models/equip/weapons/crystalwand_primary.png', secondary: '/models/equip/weapons/crystalwand_secondary.png'},
    {id: MODEL_IDS.huntingBow, family: 'bow', name: 'adminUtilsGeneratedBowAtlas', filename: 'huntingbow.jpg',
        primary: '/models/equip/weapons/huntingbow_primary.png', secondary: '/models/equip/weapons/huntingbow_secondary.png'},
    {id: MODEL_IDS.armorPlate, family: 'plate', name: 'adminUtilsGeneratedPlateArmorAtlas', filename: 'plate_armor.jpg',
        primary: '/models/equip/armors/plate_armor_primary.png?v=20261020-generated-atlas', secondary: '/models/equip/armors/plate_armor_secondary.png?v=20261020-generated-atlas'},
    {id: MODEL_IDS.helm, family: 'plate', name: 'adminUtilsGeneratedPlateHelmetAtlas', filename: 'plate_helmet.jpg',
        primary: '/models/equip/armors/plate_helmet_primary.png?v=20261020-generated-atlas', secondary: '/models/equip/armors/plate_helmet_secondary.png?v=20261020-generated-atlas'},
    {id: MODEL_IDS.pauldronsPlate, family: 'plate', name: 'adminUtilsGeneratedPlatePauldronAtlas', filename: 'plate_pauldron.jpg',
        primary: '/models/equip/armors/plate_pauldron_primary.png?v=20261020-generated-atlas', secondary: '/models/equip/armors/plate_pauldron_secondary.png?v=20261020-generated-atlas'},
    {id: MODEL_IDS.legsPlate, family: 'plate', name: 'adminUtilsGeneratedPlateLegAtlas', filename: 'plate_leg.jpg',
        primary: '/models/equip/armors/plate_leg_primary.png?v=20261020-generated-atlas', secondary: '/models/equip/armors/plate_leg_secondary.png?v=20261020-generated-atlas'},
    {id: MODEL_IDS.shield, family: 'plate', name: 'adminUtilsGeneratedShieldAtlas', filename: 'shield.jpg',
        primary: '/models/equip/armors/shield_primary.png?v=20261021-generated-atlas', secondary: '/models/equip/armors/shield_secondary.png?v=20261021-generated-atlas'},
    {id: MODEL_IDS.chainMail, family: 'chain', name: 'adminUtilsGeneratedChainMailAtlas', filename: 'chain_mail.jpg',
        primary: '/models/equip/armors/chain_mail_primary.png?v=20261020-generated-atlas', secondary: '/models/equip/armors/chain_mail_secondary.png?v=20261020-generated-atlas'},
    {id: MODEL_IDS.chainCoif, family: 'chain', name: 'adminUtilsGeneratedChainCoifAtlas', filename: 'chain_coif.jpg',
        primary: '/models/equip/armors/chain_coif_primary.png?v=20261020-generated-atlas', secondary: '/models/equip/armors/chain_coif_secondary.png?v=20261020-generated-atlas'},
    {id: MODEL_IDS.chainPauldrons, family: 'chain', name: 'adminUtilsGeneratedChainPauldronAtlas', filename: 'chain_pauldron.jpg',
        primary: '/models/equip/armors/chain_pauldron_primary.png?v=20261020-generated-atlas', secondary: '/models/equip/armors/chain_pauldron_secondary.png?v=20261020-generated-atlas'},
    {id: MODEL_IDS.chainGreaves, family: 'chain', name: 'adminUtilsGeneratedChainLegAtlas', filename: 'chain_leg.jpg',
        primary: '/models/equip/armors/chain_legs_primary.png?v=20261020-generated-atlas', secondary: '/models/equip/armors/chain_legs_secondary.png?v=20261020-generated-atlas'},
    {id: MODEL_IDS.broadsword, family: 'weapon', name: 'adminUtilsGeneratedBroadswordAtlas', filename: 'broadsword.jpg',
        primary: '/models/equip/weapons/broadsword_primary.png?v=20261021-generated-atlas', secondary: '/models/equip/weapons/broadsword_secondary.png?v=20261021-generated-atlas'},
    {id: MODEL_IDS.longsword, family: 'weapon', name: 'adminUtilsGeneratedLongswordAtlas', filename: 'longsword.jpg',
        primary: '/models/equip/weapons/longsword_primary.png?v=20261021-generated-atlas', secondary: '/models/equip/weapons/longsword_secondary.png?v=20261021-generated-atlas'},
    {id: MODEL_IDS.greataxe, family: 'weapon', name: 'adminUtilsGeneratedGreataxeAtlas', filename: 'greataxe.jpg',
        primary: '/models/equip/weapons/greataxe_primary.png?v=20261022-generated-atlas', secondary: '/models/equip/weapons/greataxe_secondary.png?v=20261022-generated-atlas'},
    {id: MODEL_IDS.halberd, family: 'weapon', name: 'adminUtilsGeneratedHalberdAtlas', filename: 'halberd.jpg',
        primary: '/models/equip/weapons/halberd_primary.png?v=20261022-generated-atlas', secondary: '/models/equip/weapons/halberd_secondary.png?v=20261022-generated-atlas'},
    {id: MODEL_IDS.pickaxe, family: 'weapon', name: 'adminUtilsGeneratedPickaxeAtlas', filename: 'pickaxe.jpg',
        primary: '/models/equip/weapons/pickaxe_primary.png?v=20261022-generated-atlas', secondary: '/models/equip/weapons/pickaxe_secondary.png?v=20261022-generated-atlas'},
    {id: MODEL_IDS.handAxe, family: 'weapon', name: 'adminUtilsGeneratedHandAxeAtlas', filename: 'handaxe.jpg',
        primary: '/models/equip/weapons/handaxe_primary.png?v=20261022-generated-atlas', secondary: '/models/equip/weapons/handaxe_secondary.png?v=20261022-generated-atlas'},
    {id: MODEL_IDS.battleAxe, family: 'weapon', name: 'adminUtilsGeneratedBattleAxeAtlas', filename: 'battleaxe.jpg',
        primary: '/models/equip/weapons/battleaxe_primary.png?v=20261022-generated-atlas', secondary: '/models/equip/weapons/battleaxe_secondary.png?v=20261022-generated-atlas'},
    {id: MODEL_IDS.huntingSpear, family: 'weapon', name: 'adminUtilsGeneratedHuntingSpearAtlas', filename: 'huntingspear.jpg',
        primary: '/models/equip/weapons/huntingspear_primary.png?v=20261022-generated-atlas', secondary: '/models/equip/weapons/huntingspear_secondary.png?v=20261022-generated-atlas'},
    {id: MODEL_IDS.lightMace, family: 'weapon', name: 'adminUtilsGeneratedLightMaceAtlas', filename: 'lightmace.jpg',
        primary: '/models/equip/weapons/lightmace_primary.png?v=20261022-generated-atlas', secondary: '/models/equip/weapons/lightmace_secondary.png?v=20261022-generated-atlas'},
    {id: MODEL_IDS.warmace, family: 'weapon', name: 'adminUtilsGeneratedWarmaceAtlas', filename: 'warmace.jpg',
        primary: '/models/equip/weapons/warmace_primary.png?v=20261022-generated-atlas', secondary: '/models/equip/weapons/warmace_secondary.png?v=20261022-generated-atlas'},
    {id: MODEL_IDS.warhammer, family: 'weapon', name: 'adminUtilsGeneratedWarhammerAtlas', filename: 'warhammer.jpg',
        primary: '/models/equip/weapons/warhammer_primary.png?v=20261118-generated-atlas', secondary: '/models/equip/weapons/warhammer_secondary.png?v=20261118-generated-atlas'},
    {id: MODEL_IDS.greatsword, family: 'weapon', name: 'adminUtilsGeneratedGreatswordAtlas', filename: 'greatsword.jpg',
        primary: '/models/equip/weapons/greatsword_primary.png?v=20261112-generated-atlas', secondary: '/models/equip/weapons/greatsword_secondary.png?v=20261112-generated-atlas'},
    {id: MODEL_IDS.largeBattleAxe, family: 'weapon', name: 'adminUtilsGeneratedLargeBattleAxeAtlas', filename: 'large_battleaxe.jpg',
        primary: '/models/equip/weapons/large_battleaxe_primary.png?v=20261112-generated-atlas', secondary: '/models/equip/weapons/large_battleaxe_secondary.png?v=20261112-generated-atlas'},
]

export async function initializeEquipmentAtlases(scene: Scene, equipManager: typeof EquipManager) {
    const options = {plate: materialOptions, chain: materialOptions, weapon: weaponMaterialOptions, bow: bowMaterialOptions}
    const atlases = new Map<number, {definition: EquipmentAtlasDefinition, atlas: DynamicTexture, layers: ArmorAtlasLayers}>()
    const getMaterial = (definition: EquipmentAtlasDefinition) => {
        const type = equipManager.getItemType(definition.id)
        const material = type?.mesh?.material
        if (!type || !(material instanceof PBRMaterial)) {
            throw new Error(`Equipment material is unavailable for ${definition.name}`)
        }
        return {type, material}
    }
    const createAtlas = (definition: EquipmentAtlasDefinition, layers: ArmorAtlasLayers) => {
        const {id, family, name} = definition
        const atlas = createGeneratedArmorAtlas(scene, name, layers, atlasMaterialSettingsByFamily[family], options[family])
        atlases.set(id, {definition, atlas, layers})
        return atlas
    }
    const installAtlas = (material: PBRMaterial, atlas: DynamicTexture) => {
        material.albedoTexture?.dispose()
        material.albedoTexture = atlas
    }

    for (const definition of equipmentAtlases.filter(({family}) => family === 'bow')) {
        const layers = await loadArmorAtlasLayers(definition.primary, definition.secondary)
        const atlas = createAtlas(definition, layers)
        installAtlas(getMaterial(definition).material, atlas)
    }

    const remaining = equipmentAtlases.filter(({family}) => family !== 'bow')
    const targets = remaining.map(getMaterial)
    remaining.forEach(({family}, index) => {
        for (const option of options[family]) {
            targets[index].type.cbData.materialAtlasIndices?.set(option.value - 1, getEquipAtlasIndex(option.atlasTile))
        }
    })
    const layers = await Promise.all(remaining.map(({primary, secondary}) => loadArmorAtlasLayers(primary, secondary)))
    const textures = remaining.map((definition, index) => createAtlas(definition, layers[index]))
    targets.forEach(({material}, index) => installAtlas(material, textures[index]))

    return {
        redraw(family: Exclude<MaterialFamily, 'leather'>) {
            for (const {definition, atlas, layers} of atlases.values()) {
                if (definition.family === family) {
                    renderGeneratedArmorAtlas(atlas, layers, atlasMaterialSettingsByFamily[family], options[family])
                }
            }
        },
        export(modelId: number | null) {
            const entry = modelId == null ? undefined : atlases.get(modelId)
            if (entry) exportAtlasAsJpeg(entry.atlas, entry.definition.filename)
        },
    }
}
