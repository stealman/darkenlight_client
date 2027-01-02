<template>
    <div ref="panel" class="character-tab-panel character-skills-tab">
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
                    <template v-if="skill.nextExperienceRequired != null">
                        <span class="skill-progress-rank skill-progress-rank--current">{{ getSkillRankName(skill.rank) }}</span>
                        <div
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
                        <span class="skill-progress-rank skill-progress-rank--next">
                            <i v-if="skill.awaitingPromotion" class="pi pi-lock" :aria-label="t('skills.progress.promotion')"
                                @mouseenter="showPromotionTooltip(skill, $event)"
                                @mousemove="TooltipOverlayManager.moveFromEvent(promotionTooltipKey(skill.key), $event)"
                                @mouseleave="TooltipOverlayManager.hideOwnerIfNotPinned(promotionTooltipKey(skill.key))"
                                @click.stop="showPromotionTooltip(skill, $event, true)"
                            ></i>
                            {{ getSkillRankName(skill.rank + 1) }}
                        </span>
                        <span class="skill-percent">{{ Math.floor(skill.experiencePercent) }}%</span>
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
                            {{ t(member ? 'skills.ranks.untrained' : 'skills.progress.learnNovice') }}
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
                                <div class="skill-ranks">
                                    <div class="skill-detail-rank">
                                        <span>{{ t('skills.details.currentRank') }}</span>
                                        <strong>{{ getSkillRankName(skill.rank) }}</strong>
                                    </div>
                                    <div class="skill-rank-gems" aria-hidden="true">
                                        <i v-for="level in skill.cap" :key="level" :class="{earned: level <= skill.rank}"></i>
                                    </div>
                                    <div class="skill-detail-rank">
                                        <span>{{ t('skills.details.classMaximumRank') }}</span>
                                        <strong>{{ getSkillRankName(skill.cap) }}</strong>
                                    </div>
                                </div>
                                <div class="skill-bonus-list">
                                    <p v-if="skill.awaitingPromotion" class="skill-description">{{ t('skills.progress.promotion') }}</p>
                                    <p class="skill-description">{{ t(skill.descriptionTranslationKey) }}</p>
                                    <div class="skill-bonus-row" :class="{earned: skill.rank >= 1}">
                                        <span class="skill-bonus-label">{{ t('skills.bonuses.skillBonus') }}</span>
                                        <div class="skill-bonus-effects">
                                            <span v-if="skill.key === 'preciseShot'" class="skill-bonus-value">
                                                <strong class="skill-bonus-value-emphasis">{{ t('skills.bonuses.alwaysPerfectHitEmphasis') }}</strong><span>{{ t('skills.bonuses.alwaysPerfectHitSuffix') }}</span>
                                            </span>
                                            <span v-else-if="skill.key === 'cooking'" class="skill-bonus-value"><span>{{ productionBonusParts(skill.key)[0] }}</span><strong class="skill-bonus-value-emphasis">{{ skill.rank * 5 }} %</strong><span>{{ productionBonusParts(skill.key)[1] }}</span></span>
                                            <span v-else-if="skill.bonusDescriptionTranslationKey" class="skill-bonus-value">{{ t(skill.bonusDescriptionTranslationKey) }}</span>
                                            <span v-else-if="skill.skillBonus" class="skill-bonus-value">
                                                <strong class="skill-bonus-value-emphasis">{{ skill.skillBonus.percentage }}</strong><span>{{ t(skill.skillBonus.effectTranslationKey) }}</span><strong v-if="skill.skillBonus.target" class="skill-bonus-value-emphasis">{{ skill.skillBonus.target }}</strong><span>{{ t(skill.skillBonus.perRankTranslationKey, { percent: skill.skillBonus.perRank, amount: skill.skillBonus.perRank }) }}</span>
                                            </span>
                                            <strong v-else class="skill-bonus-value skill-bonus-value--unknown">{{ unknownBonusLabel }}</strong>
                                        </div>
                                    </div>
                                    <div v-for="bonus in skill.milestones" :key="bonus.rank"
                                        class="skill-bonus-row" :class="{earned: skill.rank >= bonus.rank}">
                                        <span class="skill-bonus-label">{{ bonus.label }}</span>
                                        <span class="skill-bonus-value">{{ bonus.effect }}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
        <section v-if="monsterKnowledge.length" class="skill-category">
            <h3 class="skill-category-title"><span class="ui-text-gradient">{{ t('skills.monsterKnowledge.title') }}</span></h3>
            <div class="skill-list">
                <div v-for="entry in monsterKnowledge" :key="entry.category" class="skill-row"
                    :class="{ 'skill-row--expanded': expandedSkillKey === entry.category }">
                    <div class="skill-row-summary monster-knowledge-row"
                        role="button"
                        tabindex="0"
                        :aria-expanded="expandedSkillKey === entry.category"
                        :aria-controls="skillDetailsId(entry.category)"
                        @click="toggleSkillDetails(entry.category)"
                        @keydown.enter="toggleSkillDetails(entry.category)"
                        @keydown.space.prevent="toggleSkillDetails(entry.category)"
                    >
                        <span class="skill-name ui-text-gradient">{{ monsterCategoryName(entry.category) }}</span>
                        <span class="skill-rank-gems" role="img" :aria-label="t('skills.monsterKnowledge.level', {level: entry.level})">
                            <i v-for="level in Math.max(10, entry.level)" :key="level" :class="{earned: level <= entry.level}"></i>
                        </span>
                        <div class="skill-progress-stack" data-click-sound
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
                    <div class="skill-details-wrapper"
                        :class="{ 'skill-details-wrapper--expanded': expandedSkillKey === entry.category }"
                        :inert="expandedSkillKey !== entry.category"
                        :aria-hidden="expandedSkillKey !== entry.category">
                        <div class="skill-details-clip">
                            <div :id="skillDetailsId(entry.category)" class="skill-details monster-kills">
                                <span v-if="!entry.monsters.length">{{ t('skills.monsterKnowledge.noKills') }}</span>
                                <template v-for="mob in entry.monsters" :key="mob.icon">
                                    <span v-if="member">{{ mob.name }}</span>
                                    <button v-else type="button" class="monster-link" @keydown.space.stop
                                        @click="emit('open-bestiary', mob.icon)">{{ mob.name }}</button>
                                    <strong>{{ mob.count.toLocaleString(locale) }}×</strong>
                                </template>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { MyPlayer } from '@/data/myPlayer'
import { bestiaryMonsters } from '@/data/monsterCatalog'
import { useI18n } from '@/i18n'
import type {MonsterKnowledgeTO, PartyMemberDetailsData, SkillKey, SkillProgressTO} from '@/network/messageIfs'
import {SkillDefinitions, skillRankTranslationKeys} from '@/data/skills/skillDefinitions'
import type {SkillCategoryKey, SkillDefinition} from '@/data/skills/skillDefinitions'
import { TooltipOverlayManager } from '@/gui/tooltipOverlayManager'
import { magicWeaponBonusPercent, spellBaseBonusPercent } from '@game/game/mechanics/magic'
import { getBandageRules, PowerStrikeDamageBonusPercentPerRank, PreciseShotDamageBonusPercentPerRank } from '@game/character/skills/skillSet'

const { locale, t } = useI18n()
const productionBonusParts = (skill: string) => t(`skills.bonuses.${skill}`, {percent: '{percent}'}).split('{percent}')
const props = defineProps<{member?: PartyMemberDetailsData}>()
const emit = defineEmits<{(event: 'open-bestiary', icon: string): void}>()
const character = computed(() => props.member ?? MyPlayer.myCharRef.value)
const panel = ref<HTMLElement | null>(null)
onBeforeUnmount(() => {
    if (panel.value?.contains(TooltipOverlayManager.triggerEl)) TooltipOverlayManager.hide()
})
const monsterKnowledge = computed(() => (character.value?.monsterKnowledge || [])
    .map(entry => ({...entry, monsters: bestiaryMonsters(entry)}))
    .sort((a, b) => monsterCategoryName(a.category).localeCompare(monsterCategoryName(b.category), locale.value)))
const monsterCategoryName = (category: string) => {
    const key = `skills.monsterKnowledge.categories.${category}`
    const name = t(key)
    return name === key ? category : name
}
const expandedSkillKey = ref<string | null>(null)

const getSkillBonusValue = (skill: SkillDefinition, rank: number, progress?: SkillProgressTO) => {
    if (!skill.bonusKind) {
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
        : powerStrikeDamageBonus ? progress?.powerStrikeDamageBonusPercentPerRank ?? PowerStrikeDamageBonusPercentPerRank
        : preciseShotDamageBonus ? progress?.preciseShotDamageBonusPercentPerRank ?? PreciseShotDamageBonusPercentPerRank
        : armorBonus ? progress?.armorBonusPercentPerRank : progress?.weaponAttackBonusPercentPerRank)
        ?? (campingRestingRegenBonus ? 25 : 15)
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

const bonusTiers = [
    {rank: 4, label: 'expertBonus', bow: 'eliminatesLongRangePenalty', shield: 'halvesShieldPrecisionPenalty', healing: 'halvesBandageDistance'},
    {rank: 7, label: 'masterBonus', bow: 'halvesShortRangePenalty', shield: 'eliminatesShieldPrecisionPenalty', healing: 'bandageStrongAttackersOnly'},
    {rank: 10, label: 'grandmasterBonus', bow: 'eliminatesShortRangePenalty', healing: 'unrestrictedBandaging'},
]

function skillMilestones(key: SkillKey, cap: number) {
    return bonusTiers.flatMap(({rank, label, bow, shield, healing}, index) => {
        if (rank > cap) return []
        const tier = index + 1
        let effect: string
        if (key === 'bows') effect = t('skills.bonuses.' + bow)
        else if (key === 'shields' && shield) effect = t('skills.bonuses.' + shield)
        else if (key === 'healing') effect = t('skills.bonuses.' + healing, {distance: getBandageRules(rank).safeDistance})
        else if (key === 'cooking') effect = t('skills.bonuses.cookingSavings', {percent: 10 * tier})
        else return []
        return [{rank, label: t('skills.bonuses.' + label), effect}]
    })
}

const skills = computed(() => {
    const skillSet = character.value?.skillSet
    const skillCaps = character.value?.skillCaps ?? {}

    return SkillDefinitions.filter((skill) => skillCaps[skill.key] != null).map((skill) => {
        const progress = skillSet?.[skill.key]
        const rank = progress?.rank ?? 0
        const cap = skillCaps[skill.key] ?? 0

        return {
            ...skill,
            progress,
            key: skill.key,
            name: t(skill.translationKey),
            rank,
            skillBonus: getSkillBonusValue(skill, rank, progress),
            milestones: skillMilestones(skill.key, cap),
            awaitingPromotion: rank === cap && progress?.nextExperienceRequired != null,
            currentExperienceRequired: progress?.currentExperienceRequired ?? 0,
            nextExperienceRequired: progress?.nextExperienceRequired,
            experience: progress?.experience ?? 0,
            cap,
            experiencePercent: progress?.nextExperienceRequired != null
                ? Math.min(100, Math.max(0, (progress.experience - (progress.currentExperienceRequired ?? 0)) /
                    (progress.nextExperienceRequired - (progress.currentExperienceRequired ?? 0)) * 100))
                : 0,
        }
    })
})

const skillCategoryOrder: SkillCategoryKey[] = ['weapons', 'magic', 'armor', 'utility']
const visibleSkillCategories = computed(() => skillCategoryOrder
    .map((key) => ({key, skills: skills.value.filter((skill) => skill.category === key)}))
    .filter((category) => category.skills.length > 0))
const skillDetailsId = (skill: string) => `skill-details-${character.value?.id}-${skill}`
const toggleSkillDetails = (skill: string) => {
    expandedSkillKey.value = expandedSkillKey.value === skill ? null : skill
}

const unknownBonusLabel = computed(() => t('skills.bonuses.unknown'))
const gameClassKey = computed(() => character.value?.gameClass?.key.toLowerCase() ?? '')
const gameClassName = computed(() => {
    const gameClass = character.value?.gameClass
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

const promotionTooltipKey = (skill: SkillKey) => `skill-promotion-${skill}`
const showPromotionTooltip = (skill: {key: SkillKey, rank: number}, event: MouseEvent, togglePinned = false) => {
    const options = {
        ownerKey: promotionTooltipKey(skill.key),
        event,
        content: {
            title: getSkillRankName(skill.rank + 1),
            titleClassName: 'ui-text-gradient',
            description: t('skills.progress.promotion'),
        },
    }
    if (togglePinned) TooltipOverlayManager.togglePinnedFromEvent(options)
    else if (!TooltipOverlayManager.pinned) TooltipOverlayManager.showFromEvent(options)
}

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
    currentExperienceRequired: number
    awaitingPromotion: boolean
    nextExperienceRequired?: number
}) => ({
    title: skill.name,
    titleMeta: getSkillRankName(skill.rank),
    description: skill.awaitingPromotion ? t('skills.progress.promotion') : undefined,
    titleClassName: 'ui-text-gradient',
    titleMetaClassName: 'ui-tooltip-title-meta--skill-rank',
    rows: [
        ...(skill.nextExperienceRequired != null ? [{
            label: t('skills.progress.experience'),
            separator: '',
            value: [skill.experience, skill.nextExperienceRequired].map(xp =>
                Math.max(0, xp - skill.currentExperienceRequired).toLocaleString(locale.value, {maximumFractionDigits: 2})).join(' / '),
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
.character-skills-tab {
    container-type: inline-size;
    width: 100%;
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
    text-align: left;
}
.skill-row-summary[role="button"], .skill-progress-stack { cursor: var(--ui-cursor-pointer); }
.skill-row-summary[role="button"]::after {
    content: '';
    grid-column: -2;
    grid-row: 1;
    width: 7px;
    height: 7px;
    border: solid var(--bronze);
    border-width: 0 1px 1px 0;
    transform: rotate(45deg);
    transition: transform .18s;
}
.skill-row-summary[role="button"]:hover { background: var(--wash); }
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
    position: relative;
    height: 100%;
    display: block;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hud-hp-dark), var(--teal));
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

.monster-knowledge-bonus {
    grid-column: 4 / -2;
    color: rgb(var(--ui-success));
    font-variant-numeric: tabular-nums;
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
    grid-template-columns: minmax(150px, 24%) minmax(0, 1fr);
    gap: var(--space-lg);
    margin-inline: var(--space-lg);
    padding-block: var(--space-lg);
    border-top: var(--edge);
    font-size: 1rem;
    font-weight: 400;
    line-height: 1.45;
    text-align: left;
    opacity: 0;
    transform: translateY(-4px);
    transition: opacity 150ms ease, transform 280ms cubic-bezier(0.22, 0.61, 0.36, 1);
}

.skill-details-wrapper--expanded .skill-details {
    opacity: 1;
    transform: translateY(0);
    transition-delay: 70ms, 0s;
}

.skill-details.monster-kills {
    grid-template-columns: fit-content(100%) max-content;
    justify-content: start;
    align-items: baseline;
    gap: var(--space-xs) var(--space-md);
    padding-block: var(--space-sm);
    overflow-wrap: anywhere;
}
.monster-link {
    justify-self: start;
    padding: 0;
    border: 0;
    background: none;
    color: var(--paper);
    font: inherit;
    text-align: left;
    text-decoration: underline var(--bronze);
    text-underline-offset: .18em;
    cursor: var(--ui-cursor-pointer);
}
.monster-link:is(:hover, :focus-visible) { color: var(--gold); text-decoration-color: currentColor; }
.monster-kills strong { color: var(--gold); font-variant-numeric: tabular-nums; text-align: right; }

.skill-ranks {
    display: grid;
    align-content: center;
    gap: var(--space-md);
    padding-right: var(--space-lg);
    border-right: var(--edge);
    text-align: center;
}
.skill-detail-rank { display: grid; gap: var(--space-2xs); color: var(--paper-dim); font-size: var(--font-small); }
.skill-detail-rank strong { font: 500 1rem var(--font-title); color: var(--gold); }
.skill-detail-rank:last-child strong { color: var(--paper); }
.skill-rank-gems { display: flex; justify-content: center; gap: var(--space-compact); }
.monster-knowledge-row .skill-rank-gems {
    display: grid;
    grid-template-columns: repeat(10, max-content);
    justify-content: end;
}
.skill-rank-gems i, .skill-bonus-label::before {
    width: 7px;
    height: 7px;
    box-sizing: border-box;
    background: var(--inset);
    border: 1px solid var(--bronze-muted);
    transform: rotate(45deg);
}
.skill-rank-gems i.earned, .earned .skill-bonus-label::before {
    background: var(--gem-fill);
    border-color: var(--bronze);
}
.skill-bonus-list { display: flex; flex-direction: column; justify-content: center; }
.skill-description { margin: 0 0 var(--space-sm); color: var(--paper); }
.skill-bonus-row {
    display: grid;
    grid-template-columns: minmax(148px, 30%) 1fr;
    column-gap: var(--space-md);
    align-items: baseline;
    padding-block: var(--space-sm);
    border-top: var(--edge);
    color: var(--paper-dim);
}
.skill-bonus-row:last-child { padding-bottom: 0; }
.skill-bonus-label::before {
    content: '';
    display: inline-block;
    margin: 0 var(--space-sm) 2px var(--space-2xs);
}
.skill-bonus-row.earned { color: var(--paper); }
.earned .skill-bonus-label { color: var(--gold); }
.skill-bonus-effects { display: grid; gap: var(--space-xs); }
.skill-bonus-value-emphasis { color: var(--teal); margin-inline: .25em; font-weight: 550; }
.skill-bonus-value-emphasis:first-child { margin-left: 0; }
.skill-bonus-value--unknown { color: var(--paper-dim); font-weight: 400; }

@container (max-width: 620px) {
    .skill-row-summary {
        grid-template-columns: minmax(0, 1fr) auto 4ch 14px;
        grid-template-rows: repeat(2, minmax(1.4em, auto));
        gap: var(--space-xs) var(--space-sm);
        padding: var(--space-compact) var(--space-sm);
        font-size: 1rem;
    }
    .skill-progress-stack { grid-row: 2; grid-column: 1; padding-block: var(--space-xs); }
    .skill-percent { grid-column: 3; grid-row: 1; }
    .skill-progress-rank--next, .monster-knowledge-bonus { grid-row: 2; grid-column: 2 / -1; text-align: right; }
    .skill-maximum-state, .skill-progress-state { grid-column: 1 / -1; grid-row: 2; text-align: left; }
    .skill-row--untrained .skill-name { grid-column: 1 / -2; }
    .monster-knowledge-row .skill-rank-gems { grid-column: 2 / -2; }
    .skill-details { grid-template-columns: 1fr; margin-inline: var(--space-sm); gap: var(--space-md); }
    .skill-ranks { grid-template-columns: 1fr 1fr; border-right: 0; padding: 0; }
    .skill-ranks .skill-rank-gems { grid-column: 1 / -1; grid-row: 2; }
    .skill-bonus-row { grid-template-columns: 1fr; gap: var(--space-xs); }
}
@container (max-width: 360px) {
    .skill-progress-rank, .skill-progress-state, .skill-maximum-state, .monster-knowledge-bonus { font-size: .875rem; }
}
@media (prefers-reduced-motion: reduce) {
    .skill-row-summary[role="button"]::after,
    .skill-details-wrapper,
    .skill-details {
        transition: none;
    }
}
</style>
