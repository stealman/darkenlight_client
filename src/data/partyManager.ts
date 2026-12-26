import {ref, shallowRef} from 'vue'
import type Character from '@/babylon/character/character'
import type {PartyMemberDetailsData, PartyStateData} from '@/network/messageIfs'

export type InspectedMember = Pick<Character, 'id' | 'name' | 'gender' | 'equipSet'> & {
    worldId: number
    details?: PartyMemberDetailsData
}

export const PartyManager = {
    state: ref<PartyStateData | null>(null),
    inspectedMember: shallowRef<InspectedMember | null>(null),
    receiveState(state: PartyStateData | null): boolean {
        const previous = this.state.value
        const inspected = this.inspectedMember.value
        if (inspected && !state?.members.some(member => member.id === inspected.id && member.worldId === inspected.worldId)) {
            this.inspectedMember.value = null
        }
        const memberJoined = !!state && state.members.some(member =>
            !previous?.members.some(existing => existing.id === member.id))
        this.state.value = state
        return memberJoined
    },
    async invite(targetId: number) {
        const [{Connector}, {PartyInviteMsg}] = await Promise.all([
            import('@/network/connector'), import('@/network/messages'),
        ])
        Connector.sendMessage(new PartyInviteMsg(targetId))
    },
    async leave() {
        const [{Connector}, {PartyLeaveMsg}] = await Promise.all([
            import('@/network/connector'), import('@/network/messages'),
        ])
        Connector.sendMessage(new PartyLeaveMsg())
    },
    async selectMember(id: number) {
        const [{CharacterManager}, {TargetingManager}, {MyPlayer}] = await Promise.all([
            import('@/babylon/character/characterManager'), import('@/gui/targettingManager'), import('@/data/myPlayer'),
        ])
        const member = this.state.value?.members.find(member => member.id === id)
        if (!member || member.worldId !== MyPlayer.worldId || id === MyPlayer.myChar?.id) return
        const character = CharacterManager.characters.get(id)
        if (!character || MyPlayer.isDead.value) return
        if (TargetingManager.selectedCharacterId.value !== id) {
            TargetingManager.setSelectedTarget(character)
            return
        }
        this.inspectedMember.value = {
            id, name: member.name, worldId: member.worldId, gender: character.gender, equipSet: new Map(character.equipSet),
        }
        const [{Connector}, {PartyMemberDetailsMsg}] = await Promise.all([
            import('@/network/connector'), import('@/network/messages'),
        ])
        Connector.sendMessage(new PartyMemberDetailsMsg({targetId: id}))
    },
    receiveMemberDetails(details: PartyMemberDetailsData) {
        const member = this.inspectedMember.value
        if (member?.id === details.id) this.inspectedMember.value = {...member, details}
    },
    reset() {
        this.state.value = null
        this.inspectedMember.value = null
    },
}
