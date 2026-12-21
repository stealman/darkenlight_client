<template>
    <svg class="empty-equip-icon" viewBox="0 0 64 64" aria-hidden="true"
         stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
        <g v-if="slot === 'HEAD'">
            <path d="M12 30Q11 12 32 7Q53 12 52 30L49 50 37 56V36H27V56L15 50Z"/>
            <path class="glint" d="M29 9 32 4 35 9 34 27H30Z"/>
            <path class="cut" d="M11 25 32 30 53 25 51 33 36 36 34 55 32 59 30 55 28 36 13 33Z"/>
            <path class="fine" d="M19 39 20 47M23 40 24 49M45 39 44 47M41 40 40 49"/>
        </g>
        <g v-else-if="slot === 'NECKLACE'">
            <path fill="none" d="M16 8C1 18 18 36 32 39 46 36 63 18 48 8M18 10Q11 19 25 28M46 10Q53 19 39 28"/>
            <path class="glint" d="M21 27 25 29 24 34 20 31ZM43 27 39 29 40 34 44 31Z"/>
            <circle cx="32" cy="36" r="4"/>
            <path d="M32 38 41 46 32 59 23 46Z"/>
            <path class="glint" d="M32 43 36 46 32 53 28 46Z"/>
        </g>
        <g v-else-if="slot === 'PAULDRONS'" transform="rotate(-16 32 32)">
            <path d="M12 27 17 45Q29 54 44 54L53 42 45 26Z"/>
            <path d="M10 24 13 39Q32 47 50 44L55 33 44 20Z"/>
            <path d="M7 30Q10 10 29 10Q45 9 57 29L48 37Q29 36 7 30Z"/>
            <path class="fine" d="M9 26Q25 32 46 32L54 25M27 12Q39 15 45 29"/>
            <circle class="glint" cx="20" cy="23" r="2"/>
        </g>
        <g v-else-if="slot === 'BODY'">
            <path d="M14 12 23 7Q32 20 41 7L50 12Q44 21 51 28L44 43 47 53 32 58 17 53 20 43 13 28Q20 21 14 12Z"/>
            <path class="fine" d="M16 14Q32 29 48 14M14 28 26 31 32 36 38 31 50 28M32 22V47"/>
            <path class="cut" d="M20 42 32 47 44 42 45 48 32 53 19 48Z"/>
            <path class="glint" d="M32 23 35 28 32 33 29 28Z"/>
        </g>
        <g v-else-if="slot === 'LEGS'">
            <path d="M14 8H50L52 26 47 41 46 56 36 57 32 26 28 57 18 56 17 41 12 26Z"/>
            <path class="cut" d="M14 8H50V15H14ZM16 36 23 33 29 37 28 44 22 46 17 42ZM48 36 41 33 35 37 36 44 42 46 47 42Z"/>
            <path class="fine" d="M15 24 24 19M49 24 40 19M22 48V54M42 48V54"/>
            <path class="glint" d="M28 9H36V14H28Z"/>
        </g>
        <g v-else-if="slot === 'R_HAND'" transform="rotate(39 32 32)">
            <path d="M27 40V13L32 2 37 13V40ZM29 42H35V56H29Z"/>
            <path class="glint" d="M32 6V36L29 32V14Z"/>
            <path d="M17 44 18 39 32 37 46 39 47 44 32 42ZM32 53 36 57 32 61 28 57Z"/>
        </g>
        <g v-else-if="slot === 'L_HAND'">
            <path d="M32 5Q42 12 54 12 55 44 32 59 9 44 10 12 22 12 32 5Z"/>
            <path class="cut" d="M32 11Q43 17 49 17 48 41 32 52 16 41 15 17 21 17 32 11Z"/>
            <path d="M32 16 35 28 43 31 35 34 32 46 29 34 21 31 29 28Z"/>
        </g>
        <g v-else transform="rotate(32 32 32)">
            <path fill-rule="evenodd" d="M32 13a19 22 0 1 0 .01 0ZM32 21a13 15 0 1 0 .01 0Z"/>
            <path class="cut" d="M19 12 25 5H39L45 12 36 22H28Z"/>
            <path class="glint" d="M25 12 32 7 39 12 32 19Z"/>
        </g>
    </svg>
</template>

<script setup lang="ts">
import type {EquipSlotView} from './equipmentSlots'
defineProps<{slot: EquipSlotView['key']}>()
</script>

<style scoped>
.empty-equip-icon {
    position: relative;
    width: 76%;
    height: 76%;
    color: var(--hud-light);
    fill: var(--hud-shadow);
    opacity: .73;
    pointer-events: none;
    filter: drop-shadow(0 1px 1px var(--ink));
}
.cut { fill: var(--ink); }
.fine { fill: none; stroke-width: 1.6; }
.glint { fill: var(--gold); stroke: none; }
</style>
