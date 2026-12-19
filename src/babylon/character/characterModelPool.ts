import { AbstractMesh, AssetContainer, AnimationGroup, InstantiatedEntries, Scene, TransformNode, Vector3 } from '@babylonjs/core'
import { loadActorTemplate } from '@/babylon/loadActorTemplate'
import { Lights } from '@/babylon/scene/lights'
import { EquipManager } from '@/babylon/item/equipManager'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import type { CharacterGender } from './characterAppearance'
import { HUMAN_MODEL_FILE, HUMAN_MODEL_SCALE, getHumanAnimationRange } from './humanModelRig'
import { getCharacterEquipmentSources, preloadCharacterEquipmentFitting } from './characterEquipmentFitting'
import { loadCharacterHead } from './characterHead'
import { getCharacterBodyMaterial } from './characterMaterial'

const preparedModelCount = 6
const maxReusableModels = 8
const containerPromises = new WeakMap<Scene, Map<CharacterGender, Promise<AssetContainer>>>()
const preparedModels = new WeakMap<Scene, Map<CharacterGender, InstantiatedEntries[]>>()
const preparedAnimations = new WeakMap<InstantiatedEntries, AnimationGroup[]>()

function getPool(scene: Scene, gender: CharacterGender): InstantiatedEntries[] {
    let pools = preparedModels.get(scene)
    if (!pools) { pools = new Map(); preparedModels.set(scene, pools) }
    let pool = pools.get(gender)
    if (!pool) { pool = []; pools.set(gender, pool) }
    return pool
}

export async function preload(scene: Scene) {
    await Promise.all([
        ...(['M', 'F'] as const).map(async gender => {
            const container = await getContainer(scene, gender)
            const pool = getPool(scene, gender)
            const material = getCharacterBodyMaterial(scene, gender)
            while (pool.length < preparedModelCount) {
                const entries = container.instantiateModelsToScene(undefined, false, {doNotInstantiate: true})
                const body = entries.rootNodes[0] as AbstractMesh
                configureBodyTransform(body)
                body.setEnabled(false)
                for (const mesh of body.getChildMeshes()) {
                    mesh.material = material
                    mesh.receiveShadows = true
                }
                if (entries.animationGroups.length > 0) prepareAnimations(entries)
                // Allocate the bone matrices and their GPU textures before
                // several pooled bodies can become visible on one frame.
                for (const skeleton of entries.skeletons) skeleton.prepare(true)
                pool.push(entries)
            }
        }),
        loadAppearanceSources(scene),
    ])
}

function loadAppearanceSources(scene: Scene) {
    return Promise.all([loadCharacterHead(scene), loadCharacterHead(scene, 1, 'F')])
}

export async function warmUpAppearance(scene: Scene): Promise<void> {
    const sources = await loadAppearanceSources(scene)
    await EquipManager.warmUpShaders([...sources, ...getCharacterEquipmentSources(scene)])
    for (const gender of ['M', 'F'] as const) {
        for (const entries of getPool(scene, gender)) {
            for (const mesh of entries.rootNodes[0]?.getChildMeshes() ?? []) {
                // Scene readiness also checks pooled meshes. Give them the
                // runtime light layout before their first shader is built.
                Lights.registerActorLightMesh(mesh)
            }
        }
    }
}

export function getContainer(scene: Scene, gender: CharacterGender): Promise<AssetContainer> {
    let containers = containerPromises.get(scene)
    if (!containers) { containers = new Map(); containerPromises.set(scene, containers) }
    let promise = containers.get(gender)
    if (!promise) {
        const file = gender === 'F' ? 'human_female.glb' : HUMAN_MODEL_FILE
        promise = Promise.all([
            loadActorTemplate(modelAssetUrl('/models/human/' + file, scene), scene),
            preloadCharacterEquipmentFitting(scene, gender),
        ]).then(([container]) => container)
        containers.set(gender, promise)
    }
    return promise
}

export function configureBodyTransform(body: AbstractMesh) {
    // Use the runtime scale in the pool too so Babylon prepares the
    // same normal transformation in the body shader before activation.
    // The negative Z scale preserves glTF handedness.
    body.scaling = new Vector3(...HUMAN_MODEL_SCALE)
    body.rotation = Vector3.Zero()
}

export function prepareAnimations(entries: InstantiatedEntries): AnimationGroup[] {
    const existing = preparedAnimations.get(entries)
    if (existing) return existing
    const source = entries.animationGroups[0]
    // Unauthored actions keep separate groups but temporarily sample JAB.
    const animations = [
        'Idle', 'Walk', 'Run', 'CombatIdle', 'Slash', 'Jab',
        'LeftSlash', 'RightSlash', 'HighJab', 'Slash2', 'BowAim',
        'GreatAxeAttack', 'OreMining', 'Death', 'TwoHandedSwordAttack',
        'TwoHandedSwordAttack2', 'CombatIdleTwoHanded', 'Pickup', 'SittingIdle',
        'SPELL_CASTING_WAND_1', 'SPELL_RELEASE_WAND_1', 'GetUp',
        'GroundSitDown', 'GroundStandUp',
    ].map(name => ({ name, ...getHumanAnimationRange(name) }))

    const groups = animations.map(({name, startFrame, endFrame}) => {
        const group = source.clone(name)
        group.from = startFrame
        group.to = endFrame
        return group
    })
    entries.animationGroups.push(...groups)
    preparedAnimations.set(entries, groups)
    return groups
}

export function instantiate(scene: Scene, gender: CharacterGender, container: AssetContainer): InstantiatedEntries {
    const entries = getPool(scene, gender).pop()
        ?? container.instantiateModelsToScene(undefined, false, {doNotInstantiate: true})
    entries.rootNodes[0]?.setEnabled(true)
    return entries
}

export function release(scene: Scene, entries: InstantiatedEntries, gender: CharacterGender) {
    // Animation observers owned by the outgoing character must be removed
    // before stopping groups (stop can notify animation-end observers).
    entries.animationGroups.forEach(animation => {
        animation.stop()
        animation.setWeightForAllAnimatables(0)
        animation.speedRatio = 1
    })
    entries.rootNodes.forEach(node => {
        node.setEnabled(false)
        node.parent = null
        if (node instanceof TransformNode) node.position.setAll(0)
    })
    const pool = getPool(scene, gender)
    if (!scene.isDisposed && pool.length < maxReusableModels) {
        pool.push(entries)
    } else {
        preparedAnimations.delete(entries)
        entries.dispose()
    }
}
