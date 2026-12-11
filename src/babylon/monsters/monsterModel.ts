import {
    AbstractMesh,
    AnimationGroup, Bone, Matrix,
    Mesh, Quaternion,
    Skeleton, Sound, TransformNode, Vector3,
} from '@babylonjs/core'
import { Monster } from '@/babylon/monsters/monster'
import { MonsterLoader } from '@/babylon/monsters/monsterLoader'
import { KOBOLD_BOW, MonsterCodebook, MonsterType } from '@/babylon/monsters/codebook/monsterCodebook'
import { MeshAnimation } from '@/babylon/animations/animation'
import { MonsterTemplate, MonsterTemplates } from '@/babylon/monsters/codebook/monsterTemplates'
import { EquipBearer, EquipItem, EquipManager } from '@/babylon/item/equipManager'
import { EquipSlotModelsCb, WeaponTypes } from '@/data/items/item'
import { Utils } from '@/utils/utils'
import { Renderer } from '@/babylon/scene/renderer'
import { WorldDataManager } from '@/data/worldDataManager'
import { ActiveMeshFreezer } from '@/babylon/scene/activeMeshFreezer'
import { enqueueActorVisualPreparation } from '@/babylon/scene/actorVisualPreparation'
import { AudioManager, FootStepSpeeds, FootStepTypes } from '@/babylon/audio/audioManager'
import { AudioUtils } from '@/babylon/audio/audioUtils'
import { WATER_BLOCK_TYPE } from '@/babylon/world/terrainManager'
import { Settings } from '@/settings/settings'
import { Lights } from '@/babylon/scene/lights'
import { MyPlayer } from '@/data/myPlayer'
import { worldLoading } from '@/gui/worldLoading'
import { getMonsterAttackAnimationSpeed, MonsterAttackEffects, type MonsterAttackEffectKind } from '@/babylon/gfx/monsterAttackEffect'
import type { MonsterIdleSunShadow } from './monsterIdleSunShadow'
import type { MonsterIdleBodyBatch, MonsterIdleModel } from './monsterIdleModel'

const FAR_LOD_DISTANCE_SQUARED = 26 ** 2
const NEAR_LOD_DISTANCE_SQUARED = 24 ** 2

export class MonsterModel implements EquipBearer {
    private footStepSounds = new Map<string, Sound>()
    parent: Monster
    type: MonsterType
    initialized: boolean = false
    viewRequested: boolean = false
    preparingFirstView: boolean = false
    private queuedFirstView = false
    private idleSunShadow?: MonsterIdleSunShadow
    private idleModel?: MonsterIdleModel
    private idleBodyBatch?: MonsterIdleBodyBatch
    private originalLayerMask = 0
    selected: boolean = false
    selectedMaterialApplied: boolean = false
    node: Mesh
    mesh: Mesh
    nameTextNode: TransformNode

    template: MonsterTemplate

    worldMatrix: Matrix = Matrix.Identity()
    rotationQuaternion: Quaternion = Quaternion.Identity()
    modelRotation: number = 0
    modelYAngleOffset: number = Math.PI * 1 / 4

    skeleton: Skeleton
    lhandNode: TransformNode = new TransformNode("lhandNode")
    animation: AnimationGroup

    idleAnim: MeshAnimation | undefined
    walkAnim: MeshAnimation | undefined
    attackAnims: MeshAnimation[] = []
    spearAttackAnim?: MeshAnimation
    attackBowAnim: MeshAnimation | undefined
    venomSpitAnim: MeshAnimation | undefined
    deadAnim: MeshAnimation | undefined
    alternateDeadAnim: MeshAnimation | undefined
    activeAnims: Set<MeshAnimation>
    pendingAttackSoundAnim: MeshAnimation | null = null
    idleAnimationFrozen: boolean = false

    weaponEquipItem: EquipItem | null = null
    shieldEquipItem: EquipItem | null = null
    equipSet: Set<EquipItem> = new Set()

    chestBone: Bone
    rhandBone: Bone
    bowRhandBone?: Bone
    lhandBone: Bone
    headBone: Bone
    jawBone?: Bone

    isDying: boolean = false
    fadeOutTimer: number = 0

    constructor(monsterType: MonsterType, parent: Monster) {
        this.parent = parent
        this.type = monsterType
        this.activeAnims = new Set<MeshAnimation>()
        this.nameTextNode = new TransformNode("nameTextNode")
    }

    /**
     * Initialize the model - for monsters out of view this is done only when they enter the view for the first time
     */
    initializeModel() {
        this.template = MonsterLoader.getMonsterClone(this.type)
        this.idleSunShadow = MonsterLoader.idleSunShadows.get(this.template.id)
        this.idleModel = MonsterLoader.idleModels.get(this.template.id)
        this.template.monster = this.parent
        this.node = this.template.node
        this.mesh = this.template.mesh
        this.skeleton = this.template.skeleton
        this.animation = this.template.animation

        MonsterCodebook.initializeEquipAndAnimations(this)

        this.nameTextNode.parent = this.node
        this.nameTextNode.position.y = this.parent.getModelHeight() / this.template.scale.y
        this.initialized = true
        this.updateDistanceLod(true)

        this.node.position.x = this.parent.pos.x
        this.node.position.z = this.parent.pos.z
        this.parent.nameDisplayTime = Date.now() + 3000
    }

    updateDistanceLod(initial = false) {
        if (!this.initialized || this.preparingFirstView) return
        const lod = this.template.distanceLod
        const camera = Renderer.camera
        if (!lod || !camera) return
        if (initial) camera.getViewMatrix()
        const threshold = !initial && this.mesh.geometry === lod.far ? NEAR_LOD_DISTANCE_SQUARED : FAR_LOD_DISTANCE_SQUARED
        const useFar = Vector3.DistanceSquared(this.parent.pos, camera.globalPosition) >= threshold
        if (this.template.applyDistanceLod(useFar)) ActiveMeshFreezer.invalidate()
    }

    getRhandBone(weaponId: number) {
        if (this.bowRhandBone && EquipSlotModelsCb.getById(weaponId)?.weaponType === WeaponTypes.BOW) {
            return this.bowRhandBone
        }
        return this.rhandBone
    }

    assignRhand(type: number, matIndex: number, scale = Vector3.One(), rotation: Vector3 | null, position: Vector3 | null) {
        this.weaponEquipItem = new EquipItem(EquipManager.itemTypes.get(type)!, matIndex, this, this.getRhandBone(type), scale, rotation, position,
            null, this.type.weapon?.trail)
        this.addHandEquipment(this.weaponEquipItem)
    }

    assignChest(type: number, matIndex: number, scale = Vector3.One(), rotation: Vector3 | null, position: Vector3 | null) {
        this.addEquippedItem(new EquipItem(EquipManager.itemTypes.get(type)!, matIndex, this, this.chestBone, scale, rotation, position))
    }

    assignShield(type: number, matIndex: number, scale = Vector3.One(), rotation: Vector3 | null, position: Vector3 | null) {
        this.shieldEquipItem = new EquipItem(EquipManager.itemTypes.get(type)!, matIndex, this, this.lhandBone, scale, rotation, position)
        this.addHandEquipment(this.shieldEquipItem)
    }

    private addHandEquipment(item: EquipItem) {
        if (MonsterCodebook.usesKoboldRig(this.type.templateId)) {
            item.attachUsingFullBoneTransform(Matrix.Compose(item.scale, item.itemRotation ?? Quaternion.Identity(), item.itemPosition ?? Vector3.Zero()))
        }
        this.addEquippedItem(item)
    }

    assignHelmet(type: number, matIndex: number, scale = Vector3.One(), rotation: Vector3 | null, position: Vector3 | null) {
        this.addEquippedItem(new EquipItem(EquipManager.itemTypes.get(type)!, matIndex, this, this.headBone, scale, rotation, position))
    }

    addEquippedItem(item: EquipItem) {
        this.equipSet.add(item)
        EquipManager.addEquippedItem(item)
    }

    onFrame(timeRate: number) {
        if (!this.isActive()) return

        if (this.selected || this.type.id === 1201) this.refreshSelectedMaterial()
        this.resolveMovement(timeRate)
        this.worldMatrix = this.mesh.getWorldMatrix()
        this.worldMatrix.decompose(undefined, this.rotationQuaternion, undefined)

        this.equipSet.forEach(item => {
            // Full bone attachments are sampled during EquipManager's render upload.
            if (!this.idleBodyBatch || !item.attachmentWorldMatrix) item.onFrame()
        })
    }

    onAnimFrame() {
        if (!this.isActive()) return

        if (this.activeAnims.size > 0) {
            this.activeAnims.forEach(anim => {
                anim.onAnimFrame()
                if (anim === this.pendingAttackSoundAnim) {
                    const range = anim.toFrame - anim.fromFrame
                    const progress = anim.running && range > 0 ? anim.actualFrame / range : 1
                    if (progress >= this.type.attackSoundProgress) {
                        AudioManager.playMonsterAttack(this.type.attackSoundType, this.parent.pos)
                        this.pendingAttackSoundAnim = null
                    }
                }
                if (!anim.running) {
                    this.activeAnims.delete(anim)
                }
            })
        }

        if (this.idleSunShadow && this.mesh.isEnabled() && !this.isDying) {
            const settledIdle = this.idleBodyBatch !== undefined
                || (this.activeAnims.size === 1 && this.idleAnim?.running === true && this.idleAnim.weight === 1)
            if ((settledIdle || this.idleAnimationFrozen) && this.idleAnim) this.idleSunShadow.useIdleCaster(this.mesh, this.idleAnim)
            if (settledIdle && this.idleAnim && this.idleModel && !this.selected && !Lights.indoor && Lights.daylightFactor === 1) {
                this.updateIdleBody(this.idleModel, this.idleAnim)
            } else {
                this.leaveIdleBody()
            }
        }

        // Dying fade out
        if (this.isDying && this.fadeOutTimer > 0 && new Date().getTime() > this.fadeOutTimer) {
            // burrow into the ground while fading out
            this.node.position.y -= 0.003 * Renderer.animationSpeedRatio
        }
    }

    resolveMovement(timeRate: number) {
        // Clamp the blend so long frames cannot overshoot the authoritative position.
        const positionBlend = Math.min(1, 15 * timeRate)
        if (!this.isDying) {
            this.node.position.x += (this.parent.pos.x - this.node.position.x) * positionBlend
            this.node.position.z += (this.parent.pos.z - this.node.position.z) * positionBlend

            this.resolveModelYpos(timeRate)
            this.resolveModelRotation(timeRate)
        }

        // Actualize the world matrix immediately for equpped items to move with the model correctly
        this.mesh.computeWorldMatrix(true)
    }

    /**
     * Approximate model Y position to the player Y position
     */
    resolveModelYpos(timeRate: number) {
        this.parent.pos.y += (this.parent.logicYpos - this.parent.pos.y) * Math.min(1, 15 * timeRate)
        this.node.position.y = this.parent.pos.y
    }

    /**
     * Approximate model rotation to the move angle
     */
    resolveModelRotation(timeRate: number) {
        if (this.parent.lookAngle == null) {
            return
        }

        const myAngle = this.node.rotation.y - this.modelYAngleOffset

        let angleDifference = this.parent.lookAngle - myAngle;
        const rotationSpeed = this.parent.rotationSpeed * timeRate;
        if (angleDifference > Math.PI) {
            angleDifference -= 2 * Math.PI;
        } else if (angleDifference < -Math.PI) {
            angleDifference += 2 * Math.PI;
        }

        if (Math.abs(angleDifference) < rotationSpeed) {
            this.node.rotation.y = this.parent.lookAngle + this.modelYAngleOffset;
        } else {
            this.node.rotation.y += Math.sign(angleDifference) * rotationSpeed;
        }
        this.modelRotation = this.node.rotation.y;
    }

    readAttackEffectMouth(kind: MonsterAttackEffectKind, target: Vector3, origin: Vector3, direction: Vector3) {
        origin.copyFrom(this.parent.pos)
        origin.y += this.parent.getModelHeight() * 0.48
        direction.setAll(0)
        if (kind === 'batLightning') {
            if (this.initialized) {
                this.mesh.computeWorldMatrix(true)
                this.skeleton.prepare()
                this.chestBone.getAbsolutePositionToRef(this.mesh, origin)
            }
            return
        }
        const {mouthForward, mouthHeight} = MonsterAttackEffects[kind]
        if (this.initialized && this.headBone) {
            this.mesh.computeWorldMatrix(true)
            this.skeleton.prepare()
            const mouthBone = this.jawBone ?? this.headBone
            mouthBone.getAbsolutePositionToRef(this.mesh, origin)
            if (kind === 'fireBreath') {
                this.headBone.getDirectionToRef(Vector3.LeftHandedForwardReadOnly, this.mesh, direction)
                origin.addInPlaceFromFloats(direction.x * mouthForward, direction.y * mouthForward + mouthHeight, direction.z * mouthForward)
                return
            }
        }

        const dx = target.x - origin.x, dz = target.z - origin.z
        const distance = Math.hypot(dx, dz) || 1
        origin.addInPlaceFromFloats(dx * mouthForward / distance, mouthHeight, dz * mouthForward / distance)
    }

    doAttackAnimation(effect?: MonsterAttackEffectKind, playAttackSound = true) {
        if (!this.isActive()) return
        this.idleAnimationFrozen = false
        const spearAttack = this.weaponEquipItem?.type.id === EquipSlotModelsCb.PRIMITIVE_SPEAR.modelId ? this.spearAttackAnim : undefined
        const anim = effect === 'venomSpit' ? this.venomSpitAnim : this.parent.isWeaponRanged() ? this.attackBowAnim
            : spearAttack ?? this.attackAnims[Utils.rollDice(this.attackAnims.length, true)]
        if (anim == null) {
            return
        }
        const duration = this.parent.attackAnimationTime
        const hunterBow = this.type.templateId === MonsterTemplates.KOBOLD_HUNTER.id && anim === this.attackBowAnim
        const speed = hunterBow
            ? (KOBOLD_BOW.release - KOBOLD_BOW.start) / (duration * 0.06)
            : effect || MonsterCodebook.usesKoboldRig(this.type.templateId)
                ? getMonsterAttackAnimationSpeed(anim, duration)
                : 1000 / duration
        this.transitionToAnimation(anim, true, false, speed)
        this.pendingAttackSoundAnim = playAttackSound && this.type.attackSoundType != null ? anim : null
        this.setWeaponTrailEnabled(true)
    }

    updateFootsteps(moving: boolean) {
        if (!this.type.group.footsteps) return
        const volumeRatio = !worldLoading.value && moving && this.isActive() && !this.isDying
            ? AudioUtils.getVolumeRatioByDistance(this.parent.pos, 2) : 0
        if (volumeRatio <= 0) {
            this.stopFootsteps()
            return
        }
        const block = WorldDataManager.getBlockOnPosition(this.parent.pos)
        const type = block?.snowed ? FootStepTypes.SNOW
            : block?.type === WATER_BLOCK_TYPE ? FootStepTypes.WATER : FootStepTypes.DIRT
        const source = AudioManager.footStepSounds.get(type) as (Sound & {loaded?: boolean, defaultVolume?: number}) | undefined
        if (!source?.loaded) {
            this.stopFootsteps()
            return
        }
        let sound = this.footStepSounds.get(type)
        if (!sound) {
            const clone = source.clone()
            if (!clone) return
            sound = clone
            this.footStepSounds.set(type, sound)
        }
        this.stopFootsteps(sound)
        const running = this.parent.runSpeed > 2
        const speedRatio = this.parent.runSpeed / (running ? 3.2 : 2)
        const playbackRate = type === FootStepTypes.SNOW
            ? (running ? FootStepSpeeds.SNOW_RUN : FootStepSpeeds.SNOW_WALK)
            : type === FootStepTypes.WATER
                ? (running ? FootStepSpeeds.WATER_RUN : FootStepSpeeds.WATER_WALK)
                : (running ? FootStepSpeeds.DIRT_RUN : FootStepSpeeds.DIRT_WALK)
        sound.setPlaybackRate(playbackRate * speedRatio)
        sound.setVolume((source.defaultVolume ?? 1) * volumeRatio * speedRatio)
        if (!sound.isPlaying) sound.play()
    }

    private stopFootsteps(except?: Sound) {
        this.footStepSounds.forEach(sound => {
            if (sound !== except && sound.isPlaying) sound.stop()
        })
    }

    doWalk() {
        this.pendingAttackSoundAnim = null
        this.idleAnimationFrozen = false
        this.transitionToAnimation(this.walkAnim!, true, true, this.parent.mobType.walkAnimSpeed)
    }

    doIdle(animate: boolean) {
        this.pendingAttackSoundAnim = null

        if (!animate) {
            this.leaveIdleBody(false)
            if (this.idleAnimationFrozen) return

            this.activeAnims.forEach(anim => anim.stop())
            this.activeAnims.clear()
            this.idleAnim?.start(false, 1, true)
            this.idleAnim?.stop()
            this.idleAnimationFrozen = true
            return
        }

        this.idleAnimationFrozen = false
        if (!this.idleBodyBatch) this.transitionToAnimation(this.idleAnim!, true, true, 1.0)
    }

    private updateIdleBody(model: MonsterIdleModel, idle: MeshAnimation) {
        const current = this.idleBodyBatch
        const next = current?.matches(this.mesh) ? current : model.getBatch(this.mesh)
        if (!next) {
            this.leaveIdleBody()
            return
        }
        if (next !== current) {
            if (current) {
                current.remove(this.mesh)
            } else {
                model.start(idle)
                idle.stop()
                this.activeAnims.delete(idle)
                this.originalLayerMask = this.mesh.layerMask
                // Keep the individual mesh in local shadow lists with the shared pose.
                this.mesh.layerMask = 0
                this.mesh.skeleton = model.skeleton
                ActiveMeshFreezer.setSkeletonActive(this.skeleton, false)
            }
            this.idleBodyBatch = next
        }
        next.use(this.mesh)
    }

    private leaveIdleBody(resumeAnimation = true) {
        if (!this.idleBodyBatch) return
        this.idleBodyBatch.remove(this.mesh)
        this.idleBodyBatch = undefined
        this.mesh.layerMask = this.originalLayerMask
        this.mesh.skeleton = this.skeleton
        if (resumeAnimation && this.idleAnim) {
            const idle = this.idleAnim
            const frame = this.idleModel?.frame ?? idle.fromFrame
            idle.start(false, 1, true)
            idle.actualFrame = Math.max(0, frame - idle.fromFrame)
            idle.animation.goToFrame(frame)
            this.activeAnims.add(idle)
        }
        ActiveMeshFreezer.setSkeletonActive(this.skeleton, true)
    }

    getSharedAttachmentJoint(bone: Bone): Matrix | undefined {
        return this.idleBodyBatch ? this.idleModel?.getJoint(bone) : undefined
    }

    setSelectedVisual(selected: boolean) {
        this.selected = selected
        if (!this.initialized) return
        if (selected) this.leaveIdleBody()

        this.refreshSelectedMaterial()
    }

    private refreshSelectedMaterial() {
        const shouldApplySelectedMaterial = this.selected && Lights.daylightFactor < 1
        if (this.selectedMaterialApplied === shouldApplySelectedMaterial
            && this.mesh.material === this.getBodyMaterial(shouldApplySelectedMaterial)) return

        this.applySelectedMaterial(shouldApplySelectedMaterial)
        this.selectedMaterialApplied = shouldApplySelectedMaterial
    }

    private getBodyMaterial(selected: boolean) {
        if (this.type.id === 1201 && this.parent.woolReadyAt > Date.now()) {
            return selected ? MonsterLoader.selectedShavedSheepMaterial : MonsterLoader.shavedSheepMaterial
        }
        return selected ? this.template.selectedMaterial : this.template.material
    }

    private applySelectedMaterial(selected: boolean) {
        const material = this.getBodyMaterial(selected)
        this.node.getChildMeshes().forEach(mesh => {
            mesh.material = material ?? null
        })
    }

    private async warmMonsterMaterials() {
        try {
            this.applySelectedMaterial(false)
            await Lights.warmActorMaterial(this.mesh)

            if (!this.initialized || this.node.isDisposed()) return
            this.applySelectedMaterial(true)
            await Lights.warmActorMaterial(this.mesh)
        } finally {
            if (this.initialized && !this.node.isDisposed()) {
                const shouldApplySelectedMaterial = this.selected && Lights.daylightFactor < 1
                this.applySelectedMaterial(shouldApplySelectedMaterial)
                this.selectedMaterialApplied = shouldApplySelectedMaterial
            }
        }
    }

    doDie() {
        this.stopFootsteps()
        if (!this.isActive()) return
        this.idleAnimationFrozen = false
        this.pendingAttackSoundAnim = null
        const deathAnimationSpeed = this.type.deathAnimSpeed
        const animation = this.alternateDeadAnim && Math.random() < 0.5 ? this.alternateDeadAnim : this.deadAnim
        this.transitionToAnimation(animation, true, false, deathAnimationSpeed)

        this.isDying = true
        this.disposeWeaponTrail()
        const fadeDelay = 525 * (2.5 / deathAnimationSpeed)
        const fallDuration = MonsterCodebook.usesKoboldRig(this.type.templateId) && animation
            ? (animation.toFrame - animation.fromFrame) / (0.06 * deathAnimationSpeed)
            : 0
        this.fadeOutTimer = Date.now() + Math.max(fadeDelay, fallDuration)

        AudioManager.playDeathRattle(this.parent.mobType.monsterSoundType, this.parent.pos)
    }

    transitionToAnimation(target: MeshAnimation | undefined, fadeIn: boolean = false, loop = false, speed = 1.0) {
        if (!this.isActive() || target == null) return
        if (target !== this.idleAnim) {
            this.leaveIdleBody()
            this.idleSunShadow?.useAnimatedCaster(this.mesh)
        }

        this.activeAnims.forEach(anim => {
            if (anim !== target) {
                anim.fadeOut()
            }
        })

        if (this.activeAnims.has(target)) {
            if (target.weightChange < 0) target.fadeIn()
        } else if (this.mesh) {
            target.start(fadeIn, speed, loop)
            const sharedFrame = target === this.idleAnim ? this.idleModel?.frame : undefined
            if (sharedFrame !== undefined) target.actualFrame = Math.max(0, sharedFrame - target.fromFrame)
            this.activeAnims.add(target)
        }
    }

    addToView() {
        this.viewRequested = true
        if (!this.initialized) {
            if (this.queuedFirstView) return
            this.queuedFirstView = enqueueActorVisualPreparation(this.nameTextNode.getScene(), () => {
                this.queuedFirstView = false
                if (this.viewRequested && !this.parent.killedTime && !this.nameTextNode.isDisposed()) this.showInView()
            })
            if (this.queuedFirstView) return
        }
        this.showInView()
    }

    private showInView() {
        const initializedNow = !this.initialized
        if (initializedNow) {
            this.initializeModel()

            // On drivers exposing KHR_parallel_shader_compile, do not let the
            // first skinned render stall the game. The clone stays hidden until
            // the exact body-material/light variant is ready. It may pop in a
            // little later, which is preferable to a frame hitch.
            if (Lights.supportsParallelShaderCompilation()) {
                this.preparingFirstView = true
                this.node.setEnabled(false)
                this.mesh.setEnabled(false)
                this.equipSet.forEach(item => EquipManager.removeEquippedItem(item))

                void this.warmMonsterMaterials().finally(() => {
                    this.preparingFirstView = false
                    if (this.viewRequested && !this.node.isDisposed()) {
                        const template = MonsterLoader.monsterTemplates.get(this.template.id)
                        if (template?.clonesInact.includes(this.template)) {
                            template.activateClone(this.template)
                        } else {
                            this.node.setEnabled(true)
                            this.mesh.setEnabled(true)
                        }
                        ActiveMeshFreezer.setSkeletonActive(this.skeleton, true)
                        this.equipSet.forEach(item => EquipManager.addEquippedItem(item))
                        this.parent.nameDisplayTime = Date.now() + 3000
                    }
                })
                return
            }
            ActiveMeshFreezer.setSkeletonActive(this.skeleton, true)
            return
        }

        if (this.preparingFirstView) {
            return
        }

        MonsterLoader.monsterTemplates.get(this.template.id)?.activateClone(this.template)
        ActiveMeshFreezer.setSkeletonActive(this.skeleton, true)
        this.equipSet.forEach(item => {
            EquipManager.addEquippedItem(item)
        })

        this.parent.nameDisplayTime = Date.now() + 3000
    }

    removeFromView() {
        this.stopFootsteps()
        this.viewRequested = false
        this.pendingAttackSoundAnim = null
        if (this.initialized) {
            this.leaveIdleBody(false)
            this.idleSunShadow?.useAnimatedCaster(this.mesh)
            ActiveMeshFreezer.setSkeletonActive(this.skeleton, false)
            // The base group is only a source for the actual animation clips.
            // Paused clip animatables otherwise remain in Babylon's per-frame
            // active list after their monster leaves the viewport.
            this.activeAnims.forEach(anim => anim.stop())
            this.activeAnims.clear()
            this.idleAnimationFrozen = false
            this.animation.stop()
            MonsterLoader.monsterTemplates.get(this.template.id)?.deactivateClone(this.template)
        }
        this.equipSet.forEach(item => {
            EquipManager.removeEquippedItem(item)
        })
    }

    removeFromScene() {
        this.footStepSounds.forEach(sound => sound.dispose())
        this.footStepSounds.clear()
        this.viewRequested = false
        this.parent.insideView = false
        this.nameTextNode.dispose()
        this.lhandNode.dispose()
        if (!this.initialized) {
            return
        }

        this.removeFromView()
        this.equipSet.forEach(item => item.disposeWeaponTrail())
        this.equipSet.clear()
        this.weaponEquipItem = null
        this.shieldEquipItem = null
        this.pendingAttackSoundAnim = null
        MonsterLoader.monsterTemplates.get(this.template.id)?.freeClone(this.template)
        this.activeAnims.clear()
        this.initialized = false
    }

    setWeaponTrailEnabled(enabled: boolean) {
        if (enabled && !Settings.isCombatEffectEnabled(this.parent.autoAttackTarget === MyPlayer.myChar)) {
            return
        }
        this.weaponEquipItem?.setWeaponTrailEnabled(enabled)
    }

    disposeWeaponTrail() {
        this.weaponEquipItem?.disposeWeaponTrail()
    }

    getNameTextNodeWorldPosition(): Vector3 {
        return this.nameTextNode.getAbsolutePosition()
    }

    getOwnerId(): number {
        return this.parent.id
    }

    getEquipmentDebugLabel(): string {
        return `${this.type.name} / ${this.template.meshName} / ID ${this.parent.id}`
    }

    getMasterNode(): Mesh | AbstractMesh | undefined {
        return this.node
    }

    isActive(): boolean {
        return this.parent.insideView && this.initialized
    }
}
