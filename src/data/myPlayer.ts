import {ActivityLogManager} from '@/data/activityLogManager'
import {worldLoading} from '@/gui/worldLoading'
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
    CastBurningFlames,
    CastHealingSpell,
    CastMagicArrow,
    HealingSelfAction,
    HealingTargetAction,
    RespawnMsg,
    StopAction,
} from '@/network/messages'
import { MyStatusPanel } from '@/gui/myStatusPanel'
import {
    AffectGroupData,
    AttackableCombatTO,
    AutoAttackMessage,
    AutoAttackResultMessage,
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
import { isSpellWeapon } from '@game/character/items/codebook/weaponsCodebook'
import { GuiButtonsManager } from '@/gui/guiButtonsManager'
import { CharacterAction, CharacterActions } from '@/data/actions/characterActions'
import { OverlayManager } from '@/gui/overlay/overlayManager'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { StaticObjectsCodebook } from '@/babylon/world/statics/staticsCodebook'
import { ClientAffectGroup } from '@/data/affects'
import { Controller } from '@/controlls/controller'
import { MyCombatData } from '@/data/myCombatData'

const SPELL_REQUEST_RETRY_DELAY = 1000
function castingBlocked() {
    if (MyCombatData.arcaneInterference < CASTING_INTERFERENCE_LIMIT) return false
    OnScreenMessageManager.addMessage(t('messages.castingBlockedByInterference'), OnScreenMessageSeverities.ERROR)
    return true
}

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
    worldTransitionVersion: 0,

    heartBeatSoundTime: 0 as number,

    activeAction: null as CharacterAction | null,
    offensiveSpellTarget: null as Attackable | null,
    repeatingSpell: null as {action: CharacterAction, target: Attackable, nextRequestAt: number} | null,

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
    nearFireplace: null as { x: number, z: number } | null,

    affectGroups: [] as ClientAffectGroup[],

    claimedPlankPiles: new Set<string>(),

    async initialize(charData: any) {
        this.claimedPlankPiles = new Set(charData.claimedPlankPiles)
        console.log("Initializing MyPlayer with charData:", charData)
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
            this.respawnAvailableAt.value = deathAt + 20 * 1000
            this.autoRespawnAt.value = deathAt + 15 * 60 * 1000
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

        MyStatusPanel.setMyName(this.myChar.name)
        MyStatusPanel.refreshAffectGroups()
        GoldManager.setMyGold(charData.emeralds, true)
    },

    reset() {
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
        this.offensiveSpellTarget = null
        this.repeatingSpell = null
        this.affectGroups = []
        this.nearFireplace = null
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
        if ((MyPlayer.activeAction?.name === CharacterActions.MINING.name || MyPlayer.activeAction?.name === CharacterActions.LUMBERJACKING.name) && this.myChar.getMoveAngle() != null) {
            this.myChar.breakAutoAttack() // Mining action uses auto attack system, so we can reuse the same break message
            this.clearPowerStrikeQueued()
            this.clearPreciseShotQueued()
            Connector.sendMessage(new AutoAttackBreak())
            this.myChar.finishGathering(null)
        }

        if (MyPlayer.activeAction?.name === CharacterActions.CAMPING.name && this.myChar.getMoveAngle() != null) {
            Connector.sendMessage(new StopAction())
            this.myChar.clearTimedAction()
        }

        // Resolve common character onFrame logic
        this.myChar.onFrame(timeRate, actualTime, true)
        this.repeatSpell(actualTime)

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

    checkIsNearFireplace(coveredBlockCoords: { x: number, z: number }[]): { x: number, z: number } | null {
        const margin = 1.5 + 1 - this.myChar.getBoxSize() / 2
        const pos = this.myChar.pos
        for (const block of coveredBlockCoords) {
            for (const obj of StaticsManager.fireplaces) {
                const fireX = Math.floor(obj.position.x)
                const fireZ = Math.floor(obj.position.z)
                const fireSize = StaticObjectsCodebook.get(obj.type)?.size || 1
                const fireMaxX = fireX + fireSize - 1
                const fireMaxZ = fireZ + fireSize - 1

                if (obj.type === 242) {
                    // Match the server's covered-tile reach plus half a field, without tile rounding.
                    if (pos.x > fireX - margin && pos.x < fireMaxX + margin
                        && pos.z > fireZ - margin && pos.z < fireMaxZ + margin) {
                        return { x: fireX, z: fireZ }
                    }
                    continue
                }
                const isNearFireplace = block.x >= fireX - 1 && block.x <= fireMaxX + 1
                    && block.z >= fireZ - 1 && block.z <= fireMaxZ + 1
                if (isNearFireplace) {
                    return { x: fireX, z: fireZ }
                }
            }
        }

        return null
    },

    startMove(movementType: string, angle: number) {
        if (this.isDead.value || this.worldTransitionPending) {
            return
        }
        this.myChar.cancelCombatApproach()
        movementType = this.getAllowedMovementType(movementType)

        // only move if angle differs from current by at least 0.1 rad
        const currentAngle = this.myChar.getMoveAngle()
        if (movementType === this.myChar.getMoveType() && currentAngle != null && Math.abs(currentAngle - angle) < 0.1) {
            return
        }
        this.myChar.startMove(movementType, angle)
    },

    stopMove() {
        if (this.worldTransitionPending) return
        if (!this.myChar.cancelCombatApproach()) this.myChar.stopMove()
    },

    beginWorldTransition() {
        this.worldTransitionPending = true
        this.worldTransitionVersion++
        this.clearRepeatingSpell()
        this.stopMovementForTeleport()
    },

    stopMovementForTeleport() {
        Controller.cancelHeldMovement()
        Connector.cancelPendingMoveMessage()
        this.myChar?.stopMovementLocally()
    },

    setAction(type: string | null, target: Attackable | null = null) {
        const offensiveSpell = type === CharacterActions.MAGIC_ARROW.name || type === CharacterActions.BURNING_FLAMES.name
        this.offensiveSpellTarget = offensiveSpell ? target : null
        if (offensiveSpell) this.myChar.autoAttackTarget = null
        if (type !== CharacterActions.AUTO_ATTACK.name) {
            this.powerStrikeQueued = false
            this.preciseShotQueued = false
        }
        if (type != null) {
            this.activeAction = CharacterActions.getActionByName(type)
        } else {
            this.activeAction = null
        }

        ActionButtonsManager.setActiveAction(this.activeAction)
        GuiButtonsManager.setActiveAction(this.activeAction)
    },

    castBurningFlames() {
        if (this.isDead.value || this.worldTransitionPending || castingBlocked()) return
        if (!TargetingManager.selectedTarget) TargetingManager.cycleThroughClosestTargets()
        const target = TargetingManager.selectedTarget
        this.clearRepeatingSpell()
        Connector.sendMessage(new CastBurningFlames(target?.id ?? 0, target?.getObjectType() ?? ''))
    },

    toggleRepeatingSpell(action: CharacterAction) {
        if (this.isDead.value || this.worldTransitionPending) return
        if (this.repeatingSpell?.action === action || this.activeAction === action) {
            this.stopActions()
            return
        }

        if (castingBlocked()) return
        const healing = action === CharacterActions.HEALING_SPELL
        if (!healing && !TargetingManager.selectedTarget) TargetingManager.cycleThroughClosestTargets()
        const selected = TargetingManager.selectedTarget
        const targetType = selected?.getObjectType() ?? ''
        const target = healing && targetType !== 'C' ? this.myChar
            : selected && Utils.getAttackTargetByTypeAndId(targetType, selected.id)
        if (!target || (!healing && (target === this.myChar ||
            (targetType === 'C' ? (target as Character).isBot || (target as Character).dead
                : !TargetingManager.isAttackableTarget(target))))) {
            if (!healing) Connector.sendMessage(new CastMagicArrow(selected?.id ?? 0, targetType))
            return
        }
        if (healing && (target as Character).storyPose?.kind === 'groundSeated') return
        if (!healing && !isSpellWeapon(this.myChar.getWeapon()?.weaponCategory)) {
            Connector.sendMessage(new CastMagicArrow(target.id, targetType))
            return
        }

        if (this.repeatingSpell) this.stopActions()
        this.repeatingSpell = {action, target, nextRequestAt: 0}
        ActionButtonsManager.setActiveAction(this.activeAction)
        this.repeatSpell(Date.now(), true)
    },

    repeatSpell(time: number, starting = false) {
        const repeat = this.repeatingSpell
        if (!repeat || this.isDead.value || this.worldTransitionPending) return
        if (castingBlocked()) {
            this.clearRepeatingSpell()
            return
        }

        const healing = repeat.action === CharacterActions.HEALING_SPELL
        const targetType = repeat.target.getObjectType()
        const target = Utils.getAttackTargetByTypeAndId(targetType, repeat.target.id)
        if (!healing && (target !== repeat.target || (targetType === 'C' && (target as Character).dead))) {
            this.clearRepeatingSpell()
            return
        }
        if (!target || this.activeAction === repeat.action || (!starting && this.activeAction) || time < repeat.nextRequestAt) return

        const spell = healing ? HealingSpell : MagicArrow
        const weapon = this.myChar.getWeapon()
        if (this.myChar.mp < spellManaCost(spell.manaCost, MyCombatData.arcaneInterference, weapon?.manaEfficiency)) return
        if (healing) {
            if (time < this.healingSpellCooldownEnd || (target as Character).dead ||
                (target === this.myChar ? this.myChar.hp >= this.myChar.maxHp : target.hpPercent >= 100)) return
        } else if (!isSpellWeapon(weapon?.weaponCategory) || time < this.magicArrowCooldownEnd) {
            return
        }

        // The simulation holds an accepted cast while the caster is moving or lacks range or line of sight.
        repeat.nextRequestAt = time + SPELL_REQUEST_RETRY_DELAY
        Connector.sendMessage(healing ? new CastHealingSpell(target.id) : new CastMagicArrow(target.id, targetType))
    },

    clearRepeatingSpell() {
        if (!this.repeatingSpell) return
        this.repeatingSpell = null
        ActionButtonsManager.setActiveAction(this.activeAction)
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
        if (this.isDead.value || this.worldTransitionPending || this.worldId !== data.worldId
            || this.activeAction !== CharacterActions.AUTO_ATTACK || this.myChar.getMoveAngle() !== null) return

        const target = this.myChar.autoAttackTarget
        if (!target || target !== TargetingManager.selectedTarget || target.id !== data.id || target.getObjectType() !== data.tp) return

        this.myChar.startCombatApproach(target, data.range, this.getAllowedMovementType(data.run ? 'R' : 'W'))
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
        this.myChar.potionUsed()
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
        this.stopActions(true)
    },

    basicDataChange(data) {
        this.setMyCharHp(data.hp)
        this.myChar.basicDataChange(data)
        this.resourceVersion.value++
    },

    die(restartStarterMine = false) {
        if (!this.isDead.value) {
            AudioManager.playDeath()
        }
        this.restartStarterMineOnDeath.value = restartStarterMine
        this.isDead.value = true
        this.respawnAvailableAt.value = Date.now() + 20 * 1000
        this.autoRespawnAt.value = Date.now() + 15 * 60 * 1000
        this.repeatingSpell = null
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

        // Speed change
        if (data.spd1 != null && data.spd2 != null) {
            this.myChar.walkSpeed = data.spd1
            this.myChar.runSpeed = data.spd2

            if (this.myChar.getMoveAngle() == null) {
                return
            }

            if (this.myChar.getMoveType() === 'W') {
                this.myChar.setActualSpeed(this.myChar.walkSpeed)
            } else if (this.myChar.getMoveType() === 'R') {
                this.myChar.setActualSpeed(this.myChar.runSpeed)
            }
        }
    },

    setMyCharHp(hp: number) {
        const percentBeforeChange = (this.myChar.hp / this.myChar.maxHp) * 100
        this.myChar.hp = hp
        this.resourceVersion.value++

        let vibrated = false
        if (this.myChar.hpPercent <= 25) {
            if (percentBeforeChange > 25) {
                AudioManager.playLowHealthWarning()
                this.heartBeatSoundTime = new Date().getTime()

                if (navigator.vibrate) {
                    navigator.vibrate(500)
                    vibrated = true
                }
            } else if (this.myChar.hpPercent < percentBeforeChange) {
                this.heartBeatSoundTime = new Date().getTime()
            }
        }

        if (this.myChar.hpPercent < percentBeforeChange - 5) {
            if (!vibrated && navigator.vibrate) {
                navigator.vibrate(100)
            }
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
        this.clearRepeatingSpell()
        MyPlayer.myChar.autoAttackTarget = null
        if (this.activeAction === CharacterActions.MAGIC_ARROW || this.activeAction === CharacterActions.HEALING_SPELL ||
            this.activeAction === CharacterActions.BURNING_FLAMES) this.setAction(null)
        this.clearPowerStrikeQueued()
        this.clearPreciseShotQueued()
        MyPlayer.myChar.cancelCombatApproach()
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
