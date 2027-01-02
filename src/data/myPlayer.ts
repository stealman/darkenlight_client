import {ActivityLogManager} from '@/data/activityLogManager'
import {worldLoading} from '@/gui/worldLoading'
import { AUTO_RESPAWN_DELAY, PLAYER_RESPAWN_DELAY } from '@game/character/respawnTiming'
import { MagicArrow } from '@game/game/spells/magicArrow'
import { HealingSpell } from '@game/game/spells/healingSpell'
import { CASTING_INTERFERENCE_LIMIT, spellManaCost } from '@game/game/spells/spellTiming'
import { OnScreenMessageManager, OnScreenMessageSeverities } from '@/gui/onScreenMessageManager'
import { t } from '@/i18n'
import {PartyManager} from '@/data/partyManager'
import { Vector3 } from '@babylonjs/core'
import { Utils } from '@/utils/utils'
import Character from '@/babylon/character/character'
import { CharacterManager } from '@/babylon/character/characterManager'
import { CharacterModel } from '@/babylon/character/characterModel'
import { ref } from 'vue'
import { TargetingManager } from '@/gui/targettingManager'
import { Connector } from '@/network/connector'
import {
    AutoAttackBreak,
    CancelCombatApproach,
    CastBurningFlames,
    CastHealingSpell,
    CastMagicArrow,
    HealingSelfAction,
    HealingTargetAction,
    PowerStrike,
    PreciseShot,
    RespawnMsg,
    TeleportReplyMsg,
    StopAction,
} from '@/network/messages'
import { MyStatusPanel } from '@/gui/myStatusPanel'
import {
    AffectGroupData,
    AttackableCombatTO,
    AutoAttackMessage,
    AutoAttackResultMessage,
    CampfireWaitResult,
    TeleportPrompt,
    CombatApproachMessage,
    HealingMessage,
    HealingResultMessage,
    PotionUsedMessage,
} from '@/network/messageIfs'
import { AudioManager } from '@/babylon/audio/audioManager'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import { Attackable } from '@/GameManager'
import { GoldManager } from '@/gui/goldManager'
import { InventoryManager } from '@/data/inventoryManager'
import { GuiButtonsManager } from '@/gui/guiButtonsManager'
import { CharacterAction, CharacterActions } from '@/data/actions/characterActions'
import { OverlayManager } from '@/gui/overlay/overlayManager'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { StaticObjectsCodebook } from '@/babylon/world/statics/staticsCodebook'
import { ClientAffectGroup } from '@/data/affects'
import { Controller } from '@/controlls/controller'
import { MyCombatData } from '@/data/myCombatData'

function castingBlocked() {
    if (MyCombatData.arcaneInterference < CASTING_INTERFERENCE_LIMIT) return false
    OnScreenMessageManager.addMessage(t('messages.castingBlockedByInterference'), OnScreenMessageSeverities.ERROR)
    return true
}

const MANUAL_APPROACH_CANCEL_DISTANCE = 2
const fireplaceCheck = {x: NaN, z: NaN, currentX: NaN, currentZ: NaN, boxSize: NaN, staticsRevision: -1}

/**
 * Controlling object for the player's character
 */
export const MyPlayer = {
    TIRED_AFFECT_ID: 1 as number,

    visibilityRadius: 32 as number,

    myChar: null as Character,
    myModel: null as CharacterModel | null,
    myCharRef: ref(null as Character | null),
    resourceVersion: ref(0),
    isDead: ref(false),
    restartStarterMineOnDeath: ref(false),
    respawnAvailableAt: ref(0),
    autoRespawnAt: ref(0),

    worldId: 0 as number,
    worldName: "" as string,
    worldTransitionPending: false,
    teleportPrompt: ref<TeleportPrompt | null>(null),
    worldTransitionVersion: 0,

    heartBeatSoundTime: 0 as number,

    activeAction: null as CharacterAction | null,
    actionTarget: null as Attackable | null,
    manualMoveDistance: 0,
    get offensiveSpellTarget(): Attackable | null {
        return this.activeAction === CharacterActions.MAGIC_ARROW || this.activeAction === CharacterActions.BURNING_FLAMES
            ? this.actionTarget : null
    },

    lastPotionUseTime: 0 as number,
    nextPotionUseTime: 0 as number,
    powerStrikeCooldownStart: 0 as number,
    powerStrikeCooldownEnd: 0 as number,
    powerStrikeQueued: false as boolean,
    preciseShotCooldownStart: 0 as number,
    preciseShotCooldownEnd: 0 as number,
    magicArrowCooldownEnd: 0,
    healingSpellCooldownEnd: 0,
    magicArrowCooldownDuration: MagicArrow.cooldown as number,
    healingSpellCooldownDuration: HealingSpell.cooldown as number,
    preciseShotQueued: false as boolean,
    nearFireplace: null as { x: number, z: number, allowWaiting: boolean } | null,
    campfireWait: ref<{worldId: number, x: number, z: number, result?: CampfireWaitResult} | null>(null),

    affectGroups: [] as ClientAffectGroup[],

    claimedPlankPiles: new Set<string>(),

    async initialize(charData: any) {
        this.claimedPlankPiles = new Set(charData.claimedPlankPiles)
        console.log("Initializing MyPlayer with charData:", charData)
        MyCombatData.training = undefined
        MyCombatData.suppression = 0
        MyCombatData.suppressionDecayAt = 0
        this.myChar = new Character(charData, true)
        this.myChar.initializeInventory(charData.inventory.items)
        this.myChar.insideView = true
        await this.myChar.createModel(true)
        this.myModel = this.myChar.model as CharacterModel

        this.myChar.pos.y = Utils.calculateCharacterYPos(this.myChar.pos.x, this.myChar.pos.z, this.myChar.getBoxSize())
        this.myChar.logicYpos = this.myChar.pos.y
        this.myCharRef.value = this.myChar
        ActivityLogManager.initialize(this.myChar.id, Connector.localSaveSlot, charData.awakeningPending)
        this.isDead.value = this.myChar.dead
        if (this.isDead.value) {
            const deathAt = Number.isFinite(charData.dat) ? charData.dat : Date.now()
            this.respawnAvailableAt.value = deathAt + PLAYER_RESPAWN_DELAY
            this.autoRespawnAt.value = deathAt + AUTO_RESPAWN_DELAY
            this.myChar.die()
        }

        if (charData.aff) {
            charData.aff.forEach((group: AffectGroupData) => {
                this.affectGroupChange(group)
            })
        }
        if (charData.act) {
            this.setAction(charData.act)
        }
        if (charData.psq === true) {
            this.setPowerStrikeQueued(true)
        }
        if (Number.isFinite(charData.psCd) && charData.psCd > 0) {
            this.startPowerStrikeCooldown(charData.psCd)
        }
        if (charData.prsq === true) {
            this.setPreciseShotQueued(true)
        }
        if (Number.isFinite(charData.prsCd) && charData.prsCd > 0) {
            this.startPreciseShotCooldown(charData.prsCd)
        }
        this.magicArrowCooldownEnd = Number.isFinite(charData.magicArrowCd) && charData.magicArrowCd > 0
            ? Date.now() + charData.magicArrowCd : 0
        this.healingSpellCooldownEnd = Number.isFinite(charData.healingSpellCd) && charData.healingSpellCd > 0
            ? Date.now() + charData.healingSpellCd : 0
        this.magicArrowCooldownDuration = charData.magicArrowCdDuration ?? MagicArrow.cooldown
        this.healingSpellCooldownDuration = charData.healingSpellCdDuration ?? HealingSpell.cooldown

        MyStatusPanel.setCharacter(this.myChar.name, this.myChar.className)
        MyStatusPanel.refreshAffectGroups()
        GoldManager.setMyGold(charData.emeralds, true)
    },

    reset() {
        this.teleportPrompt.value = null
        this.claimedPlankPiles.clear()
        ActivityLogManager.reset()
        worldLoading.value = false
        this.worldTransitionPending = false
        this.worldTransitionVersion++
        this.myChar.model = null
        this.myChar.autoAttackStart = 0
        this.myChar.autoAttackEnd = 0
        this.myChar.autoAttackCooldownStart = 0
        this.myChar.autoAttackCooldownEnd = 0
        this.myChar.autoAttackTarget = null
        this.myModel = null
        this.activeAction = null
        this.actionTarget = null
        this.manualMoveDistance = 0
        this.affectGroups = []
        this.nearFireplace = null
        this.campfireWait.value = null
        fireplaceCheck.staticsRevision = -1
        this.lastPotionUseTime = 0
        this.nextPotionUseTime = 0
        this.powerStrikeCooldownStart = 0
        this.powerStrikeCooldownEnd = 0
        this.powerStrikeQueued = false
        this.preciseShotCooldownStart = 0
        this.preciseShotCooldownEnd = 0
        this.magicArrowCooldownEnd = 0
        this.healingSpellCooldownEnd = 0
        this.preciseShotQueued = false
        this.isDead.value = false
        this.restartStarterMineOnDeath.value = false
        this.respawnAvailableAt.value = 0
        this.autoRespawnAt.value = 0
        this.worldId = -1
        this.worldName = ''
    },

    onFrame(timeRate: number, actualTime: number) {
        if (this.worldTransitionPending) return
        const {x, z} = this.myChar.pos
        const boxSize = this.myChar.getBoxSize()

        // Cancel auto attack immediately if moving away from target
        if (this.myChar.autoAttackEnd > actualTime) {
            if (TargetingManager.selectedTarget && this.myChar.getMoveAngle() != null) {
                const myPos = this.myChar.pos
                const targetPos = TargetingManager.selectedTarget.pos
                const moveAngle = this.myChar.getMoveAngle()!
                const toTarget = targetPos.subtract(myPos).normalize()
                const moveDir = new Vector3(Math.cos(moveAngle), 0, -Math.sin(moveAngle)).normalize()
                const dot = Vector3.Dot(moveDir, toTarget)
                if (dot < -0.5 || (this.myChar.isWeaponRanged())) {
                    this.myChar.breakAutoAttack()
                    Connector.sendMessage(new AutoAttackBreak())
                }
            }
        }

        // Moving during gathering actions breaks the action immediately
        if (this.myChar.gatheringDuration && this.myChar.getMoveAngle() != null) {
            this.myChar.stopGathering()
            this.clearPowerStrikeQueued()
            this.clearPreciseShotQueued()
            Connector.sendMessage(new StopAction())
        }

        if (MyPlayer.activeAction?.name === CharacterActions.CAMPING.name && this.myChar.getMoveAngle() != null) {
            Connector.sendMessage(new StopAction())
            this.myChar.clearTimedAction()
        }

        // Resolve common character onFrame logic
        this.myChar.onFrame(timeRate, actualTime, true)

        // Resolve heartbeat sound
        this.resolveLowHealthStatus(actualTime)

        // Check if near fireplace
        this.updateNearbyFireplace(x, z, boxSize)
    },

    updateNearbyFireplace(x: number, z: number, boxSize: number) {
        const pos = this.myChar.pos
        const staticsRevision = StaticsManager.objectsRevision.value
        if (fireplaceCheck.x === x && fireplaceCheck.z === z && fireplaceCheck.boxSize === boxSize
            && fireplaceCheck.currentX === pos.x && fireplaceCheck.currentZ === pos.z
            && fireplaceCheck.staticsRevision === staticsRevision) return
        fireplaceCheck.x = x
        fireplaceCheck.z = z
        fireplaceCheck.boxSize = boxSize
        fireplaceCheck.currentX = pos.x
        fireplaceCheck.currentZ = pos.z
        fireplaceCheck.staticsRevision = staticsRevision
        this.nearFireplace = StaticsManager.fireplaces.size
            ? this.checkIsNearFireplace(Utils.getCoveredBlocks(x, z, boxSize))
            : null
    },

    checkIsNearFireplace(coveredBlockCoords: { x: number, z: number }[]) {
        const margin = 1.5 + 1 - this.myChar.getBoxSize() / 2
        const pos = this.myChar.pos
        let fallback = null
        for (const obj of StaticsManager.fireplaces) {
            const x = Math.floor(obj.position.x)
            const z = Math.floor(obj.position.z)
            const large = obj.type === 242
            // Large campfires have an extra half-tile of reach without tile rounding.
            if (large) {
                const size = StaticObjectsCodebook.get(obj.type)!.size
                if (pos.x <= x - margin || pos.x >= x + size - 1 + margin
                    || pos.z <= z - margin || pos.z >= z + size - 1 + margin) continue
            } else if (!coveredBlockCoords.some(block => Math.abs(block.x - x) <= 1 && Math.abs(block.z - z) <= 1)) continue

            if (obj.status?.allowWaiting === true) return {x, z, allowWaiting: true}
            if (!fallback || large) fallback = {x, z, allowWaiting: false}
        }
        return fallback
    },

    receiveCampfireWait(result: CampfireWaitResult) {
        if ('elapsedMs' in result) {
            const {elapsedMs} = result
            this.lastPotionUseTime -= elapsedMs
            this.nextPotionUseTime -= elapsedMs
            this.powerStrikeCooldownStart -= elapsedMs
            this.powerStrikeCooldownEnd -= elapsedMs
            this.preciseShotCooldownStart -= elapsedMs
            this.preciseShotCooldownEnd -= elapsedMs
            this.magicArrowCooldownEnd -= elapsedMs
            this.healingSpellCooldownEnd -= elapsedMs
            this.myChar.autoAttackCooldownEnd -= elapsedMs
        }
        if (this.campfireWait.value) this.campfireWait.value.result = result
    },

    canMove() {
        return !this.isDead.value && !this.worldTransitionPending && !this.teleportPrompt.value
    },

    moveToPoint(x: number, z: number) {
        if (!this.canMove()) return
        const pos = this.myChar.pos
        const type = Math.hypot(x - pos.x, z - pos.z) > 3 ? 'R' : 'W'
        this.myChar.moveToPoint(x, z, this.getAllowedMovementType(type))
    },

    startMove(movementType: string, angle: number) {
        if (!this.canMove()) return
        this.myChar.cancelPath()
        movementType = this.getAllowedMovementType(movementType)

        // Compare pointer angles, even while the actual heading follows a wall.
        const currentAngle = this.myChar.inputAngle
        if (movementType === this.myChar.getMoveType() && currentAngle != null && Math.abs(currentAngle - angle) < 0.1) {
            return
        }
        this.myChar.startMove(movementType, angle)
    },

    stopMove() {
        if (this.worldTransitionPending) return
        if (!this.myChar.cancelPath()) {
            this.myChar.stopMove()
            this.endManualMovement()
        }
    },

    endManualMovement() {
        if (this.manualMoveDistance < MANUAL_APPROACH_CANCEL_DISTANCE) this.manualMoveDistance = 0
    },

    recordManualMovement(distance: number) {
        const target = this.actionTarget
        if (!target || target === this.myChar || !this.activeAction || this.manualMoveDistance >= MANUAL_APPROACH_CANCEL_DISTANCE) return
        this.manualMoveDistance += distance
        if (this.manualMoveDistance >= MANUAL_APPROACH_CANCEL_DISTANCE) {
            Connector.sendMessage(new CancelCombatApproach({
                action: this.activeAction.name, worldId: this.worldId, tp: target.getObjectType(), id: target.id,
            }))
        }
    },

    showTeleportPrompt(prompt: TeleportPrompt) {
        this.stopMovementForTeleport()
        this.teleportPrompt.value = prompt
    },

    answerTeleport(enter: boolean, remember = false) {
        const prompt = this.teleportPrompt.value
        if (!prompt) return
        this.teleportPrompt.value = null
        Connector.sendMessage(new TeleportReplyMsg({requestId: prompt.requestId, enter, remember: enter && remember}))
    },

    beginWorldTransition() {
        this.teleportPrompt.value = null
        this.campfireWait.value = null
        this.worldTransitionPending = true
        this.worldTransitionVersion++
        this.stopMovementForTeleport()
    },

    stopMovementForTeleport() {
        Controller.cancelHeldMovement()
        Connector.cancelPendingMoveMessage()
        this.myChar?.stopMovementLocally()
    },

    setAction(type: string | null, target: Attackable | null = null) {
        if (type === CharacterActions.AUTO_ATTACK.name && this.activeAction?.name === type && this.actionTarget === target) return
        this.myChar?.cancelCombatApproach()
        this.manualMoveDistance = 0
        this.actionTarget = target
        if (type === CharacterActions.AUTO_ATTACK.name) {
            if (target) this.myChar.autoAttackTarget = target
        } else {
            if (target) this.myChar.autoAttackTarget = null
            this.powerStrikeQueued = false
            this.preciseShotQueued = false
        }
        this.activeAction = type != null ? CharacterActions.getActionByName(type) ?? null : null

        ActionButtonsManager.setActiveAction(this.activeAction)
        GuiButtonsManager.setActiveAction(this.activeAction)
    },

    cancelPendingSpell(action: CharacterAction) {
        if (this.activeAction !== action || !this.actionTarget || this.actionTarget !== TargetingManager.selectedTarget ||
            this.myChar.activeTimedAction?.isSpellCast) return false
        this.stopActions()
        return true
    },

    castOffensiveSpell(spell: 'magicArrow' | 'burningFlames') {
        if (this.isDead.value || this.worldTransitionPending) return
        const action = spell === 'magicArrow' ? CharacterActions.MAGIC_ARROW : CharacterActions.BURNING_FLAMES
        if (this.cancelPendingSpell(action) || castingBlocked()) return
        if (!TargetingManager.selectedTarget) TargetingManager.cycleThroughClosestTargets()
        const target = TargetingManager.selectedTarget
        const Cast = spell === 'magicArrow' ? CastMagicArrow : CastBurningFlames
        Connector.sendMessage(new Cast(target?.id ?? 0, target?.getObjectType() ?? ''))
    },

    castHealingSpell() {
        if (this.isDead.value || this.worldTransitionPending || this.cancelPendingSpell(CharacterActions.HEALING_SPELL)) return
        if (!this.myChar.activeTimedAction?.isSpellCast && Date.now() < this.healingSpellCooldownEnd) return
        if (castingBlocked()) return
        const selected = TargetingManager.selectedTarget
        const target = selected?.getObjectType() === 'C'
            ? Utils.getAttackTargetByTypeAndId('C', selected.id) as Character | null : this.myChar
        if (!target || target.dead || target.storyPose?.kind === 'groundSeated') return
        if (target === this.myChar ? target.hp >= target.maxHp : target.hpPercent >= 100) return
        if (this.myChar.mp < spellManaCost(HealingSpell.manaCost, MyCombatData.arcaneInterference, this.myChar.getWeapon()?.manaEfficiency)) return
        Connector.sendMessage(new CastHealingSpell(target.id))
    },

    queueWeaponAttack(skill: 'powerStrike' | 'preciseShot', target: Attackable) {
        // A new command resumes pursuit even when the current AA target stays the same.
        this.manualMoveDistance = 0
        this.myChar.autoAttackTarget = target
        this.setAction(CharacterActions.AUTO_ATTACK.name, target)
        if (skill === 'powerStrike') {
            this.setPowerStrikeQueued(true)
            Connector.sendMessage(new PowerStrike(target.id, target.getObjectType()))
        } else {
            this.setPreciseShotQueued(true)
            Connector.sendMessage(new PreciseShot(target.id, target.getObjectType()))
        }
    },

    startAutoAttack(data: AutoAttackMessage) {
        if (this.isDead.value) {
            return
        }
        if (data.ps) {
            this.startPowerStrikeCooldown(data.pcd ?? 0)
            this.clearPowerStrikeQueued()
        }
        if (data.prs) {
            this.startPreciseShotCooldown(data.prscd ?? 0)
            this.clearPreciseShotQueued()
        }
        this.myChar.cancelCombatApproach()
        this.myChar.startAutoAttack(data)
    },

    startPowerStrikeCooldown(cooldown: number) {
        if (!Number.isFinite(cooldown) || cooldown <= 0) {
            return
        }
        this.powerStrikeCooldownStart = Date.now()
        this.powerStrikeCooldownEnd = this.powerStrikeCooldownStart + cooldown
    },

    setPowerStrikeQueued(queued: boolean) {
        if (this.powerStrikeQueued === queued) {
            return
        }
        this.powerStrikeQueued = queued
        ActionButtonsManager.setActiveAction(this.activeAction)
    },

    clearPowerStrikeQueued() {
        this.setPowerStrikeQueued(false)
    },

    startPreciseShotCooldown(cooldown: number) {
        if (!Number.isFinite(cooldown) || cooldown <= 0) {
            return
        }
        this.preciseShotCooldownStart = Date.now()
        this.preciseShotCooldownEnd = this.preciseShotCooldownStart + cooldown
    },

    setPreciseShotQueued(queued: boolean) {
        if (this.preciseShotQueued === queued) {
            return
        }
        this.preciseShotQueued = queued
        ActionButtonsManager.setActiveAction(this.activeAction)
    },

    clearPreciseShotQueued() {
        this.setPreciseShotQueued(false)
    },

    startCombatApproach(data: CombatApproachMessage) {
        if (this.isDead.value || this.worldTransitionPending || this.teleportPrompt.value || this.worldId !== data.worldId
            || this.myChar.getMoveAngle() !== null) return

        const target = this.actionTarget
        if (!target || target === this.myChar || this.manualMoveDistance >= MANUAL_APPROACH_CANCEL_DISTANCE ||
            target.id !== data.id || target.getObjectType() !== data.tp) return
        if (this.activeAction !== CharacterActions.HEAL && target !== TargetingManager.selectedTarget) return

        this.myChar.startCombatApproach(target, data.range, this.getAllowedMovementType(data.run ? 'R' : 'W'), data.positions)
    },

    finishAutoAttack(data: AutoAttackResultMessage) {
        this.myChar.finishAutoAttack(data)
    },

    startHealingAction() {
        if (this.isDead.value) {
            return
        }
        const selectedTarget = TargetingManager.selectedTarget
        if (selectedTarget
            && (selectedTarget.getObjectType() === 'C' || selectedTarget.getObjectType() === 'M')
            && selectedTarget.getRelationToMyPlayer() !== 'ENEMY') {
            const tgt = selectedTarget as Attackable

            if (tgt.hpPercent <= 99) {
                Connector.sendMessage(new HealingTargetAction(selectedTarget.id, tgt.getObjectType()))
                return
            }
        }
        if (this.myChar.hp >= this.myChar.maxHp) {
            let nearestMemberId: number | null = null
            let nearestDistance = Infinity
            for (const member of PartyManager.state.value?.members ?? []) {
                if (member.id === this.myChar.id || member.worldId !== this.worldId
                    || member.hp === undefined || member.maxHp === undefined
                    || member.hp <= 0 || member.hp >= member.maxHp) continue

                const character = CharacterManager.characters.get(member.id)
                if (!character || character.dead) continue
                const distance = Math.hypot(character.pos.x - this.myChar.pos.x, character.pos.z - this.myChar.pos.z)
                if (distance <= 10 && distance < nearestDistance) {
                    nearestMemberId = member.id
                    nearestDistance = distance
                }
            }
            if (nearestMemberId !== null) {
                Connector.sendMessage(new HealingTargetAction(nearestMemberId, 'C'))
                return
            }
        }
        Connector.sendMessage(new HealingSelfAction())
    },

    startHealing(data: HealingMessage) {
        this.myChar.startHealing(data)
    },

    finishHealing(result: HealingResultMessage) {
        this.myChar.finishHealing(result)
        AudioManager.playBackpackHandle()
    },

    potionUsed(data: PotionUsedMessage) {
        this.myChar.potionUsed(data.add)
        this.lastPotionUseTime = new Date().getTime()
        this.nextPotionUseTime = new Date().getTime() + data.cd
        if (data.add === 'HP') {
            OverlayManager.addMyCharDamageNumber(MyPlayer.myChar, -data.val, 'h')
        }
    },

    onClickEscape() {
        if (this.isDead.value) {
            return
        }
        AudioManager.playGuiButtonClick()
        this.myChar.cancelPointMove()
        this.stopActions(true)
    },

    basicDataChange(data) {
        this.setMyCharHp(data.hp, data.mhp)
        this.myChar.basicDataChange(data)
        this.resourceVersion.value++
    },

    die(restartStarterMine = false) {
        this.teleportPrompt.value = null
        if (!this.isDead.value) {
            AudioManager.playDeath()
        }
        this.restartStarterMineOnDeath.value = restartStarterMine
        this.isDead.value = true
        const deathAt = Date.now()
        this.respawnAvailableAt.value = deathAt + PLAYER_RESPAWN_DELAY
        this.autoRespawnAt.value = deathAt + AUTO_RESPAWN_DELAY
        this.setAction(null)
        this.myChar.die()
        TargetingManager.unselectTarget()
    },

    requestRespawn() {
        if (this.isDead.value && !this.restartStarterMineOnDeath.value) {
            Connector.sendMessage(new RespawnMsg())
        }
    },

    respawn() {
        if (this.isDead.value) {
            AudioManager.playRevive()
        }
        this.isDead.value = false
        this.restartStarterMineOnDeath.value = false
        this.respawnAvailableAt.value = 0
        this.autoRespawnAt.value = 0
        this.myChar.revive()
    },

    combatDataChange(data: AttackableCombatTO) {
        MyCombatData.consumeData(data)
        if (data.suppression != null) ActionButtonsManager.suppressionBar?.update()

        // Speed change
        if (data.spd1 != null && data.spd2 != null) {
            this.myChar.walkSpeed = data.spd1
            this.myChar.runSpeed = data.spd2

            if (this.myChar.inputAngle == null) {
                return
            }

            if (this.myChar.getMoveType() === 'W') {
                this.myChar.setActualSpeed(this.myChar.walkSpeed)
            } else if (this.myChar.getMoveType() === 'R') {
                this.myChar.setActualSpeed(this.myChar.runSpeed)
            }
        }
    },

    setMyCharHp(hp: number, maxHp = this.myChar.maxHp) {
        const previousHp = this.myChar.hp
        this.myChar.hp = hp
        this.resourceVersion.value++
        if (hp >= previousHp) return

        const percentBeforeChange = (previousHp / this.myChar.maxHp) * 100
        const percentAfterChange = (hp / maxHp) * 100
        if (percentAfterChange <= 25 && percentAfterChange < percentBeforeChange) {
            this.heartBeatSoundTime = Date.now()
            if (percentBeforeChange > 25) {
                AudioManager.playLowHealthWarning()
                navigator.vibrate?.(500)
                return
            }
        }

        if (percentAfterChange < percentBeforeChange - 5) {
            navigator.vibrate?.(100)
        }
    },

    resolveLowHealthStatus(actualTime) {
        if (this.heartBeatSoundTime > 0 && (actualTime - this.heartBeatSoundTime) < 15000) {
            if (!AudioManager.heartBeatSound?.isPlaying) {
                AudioManager.playHeartBeat()
                AudioManager.setHeartBeatVolume(0.75)
            }
            const timeSinceLowHp = actualTime - this.heartBeatSoundTime
            const volume = 0.75 - (timeSinceLowHp / 15000)
            AudioManager.setHeartBeatVolume(volume)
        } else {
            AudioManager.stopHeartBeat()
        }
    },

    stopActions(resetTarget: boolean = false) {
        if (this.isDead.value) {
            return
        }
        this.myChar.autoAttackTarget = null
        if (this.actionTarget) this.setAction(null)
        else this.myChar.cancelCombatApproach()
        this.clearPowerStrikeQueued()
        this.clearPreciseShotQueued()
        Connector.sendMessage(new StopAction())

        if (resetTarget) {
            TargetingManager.unselectTarget()
        }
    },

    hasWeaponTagInHandOrInventory(tag: string): boolean {
        const equippedWeapon = this.myChar?.getWeapon()
        if (equippedWeapon?.hasWeaponTag(tag)) {
            return true
        }

        return InventoryManager.inventory.some(item => item?.hasWeaponTag(tag))
    },

    affectGroupChange(affectGroup: AffectGroupData) {
        const wasTired = this.isTired()
        const clientAffectGroup = ClientAffectGroup.fromServerData(affectGroup)

        const existingGroupIndex = this.affectGroups.findIndex(group => group.id === clientAffectGroup.id)
        if (existingGroupIndex !== -1) {
            if (clientAffectGroup.af.length === 0) {
                this.affectGroups.splice(existingGroupIndex, 1)
            } else {
                this.affectGroups[existingGroupIndex] = clientAffectGroup
            }
        } else if (clientAffectGroup.af.length > 0) {
            this.affectGroups.push(clientAffectGroup)
        }

        this.enforceWalkIfTired()
        if (wasTired && !this.isTired()) {
            Controller.refreshMovementFromHeldInput()
        }
        MyStatusPanel.refreshAffectGroups()
    },

    hasAffectGroup(affectGroupId: number) {
        return this.affectGroups.some(group => group.id === affectGroupId)
    },

    isTired() {
        return this.hasAffectGroup(this.TIRED_AFFECT_ID)
    },

    getAllowedMovementType(movementType: string) {
        if (movementType === 'R' && this.isTired()) {
            return 'W'
        }

        return movementType
    },

    enforceWalkIfTired() {
        if (!this.myChar || !this.isTired() || this.myChar.getMoveType() !== 'R') {
            return
        }

        this.myChar.forceMoveType('W')
    },

    getActionCooldownPercent(action: CharacterAction, actualTime: number): number {
        if (!action) return 100

        switch (action.name) {
            case CharacterActions.AUTO_ATTACK.name: {
                return this.getCooldownPercent(actualTime, this.myChar.autoAttackCooldownStart, this.myChar.autoAttackCooldownEnd)
            }
            case CharacterActions.HEAL.name: {
                return this.getCooldownPercent(actualTime, this.myChar.healingStartTime, this.myChar.healingEndTime)
            }
            case CharacterActions.HEALING_POTION.name:
            case CharacterActions.MANA_POTION.name:
            case CharacterActions.STAMINA_POTION.name: {
                return this.getCooldownPercent(actualTime, this.lastPotionUseTime, this.nextPotionUseTime)
            }
            case CharacterActions.POWER_STRIKE.name: {
                return this.getCooldownPercent(actualTime, this.powerStrikeCooldownStart, this.powerStrikeCooldownEnd)
            }
            case CharacterActions.PRECISE_SHOT.name: {
                return this.getCooldownPercent(actualTime, this.preciseShotCooldownStart, this.preciseShotCooldownEnd)
            }
            case CharacterActions.MAGIC_ARROW.name:
            case CharacterActions.HEALING_SPELL.name: {
                const healing = action.name === CharacterActions.HEALING_SPELL.name
                const end = healing ? this.healingSpellCooldownEnd : this.magicArrowCooldownEnd
                const cooldown = healing ? this.healingSpellCooldownDuration : this.magicArrowCooldownDuration
                if (actualTime < end) {
                    return this.getCooldownPercent(actualTime, end - cooldown, end)
                }
                const cast = this.myChar.activeTimedAction
                return cast?.type === action.name ? cast.getProgressPercent(actualTime) : 100
            }
        }
        return 100
    },

    getCooldownPercent(actualTime: number, cooldownStartTime: number, cooldownEndTime: number): number {
        if (cooldownEndTime <= actualTime) {
            return 100
        }

        const totalCooldown = cooldownEndTime - cooldownStartTime
        if (cooldownStartTime <= 0 || totalCooldown <= 0) {
            return 100
        }

        const elapsedCooldown = actualTime - cooldownStartTime
        return Math.max(0, Math.min(100, (elapsedCooldown / totalCooldown) * 100))
    },
}
