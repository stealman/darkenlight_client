<template>
    <div class="character-tab-panel">
        <div class="character-overview-header">
            <div class="character-overview-title-row">
                <div class="character-overview-resource character-overview-resource--health" :style="{'--resource-fill': healthValue.width}">
                    <span class="character-overview-resource-label ui-text-gradient ui-text-gradient--accent">HP</span>
                    <span class="character-overview-resource-value ui-text-gradient ui-text-gradient--accent">{{ healthValue.text }}</span>
                </div>
                <div class="character-overview-identity">
                    <img v-if="gameClass" class="class-medallion" :src="classIcon(gameClass.key)" alt="" />
                    <div class="character-overview-name">
                        <span v-if="!member" class="ui-text-gradient">{{ myChar?.name }}</span>
                        <span
                            v-if="gameClassName"
                            :class="['character-overview-class-name', 'ui-text-gradient', 'ui-text-gradient--accent', `character-overview-class-name--${gameClassKey}`]"
                        >
                            {{ gameClassName }}
                        </span>
                    </div>
                </div>
                <div v-if="manaValue.limit > 0" class="character-overview-resource character-overview-resource--mana" :style="{'--resource-fill': manaValue.width}">
                    <span class="character-overview-resource-label ui-text-gradient ui-text-gradient--accent">MP</span>
                    <span class="character-overview-resource-value ui-text-gradient ui-text-gradient--accent">{{ manaValue.text }}</span>
                </div>
            </div>
            <div class="character-overview-attributes">
                <section
                    v-for="attribute in attributes"
                    :key="attribute.key"
                    :class="['character-overview-attribute', `character-overview-attribute--${attribute.key}`]"
                >
                    <div class="character-overview-attribute-base">
                        <span class="character-overview-attribute-label">
                            <CharacterStatIcon :stat="attribute.key" />{{ attribute.label }}
                        </span>
                        <AttributeProgressValue v-if="combat.training" :stat="attribute.key" :label="attribute.label"
                            :value="attribute.value" :progress="combat.training[attribute.key]" />
                        <span v-else class="character-overview-attribute-value ui-text-gradient ui-text-gradient--accent">{{ attribute.value }}</span>
                    </div>
                    <div class="character-overview-derived-stats">
                        <div v-for="stat in attribute.stats" :key="stat.key" class="character-overview-derived-stat"
                             :class="'element' in stat ? ['character-overview-element', `character-overview-element--${stat.element}`] : null">
                            <span class="character-overview-derived-label" :title="stat.label">{{ stat.label }}</span>
                            <span class="character-overview-derived-value" :class="{'ui-text-gradient': !('element' in stat)}">{{ stat.value }}</span>
                        </div>
                    </div>
                </section>
            </div>
            <span class="resistance-title">{{ t('character.resistances.title') }}</span>
            <div class="character-overview-attributes" role="group" :aria-label="t('character.resistances.title')">
                <div v-for="resistance in resistances" :key="resistance.key"
                     :class="['character-overview-attribute', 'character-overview-element', `character-overview-element--${resistance.key}`]">
                    <div class="character-overview-derived-stats">
                        <div class="character-overview-derived-stat resistance-stat" :title="resistance.title">
                            <span class="character-overview-derived-label resistance-label">
                                <CharacterStatIcon :stat="resistance.key" />{{ resistance.label }}
                            </span>
                            <span class="character-overview-derived-value">{{ resistance.value }}</span>
                        </div>
                    </div>
                </div>
            </div>
            <ClothingColors v-if="!member && myChar" :key="myChar.id" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { MyPlayer } from '@/data/myPlayer'
import { attributeLabels, MyCombatData } from '@/data/myCombatData'
import { PartyManager } from '@/data/partyManager'
import type { Item } from '@/data/items/item'
import type { PartyMemberDetailsData } from '@/network/messageIfs'
import { classIcon } from '@/gui/classIcon'
import CharacterStatIcon from './CharacterStatIcon.vue'
import ClothingColors from './ClothingColors.vue'
import AttributeProgressValue from './AttributeProgressValue.vue'
import { useI18n } from '@/i18n'
import { CombatMath } from '@game/game/mechanics/combatMath'
import { type DamageElement, MAX_CHARACTER_ELEMENTAL_RESISTANCE } from '@game/game/mechanics/constants'

const { t, locale } = useI18n()
const resistanceFormat = computed(() => new Intl.NumberFormat(locale.value, {maximumFractionDigits: 2}))

const props = defineProps<{member?: PartyMemberDetailsData, weapon?: Item}>()
const myChar = MyPlayer.myCharRef
const combat = computed(() => props.member ? props.member.combat : MyCombatData)
const partyMember = computed(() => PartyManager.state.value?.members.find(member => member.id === props.member?.id))
const equipmentVersion = ref(0)

const gameClass = computed(() => props.member?.gameClass ?? myChar.value?.gameClass)
const gameClassKey = computed(() => gameClass.value?.key.toLowerCase() ?? '')

const gameClassName = computed(() => {
    if (!gameClass.value) {
        return ''
    }

    const localizationKey = `classes.${gameClassKey.value}`
    const localizedName = t(localizationKey)
    return localizedName === localizationKey ? gameClass.value.name : localizedName
})

function resource(key: 'hp' | 'mp', max: 'maxHp' | 'maxMp') {
    return computed(() => {
        if (!props.member) MyPlayer.resourceVersion.value
        const resources = props.member ? partyMember.value : myChar.value
        const value = Math.max(0, resources?.[key] ?? 0)
        const limit = Math.max(0, resources?.[max] ?? 0)
        const fill = limit ? Math.min(1, value / limit) : 0
        return {limit, text: Math.round(value) + ' / ' + Math.round(limit), width: 100 * fill + '%'}
    })
}
const healthValue = resource('hp', 'maxHp')
const manaValue = resource('mp', 'maxMp')

const autoAttackCooldownSeconds = computed(() => (combat.value.aaCd / 1000).toFixed(2))
const resistanceOrder: readonly DamageElement[] = ['fire', 'nature', 'air', 'water']
const resistances = computed(() => resistanceOrder.map(key => {
    const raw = combat.value.elementalResistances[key]
    const effective = CombatMath.getEffectiveElementalResistance(raw, MAX_CHARACTER_ELEMENTAL_RESISTANCE)
    const label = t(`character.resistances.${key}`)
    return {
        key,
        label,
        value: `${resistanceFormat.value.format(effective)}%`,
        title: t('character.resistances.total', {element: label, value: resistanceFormat.value.format(raw)}) + '\n' + t(`character.resistances.coverage.${key}`),
    }
}))
const damageTypeLabels: Record<string, string> = {
    PHYSICAL_SLASH: 'vendor.damageSlash',
    PHYSICAL_PIERCE: 'vendor.damagePierce',
    PHYSICAL_BLUNT: 'vendor.damageBlunt',
}

const equippedWeaponDamageType = computed(() => {
    equipmentVersion.value
    const weapon = props.member ? props.weapon : myChar.value?.getWeapon()
    const damageTypes = weapon?.damageTypes ?? []

    return damageTypes.length
        ? damageTypes.map((type) => t(damageTypeLabels[type] ?? type)).join(' / ')
        : null
})

const refreshEquippedWeaponDamageType = () => {
    equipmentVersion.value++
}

onMounted(() => {
    if (!props.member) window.addEventListener('ui:inventory-updated', refreshEquippedWeaponDamageType)
})

onUnmounted(() => {
    window.removeEventListener('ui:inventory-updated', refreshEquippedWeaponDamageType)
})

const magicPowerStats = computed(() => {
    const base = {key: 'magicPower', label: t('character.magicPower'), value: Math.round(combat.value.magicPower)}
    const bonus = combat.value.specializedMagicPower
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
        key: 'str' as const,
        label: t(attributeLabels.str),
        value: combat.value.str,
        stats: [
            {
                key: 'physicalAttack',
                label: t('vendor.attack'),
                value: Math.round(combat.value.patk),
            },
            { key: 'damageType', label: t('vendor.attackType'), value: equippedWeaponDamageType.value ?? '-' },
            { key: 'attackSpeed', label: t('vendor.speed'), value: `${autoAttackCooldownSeconds.value}s` },
        ],
    },
    {
        key: 'agi' as const,
        label: t(attributeLabels.agi),
        value: combat.value.agi,
        stats: [
            { key: 'physicalDefense', label: t('character.physicalDefense'), value: Math.round(combat.value.armor) },
            { key: 'precision', label: t('character.precision'), value: Math.round(combat.value.precision) },
            { key: 'defense', label: t('character.defense'), value: Math.round(combat.value.defense) },
        ],
    },
    {
        key: 'int' as const,
        label: t(attributeLabels.int),
        value: combat.value.int,
        stats: [
            ...magicPowerStats.value,
            { key: 'interference', label: t('character.interference'), value: combat.value.arcaneInterference },
        ],
    },
    {
        key: 'wis' as const,
        label: t(attributeLabels.wis),
        value: combat.value.wis,
        stats: [
            { key: 'magicDefense', label: t('items.jewelry.defense'), value: Math.round(combat.value.magicDefense) },
        ],
    },
])
</script>

<style scoped>
.character-tab-panel {
    width: 100%;
    min-height: 100%;
    color: var(--paper);
}

.character-overview-header {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-xl);
    padding: var(--space-lg) var(--space-sm);
    box-sizing: border-box;
}

.character-overview-identity {
    grid-column: 2 / span 2;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-md);
}

.character-overview-identity .class-medallion {
    width: clamp(32px, 5vmin, 50px);
    flex: none;
}

.character-overview-name {
    min-width: 0;
    font: 600 clamp(1.05rem, 3vmin, 1.65rem)/1.3 var(--font-title);
    text-align: center;
    white-space: nowrap;
}

.character-overview-name > span {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    vertical-align: middle;
}

.character-overview-class-name {
    --ui-text-gradient-accent: var(--character-class-color);
    display: block;
    font: 500 1rem var(--font-body);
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
    gap: var(--space-sm);
}

.character-overview-resource {
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: var(--space-compact);
    font-size: clamp(.85rem, 2vmin, 1.15rem);
    position: relative;
    padding-bottom: var(--space-lg);
    line-height: 1.15;
    white-space: nowrap;
}

.character-overview-resource::before,
.character-overview-resource::after {
    content: '';
    position: absolute;
    inset: auto 0 0;
    height: 7px;
    border-radius: var(--radius);
}

.character-overview-resource::before {
    background: linear-gradient(90deg, rgba(var(--character-resource-color), .5), rgb(var(--character-resource-color))) left / var(--resource-fill) 100% no-repeat, var(--ink);
    box-shadow: var(--track-shadow);
    transition: background-size .3s ease;
}

.character-overview-resource::after {
    clip-path: inset(0 calc(100% - var(--resource-fill)) 0 0);
    transition: clip-path .3s ease;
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

.character-overview-resource--mana::before {
    box-shadow: 0 0 0 1px rgb(var(--character-resource-color)), var(--track-shadow);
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
    gap: var(--space-sm);
}

.character-overview-attribute {
    --character-attribute-accent: var(--ui-base);

    container-type: inline-size;
    min-width: 0;
    display: flex;
    flex-direction: column;
    border: var(--edge);
    border-radius: var(--radius);
    background: var(--inset);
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
    gap: var(--space-sm);
    padding: var(--space-md) var(--space-xs) var(--space-sm);
    background: radial-gradient(ellipse at top, rgba(var(--character-attribute-accent), .16), transparent 80%);
    border-bottom: var(--edge);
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

.character-overview-attribute-label,
.resistance-label {
    display: flex;
    align-items: center;
    gap: var(--space-compact);
}

.character-overview-attribute-label {
    justify-content: center;
    flex-wrap: wrap;
    max-width: 100%;
    font: 600 clamp(.9rem, 2vmin, 1.15rem) var(--font-title);
    line-height: 1.15;
    text-align: center;
    overflow-wrap: anywhere;
}

.character-overview-attribute-value {
    --ui-text-gradient-accent: var(--character-attribute-accent);
    font-size: clamp(1.6rem, 4.5vmin, 2.5rem);
    font-weight: 700;
    line-height: 1;
}

.character-overview-derived-stats {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    padding: var(--space-lg) var(--space-md);
}

.character-overview-derived-stat {
    min-width: 0;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
    font-size: 1rem;
    line-height: 1.2;
}

.resistance-stat {
    align-items: center;
    flex-wrap: wrap;
}

.character-overview-derived-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.character-overview-attribute--int .character-overview-derived-label,
.character-overview-attribute--wis .character-overview-derived-label {
    white-space: normal;
}

.character-overview-derived-value {
    flex: 0 0 auto;
    font-weight: 700;
    white-space: nowrap;
}

.resistance-title {
    font: 600 1.2rem var(--font-title);
    color: var(--gold);
}

@container (max-width: 154px) {
    .character-overview-attribute-label {
        flex-direction: column;
        gap: var(--space-2xs);
    }
}

@media (max-width: 760px), (max-height: 560px) {
    .character-overview-header { gap: var(--space-md); padding: var(--space-xs); }
    .character-overview-attribute-base, .character-overview-derived-stats { padding: var(--space-sm); }
    .character-overview-derived-stat { font-size: .9rem; }
}
@media (max-width: 690px) {
    .character-overview-resource { flex-wrap: wrap; }
    .character-overview-resource-value { font-size: var(--font-small); }
    .character-overview-attributes {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
</style>
