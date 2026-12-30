import { extractMinAndMax, Matrix, Mesh, Quaternion, Scene, SceneLoader, Vector3, VertexData } from '@babylonjs/core'
import { EquipItemType, EquipManager } from '@/babylon/item/equipManager'
import type { EquipModelModifier } from '@/babylon/item/equipManager'
import { EquipCbItem } from '@/babylon/item/codebook/equipCbItem'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { Lights } from '@/babylon/scene/lights'
import { Settings } from '@/settings/settings'
import { attachHeadHair, characterHairPresets } from './characterHeadHair'
import { getCharacterHairFitting, preloadCharacterEquipmentFitting } from './characterEquipmentFitting'

// Raw GLB coordinates -> Head joint coordinates (radians).
const HUMAN_HEAD_FITTING: EquipModelModifier = {
    scale: new Vector3(1.34, 1.3, 1.3),
    position: new Vector3(0.03, -0.01, 0.2),
    rotation: new Vector3(0, 0, 0),
}

const HUMAN_FEMALE_HEAD_FITTING: EquipModelModifier = {
    scale: new Vector3(1.25, 1.25, 1.25),
    position: new Vector3(0.02, -0.12, 0.16),
    rotation: new Vector3(0, 0, 0),
}

export function characterHeadMatrix(fitting: EquipModelModifier = getCharacterHeadType().fitting): Matrix {
    return Matrix.Compose(fitting.scale, Quaternion.FromEulerVector(fitting.rotation), fitting.position)
}

export const DEFAULT_HEAD_TYPE_ID = 1
const headTypes = new Map<number, { id: number, file: string, fitting: EquipModelModifier, albedoFile: string }>([
    [1, { id: 1, file: 'human_male_head_1.glb', fitting: HUMAN_HEAD_FITTING, albedoFile: 'human_male_head_1.png' }],
])

const femaleHead = { id: 1, file: 'human_female_head_1.glb', fitting: HUMAN_FEMALE_HEAD_FITTING, albedoFile: 'human_female_head_1.png' }

export function getCharacterHeadType(headTypeId = DEFAULT_HEAD_TYPE_ID, gender: 'M' | 'F' = 'M') {
    if (gender === 'F') return femaleHead
    return headTypes.get(headTypeId) ?? headTypes.get(DEFAULT_HEAD_TYPE_ID)!
}

const sources = new WeakMap<Scene, Map<string, Promise<EquipItemType>>>()

export function loadCharacterHead(scene: Scene, headTypeId = DEFAULT_HEAD_TYPE_ID, gender: 'M' | 'F' = 'M'): Promise<EquipItemType> {
    const definition = getCharacterHeadType(headTypeId, gender)
    const key = `${gender}:${definition.id}`
    let types = sources.get(scene)
    if (!types) {
        types = new Map()
        sources.set(scene, types)
    }
    let source = types.get(key)
    if (!source) {
        source = preloadCharacterEquipmentFitting(scene, gender)
            .then(() => createCharacterHeadSource(scene, headTypeId, gender, getCharacterHairFitting(scene, gender)))
            .catch(error => {
                types.delete(key)
                throw error
            })
        types.set(key, source)
    }
    return source
}

export async function loadHeadGeometry(scene: Scene, file: string, loadHairShapes = false) {
    const container = await SceneLoader.LoadAssetContainerAsync('', modelAssetUrl('/models/human/' + file, scene), scene)
    try {
        const meshes = container.meshes.filter(mesh => mesh instanceof Mesh && mesh.getTotalVertices() > 0 && !mesh.skeleton)
        if (meshes.length !== 1) throw new Error(`Expected one rigid mesh in ${file}`)
        const mesh = meshes[0] as Mesh
        // Keep only the positions. Each thin instance picks a style without its own morph manager.
        const hairShapes = loadHairShapes ? characterHairPresets.slice(1).map(({id}) => {
            const positions = mesh.morphTargetManager?.getTargetByName(id)?.getPositions()
            if (!positions || positions.length !== mesh.getTotalVertices() * 3) throw new Error(`Missing ${id} in ${file}`)
            return Float32Array.from(positions)
        }) : undefined
        return Object.assign(VertexData.ExtractFromMesh(mesh, true, true), {hairShapes})
    } finally {
        container.dispose()
    }
}

export async function createCharacterHeadSource(scene: Scene, headTypeId: number, gender: 'M' | 'F', hairFitting: EquipModelModifier) {
    const definition = getCharacterHeadType(headTypeId, gender)
    const genderName = gender === 'F' ? 'female' : 'male'
    const hairFile = `human_${genderName}_hair_1`
    const [head, hair] = await Promise.all([
        loadHeadGeometry(scene, definition.file),
        loadHeadGeometry(scene, hairFile + '.glb', gender === 'M'),
    ])
    const mesh = new Mesh(`human-${genderName}-head${definition.id}`, scene)
    attachHeadHair(mesh, head, hair, characterHeadMatrix(definition.fitting), characterHeadMatrix(hairFitting),
        '/models/human/' + definition.albedoFile, '/models/human/' + hairFile + '_atlas.png', hair.hairShapes)
    mesh.receiveShadows = true
    mesh.alwaysSelectAsActiveMesh = true
    mesh.setEnabled(false)

    // Client-only type: it is not an equipment/protocol model ID.
    const type = new EquipItemType(new EquipCbItem(-(definition.id + (gender === 'F' ? 100 : 0)), mesh.name, Vector3.Zero(), Vector3.One(), null, null))
    type.mesh = mesh
    type.castsShadows = true
    if (EquipManager.headSunShadows?.scene === scene) {
        const {minimum, maximum} = extractMinAndMax(head.positions!, 0, head.positions!.length / 3)
        type.sunShadowProxyTransform = Matrix.Scaling(maximum.x - minimum.x, maximum.y - minimum.y, maximum.z - minimum.z)
            .setTranslationFromFloats((minimum.x + maximum.x) / 2, (minimum.y + maximum.y) / 2, (minimum.z + maximum.z) / 2)
    }
    const castsDetailedSunShadow = !type.sunShadowProxyTransform && !Settings.isDetailLevelMedium()
    type.sunShadowEnabled = castsDetailedSunShadow
    Lights.registerDynamicLightMesh(mesh)
    Lights.addShadowCaster(mesh, true, false, false, true, (position, rangeSquared) => {
        if (Settings.isDetailLevelMedium() && !Lights.indoor && !type.hasLocalPlayerShadowEquipment()) return false
        for (const item of EquipManager.equippedItems.get(type) ?? []) {
            if (Vector3.DistanceSquared(position, item.position) <= rangeSquared) return true
        }
        return false
    }, true, castsDetailedSunShadow)
    return type
}
