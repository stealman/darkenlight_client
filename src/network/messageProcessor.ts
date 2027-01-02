import { worldMessageHandlers } from './worldMessageHandlers'
import {AffectGroups} from '@/data/affects'
import { Vector3 } from '@babylonjs/core'
import { HealingSpellEffect } from '@/babylon/gfx/healingSpellEffect'
import {ActivityLogManager} from '@/data/activityLogManager'
import {getDamageColor, getMonsterDangerColor, getRelationColor} from '@/gui/combatColors'
import {formatCombatLogAmount, getAttackDamageLogText, getDamagePositionSuffix} from '@/gui/combatText'

import { OverlayManager } from '@/gui/overlay/overlayManager'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import type { Monster } from '@/babylon/monsters/monster'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { Renderer } from '@/babylon/scene/renderer'
import { Lights } from '@/babylon/scene/lights'
import { TerrainManager } from '@/babylon/world/terrainManager'
import { GMSpawns } from '@/gm/GmSpawns'
import { MyPlayer } from '@/data/myPlayer'
import { FightSplatsRenderer } from '@/babylon/world/fightSplatsRenderer'
import { GameManager } from '@/GameManager'
import { CharacterManager } from '@/babylon/character/characterManager'
import { AffectGroupData, MonsterSpawnData, AttackableBasicTO, AttackableCombatTO, AutoAttackMessage, AutoAttackResultMessage, CharacterCampingMessage, HealerTreatmentMessage, HealingSpellCastMessage, MagicArrowCastMessage, CombatApproachMessage, CharacterCraftingMessage, CharacterCraftingResultMessage, CharacterGatheringMessage, CharacterGatheringResultMessage, CharacterRestingMessage, GoldChangeMessage, EffectDamageMessage, HealingMessage, HealingResultMessage, PlaySoundMessage, PotionUsedMessage, PubliclyVisibleAffectData, TextMessage, CraftingInitMenuData, GMItemCodebookItem, GMWorldSettingsData, GMWorldsData, GMWorldMapImageData, GMWorldBiomeTreesChangedData, GMStaticDeleteInfoData, GMNpcDetailsData, GMBotDetailsData, GMExistingBotsData, GuestCharacterNameCheckData, AccountCharacterNameCheckData, PlayerRegistrationData, NpcUseData, BankStateData, ContainerStateData, SkillSetTO, PowerStrikeQueueStateMessage, PreciseShotQueueStateMessage, PushThroughMessage, MonsterDangerChangedData } from '@/network/messageIfs'
import { GroundItemsManager } from '@/babylon/world/groundItemsManager'
import { InventoryManager } from '@/data/inventoryManager'
import { GoldManager } from '@/gui/goldManager'
import { OnScreenMessageManager } from '@/gui/onScreenMessageManager'
import { getLocale, t } from '@/i18n'
import type { AutoAttackRetargetMessage, BurningFlamesCastMessage, CharacterSpeechData, MonsterAggroChangedData, MonsterAttackMessage, MonsterSkillCastData } from '@/network/messageIfs'
import { CraftingManager } from '@/data/crafting/craftingManager'
import { AudioManager } from '@/babylon/audio/audioManager'
import { NpcManager } from '@/babylon/npc/npcManager'
import {NpcInteractionManager} from '@/data/npcInteractionManager'
import {GMManager} from '@/gm/GM'
import {BankManager} from '@/data/bankManager'
import {ContainerManager} from '@/data/containerManager'
import { TargetingManager } from '@/gui/targettingManager'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import {PartyManager} from '@/data/partyManager'
import { Utils } from '@/utils/utils'
import { MiniMap } from '@/utils/minimap'
import { MonsterCatalog } from '@/data/monsterCatalog'
import { StoryManager } from '@/data/storyManager'
import { coverWorld, worldLoading } from '@/gui/worldLoading'
import { WorldDataManager } from '@/data/worldDataManager'
import { WorldAreaManager } from '@/data/worldAreaManager'
import type { CharacterTeleportData } from '@/network/messageIfs'
import { EquipManager } from '@/babylon/item/equipManager'

function applyMonsterDanger(monster: Monster, data: Pick<MonsterSpawnData, 'skulls' | 'powerRatio'>) {
    monster.skulls = data.skulls ?? 0
    monster.dangerColor = data.powerRatio == null ? undefined : getMonsterDangerColor(data.powerRatio)
}

export const MessageProcessor = {

    async processResponse(response) {
        let starting = false
        let staticChangesPending = false
        for (const element of response) {
            const msg = element
            if (staticChangesPending && msg.t !== 15 && msg.t !== 16) {
                WorldRenderer.renderWorld()
                staticChangesPending = false
            }
            switch (msg.t) {
                case 128: MyPlayer.showTeleportPrompt(msg.d); break
                case 126: MyPlayer.receiveCampfireWait(msg.d); break
                case 120: NpcInteractionManager.processSellResult(msg.d); break
                case 129: NpcInteractionManager.processRecyclingResult(msg.d); break
                case 121: NpcInteractionManager.processPurificationResult(msg.d); break
                case 122: NpcInteractionManager.processEnchantingResult(msg.d); break
            case 127: NpcInteractionManager.processEssenceMergeResult(msg.d); break
                case 123: this.processMonsterSkillCast(msg.d); break
                case 124: NpcManager.applyNpcActivity(msg.d); break
                case 118: this.processMonsterAggroChanged(msg.d); break
                case 119: this.processBurningFlames(msg.d); break
                case 117: this.processAutoAttackRetarget(msg.d); break
                case 116:
                    if (msg.d.worldId === MyPlayer.worldId) {
                        const miningAvailable = StoryManager.oreMiningAvailable
                        if (StoryManager.receiveNpcQuestState(msg.d)) {
                            StaticsManager.refreshSpiderNests()
                            StaticsManager.refreshTrashPiles()
                            Lights.invalidateStaticShadowMaps()
                            const nest = msg.d.nestDestroyed
                            if (nest && typeof nest === 'object') StaticsManager.showMineNestDestruction(nest)
                        }
                        if (miningAvailable !== StoryManager.oreMiningAvailable && Lights.indoor && MyPlayer.myChar
                            && !MyPlayer.worldTransitionPending && WorldRenderer.block1) WorldRenderer.renderWorld()
                        MiniMap.updateMiniMap()
                    }
                    break
                case 115: NpcInteractionManager.processNpcConversation(msg.d); break
                case 114: StoryManager.showPassageRestriction(msg.d); break
                case 113:
                    StoryManager.receiveConversation(msg.d)
                    if (!msg.d && StoryManager.escapeQuestCompleted.value) ActionButtonsManager.finishIntro()
                    break
                case 112: StoryManager.receiveEscapeQuestObjectives(msg.d); break
                case 111: CharacterManager.receiveStoryPose(msg.d); break
                case 110: StoryManager.receiveEscapeQuestProgress(msg.d); break
                case 109: StoryManager.receiveAwakeningResult(msg.d); break
                case 108: this.processStoneObstacleMoved(msg.d); break
                case 104: this.processMagicArrow(msg.d); break
                case 105: this.processHealingSpell(msg.d); break
                case 106: this.processHealerTreatment(msg.d); break
                case 107: this.processGroundCoverChange(msg.d); break
                case 103: CharacterManager.receivePickup(msg.d); break
                case 102: this.processWorldAreasChanged(msg.d); break
                case 101: ActivityLogManager.receive(msg.d); break
                case 99: MonsterCatalog.receive(msg.d); break
                case 98:
                    this.processMonsterDangerChanged(msg.d)
                    break
                case 97:
                    OverlayManager.addMonsterAggroAlert(msg.d)
                    break
                case 95: {
                    const speech: CharacterSpeechData = msg.d
                    const text = speech.localized ? speech.localized[getLocale()] || t(speech.text) : speech.text
                    OverlayManager.addSpeech({...speech, text})
                    break
                }
                case 94:
                    if (MyPlayer.myCharRef.value) MyPlayer.myCharRef.value.monsterKnowledge = msg.d
                    break
                case 92:
                    if (MyPlayer.myChar) ActivityLogManager.partyChanged(PartyManager.state.value, msg.d, MyPlayer.myChar.id)
                    if (PartyManager.state.value && !msg.d) AudioManager.playPartyLeave()
                    if (PartyManager.receiveState(msg.d)) AudioManager.playPartyJoin()
                    break
                // 93 retired: party invitation dialog.
                case 125: PartyManager.receiveMemberDetails(msg.d); break
                case 96: {
                    const sheep = MonsterManager.monsters.get(msg.d.id)
                    if (sheep) sheep.woolReadyAt = Date.now() + msg.d.cooldown
                    break
                }
                case 2: starting = await this.loginResponse(msg.d) || starting; break
                case 3: {
                    const added = this.addMonster(msg.d)
                    if (starting && added) await added
                    break
                }
                case 4: this.monsterMove(msg.d); break
                case 5: {
                    const added = this.addCharacter(msg.d)
                    if (starting) await added
                    break
                }
                case 6: this.charMove(msg.d); break
                case 7:
                    if (GameManager.started && MyPlayer.myChar && MyPlayer.worldId !== msg.d.id) {
                        MyPlayer.beginWorldTransition()
                        await coverWorld(msg.d)
                    }
                    this.processWorldData(msg.d)
                    break
                case 8: this.removeMonster(msg.d); break
                case 9: this.processWorldChunkData(msg.d, !starting); break
                case 10: this.monsterMoveStop(msg.d); break
                case 11: this.processWorldChangedData(msg.d); break
                case 12: this.charMoveDesynced(msg.d); break
                case 13: this.processAddTree(msg.d); break
                case 14: this.processRemoveTree(msg.d); break
                case 15:
                    this.processAddStaticObject(msg.d)
                    staticChangesPending = true
                    break
                case 16:
                    this.processRemoveStaticObject(msg.d)
                    staticChangesPending = true
                    break
                case 17: this.processCharacterAttack(msg.d); break
                case 18: this.processMonsterAttack(msg.d); break
                case 19: this.processCharacterAttackFinished(msg.d); break
                case 20: this.processMonsterAttackFinished(msg.d); break
                case 21: this.processAddFightSplats(msg.d); break
                case 22: this.processLoggedFromAnotherDevice(); break
                case 23: this.removeCharacter(msg.d); break
                case 24: this.processCharAutoAttackBroken(msg.d); break
                case 25: this.processCharBasicData(msg.d); break
                case 26: this.processMonsterBasicData(msg.d); break
                case 27: this.processCharacterHealing(msg.d); break
                case 28: this.processCharacterActionChange(msg.d); break
                case 29: this.processCharacterHealingFinished(msg.d); break
                case 30: this.processCharacterEquipSetChange(msg.d); break
                case 31: this.processAddGroundItem(msg.d); break
                case 32: this.processRemoveGroundItem(msg.d); break
                case 33: this.processAddItemsToInventory(msg.d); break
                case 34: this.processRemoveItemsFromInventory(msg.d); break
                case 35: this.processGoldChange(msg.d); break
                case 36: this.processChangeItemsInInventory(msg.d); break
                case 37: this.processCharacterGathering(msg.d); break
                case 38: this.processCharacterGatheringFinished(msg.d); break
                case 39: this.processPotionUsed(msg.d); break
                case 40: this.processCharacterCamping(msg.d); break
                case 41: this.processTextMessage(msg.d); break
                case 42: this.processCharacterStopAction(msg.d); break
                case 43: this.processCharacterResting(msg.d); break
                case 44: this.processCharacterAffectGroupChange(msg.d); break
                case 45: this.processPubliclyVisibleAffectChange(msg.d); break
                case 46: this.processEffectDamage(msg.d); break
                case 47: this.processCharCombatData(msg.d); break
                case 48: this.processCraftingMenu(msg.d); break
                case 49: this.processCharacterCrafting(msg.d); break
                case 50: this.processPlaySound(msg.d); break
                case 51: await this.addNpc(msg.d); break
                case 52: this.removeNpc(msg.d); break
                case 53: this.npcMove(msg.d); break
                case 54: this.npcMoveStop(msg.d); break
                case 55: this.processNpcUse(msg.d); break
                case 56: this.processGMNpcDetails(msg.d); break
                case 57: this.processCharacterCraftingFinished(msg.d); break
                case 58: this.processBankState(msg.d); break
                case 83: this.processContainerState(msg.d); break
                case 84: this.processGMStaticDeleteInfo(msg.d); break
                case 85: this.processFoggyAreaChanged(msg.d); break
                case 86: this.processAddEquipmentDecoration(msg.d); break
                case 87: this.processRemoveEquipmentDecorations(msg.d); break
                case 88: this.processGMBotDetails(msg.d); break
                case 89: await this.processCharacterNameChanged(msg.d); break
                case 90: this.processGMExistingBots(msg.d); break
                case 91: this.processPushThrough(msg.d); break
                case 59: this.processCharacterDeath(msg.d); break
                case 66: this.processCharacterCombatApproach(msg.d); break
                case 60: {
                    const preparation = this.processCharacterTeleport(msg.d)
                    if (preparation) await preparation
                    break
                }
                case 61: this.processCharacterRespawn(msg.d); break
                case 62: this.processGMWorlds(msg.d); break
                case 63: this.processGMItemCodebook(msg.d); break
                case 64: this.processCharacterSkillSetChange(msg.d); break
                case 67: this.processGuestCharacterNameCheck(msg.d); break
                case 68: this.processPlayerRegistration(msg.d); break
                case 69: this.processAccountCharacterSetupRequired(); break
                case 70: this.processAccountCharacterNameCheck(msg.d); break
                case 72: this.processPowerStrikeQueueState(msg.d); break
                case 74: this.processPreciseShotQueueState(msg.d); break
                case 75: this.processDayNightCycle(msg.d); break
                case 76: this.processGMWorldSettings(msg.d); break
                case 77: this.processGMWorldMapImage(msg.d); break
                case 78: this.processBiomeChanged(msg.d); break
                case 79: this.processGMWorldBiomeTreesChanged(msg.d); break
                case 80: this.processAddBuilding(msg.d); break
                case 81: this.processRemoveBuilding(msg.d); break
                case 82: this.processBuildingDoorState(msg.d); break
                case 1003: this.processGMAllSpawns(msg.d); break
                case 1004: this.processGMSpawnChange(msg.d); break
                case 1005: GMSpawns.receiveSpawnStatuses(msg.d); break
                default:
                    console.log('Unknown message type: ' + msg.t)
                    break
            }
        }
        if (staticChangesPending) WorldRenderer.renderWorld()
        if (starting) {
            await GameManager.startGame()
            window.dispatchEvent(new Event('game:started'))
            StoryManager.onWorldReady()
            console.log('Game started')
        }
    },

    async loginResponse(data) {
        if (data.message) {
            window.dispatchEvent(new CustomEvent('game:login-error', {detail: {message: data.message}}))
            window.dispatchEvent(new Event('game:login-failed'))
        } else if (data.char) {
            await GameManager.initializeCharacter(data.char)
            return true
        }
        return false
    },

    addMonster(data: MonsterSpawnData) {
        MonsterCatalog.get(data.tp)
        const added = MonsterManager.addMonster(data.id, data.tp, { x: data.x, z: data.z }, Number(data.hpp),
            data.mv, data.paf, data.role, data.alignment, data.guard, data.huntable === true, data.weaponModelId, data.hasAggro === true)
        const monster = MonsterManager.monsters.get(data.id)
        if (monster) {
            monster.woolReadyAt = Date.now() + (data.woolCooldown ?? 0)
            applyMonsterDanger(monster, data)
            monster.aggroOnYou = data.aggroOnYou === true
            monster.aggroCharacterId = data.aggroCharacterId
        }
        return added
    },

    processMonsterDangerChanged(data: MonsterDangerChangedData) {
        if (data.worldId !== MyPlayer.worldId) return
        for (const entry of data.monsters) {
            const monster = MonsterManager.monsters.get(entry.id)
            if (monster) applyMonsterDanger(monster, entry)
        }
    },

    processMonsterSkillCast(data: MonsterSkillCastData) {
        if (data.worldId !== MyPlayer.worldId) return
        const caster = MonsterManager.monsters.get(data.id) ?? NpcManager.guards.get(data.id)
        if (!caster || !caster.insideView) return
        if (data.skill === 'bloodLust') AudioManager.playBloodLustSound(caster.pos)
        ActivityLogManager.add(t('activityLog.monsterSkill', {
            caster: caster.getName(), skill: t(`affects.${data.skill}Name`),
        }), undefined, undefined, {combat: true})
    },

    processMonsterAggroChanged(data: MonsterAggroChangedData) {
        if (data.worldId !== MyPlayer.worldId) return
        const monster = MonsterManager.monsters.get(data.id)
        if (!monster) return
        monster.aggroOnYou = data.aggroOnYou
        monster.aggroCharacterId = data.aggroCharacterId
        monster.model.setHasAggro(data.hasAggro)
    },

    monsterMove(data) {
        MonsterManager.monsterMove(data)
    },

    async addCharacter(data) {
        await CharacterManager.addCharacter(data)
    },

    processPlayerRegistration(data: PlayerRegistrationData) {
        window.dispatchEvent(new CustomEvent('game:player-registration', {detail: data}))
    },

    processAccountCharacterSetupRequired() {
        window.dispatchEvent(new Event('game:account-character-setup-required'))
    },

    processAccountCharacterNameCheck(data: AccountCharacterNameCheckData) {
        window.dispatchEvent(new CustomEvent('game:account-character-name-check', {detail: data}))
    },

    processDayNightCycle(data) {
        Lights.synchronizeDayNightCycle(data)
    },

    processGuestCharacterNameCheck(data: GuestCharacterNameCheckData) {
        window.dispatchEvent(new CustomEvent('game:guest-character-name-check', {detail: data}))
    },

    async addNpc(data) {
        await NpcManager.addNpc(data)
    },

    removeNpc(data) {
        NpcManager.removeNpc(data.id)
    },

    npcMove(data) {
        NpcManager.npcMove(data)
    },

    npcMoveStop(data) {
        NpcManager.npcMoveStop(data)
    },

    processNpcUse(data: NpcUseData) {
        NpcInteractionManager.processNpcUse(data)
    },

    processBankState(data: BankStateData) {
        BankManager.replaceState(data)
    },

    processContainerState(data: ContainerStateData) {
        ContainerManager.replaceState(data)
    },

    processGMNpcDetails(data: GMNpcDetailsData) {
        GMManager.processNpcDetails(data)
    },

    processGMBotDetails(data: GMBotDetailsData) {
        GMManager.processBotDetails(data)
    },

    processGMExistingBots(data: GMExistingBotsData) {
        GMManager.processBotStatuses(data)
    },

    async processCharacterNameChanged(data: {id: number, name: string, gender?: 'M' | 'F'}) {
        await CharacterManager.changeCharacterName(data.id, data.name, data.gender)
    },

    removeCharacter(data) {
        CharacterManager.removeCharacter(data)
    },

    charMove(data) {
        CharacterManager.charMove(data)
    },

    charMoveDesynced(data) {
        // If received my own move, it is desync - take position
        if (data[0] === MyPlayer.myChar.id) {
            console.log('Desync')
            MyPlayer.myChar.pos.x = data[1]
            MyPlayer.myChar.pos.z = data[2]
            MyPlayer.myChar.logicYpos = Utils.calculateCharacterYPos(data[1], data[2], MyPlayer.myChar.getBoxSize())
            MyPlayer.myChar.setMoveAngle(data[3])
            MyPlayer.myChar.setActualSpeed(data[4])
        }
    },
    ...worldMessageHandlers,

    removeMonster(data) {
        if (data.dead && data.killerIsCharacter && data.killer === MyPlayer.myChar.id) {
            const target = MonsterManager.monsters.get(data.id) || NpcManager.guards.get(data.id)
            const color = getRelationColor(target?.getRelationToMyPlayer() || 'NEUTRAL')
            const name = this.combatLogName(data.id, true)
            const text = t('activityLog.kill', {name})
            const offset = text.lastIndexOf(name)
            ActivityLogManager.addKill(data.id, text, {
                before: text.slice(0, offset), name, after: text.slice(offset + name.length), color,
            })
        }
        MonsterManager.removeMonster(data.id, data.dead)
    },

    processPushThrough(data: PushThroughMessage) {
        CharacterManager.pushThrough(data)
    },

    monsterMoveStop(data) {
        MonsterManager.monsterMoveStop(data)
    },

    processGMWorldBiomeTreesChanged(data: GMWorldBiomeTreesChangedData) {
        GMManager.consumeWorldBiomeTreesChanged(data)
    },

    processCharacterAttack(data: AutoAttackMessage) {
        if (data.id === MyPlayer.myChar?.id) {
            ActivityLogManager.rememberAttackWeapon(MyPlayer.myChar.getWeapon())
            ActivityLogManager.lastAttackSkillName = data.ps ? t('skills.weapons.powerStrike') : data.prs ? t('skills.weapons.preciseShot') : ''
        }
        CharacterManager.startAutoAttack(data)
    },

    processCharacterCombatApproach(data: CombatApproachMessage) {
        MyPlayer.startCombatApproach(data)
    },

    processAutoAttackRetarget(data: AutoAttackRetargetMessage) {
        if (data.worldId !== MyPlayer.worldId || MyPlayer.worldTransitionPending || TargetingManager.selectionClearedByClick) return

        const selected = TargetingManager.selectedTarget
        if (selected && (selected.getObjectType() !== 'M' || selected.id !== data.killedId)) return

        const target = Utils.getAttackTargetByTypeAndId('M', data.targetId)
        if (target) TargetingManager.setSelectedTarget(target, false)
    },

    combatLogName(id: number, monster: boolean): string {
        if (!monster) return (id === MyPlayer.myChar.id ? MyPlayer.myChar : CharacterManager.characters.get(id))?.getName() || t('common.unknownCharacter')
        // Death/removal can precede the finishing attack result.
        const entity = MonsterManager.monsters.get(id) || NpcManager.guards.get(id)
            || Array.from(MonsterManager.killedMonsters).find(mob => mob.id === id)
        return entity?.getName() || t('common.unknownMonster')
    },

    logAttack(data: AutoAttackResultMessage, monsterAttacker: boolean, spellName?: string) {
        const mine = !monsterAttacker && data.id === MyPlayer.myChar.id
        const incoming = data.tp === 'C' && data.tgt === MyPlayer.myChar.id
        if (!mine && !incoming) return
        const hit = data.res.h === 'h'
        const value = hit ? getAttackDamageLogText(data.res) + getDamagePositionSuffix(data.res.a, data.res.v) : ''
        const drain = hit && mine && data.res.ld ? ` +${formatCombatLogAmount(data.res.ld)} HP` : undefined
        const result = data.res.h === 'm' ? t('common.miss') : data.res.h === 'b' ? t('common.blocked') : value + (drain ?? '')
        const baseText = t(mine ? 'activityLog.outgoing' : 'activityLog.incoming', {name: mine ? this.combatLogName(data.tgt, data.tp === 'M') : this.combatLogName(data.id, monsterAttacker), result})
        const weapon = mine && !spellName ? ActivityLogManager.lastAttackWeaponName || MyPlayer.myChar.getWeapon()?.name || t('activityLog.unarmed') : ''
        const skill = spellName ?? (mine ? ActivityLogManager.lastAttackSkillName : '')
        const description = [skill, weapon].filter(Boolean).join(', ')
        const text = description ? `${baseText} (${description})` : baseText
        const offset = baseText.lastIndexOf(result)
        ActivityLogManager.add(text, hit ? getDamageColor(data.res.q, incoming ? '#ff2020' : '#f08f56') : undefined, undefined, {
            combat: true,
            negative: incoming && hit && data.res.d > 0,
            damage: hit ? {before: text.slice(0, offset), value, drain, after: text.slice(offset + result.length), heightBlocks: data.res.v} : undefined,
        })
        if (mine && hit && data.tp === 'M') ActivityLogManager.flushKill(data.tgt)
    },

    processCharacterAttackFinished(data: AutoAttackResultMessage) {
        this.logAttack(data, false)
        CharacterManager.finishAutoAttack(data)
    },

    processMagicArrow(data: MagicArrowCastMessage) {
        const player = MyPlayer.myChar
        if (!player || data.worldId !== MyPlayer.worldId) return
        if (data.event.phase === 'cancel') {
            if (data.id === player.id) MyPlayer.magicArrowCooldownEnd = 0
            return
        }
        const caster = player.id === data.id ? player : CharacterManager.characters.get(data.id)
        const event = data.event
        if (event.phase === 'charge') {
            if (caster === player) {
                MyPlayer.magicArrowCooldownDuration = event.cooldown
                MyPlayer.magicArrowCooldownEnd = Date.now() + event.cooldown
            }
            caster?.startMagicArrow(event.x, event.z, event.duration)
            return
        }

        const target = Utils.getAttackTargetByTypeAndId(data.tp, data.tgt, true)
        if (event.phase === 'release') {
            const height = (target?.getModelHeight() ?? 1.8) * 0.63
            const destination = new Vector3(event.x, event.y + height, event.z)
            caster?.releaseMagicArrow(destination, target, event.flightMs)
            return
        }
        this.processOffensiveSpellHit({...data, res: event.res}, target, caster, t('skills.magic.magicArrow'), true)
    },

    processBurningFlames(data: BurningFlamesCastMessage) {
        const player = MyPlayer.myChar
        if (!player || data.worldId !== MyPlayer.worldId) return
        const caster = player.id === data.id ? player : CharacterManager.characters.get(data.id)
        const {event} = data
        if (event.phase === 'charge') {
            caster?.startBurningFlames(event.x, event.z, event.duration)
            return
        }
        const target = Utils.getAttackTargetByTypeAndId(data.tp, data.tgt, true)
        if (event.phase === 'apply') {
            caster?.finishBurningFlames()
            const local = caster === player || target === player
            const position = target?.pos ?? caster?.pos
            if (local || position) AudioManager.playBurningFlamesSound(Renderer.scene, local ? undefined : position)
            return
        }
        this.processOffensiveSpellHit({...data, res: event.res}, target, caster, t('actions.burningFlamesName'), false)
    },

    processOffensiveSpellHit(data: AutoAttackResultMessage, target: ReturnType<typeof Utils.getAttackTargetByTypeAndId>,
                             caster: ReturnType<typeof CharacterManager.characters.get>, name: string, directImpact: boolean) {
        this.logAttack(data, false, name)
        if (!target) return
        const player = MyPlayer.myChar
        const {res} = data
        if (directImpact && res.h === 'h') {
            target.onDirectHit?.(res, caster?.pos)
            AudioManager.playSpellImpactSound(Renderer.scene, target === player ? undefined : target.pos)
        }
        target.hpPercent = res.tgt.hpp
        if (target === player) {
            MyPlayer.setMyCharHp(res.tgt.hp)
            if (caster) OverlayManager.addMyCharDamageNumber(caster, res.d, res.h, res.q)
        } else if (caster === player) {
            if (data.tp === 'M') OverlayManager.addMonsterDamageNumber(data.tgt, res.d, res.h, res.q)
            else OverlayManager.addCharacterDamageNumber(data.tgt, res.d, res.h, res.q)
        }
    },

    processHealingSpell(data: HealingSpellCastMessage) {
        const player = MyPlayer.myChar
        if (!player || data.worldId !== MyPlayer.worldId) return
        if (data.event.phase === 'cancel') {
            if (data.id === player.id) MyPlayer.healingSpellCooldownEnd = 0
            return
        }
        const caster = player.id === data.id ? player : CharacterManager.characters.get(data.id)
        const event = data.event
        if (event.phase === 'charge') {
            if (caster === player) {
                MyPlayer.healingSpellCooldownDuration = event.cooldown
                MyPlayer.healingSpellCooldownEnd = Date.now() + event.cooldown
            }
            caster?.startHealingSpell(event.x, event.z, data.targetId === data.id, event.duration)
            return
        }

        caster?.finishHealingSpell()
        const target = player.id === data.targetId ? player : CharacterManager.characters.get(data.targetId)
        if (target) target.hpPercent = event.hpPercent
        if (target?.insideView || target === player || (!target && caster === player)) {
            const position = target?.pos ?? new Vector3(event.x, event.y, event.z)
            this.playHealingEffect(position, target === player)
        }
        if (target === player) OverlayManager.addMyCharDamageNumber(caster ?? player, -event.amount, 'h')
        else if (caster === player && target) OverlayManager.addCharacterDamageNumber(target.id, -event.amount)
        this.logHealing(data.id === data.targetId ? null : data.id, data.targetId, 'C', event.amount)
    },

    processHealerTreatment(data: HealerTreatmentMessage) {
        const player = MyPlayer.myChar
        if (!player || data.worldId !== MyPlayer.worldId) return
        const target = data.id === player.id ? player : CharacterManager.characters.get(data.id)
        if (target && (target === player || target.insideView)) this.playHealingEffect(target.pos, target === player)
    },

    playHealingEffect(position: Vector3, local: boolean) {
        AudioManager.playSpellHealingSound(Renderer.scene, local ? undefined : position)
        new HealingSpellEffect(Renderer.scene, feet => feet.copyFrom(position), 'bloom')
    },

    processMonsterAttack(data: MonsterAttackMessage) {
        MonsterManager.autoAttack(data)
    },

    processMonsterAttackFinished(data: AutoAttackResultMessage) {
        this.logAttack(data, true)
        MonsterManager.autoAttackFinished(data)
    },

    processAddFightSplats(data) {
        FightSplatsRenderer.consumeSplats(data)
    },

    processCharAutoAttackBroken(data) {
        CharacterManager.autoAttackBroken(data)
    },

    processLoggedFromAnotherDevice() {
        console.log('Logged from another device')
        window.dispatchEvent(new CustomEvent('game:application-error', {detail: {message: 'Byli jste odhlášeni, protože jste se přihlásili z jiného zařízení.'}}))
        window.dispatchEvent(new Event('game:session-ended'))
    },

    processCharBasicData(data: AttackableBasicTO) {
        CharacterManager.basicDataChange(data)
    },

    processCharacterDeath(data: {id: number, restartStarterMine?: true}) {
        CharacterManager.characterDied(data.id, data.restartStarterMine)
    },

    processCharacterTeleport(data: CharacterTeleportData) {
        const own = MyPlayer.myChar && data.id === MyPlayer.myChar.id
        const coverDeparture = own && data.departure && data.entryAreaId !== undefined && GameManager.started
        if (coverDeparture || (own && !data.departure && !MyPlayer.worldTransitionPending)) MyPlayer.beginWorldTransition()
        CharacterManager.characterTeleported(data)
        if (coverDeparture) {
            return coverWorld({id: MyPlayer.worldId, entryAreaId: data.entryAreaId ?? undefined, areas: WorldAreaManager.index.areas})
        }
        if (!own || data.departure) return

        const covered = worldLoading.value
        const version = MyPlayer.worldTransitionVersion
        const scene = Renderer.scene
        const prepareArrival = () => {
            if (version !== MyPlayer.worldTransitionVersion) return
            // Terrain and entity chunks precede the arrival. Rebuild from the
            // final position while the destination is still under the loading screen.
            if (covered) Renderer.prepareGameView()
            WorldRenderer.renderWorld()
            const outdoorView = covered && !Lights.indoor ? TerrainManager.outdoorTerrain?.trackViewDraws() : undefined
            let warming = false
            const afterRender = scene.onAfterRenderObservable
            const arrivalObserver = afterRender.add(() => {
                if (version !== MyPlayer.worldTransitionVersion) {
                    outdoorView?.dispose()
                    afterRender.remove(arrivalObserver)
                    return
                }
                if (Lights.indoor && TerrainManager.cavernTerrain?.isReadyAt(data.x, data.z) === false) return
                if (covered && (
                    (Lights.indoor && !TerrainManager.currentCavern?.isVisibleTerrainReady())
                    || outdoorView?.isReady() === false
                    || EquipManager.pendingModels.size > 0
                )) return
                if (warming) return
                if (covered && Lights.destinationShadersPending) {
                    warming = true
                    void Lights.warmUpDestinationShaders()
                        .catch(error => console.warn('Destination shader warm-up failed', error))
                        .finally(() => { warming = false })
                    return
                }
                outdoorView?.dispose()
                afterRender.remove(arrivalObserver)
                MyPlayer.stopMovementForTeleport()
                MyPlayer.worldTransitionPending = false
                MiniMap.updateMiniMap()
                if (covered) worldLoading.value = false
                StoryManager.onWorldReady()
            })
        }
        const terrainLoad = covered ? WorldDataManager.terrainRenderLoad : undefined
        if (terrainLoad) return terrainLoad.ready.then(prepareArrival)
        prepareArrival()
    },

    processGMWorlds(data: GMWorldsData) {
        GMManager.consumeTeleportWorlds(data)
    },

    processGMItemCodebook(data: GMItemCodebookItem[]) {
        GMManager.consumeItemCodebook(data)
    },

    processGMStaticDeleteInfo(data: GMStaticDeleteInfoData) {
        GMManager.consumeStaticDeleteInfo(data)
    },

    processGMWorldSettings(data: GMWorldSettingsData) {
        GMManager.consumeWorldSettings(data)
    },

    processGMWorldMapImage(data: GMWorldMapImageData) {
        GMManager.consumeWorldMapImage(data)
    },

    processCharacterRespawn(data: {id: number}) {
        CharacterManager.characterRespawned(data.id)
    },

    processCharCombatData(data: AttackableCombatTO) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.combatDataChange(data)
        }
    },

    processCraftingMenu(data: CraftingInitMenuData) {
        CraftingManager.processCraftingMenu(data)
    },

    processMonsterBasicData(data: AttackableBasicTO) {
        MonsterManager.basicDataChange(data)
    },

    processCharacterHealing(data: HealingMessage) {
        CharacterManager.startHealing(data)
    },

    processCharacterActionChange(data: {type: string | null, tgt?: number, tp?: string}) {
        const target = data.tp && data.tgt != null
            ? Utils.getAttackTargetByTypeAndId(data.tp, data.tgt) : null
        MyPlayer.setAction(data.type, target)
    },

    processPowerStrikeQueueState(data: PowerStrikeQueueStateMessage) {
        MyPlayer.setPowerStrikeQueued(data.q === true)
    },

    processPreciseShotQueueState(data: PreciseShotQueueStateMessage) {
        MyPlayer.setPreciseShotQueued(data.q === true)
    },

    logHealing(source: number | null, target: number, type: string, amount: number) {
        const myId = MyPlayer.myChar?.id
        if (!(amount > 0) || myId === undefined || (source !== myId && !(type === 'C' && target === myId))) return
        const key = source === myId ? 'activityLog.healOutgoing' : source === null ? 'activityLog.healSelf' : 'activityLog.healIncoming'
        const value = String(Math.max(1, Math.floor(amount)))
        const text = t(key, {name: this.combatLogName(source === myId ? target : source ?? target, source === myId && type === 'M'), amount: value})
        const offset = text.lastIndexOf(value)
        ActivityLogManager.add(text, '#20ff20', undefined, {
            damage: {before: text.slice(0, offset), value, after: text.slice(offset + value.length)},
        })
    },

    processCharacterHealingFinished(data: HealingResultMessage) {
        this.logHealing(data.id, data.tgt, data.tp, data.res.hp)
        CharacterManager.finishHealing(data)
    },

    processCharacterEquipSetChange(data) {
        CharacterManager.equipSetChange(data)
    },

    processAddGroundItem(data) {
        GroundItemsManager.addItems(data)
    },

    processRemoveGroundItem(data) {
        GroundItemsManager.removeItems(data)
    },

    processAddItemsToInventory(data) {
        InventoryManager.addItemsToInventory(data)
        const changedItemIds = Array.isArray(data) ? data.map((item: any) => item?.id) : []
        this.emitInventoryUpdated('add', changedItemIds)
    },

    processRemoveItemsFromInventory(data) {
        InventoryManager.removeItemsFromInventory(data)
        this.emitInventoryUpdated('remove', data)
    },

    processChangeItemsInInventory(data) {
        InventoryManager.changeItemsInInventory(data)
        const changedItemIds = Array.isArray(data) ? data.map((item: any) => item?.id) : []
        this.emitInventoryUpdated('change', changedItemIds)
    },

    processGoldChange(data: GoldChangeMessage) {
        GoldManager.setMyGold(data.em)
        if (data.ch < 0) {
            AudioManager.playSpendGoldSound()
        } else if (data.ch > 0 && MyPlayer.myChar) {
            AudioManager.playCollectGoldSound()
            OverlayManager.addCharacterGoldGainNumber(MyPlayer.myChar, data.ch)
        }
    },

    processCharacterGathering(data: CharacterGatheringMessage) {
        CharacterManager.startGathering(data)
    },

    processCharacterGatheringFinished(data: CharacterGatheringResultMessage) {
        if (data.id === MyPlayer.myChar.id && data.g > 0 && data.q > 0) {
            const item = InventoryManager.getResourceItemsByType(data.g)[0]
            if (item) ActivityLogManager.add(t('activityLog.pickup', {item: item.name || '?', quantity: data.q}))
        }
        CharacterManager.finishGathering(data)
    },

    processTextMessage(data: TextMessage) {
        OnScreenMessageManager.addMessage(t(data.txt, data.params), data.sev)
    },

    processPlaySound(data: PlaySoundMessage) {
        if (data.id !== MyPlayer.myChar.id) {
            return
        }

        AudioManager.playSoundByName(data.sound)
    },

    processPotionUsed(data: PotionUsedMessage) {
        if (data.tp === 'C' && data.id === MyPlayer.myChar?.id && ['HP', 'MP', 'ST'].includes(data.add)) {
            const value = String(Math.max(0, Math.floor(data.val)))
            const text = t(`activityLog.potion${data.add}`, {amount: value})
            const offset = text.lastIndexOf(value)
            ActivityLogManager.add(text, data.add === 'HP' ? '#20ff20' : undefined, undefined, {
                combat: false,
                damage: data.add === 'HP' ? {before: text.slice(0, offset), value, after: text.slice(offset + value.length)} : undefined,
            })
        }
        if (data.tp === 'C') {
            CharacterManager.potionUsed(data)
        }
    },

    processCharacterCamping(data: CharacterCampingMessage) {
        CharacterManager.startCamping(data)
    },

    processCharacterCrafting(data: CharacterCraftingMessage) {
        CharacterManager.startCrafting(data)
    },

    processCharacterSkillSetChange(data: SkillSetTO) {
        if (MyPlayer.myCharRef.value) {
            const previous = MyPlayer.myCharRef.value.skillSet
            MyPlayer.myCharRef.value.skillSet = data
            ActionButtonsManager.onSkillsChanged(previous, data)
        }
    },

    processCharacterCraftingFinished(data: CharacterCraftingResultMessage) {
        if (data.id === MyPlayer.myChar.id && data.q > 0 && data.item) ActivityLogManager.receive({event: "craft", item: data.item, quantity: data.q})
        CharacterManager.finishCrafting(data)
    },

    processCharacterStopAction(data) {
        CharacterManager.stopAction(data.id)
    },

    processCharacterResting(data: CharacterRestingMessage) {
        CharacterManager.startResting(data)
    },

    processCharacterAffectGroupChange(data: AffectGroupData) {
        const definition = AffectGroups[data.id as keyof typeof AffectGroups]
        const previous = MyPlayer.affectGroups.find(group => group.id === data.id)
        const elapsed = previous ? Math.max(0, (Date.now() - previous.lastUpdatedAt) / 1000) : 0
        const received = data.af.length > 0 && (!previous || data.p > previous.p || data.af.some(effect => {
            const old = previous.af.find(existing => existing.data[0] === effect.data[0])
            return !old || effect.data[2] > old.data[2]
                || (definition?.displayDuration && effect.data[1] > Math.max(0, old.data[1] - elapsed) + 1)
        }))
        if (received) ActivityLogManager.add(t('activityLog.affect', {
            name: definition?.getNameLocalized() || t('common.unknownEffect'),
        }), undefined, undefined, {negative: definition?.adverse === true})
        MyPlayer.affectGroupChange(data)
    },

    processPubliclyVisibleAffectChange(data: PubliclyVisibleAffectData) {
        if (data.tp === 'C') {
            CharacterManager.publiclyVisibleAffectChange(data)
        } else if (data.tp === 'M') {
            MonsterManager.publiclyVisibleAffectChange(data)
        }
    },

    processEffectDamage(data: EffectDamageMessage) {
        if (data.d < 0) {
            const myId = MyPlayer.myChar?.id
            // A combined regeneration tick does not identify each source's contribution.
            if (data.tp === 'C' && data.id === myId) this.logHealing(null, data.id, data.tp, -data.d)
            else if (myId !== undefined && data.ids.length === 1 && data.ids[0] === myId) this.logHealing(myId, data.id, data.tp, -data.d)
        }
        if (data.tp === 'C') {
            CharacterManager.processEffectDamage(data)
        } else if (data.tp === 'M') {
            MonsterManager.processEffectDamage(data)
        }
    },

    processGMAllSpawns(data) {
        GMSpawns.consumeAllSpawns(data.worldId, data.spawns)
    },

    processGMSpawnChange(data) {
        GMSpawns.spawnChange(data.worldId, data.spawn, data.deleted)
    },

    emitInventoryUpdated(reason: string, changedItemIds: number[] = []) {
        if (typeof window === 'undefined') {
            return
        }

        window.dispatchEvent(new CustomEvent('ui:inventory-updated', {
            detail: { reason, changedItemIds }
        }))
    }
}
