<template>
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <g v-if="tab === 'character'">
            <path d="M3 11Q3 4 10 3L12 1l2 2q7 1 7 8l-8 2v9h-2v-9Zm8 0h2l-1-7Z" fill-rule="evenodd"/>
            <path d="m3 13 6 2v6l-5-3Zm18 0-6 2v6l5-3Z"/>
        </g>
        <g v-else-if="tab === 'inventory'" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
            <path d="M9 5V3h6v2M4 20V11a8 6 0 0 1 16 0v9q0 2-2 2H6q-2 0-2-2Z"/>
            <path d="M8 22v-8h8v8M9 10h6M3 15H1v5h3m17-5h2v5h-3"/>
        </g>
        <g v-else-if="tab === 'actions'">
            <path d="m2 2 5 1 11 12-3 3L3 7Zm20 0-1 5-6 5-3-3 5-6ZM9 13l2 2-3 3-2-2Z"/>
            <path d="m3 13 8 8m-4-4-4 4m10 0 8-8m-4 4 4 4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
        </g>
        <g v-else-if="tab === 'skills'">
            <path d="M3 6q4-1 8 2v11q-4-3-8-2Zm18 0q-4-1-8 2v11q4-3 8-2Z"/>
            <path d="M1 9v10q6-1 11 2 5-3 11-2V9" fill="none" stroke="currentColor" stroke-width="1.5"/>
            <path d="m12 0 1 2.3 2.5 1-2.5 1L12 7l-1-2.7-2.5-1 2.5-1Z"/>
        </g>
        <g v-else-if="tab === 'bestiary'">
            <ellipse cx="9" cy="5.5" rx="2.3" ry="3.6" transform="rotate(-10 9 5.5)"/>
            <ellipse cx="15" cy="5.5" rx="2.3" ry="3.6" transform="rotate(10 15 5.5)"/>
            <ellipse cx="3.6" cy="10" rx="2.1" ry="3.2" transform="rotate(-24 3.6 10)"/>
            <ellipse cx="20.4" cy="10" rx="2.1" ry="3.2" transform="rotate(24 20.4 10)"/>
            <path d="M12 10c3 0 7.5 5.6 7.5 8.5 0 4.7-5 2-7.5 2s-7.5 2.7-7.5-2C4.5 15.6 9 10 12 10Z"/>
        </g>
        <g v-else-if="tab === 'log'" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
            <path d="M7 21h10q3 0 3-3V6q0-3-3-3H6q-3 0-3 3v2h5M6 3q2 0 2 3v11m9 4q-3 0-3-4H4q0 4 3 4Z"/>
            <path d="M11.5 8h5M11.5 12h4"/>
        </g>
    </svg>
</template>

<script setup lang="ts">
defineProps<{tab: 'character' | 'inventory' | 'actions' | 'skills' | 'log' | 'bestiary'}>()
</script>

<style scoped>
svg { width: 1em; height: 1em; flex: none; color: var(--gold); filter: drop-shadow(var(--text-shadow)); }
</style>
