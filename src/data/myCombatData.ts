import { AttackableCombatTO } from '@/network/messageIfs'
import { reactive } from 'vue'
import { ZERO_ELEMENTAL_RESISTANCES } from '@game/game/mechanics/constants'

export const attributeLabels = {
    str: 'character.strength', agi: 'character.agility', int: 'character.intelligence', wis: 'character.wisdom',
} as const

export const MyCombatData = reactive({
    training: undefined as AttackableCombatTO['training'],
    str: 0,
    agi: 0,
    int: 0,
    wis: 0,

    patk: 0,
    magicPower: 0,
    specializedMagicPower: null as AttackableCombatTO['specializedMagicPower'],
    aaCd: 0,
    armor: 0,
    magicDefense: 0,
    precision: 0,
    defense: 0,
    suppression: 0,
    suppressionDecayAt: 0,
    arcaneInterference: 0,
    elementalResistances: {...ZERO_ELEMENTAL_RESISTANCES},

    consumeData(data: AttackableCombatTO) {
        if (data.str != null) {
            this.str = data.str
        }
        if (data.agi != null) {
            this.agi = data.agi
        }
        if (data.int != null) {
            this.int = data.int
        }
        if (data.wis != null) {
            this.wis = data.wis
        }
        // Training announcements read the updated attribute totals synchronously.
        if (data.training || data.str != null) this.training = data.training
        if (data.patk != null) {
            this.patk = data.patk
        }
        if (data.magicPower != null) {
            this.magicPower = data.magicPower
            this.specializedMagicPower = data.specializedMagicPower ?? null
        }
        if (data.aaCd != null) {
            this.aaCd = data.aaCd
        }
        if (data.armor != null) {
            this.armor = data.armor
        }
        if (data.magicDefense != null) {
            this.magicDefense = data.magicDefense
        }
        if (data.precision != null) {
            this.precision = data.precision
        }
        if (data.defense != null) {
            this.defense = data.defense
        }
        if (data.suppression != null) {
            this.suppression = data.suppression
            this.suppressionDecayAt = data.suppressionDecayInMs == null ? 0 : performance.now() + data.suppressionDecayInMs
        }
        if (data.arcaneInterference != null) {
            this.arcaneInterference = data.arcaneInterference
        }
        if (data.elementalResistances) {
            this.elementalResistances = data.elementalResistances
        }
    }
})
