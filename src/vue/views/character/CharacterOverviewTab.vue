<template>
    <div class="character-tab-panel">
        <div class="character-overview-header">
            <div class="character-overview-title-row">
                <div class="character-overview-resource character-overview-resource--health">
                    <span class="character-overview-resource-label ui-text-gradient ui-text-gradient--accent">HP</span>
                    <span class="character-overview-resource-value ui-text-gradient ui-text-gradient--accent">{{ healthValue }}</span>
                </div>
                <div class="character-overview-name">
                    <span class="ui-text-gradient">{{ characterName }}</span>
                    <span
                        v-if="gameClassName"
                        :class="['character-overview-class-name', 'ui-text-gradient', 'ui-text-gradient--accent', `character-overview-class-name--${gameClassKey}`]"
                    >
                        {{ gameClassName }}
                    </span>
                </div>
                <div class="character-overview-resource character-overview-resource--mana">
                    <span class="character-overview-resource-label ui-text-gradient ui-text-gradient--accent">MP</span>
                    <span class="character-overview-resource-value ui-text-gradient ui-text-gradient--accent">{{ manaValue }}</span>
                </div>
            </div>
            <div class="character-overview-attributes">
                <section
                    v-for="attribute in attributes"
                    :key="attribute.key"
                    :class="['character-overview-attribute', `character-overview-attribute--${attribute.key}`]"
                >
                    <div class="character-overview-attribute-base">
                        <span class="character-overview-attribute-label">{{ attribute.label }}</span>
                        <span class="character-overview-attribute-value ui-text-gradient ui-text-gradient--accent">{{ attribute.value }}</span>
                    </div>
                    <div v-if="attribute.stats.length" class="character-overview-derived-stats">
                        <div v-for="stat in attribute.stats" :key="stat.key" class="character-overview-derived-stat"
                             :class="'element' in stat ? ['character-overview-element', `character-overview-element--${stat.element}`] : null">
                            <span class="character-overview-derived-label" :title="stat.label">{{ stat.label }}</span>
                            <span class="character-overview-derived-value" :class="{'ui-text-gradient': !('element' in stat)}">{{ stat.value }}</span>
                        </div>
                    </div>
                    <div v-else class="character-overview-derived-placeholder"></div>
                </section>
            </div>
            <span class="character-overview-derived-label">{{ t('character.resistances.title') }}</span>
            <div class="character-overview-attributes" role="group" :aria-label="t('character.resistances.title')">
                <div v-for="resistance in resistances" :key="resistance.key"
                     :class="['character-overview-attribute', 'character-overview-element', `character-overview-element--${resistance.key}`]">
                    <div class="character-overview-derived-stats">
                        <div class="character-overview-derived-stat" :title="resistance.title">
                            <span class="character-overview-derived-label">{{ resistance.label }}</span>
                            <span class="character-overview-derived-value">{{ resistance.value }}</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { MyPlayer } from '@/data/myPlayer'
import { MyCombatData } from '@/data/myCombatData'
import { useI18n } from '@/i18n'
import { CombatMath } from '@game/game/mechanics/combatMath'
import { type DamageElement, MAX_CHARACTER_ELEMENTAL_RESISTANCE } from '@game/game/mechanics/constants'

const { t } = useI18n()

const myChar = MyPlayer.myCharRef
const equipmentVersion = ref(0)

const characterName = computed(() => myChar.value?.name ?? '')
const gameClassKey = computed(() => myChar.value?.gameClass?.key.toLowerCase() ?? '')

const gameClassName = computed(() => {
    const gameClass = myChar.value?.gameClass
    if (!gameClass) {
        return ''
    }

    const localizationKey = `classes.${gameClass.key.toLowerCase()}`
    const localizedName = t(localizationKey)
    return localizedName === localizationKey ? gameClass.name : localizedName
})

const healthValue = computed(() => {
    MyPlayer.resourceVersion.value
    const character = myChar.value

    return `${Math.round(Math.max(0, character?.hp ?? 0))} / ${Math.round(Math.max(0, character?.maxHp ?? 0))}`
})

const manaValue = computed(() => {
    MyPlayer.resourceVersion.value
    const character = myChar.value

    return `${Math.round(Math.max(0, character?.mp ?? 0))} / ${Math.round(Math.max(0, character?.maxMp ?? 0))}`
})

const autoAttackCooldownSeconds = computed(() => (MyCombatData.aaCd / 1000).toFixed(2))
const resistanceOrder: readonly DamageElement[] = ['fire', 'nature', 'air', 'water']
const resistances = computed(() => resistanceOrder.map(key => {
    const raw = MyCombatData.elementalResistances[key]
    const effective = CombatMath.getEffectiveElementalResistance(raw, MAX_CHARACTER_ELEMENTAL_RESISTANCE)
    const label = t(`character.resistances.${key}`)
    return {
        key,
        label,
        value: `${effective}%`,
        title: t('character.resistances.total', {element: label, value: raw}) + '\n' + t(`character.resistances.coverage.${key}`),
    }
}))
const damageTypeLabels: Record<string, string> = {
    PHYSICAL_SLASH: 'vendor.damageSlash',
    PHYSICAL_PIERCE: 'vendor.damagePierce',
    PHYSICAL_BLUNT: 'vendor.damageBlunt',
}

const equippedWeaponDamageType = computed(() => {
    equipmentVersion.value
    const damageTypes = myChar.value?.getWeapon()?.damageTypes ?? []

    return damageTypes.length
        ? damageTypes.map((type) => t(damageTypeLabels[type] ?? type)).join(' / ')
        : null
})

const refreshEquippedWeaponDamageType = () => {
    equipmentVersion.value++
}

onMounted(() => {
    window.addEventListener('ui:inventory-updated', refreshEquippedWeaponDamageType)
})

onUnmounted(() => {
    window.removeEventListener('ui:inventory-updated', refreshEquippedWeaponDamageType)
})

const magicPowerStats = computed(() => {
    if (!MyCombatData.magicPower) return []
    const base = {key: 'magicPower', label: t('character.magicPower'), value: Math.round(MyCombatData.magicPower)}
    const bonus = MyCombatData.specializedMagicPower
    if (!bonus) return [base]
    return [base, {
        key: 'specializedMagicPower',
        element: bonus.school,
        label: t(`character.schoolPower.${bonus.school}`),
        value: Math.round(bonus.power),
    }]
})

const attributes = computed(() => [
    {
        key: 'str',
        label: t('character.strength'),
        value: MyCombatData.str,
        stats: [
            {
                key: 'physicalAttack',
                label: t('vendor.attack'),
                value: Math.round(MyCombatData.patk),
            },
            { key: 'damageType', label: t('vendor.attackType'), value: equippedWeaponDamageType.value ?? '-' },
            { key: 'attackSpeed', label: t('vendor.speed'), value: `${autoAttackCooldownSeconds.value}s` },
        ],
    },
    {
        key: 'agi',
        label: t('character.agility'),
        value: MyCombatData.agi,
        stats: [
            { key: 'physicalDefense', label: t('character.physicalDefense'), value: Math.round(MyCombatData.armor) },
            { key: 'precision', label: t('character.precision'), value: Math.round(MyCombatData.precision) },
            { key: 'defense', label: t('character.defense'), value: Math.round(MyCombatData.defense) },
        ],
    },
    {
        key: 'int',
        label: t('character.intelligence'),
        value: MyCombatData.int,
        stats: gameClassKey.value === 'fighter' ? magicPowerStats.value : [
            ...magicPowerStats.value,
            { key: 'interference', label: t('character.interference'), value: MyCombatData.arcaneInterference },
        ],
    },
    {
        key: 'wis',
        label: t('character.wisdom'),
        value: MyCombatData.wis,
        stats: [],
    },
])
</script>

<style scoped>
.character-tab-panel {
    width: 100%;
    min-height: 100%;
    color: rgb(var(--ui-base));
}

.character-overview-header {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    padding: 4px 8px 8px;
    box-sizing: border-box;
}

.character-overview-name {
    grid-column: 2 / span 2;
    max-width: 100%;
    font-size: clamp(15px, 2.1vh, 19px);
    font-weight: 700;
    line-height: 1.15;
    text-align: center;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.character-overview-name > span:first-child {
    font-weight: 400;
}

.character-overview-class-name {
    --ui-text-gradient-accent: var(--character-class-color);
    margin-left: 0.4em;
    font-weight: 700;
}

.character-overview-class-name--fighter {
    --character-class-color: var(--ui-accent-red);
}

.character-overview-class-name--mystic {
    --character-class-color: var(--ui-accent-purple);
}

.character-overview-class-name--gm {
    --character-class-color: var(--ui-base);
}

.character-overview-title-row {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    align-items: center;
    gap: 7px;
}

.character-overview-resource {
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: clamp(11px, 1.55vh, 14px);
    line-height: 1.15;
    white-space: nowrap;
}

.character-overview-resource--health {
    grid-column: 1;
    --character-resource-color: var(--ui-accent-red);
    justify-content: flex-start;
}

.character-overview-resource--mana {
    grid-column: 4;
    --character-resource-color: var(--ui-accent-blue);
    justify-content: flex-end;
}

.character-overview-resource-label {
    --ui-text-gradient-accent: var(--character-resource-color);
    font-weight: 700;
}

.character-overview-resource-value {
    overflow: hidden;
    --ui-text-gradient-accent: var(--character-resource-color);
    font-weight: 700;
    text-overflow: ellipsis;
}

.character-overview-attributes {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 7px;
}

.character-overview-attribute {
    --character-attribute-accent: var(--ui-base);

    min-width: 0;
    display: flex;
    flex-direction: column;
    border: 1px solid rgba(var(--ui-darker), 0.7);
    background: rgba(var(--ui-darker), 0.2);
    box-shadow: inset 0 2px 0 rgba(var(--character-attribute-accent), 0.7);
}

.character-overview-attribute--str,
.character-overview-element--fire {
    --character-attribute-accent: var(--ui-accent-red);
}

.character-overview-attribute--agi,
.character-overview-element--nature {
    --character-attribute-accent: var(--ui-attribute-agility);
}

.character-overview-attribute--int {
    --character-attribute-accent: var(--ui-accent-purple);
}

.character-overview-element--air {
    --character-attribute-accent: var(--ui-item-special-stat);
}

.character-overview-attribute--wis,
.character-overview-element--water {
    --character-attribute-accent: var(--ui-accent-blue);
}

.character-overview-attribute-base {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 7px 5px 6px;
    border-bottom: 1px solid rgba(var(--ui-darker), 0.55);
}

.character-overview-attribute-label,
.character-overview-derived-label {
    color: rgb(var(--ui-dark));
}

.character-overview-element .character-overview-derived-label,
.character-overview-element .character-overview-derived-value,
.character-overview-attribute-label {
    color: rgb(var(--character-attribute-accent));
}

.character-overview-attribute-label {
    overflow: hidden;
    font-size: clamp(10px, 1.45vh, 13px);
    line-height: 1.15;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.character-overview-attribute-value {
    --ui-text-gradient-accent: var(--character-attribute-accent);
    font-size: clamp(19px, 3vh, 28px);
    font-weight: 700;
    line-height: 1;
}

.character-overview-derived-stats {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 7px 7px 8px;
}

.character-overview-derived-placeholder {
    flex: 1 1 auto;
    min-height: 56px;
}

.character-overview-derived-stat {
    min-width: 0;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 5px;
    font-size: clamp(10px, 1.35vh, 12px);
    line-height: 1.2;
}

.character-overview-derived-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.character-overview-attribute--int .character-overview-derived-label {
    white-space: normal;
}

.character-overview-derived-value {
    flex: 0 0 auto;
    font-weight: 700;
    white-space: nowrap;
}

@media (max-width: 500px) {
    .character-overview-attributes {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
</style>
