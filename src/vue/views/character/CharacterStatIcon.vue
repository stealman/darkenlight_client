<template>
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <g v-if="stat === 'str'">
            <path d="M7.8 12.6 17 3.4 22 2l-1.4 5-9.2 9.2-1.1-1.1L19 5l-10.1 8.7Z"/>
            <path d="m3.3 11.6 2.4-1.1 7.8 7.8-1.1 2.4-1.2-2-2.6-2.1-3.5 3.5.2 1.2-2.1 1-1.5-1.5 1-2.1 1.2.2 3.5-3.5-2.1-2.6Z"/>
        </g>
        <path v-else-if="stat === 'agi'" d="M2 22 6 16C6 10 11 4 22 2l-2 6-5 2 4-.3-2.3 3.6-5.8 1.8 4-.2Q12 18 7 17.4L3.7 23Zm5-6L18.6 5Q12 8.6 7 16Z" fill-rule="evenodd"/>
        <g v-else-if="stat === 'int'">
            <path d="M3 5q5-1 8 2v12q-3-3-8-2Zm18 0q-5-1-8 2v12q3-3 8-2Z"/>
            <path d="M1 8v11q6-1 11 2 5-3 11-2V8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
        </g>
        <g v-else-if="stat === 'wis'">
            <path d="M1 12Q12-2 23 12 12 26 1 12Z" fill="none" stroke="currentColor" stroke-width="1.8"/>
            <path d="m12 6 1.6 4.4L18 12l-4.4 1.6L12 18l-1.6-4.4L6 12l4.4-1.6ZM11 1h2v3h-2Zm0 19h2v3h-2Z"/>
        </g>
        <path v-else-if="stat === 'fire'" d="M10 1c1 6-6 8-6 14 0 4 3 7 7 7-4-3 0-5 1-10 1 4 6 6 1 10 6-1 10-7 5-15 0 3-1 4-2 5 1-5-2-9-6-11Z"/>
        <path v-else-if="stat === 'nature'" d="M2 21C8 10 15 11 19 6 13 10 10 8 5 15 3 7 10 5 15 5q4 0 7-3c0 12-4 19-14 16q-2 1-4 5Z"/>
        <path v-else-if="stat === 'air'" d="M2 9h10a3 3 0 1 0-3-3M4 13h15a2.6 2.6 0 1 0-2.5-3.3M7 17h6a2.5 2.5 0 1 1-2.5 2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path v-else-if="stat === 'water'" fill-rule="evenodd" d="M12 1C10 6 4.5 10 4.5 15a7.5 7.5 0 0 0 15 0C19.5 10 14 6 12 1ZM8 12q-2 7 5 8-5-3-5-8Z"/>
    </svg>
</template>

<script setup lang="ts">
defineProps<{stat: string}>()
</script>

<style scoped>
svg { width: 1.15em; height: 1.15em; flex: none; filter: drop-shadow(var(--text-shadow)); }
</style>
