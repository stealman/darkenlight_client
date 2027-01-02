import type { IdlePreparation } from '@/babylon/scene/idlePreparation'
import { assignEquippedItems, assignHands, clearAllEquippedItems, removeEquippedItem } from './characterModelEquipment'
import { getContainer, preload, queueAppearance, configureBodyTransform, prepareAnimations, instantiate, release } from './characterModelPool'
import { AbstractMesh, AnimationGroup, Matrix, Mesh, TargetedAnimation, InstantiatedEntries, Observer, Scene, Skeleton, Sound, TransformNode, Vector3 } from '@babylonjs/core'
import { AudioManager, FootStepSpeeds, FootStepTypes } from '@/babylon/audio/audioManager'
import { AnimTransition } from '@/babylon/animations/animation'
import { Lights } from '@/babylon/scene/lights'
import type Character from '@/babylon/character/character'
import { MyPlayer } from '@/data/myPlayer'
import { WorldDataManager } from '@/data/worldDataManager'
import { EquipBearer, EquipItem, EquipManager } from '@/babylon/item/equipManager'
import { BabylonUtils } from '@/babylon/utils'
import { isMagicWeaponModel, WeaponCategories, WeaponTypes } from '@/data/items/item'
import type { Item } from '@/data/items/item'
import { Utils } from '@/utils/utils'
import { AudioUtils } from '@/babylon/audio/audioUtils'
import { Settings } from '@/settings/settings'
import { ActiveMeshFreezer } from '@/babylon/scene/activeMeshFreezer'
import { waitForActorVisualPreparation } from '@/babylon/scene/actorVisualPreparation'
import type { CharacterGender } from './characterAppearance'
import { HUMAN_ANIMATION_SPEED, WAND_RELEASE_FRAME, bowAimSpeed, createGatheringLoop, prepareHumanSkeleton } from './humanModelRig'
import { HumanHitReaction } from './humanHitReaction'
import { GATHERING_STRIKE_DURATION_MS } from '@game/game/mechanics/gathering'
import { MagicArrow } from '@game/game/spells/magicArrow'
import { BOW_LIGHTNING_RELEASE_PROGRESS, weaponAttackPhase } from '@/babylon/gfx/weaponLightningEffect'
import { applyCharacterEquipmentFitting } from './characterEquipmentFitting'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { TerrainManager } from '@/babylon/world/terrainManager'
import { cavernTerrainForType } from '@game/world/cavernTerrain'
import type { StaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { CharacterActions } from '@/data/actions/characterActions'
import { characterHeadMatrix, getCharacterHeadType, loadCharacterHead } from './characterHead'
import { getCharacterBodyMaterial, registerBodyShadow } from './characterMaterial'
import { CharacterOutfit } from './characterOutfit'
import { setCharacterHairAppearance } from './characterHair'
import { worldLoading } from '@/gui/worldLoading'
import { isPartyTarget } from '@/gui/overlay/partyTarget'

// Heel, ball and toe in the shared human rig's Foot.L/R coordinates.
const soleContacts = [
    {x: .27, y: -.16, z: -.2}, {x: .27, y: -.16, z: .2},
    {x: .175, y: .53, z: -.25}, {x: .175, y: .53, z: .25},
    {x: .105, y: .8, z: -.13}, {x: .105, y: .8, z: .13},
]

interface CharacterModelAppearance {
    renderHelmet?: boolean
}

function meleeSpeed(clip: AnimationGroup, intervalMs: number) {
    return (clip.to - clip.from) * 1000 / clip.targetedAnimations[0].animation.framePerSecond / intervalMs
}

// Only the opening of a swing may be shown before the next CharacterAttack message.
const WINDUP_GRACE_MS = 160
// The first 12 of 30 authored keys are preparation. Give the saved time to
// the strike, returning to normal playback at the simulation's hit phase.
const WINDUP_END = 12 / 30
const WINDUP_TIME = 0.32
const HIT_PHASE = 2 / 3

export class CharacterModel implements EquipBearer {
    outfit?: CharacterOutfit
    private readonly bodyGender: CharacterGender
    private readonly renderHelmet: boolean
    parent: Character
    node: TransformNode = new TransformNode('characterModelNode')
    nameTextNode: TransformNode
    initialized: boolean = false
    viewRequested: boolean = false

    model: AbstractMesh | undefined
    private instantiatedEntries: InstantiatedEntries | null = null
    private initializationPromise: Promise<void> | null = null
    private bowAimEndObserver: Observer<TargetedAnimation> | null = null
    modelYAngleOffset: number = (Math.PI * 1) / 4
    modelRotation: number = 0
    worldMatrix: Matrix = Matrix.Identity()

    skeleton: Skeleton | undefined
    leftFoot: TransformNode | null = null
    rightFoot: TransformNode | null = null
    private hitReaction?: HumanHitReaction
    lhandNode: TransformNode = new TransformNode('lhandNode')
    rhandNode: TransformNode = new TransformNode('rhandNode')

    walkAnim: AnimationGroup | undefined
    runAnim: AnimationGroup | undefined
    idleAnim: AnimationGroup | undefined
    sittingIdleAnim: AnimationGroup | undefined
    private spellCastingWandAnim: AnimationGroup | undefined
    private spellReleaseWandAnim: AnimationGroup | undefined
    private cachedBench: StaticObject | null = null
    private cachedBenchFireYaw?: number
    private benchCheckFrame = -Infinity
    combatIdleAnim: AnimationGroup | undefined
    combatIdleTwoHandedAnim: AnimationGroup | undefined
    slashAnim: AnimationGroup | undefined
    slashAnim2: AnimationGroup | undefined
    jabAnim: AnimationGroup | undefined
    leftSlashAnim: AnimationGroup | undefined
    rightSlashAnim: AnimationGroup | undefined
    highJabAnim: AnimationGroup | undefined

    greatAxeAttackAnim: AnimationGroup | undefined
    twoHandedSwordAttackAnim: AnimationGroup | undefined
    twoHandedSwordAttackAnim2: AnimationGroup | undefined

    bowAimAnim: AnimationGroup | undefined

    oreMiningAnim: AnimationGroup | undefined
    private gatheringLoop?: AnimationGroup
    deathAnim: AnimationGroup | undefined
    getUpAnim: AnimationGroup | undefined
    groundSitDownAnim: AnimationGroup | undefined
    groundStandUpAnim: AnimationGroup | undefined
    pickupAnim: AnimationGroup | undefined

    actualAnim: AnimationGroup | undefined
    animTransition: AnimTransition | null = null
    private followUp?: {
        weapon: Item
        target: NonNullable<Character['autoAttackTarget']>
        due: number
        interval: number
        started: boolean
    }
    private meleeTiming?: {clip: AnimationGroup, speed: number, striking: boolean}
    idleAnimationFrozen: boolean = false
    deathSink: number = 0
    deathSinkTarget: number = 0

    equipSet: Map<string, EquipItem> = new Map()
    weaponEquipItem: EquipItem | null = null

    footStepSounds: Map<string, Sound> = new Map()

    constructor(parent: Character, appearance: CharacterModelAppearance = {}) {
        this.parent = parent
        this.bodyGender = parent.gender === 'F' ? 'F' : 'M'
        this.renderHelmet = appearance.renderHelmet ?? parent.rendersHelmet ?? false
        this.node.position.copyFrom(this.parent.pos)
        this.nameTextNode = new TransformNode('nameTextNode' + this.parent.id)
    }

    static async create(data: Character, init: boolean, appearance?: CharacterModelAppearance): Promise<CharacterModel> {
        const model = new CharacterModel(data, appearance)
        if (init) await model.initAsync()
        return model
    }

    static async preload(scene: Scene) {
        return preload(scene)
    }

    static queueAppearance(scene: Scene, queue: IdlePreparation) {
        queueAppearance(scene, queue)
    }

    initAsync(): Promise<void> {
        if (this.initialized || this.node.isDisposed()) return Promise.resolve()
        if (!this.initializationPromise) {
            this.initializationPromise = this.initializeModelAsync().finally(() => {
                this.initializationPromise = null
            })
        }
        return this.initializationPromise
    }

    private async initializeModelAsync() {
        const scene = this.node.getScene()
        // The shared AssetContainer parses the GLB once. Most nearby human
        // models are instantiated behind the loading overlay and only enabled
        // when their character first enters the viewport.
        await Promise.all([
            getContainer(scene, this.bodyGender),
            loadCharacterHead(scene, this.parent.headTypeId, this.bodyGender),
        ])
            .then(async ([container, headType]) => {
                if (!this.parent.isMyChar()) await waitForActorVisualPreparation(scene)
                if (this.node.isDisposed() || scene.isDisposed) return
                const result = instantiate(scene, this.bodyGender, container)
                this.instantiatedEntries = result
                this.model = result.rootNodes[0] as AbstractMesh
                this.model.parent = this.node
                configureBodyTransform(this.model)

                this.nameTextNode.parent = this.node
                this.nameTextNode.position.y = this.parent.getModelHeight()
                this.parent.nameDisplayTime = Date.now() + 3000

                // Apply material
                const material = getCharacterBodyMaterial(scene, this.bodyGender)
                this.model.getChildMeshes().forEach((mesh) => {
                    // Visibility is managed by Character.setVisible(). A moving
                    // body excluded by frustum culling when the active list is
                    // frozen would stay missing until the next invalidation.
                    mesh.alwaysSelectAsActiveMesh = true
                    mesh.material = material
                    if (mesh instanceof Mesh && mesh.skeleton && mesh.geometry) {
                        this.outfit = new CharacterOutfit(mesh, this.bodyGender)
                        this.outfit.setClothing(this.parent.clothing)
                    }
                    mesh.receiveShadows = true
                    registerBodyShadow(mesh, Lights.personalShadow, this.node, this.equipSet)
                    Lights.addShadowCaster(mesh, true, false, true)
                    Lights.registerActorLightMesh(mesh)
                })

                // Process animations
                if (result.animationGroups.length > 0) {
                    const animationGroup = result.animationGroups[0] // Assuming there is one animation group
                    animationGroup.stop()

                    const newAnimationGroups = prepareAnimations(result)

                    this.idleAnim = newAnimationGroups[0]
                    this.walkAnim = newAnimationGroups[1]
                    this.runAnim = newAnimationGroups[2]
                    this.combatIdleAnim = newAnimationGroups[3]
                    this.slashAnim = newAnimationGroups[4]
                    this.jabAnim = newAnimationGroups[5]
                    this.leftSlashAnim = newAnimationGroups[6]
                    this.rightSlashAnim = newAnimationGroups[7]
                    this.highJabAnim = newAnimationGroups[8]
                    this.slashAnim2 = newAnimationGroups[9]
                    this.bowAimAnim = newAnimationGroups[10]
                    // One observer per model, rather than one per attack.
                    // Interrupted shots must not accumulate pending callbacks.
                    this.bowAimEndObserver = this.bowAimAnim.onAnimationEndObservable.add(() => {
                        if (this.actualAnim !== this.bowAimAnim || !this.isActive() || this.parent.dead) return
                        const animation = this.bowAimAnim!
                        animation.start(true, 1, animation.to, animation.to)
                        animation.setWeightForAllAnimatables(1)
                    })
                    this.greatAxeAttackAnim = newAnimationGroups[11]
                    this.oreMiningAnim = newAnimationGroups[12]
                    this.deathAnim = newAnimationGroups[13]
                    this.twoHandedSwordAttackAnim = newAnimationGroups[14]
                    this.twoHandedSwordAttackAnim2 = newAnimationGroups[15]
                    this.combatIdleTwoHandedAnim = newAnimationGroups[16]
                    this.pickupAnim = newAnimationGroups[17]
                    this.sittingIdleAnim = newAnimationGroups[18]
                    this.spellCastingWandAnim = newAnimationGroups[19]
                    this.spellReleaseWandAnim = newAnimationGroups[20]
                    this.getUpAnim = newAnimationGroups[21]
                    this.groundSitDownAnim = newAnimationGroups[22]
                    this.groundStandUpAnim = newAnimationGroups[23]

                    this.idleAnim?.start(true, HUMAN_ANIMATION_SPEED.idle)
                    this.actualAnim = this.idleAnim
                }
                this.skeleton = result.skeletons[0]
                prepareHumanSkeleton(this.skeleton)
                this.leftFoot = this.skeleton.bones.find(b => b.name === 'Foot.L')?.getTransformNode() ?? null
                this.rightFoot = this.skeleton.bones.find(b => b.name === 'Foot.R')?.getTransformNode() ?? null
                this.lhandNode.attachToBone(this.skeleton.bones.find((b) => b.id === 'Bone.012')!, this.model) // Lhand 012
                this.rhandNode.attachToBone(this.skeleton.bones.find((b) => b.id === 'Bone.009')!, this.model) // Rhand 009
                const head = new EquipItem(headType, 0, this, this.skeleton.bones.find(b => b.id === 'Bone.002')!)
                head.attachUsingFullBoneTransform(characterHeadMatrix(getCharacterHeadType(this.parent.headTypeId, this.bodyGender).fitting))
                head.castsOutdoorShadow = this.parent.isMyChar()
                this.equipSet.set('FACE', head)
                EquipManager.addEquippedItem(head)
            })
            .catch((error) => {
                console.error('Error loading model:', error)
            })

        if (this.node.isDisposed()) return
        if (this.model) {
            this.worldMatrix.copyFrom(this.model.computeWorldMatrix(true))
        }
        this.assignEquippedItems()
        this.initialized = true
        this.refreshHairAppearance()
        this.holdStoryPose()
        this.snapToParentPosition()
        if (this.parent.insideView) {
            ActiveMeshFreezer.setSkeletonActive(this.skeleton, true)
        }
    }

    refreshHairAppearance(): boolean {
        const helmet = this.equipSet.get('HEAD')?.type.id
        const face = this.equipSet.get('FACE')
        if (face) setCharacterHairAppearance(face, this.parent.hairTypeId, this.parent.hairColorId, helmet)
        return helmet != null
    }

    assignEquippedItems() {
        return assignEquippedItems.call(this, this.renderHelmet)
    }

    refreshHands() {
        if (!this.initialized) return
        this.removeEquippedItem('R_HAND')
        this.removeEquippedItem('L_HAND')
        assignHands.call(this)
    }

    clearAllEquippedItems() {
        return clearAllEquippedItems.call(this)
    }

    private equipOnBone(slot: string, type: number, matIndex: number, boneId: string) {
        const bone = this.skeleton!.bones.find(b => b.id === boneId)!
        const item = new EquipItem(EquipManager.itemTypes.get(type)!, matIndex, this, bone)
        this.addEquippedItem(slot, item)
        return item
    }

    assignArmor(type: number, matIndex: number) {
        this.outfit?.setBreastplate(true)
        this.equipOnBone('BODY', type, matIndex, 'Bone.001')
    }

    assignHelmet(type: number, matIndex: number) {
        // Players and bots keep helmet stats without displaying the mesh.
        if (!this.renderHelmet) return
        this.equipOnBone('HEAD', type, matIndex, 'Bone.002')
    }

    assignLeftPauldron(type: number, matIndex: number) {
        this.equipOnBone('LEFT_PAULDRON', type, matIndex, 'Bone.010')
    }

    assignRightPauldron(type: number, matIndex: number) {
        this.equipOnBone('RIGHT_PAULDRON', type, matIndex, 'Bone.003')
    }

    assignWeapon(type: number, matIndex: number) {
        this.weaponEquipItem = this.equipOnBone('WEAPON', type, matIndex, 'Bone.009')
    }

    assignShield(type: number, matIndex: number) {
        this.equipOnBone('SHIELD', type, matIndex, 'Bone.012')
    }

    addEquippedItem(slot: string, item: EquipItem) {
        const usesBodyFitting = slot === 'BODY' || slot === 'HEAD' || slot === 'LEFT_PAULDRON' || slot === 'RIGHT_PAULDRON'
            || isMagicWeaponModel(item.type.id)
        // Shields and ordinary weapons share the standard rig.
        const fittingGender = usesBodyFitting ? this.bodyGender : 'M'
        applyCharacterEquipmentFitting(this.node.getScene(), slot, item, fittingGender)
        item.castsOutdoorShadow = slot === 'BODY' || (this.parent.isMyChar() && (slot === 'WEAPON' || slot === 'SHIELD'))
        this.equipSet.set(slot, item)
        // An equipment update may arrive after the character has left the viewport.
        if (this.parent.insideView || this.viewRequested) EquipManager.addEquippedItem(item)
        if (slot === 'HEAD') this.refreshHairAppearance()
    }

    removeEquippedItem(slot: string) {
        return removeEquippedItem.call(this, slot)
    }

    onFrame(timeRate: number, previewWeaponEffect = false) {
        this.checkActiveStepSound()

        if (!this.isActive()) {
            // The camera follows this node even when picture mode hides the local body.
            if (this.parent === MyPlayer.myChar && this.initialized) this.moveModel(timeRate)
            return
        }
        if (this.followUp) this.updateFollowUp(Date.now())
        this.advanceAnimationBlend(timeRate)

        const hasPositionDrift = Math.abs(this.parent.pos.x - this.node.position.x) > 0.001 || Math.abs(this.parent.pos.z - this.node.position.z) > 0.001

        const heightDrift = Math.abs(this.node.position.y - this.parent.logicYpos)
        if (this.parent !== MyPlayer.myChar || this.parent.getMoveAngle() != null || hasPositionDrift || heightDrift > (Lights.indoor ? .001 : .1)) {
            this.moveModel(timeRate)
        }
        if (this.parent.storyPose || this.parent.getLookAngle() != null || this.actualAnim === this.sittingIdleAnim) {
            this.resolveModelRotation(timeRate)
        }
        this.resolveModelHeight(timeRate)

        if (this.model) this.worldMatrix = this.model.getWorldMatrix()

        if (this.weaponEquipItem) {
            const now = Date.now()
            const {autoAttackStart, autoAttackEnd} = this.parent
            const attacking = !this.parent.dead && autoAttackEnd > now
            const enchant = this.parent.gatheringTool ? undefined
                : (attacking ? this.parent.attackEffect : undefined) ?? this.parent.getWeapon()?.weaponEffect
            const casting = this.isSpellMotion(this.actualAnim)
            const playerInvolved = this.parent === MyPlayer.myChar || (attacking && this.parent.autoAttackTarget === MyPlayer.myChar)
            const show = enchant && !this.parent.dead && (previewWeaponEffect || Settings.isCombatEffectEnabled(playerInvolved, attacking || casting))
            let progress: number | undefined
            if (show && attacking && autoAttackStart > 0 && autoAttackEnd > autoAttackStart) {
                progress = (now - autoAttackStart) / (autoAttackEnd - autoAttackStart) * (this.parent.isWeaponRanged() ? BOW_LIGHTNING_RELEASE_PROGRESS : 1)
            } else if (show && casting && this.actualAnim) {
                progress = this.actualAnim === this.spellCastingWandAnim ? .82 * weaponAttackPhase(this.actualAnim) : 1
            }
            this.weaponEquipItem.setWeaponEffect(show ? enchant : undefined, progress)
        }
    }

    startWalkAnimation(speedRatio: number) {
        if (!this.isActive()) return
        const speed = HUMAN_ANIMATION_SPEED.walk * speedRatio
        if (this.actualAnim !== this.walkAnim) {
            this.transitionToAnimation(this.walkAnim, 0.15, true, speed)
            this.actualAnim = this.walkAnim
        } else if (this.walkAnim && !this.walkAnim.isPlaying) {
            this.idleAnimationFrozen = false
            this.walkAnim.start(true, speed, this.walkAnim.from, this.walkAnim.to)
            this.walkAnim.setWeightForAllAnimatables(1)
        }
    }

    startRunAnimation(speedRatio: number) {
        if (!this.isActive()) return
        const speed = HUMAN_ANIMATION_SPEED.run * speedRatio
        if (this.actualAnim !== this.runAnim) {
            this.transitionToAnimation(this.runAnim, 0.15, true, speed)
            this.actualAnim = this.runAnim
        } else if (this.runAnim && !this.runAnim.isPlaying) {
            this.idleAnimationFrozen = false
            this.runAnim.start(true, speed, this.runAnim.from, this.runAnim.to)
            this.runAnim.setWeightForAllAnimatables(1)
        }
    }

    getWeaponAttackAnimations(weapon: Pick<Item, 'slotInfo' | 'weaponCategory' | 'isTwoHanded'>) {
        const weaponType = weapon.slotInfo?.weaponType
        const usesHeavyTwoHandedAnimations =
            weaponType === WeaponTypes.TWO_HANDED_SWORD ||
            weaponType === WeaponTypes.TWO_HANDED_POLEARM ||
            weaponType === WeaponTypes.TWO_HANDED_MACE ||
            (weapon.weaponCategory === WeaponCategories.AXE && weapon.isTwoHanded() && weaponType !== WeaponTypes.PICKAXE)

        if (usesHeavyTwoHandedAnimations) {
            const swordAttacks = [this.twoHandedSwordAttackAnim, this.twoHandedSwordAttackAnim2]
            return weapon.weaponCategory === WeaponCategories.POLEARM
                ? swordAttacks : [this.greatAxeAttackAnim, ...swordAttacks]
        }

        switch (weaponType) {
            case WeaponTypes.SWORD:
                return [this.slashAnim, this.slashAnim2, this.leftSlashAnim, this.rightSlashAnim, this.jabAnim, this.highJabAnim]
            case WeaponTypes.WAND:
            case WeaponTypes.MACE:
            case WeaponTypes.AXE:
                return [this.slashAnim, this.slashAnim2, this.leftSlashAnim, this.rightSlashAnim]
            case WeaponTypes.POLEARM:
                return [this.jabAnim, this.highJabAnim, this.rightSlashAnim]
            case WeaponTypes.PICKAXE:
                return [this.greatAxeAttackAnim]
            case WeaponTypes.BOW:
                return [this.bowAimAnim]
            default:
                return [this.slashAnim]
        }
    }

    private chooseSwing(weapon: Item) {
        const clips = this.getWeaponAttackAnimations(weapon)
        return clips[Utils.rollDice(clips.length, true)]
    }

    prepareFollowUp() {
        const {autoAttackMessage: attack, autoAttackTarget: target, autoAttackCooldownEnd: due} = this.parent
        const weapon = this.parent.getWeapon()
        if (!weapon || !target || !attack || attack.ps || attack.prs || this.parent.isWeaponRanged()
            || !this.isActive() || !this.actualAnim?.isPlaying || this.actualAnim.loopAnimation
            || attack.cd <= 0 || due <= Date.now() || this.followUp) return
        this.followUp = {weapon, target, due, interval: attack.cd, started: false}
    }

    private updateFollowUp(now: number) {
        const pending = this.followUp!
        const actor = this.parent
        if (actor.dead || actor.getMoveAngle() != null || actor.autoAttackTarget !== pending.target
            || pending.target.hpPercent <= 0 || actor.getWeapon() !== pending.weapon
            || (actor === MyPlayer.myChar && (MyPlayer.activeAction !== CharacterActions.AUTO_ATTACK || MyPlayer.powerStrikeQueued))
            || now > pending.due + WINDUP_GRACE_MS) {
            this.cancelFollowUp()
            return
        }
        if (pending.started) {
            // Even a delayed confirmation must never let a speculative swing reach its strike.
            const clip = this.actualAnim
            if (clip && clip.speedRatio > 0 && clip.getCurrentFrame() >= clip.from + (clip.to - clip.from) * 0.22) {
                clip.speedRatio = 0
            }
        } else if (now >= pending.due - this.windupLead(pending.interval)) {
            const next = this.chooseSwing(pending.weapon)
            if (next && this.actualAnim?.isPlaying) {
                this.beginWindup(next, pending.interval)
                pending.started = true
            } else this.followUp = undefined
        }
    }

    cancelFollowUp() {
        const started = this.followUp?.started
        this.followUp = undefined
        if (!started || this.parent.dead || !this.isActive()) return
        const guard = this.getCombatIdleAnimation()
        if (guard) {
            this.transitionToAnimation(guard, 0.18, true, HUMAN_ANIMATION_SPEED.combatIdle)
            this.actualAnim = guard
        }
    }

    windupLead(intervalMs: number) {
        return Math.min(120, intervalMs * 0.1)
    }

    beginWindup(clip: AnimationGroup, intervalMs: number) {
        this.animTransition?.forceEnd()
        this.animTransition = new AnimTransition(this.windupLead(intervalMs) / 1000,
            this.actualAnim, clip, false, meleeSpeed(clip, intervalMs), 'overlap')
        this.actualAnim = clip
    }

    startMeleeSwing(clip: AnimationGroup, intervalMs: number) {
        const speed = meleeSpeed(clip, intervalMs)
        this.transitionToAnimation(clip, 0.15, false, speed * WINDUP_END / WINDUP_TIME, true)
        this.actualAnim = clip
        this.meleeTiming = {clip, speed, striking: false}
    }

    confirmWindup(intervalMs: number) {
        const clip = this.actualAnim
        if (!clip) return
        const speed = meleeSpeed(clip, intervalMs)
        const phase = Math.max(0, (clip.getCurrentFrame() - clip.from) / (clip.to - clip.from))
        clip.speedRatio = speed * (WINDUP_END - phase) / WINDUP_TIME
        this.meleeTiming = {clip, speed, striking: false}
    }

    advanceAnimationBlend(timeRate: number) {
        if (this.animTransition) {
            this.animTransition.onFrame(timeRate)
            if (this.animTransition.ended) this.animTransition = null
        }
        if (this.meleeTiming) {
            const {clip, speed, striking} = this.meleeTiming
            const phase = (clip.getCurrentFrame() - clip.from) / (clip.to - clip.from)
            if (clip !== this.actualAnim || !clip.isPlaying) this.meleeTiming = undefined
            else if (phase >= HIT_PHASE) {
                clip.speedRatio = speed
                this.meleeTiming = undefined
            } else if (!striking && phase >= WINDUP_END) {
                clip.speedRatio = speed * (HIT_PHASE - WINDUP_END) / (HIT_PHASE - WINDUP_TIME)
                this.meleeTiming.striking = true
            }
        }
    }

    resetAnimationBlend() {
        this.animTransition?.forceEnd()
        this.animTransition = null
        this.meleeTiming = undefined
        this.followUp = undefined
    }

    doAttackAnimation() {
        const pending = this.followUp
        this.followUp = undefined
        if (!this.isActive()) return
        const weapon = this.parent.getWeapon()
        if (!weapon) return
        const attack = this.parent.autoAttackMessage
        const fillAttackInterval = attack && !attack.prs
            && !this.parent.isWeaponRanged() && attack.cd > 0
        if (fillAttackInterval && !attack.ps && pending?.started && pending.weapon === weapon
            && pending.target === this.parent.autoAttackTarget && this.actualAnim?.isPlaying
            && Date.now() <= pending.due + WINDUP_GRACE_MS) {
            this.confirmWindup(attack.cd)
            return
        }
        const anim = this.chooseSwing(weapon)
        if (!anim) return
        if (fillAttackInterval) return this.startMeleeSwing(anim, attack.cd)
        const speed = weapon.slotInfo?.weaponType === WeaponTypes.BOW
            ? bowAimSpeed(this.parent.attackAnimationTime) : 1000 / this.parent.attackAnimationTime
        this.transitionToAnimation(anim, 0.15, false, speed, true)
        this.actualAnim = anim
    }

    playPickupAnimation() {
        if (!this.isActive() || !this.pickupAnim || this.parent.dead || this.parent.healingActive) return
        const standingPose = this.actualAnim === this.idleAnim || this.actualAnim === this.combatIdleAnim
            || this.actualAnim === this.combatIdleTwoHandedAnim || this.actualAnim === this.sittingIdleAnim
        if (this.actualAnim?.isPlaying && !standingPose) return

        this.transitionToAnimation(this.pickupAnim, 0.05, false, 1)
        this.actualAnim = this.pickupAnim
    }

    private getGatheringLoop(source: AnimationGroup) {
        if (this.gatheringLoop) return this.gatheringLoop
        const loop = createGatheringLoop(source)
        // Story miners have no gathering result messages. Each loop ends at impact.
        if (this.parent.storyPose?.kind === 'mining') {
            loop.onAnimationGroupLoopObservable.add(() => {
                if (this.actualAnim === loop && this.parent.storyPose?.kind === 'mining' && !this.parent.dead) {
                    AudioManager.playMiningSound(this.parent.pos)
                }
            })
        }
        this.gatheringLoop = loop
        return loop
    }

    playGatheringAnimation(duration: number) {
        if (!this.isActive() || !this.oreMiningAnim) return
        const animation = this.getGatheringLoop(this.oreMiningAnim)
        if (this.actualAnim === animation) return

        this.transitionToAnimation(animation, 0.15, true, meleeSpeed(animation, duration))
        this.actualAnim = animation
        if (this.parent.gatheringDuration) this.setWeaponTrailEnabled(true)
    }

    updateSpellStance(elapsedMs = 0, playbackSpeed = 1, castDuration: number = MagicArrow.castDuration) {
        if (!this.isActive()) return
        const charge = this.spellCastingWandAnim
        const swing = this.spellReleaseWandAnim
        const swingDuration = castDuration / 5
        const chargeDuration = castDuration - swingDuration
        const animation = (elapsedMs >= chargeDuration && swing ? swing : charge) ?? this.getCombatIdleAnimation()
        if (!animation || this.actualAnim === animation) return
        const swingPhase = animation === swing
        const spellMotion = animation === charge || swingPhase
        const speed = spellMotion
            ? 1000 * ((swingPhase ? WAND_RELEASE_FRAME : animation.to) - animation.from)
                / (animation.targetedAnimations[0].animation.framePerSecond * (swingPhase ? swingDuration : chargeDuration))
            : HUMAN_ANIMATION_SPEED.combatIdle
        this.transitionToAnimation(animation, (swingPhase ? 0.04 : 0.16) / playbackSpeed, !spellMotion, speed * playbackSpeed)
        this.actualAnim = animation
    }

    releaseSpellStance(playbackSpeed = 1, castDuration: number = MagicArrow.castDuration) {
        const swing = this.spellReleaseWandAnim
        if (!swing || !this.isActive() || (this.actualAnim !== swing && this.actualAnim !== this.spellCastingWandAnim)) return
        this.updateSpellStance(castDuration, playbackSpeed, castDuration)
        if (this.animTransition?.toAnimation === swing) {
            this.animTransition.forceEnd()
            this.animTransition = null
        }
        if (!swing.isStarted) swing.start(false, swing.speedRatio, WAND_RELEASE_FRAME, swing.to)
        swing.goToFrame(WAND_RELEASE_FRAME)
        swing.setWeightForAllAnimatables(1)
        if (this.weaponEquipItem && isMagicWeaponModel(this.weaponEquipItem.type.id)) {
            this.weaponEquipItem.updateAttachmentWorldMatrix()
        }
    }

    private isSpellMotion(animation?: AnimationGroup) {
        return animation != null && (animation === this.spellCastingWandAnim || animation === this.spellReleaseWandAnim)
    }

    finishSpellStance() {
        if (!this.isActive() || !this.isSpellMotion(this.actualAnim)) return
        const animation = this.getCombatIdleAnimation()
        if (!animation) return
        this.transitionToAnimation(animation, 0.18, true, HUMAN_ANIMATION_SPEED.combatIdle)
        this.actualAnim = animation
    }

    getSpellOriginToRef(feet: Vector3, result: Vector3) {
        const item = this.weaponEquipItem
        if (item && isMagicWeaponModel(item.type.id) && item.type.weaponTipInMesh) {
            item.transformMeshPointToRef(item.type.weaponTipInMesh, result)
        } else {
            result.copyFrom(feet).addInPlaceFromFloats(0, 1.22, 0)
        }
    }

    private getCombatIdleAnimation(): AnimationGroup | undefined {
        const weapon = this.parent.getWeapon()
        const weaponType = weapon?.slotInfo?.weaponType
        const usesTwoHandedStance = weapon != null && (
            weaponType === WeaponTypes.TWO_HANDED_SWORD ||
            weaponType === WeaponTypes.TWO_HANDED_MACE ||
            weaponType === WeaponTypes.TWO_HANDED_POLEARM ||
            (weapon.isTwoHanded() && (
                weapon.weaponCategory === WeaponCategories.SWORD ||
                weapon.weaponCategory === WeaponCategories.AXE ||
                weapon.weaponCategory === WeaponCategories.MACE
            ) && weaponType !== WeaponTypes.PICKAXE)
        )
        return usesTwoHandedStance ? this.combatIdleTwoHandedAnim ?? this.combatIdleAnim : this.combatIdleAnim
    }

    private getBenchForSitting(): StaticObject | null {
        const frame = this.node.getScene().getFrameId()
        if (frame < this.benchCheckFrame || frame - this.benchCheckFrame >= 5) {
            this.cachedBench = StaticsManager.getBenchAtPosition(this.parent.pos.x, this.parent.pos.z)
            this.cachedBenchFireYaw = this.cachedBench && (this.parent.isBot || this.parent.getObjectType() !== 'C')
                ? StaticsManager.getBenchFireYaw(this.cachedBench) : undefined
            this.benchCheckFrame = frame
        }
        return this.cachedBench
    }

    private getIdleAnimation(): AnimationGroup | undefined {
        const action = this.parent === MyPlayer.myChar ? MyPlayer.activeAction?.name : null
        const animatedAction = action === CharacterActions.AUTO_ATTACK.name || action === CharacterActions.MINING.name
            || action === CharacterActions.LUMBERJACKING.name
        if (!this.sittingIdleAnim || this.parent.dead || this.parent.storyPose?.kind === 'standing' || animatedAction
            || this.parent.getMoveAngle() != null || this.parent.autoAttackEnd > Date.now()) return this.idleAnim

        return this.getBenchForSitting() ? this.sittingIdleAnim : this.idleAnim
    }

    stopAnimation() {
        if (this.holdStoryPose()) return

        if (!this.parent.dead && this.parent.storyPose?.kind === 'mining') {
            this.playGatheringAnimation(GATHERING_STRIKE_DURATION_MS)
            return
        }

        // The server's action timer can end before the full authored clip.
        // Keep its existing playback tempo and finish it before returning to a standing pose.
        // Movement and a new attack can still interrupt it through their normal transitions.
        if (this.actualAnim?.isPlaying && !this.actualAnim.loopAnimation) return

        const campSeated = this.parent.storyPose?.kind === 'campSeated'
        const inCombat = !campSeated && this.parent.isRecentlyInCombat()
        const desiredAnimation = campSeated ? this.sittingIdleAnim ?? this.idleAnim
            : inCombat ? this.getCombatIdleAnimation() : this.getIdleAnimation()
        const animSpeed = inCombat ? HUMAN_ANIMATION_SPEED.combatIdle : HUMAN_ANIMATION_SPEED.idle

        if (!desiredAnimation) return

        if (this.animTransition?.toAnimation === desiredAnimation
            && (inCombat || this.isSpellMotion(this.animTransition.fromAnimation))) return

        if (this.isSpellMotion(this.actualAnim)) {
            this.finishSpellStance()
            return
        }

        const animateIdle = this.shouldAnimateIdle()
        if (!animateIdle && (!inCombat || this.actualAnim === desiredAnimation)) {
            if (this.idleAnimationFrozen && this.actualAnim === desiredAnimation) return

            if (!inCombat || !desiredAnimation.isStarted) {
                this.resetAnimationBlend()
                this.actualAnim?.stop()
                desiredAnimation.stop()
                desiredAnimation.start(true, animSpeed, desiredAnimation.from, desiredAnimation.to)
                desiredAnimation.goToFrame(desiredAnimation.from)
                desiredAnimation.setWeightForAllAnimatables(1)
            }
            desiredAnimation.pause()
            this.actualAnim = desiredAnimation
            this.idleAnimationFrozen = true
            return
        }

        if (this.idleAnimationFrozen) {
            this.idleAnimationFrozen = false
            if (this.actualAnim === desiredAnimation && desiredAnimation.isStarted) {
                desiredAnimation.restart()
            }
        }

        if (this.actualAnim !== desiredAnimation) {
            this.transitionToAnimation(desiredAnimation, desiredAnimation === this.sittingIdleAnim ? 0.4 : 0.25,
                true, animateIdle ? animSpeed : 0)
            this.actualAnim = desiredAnimation
        } else if (!desiredAnimation.isPlaying) {
            desiredAnimation.start(true, animSpeed, desiredAnimation.from, desiredAnimation.to)
            desiredAnimation.setWeightForAllAnimatables(1)
        } else if (desiredAnimation.speedRatio === 0) {
            desiredAnimation.speedRatio = animSpeed
        }
    }

    private holdStoryPose(): boolean {
        const animation = this.groundSitDownAnim
        if (this.parent.storyPose?.kind !== 'groundSeated' || !animation || this.parent.dead) return false
        if (this.actualAnim === animation && this.idleAnimationFrozen) return true

        this.resetAnimationBlend()
        this.actualAnim?.stop()
        animation.start(false, 1, animation.from, animation.to)
        animation.goToFrame(animation.to)
        animation.setWeightForAllAnimatables(1)
        animation.pause()
        this.actualAnim = animation
        this.idleAnimationFrozen = true
        return true
    }

    private shouldAnimateIdle(): boolean {
        if (this.parent.isMyChar()) return true
        if (Settings.isDetalLevelLow()) return false

        const maxDistance = Settings.getIdleAnimationDistance()
        const dx = this.parent.pos.x - MyPlayer.myChar.pos.x
        const dz = this.parent.pos.z - MyPlayer.myChar.pos.z
        return (dx * dx) + (dz * dz) <= maxDistance * maxDistance
    }

    playGetUpAnimation(onEnd?: () => void) {
        const animation = this.getUpAnim
        if (!animation) {
            onEnd?.()
            return
        }
        this.resetAnimationBlend()
        this.actualAnim?.stop()
        this.actualAnim = animation
        this.idleAnimationFrozen = false
        animation.start(false, 1, animation.from, animation.to)
        if (onEnd) {
            animation.onAnimationGroupEndObservable.addOnce(onEnd)
        } else {
            animation.goToFrame(animation.from)
            animation.pause()
        }
        animation.setWeightForAllAnimatables(1)
    }

    playGroundStandUpAnimation() {
        const animation = this.groundStandUpAnim
        if (!animation || !this.isActive() || this.parent.dead) return
        this.resetAnimationBlend()
        this.actualAnim?.stop()
        this.actualAnim = animation
        this.idleAnimationFrozen = false
        animation.start(false, 1, animation.from, animation.to)
        animation.setWeightForAllAnimatables(1)
    }

    playHitReaction(source?: Vector3) {
        if (!this.isActive() || this.parent.dead || !this.skeleton || this.actualAnim === this.deathAnim) return
        this.hitReaction ??= new HumanHitReaction(this.skeleton, this)
        this.hitReaction.play(source)
    }

    playDeathAnimation() {
        this.hitReaction?.stop()
        if (!this.isActive() || !this.deathAnim) {
            return
        }
        this.resetAnimationBlend()
        this.actualAnim?.stop()
        this.deathSink = 0
        this.deathSinkTarget = 0
        this.resolveModelHeight(0)
        this.deathAnim.stop()
        this.deathAnim.start(false, 1, this.deathAnim.from, this.deathAnim.to)
        this.deathAnim.onAnimationEndObservable.addOnce(() => {
            if (this.parent.dead) {
                this.deathAnim!.start(true, 1, this.deathAnim!.to, this.deathAnim!.to)
                this.deathAnim!.setWeightForAllAnimatables(1)
                this.deathSinkTarget = 0.1
            }
        })
        this.actualAnim = this.deathAnim
    }

    clearDeathPose() {
        this.deathSink = 0
        this.deathSinkTarget = 0
        this.resolveModelHeight(0)
    }

    private resolveModelHeight(timeRate: number) {
        if (!this.model) return

        if (this.deathSink < this.deathSinkTarget) {
            this.deathSink = Math.min(this.deathSinkTarget, this.deathSink + timeRate * 0.4)
        }
        const x = Math.round(this.node.position.x)
        const z = Math.round(this.node.position.z)
        const map = MyPlayer.worldId ? WorldDataManager.worldDataMap.get(MyPlayer.worldId)?.blockMap : undefined
        const block = map?.[x]?.[z]
        const onSnow = !Lights.indoor && map && block?.snowed && !block.shallowWater && !block.deepWater
            && !WorldRenderer.snowCoverMask.has(x * map.length + z)
        const terrain = Lights.indoor && block ? cavernTerrainForType(block.type) : undefined
        this.outfit?.environment?.update(terrain?.biome, timeRate)
        const onIce = terrain?.biome === 2 && terrain.kind === 'floor' && !this.parent.dead
        let offset = 0
        if ((onSnow || onIce)
            && !BuildingManager.getFloorHeightAtTile(x, z)
            && !StaticsManager.getWalkableHeightAtPoint(this.node.position.x, this.node.position.z)) {
            offset = onIce ? this.iceFootLift(timeRate) : -.025
        }
        const y = offset - this.deathSink
        if (this.model.position.y !== y) this.model.position.y = y
    }

    private iceFootLift(timeRate: number): number {
        const cave = TerrainManager.currentCavern
        if (!cave || !this.leftFoot || !this.rightFoot) return 0
        const model = this.model!
        // Subtract the rendered root height so the last correction never feeds back into the pose.
        const rootY = model.computeWorldMatrix().m[13]
        let lift = 0
        for (let i = 0; i < 2; i++) {
            const m = (i === 0 ? this.leftFoot : this.rightFoot).computeWorldMatrix().m
            for (const p of soleContacts) {
                const x = m[12] + p.x * m[0] + p.y * m[4] + p.z * m[8]
                const z = m[14] + p.x * m[2] + p.y * m[6] + p.z * m[10]
                const floor = cave.sampleWalkSurface(x, z)
                if (floor === undefined) continue
                const sole = this.node.position.y + (m[13] - rootY) + p.x * m[1] + p.y * m[5] + p.z * m[9]
                lift = Math.max(lift, floor - sole)
            }
        }
        // Clear rises immediately, ease back down between strides. Never climb a wall.
        return Math.min(.16, Math.max(lift, timeRate > 0 ? model.position.y - timeRate * .55 : 0))
    }

    checkActiveStepSound() {
        const player = MyPlayer.myChar
        if (worldLoading.value || this.parent.getMoveAngle() == null
            || (player && player.id !== this.parent.id && player.getMoveAngle() != null
                && player.getActualSpeed() > 0 && isPartyTarget(this.parent))) {
            this.stopAllStepSounds()
            return
        }

        const sound = this.getStepSoundByTerrain()
        const soundParams = this.getStepSoundParams()
        AudioManager.updateFootstepSound(sound, soundParams.speed, soundParams.volume)
        this.stopAllStepSounds(sound)
    }

    getStepSoundByTerrain(): Sound {
        const stepSoundType = this.parent.getFootStepSoundType()
        if (!this.footStepSounds.has(stepSoundType)) {
            const sound = AudioManager.footStepSounds.get(stepSoundType)
            this.footStepSounds.set(stepSoundType, sound!.clone()!)
        }
        return this.footStepSounds.get(stepSoundType)!
    }

    stopAllStepSounds(except: Sound | null = null) {
        this.footStepSounds.forEach((sound) => {
            if (sound != except && sound.isPlaying) {
                sound.stop()
            }
        })
    }

    getStepSoundParams(): { speed: number; volume: number } {
        let speed = 1
        let volume = 1
        const stepSpeedRatio = this.parent.getMoveType() === 'R' ? this.parent.getActualSpeed() / 3.2 : this.parent.getActualSpeed() / 2

        switch (this.parent.getFootStepSoundType()) {
            case 'DIRT':
                speed = this.parent.getMoveType() === 'R' ? FootStepSpeeds.DIRT_RUN : FootStepSpeeds.DIRT_WALK
                volume = AudioManager.footStepSounds.get(FootStepTypes.DIRT).defaultVolume
                break
            case 'SNOW':
                speed = this.parent.getMoveType() === 'R' ? FootStepSpeeds.SNOW_RUN : FootStepSpeeds.SNOW_WALK
                volume = AudioManager.footStepSounds.get(FootStepTypes.SNOW).defaultVolume
                break
            case 'WATER':
                speed = this.parent.getMoveType() === 'R' ? FootStepSpeeds.WATER_RUN : FootStepSpeeds.WATER_WALK
                volume = AudioManager.footStepSounds.get(FootStepTypes.WATER).defaultVolume
                break
            default:
                speed = this.parent.getMoveType() === 'R' ? FootStepSpeeds.DIRT_RUN : FootStepSpeeds.DIRT_WALK
                volume = AudioManager.footStepSounds.get(FootStepTypes.DIRT).defaultVolume
                break
        }
        volume = Math.max(0, volume * (this.parent.isMyChar() ? 1 : AudioUtils.getVolumeRatioByDistance(this.parent.pos)))
        return { speed: speed * stepSpeedRatio, volume: volume * stepSpeedRatio }
    }

    transitionToAnimation(targetAnim: AnimationGroup | undefined, duration: number, loop = false, speed = 1, attack = false) {
        if (!this.isActive()) return
        if (!targetAnim || (!attack && this.actualAnim === targetAnim)) return
        this.followUp = undefined
        this.meleeTiming = undefined

        // The first blended pose can move the back before the root travels far enough to refresh the map.
        const wasMoving = this.actualAnim != null && (this.actualAnim === this.walkAnim || this.actualAnim === this.runAnim)
        const moving = targetAnim === this.walkAnim || targetAnim === this.runAnim
        if (wasMoving !== moving && Lights.personalLight.parent === this.node
            && Settings.isShadowsEnabled() && Lights.personalShadow.getDarkness() < 1) {
            Lights.personalShadow.getShadowMap()?.resetRefreshCounter()
        }

        const sittingTransition = targetAnim === this.sittingIdleAnim || this.actualAnim === this.sittingIdleAnim
        const combatIdle = targetAnim === this.combatIdleAnim || targetAnim === this.combatIdleTwoHandedAnim
        const standingPose = targetAnim === this.idleAnim || combatIdle || targetAnim === this.sittingIdleAnim
        const returningToCombatIdle = combatIdle && this.actualAnim != null
            && (!this.actualAnim.loopAnimation || this.actualAnim === this.bowAimAnim)
        if (!standingPose) {
            this.idleAnimationFrozen = false
        }

        const previous = attack || returningToCombatIdle ? this.animTransition ?? undefined : undefined
        if (!previous) this.animTransition?.forceEnd()
        const smoothPose = attack || returningToCombatIdle || sittingTransition
            || (standingPose && this.isSpellMotion(this.actualAnim))
            || (targetAnim === this.spellReleaseWandAnim && this.actualAnim === this.spellCastingWandAnim)
        const returningFromAction = standingPose
            && !smoothPose && this.actualAnim != null && !this.actualAnim.loopAnimation
        if (returningFromAction) {
            // Temporary comparison: switch directly to the standing pose without blending.
            this.animTransition = null
            this.actualAnim?.stop()
            targetAnim.start(loop, speed, targetAnim.from, targetAnim.to)
            targetAnim.setWeightForAllAnimatables(1)
            return
        }
        this.animTransition = new AnimTransition(duration, this.actualAnim, targetAnim, loop, speed, smoothPose, previous)
    }

    /**
     * Approximate model to the player position
     */
    moveModel(timeRate: number) {
        const approximationSpeed = this.parent.isPushThroughVisualActive() ? 15 : this.parent == MyPlayer.myChar ? 12 : 8
        const positionBlend = Math.min(1, approximationSpeed * timeRate)
        const heightBlend = Math.min(1, this.parent.yMoveSpeed * timeRate)
        this.node.position.x += (this.parent.pos.x - this.node.position.x) * positionBlend
        this.node.position.z += (this.parent.pos.z - this.node.position.z) * positionBlend
        this.node.position.y += (this.parent.logicYpos - this.node.position.y) * heightBlend
        this.parent.pos.y = this.node.position.y

        this.node.markAsDirty('position')
        this.node.computeWorldMatrix(true)

        if (this.model) {
            this.model.computeWorldMatrix(true)
        }
    }

    snapToParentPosition() {
        if (!this.initialized || !this.model) {
            return
        }
        this.node.position.x = this.parent.pos.x
        this.node.position.y = this.parent.logicYpos
        this.node.position.z = this.parent.pos.z
        this.resolveModelHeight(0)
        if (this.parent.storyPose && !this.parent.dead) this.resolveModelRotation(0)
        this.node.markAsDirty('position')
        this.node.computeWorldMatrix(true)
        this.model?.computeWorldMatrix(true)
    }

    /**
     * Rotate model fluently to the look angle
     */
    resolveModelRotation(timeRate: number) {
        if (!this.model) {
            return
        }
        const model = this.model!
        const isBenchSeated = this.actualAnim === this.sittingIdleAnim && !!this.sittingIdleAnim && this.parent.getMoveAngle() == null
        const storyPose = this.parent.storyPose
        const bench = !this.parent.dead && (storyPose?.kind === 'campSeated' || (!storyPose && isBenchSeated))
            ? this.getBenchForSitting() : null
        const fireYaw = bench ? this.cachedBenchFireYaw : undefined
        if (storyPose && storyPose.kind !== 'mining' && !this.parent.dead && fireYaw === undefined) {
            model.rotation.y = this.modelRotation = -storyPose.facing
            return
        }
        let lookAngle = storyPose?.kind === 'mining' ? storyPose.facing : this.parent.getLookAngle()
        if (fireYaw !== undefined) {
            lookAngle = fireYaw - this.modelYAngleOffset
        } else if (bench) {
            const axis = bench.getSizeX() >= bench.getSizeZ() ? Math.PI / 2 : 0
            const action = this.parent.activeTimedAction
            const reference = action?.x != null && action.z != null && lookAngle != null
                ? lookAngle + this.modelYAngleOffset : model.rotation.y
            const delta = Math.atan2(Math.sin(axis - reference), Math.cos(axis - reference))
            const nearestDirection = Math.abs(delta) <= Math.PI / 2 ? axis : axis + Math.PI
            lookAngle = nearestDirection - this.modelYAngleOffset
        }
        if (lookAngle == null) return

        const rotationSpeed = (this.parent == MyPlayer.myChar ? 15 : 8) * timeRate
        let current = model.rotation.y - this.modelYAngleOffset

        const delta = Math.atan2(Math.sin(lookAngle - current), Math.cos(lookAngle - current))

        if (Math.abs(delta) <= rotationSpeed) {
            current += delta
        } else {
            current += Math.sign(delta) * rotationSpeed
        }
        model.rotation.y = current + this.modelYAngleOffset
        this.modelRotation = model.rotation.y
    }

    setWeaponTrailEnabled(enabled: boolean, powerStrike: boolean = false) {
        if (enabled && !Settings.isCombatEffectEnabled(this.parent === MyPlayer.myChar || this.parent.autoAttackTarget === MyPlayer.myChar)) {
            return
        }
        this.weaponEquipItem?.setWeaponTrailEnabled(enabled, powerStrike)
    }

    stopWeaponTrailImmediately() {
        this.weaponEquipItem?.stopWeaponTrailImmediately()
    }

    disposeWeaponTrail() {
        this.weaponEquipItem?.disposeWeaponTrail()
    }

    getOwnerId(): number {
        return this.parent.id
    }

    getEquipmentDebugLabel(): string {
        return `Steve / ${this.parent.name} / ID ${this.parent.id}`
    }

    getNameTextNodeWorldPosition(): Vector3 {
        return this.nameTextNode.getAbsolutePosition()
    }

    getMasterNode(): Mesh | AbstractMesh | undefined {
        return this.model
    }

    isActive(): boolean {
        return this.parent.insideView && this.initialized
    }

    async addToView() {
        this.viewRequested = true
        if (!this.initialized) await this.initAsync()
        if (!this.viewRequested || this.node.isDisposed()) {
            this.removeFromView()
            return
        }
        this.snapToParentPosition()
        if (this.parent.dead) this.playDeathAnimation()
        this.setAnimationsPaused(false)
        this.model!.setEnabled(true)
        ActiveMeshFreezer.setSkeletonActive(this.skeleton, true)
        this.equipSet.forEach((item) => {
            EquipManager.addEquippedItem(item)
            if (item.hasSwordParticles) {
                item.createSwordParticles(this.rhandNode)
            }
        })
        this.parent.nameDisplayTime = Date.now() + 3000
    }

    removeFromView() {
        this.hitReaction?.stop()
        this.cancelFollowUp()
        this.viewRequested = false
        if (this.initialized) {
            ActiveMeshFreezer.setSkeletonActive(this.skeleton, false)
            this.setAnimationsPaused(true)
            this.model!.setEnabled(false)
        }
        this.equipSet.forEach((item) => {
            EquipManager.removeEquippedItem(item)
        })
    }

    private setAnimationsPaused(paused: boolean) {
        if (!paused && this.idleAnimationFrozen) return

        const animations = new Set<AnimationGroup>()
        if (this.actualAnim) animations.add(this.actualAnim)
        for (const source of this.animTransition?.outgoing ?? []) animations.add(source.animation)
        if (this.animTransition?.toAnimation) animations.add(this.animTransition.toAnimation)

        animations.forEach((animation) => {
            if (paused) {
                if (animation.isPlaying) animation.pause()
            } else if (animation.isStarted && !animation.isPlaying) {
                animation.restart()
            }
        })
    }

    removeFromScene() {
        if (this.node.isDisposed()) return
        this.viewRequested = false
        this.stopAllStepSounds()
        this.footStepSounds.forEach(sound => sound.dispose())
        this.footStepSounds.clear()
        this.removeFromView()
        this.model?.getChildMeshes().forEach((mesh) => {
            Lights.unregisterActorLightMesh(mesh)
            Lights.removeShadowCaster(mesh, true, false, true)
        })
        this.equipSet.forEach(item => item.disposeWeaponTrail())
        if (this.bowAimEndObserver) {
            this.bowAimAnim?.onAnimationEndObservable.remove(this.bowAimEndObserver)
            this.bowAimEndObserver = null
        }
        this.resetAnimationBlend()
        this.gatheringLoop?.dispose()
        this.gatheringLoop = undefined
        this.outfit?.clear()
        this.outfit = undefined
        if (this.instantiatedEntries) {
            release(this.node.getScene(), this.instantiatedEntries, this.bodyGender)
        }
        this.instantiatedEntries = null
        this.equipSet.clear()
        this.weaponEquipItem = null
        this.actualAnim = undefined
        this.initialized = false
        this.nameTextNode.dispose()
        this.lhandNode.dispose()
        this.rhandNode.dispose()
        this.node.dispose()
    }
}
