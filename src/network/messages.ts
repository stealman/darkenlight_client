import { Utils } from '@/utils/utils'
import { MyPlayer } from '@/data/myPlayer'
import type { NpcConversationFeature, NpcSaleOffer } from './messageIfs'

export interface Message {
    t: number
    d: any
}

export class ClothingColorsMsg implements Message {
    t = 92
    constructor(public d: import('@game/character/characterAppearance').ClothingColors) {}
}

export class LoginMsg {
    t: number = 1
    login: string
    password: string
    guestName: string | null

    constructor(login: string, password: string, guestName: string | null) {
        this.login = login
        this.password = password
        this.guestName = guestName
    }
}

export class FetchWorldDataMsg implements Message {
    t: number = 2
    d: any

    constructor(worldId: number, x: number, z: number) {
        this.d = { worldId: worldId , x: x, z: z}
    }
}

export class GuestCharacterNameCheckMsg implements Message {
    t: number = 34
    d: {name: string}

    constructor(name: string) {
        this.d = {name}
    }
}

export class GuestCharacterCreateMsg implements Message {
    t: number = 35
    d: {name: string, classKey: 'FIGHTER' | 'MYSTIC', gender: 'M' | 'F'}

    constructor(name: string, classKey: 'FIGHTER' | 'MYSTIC', gender: 'M' | 'F' = 'M') {
        this.d = {name, classKey, gender}
    }
}

export class PlayerRegistrationMsg implements Message {
    t: number = 36
    d: {email: string, password: string}

    constructor(email: string, password: string) {
        this.d = {email, password}
    }
}

export class AccountCharacterNameCheckMsg implements Message {
    t: number = 37
    d: {name: string}

    constructor(name: string) {
        this.d = {name}
    }
}

export class AccountCharacterCreateMsg implements Message {
    t: number = 38
    d: {name: string, classKey: 'FIGHTER' | 'MYSTIC', gender: 'M' | 'F'}

    constructor(name: string, classKey: 'FIGHTER' | 'MYSTIC', gender: 'M' | 'F' = 'M') {
        this.d = {name, classKey, gender}
    }
}

export class AccountCharacterClaimMsg implements Message {
    t: number = 39
    d: {name: string}

    constructor(name: string) {
        this.d = {name}
    }
}

export class PushStoneObstacleMsg implements Message {
    t = 50
    d: {worldId: number, x: number, z: number}

    constructor(worldId: number, x: number, z: number) {
        this.d = {worldId, x, z}
    }
}

export class UseBuildingDoorMsg implements Message {
    t: number = 40
    d: {id: number}

    constructor(id: number) {
        this.d = {id}
    }
}

export class MyCharMoveMsg implements Message {
    t: number = 5
    d: any

    constructor() {
        let angle = MyPlayer.myChar.getMoveAngle()
        if (angle != null) {
            angle = Utils.roundToTwoDecimals(angle)
        }
        this.d = [Utils.roundToTwoDecimals(MyPlayer.myChar.pos.x), Utils.roundToTwoDecimals(MyPlayer.myChar.pos.z), angle, MyPlayer.myChar.movementType, MyPlayer.worldId]
    }
}

export class SelectAutoAttackTarget implements Message {
    t: number = 6
    d: any
    constructor(id: number, targetType: string) {
        this.d = { id: id, tp: targetType }
    }
}

export class CancelCombatApproach implements Message {
    t = 84
    constructor(public d: {id: number, tp: string, action: string, worldId: number}) {}
}

export class PushThroughRequest implements Message {
    t: number = 74
    d: {tp: string, id: number, a: number}

    constructor(targetType: string, targetId: number, angle: number) {
        this.d = {tp: targetType, id: targetId, a: Utils.roundToTwoDecimals(angle)}
    }
}

export class AutoAttackBreak implements Message {
    t: number = 7
    d: any
    constructor() {}
}

export class LogoutMsg implements Message {
    t: number = 8
    d: any
    constructor() {}
}

export class StopAction implements Message {
    t: number = 9
    d: any
    constructor() {}
}

export class HealingSelfAction implements Message {
    t: number = 10
    d: any
    constructor() {
    }
}

export class HealingTargetAction implements Message {
    t: number = 11
    d: any
    constructor(tgtId: number, tgtType: string) {
        this.d = { id: tgtId, tp: tgtType }
    }
}

export class UnequipItemMsg implements Message {
    t: number = 12
    d: any
    constructor(id: number) {
        this.d = { id: id }
    }
}

export class SocketGemMsg implements Message {
    t = 86
    constructor(public d: {itemId: number, gemId: number, socket: number, previous: number}) {}
}

export class EquipItemMsg implements Message {
    t: number = 13
    d: any

    constructor(slot: string, id: number) {
        this.d = { slot: slot, id: id }
    }
}

export class DropItemMsg implements Message {
    t: number = 14
    d: any

    constructor(id: number) {
        this.d = { id: id }
    }
}

export class PickItemMsg implements Message {
    t: number = 15
    d: any

    constructor(id: number) {
        this.d = { id: id }
    }
}

export class SplitItemMsg implements Message {
    t: number = 16
    d: any

    constructor(id: number, splitCount: number) {
        this.d = { id: id, splitCount: splitCount }
    }
}

export class MergeItemMsg implements Message {
    t: number = 17
    d: any

    constructor(id: number) {
        this.d = { id: id }
    }
}

export class GatheringActionMsg implements Message {
    t: number = 18
    d: any

    constructor(actionType: string) {
        this.d = { tp: actionType }
    }
}

export class ConsumeItemMsg implements Message {
    t: number = 19
    d: any

    constructor(cbId: number) {
        this.d = { cbId: cbId }
    }
}

export class CreateCampMsg implements Message {
    t: number = 20
    d: any

    constructor(cbId: number) {
        this.d = { cbId: cbId }
    }
}

export class TeleportReplyMsg implements Message {
    t = 89
    constructor(public d: {requestId: number, enter: boolean, remember: boolean}) {}
}

export class CampfireWaitMsg implements Message {
    t = 87
    constructor(public d: {worldId: number, x: number, z: number, hours: number}) {}
}

export class RestingActionMsg implements Message {
    t: number = 21
    d: any

    constructor(x: number, z: number) {
        this.d = { x: x, z: z }
    }
}

export class FireArrowsActionMsg implements Message {
    t: number = 22
    d: any

    constructor(x: number, z: number) {
        this.d = { x: x, z: z }
    }
}

export class RequestCookingMsg implements Message {
    t: number = 23
    d: any

    constructor(x: number, z: number) {
        this.d = { x: x, z: z }
    }
}

export class SubmitCraftRequestMsg implements Message {
    t: number = 24
    d: any

    constructor(itemType: string, codebookId: number, quantity: number, x: number, z: number, craftingType: string, npcId?: number) {
        this.d = {
            tp: itemType,
            cb: codebookId,
            qty: quantity,
            x: x,
            z: z,
            type: craftingType,
        }
        if (npcId !== undefined) {
            this.d.npcId = npcId
        }
    }
}

export class GMSaveMapDataMsg implements Message {
    t: number = 1000
    d: any
    constructor() {}
}

export class GMTerrainChange implements Message {
    t: number = 1001
    d: any

    constructor(data: Array<{x: number, z: number, height: number, type: number, snowed: boolean,
        stonePath: boolean, beigeStonePath: boolean} | {x: number, z: number, minable: string | null}>,
        changeType: 'terrain' | 'mining') {
        this.d = {changeType, data}
    }
}

export class GMStaticObjectChange implements Message {
    t: number = 1002
    d: any

    constructor(changeType: string, data) {
        this.d = { changeType: changeType, data: data }
    }
}

export class GMLoadSpawns implements Message {
    t: number = 1003
    d: any

    constructor() {
        this.d = { }
    }
}

export class GMSpawnAction implements Message {
    t: number = 1004
    d: any

    constructor(action: string, data: any) {
        this.d = { action: action, data: data }
    }
}

export class GMForceSaveDataMsg implements Message {
    t: number = 1005
    d: any

    constructor() {}
}

export class GMCreateItemMsg implements Message {
    t: number = 1006
    d: any

    constructor(type: string, codebookId: number, quantity: number | null, quality: number | null) {
        this.d = {
            tp: type,
            codebookId: codebookId
        }

        if (type === 'RESOURCE') {
            this.d.quantity = quantity
        } else {
            this.d.quality = quality
        }
    }
}

export class GMFoggyAreaAction implements Message {
    t: number = 1022
    d: any

    constructor(action: string, data: any) {
        this.d = {action, data}
    }
}

export class GMEquipmentDecorationChange implements Message {
    t: number = 1023
    d: any

    constructor(action: 'ADD' | 'UPDATE' | 'REMOVE_ON_TILE', data: any) {
        this.d = {action, data}
    }
}

export class GMBuildingChange implements Message {
    t: number = 1020
    d: any

    constructor(changeType: string, data) {
        this.d = {changeType, data}
    }
}

export class GMStaticDeleteInfoRequest implements Message {
    t: number = 1021
    d: {x: number, z: number, staticType?: number}

    constructor(x: number, z: number, staticType?: number) {
        this.d = staticType === undefined ? {x, z} : {x, z, staticType}
    }
}

export class PowerStrike implements Message {
    t: number = 71

    d: { id: number, tp: string }

    constructor(id: number, targetType: string) {
        this.d = { id, tp: targetType }
    }
}

export class CastMagicArrow implements Message {
    t = 77
    d: {id: number, tp: string}

    constructor(id: number, tp: string) {
        this.d = {id, tp}
    }
}

export class CastHealingSpell implements Message {
    t = 78
    d: {id: number}

    constructor(id: number) {
        this.d = {id}
    }
}

export class CastBurningFlames implements Message {
    t = 80
    d: {id: number, tp: string}

    constructor(id: number, tp: string) {
        this.d = {id, tp}
    }
}

export class PreciseShot implements Message {
    t: number = 73

    d: { id: number, tp: string }

    constructor(id: number, targetType: string) {
        this.d = { id, tp: targetType }
    }
}

// Message ID 32 retired: timed skill training.

export class NpcLearnSkillMsg implements Message {
    t: number = 33
    d: { id: number, skill: string }

    constructor(id: number, skill: string) {
        this.d = { id, skill }
    }
}

export class NpcUseMsg implements Message {
    t: number = 25
    d: any

    constructor(id: number) {
        this.d = {id: id}
    }
}

export class NpcPurchaseMsg implements Message {
    t: number = 26
    d: any

    constructor(id: number, type: string, codebookId: number, quantity: number) {
        this.d = {id: id, tp: type, cb: codebookId, qty: quantity}
    }
}

export class NpcRecyclingMsg implements Message {
    t = 90
    constructor(public d: {id: number, requestId: number, itemIds?: number[]}) {}
}

export class NpcSellMsg implements Message {
    t = 81
    d: {id: number, requestId: number, items?: NpcSaleOffer[]}

    constructor(id: number, requestId: number, items?: readonly NpcSaleOffer[]) {
        this.d = {id, requestId, items: items?.map(({id, quantity, price}) => ({id, quantity, price}))}
    }
}

export class NpcPurificationMsg implements Message {
    t = 82
    constructor(public d: {id: number, requestId: number, itemId?: number, quoteId?: number}) {}
}

export class NpcEssenceMergeMsg implements Message {
    t = 88
    constructor(public d: {id: number, requestId: number, attempt?: import('@game/npc/npcEssenceMerge').MergeAttempt}) {}
}

export class NpcEnchantingMsg implements Message {
    t = 83
    constructor(public d: {id: number, requestId: number, itemId?: number, quoteId?: number, essenceId?: number}) {}
}

export class BankOpenMsg implements Message {
    t: number = 27
    d: any

    constructor(id: number) {
        this.d = {id}
    }
}

export class BankActionMsg implements Message {
    t: number = 28
    d: any

    constructor(id: number, action: string, itemId: number, splitCount?: number) {
        this.d = {id, action, itemId}
        if (splitCount !== undefined) {
            this.d.splitCount = splitCount
        }
    }
}

export class ContainerOpenMsg implements Message {
    t: number = 41
    d: any

    constructor(containerId: string) {
        this.d = {containerId}
    }
}

export class ContainerActionMsg implements Message {
    t: number = 42
    d: any

    constructor(containerId: string, action: string, itemId: number, splitCount?: number) {
        this.d = {containerId, action, itemId}
        if (splitCount !== undefined) this.d.splitCount = splitCount
    }
}

export class NpcRepairMsg implements Message {
    t: number = 30
    d: any

    constructor(id: number, itemId: number) {
        this.d = {id, itemId}
    }
}

export class NpcCraftingMenuMsg implements Message {
    t: number = 31
    d: any

    constructor(id: number, category: string) {
        this.d = {id, category}
    }
}

export class RespawnMsg implements Message {
    t: number = 29
    d: any = {}
}

export class GMNpcAction implements Message {
    t: number = 1007
    d: any

    constructor(action: string, data: any) {
        // GM forms contain nested Vue proxies; snapshot the JSON payload before worker transport.
        this.d = JSON.parse(JSON.stringify({action, data}))
    }
}

export class GMBotAction implements Message {
    t: number = 1024
    d: {action: string, data: any}

    constructor(action: string, data: any) {
        this.d = {action, data}
    }
}

export class GMTeleportMsg implements Message {
    t: number = 1008
    d: any

    constructor(worldId: number, x: number, z: number, characterId: number) {
        this.d = {worldId, x, z, characterId}
    }
}

export class GMLoadWorldsMsg implements Message {
    t: number = 1009
    d: any = {}
}

export class GMLoadItemCodebookMsg implements Message {
    t: number = 1010
    d: any = {}
}

export class GMDayNightCycleMsg implements Message {
    t: number = 1011
    d: any

    constructor(action: 'SET' | 'RESUME', minutes?: number) {
        this.d = minutes === undefined ? {action} : {action, minutes}
    }
}

export class GMLoadWorldSettingsMsg implements Message {
    t: number = 1012
    d: any

    constructor(worldId: number) {
        this.d = {worldId}
    }
}

export class GMSaveWorldSettingsMsg implements Message {
    t: number = 1013
    d: any

    constructor(worldId: number, settings: any) {
        this.d = {worldId, ...settings}
    }
}

export class GMLoadWorldMapImageMsg implements Message {
    t: number = 1014
    d: any

    constructor(worldId: number, mapType: 'height' | 'terrain' | 'surface' | 'biome' | 'gathering') {
        this.d = {worldId, mapType}
    }
}

export class GMSaveWorldMapHeightChangesMsg implements Message {
    t: number = 1016
    d: any

    constructor(worldId: number, changes: Array<{x: number, z: number, height: number}>) {
        this.d = {worldId, changes}
    }
}

export type GMWorldMapTerrainChange = {x: number, z: number, type: number, resetHeight?: true}

export class GMSaveWorldMapTerrainChangesMsg implements Message {
    t: number = 1017
    d: any

    constructor(worldId: number, changes: GMWorldMapTerrainChange[]) {
        this.d = {worldId, changes}
    }
}

export class GMSaveWorldMapSurfaceChangesMsg implements Message {
    t: number = 1018
    d: any

    constructor(worldId: number, changes: Array<{x: number, z: number, surface: 'SNOW' | 'STONE_PATH' | 'BEIGE_STONE_PATH' | 'NONE'}>) {
        this.d = {worldId, changes}
    }
}

export class GMGenerateBiomeMsg implements Message {
    t: number = 1019
    d: any

    constructor(worldId: number, action: 'GENERATE' | 'DEFOREST', preset: 'NORTH_WOOD' | 'NORTH_WOOD_SHRUBS', density: number, rows: number[][]) {
        this.d = {worldId, action, preset, density, rows}
    }
}

export class PartyInviteMsg implements Message {
    t = 43
    d: {targetId: number}
    constructor(targetId: number) { this.d = {targetId} }
}

// Message ID 44 retired: party invitation response.

export class PartyLeaveMsg implements Message {
    t = 45
    d = {}
}

export class PartyMemberDetailsMsg implements Message {
    t = 85
    constructor(public d: {targetId: number}) {}
}

export class ShearSheepMsg implements Message {
    t = 47
    d: {id: number}
    constructor(id: number) { this.d = {id} }
}

// Message ID 48 retired: purchasing crafting skill ranks. Do not reuse.

export class MonsterCatalogRequest implements Message {
    t = 49
    d: {types: number[]}
    constructor(types: number[]) { this.d = {types} }
}

export class FinishAwakeningMsg implements Message {
    t = 51
    d = {}
}

export class ConversationReplyMsg implements Message {
    t = 52
    constructor(public d: {reply: string}) {}
}

export class NpcConversationReplyMsg implements Message {
    t = 53
    constructor(public d: {id: number, feature: NpcConversationFeature, reply: string}
        | {id: number, feature: 'chat', readTopic: string}) {}
}

export class CollectPlankPileMsg implements Message {
    t = 54
    constructor(public d: {worldId: number, x: number, z: number}) {}
}

export class DestroyMineNestMsg implements Message {
    t = 79
    constructor(public d: {worldId: number, type: number, x: number, z: number}) {}
}

export class ExamineQuestRemainsMsg implements Message {
    t = 91
    constructor(public d: {worldId: number, x: number, z: number}) {}
}

export class GMStoryScenarioMsg implements Message {
    t = 1029
    constructor(public d: {scenario: 'mineExit' | 'mineCleanup' | 'mineCamp'}) {}
}

export class WeakHitsMsg implements Message {
    t = 1031
    constructor(public d: {enabled: boolean}) {}
}

export class OneShotMsg implements Message {
    t = 1030
    constructor(public d: {enabled: boolean}) {}
}

export class GMFastModeMsg implements Message {
    t = 1027
    constructor(public d: {enabled: boolean}) {}
}

export class GMNoAggroMsg implements Message {
    t: number = 1025
    d: {enabled: boolean}

    constructor(enabled: boolean) {
        this.d = {enabled}
    }
}

// 1026: GM area load/save, independent of terrain PNG editing.
export class GMWorldAreasRequest implements Message {
    t = 1026
    constructor(public d: {
        worldId: number, action: 'load' | 'save' | 'signpostTargets', requestId: string,
        revision?: number, areas?: import('../data/worldAreas').WorldArea[],
    }) {}
}

export class GMEditGroundCover implements Message {
    t = 1028

    constructor(public d: {worldId: number, x: number, z: number, mode?: 'force' | 'stones'}) {}
}
