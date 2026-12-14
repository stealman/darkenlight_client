import { PartyManager } from '@/data/partyManager'

export const PARTY_TARGET_COLOR = '#58ef83'

export function isPartyTarget(target: { id: number; getObjectType(): string }): boolean {
    if (target.getObjectType() !== 'C') return false
    const members = PartyManager.state.value?.members
    if (!members) return false
    for (const member of members) {
        if (member.id === target.id) return true
    }
    return false
}
