import { t } from '@/i18n'

export class CharacterAction {
    name: string
    image: string
    toggleable: boolean
    nameKey: string
    descKey: string

    constructor(name: string, image: string, toggleable: boolean, nameKey: string, descKey: string) {
        this.name = name
        this.image = image
        this.toggleable = toggleable
        this.nameKey = nameKey
        this.descKey = descKey
    }

    get nameLoc(): string {
        return this.nameKey ? t(this.nameKey) : ''
    }

    get descLoc(): string {
        return this.descKey ? t(this.descKey) : ''
    }

    get description(): string {
        if (!this.descLoc) {
            return this.nameLoc
        }

        return `${this.nameLoc}: ${this.descLoc}`
    }
}

export class CharacterTimedAction {
    type: string
    readonly isSpellCast: boolean
    craftingType: string | null
    characterId: number
    startedAt: number
    endsAt: number | null
    x: number | null
    z: number | null

    constructor(type: string, characterId: number, dur: number | null, x: number | null, z: number | null, craftingType: string | null = null) {
        this.type = type
        this.isSpellCast = type === CharacterActions.MAGIC_ARROW.name || type === CharacterActions.HEALING_SPELL.name ||
            type === CharacterActions.BURNING_FLAMES.name
        this.craftingType = craftingType
        this.characterId = characterId
        this.startedAt = Date.now()
        this.endsAt = dur != null ? this.startedAt + dur : null
        this.x = x
        this.z = z
    }

    tryFinish(actualTime: number): boolean {
        if (this.endsAt == null) {
            return false
        }

        if (actualTime < this.endsAt) {
            return false
        }
        return true
    }

    showsProgressBar(): boolean {
        return this.endsAt != null && !this.isSpellCast
    }

    getProgressPercent(actualTime: number): number {
        if (this.endsAt == null) {
            return 0
        }

        const totalDuration = this.endsAt - this.startedAt
        if (totalDuration <= 0) {
            return 100
        }

        const elapsed = actualTime - this.startedAt
        return Math.max(0, Math.min(100, (elapsed / totalDuration) * 100))
    }

    getDisplayName(): string {
        if (this.type === CharacterActions.CRAFTING.name && this.craftingType) {
            const key = `crafting.${this.craftingType}`
            const displayName = t(key)
            return displayName !== key ? displayName : CharacterActions.CRAFTING.nameLoc
        }

        return CharacterActions.getActionByName(this.type)?.nameLoc || this.type
    }
}

export const CharacterActions = {
    AUTO_ATTACK: new CharacterAction('AUTO_ATTACK', 'btn_attack_sword', true, 'actions.autoAttackName',
        'actions.autoAttackDescription'),

    POWER_STRIKE: new CharacterAction('POWER_STRIKE', 'btn_power_strike_sword', false, 'actions.powerStrikeName',
        'actions.powerStrikeDescription'),

    PRECISE_SHOT: new CharacterAction('PRECISE_SHOT', 'btn_precise_shot', false, 'actions.preciseShotName',
        'actions.preciseShotDescription'),

    MAGIC_ARROW: new CharacterAction('MAGIC_ARROW', 'btn_magic_arrow', false, 'actions.magicArrowName',
        'actions.magicArrowDescription'),
    BURNING_FLAMES: new CharacterAction('BURNING_FLAMES', 'btn_burning_flames', false,
        'actions.burningFlamesName', 'actions.burningFlamesDescription'),
    HEALING_SPELL: new CharacterAction('HEALING_SPELL', 'btn_healing_spell', false, 'actions.healingSpellName',
        'actions.healingSpellDescription'),

    WEAPON_SPECIAL_ATTACK: new CharacterAction('WEAPON_SPECIAL_ATTACK', 'btn_precise_shot', false, '', ''),

    HEAL: new CharacterAction('HEAL', 'btn_heal', false, 'actions.healName',
        'actions.healDescription'),

    HEALING_POTION: new CharacterAction('HEALING_POTION', 'btn_heal_potion', false,
        'actions.healingPotionName',
        'actions.healingPotionDescription'),

    MANA_POTION: new CharacterAction('MANA_POTION', 'btn_mana_potion', false,
        'actions.manaPotionName',
        'actions.manaPotionDescription'),

    STAMINA_POTION: new CharacterAction('STAMINA_POTION', 'btn_stamina_potion', false,
        'actions.staminaPotionName',
        'actions.staminaPotionDescription'),

    CONSUMABLE_ITEM: new CharacterAction('CONSUMABLE_ITEM', 'btn_heal_potion', false, '', ''),

    MINING: new CharacterAction('MINING', 'btn_pickaxe', false, '', ''),
    LUMBERJACKING: new CharacterAction('LUMBERJACKING', 'btn_lumber', false, '', ''),

    EQUIP_STORED_WEAPONS: new CharacterAction('EQUIP_STORED_WEAPONS', 'btn_romanian1_2', false,
        'actions.equipStoredWeaponsName',
        'actions.equipStoredWeaponsDescription'),

    CAMPING: new CharacterAction('CAMPING', 'btn_camp', true, 'actions.campingName', 'actions.campingDescription'),
    RESTING: new CharacterAction('RESTING', 'btn_rest', true, 'actions.restingName', 'actions.restingDescription'),
    CRAFTING: new CharacterAction('CRAFTING', '', false, 'crafting.title', ''),

    getActionByName(name: string): CharacterAction | undefined {
        const actions = [
            this.AUTO_ATTACK,
            this.POWER_STRIKE,
            this.PRECISE_SHOT,
            this.MAGIC_ARROW,
            this.BURNING_FLAMES,
            this.HEALING_SPELL,
            this.WEAPON_SPECIAL_ATTACK,
            this.HEAL,
            this.HEALING_POTION,
            this.MANA_POTION,
            this.STAMINA_POTION,
            this.CONSUMABLE_ITEM,
            this.MINING,
            this.LUMBERJACKING,
            this.EQUIP_STORED_WEAPONS,
            this.CAMPING,
            this.RESTING,
            this.CRAFTING,
        ]

        return actions.find((action) => action.name === name)
    }
}
