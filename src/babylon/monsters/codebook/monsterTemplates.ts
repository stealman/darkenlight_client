import { AnimationGroup, AssetContainer, Mesh, PBRMaterial, Skeleton, Vector3 } from '@babylonjs/core'
import type { Geometry, MorphTargetManager } from '@babylonjs/core'
import { BabylonUtils } from '@/babylon/utils'
import { Monster } from '@/babylon/monsters/monster'
import { Lights } from '@/babylon/scene/lights'
import { Settings } from '@/settings/settings'
import { MeshAnimation } from '@/babylon/animations/animation'
import { MonsterPersistentEffectType, MonsterPersistentEffectTypes } from '@/babylon/gfx/monsterPersistentEffectTypes'
import idleClips from './monsterIdleClips.json'

type RunClip = Readonly<{from: number, to: number, speed?: number}>
const koboldRun = {from: 875, to: 950}
const runClips: Partial<Record<string, RunClip>> = {
    'kobolds/kobold.gltf': koboldRun,
    'kobolds/kobold-leader.gltf': koboldRun,
}

// Mean horizontal span in the idle clip at unit scale, for rigs with oversized variants.
const idleSpans: Partial<Record<string, number>> = {
    'arachnids/great-spider.gltf': 1.05,
    'rodents/rat.gltf': 1.52,
    'wolves/wolf.gltf': 1.008,
}
const GREAT_SPIDER_SPAN = 1.47

export type MonsterDistanceLod = Readonly<{near: Geometry, far: Geometry, farMorphTargets: MorphTargetManager | null}>

export class MonsterTemplate {
    static readonly MODEL_EXTENSION = '.gltf'
    static readonly TEXTURE_EXTENSION = '.png'
    // Keep recently removed groups ready across server chunk boundaries.
    // This is a per-template ceiling; models are retained only as encountered.
    static readonly MAX_REUSABLE_CLONES = 8
    static readonly DEFAULT_SELECTED_EMISSIVE_STRENGTH = 0.1

    id: number
    meshName: string
    textureName: string | null
    normalTextureName: string | null
    metallicRoughnessTextureName: string | null
    emissiveTextureName: string | null
    environmentIntensity: number
    selectedEmissiveStrength: number
    persistentEffectType: MonsterPersistentEffectType | null
    scale: Vector3
    readonly targetMarkerScale: number
    clonesAct: Array<MonsterTemplate> = []
    clonesInact: Array<MonsterTemplate> = []
    clonesToReuse: Array<MonsterTemplate> = []

    // Original GLTF data used as source of clones
    assetContainer?: AssetContainer
    distanceLod?: MonsterDistanceLod
    shornAppearance?: Readonly<{
        woollyLod: MonsterDistanceLod
        lod: MonsterDistanceLod
        material: PBRMaterial
    }>
    private distanceMorphs?: {near: MorphTargetManager, far: MorphTargetManager}
    material?: PBRMaterial

    node: Mesh
    mesh: Mesh
    skeleton: Skeleton
    animation: AnimationGroup
    private animationClips = new Map<string, MeshAnimation>()
    monster: Monster | null = null

    constructor(id: number, readonly assetFolder: string, meshName: string, textureName: string | null, normalTextureName: string | null,
                scale: Vector3 | number, emissiveTextureName: string | null, environmentIntensity: number = 1,
                selectedEmissiveStrength: number = MonsterTemplate.DEFAULT_SELECTED_EMISSIVE_STRENGTH,
                persistentEffectType: MonsterPersistentEffectType | null = null, metallicRoughnessTextureName: string | null = null) {
        this.id = id
        this.meshName = MonsterTemplate.withExtension(meshName, MonsterTemplate.MODEL_EXTENSION)
        this.textureName = textureName && !/\.jpe?g$/i.test(textureName)
            ? MonsterTemplate.withExtension(textureName, MonsterTemplate.TEXTURE_EXTENSION)
            : textureName || null
        this.normalTextureName = normalTextureName ? MonsterTemplate.withExtension(normalTextureName, MonsterTemplate.TEXTURE_EXTENSION) : null
        this.metallicRoughnessTextureName = metallicRoughnessTextureName
            ? MonsterTemplate.withExtension(metallicRoughnessTextureName, MonsterTemplate.TEXTURE_EXTENSION)
            : null
        this.emissiveTextureName = emissiveTextureName ? MonsterTemplate.withExtension(emissiveTextureName, MonsterTemplate.TEXTURE_EXTENSION) : null
        this.environmentIntensity = environmentIntensity
        this.selectedEmissiveStrength = selectedEmissiveStrength
        this.persistentEffectType = persistentEffectType
        this.scale = typeof scale === 'number' ? BabylonUtils.getSymVector(scale) : scale
        const span = (idleSpans[this.modelPath] ?? 0) * this.scale.x
        this.targetMarkerScale = 1 + .5 * Math.max(0, span / GREAT_SPIDER_SPAN - 1)
    }

    static withExtension(name: string, extension: string): string {
        return name.endsWith(extension) ? name : `${name}${extension}`
    }

    get modelPath(): string { return `${this.assetFolder}/${this.meshName}` }

    get runClip(): RunClip | undefined { return runClips[this.modelPath] }

    getIdleClip(name = 'Idle'): MeshAnimation {
        const [from, to] = (idleClips as Record<string, number[]>)[this.modelPath]
        return this.getAnimationClip(name, from, to)
    }

    setAssetContainer (assetContainer: AssetContainer) {
        // Clones belong to the previous Babylon scene after logout. Never
        // reuse them when the renderer has created a fresh scene on login.
        this.clonesAct = []
        this.clonesInact = []
        this.clonesToReuse = []
        this.assetContainer = assetContainer
        this.distanceLod = undefined
        this.shornAppearance = undefined
    }

    clone (): MonsterTemplate {
        if (this.clonesToReuse.length > 0) {
            const clone = this.clonesToReuse.pop()!
            clone.animation.reset()
            this.activateClone(clone)
            return clone
        }
        const clone = this.createVisualClone()
        this.clonesAct.push(clone)
        Lights.addShadowCaster(clone.mesh, true, false, true)
        Lights.registerActorLightMesh(clone.mesh)
        return clone
    }

    createVisualClone(): MonsterTemplate {
        const entries = this.assetContainer!.instantiateModelsToScene(undefined, false, {
            doNotInstantiate: true,
        })

        const clone = new MonsterTemplate(
            this.id, this.assetFolder, this.meshName, this.textureName, this.normalTextureName, this.scale, this.emissiveTextureName,
            this.environmentIntensity, this.selectedEmissiveStrength, this.persistentEffectType, this.metallicRoughnessTextureName,
        )
        clone.node = entries.rootNodes[0] as Mesh
        clone.node.scaling.copyFrom(this.scale)
        clone.node.rotation = Vector3.Zero()
        clone.node.alwaysSelectAsActiveMesh = true
        clone.material = this.material
        clone.distanceLod = this.distanceLod
        clone.shornAppearance = this.shornAppearance

        clone.node.getChildMeshes().forEach(mesh => {
            clone.mesh = mesh as Mesh
            clone.mesh.alwaysSelectAsActiveMesh = true
            clone.mesh.material = this.material ?? null
            if (Settings.isShadowsEnabled()) {
                clone.mesh.receiveShadows = true
            }
        })

        clone.skeleton = entries.skeletons[0]
        clone.mesh!.skeleton = entries.skeletons[0]
        clone.mesh!.isPickable = true
        clone.animation = entries.animationGroups[0]
        return clone
    }

    deactivateClone (clone: MonsterTemplate) {
        this.clonesAct = this.clonesAct.filter(c => c !== clone)
        this.clonesInact.push(clone)

        clone.monster = null
        clone.node.setEnabled(false)
        clone.mesh.setEnabled(false)
    }

    getAnimationClip(name: string, fromFrame: number, toFrame: number,
                     configure?: (animation: AnimationGroup) => void): MeshAnimation {
        const key = `${name}:${fromFrame}:${toFrame}`
        let clip = this.animationClips.get(key)
        if (!clip) {
            // The group owns playback and targets. Share the authored tracks
            // across clips and instances, copying only tracks edited below.
            const animation = this.animation.clone(`${name}_${this.mesh.uniqueId}`)
            configure?.(animation)
            clip = new MeshAnimation(animation, fromFrame, toFrame)
            this.animationClips.set(key, clip)
        }
        return clip
    }

    applyDistanceLod(useFar: boolean, lod = this.distanceLod!): boolean {
        const mesh = this.mesh
        const geometry = useFar ? lod.far : lod.near
        if (mesh.geometry === geometry) return false

        const morphs = lod.farMorphTargets ? this.getDistanceMorphs(lod.farMorphTargets) : undefined
        if (morphs) mesh.morphTargetManager = null
        // Rebuild the single submesh's index range for both swap directions.
        mesh.releaseSubMeshes()
        geometry.applyToMesh(mesh)
        if (morphs) {
            const {near, far} = morphs
            if (useFar) {
                far.areUpdatesFrozen = true
                for (let i = 0; i < near.numTargets; i++) far.getTarget(i).influence = near.getTarget(i).influence
                far.areUpdatesFrozen = false
            }
            mesh.morphTargetManager = useFar ? far : near
        }
        return true
    }

    private getDistanceMorphs(source: MorphTargetManager) {
        if (this.distanceMorphs) return this.distanceMorphs
        const mesh = this.mesh
        const near = mesh.morphTargetManager!
        const far = source.clone()
        // Animation groups target the near morphs for the lifetime of the clone.
        const observers = Array.from({length: near.numTargets}, (_, i) => {
            const target = near.getTarget(i)
            const distant = far.getTarget(i)
            return target.onInfluenceChanged.add(() => {
                if (mesh.morphTargetManager === far) distant.influence = target.influence
            })
        })
        mesh.onDisposeObservable.addOnce(() => {
            observers.forEach((observer, i) => near.getTarget(i).onInfluenceChanged.remove(observer))
            far.dispose()
            near.dispose()
        })
        return this.distanceMorphs = {near, far}
    }

    activateClone (clone: MonsterTemplate) {
        this.clonesInact = this.clonesInact.filter(c => c !== clone)
        this.clonesAct.push(clone)

        clone.node.setEnabled(true)
        clone.mesh.alwaysSelectAsActiveMesh = true
        clone.mesh.setEnabled(true)
    }

    freeClone (clone: MonsterTemplate) {
        clone.monster = null
        // Clips target this clone's own bones and can outlive a MonsterModel.
        // Reset playback before another entity borrows the same clone.
        clone.animationClips.forEach(clip => {
            clip.stop()
            clip.loop = false
            clip.speed = 1
            clip.weight = 0
        })
        clone.animation.stop()
        clone.node.setEnabled(false)
        clone.mesh.setEnabled(false)
        clone.node.getChildMeshes().forEach(mesh => {
            mesh.material = clone.material ?? null
        })
        this.clonesToReuse.push(clone)
        this.clonesAct = this.clonesAct.filter(c => c !== clone)
        this.clonesInact = this.clonesInact.filter(c => c !== clone)

        if (this.clonesToReuse.length > MonsterTemplate.MAX_REUSABLE_CLONES) {
            const disposableClone = this.clonesToReuse.shift()!
            Lights.removeShadowCaster(disposableClone.mesh, true, false, true)
            Lights.unregisterActorLightMesh(disposableClone.mesh)
            disposableClone.animationClips.forEach(clip => clip.animation.dispose())
            disposableClone.animationClips.clear()
            disposableClone.animation.stop()
            disposableClone.animation.dispose()
            disposableClone.skeleton.dispose()
            disposableClone.node.dispose(false, false)
        }
    }

    getMaterialName (): string {
        return "mob_template_" + (this.textureName ?? this.meshName)
    }
}

const SKELETON_SCALE = 0.5775
export const PALE_SIZE = 1.1
const PALE_SCALE = 0.636 * PALE_SIZE
const ZOMBIE_SCALE = 1.89

function createZombieTemplate(id: number, scale: number, albedo = 'zombie.jpg') {
    return new MonsterTemplate(id, 'zombies', 'zombie', albedo, 'zombie-normal', scale, null, 1.4)
}

function createGreatSpiderTemplate(id: number, albedo: string, scale: number, emissive: string | null = null) {
    return new MonsterTemplate(id, 'arachnids', 'great-spider', albedo, 'great-spider-normal', scale, emissive, 1.4)
}

function createRatTemplate(id: number, albedo: string) {
    return new MonsterTemplate(id, 'rodents', 'rat', albedo, 'rat-normal', 1.4, null, 1.4)
}

function createBatTemplate(id: number, albedo: string) {
    return new MonsterTemplate(id, 'bats', 'bat', albedo, 'bat-normal', 1.45, null, 1.3)
}

function createWolfTemplate(id: number, size: number) {
    return new MonsterTemplate(id, 'wolves', 'wolf', 'wolf.jpg', 'wolf-normal', 1.4 * size, null, 1.4)
}

function createPaleTemplate(id: number, model: string) {
    return new MonsterTemplate(id, 'skeletons', model, model + '.jpg', model + '-normal', PALE_SCALE, null, 1.4,
        MonsterTemplate.DEFAULT_SELECTED_EMISSIVE_STRENGTH, null, model + '-metallic')
}

function createKoboldTemplate(id: number, albedo: string) {
    return new MonsterTemplate(id, 'kobolds', 'kobold', albedo, 'kobold-normal', 1.65, null, 1.4,
        MonsterTemplate.DEFAULT_SELECTED_EMISSIVE_STRENGTH, null, 'kobold-metalic')
}

export const MonsterTemplates = {
    CAT: new MonsterTemplate(1001, 'cats', 'cat', 'cat', null, 0.85, null, 1.4),
    DEER: new MonsterTemplate(1101, 'deers', 'deer', 'deer.jpg', 'deer-normal', 1.65, null, 1.4),
    HIND: new MonsterTemplate(1102, 'deers', 'hind', 'hind.jpg', 'hind-normal', 1.4, null, 1.4),
    SHEEP: new MonsterTemplate(1201, 'sheeps', 'sheep', 'sheep.jpg', null, 1.2, null, 1.4),
    SKELETON: new MonsterTemplate(4, 'skeletons', 'skeleton', 'skeleton.jpg', 'skeleton-normal', SKELETON_SCALE, null, 1.4),
    SKELETON_WARRIOR: new MonsterTemplate(
        5,
        'skeletons',
        'skeleton-warrior',
        'skeleton-warrior.jpg',
        'skeleton-warrior-normal',
        SKELETON_SCALE,
        null,
        1.4,
        MonsterTemplate.DEFAULT_SELECTED_EMISSIVE_STRENGTH,
        null,
        'skeleton-warrior-metalic',
    ),
    PALE_SOLDIER: createPaleTemplate(6, 'pale-soldier'),
    PALE_WATCHER: createPaleTemplate(7, 'pale-watcher'),
    PALE_MAGE: createPaleTemplate(8, 'pale-mage'),
    ZOMBIE_ROTTEN: createZombieTemplate(11, ZOMBIE_SCALE, 'zombie-rotten.jpg'),
    ZOMBIE: createZombieTemplate(12, ZOMBIE_SCALE),
    ZOMBIE_MUTANT: createZombieTemplate(13, 1.995, 'zombie-mutant.jpg'),
    KOBOLD: createKoboldTemplate(41, 'kobold.jpg'),
    KOBOLD_HUNTER: createKoboldTemplate(42, 'kobold-hunter.jpg'),
    KOBOLD_PACK_LEADER: new MonsterTemplate(43, 'kobolds', 'kobold-leader', 'kobold-leader.jpg', 'kobold-leader-normal', 1.75, null, 1.4,
        MonsterTemplate.DEFAULT_SELECTED_EMISSIVE_STRENGTH, null, 'kobold-leader-metalic'),
    GREAT_SPIDER: createGreatSpiderTemplate(44, 'great-spider.jpg', 1.4),
    GREAT_SPIDER_HATCHLING: createGreatSpiderTemplate(45, 'great-spider.jpg', 0.9),
    VENOMOUS_SPIDER: createGreatSpiderTemplate(46, 'great-spider-venomous.jpg', 1.55),
    CAVE_SPIDER: createGreatSpiderTemplate(50, 'great-spider-golden.jpg', 1.7),
    WINTER_SPIDER: createGreatSpiderTemplate(54, 'winter-spider.jpg', 1.87),
    FROST_SPIDER: createGreatSpiderTemplate(55, 'frost-spider.jpg', 1.87),
    ICE_SPIDER: createGreatSpiderTemplate(56, 'ice-spider.jpg', 2.04, 'ice-spider-emissive'),
    GIANT_RAT: createRatTemplate(47, 'rat.jpg'),
    SHADOW_RAT: createRatTemplate(48, 'rat-shadow.jpg'),
    FIRE_RAT: createRatTemplate(49, 'rat-fire.jpg'),
    GREAT_BAT: createBatTemplate(51, 'bat.jpg'),
    VAMPIRE_BAT: createBatTemplate(52, 'bat-vampire.jpg'),
    LIGHTNING_BAT: createBatTemplate(53, 'bat-lightning.jpg'),
    GRAY_WOLF: createWolfTemplate(110, 1),
    BLACK_WOLF: createWolfTemplate(111, 1.05),
    WIGHT: new MonsterTemplate(31, 'wights', 'wraith', 'wight', null, 0.6, 'wight_em'),
    // WRAITH: new MonsterTemplate(32, 'wights', 'wraith', 'wraith', null, 0.6, 'wraith_em', 1, MonsterTemplate.DEFAULT_SELECTED_EMISSIVE_STRENGTH, MonsterPersistentEffectTypes.SPECTRAL_AURA),
    WRAITH: new MonsterTemplate(32, 'wights', 'wraith', 'wraith', null, 0.6, 'wraith_em'),
    WRAITH_LORD: new MonsterTemplate(
        33,
        'wights',
        'wraith',
        'wraith_lord',
        null,
        0.6,
        'wraith_lord_em',
        1,
        MonsterTemplate.DEFAULT_SELECTED_EMISSIVE_STRENGTH,
        MonsterPersistentEffectTypes.WRAITH_LORD_DOWNWARD_SMOKE,
    ),
}
