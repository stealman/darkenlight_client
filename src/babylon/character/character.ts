import { STEEL_PICKAXE, STEEL_GREAT_AXE } from '@game/character/items/codebook/weaponsCodebook'
import type { WeaponEffect } from '@/data/items/weaponEffect'
import type { StoryActorPose } from '@game/game/storyManager'
import { initializeEquip, changeEquipSet, initializeInventory } from './characterEquipment'
import { startAutoAttack, finishAutoAttack, breakAutoAttack, startGathering, finishGathering, startCrafting, finishCrafting } from './characterActionEffects'
import { Attackable } from '@/GameManager'
import { TransformNode, Vector3 } from '@babylonjs/core'
import { AudioManager, FootStepTypes } from '@/babylon/audio/audioManager'
import { BodySoundTypes, MonsterSoundTypes, WeaponSoundTypes } from '@/babylon/audio/combatSoundTypes'
import { WorldDataManager } from '@/data/worldDataManager'
import { StepMarksRenderer } from '@/babylon/world/stepMarksRenderer'
import { ViewportManager } from '@/utils/viewport'
import { CharacterModel } from '@/babylon/character/characterModel'
import { Utils, type SlideDirection, type CornerStep } from '@/utils/utils'
import { Connector } from '@/network/connector'
import { MyCharMoveMsg, PushThroughRequest } from '@/network/messages'
import { MyPlayer } from '@/data/myPlayer'
import { EquipItemSlots, Item, WeaponCategories, WeaponTypes } from '@/data/items/item'
import { Arrow, ArrowsManager } from '@/babylon/world/arrowsManager'
import {
    AttackableBasicTO,
    AutoAttackMessage,
    AutoAttackResult,
    AutoAttackResultMessage,
    CharacterCampingMessage,
    CharacterAppearanceData,
    CharacterCraftingMessage,
    CharacterCraftingResultMessage,
    CharacterGatheringMessage,
    CharacterGatheringResultMessage,
    CharacterRestingMessage,
    HealingMessage,
    HealingResultMessage,
    PushThroughMessage,
    SkillCapsTO,
    SkillSetTO,
} from '@/network/messageIfs'
import { EffectTarget } from '@/babylon/gfx/characterEffect'
import { GfxManager } from '@/babylon/gfx/gfxManager'
import { PotionConsumeEffect } from '@/babylon/gfx/potionConsumeEffect'
import { BandageEffect } from '@/babylon/gfx/bandageEffect'
import { MagicArrowEffect } from '@/babylon/gfx/magicArrowEffect'
import { MagicArrow } from '@game/game/spells/magicArrow'
import { BurningFlamesCharge } from '@/babylon/gfx/burningFlamesCharge'
import { HealingSpellEffect } from '@/babylon/gfx/healingSpellEffect'
import { WATER_BLOCK_TYPE } from '@/babylon/world/terrainManager'
import { CharacterActions, CharacterTimedAction } from '@/data/actions/characterActions'
import { PubliclyVisibleAffect } from '@/data/affects'
import { GameClass, GameClasses } from '@/data/gameClass'
import type {MonsterKnowledgeTO} from '@/network/messageIfs'
import { Settings } from '@/settings/settings'
import { resolveCharacterHairAppearance, resolveCharacterHeadTypeId, resolveCharacterGender } from './characterAppearance'
import type { Outfit } from './characterOutfit'
import { MovementPath, type PointInteraction } from './movementPath'

// Monster positions round to tenths and player stops to hundredths on each axis.
// The combined distance error can reach sqrt(2) * (0.05 + 0.005).
const COMBAT_APPROACH_MARGIN = 0.08

class Character implements Attackable, EffectTarget {
    model: CharacterModel | null = null
    insideView: boolean = true

    id: number = 1
    hp: number = 100
    maxHp: number = 100
    hpPercent: number = 100
    dead: boolean = false
    mp: number = 100
    maxMp: number = 100
    st: number = 100
    maxSt: number = 100
    regen?: AttackableBasicTO['regen']
    stPercent: number = 100

    name: string = "Player"
    gender: 'M' | 'F' = 'M'
    headTypeId: number = 1
    hairTypeId: number = 1
    hairColorId: number = 1
    clothing?: CharacterAppearanceData['clothing']
    nameDisplayTime: number = 0
    gameClass: GameClass = GameClasses.FIGHTER
    className: string = GameClasses.FIGHTER.key
    readonly godmode: boolean
    isBot: boolean = false

    boxSize: number = 0.8
    walkSpeed: number = 1
    runSpeed: number = 1
    yMoveSpeed: number = 15 // Only for client purposes (jumping, falling)

    pos: Vector3
    logicYpos: number = 0

    private movementType: string = 'N' // N - None, W - Walk, R - Run
    private actualSpeed: number = 0
    private moveAngle: number | null = null
    private lastMovementDirectionAngle = NaN
    private movementDirectionX = 0
    private movementDirectionZ = 0
    // Keep the held input in moveAngle while the model and simulation use the resolved heading.
    private slide?: {direction: SlideDirection | null, retryAt: number, corner?: CornerStep}
    storyPose?: StoryActorPose
    partyInviteBlocked = false
    private lookAngle: number | null = null
    private movementPath: MovementPath | null = null
    private serverMoveTargets: Vector3[] = []
    private serverMoveLookAhead: Vector3 | null = null
    private serverMoveStopAtEnd: boolean = false
    private pushThroughContact: {type: string, id: number, angle: number, since: number, lastRequest: number} | null = null
    private pushThroughVisualEnd: number = 0
    private pushThroughCooldownEnd: number = 0

    equipSet: Map<string, Item> = new Map<string, Item>()
    handTool?: {modelId: number, materialId: number}
    skillSet: SkillSetTO = {}
    skillCaps: SkillCapsTO = {}
    monsterKnowledge: MonsterKnowledgeTO[] = []

    attackAnimationTime: number = 1000 // Updated before each attack from server
    gatheringDuration = 0
    gatheringTool?: 'M' | 'L'

    weaponSoundType: string = WeaponSoundTypes.SWORD
    bodySoundType: string = BodySoundTypes.HARD
    parrySoundType: string = WeaponSoundTypes.SWORD

    lastStepMarkTime: number = 0
    stepMarkSide: 'L' | 'R' = 'R'

    attackEffect?: WeaponEffect
    autoAttackMessage: AutoAttackMessage | null = null
    autoAttackTarget: Attackable | null = null
    autoAttackStart: number = 0
    autoAttackEnd: number = 0
    autoAttackCooldownStart: number = 0
    autoAttackCooldownEnd: number = 0
    arrowCreateTime: number = 0
    arrowShotTime: number = 0
    arrow: Arrow | null = null
    lastCombatActivityTime: number = 0

    healingActive: boolean = false
    healingStartTime: number = 0
    healingEndTime: number = 0

    activeTimedAction: CharacterTimedAction | null = null
    private magicArrowEffect: MagicArrowEffect | null = null
    private burningFlamesCharge: BurningFlamesCharge | null = null
    private healingSpellCharge: HealingSpellEffect | null = null
    private stopSpellCastingSound?: () => void
    private stopCraftingSound?: () => void
    private spellCastDuration: number = MagicArrow.castDuration
    publiclyVisibleAffects: Map<number, PubliclyVisibleAffect> = new Map<number, PubliclyVisibleAffect>()

    constructor(data: CharacterAppearanceData & Record<string, any>, myChar: boolean = false, previewPosition?: Vector3) {
        this.id = data.id
        this.dead = data.dead === true || (myChar && data.hp <= 0)
        if (data.hpp != null) {
            this.hpPercent = data.hpp
        }
        if (myChar) {
            this.hp = data.hp
            this.mp = data.mp
            this.st = data.st
            this.regen = data.regen
            this.maxHp = data.mhp
            this.hpPercent = (this.hp / this.maxHp) * 100
            this.maxMp = data.mmp
            this.maxSt = data.mst
            this.stPercent = (this.st / this.maxSt) * 100

            this.walkSpeed = data.spd1
            this.runSpeed = data.spd2
        }

        this.pos = previewPosition?.clone() ?? new Vector3(data.x, 0, data.z)
        this.name = data.name
        this.gender = resolveCharacterGender(data.gender)
        this.headTypeId = resolveCharacterHeadTypeId(data.headTypeId)
        Object.assign(this, resolveCharacterHairAppearance(data))
        this.clothing = data.clothing
        this.isBot = data.bot === true
        this.godmode = myChar && data.godmode === true
        this.storyPose = data.storyPose
        this.partyInviteBlocked = data.partyInviteBlocked === true
        const gameClassKey = data.gameClass?.key ?? data.cls
        this.gameClass = GameClasses.getByKey(gameClassKey) || GameClasses.FIGHTER
        this.className = this.gameClass.key
        this.boxSize = data.bsz
        this.pos.y = previewPosition?.y ?? Utils.calculateCharacterYPos(this.pos.x, this.pos.z, this.getBoxSize())
        this.logicYpos = this.pos.y

        if (myChar && data.skillSet) {
            this.skillSet = data.skillSet
            this.skillCaps = data.skillCaps || {}
        }
        if (myChar) this.monsterKnowledge = data.monsterKnowledge || []

        this.initializeEquip(data.equipSet)
    }

    async createModel(init: boolean) {
        this.model = await CharacterModel.create(this, init)
    }

    get rendersHelmet(): boolean {
        return false
    }

    get outfit(): Outfit {
        return 'equipment'
    }

    async changeCharacterAppearance(data: CharacterAppearanceData) {
        const gender = resolveCharacterGender(data.gender)
        const hair = resolveCharacterHairAppearance(data)
        const hairChanged = this.hairTypeId !== hair.hairTypeId || this.hairColorId !== hair.hairColorId
        Object.assign(this, hair)
        if (this.gender !== gender) {
            this.gender = gender
            const initialize = this.model?.initialized || this.insideView
            this.model?.removeFromScene()
            const model = await CharacterModel.create(this, false)
            if (this.gender !== gender) { model.removeFromScene(); return }
            this.model = model
            if (initialize) {
                await model.initAsync()
                if (!this.insideView) model.removeFromView()
            }
        } else if (hairChanged) {
            this.model?.refreshHairAppearance()
        }
    }

    initializeEquip(equip: any) {
        return initializeEquip.call(this, equip)
    }

    changeEquipSet(equipSet: any) {
        return changeEquipSet.call(this, equipSet)
    }

    initializeInventory(items: any[]) {
        return initializeInventory.call(this, items)
    }

    onFrame(timeRate: number, actualTime: number, myChar: boolean) {
        if (this.dead) {
            this.model?.onFrame(timeRate)
            return
        }
        this.resolveTimedAction(actualTime)

        if (this.gatheringDuration && this.getMoveAngle() == null) {
            this.model?.playGatheringAnimation(this.gatheringDuration)
            this.model?.onFrame(timeRate)
            return
        }

        // Auto attack in progress
        if (this.autoAttackEnd > actualTime) {
            this.resolveStepMark(actualTime, true)
            this.model?.onFrame(timeRate)

            if (this.arrowCreateTime > 0 && Date.now() >= this.arrowCreateTime && this.autoAttackTarget && (this.insideView || this.autoAttackTarget!.insideView)) {
                const attack = this.autoAttackMessage
                const effect = this.attackEffect && Settings.isCombatEffectEnabled(myChar || this.autoAttackTarget === MyPlayer.myChar, true)
                    ? this.attackEffect : undefined
                const impactTime = effect && attack ? this.autoAttackStart + attack.dur : undefined
                this.arrow = ArrowsManager.addArrow(this, this.autoAttackTarget, this.arrowShotTime,
                    attack?.ef, attack?.prs === true, impactTime, effect)
                if (this.model && this.model.initialized && this.insideView) {
                    this.arrow.assignHandNode(this.model.lhandNode)
                } else {
                    this.arrow.assignHandNode(this.model!.node, 0.25)
                }

                this.arrowCreateTime = 0
            }
            return
        }

        // Attack visuals must have a local end even if the result message is
        // delayed or no longer visible to this client. Guards share this
        // character renderer, so otherwise their weapon trail can survive the
        // final swing and follow them during patrol movement.
        if (this.autoAttackEnd > 0) {
            this.autoAttackEnd = 0
            this.model?.setWeaponTrailEnabled(false)
        }

        if (this.arrowShotTime > 0 && Date.now() >= this.arrowShotTime) {
            if (this == MyPlayer.myChar || this.insideView) {
                AudioManager.playWeaponSwing(this.weaponSoundType, this.pos, this.autoAttackMessage?.prs === true)
            }
            this.arrowShotTime = 0
        }

        const movementPath = myChar ? this.movementPath : null
        let approachRemaining = Infinity
        let approachX = 0
        let approachZ = 0
        if (movementPath) {
            if (movementPath.inRange(this.pos)) {
                this.finishPath(movementPath)
            } else if ((movementPath.target && movementPath.target !== MyPlayer.actionTarget) || !movementPath.update(this.pos)) {
                this.cancelPath()
            } else {
                const waypoint = movementPath.waypoint
                const destination = waypoint ?? movementPath.destination
                const dx = destination.x - this.pos.x
                const dz = destination.z - this.pos.z
                const distance = Math.hypot(dx, dz)
                const angle = Math.atan2(-dz, dx)
                if (Math.abs(angle - this.getMoveAngle()!) >= 0.1) this.startMove(this.movementType, angle - Math.PI / 4)
                approachX = dx / distance
                approachZ = dz / distance
                approachRemaining = waypoint ? distance : distance - movementPath.stopDistance
            }
        }

        if (this.moveAngle != null) {
            const serverMoveTarget = !myChar ? this.serverMoveTargets[0] : null
            const waitingForServerMoveTarget = !myChar && !serverMoveTarget
                && this.serverMoveLookAhead !== null && !this.serverMoveStopAtEnd
            if (serverMoveTarget) {
                this.setMoveAngle(Math.atan2(-(serverMoveTarget.z - this.pos.z), serverMoveTarget.x - this.pos.x))
            } else if (waitingForServerMoveTarget) {
                this.setMoveAngle(Math.atan2(
                    -(this.serverMoveLookAhead!.z - this.pos.z),
                    this.serverMoveLookAhead!.x - this.pos.x,
                ))
            }
            if (!myChar || movementPath) this.setLookAngle(this.moveAngle - (myChar ? Math.PI / 4 : Math.PI / 2))
            // Keep server-driven characters slightly behind the authoritative simulation.
            // If more than two waypoints accumulate, catch up gently instead of building
            // an ever-growing delay on long routes.
            const serverMoveSpeedFactor = serverMoveTarget
                ? (this.serverMoveTargets.length > 2 ? 1.02 : 0.98)
                : 1
            const speed = this.getActualSpeed() * serverMoveSpeedFactor
            const angle = Utils.roundToTwoDecimals(this.moveAngle - (myChar ? 0 : Math.PI / 4))
            if (angle !== this.lastMovementDirectionAngle) {
                this.lastMovementDirectionAngle = angle
                this.movementDirectionX = Math.cos(angle)
                this.movementDirectionZ = Math.sin(angle)
            }
            const tgtPos = new Vector3(
                this.pos.x + this.movementDirectionX * speed * timeRate, 0, this.pos.z - this.movementDirectionZ * speed * timeRate,
            )
            if (waitingForServerMoveTarget) {
                tgtPos.x = this.pos.x
                tgtPos.z = this.pos.z
            }
            const reachedServerMoveTarget = serverMoveTarget != null && Math.hypot(
                this.pos.x - serverMoveTarget.x,
                this.pos.z - serverMoveTarget.z,
            ) <= speed * timeRate
            if (reachedServerMoveTarget) {
                tgtPos.x = serverMoveTarget.x
                tgtPos.z = serverMoveTarget.z
            }
            const reachedApproachPoint = approachRemaining <= speed * timeRate
            if (movementPath) {
                const distance = Math.min(approachRemaining, speed * timeRate)
                tgtPos.x = this.pos.x + approachX * distance
                tgtPos.z = this.pos.z + approachZ * distance
            }

            // ONLY FOR MY CHAR
            const movementOrigin = myChar ? new Vector3(this.pos.x, 0, this.pos.z) : null
            const previousDirection = this.slide?.direction
            const turning = movementOrigin && this.slide?.corner
                && this.takeCornerStep(this.slide.corner, movementOrigin, tgtPos, speed * timeRate)
            const movementCollision = myChar && movementOrigin && !turning
                ? Utils.isMovementCollision(this.getBoxSize(), movementOrigin, tgtPos,
                    !this.isBot && !Settings.isDetalLevelLow() ? actualTime : undefined)
                : null
            if (myChar && movementCollision) {
                if (movementPath) {
                    if (!movementPath.plan(this.pos, tgtPos)) this.cancelPath()
                    this.model?.onFrame(timeRate)
                    return
                }
                const blockingEntity = Utils.getMovementBlockingEntity(this.getBoxSize(), movementOrigin!, tgtPos)
                let chargingPushThrough = false
                if (blockingEntity) {
                    chargingPushThrough = this.updatePushThroughContact(blockingEntity, angle, actualTime)
                } else {
                    this.pushThroughContact = null
                }
                if (chargingPushThrough) {
                    this.slide = undefined
                    tgtPos.x = this.pos.x
                    tgtPos.z = this.pos.z
                } else {
                    this.slideAlongObstacle(movementOrigin!, tgtPos, speed * timeRate, actualTime, !blockingEntity)
                }
            } else if (myChar && !turning) {
                this.pushThroughContact = null
                if (!previousDirection || !this.continueSlide(movementOrigin!, tgtPos, speed * timeRate, actualTime)) {
                    this.slide = undefined
                }
            }
            if (myChar && !movementPath) this.faceManualMovement(timeRate)
            if (previousDirection !== this.slide?.direction) Connector.sendMoveMessage(new MyCharMoveMsg())

            // ONLY FOR MY CHAR - Check world boundaries
            if (myChar && (tgtPos.x < 1 || tgtPos.z < 1 || tgtPos.x > WorldDataManager.worldDataMap.get(MyPlayer.worldId)!.worldSize - 2 || tgtPos.z > WorldDataManager.worldDataMap.get(MyPlayer.worldId)!.worldSize - 2)) {
                if (movementPath) {
                    this.cancelPath()
                } else {
                    this.stopMove()
                }
            } else {
                this.pos.x = tgtPos.x
                this.pos.z = tgtPos.z
                this.logicYpos = Utils.calculateCharacterYPos(this.pos.x, this.pos.z, this.getBoxSize())
            }

            if (reachedServerMoveTarget) {
                this.serverMoveTargets.shift()
                const nextTarget = this.serverMoveTargets[0]
                if (nextTarget) {
                    this.setMoveAngle(Math.atan2(-(nextTarget.z - this.pos.z), nextTarget.x - this.pos.x))
                } else if (this.serverMoveStopAtEnd) {
                    this.stopMovementLocally()
                } else if (this.serverMoveLookAhead) {
                    this.setMoveAngle(Math.atan2(
                        -(this.serverMoveLookAhead.z - this.pos.z),
                        this.serverMoveLookAhead.x - this.pos.x,
                    ))
                } else {
                    this.setMoveAngle(null)
                }
            }

            if (reachedApproachPoint && movementPath && !movementPath.advance()) {
                this.finishPath(movementPath)
            }

            if (this.slide?.direction === null) {
                this.model?.stopAnimation()
            } else {
                if (this.movementType === 'R') { this.model?.startRunAnimation(this.getActualSpeed() / 3.2) }
                if (this.movementType === 'W') { this.model?.startWalkAnimation(this.getActualSpeed() / 2) }
                this.resolveStepMark(actualTime, false)
            }
        } else {
            if (myChar) {
                this.pushThroughContact = null
            }
            if (this.activeTimedAction?.isSpellCast) {
                this.model?.updateSpellStance(actualTime - this.activeTimedAction.startedAt, 1,
                    this.spellCastDuration)
            } else {
                this.model?.stopAnimation()
            }
        }
        this.model?.onFrame(timeRate)
    }

    private faceManualMovement(dt: number) {
        // Steering sets lookAngle immediately. Ease only the automatic corrections
        // around the obstacle, without changing the heading sent to the simulation.
        const facing = (this.slide?.direction?.angle ?? this.moveAngle!) - Math.PI / 4
        if (this.lookAngle == null || this.lookAngle === facing) {
            this.lookAngle = facing
            return
        }
        const delta = Math.atan2(Math.sin(facing - this.lookAngle), Math.cos(facing - this.lookAngle))
        this.lookAngle = Math.abs(delta) < .001 ? facing : this.lookAngle + delta * (1 - Math.exp(-10 * dt))
    }

    private takeCornerStep(leg: CornerStep, origin: Vector3, next: Vector3, step: number) {
        const {direction} = leg
        const distance = Math.min(step, leg.remaining)
        const x = next.x, z = next.z
        next.set(origin.x + direction.x * distance, 0, origin.z + direction.z * distance)
        if (Utils.isMovementCollision(this.getBoxSize(), origin, next)) {
            next.set(x, 0, z)
            this.slide = undefined
            return false
        }
        leg.remaining -= distance
        this.slide = {direction, retryAt: 0, corner: leg.remaining > 1e-6 ? leg : leg.next}
        return true
    }

    private continueSlide(origin: Vector3, next: Vector3, step: number, time: number) {
        const slide = this.slide
        if (!slide?.direction || time >= slide.retryAt) return false
        // A single free frame can be a notch in the rock. Leave the tangent only
        // when there is room to keep moving along the held heading.
        const size = this.getBoxSize()
        const x = next.x, z = next.z
        for (let i = 1; i <= 6; i++) {
            const distance = i * .15
            if (distance <= step) continue
            next.set(origin.x + this.movementDirectionX * distance, 0, origin.z - this.movementDirectionZ * distance)
            if (!Utils.isMovementCollision(size, origin, next)) continue
            const dir = slide.direction
            next.set(origin.x + dir.x * step, 0, origin.z + dir.z * step)
            if (!Utils.isMovementCollision(size, origin, next)) return true
            break
        }
        next.set(x, 0, z)
        return false
    }

    private slideAlongObstacle(origin: Vector3, next: Vector3, step: number, time: number, allowDetour: boolean) {
        const size = this.getBoxSize()
        if (this.slide && time < this.slide.retryAt) {
            const dir = this.slide.direction
            if (!dir) {
                next.copyFrom(origin)
                return
            }
            next.set(origin.x + dir.x * step, 0, origin.z + dir.z * step)
            if (!Utils.isMovementCollision(size, origin, next)) return
        }
        let direction = Utils.findSlideDirection(size, origin, next, this.movementDirectionX, -this.movementDirectionZ, step)
        if (direction) {
            next.set(origin.x + direction.x * step, 0, origin.z + direction.z * step)
            if (Utils.isMovementCollision(size, origin, next)) direction = null
        }
        if (!direction && allowDetour) {
            const corner = Utils.findCornerDetour(size, origin, this.movementDirectionX, -this.movementDirectionZ)
            if (corner && this.takeCornerStep(corner, origin, next, step)) return
        }
        if (!direction) next.copyFrom(origin)
        // Bound how far a slide can carry us before reconsidering the route.
        const retryAt = time + (direction ? 1800 / this.getActualSpeed() : 150)
        this.slide = {direction, retryAt}
    }

    private updatePushThroughContact(target: Attackable, angle: number, time: number): boolean {
        const targetType = target.getObjectType()
        const contact = this.pushThroughContact
        const angleDifference = contact
            ? Math.abs(Math.atan2(Math.sin(angle - contact.angle), Math.cos(angle - contact.angle)))
            : Infinity
        if (!contact || contact.type !== targetType || contact.id !== target.id || angleDifference > Math.PI / 12) {
            this.pushThroughContact = {type: targetType, id: target.id, angle, since: time, lastRequest: 0}
            return time >= this.pushThroughCooldownEnd && this.st >= 20
        }

        contact.angle = angle
        if (time < this.pushThroughCooldownEnd || this.st < 20) {
            return false
        }
        if (contact.lastRequest > 0) return time - contact.lastRequest < 250
        const contactDelay = targetType === 'M' && target.getRelationToMyPlayer() === 'ENEMY' ? 500 : 250
        if (time - contact.since < contactDelay) {
            return true
        }
        contact.lastRequest = time
        Connector.sendMessage(new PushThroughRequest(contact.type, contact.id, angle))
        return true
    }

    pushThrough(data: PushThroughMessage) {
        this.slide = undefined
        this.movementPath = null
        this.clearServerMovementTargets()
        this.pos.x = data.x
        this.pos.z = data.z
        this.pos.y = data.y
        this.logicYpos = data.y
        this.setLookAngle(data.a - Math.PI / 4)
        this.pushThroughVisualEnd = Date.now() + data.dur
        this.pushThroughContact = null
        if (this === MyPlayer.myChar) {
            this.pushThroughCooldownEnd = Date.now() + 5000
        }
    }

    isPushThroughVisualActive() {
        return Date.now() < this.pushThroughVisualEnd
    }

    markCombatActivity() {
        this.lastCombatActivityTime = Date.now()
    }

    isRecentlyInCombat() {
        return Date.now() - this.lastCombatActivityTime <= 10000
    }

    startAutoAttack(data: AutoAttackMessage) {
        return startAutoAttack.call(this, data, this.serverMoveStopAtEnd ? this.serverMoveTargets[this.serverMoveTargets.length - 1] : undefined)
    }

    breakAutoAttack() {
        return breakAutoAttack.call(this)
    }

    finishAutoAttack(data: AutoAttackResultMessage) {
        return finishAutoAttack.call(this, data)
    }

    onDirectHit(result: AutoAttackResult, source?: Vector3) {
        if (result.d > 0 && result.tgt.hpp > 0) this.model?.playHitReaction(source)
    }

    startMagicArrow(x: number, z: number, duration: number) {
        this.startSpellCasting(CharacterActions.MAGIC_ARROW.name, {x, z, dur: duration})
        if (this.insideView) this.magicArrowEffect = this.createMagicArrowEffect()
    }

    startHealingSpell(x: number, z: number, self: boolean, duration: number) {
        this.startSpellCasting(CharacterActions.HEALING_SPELL.name,
            {x: self ? undefined : x, z: self ? undefined : z, dur: duration})
        const scene = this.model?.node.getScene()
        if (scene && this.insideView) {
            this.healingSpellCharge = new HealingSpellEffect(scene, (feet, wand) => this.readSpellPosition(feet, wand),
                'charge', 1, duration)
        }
    }

    startBurningFlames(x: number, z: number, duration: number) {
        this.startSpellCasting(CharacterActions.BURNING_FLAMES.name, {x, z, dur: duration})
        const scene = this.model?.node.getScene()
        if (scene && this.insideView) {
            this.burningFlamesCharge = new BurningFlamesCharge(scene, (feet, wand) => this.readSpellPosition(feet, wand),
                Settings.isDetalLevelLow() ? 'LOW' : Settings.isDetalLevelHigh() ? 'HIGH' : 'MEDIUM', 1, duration)
        }
    }

    finishBurningFlames() {
        this.finishSpellCasting(CharacterActions.BURNING_FLAMES.name)
        this.burningFlamesCharge?.finishCharge()
        this.burningFlamesCharge = null
    }

    finishHealingSpell() {
        this.finishSpellCasting(CharacterActions.HEALING_SPELL.name)
        this.healingSpellCharge?.finishCharge()
        this.healingSpellCharge = null
    }

    private startSpellCasting(type: string, data: CharacterTimedActionData & {dur: number}) {
        this.breakAutoAttack()
        this.markCombatActivity()
        this.startTimedAction(type, data)
        this.spellCastDuration = data.dur
        const scene = this.model?.node.getScene()
        if (scene) {
            this.stopSpellCastingSound = AudioManager.playSpellCastingSound(scene, data.dur,
                this.isMyChar() ? undefined : this.pos, type === CharacterActions.HEALING_SPELL.name)
        }
        this.model?.updateSpellStance(0, 1, data.dur)
    }

    private finishSpellCasting(type: string) {
        this.stopSpellCastingSound = undefined
        if (this.activeTimedAction?.type === type) this.activeTimedAction = null
        this.model?.releaseSpellStance(1, this.spellCastDuration)
    }

    releaseMagicArrow(destination: Vector3, target: Attackable | null, flightMs: number) {
        this.finishSpellCasting(CharacterActions.MAGIC_ARROW.name)
        let charge = this.magicArrowEffect
        this.magicArrowEffect = null
        if (!charge || charge.isDisposed) {
            if (!this.insideView && !target?.insideView) return
            charge = this.createMagicArrowEffect()
        }
        charge?.release(destination, flightMs, target ? (end) => {
            end.copyFrom(target.pos).addInPlaceFromFloats(0, target.getModelHeight() * 0.63, 0)
        } : undefined, target ? target.getBoxSize() / 2 : undefined)
    }

    private createMagicArrowEffect() {
        const scene = this.model?.node.getScene()
        if (!scene) return null
        return new MagicArrowEffect(scene, (feet, wand) => this.readSpellPosition(feet, wand),
            Settings.isDetalLevelLow() ? 'LOW' : Settings.isDetalLevelHigh() ? 'HIGH' : 'MEDIUM', 1, this.spellCastDuration)
    }

    private readSpellPosition(feet: Vector3, wand: Vector3) {
        feet.copyFrom(this.pos)
        if (this.model?.initialized) this.model.getSpellOriginToRef(feet, wand)
        else wand.copyFrom(feet).addInPlaceFromFloats(0, 1.22, 0)
    }

    startGathering(data: CharacterGatheringMessage) {
        return startGathering.call(this, data)
    }

    finishGathering(data: CharacterGatheringResultMessage) {
        return finishGathering.call(this, data)
    }

    get displayedWeapon() {
        if (this.gatheringTool) return this.gatheringTool === 'M' ? STEEL_PICKAXE : STEEL_GREAT_AXE
        return this.getWeapon() ?? this.handTool
    }

    stopGathering() {
        if (!this.gatheringDuration) return
        this.gatheringDuration = 0
        this.model?.setWeaponTrailEnabled(false)
        if (this.gatheringTool) {
            this.gatheringTool = undefined
            this.model?.refreshHands()
        }
    }

    startHealing(data: HealingMessage) {
        this.healingActive = true
        this.healingStartTime = Date.now()
        this.healingEndTime = this.healingStartTime + data.dur
        const target = Utils.getAttackTargetByTypeAndId(data.tp, data.tgt)
        if (!target) return

        const startedAt = this.healingStartTime
        GfxManager.addEffect(new BandageEffect(target, target === this, data.dur, () =>
            this.healingActive && this.healingStartTime === startedAt && !this.dead && target.hpPercent > 0 &&
            (!this.isMyChar() || MyPlayer.activeAction === CharacterActions.HEAL)), startedAt)
    }

    startTimedAction(type: string, data: CharacterTimedActionData) {
        this.clearTimedAction()

        if (data.x != null && data.z != null) {
            const angle = Utils.getAngleBetweenPoints(this.pos, new Vector3(data.x, this.pos.y, data.z))
            this.setLookAngle(angle - Math.PI / 4)
        }

        this.activeTimedAction = new CharacterTimedAction(type, this.id, data.dur ?? null, data.x ?? null, data.z ?? null, data.type ?? null)
    }

    startCamping(data: CharacterCampingMessage) {
        this.startTimedAction(CharacterActions.CAMPING.name, data)
        AudioManager.playCampingSound(this.pos)
    }

    startResting(data: CharacterRestingMessage) {
        this.startTimedAction(CharacterActions.RESTING.name, data)
    }

    startCrafting(data: CharacterCraftingMessage) {
        startCrafting.call(this, data)
        this.stopCraftingSound = AudioManager.playCraftingSound(data.type, this.isMyChar() ? undefined : this.pos)
    }

    finishCrafting(data: CharacterCraftingResultMessage) {
        this.clearCraftingSound()
        return finishCrafting.call(this, data)
    }

    private clearCraftingSound() {
        this.stopCraftingSound?.()
        this.stopCraftingSound = undefined
    }

    clearTimedAction() {
        this.stopGathering()
        this.healingActive = false
        this.healingStartTime = 0
        this.healingEndTime = 0
        if (this.stopSpellCastingSound || this.magicArrowEffect || this.healingSpellCharge || this.burningFlamesCharge ||
            this.activeTimedAction?.isSpellCast) {
            this.model?.finishSpellStance()
        }
        this.stopSpellCastingSound?.()
        this.stopSpellCastingSound = undefined
        this.clearCraftingSound()
        this.activeTimedAction = null
        this.magicArrowEffect?.dispose()
        this.magicArrowEffect = null
        this.healingSpellCharge?.dispose()
        this.healingSpellCharge = null
        this.burningFlamesCharge?.dispose()
        this.burningFlamesCharge = null
    }

    die() {
        this.model?.stopWeaponTrailImmediately()
        if (this.dead) {
            this.model?.playDeathAnimation()
            return
        }
        this.dead = true
        const voice = this.gender === 'F' ? MonsterSoundTypes.HUMAN_FEMALE : MonsterSoundTypes.HUMAN_MALE
        AudioManager.playDeathRattle(voice, this.pos)
        this.clearTimedAction()
        this.autoAttackTarget = null
        this.autoAttackMessage = null
        this.attackEffect = undefined
        this.autoAttackStart = 0
        this.autoAttackEnd = 0
        this.autoAttackCooldownStart = 0
        this.autoAttackCooldownEnd = 0
        this.arrowCreateTime = 0
        this.arrowShotTime = 0
        this.movementPath = null
        this.pushThroughContact = null
        this.pushThroughVisualEnd = 0
        this.clearServerMovementTargets()
        this.setMoveAngle(null)
        this.setActualSpeed(0)
        this.movementType = 'N'
        this.model?.playDeathAnimation()
    }

    revive() {
        this.model?.stopWeaponTrailImmediately()
        this.dead = false
        this.model?.clearDeathPose()
        this.model?.stopAnimation()
    }

    teleportTo(x: number, y: number, z: number) {
        this.model?.stopWeaponTrailImmediately()
        this.stopMovementLocally()
        this.pos.x = x
        this.pos.z = z
        this.pos.y = y
        this.logicYpos = y
        this.pushThroughContact = null
        this.pushThroughVisualEnd = 0
        this.model?.snapToParentPosition()
    }

    stopMovementLocally() {
        this.movementPath = null
        this.pushThroughContact = null
        this.clearServerMovementTargets()
        this.setMoveAngle(null)
        this.setActualSpeed(0)
        this.movementType = 'N'
        if (!this.gatheringDuration) this.model?.stopAnimation()
        this.model?.stopAllStepSounds()
    }

    syncServerMovement(serverX: number, serverZ: number, targetX: number, targetZ: number, nextX?: number, nextZ?: number) {
        const targetIndex = this.serverMoveTargets.findIndex((point) => point.x === targetX && point.z === targetZ)
        if (targetIndex >= 0) {
            // Keep unfinished older waypoints so the remote character cannot cut ahead,
            // but discard any future waypoint the server has just cancelled.
            this.serverMoveTargets.length = targetIndex + 1
        } else {
            const serverDrift = Math.hypot(this.pos.x - serverX, this.pos.z - serverZ)
            if (serverDrift > 2) {
                this.pos.x = serverX
                this.pos.z = serverZ
            }
            const serverPositionIndex = this.serverMoveTargets.findIndex((point) =>
                point.x === serverX && point.z === serverZ)
            this.serverMoveTargets.length = serverPositionIndex >= 0 ? serverPositionIndex + 1 : 0
            this.serverMoveTargets.push(new Vector3(targetX, 0, targetZ))
        }
        if (nextX !== undefined && nextZ !== undefined) {
            if (this.serverMoveLookAhead) this.serverMoveLookAhead.set(nextX, 0, nextZ)
            else this.serverMoveLookAhead = new Vector3(nextX, 0, nextZ)
        } else {
            this.serverMoveLookAhead = null
        }
        this.serverMoveStopAtEnd = false
        const currentTarget = this.serverMoveTargets[0]
        this.setMoveAngle(Math.atan2(-(currentTarget.z - this.pos.z), currentTarget.x - this.pos.x))
    }

    finishServerMovement(serverX: number, serverZ: number): boolean {
        this.serverMoveLookAhead = null
        if (this.serverMoveTargets.length === 0) {
            return false
        }
        const finalTargetIndex = this.serverMoveTargets.findIndex((point) => point.x === serverX && point.z === serverZ)
        if (finalTargetIndex < 0) {
            this.clearServerMovementTargets()
            return false
        }
        this.serverMoveTargets.length = finalTargetIndex + 1
        this.serverMoveStopAtEnd = true
        const currentTarget = this.serverMoveTargets[0]
        this.setMoveAngle(Math.atan2(-(currentTarget.z - this.pos.z), currentTarget.x - this.pos.x))
        return true
    }

    clearServerMovementTargets() {
        this.serverMoveTargets.length = 0
        this.serverMoveLookAhead = null
        this.serverMoveStopAtEnd = false
    }

    resolveTimedAction(actualTime: number) {
        if (!this.activeTimedAction) {
            return
        }

        if (this.activeTimedAction.tryFinish(actualTime)) {
            if (this.activeTimedAction.isSpellCast) {
                const elapsed = this.spellCastDuration
                this.model?.updateSpellStance(elapsed, 1, elapsed)
            }
            this.clearCraftingSound()
            this.activeTimedAction = null
        }
    }

    finishHealing(result: HealingResultMessage) {
        this.healingActive = false
    }

    potionUsed(attribute: string) {
        AudioManager.playPotionSound(this.pos)
        GfxManager.addEffect(new PotionConsumeEffect(this, attribute))
    }

    resolveStepMark(time: number, inCombat: boolean = false) {
        if (this.lastStepMarkTime >= time - 250 || !this.model) return
        if (!this.insideView && this === MyPlayer.myChar) return
        const visible = this.model.initialized && this.insideView
        this.lastStepMarkTime = time
        const side = this.stepMarkSide === 'L' ? 'R' : 'L'
        if (StepMarksRenderer.addStepMark(side, this, this.logicYpos, this.model.modelRotation, time, inCombat, visible)) {
            this.stepMarkSide = side
        }
    }

    basicDataChange(data: AttackableBasicTO) {
        if (data.regen) this.regen = data.regen
        this.hpPercent = data.hpp
        if (data.hp != null) {
            this.hp = data.hp
        }
        if (data.mhp != null) {
            this.maxHp = data.mhp
        }
        if (data.mp != null) {
            this.mp = data.mp
        }
        if (data.mmp != null) {
            this.maxMp = data.mmp
        }
        if (data.st != null) {
            this.st = data.st
        }
        if (data.mst != null) {
            this.maxSt = data.mst
        }
    }

    setVisible(visible: boolean) {
        if (visible && !this.insideView) {
            this.model!.addToView()
        } else if (!visible && this.insideView) {
            this.model!.removeFromView()
        }
        this.insideView = visible
    }

    startMove(movementType: string, angle: number) {
        this.movementType = movementType
        this.setMoveAngleAndSpeed(angle, this.movementType === 'R' ? this.runSpeed : this.walkSpeed)
    }

    startCombatApproach(target: Attackable, range: number, movementType: string, positions?: {x: number, z: number}[]) {
        if (this.slide) return
        this.startPath(new MovementPath(target, Math.max(0, range - COMBAT_APPROACH_MARGIN), this.getBoxSize(),
            WorldDataManager.worldDataMap.get(MyPlayer.worldId)!.worldSize, positions), movementType)
    }

    moveToPoint(x: number, z: number, movementType: string, interaction?: PointInteraction) {
        // Movement packets round both coordinates to hundredths.
        const stopDistance = interaction ? Math.max(0, interaction.range - .02) : 0
        const path = new MovementPath({x, z}, stopDistance, this.getBoxSize(),
            WorldDataManager.worldDataMap.get(MyPlayer.worldId)!.worldSize, undefined, interaction)
        // Replace a running route without an idle frame or a stop packet between clicks.
        if (!this.startPath(path, movementType)) this.cancelPath()
    }

    private startPath(path: MovementPath, movementType: string) {
        if (path.inRange(this.pos) || !path.plan(this.pos)) return false
        this.slide = undefined
        this.movementPath = path
        const destination = path.waypoint ?? path.destination
        const dx = destination.x - this.pos.x
        const dz = destination.z - this.pos.z
        this.startMove(movementType, Math.atan2(-dz, dx) - Math.PI / 4)
        return true
    }

    cancelCombatApproach() {
        if (this.movementPath?.target) this.cancelPath()
    }

    cancelPointMove() {
        if (this.movementPath && !this.movementPath.target) this.cancelPath()
    }

    cancelInteractionMove() {
        if (this.movementPath?.interaction) this.cancelPath()
    }

    private finishPath(path: MovementPath) {
        if (path !== this.movementPath) return
        const interaction = path.interaction
        this.cancelPath()
        // A blocked route may end at the closest reachable point, still out of range.
        if (interaction && Math.hypot(this.pos.x - path.destination.x, this.pos.z - path.destination.z) <= interaction.range) {
            interaction.onArrival()
        }
    }

    cancelPath(): boolean {
        if (!this.movementPath) return false
        this.stopAndSyncMovement(!!this.movementPath.interaction)
        return true
    }

    stopAndSyncMovement(immediate: boolean) {
        this.stopMovementLocally()
        // The simulation must see the final position before a use request.
        Connector.sendMoveMessage(new MyCharMoveMsg(), immediate)
    }

    forceMoveType(movementType: string) {
        if (this.movementType === movementType) {
            return
        }

        this.movementType = movementType
        if (this.moveAngle == null) {
            Connector.sendMoveMessage(new MyCharMoveMsg())
            return
        }

        this.setActualSpeed(this.movementType === 'R' ? this.runSpeed : this.walkSpeed)
        Connector.sendMoveMessage(new MyCharMoveMsg())
    }

    stopMove() {
        if (this === MyPlayer.myChar && this.model?.initialized) {
            this.pos.x = this.model.node.position.x
            this.pos.z = this.model.node.position.z
            this.logicYpos = Utils.calculateCharacterYPos(this.pos.x, this.pos.z, this.getBoxSize())
            this.pos.y = this.model.node.position.y
        }

        this.setMoveAngleAndSpeed(null, 0)
    }

    private setMoveAngleAndSpeed(angle: number | null, speed: number) {
        this.setMoveAngle(angle != null ? Utils.roundToTwoDecimals(angle) : null)
        this.setActualSpeed(speed)
        Connector.sendMoveMessage(new MyCharMoveMsg())
    }

    consumePubliclyVisibleAffects(affects: [{tp: number, p: number, timed?: boolean}]) {
        this.publiclyVisibleAffects.clear()
        affects.forEach(aff => {
            if (aff.p > 0) {
                this.publiclyVisibleAffects.set(aff.tp, new PubliclyVisibleAffect(aff.tp, aff.p, aff.timed))
            }
        })
    }

    getPositionRounded(): Vector3 {
        return new Vector3(Math.round(this.pos.x), Math.round(this.pos.y), Math.round(this.pos.z))
    }

    setMoveAngle(angle: number | null) {
        const heading = angle === null ? null : angle + Math.PI / 4
        if (this.moveAngle !== heading) this.slide = undefined
        this.moveAngle = heading
        this.setLookAngle(angle)
    }

    get inputAngle() {
        return this.moveAngle === null ? null : this.moveAngle - Math.PI / 4
    }

    getMoveAngle() {
        return this.slide ? this.slide.direction?.angle ?? null : this.moveAngle
    }

    setMoveType(movementType: string) {
        this.movementType = movementType
    }

    getMoveType() {
        return this.movementType
    }

    setLookAngle(angle: number | null) {
        this.lookAngle = angle
    }

    getLookAngle() {
        return this.lookAngle
    }

    getActualSpeed() {
        return this.actualSpeed
    }

    setActualSpeed(speed: number) {
        this.actualSpeed = speed
    }

    getPositionOnScreen() {
        return ViewportManager.getPositionOnScreen(this.pos)
    }

    getBoxSize() {
        return this.boxSize
    }

    getName() {
        return this.name
    }

    getModelHeight(): number {
        return 2
    }

    getNameTextNodeScreenPosition(): Vector3 | null {
        if (!this.model) {
            return null
        }
        return ViewportManager.getPositionOnScreen(this.model.getNameTextNodeWorldPosition())
    }

    getObjectType(): string {
        return "C"
    }

    getRelationToMyPlayer(): 'ALLY' | 'ENEMY' | 'NEUTRAL' {
        return 'ALLY'
    }

    getWeaponSoundType(): string {
        return this.weaponSoundType
    }

    getBodySoundType(): string {
        return this.bodySoundType
    }

    getParrySoundType(): string | null {
        return this.parrySoundType
    }

    private static fallbackPickaxe?: Item

    getWeapon(): Item | null {
        const weapon = this.equipSet.get(EquipItemSlots.R_HAND)
        if (weapon) return weapon
        if (this.isBot || this.getObjectType() !== 'C' || this.equipSet.has(EquipItemSlots.L_HAND)) return null

        // Client-only combat descriptor. Inventory and saved sets read the actual slots.
        const cb = STEEL_PICKAXE
        return Character.fallbackPickaxe ??= new Item(0, cb.id, 'W', cb.modelId, cb.materialId, cb.name,
            cb.url, new Map(), cb.category, cb.handsRequired, cb.tags, cb.damageTypes)
    }

    isWeaponRanged(): boolean {
        const weapon = this.getWeapon()
        if (weapon && weapon.weaponCategory === WeaponCategories.BOW) {
            return true
        }
        return false
    }

    isWeaponAxe(): boolean {
        const weapon = this.getWeapon()
        return weapon?.weaponCategory === WeaponCategories.AXE || weapon?.slotInfo?.weaponType === WeaponTypes.PICKAXE
    }

    getFootStepSoundType(): string {
        const block = WorldDataManager.getBlockOnPosition(this.pos)
        if (block?.snowed) {
            return FootStepTypes.SNOW
        } else if (block?.type === WATER_BLOCK_TYPE) {
            return FootStepTypes.WATER
        } else {
            return FootStepTypes.DIRT
        }
    }

    getDistanceFromMyPlayer(): number {
        return Vector3.Distance(this.pos, MyPlayer.myChar.pos)
    }

    isMyChar(): boolean {
        return this.id === MyPlayer.myChar?.id
    }

    getEffectFootNode(side: 'L' | 'R'): TransformNode | null {
        return (side === 'L' ? this.model?.leftFoot : this.model?.rightFoot) ?? null
    }

    getEffectAnchorNode(): TransformNode | null {
        if (!this.model?.initialized) {
            return null
        }

        return this.model.node
    }

    isEffectVisible(_includeDying: boolean = false): boolean {
        return this.insideView && !!this.model?.initialized
    }
}

export default Character

interface CharacterTimedActionData {
    dur?: number
    x?: number
    z?: number
    type?: string
}
