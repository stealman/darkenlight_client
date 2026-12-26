import {
    AbstractMesh,
    AnimationGroup, Bone, Matrix,
    Mesh, Quaternion,
    Skeleton, Sound, SubMesh, TransformNode, Vector3,
} from '@babylonjs/core'
import type { Geometry, PBRMaterial } from '@babylonjs/core'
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
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { StepMarksRenderer } from '@/babylon/world/stepMarksRenderer'
import { Settings } from '@/settings/settings'
import { Lights } from '@/babylon/scene/lights'
import { MyPlayer } from '@/data/myPlayer'
import { worldLoading } from '@/gui/worldLoading'
import { getMonsterAttackAnimationSpeed, MonsterAttackEffects, type MonsterAttackEffectKind } from '@/babylon/gfx/monsterAttackEffect'
import type { MonsterIdleSunShadow } from './monsterIdleSunShadow'
import type { MonsterIdleBodyBatch, MonsterIdleModel } from './monsterIdleModel'
import type { MonsterFall } from './codebook/monsterBonesAnims'
import { bodyContacts, type BodyContact } from './monsterGroundBlend'

export const MONSTER_CORPSE_MS = 4000

const FAR_LOD_DISTANCE_SQUARED = 26 ** 2
const NEAR_LOD_DISTANCE_SQUARED = 24 ** 2
const POSITION_BLEND_RATE = 15
const MAX_CORRECTION_SPEED_MULTIPLIER = 1.25
const MIN_CORRECTION_SPEED = 1.5
const CATCH_UP_START_DISTANCE = 0.18
const CATCH_UP_END_DISTANCE = 0.025

export class MonsterModel implements EquipBearer {
    private footStepSounds = new Map<string, Sound>()
    parent: Monster
    type: MonsterType
    initialized: boolean = false
    viewRequested: boolean = false
    preparingFirstView?: Promise<void>
    private queuedFirstView = false
    private idleSunShadow?: MonsterIdleSunShadow
    private shornIdleSunShadow?: MonsterIdleSunShadow
    private idleModel?: MonsterIdleModel
    private idleBodyBatch?: MonsterIdleBodyBatch
    private hasAggro = false
    private originalLayerMask = 0
    private catchingUpMovement = false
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
    combatIdleAnim?: MeshAnimation
    walkAnim: MeshAnimation | undefined
    runAnim?: MeshAnimation
    private runAnimSpeed?: number
    attackAnims: MeshAnimation[] = []
    spearAttackAnims: MeshAnimation[] = []
    attackBowAnim: MeshAnimation | undefined
    venomSpitAnim: MeshAnimation | undefined
    deadAnim: MonsterFall | undefined
    alternateDeadAnim: MonsterFall | undefined
    activeAnims: Set<MeshAnimation>
    pendingAttackSoundAnim: MeshAnimation | null = null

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
    private pendingImpact?: MonsterFall
    private contact?: BodyContact
    private sinkAt = 0
    private fallOriginY = 0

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
        this.shornIdleSunShadow = this.template.shornAppearance ? MonsterLoader.shornIdleSunShadow : undefined
        this.idleModel = MonsterLoader.idleModels.get(this.template.id)
        this.template.monster = this.parent
        this.node = this.template.node
        this.mesh = this.template.mesh
        this.skeleton = this.template.skeleton
        this.animation = this.template.animation

        MonsterCodebook.initializeEquipAndAnimations(this)
        const run = this.template.runClip
        if (run) {
            this.runAnim = this.template.getAnimationClip('Run', run.from, run.to)
            this.runAnimSpeed = run.speed
        }

        this.nameTextNode.parent = this.node
        this.nameTextNode.position.y = this.parent.getModelHeight() / this.template.scale.y
        this.initialized = true
        this.updateDistanceLod(true)

        this.snapToPosition()
        this.parent.nameDisplayTime = Date.now() + 3000
    }

    updateDistanceLod(initial = false) {
        if (!this.initialized || this.preparingFirstView) return
        const appearance = this.template.shornAppearance
        const wantsShorn = !!appearance && this.parent.woolReadyAt > Date.now()
        const lod = wantsShorn ? appearance.lod : this.template.distanceLod ?? appearance?.woollyLod
        const camera = Renderer.camera
        if (!lod) return
        if (initial) camera?.getViewMatrix()
        const threshold = !initial && this.mesh.geometry === lod.far ? NEAR_LOD_DISTANCE_SQUARED : FAR_LOD_DISTANCE_SQUARED
        const useFar = camera != null && Vector3.DistanceSquared(this.parent.pos, camera.globalPosition) >= threshold
        if (!initial && appearance && wantsShorn !== this.hasShornGeometry) {
            const source = wantsShorn ? appearance : this.template
            const selected = this.selected && Lights.daylightFactor < 1
            const material = selected ? source.selectedMaterial : source.material
            // Hold the current pose and appearance while Babylon prepares the next draw.
            if (material && !this.isAppearanceReady(useFar ? lod.far : lod.near, material)) return
        }
        if (this.template.applyDistanceLod(useFar, lod)) ActiveMeshFreezer.invalidate()
        if (appearance) this.refreshSelectedMaterial()
    }

    private isAppearanceReady(geometry: Geometry, material: PBRMaterial): boolean {
        if (this.idleBodyBatch) return !!this.idleModel?.getBatch(this.mesh, geometry, material)

        const mesh = this.mesh
        // Check the shader against the current actor lights without replacing the live submesh's effect.
        const probe = new SubMesh(0, 0, mesh.getTotalVertices(), 0, mesh.getTotalIndices(), mesh, mesh, false, false)
        const ready = material.isReadyForSubMesh(mesh, probe, false)
        probe.resetDrawCache()
        return ready
    }

    getRhandBone(weaponId: number) {
        if (this.bowRhandBone && EquipSlotModelsCb.getById(weaponId)?.weaponType === WeaponTypes.BOW) {
            return this.bowRhandBone
        }
        return this.rhandBone
    }

    assignRhand(type: number, matIndex: number, scale = Vector3.One(), rotation: Vector3 | null, position: Vector3 | null) {
        this.weaponEquipItem = new EquipItem(EquipManager.itemTypes.get(type)!, matIndex, this, this.getRhandBone(type), scale, rotation, position,
            this.type.weapon?.trail)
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

    onFrame(timeRate: number, walking?: boolean): boolean {
        if (!this.isActive()) return false

        if (this.selected) this.refreshSelectedMaterial()
        const catchingUp = this.resolveMovement(timeRate, walking)
        if (walking || catchingUp) this.doWalk()
        else if (walking === false) this.doIdle()
        this.worldMatrix = this.mesh.getWorldMatrix()
        this.worldMatrix.decompose(undefined, this.rotationQuaternion, undefined)

        // Shared bone attachments are sampled during EquipManager's render upload.
        if (!this.idleBodyBatch) this.equipSet.forEach(item => {
            if (!item.attachmentWorldMatrix) item.onFrame()
        })
        return catchingUp
    }

    onAnimFrame() {
        if (!this.isActive()) return

        // The individual pose blends into the same sample the shared rig will use on this frame.
        if (this.idleAnim?.running && this.idleAnim.weightChange >= 0 && !this.hasAggro && !this.selected) {
            this.idleModel?.synchronize(this.idleAnim)
        }
        if (this.activeAnims.size > 0) {
            this.activeAnims.forEach(anim => {
                const attacking = !anim.loop && anim.weightChange >= 0 && !this.isDying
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
                // Blend out of recovery before the attack returns to its relaxed pose.
                // A bow clip can finish well before the simulation unlocks movement.
                if (attacking && this.hasAggro && this.combatIdleAnim
                    && (!anim.running || anim.actualFrame >= (anim.toFrame - anim.fromFrame) * 0.83)) {
                    this.doIdle()
                }
            })
        }

        if (this.mesh.isEnabled() && !this.isDying) {
            const settledIdle = this.idleBodyBatch !== undefined
                || (this.activeAnims.size === 1 && this.idleAnim?.running === true && this.idleAnim.weight === 1)
            const sharedIdle = settledIdle && !this.hasAggro ? this.idleAnim : undefined
            if (sharedIdle) {
                if (this.hasShornGeometry) {
                    this.idleSunShadow?.useAnimatedCaster(this.mesh)
                    this.shornIdleSunShadow?.useIdleCaster(this.mesh, sharedIdle)
                } else {
                    this.shornIdleSunShadow?.useAnimatedCaster(this.mesh)
                    this.idleSunShadow?.useIdleCaster(this.mesh, sharedIdle)
                }
            }
            if (sharedIdle && this.idleModel && !this.selected) {
                this.updateIdleBody(this.idleModel, sharedIdle)
            } else {
                this.leaveIdleBody()
            }
        }

        const fall = this.pendingImpact
        if (fall && (!fall.running || fall.fromFrame + fall.actualFrame >= fall.impactFrame)) {
            this.pendingImpact = undefined
            // Some rigs fall a whole tile away from their standing position.
            const bone = this.skeleton.bones.find(b => b.name === fall.impactBone)
            this.skeleton.prepare()
            const {x, z} = bone?.getAbsolutePosition(this.mesh) ?? this.node.position
            const surface = StepMarksRenderer.addBodyImpact(x, this.fallOriginY, z, this.type.boxHeight)
            if (surface) {
                this.contact = {...surface, depth: 0}
                bodyContacts.set(this.mesh, this.contact)
            }
        }
    }

    private updateSink() {
        if (this.deadAnim?.running || this.alternateDeadAnim?.running) return
        const now = Date.now()
        if (!this.sinkAt) this.sinkAt = now + 120
        if (now <= this.sinkAt) return
        // Ease in after the last pose and bury even tall folded limbs before the clone is released.
        const duration = Math.max(1, this.parent.killedTime + MONSTER_CORPSE_MS - this.sinkAt)
        const t = Math.min(1, (now - this.sinkAt) / duration)
        const depth = 0.9 * t * t
        this.node.position.y = this.fallOriginY - depth
        if (this.contact) this.contact.depth = depth
    }

    private resolveMovement(timeRate: number, walking?: boolean): boolean {
        let catchingUp = false
        if (this.isDying) {
            this.updateSink()
        } else {
            const dx = this.parent.pos.x - this.node.position.x
            const dz = this.parent.pos.z - this.node.position.z
            const positionBlend = -Math.expm1(-POSITION_BLEND_RATE * timeRate)
            let lookAngle = this.parent.lookAngle

            const distanceSquared = dx * dx + dz * dz
            if (distanceSquared > 0) {
                const distance = Math.sqrt(distanceSquared)
                const maxSpeed = Math.max(MIN_CORRECTION_SPEED, this.parent.moveSpeed * MAX_CORRECTION_SPEED_MULTIPLIER)
                // A route correction can move the simulation position by more than one visible step.
                const step = Math.min(positionBlend, maxSpeed * timeRate / distance)
                this.node.position.x += dx * step
                this.node.position.z += dz * step

                const threshold = this.catchingUpMovement ? CATCH_UP_END_DISTANCE : CATCH_UP_START_DISTANCE
                if (walking === false && this.walkAnim && distance > threshold) {
                    catchingUp = true
                    lookAngle = Math.atan2(-dz, dx) - Math.PI / 4
                }
            }

            this.parent.pos.y += (this.parent.logicYpos - this.parent.pos.y) * positionBlend
            this.updateModelGroundHeight()
            this.resolveModelRotation(timeRate, lookAngle)
        }
        this.catchingUpMovement = catchingUp

        // Actualize the world matrix immediately for equpped items to move with the model correctly
        this.mesh.computeWorldMatrix(true)
        return catchingUp
    }

    snapToPosition() {
        this.node.position.copyFrom(this.parent.pos)
        this.updateModelGroundHeight()
    }

    private updateModelGroundHeight() {
        const { position } = this.node
        const sinkingInSnow = WorldRenderer.getSnowSurfaceHeight(Math.round(position.x), Math.round(position.z)) !== undefined
        position.y = this.parent.pos.y - (sinkingInSnow ? 0.1 : 0)
    }

    /**
     * Approximate model rotation to the move angle
     */
    resolveModelRotation(timeRate: number, lookAngle: number | null) {
        if (lookAngle == null) {
            return
        }

        const myAngle = this.node.rotation.y - this.modelYAngleOffset

        let angleDifference = lookAngle - myAngle;
        const rotationSpeed = this.parent.rotationSpeed * timeRate;
        if (angleDifference > Math.PI) {
            angleDifference -= 2 * Math.PI;
        } else if (angleDifference < -Math.PI) {
            angleDifference += 2 * Math.PI;
        }

        if (Math.abs(angleDifference) < rotationSpeed) {
            this.node.rotation.y = lookAngle + this.modelYAngleOffset;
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
            target.subtractToRef(origin, direction).normalize()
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
        if (kind === 'frostBite') target.subtractToRef(origin, direction).normalize()
    }

    doAttackAnimation(effect?: MonsterAttackEffectKind, playAttackSound = true) {
        if (!this.isActive()) return
        const meleeAnims = this.spearAttackAnims.length > 0 && this.weaponEquipItem?.type.id === EquipSlotModelsCb.PRIMITIVE_SPEAR.modelId
            ? this.spearAttackAnims : this.attackAnims
        const anim = effect === 'venomSpit' ? this.venomSpitAnim : this.parent.isWeaponRanged() ? this.attackBowAnim
            : meleeAnims[Utils.rollDice(meleeAnims.length, true)]
        if (anim == null) {
            return
        }
        const duration = this.parent.attackAnimationTime
        const hunterBow = this.type.templateId === MonsterTemplates.KOBOLD_HUNTER.id && anim === this.attackBowAnim
        const speed = getMonsterAttackAnimationSpeed(anim, duration, hunterBow ? KOBOLD_BOW.release : anim.toFrame)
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
        const running = this.runAnim ? this.parent.isRunning : this.parent.moveSpeed > 2
        const speedRatio = this.parent.moveSpeed / (running ? 3.2 : 2)
        const playbackRate = type === FootStepTypes.SNOW
            ? (running ? FootStepSpeeds.SNOW_RUN : FootStepSpeeds.SNOW_WALK)
            : type === FootStepTypes.WATER
                ? (running ? FootStepSpeeds.WATER_RUN : FootStepSpeeds.WATER_WALK)
                : (running ? FootStepSpeeds.DIRT_RUN : FootStepSpeeds.DIRT_WALK)
        AudioManager.updateFootstepSound(sound, playbackRate * speedRatio, (source.defaultVolume ?? 1) * volumeRatio * speedRatio)
    }

    private stopFootsteps(except?: Sound) {
        this.footStepSounds.forEach(sound => {
            if (sound !== except && sound.isPlaying) sound.stop()
        })
    }

    getMovementAnimationSpeed(clip: MeshAnimation | undefined): number {
        if (!clip) return 1
        if (clip === this.runAnim) return this.runAnimSpeed ?? this.type.walkAnimSpeed
        return clip === this.walkAnim ? this.type.walkAnimSpeed : 1
    }

    doWalk() {
        this.pendingAttackSoundAnim = null
        const gait = this.parent.isRunning && this.runAnim ? this.runAnim : this.walkAnim
        this.transitionToAnimation(gait, true, true, this.getMovementAnimationSpeed(gait))
    }

    doIdle() {
        this.pendingAttackSoundAnim = null
        const idle = this.hasAggro && this.combatIdleAnim ? this.combatIdleAnim : this.idleAnim
        if (!this.idleBodyBatch) this.transitionToAnimation(idle, true, true)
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
        const batch = this.idleBodyBatch
        if (!batch) return
        batch.remove(this.mesh)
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

    private useAnimatedSunCaster() {
        this.idleSunShadow?.useAnimatedCaster(this.mesh)
        this.shornIdleSunShadow?.useAnimatedCaster(this.mesh)
    }

    getSharedAttachmentJoint(bone: Bone): Matrix | undefined {
        return this.idleBodyBatch ? this.idleModel?.getJoint(bone) : undefined
    }

    getSharedAttachmentBoneMatrix(bone: Bone): Matrix | undefined {
        return this.idleBodyBatch ? this.idleModel?.getBoneMatrix(bone) : undefined
    }

    setHasAggro(hasAggro: boolean) {
        if (this.hasAggro === hasAggro) return
        this.hasAggro = hasAggro
        if (!this.initialized || this.isDying) return
        if (hasAggro) {
            this.leaveIdleBody()
            this.useAnimatedSunCaster()
        }
        // Change a settled stance immediately, but let movement and attacks finish.
        const previousIdle = hasAggro ? this.idleAnim : this.combatIdleAnim
        if (this.combatIdleAnim && previousIdle?.running && previousIdle.weightChange >= 0) this.doIdle()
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

    private get hasShornGeometry() {
        const lod = this.template.shornAppearance?.lod
        return !!lod && (this.mesh.geometry === lod.near || this.mesh.geometry === lod.far)
    }

    private getBodyMaterial(selected: boolean) {
        const appearance = this.hasShornGeometry ? this.template.shornAppearance! : this.template
        return selected ? appearance.selectedMaterial : appearance.material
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
        this.pendingAttackSoundAnim = null
        const deathAnimationSpeed = this.type.deathAnimSpeed
        const animation = this.alternateDeadAnim && Math.random() < 0.5 ? this.alternateDeadAnim : this.deadAnim
        this.transitionToAnimation(animation, true, false, deathAnimationSpeed)

        this.isDying = true
        this.disposeWeaponTrail()
        this.fallOriginY = this.node.position.y
        this.pendingImpact = animation

        AudioManager.playDeathRattle(this.parent.mobType.monsterSoundType, this.parent.pos)
    }

    transitionToAnimation(target: MeshAnimation | undefined, fadeIn: boolean = false, loop = false, speed = 1.0) {
        if (!this.isActive() || target == null) return
        if (target !== this.idleAnim) {
            this.leaveIdleBody()
            this.useAnimatedSunCaster()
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
                this.node.setEnabled(false)
                this.mesh.setEnabled(false)
                this.equipSet.forEach(item => EquipManager.removeEquippedItem(item))

                this.preparingFirstView = this.warmMonsterMaterials().finally(() => {
                    this.preparingFirstView = undefined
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
        this.catchingUpMovement = false
        if (this.initialized) {
            this.leaveIdleBody(false)
            this.useAnimatedSunCaster()
            ActiveMeshFreezer.setSkeletonActive(this.skeleton, false)
            // The base group is only a source for the actual animation clips.
            // Paused clip animatables otherwise remain in Babylon's per-frame
            // active list after their monster leaves the viewport.
            this.activeAnims.forEach(anim => anim.stop())
            this.activeAnims.clear()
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
        if (this.contact) bodyContacts.delete(this.mesh)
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
