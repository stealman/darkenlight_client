import { Connector } from '@/network/connector'
import { GMBotAction, GMNpcAction } from '@/network/messages'
import { GMBotStatusData, GMExistingBotsData } from '@/network/messageIfs'
import { ref } from 'vue'

export const gmEntityCommands = {
    selectedNpcName: ref(''),
    selectedNpcType: ref<'common' | 'guard'>('common'),
    selectedNpc: ref<any | null>(null),
    npcDetailsDialogOpenRequested: ref(false),
    selectedBot: ref<any | null>(null),
    botDetailsDialogOpenRequested: ref(false),
    botStatuses: ref([] as GMBotStatusData[]),
    botStatusesUpdatedAt: ref(0),

    saveSelectedNpc() {
        if (!this.selectedNpc.value) {
            return
        }
        Connector.sendMessage(new GMNpcAction('UPDATE', this.selectedNpc.value))
        this.selectedNpc.value = null
    },

    deleteSelectedNpc() {
        if (!this.selectedNpc.value) {
            return
        }
        Connector.sendMessage(new GMNpcAction('DELETE', {id: this.selectedNpc.value.id}))
        this.selectedNpc.value = null
    },

    selectNpcForEditing(npc: any) {
        this.selectedNpc.value = {
            id: npc.definitionId ?? npc.id,
            spawn: npc.spawn ? {...npc.spawn} : undefined,
            name: npc.name,
            titleCZ: npc.titleCZ ?? npc.title ?? '',
            titleEN: npc.titleEN ?? npc.title ?? '',
            type: npc.type,
            bodyType: npc.bodyType ?? 'steve',
            gender: npc.gender === 'F' ? 'F' : 'M',
            hairTypeId: npc.hairTypeId ?? 1,
            hairColorId: npc.hairColorId ?? 1,
            equipment: {...(npc.equipment ?? {})},
            artisanTier: npc.artisanTier ?? 1,
            features: (npc.features ?? []).map((feature: any) => ({
                type: feature.type,
                settings: feature.type === 'vendor' ? {
                    itemCategories: [...(feature.settings?.itemCategories ?? [])],
                    weaponMaterials: [...(feature.settings?.weaponMaterials ?? [])],
                    armorMaterials: [...(feature.settings?.armorMaterials ?? [])],
                    leatherArmorMaterials: [...(feature.settings?.leatherArmorMaterials ?? [])],
                    bowMaterials: [...(feature.settings?.bowMaterials ?? [])],
                    wandMaterials: [...(feature.settings?.wandMaterials ?? [])],
                    individualItems: {
                        weapons: [...(feature.settings?.individualItems?.weapons ?? [])],
                        bows: [...(feature.settings?.individualItems?.bows ?? [])],
                        stavesAndWands: [...(feature.settings?.individualItems?.stavesAndWands ?? [])],
                        metalArmor: [...(feature.settings?.individualItems?.metalArmor ?? [])],
                        leatherArmor: [...(feature.settings?.individualItems?.leatherArmor ?? [])],
                        resources: [...(feature.settings?.individualItems?.resources ?? [])],
                        potions: [...(feature.settings?.individualItems?.potions ?? [])],
                        food: [...(feature.settings?.individualItems?.food ?? [])],
                        ingredients: [...(feature.settings?.individualItems?.ingredients ?? [])],
                    },
                } : feature.type === 'crafting' || feature.type === 'repairer'
                    ? {itemCategories: [...(feature.settings?.itemCategories ?? [])]}
                    : feature.type === 'healer'
                        ? {potionTiers: [...(feature.settings?.potionTiers ?? ['small', 'normal', 'great'])]}
                    : {}
            })),
            wanderingRange: npc.wanderingRange ?? npc.wr ?? 0,
            guard: npc.guard ?? npc.guardMetadata ?? {level: npc.level ?? 1, aggroRange: 6, pursueRange: 12, respawnSeconds: 15, patrolPoints: []},
        }
    },

    openNpcDetails(npc?: any) {
        if (npc) {
            this.selectNpcForEditing(npc)
        }
        const id = npc?.definitionId ?? npc?.id ?? this.selectedNpc.value?.id
        if (Number.isInteger(id)) {
            Connector.sendMessage(new GMNpcAction('DETAILS', {id: id}))
        }
    },

    processNpcDetails(data: any) {
        this.selectNpcForEditing(data)
        this.npcDetailsDialogOpenRequested.value = true
    },

    openBotDetails(bot: any) {
        if (!bot?.isBot) {
            return
        }
        Connector.sendMessage(new GMBotAction('DETAILS', {id: bot.id}))
    },

    processBotDetails(data: any) {
        this.selectedBot.value = {...data}
        this.botDetailsDialogOpenRequested.value = true
    },

    requestBotStatuses() {
        Connector.sendMessage(new GMBotAction('LIST', {}))
    },

    processBotStatuses(data: GMExistingBotsData) {
        this.botStatuses.value = data.bots
        this.botStatusesUpdatedAt.value = Date.now()
    },

    respawnSelectedBot() {
        if (!this.selectedBot.value) return
        Connector.sendMessage(new GMBotAction('RESPAWN', {id: this.selectedBot.value.id}))
        this.selectedBot.value = null
    },

    saveSelectedBot(name: string, x: number, z: number, gender: 'M' | 'F' = 'M') {
        if (!this.selectedBot.value) {
            return
        }
        Connector.sendMessage(new GMBotAction('UPDATE', {id: this.selectedBot.value.id, name, x, z, gender}))
        this.selectedBot.value = null
    },

    cancelSelectedBot() {
        this.selectedBot.value = null
    },

    cancelSelectedNpc() {
        this.selectedNpc.value = null
        this.selectedNpcName.value = ''
    },

    setSelectedNpcDetails(name: string, titleCZ: string, titleEN: string, bodyType: string, equipment: any, features: any[], wanderingRange: number, guard: any, spawn: {x: number, z: number}, gender: 'M' | 'F' = 'M', hairTypeId = 1, hairColorId = 1, artisanTier = 1) {
        if (this.selectedNpc.value) {
            this.selectedNpc.value.name = name
            this.selectedNpc.value.spawn = {...spawn}
            this.selectedNpc.value.titleCZ = titleCZ
            this.selectedNpc.value.titleEN = titleEN
            this.selectedNpc.value.bodyType = bodyType
            this.selectedNpc.value.gender = gender
            this.selectedNpc.value.hairTypeId = hairTypeId
            this.selectedNpc.value.hairColorId = hairColorId
            this.selectedNpc.value.equipment = equipment
            this.selectedNpc.value.features = features
            this.selectedNpc.value.artisanTier = artisanTier
            this.selectedNpc.value.wanderingRange = wanderingRange
            this.selectedNpc.value.guard = guard
        }
    },
}
