<template>
    <div class="character-tab-panel character-skills-tab">
        <section v-for="category in visibleSkillCategories" :key="category.key" class="skill-category">
            <h3 class="skill-category-title"><span class="ui-text-gradient">{{ t(`skills.categories.${category.key}`) }}</span></h3>
            <div class="skill-list">
                <div
                    v-for="skill in category.skills"
                    :key="skill.key"
                    class="skill-row"
                    :class="{
                        'skill-row--expanded': expandedSkillKey === skill.key,
                    }"
                >
                    <div
                        class="skill-row-summary"
                        :class="{
                            'skill-row--untrained': !skill.progress,
                        }"
                        role="button"
                        tabindex="0"
                        :aria-expanded="expandedSkillKey === skill.key"
                        :aria-controls="skillDetailsId(skill.key)"
                        @click="toggleSkillDetails(skill.key)"
                        @keydown.enter="toggleSkillDetails(skill.key)"
                        @keydown.space.prevent="toggleSkillDetails(skill.key)"
                    >
                    <span :class="['skill-name', { 'ui-text-gradient': skill.progress }]">{{ skill.name }}</span>
                    <template v-if="skill.progress && skill.rank < skill.cap">
                        <span class="skill-progress-rank skill-progress-rank--current">{{ getSkillRankName(skill.rank) }}</span>
                        <div
                            v-if="skill.nextExperienceRequired != null"
                            class="skill-progress-stack"
                            @mouseenter="showSkillProgressTooltip(skill, $event)"
                            @mousemove="moveSkillProgressTooltip(skill.key, $event)"
                            @mouseleave="hideSkillProgressTooltip(skill.key)"
                            @click.stop="toggleSkillProgressTooltip(skill, $event)"
                        >
                            <div class="skill-progress-row">
                                <span class="skill-progress-track" role="progressbar" :aria-label="skill.name" :aria-valuenow="Math.floor(skill.experiencePercent)">
                                    <span class="skill-progress-fill" :style="{ width: `${skill.experiencePercent}%` }"></span>
                                </span>
                            </div>
                        </div>
                        <span class="skill-progress-rank skill-progress-rank--next">{{ getSkillRankName(skill.rank + 1) }}</span>
                        <span class="skill-percent" v-if="skill.nextExperienceRequired != null">{{ Math.floor(skill.experiencePercent) }}%</span>
                    </template>
                    <template v-else-if="skill.progress">
                        <span class="skill-progress-rank skill-progress-rank--current">
                            {{ getSkillRankName(skill.rank) }}
                        </span>
                        <span class="skill-maximum-state">
                            {{ t('skills.progress.highestLevelFor') }}
                            <span :class="['skill-maximum-state-class', `skill-maximum-state-class--${gameClassKey}`]">
                                {{ gameClassName }}
                            </span>
                        </span>
                    </template>
                    <template v-else>
                        <span class="skill-progress-state">
                            {{ t('skills.progress.learnNovice') }}
                        </span>
                    </template>
                    </div>
                    <div
                        class="skill-details-wrapper"
                        :class="{ 'skill-details-wrapper--expanded': expandedSkillKey === skill.key }"
                        :aria-hidden="expandedSkillKey !== skill.key"
                    >
                        <div class="skill-details-clip">
                            <div :id="skillDetailsId(skill.key)" class="skill-details">
                                <div class="skill-detail-rank">
                                    <span class="skill-detail-label">{{ t('skills.details.currentRank') }}</span>
                                    <strong class="skill-detail-value">{{ getSkillRankName(skill.rank) }}</strong>
                                </div>
                                <div class="skill-detail-rank">
                                    <span class="skill-detail-label">{{ t('skills.details.classMaximumRank') }}</span>
                                    <strong class="skill-detail-value">{{ getSkillRankName(skill.cap) }}</strong>
                                </div>
                                <div class="skill-bonus-list">
                                    <div v-if="skill.key === 'preciseShot'" class="skill-bonus-row">
                                        <span
                                            class="skill-bonus-label"
                                            :class="{ 'skill-bonus-label--active': skill.skillBonusUnlocked }"
                                        >{{ t('skills.bonuses.skillBonus') }}</span>
                                        <span class="skill-bonus-value">
                                            <strong class="skill-bonus-value-emphasis">{{ t('skills.bonuses.alwaysPerfectHitEmphasis') }}</strong><span>{{ t('skills.bonuses.alwaysPerfectHitSuffix') }}</span>
                                        </span>
                                    </div>
                                    <div class="skill-bonus-row">
                                        <span
                                            class="skill-bonus-label"
                                            :class="{
                                                'skill-bonus-label--active': skill.skillBonusUnlocked,
                                                'skill-bonus-label--unknown': !skill.skillBonus && !skill.maxWood && !skill.miningMaxOre && !skill.huntingMaxHide && !skill.bonusDescriptionTranslationKey,
                                            }"
                                        >{{ skill.key === 'preciseShot' ? '' : t('skills.bonuses.skillBonus') }}</span>
                                        <span v-if="skill.maxWood" class="skill-bonus-value"><span>{{ lumberjackingBonusParts[0] }}</span><strong class="skill-bonus-value-emphasis">{{ skill.maxWood }}</strong><span>{{ lumberjackingBonusParts[1] }}</span><span v-if="skill.woodCapacityPreservationPercent > 0"> {{ t('skills.bonuses.lumberjackingCapacityPreservation', {percent: skill.woodCapacityPreservationPercent}) }}</span></span>
                                        <span v-else-if="skill.miningMaxOre" class="skill-bonus-value"><span>{{ miningBonusParts[0] }}</span><strong class="skill-bonus-value-emphasis">{{ skill.miningMaxOre }}</strong><span>{{ miningBonusParts[1] }}</span></span>
                                        <span v-else-if="skill.huntingMaxHide" class="skill-bonus-value"><span>{{ huntingHideBonusParts[0] }}</span><strong class="skill-bonus-value-emphasis">{{ skill.huntingMaxHide }}</strong><span>{{ huntingHideBonusParts[1] }}</span><template v-if="skill.huntingMaxBowstring"><span>{{ huntingBowstringBonusParts[0] }}</span><strong class="skill-bonus-value-emphasis">{{ skill.huntingMaxBowstring }}</strong><span>{{ huntingBowstringBonusParts[1] }}</span></template></span>
                                        <span v-else-if="skill.key === 'cooking'" class="skill-bonus-value"><span>{{ productionBonusParts(skill.key)[0] }}</span><strong class="skill-bonus-value-emphasis">{{ skill.rank * 5 }} %</strong><span>{{ productionBonusParts(skill.key)[1] }}</span></span>
                                        <span v-else-if="skill.bonusDescriptionTranslationKey" class="skill-bonus-value">{{ t(skill.bonusDescriptionTranslationKey) }}</span>
                                        <span v-else-if="skill.skillBonus" class="skill-bonus-value">
                                            <strong class="skill-bonus-value-emphasis">{{ skill.skillBonus.percentage }}</strong><span>{{ t(skill.skillBonus.effectTranslationKey) }}</span><strong v-if="skill.skillBonus.target" class="skill-bonus-value-emphasis">{{ skill.skillBonus.target }}</strong><span>{{ t(skill.skillBonus.perRankTranslationKey, { percent: skill.skillBonus.perRank, amount: skill.skillBonus.perRank }) }}</span>
                                        </span>
                                        <strong v-else class="skill-bonus-value skill-bonus-value--unknown">{{ unknownBonusLabel }}</strong>
                                    </div>
                                    <template v-if="skill.category !== 'magic'">
                                        <div class="skill-bonus-row">
                                            <span
                                                class="skill-bonus-label"
                                                :class="{ 'skill-bonus-label--active': skill.expertBonusUnlocked, 'skill-bonus-label--unknown': skill.cap < 4 || (skill.key !== 'shields' && skill.key !== 'bows' && skill.key !== 'hunting' && skill.key !== 'mining' && skill.key !== 'lumberjacking' && skill.key !== 'cooking') }"
                                            >{{ t('skills.bonuses.expertBonus') }}</span>
                                            <span v-if="skill.cap >= 4 && skill.key === 'cooking'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.expertBonusUnlocked }">{{ t('skills.bonuses.cookingSavings', {percent: 10}) }}</span>
                                            <span v-else-if="skill.cap >= 4 && skill.key === 'hunting'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.expertBonusUnlocked }">{{ t('skills.bonuses.huntingExtraMaterial', { percent: 25 }) }}</span>
                                            <span v-else-if="skill.cap >= 4 && (skill.key === 'mining' || skill.key === 'lumberjacking')" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.expertBonusUnlocked }">{{ t(skill.key === 'lumberjacking' ? 'skills.bonuses.lumberjackingStaminaReduction' : 'skills.bonuses.miningStaminaReduction', { percent: 15 }) }}</span>
                                            <span v-else-if="skill.cap >= 4 && skill.key === 'shields'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.expertBonusUnlocked }">{{ t('skills.bonuses.halvesShieldPrecisionPenalty') }}</span>
                                            <span v-else-if="skill.cap >= 4 && skill.key === 'bows'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.expertBonusUnlocked }">{{ t('skills.bonuses.eliminatesLongRangePenalty') }}</span>
                                            <strong v-else class="skill-bonus-value skill-bonus-value--unknown">{{ unknownBonusLabel }}</strong>
                                        </div>
                                        <div class="skill-bonus-row">
                                            <span
                                                class="skill-bonus-label"
                                                :class="{ 'skill-bonus-label--active': skill.masterBonusUnlocked, 'skill-bonus-label--unknown': skill.cap < 7 || (skill.key !== 'shields' && skill.key !== 'bows' && skill.key !== 'hunting' && skill.key !== 'mining' && skill.key !== 'lumberjacking' && skill.key !== 'cooking') }"
                                            >{{ t('skills.bonuses.masterBonus') }}</span>
                                            <span v-if="skill.cap >= 7 && skill.key === 'cooking'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.masterBonusUnlocked }">{{ t('skills.bonuses.cookingSavings', {percent: 20}) }}</span>
                                            <span v-else-if="skill.cap >= 7 && skill.key === 'hunting'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.masterBonusUnlocked }">{{ t('skills.bonuses.huntingExtraMaterial', { percent: 50 }) }}</span>
                                            <span v-else-if="skill.cap >= 7 && (skill.key === 'mining' || skill.key === 'lumberjacking')" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.masterBonusUnlocked }">{{ t(skill.key === 'lumberjacking' ? 'skills.bonuses.lumberjackingStaminaReduction' : 'skills.bonuses.miningStaminaReduction', { percent: 30 }) }}</span>
                                            <span v-else-if="skill.cap >= 7 && skill.key === 'shields'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.masterBonusUnlocked }">{{ t('skills.bonuses.eliminatesShieldPrecisionPenalty') }}</span>
                                            <span v-else-if="skill.cap >= 7 && skill.key === 'bows'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.masterBonusUnlocked }">{{ t('skills.bonuses.halvesShortRangePenalty') }}</span>
                                            <strong v-else class="skill-bonus-value skill-bonus-value--unknown">{{ unknownBonusLabel }}</strong>
                                        </div>
                                        <div class="skill-bonus-row">
                                            <span
                                                class="skill-bonus-label"
                                                :class="{ 'skill-bonus-label--active': skill.grandmasterBonusUnlocked, 'skill-bonus-label--unknown': skill.cap < 10 || (skill.key !== 'bows' && skill.key !== 'hunting' && skill.key !== 'mining' && skill.key !== 'lumberjacking' && skill.key !== 'cooking') }"
                                            >{{ t('skills.bonuses.grandmasterBonus') }}</span>
                                            <span v-if="skill.cap >= 10 && skill.key === 'cooking'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.grandmasterBonusUnlocked }">{{ t('skills.bonuses.cookingSavings', {percent: 30}) }}</span>
                                            <span v-else-if="skill.cap >= 10 && skill.key === 'hunting'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.grandmasterBonusUnlocked }">{{ t('skills.bonuses.huntingExtraMaterial', { percent: 75 }) }}</span>
                                            <span v-else-if="skill.cap >= 10 && (skill.key === 'mining' || skill.key === 'lumberjacking')" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.grandmasterBonusUnlocked }">{{ t(skill.key === 'lumberjacking' ? 'skills.bonuses.lumberjackingStaminaReduction' : 'skills.bonuses.miningStaminaReduction', { percent: 45 }) }}</span>
                                            <span v-else-if="skill.cap >= 10 && skill.key === 'bows'" class="skill-bonus-value" :class="{ 'skill-bonus-value--pending': !skill.grandmasterBonusUnlocked }">{{ t('skills.bonuses.eliminatesShortRangePenalty') }}</span>
                                            <strong v-else class="skill-bonus-value skill-bonus-value--unknown">{{ unknownBonusLabel }}</strong>
                                        </div>
                                    </template>
                                </div>
                                <p class="skill-description">{{ t(skill.descriptionTranslationKey) }}</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
        <section v-if="monsterKnowledge.length" class="skill-category">
            <h3 class="skill-category-title"><span class="ui-text-gradient">{{ t('skills.monsterKnowledge.title') }}</span></h3>
            <div class="skill-list">
                <div v-for="entry in monsterKnowledge" :key="entry.category" class="skill-row">
                    <div class="skill-row-summary monster-knowledge-row">
                        <span class="skill-name ui-text-gradient">{{ monsterCategoryName(entry.category) }}</span>
                        <span class="skill-progress-rank skill-progress-rank--current">{{ t('skills.monsterKnowledge.level', {level: entry.level}) }}</span>
                        <div class="skill-progress-stack"
                            @mouseenter="showMonsterProgressTooltip(entry, $event)"
                            @mousemove="TooltipOverlayManager.moveFromEvent(monsterTooltipKey(entry.category), $event)"
                            @mouseleave="TooltipOverlayManager.hideOwnerIfNotPinned(monsterTooltipKey(entry.category))"
                            @click.stop="showMonsterProgressTooltip(entry, $event, true)">
                            <div class="skill-progress-row">
                                <span class="skill-progress-track" role="progressbar" :aria-label="t('skills.monsterKnowledge.nextLevelProgress')"
                                    :aria-valuenow="entry.progressPercent || 0" aria-valuemin="0" aria-valuemax="100">
                                    <span class="skill-progress-fill" :style="{width: `${entry.progressPercent || 0}%`}"></span>
                                </span>
                            </div>
                        </div>
                        <span class="monster-knowledge-bonus">{{ t('skills.monsterKnowledge.damageBonus', {percent: entry.damageBonusPercent}) }}</span>
                    </div>
                </div>
            </div>
        </section>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { MyPlayer } from '@/data/myPlayer'
import { useI18n } from '@/i18n'
import type {MonsterKnowledgeTO, SkillKey, SkillProgressTO} from '@/network/messageIfs'
import {SkillDefinitions, skillRankTranslationKeys} from '@/data/skills/skillDefinitions'
import type {SkillCategoryKey, SkillDefinition} from '@/data/skills/skillDefinitions'
import { TooltipOverlayManager } from '@/gui/tooltipOverlayManager'
import { magicWeaponBonusPercent, spellBaseBonusPercent } from '@game/game/mechanics/magic'

const { locale, t } = useI18n()
const productionBonusParts = (skill: string) => t(`skills.bonuses.${skill}`, {percent: '{percent}'}).split('{percent}')
const lumberjackingBonusParts = computed(() => t('skills.bonuses.lumberjackingMaxWood', {wood: '{wood}'}).split('{wood}'))
const miningBonusParts = computed(() => t('skills.bonuses.miningMaxOre', { ore: '{ore}' }).split('{ore}'))
const huntingHideBonusParts = computed(() => t('skills.bonuses.huntingMaxHide', { hide: '{hide}' }).split('{hide}'))
const huntingBowstringBonusParts = computed(() => t('skills.bonuses.huntingMaxBowstring', { bowstring: '{bowstring}' }).split('{bowstring}'))
const myChar = MyPlayer.myCharRef
const monsterKnowledge = computed(() => (myChar.value?.monsterKnowledge || [])
    .filter(entry => entry.experience > 0)
    .slice().sort((a, b) => monsterCategoryName(a.category).localeCompare(monsterCategoryName(b.category), locale.value)))
const monsterCategoryName = (category: string) => {
    const key = `skills.monsterKnowledge.categories.${category}`
    const name = t(key)
    return name === key ? category : name
}
const expandedSkillKey = ref<SkillKey | null>(null)

const getSkillBonusValue = (skill: SkillDefinition, rank: number, progress?: SkillProgressTO) => {
    if (!skill.bonusKind || skill.bonusKind === 'mining') {
        return null
    }

    if (skill.bonusKind === 'magicPower' || skill.bonusKind === 'spellPower') {
        const weapon = skill.bonusKind === 'magicPower'
        const bonusPercent = weapon ? magicWeaponBonusPercent : spellBaseBonusPercent
        const perRank = bonusPercent(1)
        const bonus = bonusPercent(rank)
        return {percentage: `+${bonus.toLocaleString(locale.value)}%`, perRank: perRank.toLocaleString(locale.value), target: undefined,
            effectTranslationKey: weapon ? 'skills.bonuses.magicPower'
                : skill.key === 'healingSpell' ? 'skills.bonuses.spellHealing' : 'skills.bonuses.spellDamage',
            perRankTranslationKey: 'skills.bonuses.bonusPerRank'}
    }

    const armorBonus = skill.bonusKind === 'armor'
    const powerStrikeDamageBonus = skill.bonusKind === 'powerStrikeDamage'
    const preciseShotDamageBonus = skill.bonusKind === 'preciseShotDamage'
    const campingRestingRegenBonus = skill.bonusKind === 'campingRestingRegen'
    const bandageHealingBonus = skill.bonusKind === 'bandageHealing'
    const bonusPercent = campingRestingRegenBonus
        ? progress?.restingRegenBonusPercent
        : powerStrikeDamageBonus ? progress?.powerStrikeDamageBonusPercent
        : preciseShotDamageBonus ? progress?.preciseShotDamageBonusPercent
        : armorBonus ? progress?.armorBonusPercent : progress?.weaponAttackBonusPercent
    const bonusPercentPerRank = (campingRestingRegenBonus
        ? progress?.restingRegenBonusPercentPerRank
        : powerStrikeDamageBonus ? progress?.powerStrikeDamageBonusPercentPerRank
        : preciseShotDamageBonus ? progress?.preciseShotDamageBonusPercentPerRank
        : armorBonus ? progress?.armorBonusPercentPerRank : progress?.weaponAttackBonusPercentPerRank)
        ?? (campingRestingRegenBonus ? 25 : preciseShotDamageBonus ? 7.5 : 15)
    return {
        percentage: bandageHealingBonus
            ? `${progress?.bandageHealingAmountMinimum ?? rank}–${progress?.bandageHealingAmountMaximum ?? rank * 2}`
            : `+${bonusPercent ?? rank * bonusPercentPerRank}%`,
        perRank: bandageHealingBonus
            ? `${progress?.bandageHealingAmountMinimumPerRank ?? 1}–${progress?.bandageHealingAmountMaximumPerRank ?? 2}`
            : bonusPercentPerRank,
        target: skill.bonusTargetTranslationKey ? t(skill.bonusTargetTranslationKey) : undefined,
        effectTranslationKey: bandageHealingBonus
            ? 'skills.bonuses.healedHealth'
            : campingRestingRegenBonus
            ? 'skills.bonuses.restingRegenAtCampfire'
            : powerStrikeDamageBonus ? 'skills.bonuses.powerStrikeDamage'
            : preciseShotDamageBonus ? 'skills.bonuses.preciseShotDamage'
            : armorBonus ? 'skills.bonuses.armorOfType' : 'skills.bonuses.weaponAttackOfType',
        perRankTranslationKey: bandageHealingBonus
            ? 'skills.bonuses.healedHealthPerRank'
            : 'skills.bonuses.bonusPerRank',
    }
}

const skills = computed(() => {
    const skillSet = myChar.value?.skillSet
    const skillCaps = myChar.value?.skillCaps ?? {}

    return SkillDefinitions.filter((skill) => skillCaps[skill.key] != null).map((skill) => {
        const progress = skillSet?.[skill.key]
        const rank = progress?.rank ?? 0

        return {
            ...skill,
            progress,
            key: skill.key,
            name: t(skill.translationKey),
            rank,
            skillBonus: getSkillBonusValue(skill, rank, progress),
            woodCapacityPreservationPercent: progress?.lumberjackingCapacityPreservationPercent ?? 0,
            maxWood: skill.key === 'lumberjacking' && progress?.maxWoodResourceKey ? t(`items.resources.${progress.maxWoodResourceKey}`) : null,
            miningMaxOre: skill.key === 'mining' && progress?.maxMiningOreResourceKey
                ? t(`items.resources.${progress.maxMiningOreResourceKey}`) : undefined,
            huntingMaxHide: skill.key === 'hunting' && progress?.maxHuntingHideResourceKey
                ? t(`items.resources.${progress.maxHuntingHideResourceKey}`) : undefined,
            huntingMaxBowstring: skill.key === 'hunting' && progress?.maxHuntingBowstringResourceKey
                ? t(`items.resources.${progress.maxHuntingBowstringResourceKey}`) : undefined,
            skillBonusUnlocked: !!(skill.bonusKind || skill.bonusDescriptionTranslationKey || skill.key === 'lumberjacking' || skill.key === 'hunting') && rank >= 1,
            expertBonusUnlocked: rank >= 4,
            masterBonusUnlocked: rank >= 7,
            grandmasterBonusUnlocked: rank >= 10,
            nextExperienceRequired: progress?.nextExperienceRequired,
            experience: progress?.experience ?? 0,
            cap: skillCaps[skill.key] ?? 0,
            experiencePercent: progress?.nextExperienceRequired != null
                ? Math.min(100, Math.max(0, (progress.experience - (progress.currentExperienceRequired ?? 0)) /
                    (progress.nextExperienceRequired - (progress.currentExperienceRequired ?? 0)) * 100))
                : 0,
        }
    })
})

const skillCategoryOrder: SkillCategoryKey[] = ['weapons', 'magic', 'armor', 'utility', 'gathering']
const visibleSkillCategories = computed(() => skillCategoryOrder
    .map((key) => ({key, skills: skills.value.filter((skill) => skill.category === key)}))
    .filter((category) => category.skills.length > 0))
const skillDetailsId = (skill: SkillKey) => `skill-details-${skill}`
const toggleSkillDetails = (skill: SkillKey) => {
    expandedSkillKey.value = expandedSkillKey.value === skill ? null : skill
}

const unknownBonusLabel = computed(() => t('skills.bonuses.unknown'))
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

const getSkillRankName = (rank: number) => {
    const translationKey = skillRankTranslationKeys[rank]
    return translationKey ? t(translationKey) : t('skills.ranks.fallback', { rank })
}

const getSkillProgressTooltipOwnerKey = (skill: SkillKey) => `skill-progress-${skill}`

const formatSkillExperience = (experience: number) => {
    const roundedExperience = Math.round(Math.max(0, experience))
    if (roundedExperience > 9_999) {
        return `${(Math.floor(roundedExperience / 100) / 10).toFixed(1)}k`
    }

    return roundedExperience.toLocaleString(locale.value === 'cs' ? 'cs-CZ' : 'en-US')
}

const buildSkillProgressTooltip = (skill: {
    key: SkillKey
    name: string
    rank: number
    experience: number
    nextExperienceRequired?: number
}) => ({
    title: skill.name,
    titleMeta: getSkillRankName(skill.rank),
    titleClassName: 'ui-text-gradient',
    titleMetaClassName: 'ui-tooltip-title-meta--skill-rank',
    rows: [
        ...(skill.nextExperienceRequired != null ? [{
            label: t('skills.progress.experience'),
            separator: '',
            value: `${formatSkillExperience(skill.experience)} / ${formatSkillExperience(skill.nextExperienceRequired ?? 0)}`,
            className: 'ui-tooltip-row--experience',
        }] : []),
    ],
})

const monsterTooltipKey = (category: string) => `monster-knowledge-progress:${category}`
const showMonsterProgressTooltip = (entry: MonsterKnowledgeTO, event: MouseEvent, togglePinned = false) => {
    const options = {
        ownerKey: monsterTooltipKey(entry.category),
        event,
        content: {
            title: monsterCategoryName(entry.category),
            titleMeta: t('skills.monsterKnowledge.level', {level: entry.level}),
            titleClassName: 'ui-text-gradient',
            titleMetaClassName: 'ui-tooltip-title-meta--skill-rank',
            rows: [{
                label: t('skills.progress.experience'),
                separator: '',
                value: `${formatSkillExperience(entry.experience)} / ${formatSkillExperience(entry.nextExperienceRequired)}`,
                className: 'ui-tooltip-row--experience',
            }],
        },
    }
    if (togglePinned) TooltipOverlayManager.togglePinnedFromEvent(options)
    else if (!TooltipOverlayManager.pinned) TooltipOverlayManager.showFromEvent(options)
}

const showSkillProgressTooltip = (skill: Parameters<typeof buildSkillProgressTooltip>[0], event: MouseEvent) => {
    if (TooltipOverlayManager.pinned) {
        return
    }

    TooltipOverlayManager.showFromEvent({
        ownerKey: getSkillProgressTooltipOwnerKey(skill.key),
        event,
        content: buildSkillProgressTooltip(skill),
    })
}

const moveSkillProgressTooltip = (skill: SkillKey, event: MouseEvent) => {
    TooltipOverlayManager.moveFromEvent(getSkillProgressTooltipOwnerKey(skill), event)
}

const hideSkillProgressTooltip = (skill: SkillKey) => {
    TooltipOverlayManager.hideOwnerIfNotPinned(getSkillProgressTooltipOwnerKey(skill))
}

const toggleSkillProgressTooltip = (skill: Parameters<typeof buildSkillProgressTooltip>[0], event: MouseEvent) => {
    TooltipOverlayManager.togglePinnedFromEvent({
        ownerKey: getSkillProgressTooltipOwnerKey(skill.key),
        event,
        content: buildSkillProgressTooltip(skill),
    })
}

</script>

<style scoped>
.monster-knowledge-row {
    cursor: default;
}
.monster-knowledge-bonus { grid-column: 4 / -1; text-align: left; color: rgb(var(--ui-success)); font-variant-numeric: tabular-nums; }
.character-tab-panel {
    width: 100%;
    min-height: 100%;
}

.character-skills-tab {
    height: 100%;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    padding: var(--space-xs) var(--space-sm) var(--space-sm);
    box-sizing: border-box;
    color: var(--paper);
}

.skill-category + .skill-category { margin-top: var(--space-xl); }
.skill-category-title {
    margin: 0 0 var(--space-sm);
    display: flex;
    gap: var(--space-lg);
    align-items: center;
    font: 600 1.2rem/1.35 var(--font-title);
    letter-spacing: .045em;
}
.skill-category-title::before, .skill-category-title::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--rule);
}
.skill-list {
    border: var(--edge);
    background: var(--inset);
    border-radius: var(--radius);
    overflow: hidden;
}
.skill-row + .skill-row { border-top: var(--edge); }
.skill-row-summary {
    display: grid;
    grid-template-columns: 1.25fr 1fr 1.55fr 1fr 4ch 14px;
    align-items: center;
    gap: var(--space-md);
    min-height: 45px;
    padding: var(--space-xs) var(--space-lg);
    box-sizing: border-box;
    cursor: var(--ui-cursor-pointer);
    text-align: left;
}
.skill-row-summary::after {
    content: '';
    grid-column: -2;
    width: 7px;
    height: 7px;
    border: solid var(--bronze);
    border-width: 0 1px 1px 0;
    transform: rotate(45deg);
    transition: transform .18s;
}
.skill-row-summary:hover { background: var(--wash); }
.skill-row--expanded { background: var(--warm-wash); box-shadow: inset 3px 0 var(--bronze); }
.skill-row--expanded .skill-row-summary::after { transform: rotate(225deg); }
.skill-name { font-weight: 650; overflow-wrap: anywhere; }
.skill-row--untrained .skill-name, .skill-progress-state { color: var(--paper-dim); font-weight: 400; }
.skill-progress-state, .skill-maximum-state { grid-column: 2 / -2; text-align: right; color: var(--paper-dim); font-size: .94rem; }
.skill-maximum-state { grid-column: 3 / -2; }
.skill-progress-stack { padding: var(--space-sm) 0; }
.skill-progress-track {
    display: block;
    position: relative;
    height: 10px;
    border-radius: var(--radius);
    background: var(--ink);
    box-shadow: var(--track-shadow);
}
.skill-progress-track::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: repeating-linear-gradient(90deg, transparent 0 calc(10% - 1px), var(--line) calc(10% - 1px) 10%);
    box-shadow: inset 0 1px 2px var(--line);
}
.skill-progress-fill {
    height: 100%;
    display: block;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hud-hp-dark), var(--teal)), var(--liquid);
    background-blend-mode: soft-light;
    box-shadow: inset 0 2px 3px var(--teal), inset 0 -3px 4px var(--hud-hp-dark);
    transition: width .3s ease;
}
.skill-progress-rank { font-size: 1rem; color: var(--paper-dim); }
.skill-progress-rank--current { color: var(--gold); text-align: right; }
.skill-percent { color: var(--teal); font-size: .94rem; text-align: right; }

.skill-maximum-state-class {
    margin-left: 0.25em;
    font-weight: 700;
}

.skill-maximum-state-class--fighter {
    color: rgb(var(--ui-accent-red));
}

.skill-maximum-state-class--mystic {
    color: rgb(var(--ui-accent-purple));
}

.skill-maximum-state-class--gm {
    color: var(--paper);
}

.skill-row--untrained .skill-progress-state {
    grid-column: 2 / -1;
    font-size: 1em;
}

.skill-details-wrapper {
    display: grid;
    grid-template-rows: 0fr;
    overflow: hidden;
    transition: grid-template-rows 280ms cubic-bezier(0.22, 0.61, 0.36, 1);
}

.skill-details-wrapper--expanded {
    grid-template-rows: 1fr;
}

.skill-details-clip {
    min-height: 0;
    overflow: hidden;
}

.skill-details {
    display: grid;
    grid-template-columns: 180px minmax(0, 1fr);
    column-gap: var(--space-xl);
    row-gap: var(--space-xs);
    margin: var(--space-sm) var(--space-sm) 1px var(--space-md);
    min-height: 0;
    opacity: 0;
    padding: 0 0 var(--space-xs);
    transform: translateY(-4px);
    transition: opacity 150ms ease, transform 280ms cubic-bezier(0.22, 0.61, 0.36, 1);
}

.skill-details-wrapper--expanded .skill-details {
    opacity: 1;
    transform: translateY(0);
    transition-delay: 70ms, 0s;
}

.skill-detail-rank {
    display: flex;
    align-items: baseline;
    gap: 0.4em;
}

.skill-detail-label {
    color: rgb(var(--ui-dark));
}

.skill-detail-value {
    color: var(--paper);
    font-weight: 700;
}

.skill-bonus-list {
    display: contents;
}

.skill-bonus-row {
    display: contents;
}

.skill-bonus-row:first-child .skill-bonus-label,
.skill-bonus-row:first-child .skill-bonus-value {
    margin-top: var(--space-xs);
}

.skill-bonus-label {
    grid-column: 1;
    color: rgb(var(--ui-dark));
    text-align: left;
}

.skill-bonus-label--active,
.skill-bonus-value-emphasis {
    color: rgb(var(--ui-success));
}

.skill-bonus-value {
    grid-column: 2;
    color: var(--paper);
    font-weight: 400;
    text-align: left;
}

.skill-bonus-value-emphasis {
    display: inline-block;
    margin-inline: 0.3em;
    font-weight: 700;
}

.skill-bonus-value--pending {
    color: rgb(var(--ui-dark));
    font-weight: 400;
}

.skill-bonus-value-emphasis:first-child {
    margin-left: 0;
}

.skill-bonus-value--unknown {
    color: rgb(var(--ui-dark));
    font-size: 1em;
    font-weight: 400;
}

.skill-bonus-label--unknown:not(.skill-bonus-label--active),
.skill-bonus-value--unknown {
    color: rgb(var(--ui-darker));
}

.skill-description {
    grid-column: 1 / -1;
    margin: var(--space-compact) 0 0;
    color: rgb(var(--ui-dark));
    font-style: italic;
    font-weight: 400;
    line-height: 1.3;
    text-align: left;
}

@media (max-width: 720px) {
    .skill-row-summary { grid-template-columns: 1fr 1fr 4ch 14px; gap: var(--space-sm); padding: var(--space-sm); }
    .skill-row-summary::after { grid-row: 1; }
    .skill-progress-stack { grid-row: 2; grid-column: 1 / 3; }
    .skill-percent { grid-column: 3; grid-row: 1; }
    .skill-progress-rank--next { grid-row: 2; grid-column: 3 / -1; }
    .skill-maximum-state { grid-column: 1 / -2; grid-row: 2; }
    .skill-details { grid-template-columns: minmax(100px, 40%) minmax(0, 1fr); column-gap: var(--space-md); }
}
@media (prefers-reduced-motion: reduce) {
    .skill-row,
    .skill-details-wrapper,
    .skill-details {
        transition: none;
    }
}
</style>
