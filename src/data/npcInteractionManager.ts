import {AudioManager} from '@/babylon/audio/audioManager'
import {Connector} from '@/network/connector'
import {BankActionMsg, BankOpenMsg, NpcConversationReplyMsg, NpcCraftingMenuMsg, NpcEnchantingMsg, NpcEssenceMergeMsg, NpcLearnSkillMsg, NpcPurchaseMsg, NpcPurificationMsg, NpcRecyclingMsg, NpcRepairMsg, NpcSellMsg, NpcUseMsg} from '@/network/messages'
import type {NpcConversationFeature, NpcConversationUpdate, NpcEnchantingResultData, NpcEssenceMergeResultData, NpcPurificationResultData, NpcRecyclingResultData, NpcSaleOffer, NpcSellResultData, NpcUseData, NpcVendorCatalogItem, SkillKey} from '@/network/messageIfs'
import type {MergeAttempt} from '@game/npc/npcEssenceMerge'

let nextSaleRequestId = 0
let nextEnchantingRequestId = 0

export const NpcInteractionManager = {
    preferredFeature: null as {npcId: number, type: string} | null,

    useNpc(id: number, featureType?: string) {
        this.preferredFeature = featureType ? {npcId: id, type: featureType} : null
        Connector.sendMessage(new NpcUseMsg(id))
    },

    purchase(npcId: number, item: NpcVendorCatalogItem, quantity: number) {
        Connector.sendMessage(new NpcPurchaseMsg(npcId, item.tp, item.cb, quantity))
    },

    requestRecycling(id: number, itemIds?: number[]) {
        const requestId = ++nextSaleRequestId
        Connector.sendMessage(new NpcRecyclingMsg({id, requestId, itemIds}))
        return requestId
    },

    processRecyclingResult(data: NpcRecyclingResultData) {
        window.dispatchEvent(new CustomEvent('ui:npc-recycling-result', {detail: data}))
    },

    requestSale(npcId: number, items?: readonly NpcSaleOffer[]) {
        const requestId = ++nextSaleRequestId
        Connector.sendMessage(new NpcSellMsg(npcId, requestId, items))
        return requestId
    },

    processSellResult(data: NpcSellResultData) {
        window.dispatchEvent(new CustomEvent('ui:npc-sell-result', {detail: data}))
    },

    requestPurification(npcId: number, itemId?: number, quoteId?: number) {
        const requestId = ++nextEnchantingRequestId
        Connector.sendMessage(new NpcPurificationMsg({id: npcId, requestId, itemId, quoteId}))
        return requestId
    },

    processPurificationResult(data: NpcPurificationResultData) {
        if (data.openedSlots !== undefined) AudioManager.playPurificationResult(data.openedSlots)
        window.dispatchEvent(new CustomEvent('ui:npc-purification-result', {detail: data}))
    },

    requestEssenceMerge(npcId: number, attempt?: MergeAttempt) {
        const requestId = ++nextEnchantingRequestId
        Connector.sendMessage(new NpcEssenceMergeMsg({id: npcId, requestId, attempt}))
        return requestId
    },

    processEssenceMergeResult(data: NpcEssenceMergeResultData) {
        if (data.merged) AudioManager.playPurificationResult(1)
        window.dispatchEvent(new CustomEvent('ui:npc-essenceMerge-result', {detail: data}))
    },

    requestEnchanting(npcId: number, itemId?: number, quoteId?: number, essenceId?: number) {
        const requestId = ++nextEnchantingRequestId
        Connector.sendMessage(new NpcEnchantingMsg({id: npcId, requestId, itemId, quoteId, essenceId}))
        return requestId
    },

    processEnchantingResult(data: NpcEnchantingResultData) {
        if (data.applied) AudioManager.playPurificationResult(1)
        window.dispatchEvent(new CustomEvent('ui:npc-enchanting-result', {detail: data}))
    },

    purchaseHealerService(npcId: number) {
        Connector.sendMessage(new NpcPurchaseMsg(npcId, 'H', 1, 1))
    },

    repair(npcId: number, itemId: number) {
        Connector.sendMessage(new NpcRepairMsg(npcId, itemId))
    },

    learnSkill(npcId: number, skill: SkillKey) {
        Connector.sendMessage(new NpcLearnSkillMsg(npcId, skill))
    },


    openCrafting(npcId: number, category: string) {
        Connector.sendMessage(new NpcCraftingMenuMsg(npcId, category))
    },

    openBank(npcId: number) {
        Connector.sendMessage(new BankOpenMsg(npcId))
    },

    bankAction(npcId: number, action: string, itemId: number, splitCount?: number) {
        Connector.sendMessage(new BankActionMsg(npcId, action, itemId, splitCount))
    },

    processNpcUse(data: NpcUseData) {
        const initialFeature = this.preferredFeature?.npcId === data.id ? this.preferredFeature.type : undefined
        this.preferredFeature = null
        if (!data.features.length) return
        window.dispatchEvent(new CustomEvent('ui:open-npc-use', {detail: {...data, initialFeature}}))
    },

    replyToConversation(id: number, feature: NpcConversationFeature, reply: string) {
        Connector.sendMessage(new NpcConversationReplyMsg({id, feature, reply}))
    },

    markTopicRead(id: number, readTopic: string) {
        Connector.sendMessage(new NpcConversationReplyMsg({id, feature: 'chat', readTopic}))
    },

    processNpcConversation(data: NpcConversationUpdate) {
        window.dispatchEvent(new CustomEvent('ui:npc-conversation', {detail: data}))
    },
}
